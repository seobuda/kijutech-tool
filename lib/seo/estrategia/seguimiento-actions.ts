'use server';

// Estrategia SEO · decisiones del seguimiento (26 dic 2026). Cambiar una apuesta es de administrador; comprobar un trabajo y volver a
// mirar los datos, de editor.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { decideChange } from '@/lib/seo/estrategia/cambio';
import { reviewNow } from '@/lib/seo/estrategia/pasada';
import { markChecked } from '@/lib/seo/estrategia/seguimiento';

type Res = { ok: true; message: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (e: unknown, text: string): Res => ({ ok: false, error: e instanceof StrategyError ? e.userMessage : publicError(e, text) });
const refresh = (projectId: string) => {
  revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
  revalidatePath('/dashboard/seo', 'layout');
};

/** «Aceptar» o «Seguir igual» (con motivo) ante un cambio de apuesta. */
export async function decideChangeAction(projectId: string, proposalId: string, accept: boolean, reason: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!UUID.test(projectId) || !UUID.test(proposalId)) return { ok: false, error: 'Propuesta no encontrada' };
    const r = await decideChange(user.tenantId, projectId, proposalId, accept === true, user.name || user.email, String(reason ?? ''));
    refresh(projectId);
    if (accept !== true) return { ok: true, message: 'Se sigue igual. No se vuelve a proponer en 4 semanas.' };
    const n = r.openRequests.length;
    return { ok: true, message: `Apuesta cambiada.${n ? ` ${n === 1 ? 'Hay 1 encargo abierto' : `Hay ${n} encargos abiertos`} en ClickUp que cerrar a mano: ${r.openRequests.map((x) => x.title).join('; ')}.` : ''}`.slice(0, 600) };
  } catch (e) {
    return fail(e, 'No se pudo guardar la decisión');
  }
}

/** Una persona da por comprobado un trabajo que Brain no puede ver. */
export async function markCheckedAction(projectId: string, slotId: string, note: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(projectId) || !UUID.test(slotId)) return { ok: false, error: 'Trabajo no encontrado' };
    await markChecked(user.tenantId, projectId, slotId, { name: user.name || user.email, userId: user.id }, String(note ?? ''));
    refresh(projectId);
    return { ok: true, message: 'Comprobado.' };
  } catch (e) {
    return fail(e, 'No se pudo marcar como comprobado');
  }
}

/** Vuelve a mirar los datos ahora. No encarga nada ni gasta. */
export async function reviewNowAction(projectId: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(projectId)) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await reviewNow(user.tenantId, projectId);
    refresh(projectId);
    return { ok: true, message: r.alerts ? `Revisado: ${r.alerts === 1 ? 'un aviso abierto' : `${r.alerts} avisos abiertos`}.` : 'Revisado: todo en orden.' };
  } catch (e) {
    return fail(e, 'No se pudo revisar');
  }
}
