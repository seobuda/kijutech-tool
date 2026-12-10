'use server';

// Acciones de «vídeo de ClickUp → borrador de conocimiento» (10 dic 2026). Solo admin. Solo encolan: el trabajo pesado lo
// hace el trabajador de la cola del núcleo y el resultado se ve en Conocimiento (pestaña «Pendientes de revisar»).
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { getAuto, num } from '@/lib/operaciones/automations';
import { enqueueVideoBatch, enqueueVideoConversion, KbVideoError } from '@/lib/operaciones/kb-videos';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function limits(tenantId: string) {
  const auto = await getAuto(tenantId, 'kb_videos');
  return { maxBytes: num(auto, 'maxMb') * 1024 * 1024, maxUsd: num(auto, 'maxCentsRun') / 100 };
}

/** «Convertir vídeo en borrador» en la ficha de una entrada. */
export async function convertVideoAction(articleId: string): Promise<Ok<{ created: boolean }>> {
  try {
    const user = await requirePermission('admin');
    if (!/^[0-9a-f-]{36}$/i.test(articleId)) return { ok: false, error: 'Entrada no válida' };
    const { maxBytes } = await limits(user.tenantId);
    const r = await enqueueVideoConversion(user.tenantId, articleId, user.id, maxBytes);
    revalidatePath(`/dashboard/conocimiento/${articleId}`);
    return { ok: true, created: r.created };
  } catch (e) {
    return { ok: false, error: e instanceof KbVideoError ? e.userMessage : publicError(e, 'No se pudo encolar la conversión') };
  }
}

/** «Probar con 5»: una tanda de 5 vídeos con el tope de gasto del panel (aunque la automatización esté apagada). */
export async function tryVideoBatchAction(): Promise<Ok<{ created: boolean }>> {
  try {
    const user = await requirePermission('admin');
    const { maxBytes, maxUsd } = await limits(user.tenantId);
    const r = await enqueueVideoBatch(user.tenantId, { limit: 5, maxUsd, maxBytes, userId: user.id });
    revalidatePath('/dashboard/conocimiento');
    return { ok: true, created: r.created };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo encolar la tanda') };
  }
}
