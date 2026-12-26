// SEO · Jefe SEO D6 (revisor): permiso de decidir las estrategias del Jefe. Lector y editor, nunca; administrador, siempre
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

import { approveStrategyAction, editProposalAction, moveTopicAction, proposeStrategyAction, rejectStrategyAction, requestChangesAction, saveGoalAction, setTopicAction } from '@/lib/seo/estrategia-actions';
import { decideCycleAction } from '@/lib/seo/jefe-actions';

const P = '00000000-0000-4000-8000-0000000000bb';
const X = '00000000-0000-4000-8000-0000000000cc';

describe('Jefe SEO D6: quién decide las estrategias del Jefe', () => {
  it('un lector no puede', async () => {
    h.perms = ['view'];
    const r = await decideCycleAction(P, X, true, '');
    expect(r.ok).toBe(false);
  });
  it('un editor no puede, por muchas que se hayan acertado', async () => {
    h.perms = ['view', 'edit'];
    const r = await decideCycleAction(P, X, true, '');
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/administrador/) });
  });
  it('la propuesta nueva: un editor cambia temas y semanas, pero no propone ni decide', async () => {
    h.perms = ['view', 'edit'];
    const goal = { title: 'Más contactos', kpiKey: null, baseline: null, low: null, target: null, high: null, dueOn: '2027-06-30', provisional: true };
    for (const r of [await proposeStrategyAction(P), await saveGoalAction(P, goal), await approveStrategyAction(P, X), await requestChangesAction(P, X, 'quita la ficha'), await rejectStrategyAction(P, X, 'no toca'), await editProposalAction(P, X, { type: 'quitar_apuesta', bet: 'x' })]) {
      expect(r.ok).toBe(false);
      expect(r).not.toMatchObject({ error: expect.stringMatching(/no encontrad/) });
    }
    // Aquí sí pasa el permiso y se para en el proyecto, que no es suyo.
    expect(await setTopicAction(P, X, { title: 'Tema', keyword: 'tema' }, '')).toEqual({ ok: false, error: 'Trabajo no encontrado' });
    expect(await moveTopicAction(P, X, '2027-01-04')).toEqual({ ok: false, error: 'Trabajo no encontrado' });
  });
  it('un administrador pasa siempre', async () => {
    h.perms = ['view', 'edit', 'admin'];
    const r = await decideCycleAction(P, X, true, '');
    expect(r).toEqual({ ok: false, error: 'Propuesta no encontrada' });
  });
});
