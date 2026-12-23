'use server';

// Google Ads v2 · responder una tarea entera (puede agrupar varios avisos). Usa el motor de siempre aviso a aviso y cuenta la
// verdad: en cuántos se ha guardado y por qué no en los demás. Permiso «edit». No escribe en Google Ads.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { AdsDecisionError, reopenFinding, respondToFinding } from '@/lib/ads/decisions';
import { avisosGuardados } from '@/lib/ads/tarea-contexto';
import { comprobacionRapida, limpiaAvisos, MAX_AVISOS, permitidaEnGrupo, resumenDe, resumeRespuestas, type ResultadoAviso, type ResultadoTarea } from '@/lib/ads/tarea-respuesta';

const texto = (e: unknown, si: string) => (e instanceof AdsDecisionError ? e.userMessage : publicError(e, si));
const DEMASIADOS = (n: number) => `Son ${n} avisos y el máximo por respuesta es ${MAX_AVISOS}. No se ha guardado nada: responde en cada aviso.`;
const nada = (mensaje: string): ResultadoTarea => ({ ok: false, guardados: [], total: 0, mensaje });

async function aviso(id: string, si: string, f: () => Promise<{ message: string }>): Promise<ResultadoAviso> {
  try {
    return { id, ok: true, texto: (await f()).message };
  } catch (e) {
    return { id, ok: false, texto: texto(e, si) };
  }
}

export async function respondTareaAction(avisoIds: string[], respuesta: string, input: { reason?: string | null; until?: string | null; days?: number | null; /** «Falsa alarma» de un clic: el motivo lo pone el servidor según lo que falla. */ rapida?: boolean } = {}): Promise<ResultadoTarea> {
  try {
    const user = await requirePermission('edit');
    const ids = limpiaAvisos(avisoIds);
    if (ids.length > MAX_AVISOS) return nada(DEMASIADOS(ids.length));
    const resumen = resumenDe(await avisosGuardados(user.tenantId, ids));
    if (!permitidaEnGrupo(respuesta, resumen)) return nada(respuesta === 'encargar' ? 'Esta tarea agrupa varios avisos. Encárgalo desde el aviso concreto.' : 'Esta tarea agrupa varias cosas que comprobar. Descarta cada una desde su aviso.');
    const rapida = input?.rapida ? comprobacionRapida(resumen) : null;
    if (input?.rapida && (!rapida || respuesta !== 'no_es_problema')) return nada('Esta tarea no se puede cerrar con un clic. Responde en cada aviso.');
    const clean = { reason: rapida ? rapida.motivo : input?.reason ? String(input.reason).slice(0, 500) : null, until: input?.until ? String(input.until).slice(0, 10) : null, days: input?.days === undefined || input?.days === null ? null : Number(input.days) };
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
    const ids = limpiaAvisos(avisoIds);
    if (ids.length > MAX_AVISOS) return nada(DEMASIADOS(ids.length));
    const rs: ResultadoAviso[] = [];
    for (const id of ids) rs.push(await aviso(id, 'No se pudo deshacer.', () => reopenFinding(user.tenantId, user, id)));
    revalidatePath('/dashboard/ads', 'layout');
    return resumeRespuestas(rs);
  } catch (e) {
    return nada(texto(e, 'No se pudo deshacer.'));
  }
}
