// SEO · permiso de decidir las estrategias. Lector y editor, nunca; administrador, siempre
// (Enric, 26 dic 2026: se retira la autonomía ganada). Permisos simulados; la acción es la de verdad.
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ perms: [] as string[] }));
vi.mock('@/lib/auth/permissions', async (orig) => {
  const m = await orig<typeof import('@/lib/auth/permissions')>();
  const user = { id: 1, tenantId: '00000000-0000-4000-8000-0000000000aa', name: 'Prueba', email: 'x@kijutech.invalid' };
  return {
    ...m,
    requirePermission: async (p: string) => {
      if (!h.perms.includes(p)) throw new Error('No autorizado');
      return user;
    },
    checkPermission: async (p: string) => (h.perms.includes(p) ? { ok: true, user, roles: [] } : { ok: false, error: 'No autorizado' })
  };
});
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

import { approvePendingAction, approveStrategyAction, cancelCycleAction, editProposalAction, moveTopicAction, proposeStrategyAction, rejectStrategyAction, requestChangesAction, saveGoalAction, setTopicAction } from '@/lib/seo/estrategia-actions';

import { commentTaskAction, doneTaskAction, logMinutesAction, markPointAction, undoTaskAction } from '@/lib/seo/tareas-actions';

const P = '00000000-0000-4000-8000-0000000000bb';
const X = '00000000-0000-4000-8000-0000000000cc';

const goal = { title: 'Más contactos', kpiKey: null, baseline: null, low: null, target: null, high: null, dueOn: '2027-06-30', provisional: true };
const SEEN = '2027-01-01T00:00:00.000Z';
/** Las que deciden: solo administrador. */
const decide = () => [
  proposeStrategyAction(P),
  saveGoalAction(P, goal),
  approveStrategyAction(P, X, SEEN),
  approvePendingAction(P, X),
  requestChangesAction(P, X, { bets: ['local_ficha_resenas'], topics: [], note: null }, SEEN),
  rejectStrategyAction(P, X, 'no toca'),
  editProposalAction(P, X, { type: 'quitar_apuesta', bet: 'x' }, SEEN),
  cancelCycleAction(P, X, 'no toca')
];
const NOT_FOUND = /no encontrad/;

describe('Estrategia SEO: quién decide', () => {
  it('un lector no puede nada', async () => {
    h.perms = ['view'];
    for (const r of await Promise.all([...decide(), setTopicAction(P, X, { title: 'Tema', keyword: 'tema' }, ''), moveTopicAction(P, X, '2027-01-04')])) {
      expect(r.ok).toBe(false);
      expect(r).not.toMatchObject({ error: expect.stringMatching(NOT_FOUND) });
    }
  });
  it('un editor cambia temas y semanas, pero no propone ni decide', async () => {
    h.perms = ['view', 'edit'];
    for (const r of await Promise.all(decide())) {
      expect(r.ok).toBe(false);
      expect(r).not.toMatchObject({ error: expect.stringMatching(NOT_FOUND) });
    }
    // Aquí sí pasa el permiso y se para en el proyecto, que no es suyo.
    expect(await setTopicAction(P, X, { title: 'Tema', keyword: 'tema' }, '')).toEqual({ ok: false, error: 'Trabajo no encontrado' });
    expect(await moveTopicAction(P, X, '2027-01-04')).toEqual({ ok: false, error: 'Trabajo no encontrado' });
  });
  it.each([['un administrador', ['view', 'edit', 'seo', 'admin']], ['el responsable de SEO', ['view', 'edit', 'seo']]])('%s pasa siempre el permiso y se para en el proyecto, que no es suyo', async (_quien, perms) => {
    h.perms = perms;
    for (const r of await Promise.all(decide())) expect(r).toEqual({ ok: false, error: expect.stringMatching(NOT_FOUND) });
  });
});

describe('Tareas: un lector no marca, ni comenta, ni reabre', () => {
  const todas = () => [doneTaskAction(X), undoTaskAction(X), markPointAction(X, 'a', true), commentTaskAction(X, P, 'hola'), logMinutesAction(X, 30)];
  it('lo para el servidor, no la pantalla', async () => {
    h.perms = ['view'];
    for (const r of await Promise.all(todas())) expect(r).toEqual({ ok: false, error: expect.not.stringMatching(/no encontrada|ha cambiado|ya no está|ya estaba/) });
  });
  it('un editor pasa el permiso y se para en la tarea, que no es suya', async () => {
    h.perms = ['view', 'edit'];
    for (const r of await Promise.all(todas())) expect(r).toEqual({ ok: false, error: expect.stringMatching(/no encontrada|ha cambiado|ya no está|ya estaba/) });
  });
});
