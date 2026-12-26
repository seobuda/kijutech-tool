'use server';

// Programa de reseñas · acciones (26 dic 2026). Solo escriben en Brain: nada sale hacia el cliente.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { addReading, markDelivered, markReminded, reviewPass, setReviewProgram, startReviewProgram } from '@/lib/seo/resenas/programa';
import { syncTasks } from '@/lib/seo/tareas/tareas';

type Res = { ok: true; message: string } | { ok: false; error: string };

async function run(guard: ReturnType<typeof requirePermission>, projectId: string, message: string, fallback: string, fn: (tenantId: string, by: string) => Promise<unknown>): Promise<Res> {
  try {
    const user = await guard;
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return { ok: false, error: 'Proyecto no encontrado' };
    await fn(user.tenantId, user.name ?? user.email);
    revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
    revalidatePath('/dashboard/seo', 'layout');
    return { ok: true, message };
  } catch (e) {
    return { ok: false, error: publicError(e, fallback) };
  }
}
/** Deja la tarea del mes a la vista sin esperar a la pasada diaria. */
async function remind(tenantId: string, projectId: string): Promise<void> {
  if ((await reviewPass(tenantId, projectId)).created) await syncTasks(tenantId, projectId);
}

export async function startReviewProgramAction(projectId: string, input: { votes?: number | null; rating?: number | null; reviewUrl?: string | null }): Promise<Res> {
  return run(requirePermission('edit'), projectId, 'En marcha. Tienes en «Qué hacer» la tarea de entregar el material.', 'No se pudo empezar el programa', async (t, by) => {
    await startReviewProgram(t, projectId, by, input ?? {});
    await remind(t, projectId);
  });
}
export async function setReviewProgramAction(projectId: string, input: { status?: 'activo' | 'pausado' | 'terminado'; reviewUrl?: string | null }): Promise<Res> {
  return run(requirePermission('edit'), projectId, 'Guardado.', 'No se pudo guardar el programa', async (t, by) => {
    await setReviewProgram(t, projectId, input ?? {}, by);
    if (input?.status === 'activo') await remind(t, projectId);
  });
}
export async function addReadingAction(projectId: string, input: { votes: number; rating?: number | null; takenOn?: string | null }): Promise<Res> {
  return run(requirePermission('edit'), projectId, 'Lectura apuntada.', 'No se pudo apuntar la lectura', (t, by) => addReading(t, projectId, input, by));
}
export async function markDeliveredAction(projectId: string): Promise<Res> {
  return run(requirePermission('edit'), projectId, 'Apuntado: material entregado.', 'No se pudo apuntar', (t, by) => markDelivered(t, projectId, by));
}
export async function markRemindedAction(projectId: string): Promise<Res> {
  return run(requirePermission('edit'), projectId, 'Apuntado. El próximo, en 30 días.', 'No se pudo apuntar', (t, by) => markReminded(t, projectId, by));
}
