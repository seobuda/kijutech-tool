import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({ checkPermission: vi.fn(), revalidatePath: vi.fn(), createRequest: vi.fn(), closeRequest: vi.fn() }));
vi.mock('@/lib/auth/permissions', () => ({ checkPermission: m.checkPermission }));
vi.mock('next/cache', () => ({ revalidatePath: m.revalidatePath }));
vi.mock('@/lib/ads/review-requests', () => ({ createRequest: m.createRequest, closeRequest: m.closeRequest }));

import { requestReview, resolveReview } from '@/app/(dashboard)/dashboard/ads/_piloto/request-actions';

const user = { tenantId: 't', id: 1 }, NOTE = 'Revisión necesaria del plan propuesto', SECRET = 'detalle-interno-db';
const allow = (...perms: string[]) => m.checkPermission.mockImplementation(async (p: string) => (perms.includes(p) ? { ok: true, user } : { ok: false }));
const failed = (r: { ok: boolean; message: string }) => { expect(r.ok).toBe(false); expect(r.message).toEqual(expect.any(String)); expect(r.message).not.toContain(SECRET); };

describe('acciones de revisión', () => {
  beforeEach(() => vi.resetAllMocks());

  it('requestReview exige edit y no escribe si se deniega', async () => {
    allow();
    failed(await requestReview('plan', 'p1', NOTE));
    expect(m.checkPermission).toHaveBeenCalledWith('edit');
    expect(m.createRequest).not.toHaveBeenCalled();
    expect(m.revalidatePath).not.toHaveBeenCalled();
  });
  it('resolveReview exige admin aunque haya edit', async () => {
    allow('edit');
    failed(await resolveReview('r1', NOTE));
    expect(m.checkPermission).toHaveBeenCalledWith('admin');
    expect(m.closeRequest).not.toHaveBeenCalled();
  });
  it('crea con el actor del servidor y revalida', async () => {
    allow('edit');
    m.createRequest.mockResolvedValue('created');
    expect(await requestReview('plan', 'p1', NOTE)).toMatchObject({ ok: true });
    expect(m.createRequest).toHaveBeenCalledWith(user, 'plan', 'p1', NOTE);
    expect(m.revalidatePath).toHaveBeenCalled();
  });
  it('explica el conflicto y no descarta el texto ante una revisión duplicada', async () => {
    allow('edit');
    m.createRequest.mockResolvedValue('pending');
    const r = await requestReview('plan', 'p1', NOTE);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('no se ha guardado');
  });
  it('rechazo y excepción de creación no filtran detalles', async () => {
    allow('edit');
    m.createRequest.mockResolvedValueOnce(false);
    failed(await requestReview('plan', 'p1', NOTE));
    m.createRequest.mockRejectedValueOnce(new Error(SECRET));
    failed(await requestReview('plan', 'p1', NOTE));
  });
  it('cierra con admin y revalida', async () => {
    allow('edit', 'admin');
    m.closeRequest.mockResolvedValue(true);
    expect(await resolveReview('r1', NOTE)).toMatchObject({ ok: true });
    expect(m.closeRequest).toHaveBeenCalledWith(user, 'r1', NOTE);
    expect(m.revalidatePath).toHaveBeenCalled();
  });
  it('cierre falso o con excepción no filtra detalles', async () => {
    allow('admin');
    m.closeRequest.mockResolvedValueOnce(false);
    failed(await resolveReview('r1', NOTE));
    m.closeRequest.mockRejectedValueOnce(new Error(SECRET));
    failed(await resolveReview('r1', NOTE));
  });
});
