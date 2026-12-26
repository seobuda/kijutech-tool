'use server';

// Estrategia SEO · lo que debe el cliente: lo apunta y lo marca quien edita (26 dic 2026). No envía nada.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { addNeed, setNeed } from '@/lib/seo/estrategia/necesidades';

type Res = { ok: true; message: string } | { ok: false; error: string };
const UUID = /^[0-9a-f-]{36}$/i;

export async function setNeedAction(projectId: string, needId: string, input: { status?: 'pendiente' | 'recibido' | 'descartado'; note?: string | null; dueOn?: string | null }): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(projectId) || !UUID.test(needId)) return { ok: false, error: 'No encontrado' };
    await setNeed(user.tenantId, projectId, needId, input ?? {}, user.name ?? user.email);
    revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
    return { ok: true, message: input?.status === 'recibido' ? 'Apuntado como recibido.' : 'Guardado.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar') };
  }
}

export async function addNeedAction(projectId: string, input: { title: string; dueOn?: string | null; detail?: string | null; bet?: string | null }): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(projectId)) return { ok: false, error: 'Proyecto no encontrado' };
    await addNeed(user.tenantId, projectId, input, user.name ?? user.email);
    revalidatePath(`/dashboard/projects/${projectId}`, 'layout');
    return { ok: true, message: 'Añadido a lo que debe el cliente.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo añadir') };
  }
}
