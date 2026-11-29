'use server';

// Google Ads · tanda 6 (6.1 y 6.3): acciones de la vista previa de los avisos y de la lista del día de la cuenta real. Las
// dos son de administración (comprobado en el servidor antes de hacer nada). Ninguna cambia un umbral, envía un aviso ni
// llama a Google: «qué habrías perdido» solo lee lo ya descargado y la marca de un paso solo guarda quién y cuándo.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';
import { computeWhatIf, PreviewError, type WhatIfResult } from '@/lib/ads/previa';
import { DayZeroError, markDayZeroStep, setPurgeEnabled } from '@/lib/ads/dia-cero';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** «Ver qué habrías perdido»: repite la regla 90 días con el umbral de hoy y con `to`, y compara. No cambia nada. */
export async function computeAdsWhatIfAction(kind: string, rule: string, to: number): Promise<Ok<{ result: WhatIfResult }>> {
  try {
    const user = await requirePermission('admin');
    const k = String(kind ?? '');
    if (!Object.hasOwn(KIND_INFO, k)) return { ok: false, error: 'Aviso no encontrado.' };
    const v = Number(to);
    if (!Number.isFinite(v)) return { ok: false, error: 'Escribe un valor (p. ej. 0,8).' };
    const r = String(rule ?? '');
    if (!/^[a-z_]{1,40}$/.test(r)) return { ok: false, error: 'Regla no encontrada.' };
    return { ok: true, result: await computeWhatIf(user.tenantId, k as FindingKind, r, v) };
  } catch (e) {
    return { ok: false, error: e instanceof PreviewError ? e.userMessage : publicError(e, 'No se pudo calcular la vista previa') };
  }
}

/** Marca (o desmarca) un paso del día de la cuenta real que solo puede comprobar una persona. */
export async function markAdsDayZeroStepAction(stepId: string, done: boolean): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const id = String(stepId ?? '').slice(0, 40);
    if (!/^[a-z0-9_]+$/.test(id)) return { ok: false, error: 'Paso no encontrado.' };
    await markDayZeroStep(user.tenantId, id, Boolean(done), (user.name || user.email).slice(0, 120));
    revalidatePath('/dashboard/ads/ajustes/dia-cero');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof DayZeroError ? e.userMessage : publicError(e, 'No se pudo guardar el paso') };
  }
}

/**
 * Lote final: enciende o apaga las dos purgas semanales (borran filas de políticas y de entregas de avisos). Apagadas por
 * defecto, hasta el OK de Enric; solo un administrador.
 */
export async function setAdsPurgeEnabledAction(on: boolean): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    await setPurgeEnabled(user.tenantId, on === true, (user.name || user.email).slice(0, 120));
    revalidatePath('/dashboard/ads/ajustes/dia-cero');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof DayZeroError ? e.userMessage : publicError(e, 'No se pudo cambiar la purga') };
  }
}
