'use server';

// SEO · contexto del proyecto y qué hacer con cada página. Contarlo y corregir: edición. Encargar que se quiten páginas: dirección.
import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { requirePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { publicError } from '@/lib/errors';
import { corregirPagina, encargarPaginas, entenderContexto, guardarTexto, PaginasError } from '@/lib/seo/paginas/paginas';
import { enqueueJuicios } from '@/lib/seo/inventario/inventario';
import { encargarMudanza } from '@/lib/seo/paginas/mudar';
import { syncTasks } from '@/lib/seo/tareas/tareas';

type Res = { ok: true; message: string; aviso?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const valid = (...ids: unknown[]) => ids.every((x) => typeof x === 'string' && UUID.test(x));
const ownProject = async (tenantId: string, projectId: string) => (await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1)).length > 0;
const refresh = (projectId: string) => revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
const fail = (e: unknown, texto: string): Res => ({ ok: false, error: e instanceof PaginasError ? e.userMessage : publicError(e, texto) });

/** Guarda lo que cuenta la persona y lo lee. También sirve para volver a intentarlo si la lectura falló. */
export async function guardarContextoAction(projectId: string, texto: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(projectId) || typeof texto !== 'string' || !(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    const cambia = await guardarTexto(user.tenantId, projectId, texto, user.name || user.email);
    const { contexto, fallo } = await entenderContexto(user.tenantId, projectId);
    await enqueueJuicios(user.tenantId, projectId);
    refresh(projectId);
    if (!contexto) return { ok: true, message: 'Contexto quitado.' };
    if (fallo && !cambia) return { ok: false, error: 'Brain no ha podido leerlo. Prueba en unos minutos.' };
    return fallo ? { ok: true, message: 'Guardado.', aviso: 'Brain no ha podido leerlo ahora. Lo intentará solo.' } : { ok: true, message: 'Guardado. Vale para la próxima propuesta. Revisa lo que ha entendido Brain.' };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function corregirPaginaAction(projectId: string, pageId: string, decision: 'si' | 'no' | null): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!valid(projectId, pageId) || !(decision === null || decision === 'si' || decision === 'no')) return { ok: false, error: 'Página no encontrada' };
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    await corregirPagina(user.tenantId, projectId, pageId, decision, user.name || user.email);
    refresh(projectId);
    return { ok: true, message: 'Apuntado. El mapa se rehace en unos minutos.' };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function encargarPaginasAction(projectId: string, accion: 'retirar' | 'redirigir', pageIds: string[]): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!valid(projectId) || !['retirar', 'redirigir'].includes(accion) || !Array.isArray(pageIds) || pageIds.length > 100 || !valid(...pageIds)) return { ok: false, error: 'Páginas no válidas' };
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await encargarPaginas(user.tenantId, projectId, accion, pageIds, user.name || user.email);
    if (r.ok) await syncTasks(user.tenantId, projectId).catch((e) => console.error('[seo] tareas tras encargar páginas:', e instanceof Error ? e.message : e));
    refresh(projectId);
    return r.ok ? { ok: true, message: 'Encargado. Ya está en Tareas.' } : { ok: false, error: r.message };
  } catch (e) {
    return fail(e, 'No se pudo encargar');
  }
}

/** Prepara el cambio de dirección de una página. No toca la web: se aprueba viéndolo, en el trabajo que devuelve. */
export async function mudarPaginaAction(projectId: string, pageId: string, final: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('seo');
    if (!valid(projectId, pageId) || typeof final !== 'string') return { ok: false, error: 'Página no encontrada' };
    const r = await encargarMudanza(user.tenantId, projectId, pageId, final.slice(0, 200), { userId: user.id, name: user.name || user.email });
    refresh(projectId);
    return r;
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo preparar el cambio') };
  }
}
