'use server';

// SEO v2 · novedades, ensayos y aprobación del trimestre (26 dic 2026). No tocan webs de clientes.
import { and, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { publicError } from '@/lib/errors';
import { createExperiment, finishExperiment, matchNews, newsToTasks, reviewNews, startExperiment, type ExperimentInput } from '@/lib/seo/novedades/novedades';
import { approveQuarter } from '@/lib/seo/rumbo/rumbo';

type Res = { ok: true; message: string } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;
const refresh = (projectId?: string) => {
  revalidatePath('/dashboard/seo', 'layout');
  if (projectId) revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
};

export async function reviewNewsAction(id: string, status: 'nueva' | 'tratada' | 'no_aplica'): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(id) || !['nueva', 'tratada', 'no_aplica'].includes(status) || !(await reviewNews(user.tenantId, id, status, user.name ?? user.email))) return { ok: false, error: 'Novedad no encontrada' };
    refresh();
    return { ok: true, message: status === 'nueva' ? 'Vuelve a las nuevas.' : 'Guardado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar') };
  }
}

export async function newsToTasksAction(id: string, projectIds: string[]): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    const ids = Array.isArray(projectIds) ? projectIds.filter((x) => typeof x === 'string' && UUID.test(x)).slice(0, 100) : [];
    if (!UUID.test(id)) return { ok: false, error: 'Novedad no encontrada' };
    if (!ids.length) return { ok: false, error: 'Elige al menos un cliente' };
    const r = await newsToTasks(user.tenantId, id, ids, user.name ?? user.email);
    if (!r) return { ok: false, error: 'Novedad no encontrada' };
    refresh();
    return { ok: true, message: r.created === 1 ? '1 tarea creada.' : `${r.created} tareas creadas.` };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudieron crear las tareas') };
  }
}

export async function matchNewsAction(): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    const r = await matchNews(user.tenantId);
    refresh();
    return { ok: true, message: r.items === 1 ? '1 novedad revisada.' : `${r.items} novedades revisadas.` };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo comprobar a quién afecta') };
  }
}

export async function createExperimentAction(input: ExperimentInput): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!input || !UUID.test(String(input.projectId)) || (input.feedItemId && !UUID.test(String(input.feedItemId)))) return { ok: false, error: 'Elige un cliente' };
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    const r = await createExperiment(user.tenantId, { projectId: input.projectId, feedItemId: input.feedItemId ?? null, title: String(input.title ?? ''), hypothesis: String(input.hypothesis ?? ''), change: String(input.change ?? ''), metric: String(input.metric ?? ''), testUrls: list(input.testUrls), controlUrls: list(input.controlUrls), days: Number(input.days) }, user.name ?? user.email);
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo crear' };
    refresh(input.projectId);
    return { ok: true, message: 'Ensayo propuesto.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo crear el ensayo') };
  }
}

export async function moveExperimentAction(id: string, to: 'empezar' | 'terminar' | 'descartar', conclusion = ''): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(id) || !['empezar', 'terminar', 'descartar'].includes(to)) return { ok: false, error: 'Ensayo no encontrado' };
    const r = to === 'empezar' ? await startExperiment(user.tenantId, id, user.name ?? user.email) : await finishExperiment(user.tenantId, id, String(conclusion), to === 'descartar');
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar' };
    refresh(r.projectId);
    return { ok: true, message: to === 'empezar' ? 'En marcha. La tarea del cambio ya está creada.' : 'Guardado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar el ensayo') };
  }
}

/** Aprueba los meses del trimestre. NO encarga nada ahora: lo hace la pasada diaria, a dos semanas vista (D8). */
export async function approveQuarterAction(projectId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const [p] = UUID.test(projectId) ? await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1) : [];
    if (!p) return { ok: false, error: 'Proyecto no encontrado' };
    const n = await approveQuarter(user.tenantId, projectId, user.name ?? user.email);
    refresh(projectId);
    return { ok: true, message: n ? `${n === 1 ? '1 trabajo aprobado' : `${n} trabajos aprobados`}. Se encargan solos, dos semanas antes.` : 'No quedaba nada por aprobar.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo aprobar el trimestre') };
  }
}
