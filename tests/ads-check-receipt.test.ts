import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const m = vi.hoisted(() => {
  // Doble de AdsRevisionError: `message` es el detalle interno y `userMessage` lo único que puede ver la persona.
  class AdsRevisionError extends Error {
    readonly userMessage: string;
    constructor(userMessage: string, detail: string) {
      super(detail);
      this.name = 'AdsRevisionError';
      this.userMessage = userMessage;
    }
  }
  return { checkPermission: vi.fn(), pendingReportDecision: vi.fn(), ready: vi.fn(), approve: vi.fn(), reject: vi.fn(), AdsRevisionError };
});
vi.mock('@/lib/auth/permissions', () => ({ checkPermission: m.checkPermission }));
// Módulo completo simulado, sin importar el original: así no se carga la base de datos real.
vi.mock('@/lib/ads/revision', () => ({ AdsRevisionError: m.AdsRevisionError, assertReportMonthReady: m.ready }));
vi.mock('@/lib/ads/revision-store', () => ({ pendingReportDecision: m.pendingReportDecision }));
vi.mock('@/lib/core/comms-actions', () => ({ approveClientMessageAction: m.approve, rejectClientMessageAction: m.reject }));

import { approveReport, rejectReport } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/decision-actions';

const ACC = 'acc-demo', MONTH = '2026-11', corrected = { subject: 'Informe mensual', body: 'Texto revisado' };
const cases = [
  { name: 'approveReport', call: (stamp = 'v1', id = 'm') => approveReport(ACC, MONTH, stamp, id, corrected), sent: m.approve, args: ['m', corrected], needsReady: true },
  { name: 'rejectReport', call: (stamp = 'v1', id = 'm') => rejectReport(ACC, MONTH, stamp, id, 'Datos por revisar'), sent: m.reject, args: ['m', 'Datos por revisar'], needsReady: false },
];

beforeEach(() => {
  vi.resetAllMocks();
  m.checkPermission.mockResolvedValue({ ok: true, user: { tenantId: 't' } });
  m.pendingReportDecision.mockResolvedValue({ id: 'm', fingerprint: 'v1' });
  // Mes listo por defecto: en los casos de permiso y huella, el bloqueo no puede deberse a la madurez.
  m.ready.mockResolvedValue(undefined);
  m.approve.mockResolvedValue({ ok: true });
  m.reject.mockResolvedValue({ ok: true });
});

describe.each(cases)('$name', ({ call, sent, args, needsReady }) => {
  const blocked = async (stamp?: string, id?: string) => {
    const r = await call(stamp, id);
    expect(r).toMatchObject({ ok: false });
    expect(m.ready).not.toHaveBeenCalled();
    expect(m.approve).not.toHaveBeenCalled();
    expect(m.reject).not.toHaveBeenCalled();
  };

  it('delega solo con la versión correcta', async () => {
    expect(await call()).toMatchObject({ ok: true });
    expect(m.checkPermission).toHaveBeenCalledWith('admin');
    expect(m.pendingReportDecision).toHaveBeenCalledWith('t', ACC, MONTH);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith(...args);
    if (needsReady) {
      expect(m.ready).toHaveBeenCalledTimes(1);
      expect(m.ready).toHaveBeenCalledWith('t', ACC, MONTH);
      const [verifiedAt] = m.pendingReportDecision.mock.invocationCallOrder;
      const [readyAt] = m.ready.mock.invocationCallOrder;
      const [sentAt] = sent.mock.invocationCallOrder;
      expect(verifiedAt).toBeLessThan(readyAt);
      expect(readyAt).toBeLessThan(sentAt);
    } else {
      expect(m.ready).not.toHaveBeenCalled();
    }
  });
  it('permiso denegado impide enviar', async () => { m.checkPermission.mockResolvedValue({ ok: false }); await blocked(); expect(m.pendingReportDecision).not.toHaveBeenCalled(); });
  it('sin decisión pendiente impide enviar', async () => { m.pendingReportDecision.mockResolvedValue(null); await blocked(); });
  it('cambio de huella impide enviar', async () => blocked('v2'));
  it('cambio de ID impide enviar', async () => blocked('v1', 'otro'));
  it('excepción impide enviar sin lanzar', async () => { m.pendingReportDecision.mockRejectedValue(new Error('fallo interno')); await blocked(); });
});

describe('madurez del mes', () => {
  const IMMATURE = 'El mes aún recibe ventas. Espera a que los datos estén completos.';
  const DETAIL = 'detalle-interno tenant=t tabla=ads_daily';

  it('mes inmaduro bloquea la aprobación y explica el motivo', async () => {
    m.ready.mockRejectedValue(new m.AdsRevisionError(IMMATURE, DETAIL));
    const r = await approveReport(ACC, MONTH, 'v1', 'm', corrected);
    expect(r).toEqual({ ok: false, error: IMMATURE });
    expect(m.ready).toHaveBeenCalledTimes(1);
    expect(m.ready).toHaveBeenCalledWith('t', ACC, MONTH);
    expect(m.approve).not.toHaveBeenCalled();
    expect(m.reject).not.toHaveBeenCalled();
  });

  it('error interno bloquea la aprobación con un mensaje genérico, sin filtrar el detalle', async () => {
    m.ready.mockRejectedValue(new Error(DETAIL));
    const r = await approveReport(ACC, MONTH, 'v1', 'm', corrected);
    expect(r).toEqual({
      ok: false,
      error: 'No se pudo comprobar si los datos del mes están listos. El informe no se ha aprobado: vuelve a intentarlo.',
    });
    expect(JSON.stringify(r)).not.toContain(DETAIL);
    expect(m.ready).toHaveBeenCalledTimes(1);
    expect(m.approve).not.toHaveBeenCalled();
    expect(m.reject).not.toHaveBeenCalled();
  });

  it('rechazar funciona con el mes inmaduro y no consulta la madurez', async () => {
    m.ready.mockRejectedValue(new m.AdsRevisionError(IMMATURE, DETAIL));
    expect(await rejectReport(ACC, MONTH, 'v1', 'm', 'Datos por revisar')).toMatchObject({ ok: true });
    expect(m.ready).not.toHaveBeenCalled();
    expect(m.reject).toHaveBeenCalledTimes(1);
    expect(m.reject).toHaveBeenCalledWith('m', 'Datos por revisar');
    expect(m.approve).not.toHaveBeenCalled();
  });
});
