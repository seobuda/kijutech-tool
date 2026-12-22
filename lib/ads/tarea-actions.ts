'use server';

// Google Ads v2 · responder una tarea entera (puede agrupar varios avisos). Usa el motor de siempre aviso a aviso y cuenta la
// verdad: en cuántos se ha guardado y por qué no en los demás. Permiso «edit». No escribe en Google Ads.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { AdsDecisionError, reopenFinding, respondToFinding } from '@/lib/ads/decisions';
import { limpiaAvisos, permitidaEnGrupo, resumeRespuestas, type ResultadoAviso, type ResultadoTarea } from '@/lib/ads/tarea-respuesta';

const texto = (e: unknown, si: string) => (e instanceof AdsDecisionError ? e.userMessage : publicError(e, si));
const nada = (mensaje: string): ResultadoTarea => ({ ok: false, guardados: [], total: 0, mensaje });

async function aviso(id: string, si: string, f: () => Promise<{ message: string }>): Promise<ResultadoAviso> {
  try {
    return { id, ok: true, texto: (await f()).message };
  } catch (e) {
    return { id, ok: false, texto: texto(e, si) };
  }
}

export async function respondTareaAction(avisoIds: string[], respuesta: string, input: { reason?: string | null; until?: string | null; days?: number | null } = {}): Promise<ResultadoTarea> {
  try {
    const user = await requirePermission('edit');
    const ids = limpiaAvisos(avisoIds);
    if (!permitidaEnGrupo(respuesta, ids.length)) return nada('Esta tarea agrupa varios avisos. Encárgalo desde el aviso concreto.');
    const clean = { reason: input?.reason ? String(input.reason).slice(0, 500) : null, until: input?.until ? String(input.until).slice(0, 10) : null, days: input?.days === undefined || input?.days === null ? null : Number(input.days) };
    const rs: ResultadoAviso[] = [];
    // Uno detrás de otro: cada respuesta lee y escribe el estado de su causa.
    for (const id of ids) rs.push(await aviso(id, 'No se pudo guardar la respuesta.', () => respondToFinding(user.tenantId, user, id, String(respuesta ?? ''), clean)));
    revalidatePath('/dashboard/ads', 'layout');
    return resumeRespuestas(rs);
  } catch (e) {
    return nada(texto(e, 'No se pudo guardar la respuesta.'));
  }
}

export async function reabrirTareaAction(avisoIds: string[]): Promise<ResultadoTarea> {
  try {
    const user = await requirePermission('edit');
    const rs: ResultadoAviso[] = [];
    for (const id of limpiaAvisos(avisoIds)) rs.push(await aviso(id, 'No se pudo deshacer.', () => reopenFinding(user.tenantId, user, id)));
    revalidatePath('/dashboard/ads', 'layout');
    return resumeRespuestas(rs);
  } catch (e) {
    return nada(texto(e, 'No se pudo deshacer.'));
  }
}
