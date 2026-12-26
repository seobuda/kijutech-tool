'use server';

// SEO v2 · respuestas a las tareas (26 dic 2026). Solo escriben en Brain: ni ClickUp ni webs de clientes.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { saveProjectSettings, type SettingsInput } from '@/lib/seo/equipo/equipo';
import { answerTask, assignTask, syncTasks, type Answer } from '@/lib/seo/tareas/tareas';

type Res = { ok: true; message: string } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;
const refresh = (projectId?: string) => {
  revalidatePath('/dashboard/seo', 'layout');
  if (projectId) revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
};
const DONE: Record<Answer['kind'], string> = { hecha: 'Hecho. Brain lo comprobará.', no_problema: 'Apuntado. No vuelve en 90 días.', esperar: 'Pasa a «Esperando».', reabrir: 'Reabierta: vuelve a «Por hacer».', responder: 'Contestado. La tarea vuelve a «Por hacer».' };

export async function answerTaskAction(taskId: string, answer: Answer): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(taskId) || !Object.hasOwn(DONE, answer?.kind)) return { ok: false, error: 'Tarea no encontrada' };
    if (answer.kind === 'esperar' && !['hoy_no', 'cliente', 'atascado'].includes(answer.reason)) return { ok: false, error: 'Motivo no válido' };
    const r = await answerTask(user.tenantId, taskId, answer, { name: user.name ?? user.email, userId: user.id });
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar' };
    refresh(r.projectId);
    return { ok: true, message: r.closed ? 'Hecho y apuntado.' : DONE[answer.kind] };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar la respuesta') };
  }
}

export async function assignTaskAction(taskId: string, personId: string | null): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(taskId) || (personId && !UUID.test(personId))) return { ok: false, error: 'Tarea no encontrada' };
    const r = await assignTask(user.tenantId, taskId, personId, { name: user.name ?? user.email, userId: user.id });
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo asignar' };
    refresh(r.projectId);
    return { ok: true, message: 'Responsable cambiado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo asignar la tarea') };
  }
}

export async function syncTasksAction(projectId: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(projectId)) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await syncTasks(user.tenantId, projectId);
    refresh(projectId);
    return { ok: true, message: r.created || r.moved ? `${r.created} nuevas · ${r.moved} cambiadas` : 'Todo al día.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudieron actualizar las tareas') };
  }
}

export async function saveSeoSettingsAction(projectId: string, input: SettingsInput): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!UUID.test(projectId)) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await saveProjectSettings(user.tenantId, projectId, input, user.name ?? user.email);
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar' };
    refresh(projectId);
    return { ok: true, message: 'Guardado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudieron guardar los ajustes') };
  }
}
