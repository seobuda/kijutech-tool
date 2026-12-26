'use server';

// Estrategia SEO · dudas: escribe quien edita y contesta un administrador (26 dic 2026).
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { addNote, answerNote } from '@/lib/seo/estrategia/notas';

type Res = { ok: true; message: string } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;

export async function addNoteAction(projectId: string, input: { bet: string | null; body: string }): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(projectId)) return { ok: false, error: 'Proyecto no encontrado' };
    await addNote(user.tenantId, projectId, input, { name: user.name ?? user.email, userId: user.id });
    revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
    return { ok: true, message: 'Duda guardada.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar la duda') };
  }
}

export async function answerNoteAction(projectId: string, noteId: string, answer: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!UUID.test(projectId) || !UUID.test(noteId)) return { ok: false, error: 'Duda no encontrada' };
    await answerNote(user.tenantId, projectId, noteId, answer, user.name ?? user.email);
    revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
    return { ok: true, message: 'Respuesta guardada.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar la respuesta') };
  }
}
