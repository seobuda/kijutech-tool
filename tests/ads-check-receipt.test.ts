import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const m = vi.hoisted(() => ({ checkPermission: vi.fn(), pendingReportDecision: vi.fn(), approve: vi.fn(), reject: vi.fn() }));
vi.mock('@/lib/auth/permissions', () => ({ checkPermission: m.checkPermission }));
vi.mock('@/lib/ads/revision-store', () => ({ pendingReportDecision: m.pendingReportDecision }));
vi.mock('@/lib/core/comms-actions', () => ({ approveClientMessageAction: m.approve, rejectClientMessageAction: m.reject }));

import { approveReport, rejectReport } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/decision-actions';

const ACC = 'acc-demo', MONTH = '2026-11', corrected = { subject: 'Informe mensual', body: 'Texto revisado' };
const cases = [
  { name: 'approveReport', call: (stamp = 'v1', id = 'm') => approveReport(ACC, MONTH, stamp, id, corrected), sent: m.approve, args: ['m', corrected] },
  { name: 'rejectReport', call: (stamp = 'v1', id = 'm') => rejectReport(ACC, MONTH, stamp, id, 'Datos por revisar'), sent: m.reject, args: ['m', 'Datos por revisar'] },
];

describe.each(cases)('$name', ({ call, sent, args }) => {
  beforeEach(() => {
    vi.resetAllMocks();
    m.checkPermission.mockResolvedValue({ ok: true, user: { tenantId: 't' } });
    m.pendingReportDecision.mockResolvedValue({ id: 'm', fingerprint: 'v1' });
    m.approve.mockResolvedValue({ ok: true });
    m.reject.mockResolvedValue({ ok: true });
  });
  const blocked = async (stamp?: string, id?: string) => {
    const r = await call(stamp, id);
    expect(r).toMatchObject({ ok: false });
    expect(m.approve).not.toHaveBeenCalled();
    expect(m.reject).not.toHaveBeenCalled();
  };

  it('delega solo con la versión correcta', async () => {
    expect(await call()).toMatchObject({ ok: true });
    expect(m.checkPermission).toHaveBeenCalledWith('admin');
    expect(m.pendingReportDecision).toHaveBeenCalledWith('t', ACC, MONTH);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith(...args);
  });
  it('permiso denegado impide enviar', async () => { m.checkPermission.mockResolvedValue({ ok: false }); await blocked(); expect(m.pendingReportDecision).not.toHaveBeenCalled(); });
  it('sin decisión pendiente impide enviar', async () => { m.pendingReportDecision.mockResolvedValue(null); await blocked(); });
  it('cambio de huella impide enviar', async () => blocked('v2'));
  it('cambio de ID impide enviar', async () => blocked('v1', 'otro'));
  it('excepción impide enviar sin lanzar', async () => { m.pendingReportDecision.mockRejectedValue(new Error('fallo interno')); await blocked(); });
});
