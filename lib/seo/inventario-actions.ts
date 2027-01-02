'use server';

// SEO v2 · acciones del mapa de contenidos (26 dic 2026). Solo escriben en Brain: ni webs de clientes ni ClickUp.
import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { requirePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { publicError } from '@/lib/errors';
import { avanzarYa } from '@/lib/seo/articulos/articulos';
import { correctPage, decideOverlap, decideProposal, enqueueInventory, setLinkStatus, type PagePatch } from '@/lib/seo/inventario/inventario';

type Result = { ok: true; message: string; id?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const valid = (...ids: unknown[]) => ids.every((x) => typeof x === 'string' && UUID.test(x));
const refresh = (projectId: string) => revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
const ownProject = async (tenantId: string, projectId: string) => (await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1)).length > 0;

export async function refreshInventoryAction(projectId: string): Promise<Result> {
  try {
    const user = await requirePermission('edit');
    if (!valid(projectId) || !(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    await enqueueInventory(user.tenantId, projectId);
    refresh(projectId);
    return { ok: true, message: 'En marcha. Tarda unos minutos.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo actualizar el mapa') };
  }
}

export async function correctPageAction(projectId: string, pageId: string, patch: PagePatch): Promise<Result> {
  try {
    const user = await requirePermission('edit');
    if (!valid(projectId, pageId) || !patch || typeof patch !== 'object' || (patch.parentId != null && !valid(patch.parentId))) return { ok: false, error: 'Página no encontrada' };
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    // Solo los campos previstos: lo que llegue de más del navegador se ignora.
    const clean: PagePatch = patch.automatic ? { automatic: true } : { ...(patch.pageType !== undefined && { pageType: patch.pageType }), ...(patch.intent !== undefined && { intent: patch.intent }), ...(patch.role !== undefined && { role: patch.role }), ...(patch.parentId !== undefined && { parentId: patch.parentId }) };
    const r = await correctPage(user.tenantId, projectId, pageId, clean);
    if (!r.ok) return r;
    // Un cambio de papel mueve a sus vecinas, enlaces y propuestas: se recalcula en la cola.
    await enqueueInventory(user.tenantId, projectId);
    refresh(projectId);
    return { ok: true, message: patch.automatic ? 'Vuelve al cálculo automático.' : 'Guardado. Brain ya no lo cambiará.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo corregir la página') };
  }
}

export async function decideOverlapAction(projectId: string, id: string, decision: 'unir' | 'diferenciar' | 'dejar' | null, note?: string): Promise<Result> {
  try {
    const user = await requirePermission('edit');
    if (!valid(projectId, id) || !(decision === null || ['unir', 'diferenciar', 'dejar'].includes(decision))) return { ok: false, error: 'Decisión no válida' };
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await decideOverlap(user.tenantId, projectId, id, decision, user.name ?? user.email, typeof note === 'string' ? note : null);
    if (!r.ok) return r;
    refresh(projectId);
    return { ok: true, message: decision === null ? 'Decisión deshecha.' : decision === 'dejar' ? 'Se quedan así.' : 'Decidido. Saldrá en «Qué hacer».' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar la decisión') };
  }
}

export async function setLinkStatusAction(projectId: string, id: string, status: 'propuesto' | 'hecho' | 'descartado'): Promise<Result> {
  try {
    const user = await requirePermission('edit');
    if (!valid(projectId, id) || !['propuesto', 'hecho', 'descartado'].includes(status)) return { ok: false, error: 'Enlace no encontrado' };
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await setLinkStatus(user.tenantId, projectId, id, status);
    if (!r.ok) return r;
    refresh(projectId);
    return { ok: true, message: status === 'hecho' ? 'Hecho. Se comprueba en el próximo rastreo.' : status === 'descartado' ? 'Descartado.' : 'Vuelve a la lista.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar el enlace') };
  }
}

export async function decideProposalAction(projectId: string, id: string, decision: 'aprobada' | 'descartada' | 'propuesta'): Promise<Result> {
  try {
    const user = await requirePermission('edit');
    if (!valid(projectId, id) || !['aprobada', 'descartada', 'propuesta'].includes(decision)) return { ok: false, error: 'Propuesta no encontrada' };
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await decideProposal(user.tenantId, projectId, id, decision, user.name ?? user.email);
    if (!r.ok) return r;
    // Si no entra en la cola, lo coge la pasada de cada 10 minutos.
    if (decision === 'aprobada') await avanzarYa(user.tenantId).catch((e) => console.error('[seo] empezar el artículo:', e instanceof Error ? e.message : e));
    refresh(projectId);
    return { ok: true, id: r.id, message: decision === 'aprobada' ? 'Aprobada. Brain empieza en unos minutos.' : decision === 'descartada' ? 'Descartada.' : 'Vuelve a las propuestas.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar la decisión') };
  }
}
