// ADS-V2-PERMISOS: preparar y confirmar escrituras solo para responsable (admin; super_admin por jerarquía).
// Todo simulado: sin base de datos, sin red, sin Google Ads.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PpcInput } from '@/lib/ads/ppc-types';

const h = vi.hoisted(() => {
  const PERMS: Record<string, string[]> = { lector: [], editor: ['edit'], admin: ['edit', 'admin'], super_admin: ['edit', 'admin', 'users'] };
  const state = { role: null as string | null };
  const requirePermission = vi.fn(async (p: string) => {
    if (!state.role) throw new Error('No autenticado');
    if (!PERMS[state.role].includes(p)) throw new Error('Sin permiso');
    return { id: state.role === 'super_admin' ? 1 : 2, tenantId: 'tenant-a', role: state.role };
  });
  const names = ['planTrial', 'planNegatives', 'planUndo', 'planPause', 'planResume', 'planPpc', 'executeConfirmed', 'discardPauseProposal', 'loadPpc', 'setPpcEnabled', 'saveWriteCredentials', 'removeWriteCredentials', 'saveWriteSettings', 'setAccountWrites'];
  const writes: Record<string, ReturnType<typeof vi.fn>> = Object.fromEntries(names.map((n) => [n, vi.fn()]));
  const confirm = { createWritePlan: vi.fn(), getPlan: vi.fn(), setPlanStatus: vi.fn() };
  return { state, requirePermission, writes, confirm, resolvePpcRecord: vi.fn() };
});
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth/permissions', () => ({ requirePermission: h.requirePermission }));
vi.mock('@/lib/errors', () => ({ publicError: (_e: unknown, f: string) => f }));
vi.mock('@/lib/ads/client', () => ({ AdsApiError: class AdsApiError extends Error {} }));
vi.mock('@/lib/ads/write-store', () => ({ resolvePpcRecord: h.resolvePpcRecord }));
vi.mock('@/lib/ads/write-confirm', () => h.confirm);
vi.mock('@/lib/ads/writes', () => ({ ...h.writes, AdsWriteError: class AdsWriteError extends Error { userMessage = 'x'; } }));

import * as A from '@/lib/ads/write-actions';

const ID = '11111111-1111-4111-8111-111111111111';
const PLANNERS = ['planTrial', 'planNegatives', 'planUndo', 'planPause', 'planResume', 'planPpc'];
const GATED = [
  ['prepareAdsTrialAction', () => A.prepareAdsTrialAction(ID), 'planTrial'],
  ['prepareAdsNegativesAction', () => A.prepareAdsNegativesAction([ID]), 'planNegatives'],
  ['prepareAdsUndoAction', () => A.prepareAdsUndoAction(ID), 'planUndo'],
  ['prepareAdsPauseAction', () => A.prepareAdsPauseAction(ID), 'planPause'],
  ['prepareAdsResumeAction', () => A.prepareAdsResumeAction({ proposalId: ID }), 'planResume'],
  ['preparePpcAction', () => A.preparePpcAction(ID, {} as PpcInput), 'planPpc'],
  ['confirmAdsWriteAction', () => A.confirmAdsWriteAction(ID), 'executeConfirmed']
] as const;
const noWritePath = () => {
  for (const n of [...PLANNERS, 'executeConfirmed']) expect(h.writes[n]).not.toHaveBeenCalled();
  expect(h.confirm.createWritePlan).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  h.state.role = null;
  for (const n of PLANNERS) h.writes[n].mockResolvedValue({ accountId: ID });
  h.writes.executeConfirmed.mockResolvedValue({ message: 'Aplicado (simulado).' });
  h.confirm.createWritePlan.mockResolvedValue({ id: ID, accountId: ID, userId: 2 });
  h.confirm.getPlan.mockResolvedValue({ id: ID, accountId: ID, userId: 2 });
});

describe('ADS-V2-PERMISOS · preparar y confirmar solo responsable', () => {
  for (const [name, call, svc] of GATED) {
    it.each([null, 'lector', 'editor'])(`${name}: rol %s rechazado antes del servicio`, async (role) => {
      h.state.role = role;
      expect(await call()).toMatchObject({ ok: false });
      expect(h.requirePermission).toHaveBeenCalledWith('admin');
      noWritePath();
    });
    it.each(['admin', 'super_admin'])(`${name}: rol %s llega al servicio simulado`, async (role) => {
      h.state.role = role;
      expect(await call()).toMatchObject({ ok: true });
      expect(h.writes[svc]).toHaveBeenCalledTimes(1);
      expect(h.writes[svc].mock.calls[0][0]).toBe('tenant-a');
    });
  }

  it('prepara como admin, baja a editor y confirma el mismo billete: no se ejecuta', async () => {
    h.state.role = 'admin';
    const prep = await A.prepareAdsNegativesAction([ID]);
    expect(prep).toMatchObject({ ok: true });
    h.state.role = 'editor';
    expect(await A.confirmAdsWriteAction(ID)).toMatchObject({ ok: false });
    expect(h.writes.executeConfirmed).not.toHaveBeenCalled();
  });
});

describe('ADS-V2-PERMISOS · lo que exige «users» sigue siendo solo super_admin', () => {
  const USERS = [
    [() => A.saveAdsWriteSettingsAction({ writesEnabled: true }), 'saveWriteSettings'],
    [() => A.setAdsAccountWritesAction(ID, true, '2026-12-01'), 'setAccountWrites'],
    [() => A.saveAdsWriteCredentialsAction('x'), 'saveWriteCredentials'],
    [() => A.removeAdsWriteCredentialsAction(), 'removeWriteCredentials'],
    [() => A.setPpcEnabledAction(ID, true), 'setPpcEnabled'],
    [() => A.loadPpcAction(ID, undefined, 18), 'loadPpc']
  ] as const;
  it.each(['admin', 'editor'])('%s no pasa', async (role) => {
    h.state.role = role;
    for (const [call, svc] of USERS) {
      expect(await call()).toMatchObject({ ok: false });
      expect(h.writes[svc]).not.toHaveBeenCalled();
    }
    expect(await A.resolvePpcAction(ID, true, 'comprobado en la cuenta')).toMatchObject({ ok: false });
    expect(h.resolvePpcRecord).not.toHaveBeenCalled();
  });
  it('super_admin sí guarda ajustes (simulado)', async () => {
    h.state.role = 'super_admin';
    expect(await A.saveAdsWriteSettingsAction({ writesEnabled: false })).toMatchObject({ ok: true });
    expect(h.writes.saveWriteSettings).toHaveBeenCalledTimes(1);
  });
  it('cancelar sigue disponible para el editor y no escribe', async () => {
    h.state.role = 'editor';
    expect(await A.cancelAdsWriteAction(ID)).toMatchObject({ ok: true });
    noWritePath();
  });
});
