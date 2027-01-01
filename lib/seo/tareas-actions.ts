'use server';

// SEO v2 · respuestas a las tareas (26 dic 2026). Solo escriben en Brain: ni ClickUp ni webs de clientes.
import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoTasks } from '@/lib/db/schema';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { saveProjectSettings, type SettingsInput } from '@/lib/seo/equipo/equipo';
import { devolverA, pedirADireccion } from '@/lib/seo/tareas/dueno';
import { ponerPiloto, vuelta } from '@/lib/seo/piloto/piloto';
import { pedirABrain } from '@/lib/seo/tareas/ejecucion';
import { acceptTask, enqueueCheck } from '@/lib/seo/tareas/comprobar';
import { answerTask, assignTask, commentTask, logMinutes, markPoint, syncTasks, type Answer } from '@/lib/seo/tareas/tareas';

type Res = { ok: true; message: string } | { ok: false; error: string; faltanPuntos?: number };
const UUID = /^[0-9a-f-]{36}$/i;
const refresh = (projectId?: string) => {
  revalidatePath('/dashboard/seo', 'layout');
  if (projectId) revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
};
const DONE: Record<Answer['kind'], string> = { hecha: 'Hecho. Brain lo está comprobando.', no_problema: 'Apuntado. No vuelve en 90 días.', esperar: 'Pasa a «Esperando».', reabrir: 'Reabierta: vuelve a «Pendiente».', responder: 'Contestado. La tarea vuelve a «Pendiente».' };

type Usuario = Awaited<ReturnType<typeof requirePermission>>;
async function responde(user: Usuario, taskId: string, answer: Answer): Promise<Res> {
  if (!UUID.test(taskId) || !Object.hasOwn(DONE, answer?.kind)) return { ok: false, error: 'Tarea no encontrada' };
  if (answer.kind === 'esperar' && !['hoy_no', 'cliente', 'atascado'].includes(answer.reason)) return { ok: false, error: 'Motivo no válido' };
  const r = await answerTask(user.tenantId, taskId, answer, { name: user.name ?? user.email, userId: user.id });
  if (r.ok && answer.kind === 'responder') await devolverA(user.tenantId, taskId, { name: user.name ?? user.email, userId: user.id }).catch((e) => console.error('[seo] devolver tarea:', e instanceof Error ? e.message : e));
  if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar', ...(r.faltanPuntos ? { faltanPuntos: r.faltanPuntos } : {}) };
  // Si no se puede encolar, lo recoge la pasada de cada media hora.
  if (answer.kind === 'hecha' && !r.closed && r.projectId) await enqueueCheck(user.tenantId, taskId, r.projectId).catch((e) => console.error('[seo] comprobar tarea:', e instanceof Error ? e.message : e));
  refresh(r.projectId);
  return { ok: true, message: r.closed ? 'Hecho y apuntado.' : DONE[answer.kind] };
}

const NO_GUARDADA = 'No se pudo guardar la respuesta';
export async function answerTaskAction(taskId: string, answer: Answer): Promise<Res> {
  try {
    return await responde(await requirePermission('edit'), taskId, answer);
  } catch (e) {
    return { ok: false, error: publicError(e, NO_GUARDADA) };
  }
}
// Las usa la lista común, que no conoce las respuestas de SEO.
export async function doneTaskAction(taskId: string): Promise<Res> {
  try {
    return await responde(await requirePermission('edit'), taskId, { kind: 'hecha' });
  } catch (e) {
    return { ok: false, error: publicError(e, NO_GUARDADA) };
  }
}
export async function undoTaskAction(taskId: string): Promise<Res> {
  try {
    return await responde(await requirePermission('edit'), taskId, { kind: 'reabrir' });
  } catch (e) {
    return { ok: false, error: publicError(e, NO_GUARDADA) };
  }
}

export async function logMinutesAction(taskId: string, minutes: number): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(taskId)) return { ok: false, error: 'Tarea no encontrada' };
    const r = await logMinutes(user.tenantId, taskId, minutes, { name: user.name ?? user.email, userId: user.id });
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar' };
    refresh(r.projectId);
    return { ok: true, message: 'Tiempo apuntado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar el tiempo') };
  }
}

export async function markPointAction(taskId: string, key: string, done: boolean): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(taskId) || typeof key !== 'string' || !key) return { ok: false, error: 'Tarea no encontrada' };
    const r = await markPoint(user.tenantId, taskId, key, done === true, { name: user.name ?? user.email });
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar' };
    refresh(r.projectId);
    return { ok: true, message: done === true ? 'Punto marcado.' : 'Punto desmarcado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar el punto') };
  }
}

export async function commentTaskAction(taskId: string, id: string, text: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(taskId) || !UUID.test(id)) return { ok: false, error: 'Tarea no encontrada' };
    const r = await commentTask(user.tenantId, taskId, id, String(text ?? ''), { name: user.name ?? user.email, userId: user.id });
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar' };
    refresh(r.projectId);
    return { ok: true, message: 'Comentario guardado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar el comentario') };
  }
}

/** «Que lo haga Brain»: el clic es la aprobación de quien lleva la web. Cambia la web del cliente, así que pide ese permiso. */
export async function pedirABrainAction(taskId: string): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!UUID.test(taskId)) return { ok: false, error: 'Tarea no encontrada' };
    const r = await pedirABrain(user.tenantId, taskId, { name: user.name ?? user.email, userId: user.id });
    if (!r.ok) return { ok: false, error: r.error };
    refresh(r.projectId);
    return { ok: true, message: 'Brain ya está con ello.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo encargar a Brain') };
  }
}

/** Encender o apagar el piloto de un cliente: a partir de ahí Brain prepara trabajo sin que nadie lo pida. */
export async function ponerPilotoAction(projectId: string, on: boolean): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!UUID.test(projectId) || !(await ponerPiloto(user.tenantId, projectId, on === true, { userId: user.id, name: user.name ?? user.email }))) return { ok: false, error: 'Proyecto no encontrado' };
    // La primera vuelta, ya: la siguiente llega con la pasada de cada media hora.
    if (on === true) await vuelta(user.tenantId, projectId).catch((e) => console.error('[seo] piloto:', e instanceof Error ? e.message : e));
    refresh(projectId);
    return { ok: true, message: on === true ? 'Encendido.' : 'Apagado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo cambiar el piloto') };
  }
}

/** «Que lo vea Enric». */
export async function pedirADireccionAction(taskId: string, nota: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(taskId)) return { ok: false, error: 'Tarea no encontrada' };
    const r = await pedirADireccion(user.tenantId, taskId, String(nota ?? ''), { name: user.name ?? user.email, userId: user.id });
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar' };
    refresh(r.projectId);
    return { ok: true, message: r.aviso ? 'Enviada, con aviso por Telegram.' : 'Está en su lista. El aviso por Telegram no ha salido.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo enviar') };
  }
}

/** Volver a mirar una tarea hecha que Brain no pudo leer. */
export async function recheckTaskAction(taskId: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    const [t] = UUID.test(taskId) ? await db.select({ projectId: seoTasks.projectId, status: seoTasks.status }).from(seoTasks).where(and(eq(seoTasks.id, taskId), eq(seoTasks.tenantId, user.tenantId))).limit(1) : [];
    if (t?.status !== 'hecha') return { ok: false, error: 'La tarea ya no está en ese estado. Recarga la página.' };
    await enqueueCheck(user.tenantId, taskId, t.projectId);
    return { ok: true, message: 'Comprobando…' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo comprobar la tarea') };
  }
}

/** «Está bien así»: una persona la da por buena con su motivo. */
export async function acceptTaskAction(taskId: string, note: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(taskId)) return { ok: false, error: 'Tarea no encontrada' };
    const r = await acceptTask(user.tenantId, taskId, String(note ?? ''), { name: user.name ?? user.email, userId: user.id });
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar' };
    refresh(r.projectId);
    return { ok: true, message: 'Dada por buena.' };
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
    const user = await requirePermission('seo');
    if (!UUID.test(projectId)) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await saveProjectSettings(user.tenantId, projectId, input, user.name ?? user.email);
    if (!r.ok) return { ok: false, error: r.error ?? 'No se pudo guardar' };
    refresh(projectId);
    return { ok: true, message: r.moved ? `Guardado. ${r.moved === 1 ? 'Una tarea cambia' : `${r.moved} tareas cambian`} de responsable en Brain. En ClickUp, cámbialo allí.` : 'Guardado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudieron guardar los ajustes') };
  }
}
