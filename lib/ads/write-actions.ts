'use server';

// Acciones web de las escrituras acotadas en Google Ads (paquete C; diseño «Paso escritura»). Todas comprueban el permiso
// en el servidor antes de hacer nada:
//  - Aplicar negativas y deshacer: «edit» + estar en la lista de personas que pueden escribir + aprobación registrada en
//    cada propuesta (lo comprueba writes.ts).
//  - Interruptores, límites, credencial de escritura, interruptor por cuenta y reanudar a mano: «admin».
// La credencial de escritura nunca vuelve al navegador (solo una pista enmascarada).
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { AdsApiError } from '@/lib/ads/client';
import { AdsWriteError, applyNegatives, removeWriteCredentials, resumePauseManually, saveWriteCredentials, saveWriteSettings, setAccountWrites, undoNegatives, type WriteSettingsInput } from '@/lib/ads/writes';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof AdsWriteError ? e.userMessage : e instanceof AdsApiError ? e.message : publicError(e, fallback) });
const isId = (x: unknown) => /^[0-9a-f-]{36}$/i.test(String(x ?? ''));
const refresh = (accountId?: string | null) => {
  for (const p of ['/dashboard/ads', '/dashboard/ads/ajustes']) revalidatePath(p);
  if (accountId) {
    revalidatePath(`/dashboard/ads/cuentas/${accountId}`);
    revalidatePath(`/dashboard/ads/cuentas/${accountId}/terminos`);
  }
};

/** «Aplicar en Google Ads» las negativas aprobadas de UNA cuenta (decisión 9). */
export async function applyAdsNegativesAction(ids: string[]): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const list = (Array.isArray(ids) ? ids : []).map(String).filter(isId);
    if (!list.length) return { ok: false, error: 'No hay negativas elegidas.' };
    const r = await applyNegatives(user.tenantId, user, list);
    refresh();
    return { ok: true, message: r.message };
  } catch (e) {
    return fail(e, 'No se pudieron aplicar las negativas');
  }
}

/** «Deshacer» una aplicación de la herramienta: quita exactamente lo que creó. */
export async function undoAdsNegativesAction(writeId: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    if (!isId(writeId)) return { ok: false, error: 'Esa aplicación no existe.' };
    const r = await undoNegatives(user.tenantId, user, String(writeId));
    refresh();
    return { ok: true, message: r.message };
  } catch (e) {
    return fail(e, 'No se pudo deshacer');
  }
}

export async function saveAdsWriteCredentialsAction(text: string): Promise<Ok<{ hint: string }>> {
  try {
    const user = await requirePermission('admin');
    const r = await saveWriteCredentials(user.tenantId, String(text ?? ''), user);
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo guardar la credencial de escritura');
  }
}

export async function removeAdsWriteCredentialsAction(): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    await removeWriteCredentials(user.tenantId, user);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo quitar la credencial de escritura');
  }
}

/** Interruptor general, por capacidad, límites, URL de control y personas que pueden escribir. */
export async function saveAdsWriteSettingsAction(input: WriteSettingsInput): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const clean: WriteSettingsInput = {};
    if (input && typeof input === 'object') {
      for (const k of ['writesEnabled', 'negativesEnabled', 'pauseEnabled'] as const) if (k in input) clean[k] = Boolean(input[k]);
      for (const k of ['maxNegativesPerClick', 'maxPausesPerDay'] as const) if (k in input) clean[k] = Number(input[k]);
      if ('controlUrl' in input) clean.controlUrl = String(input.controlUrl ?? '');
      if (Array.isArray(input.writerUserIds)) clean.writerUserIds = input.writerUserIds.map(Number);
    }
    await saveWriteSettings(user.tenantId, clean, user);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudieron guardar las escrituras');
  }
}

/** Interruptor por cuenta de Ads (encenderlo pide la fecha en que se avisó al cliente). */
export async function setAdsAccountWritesAction(accountId: string, enabled: boolean, clientNotifiedOn: string | null): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    if (!isId(accountId)) return { ok: false, error: 'Esa cuenta no existe.' };
    await setAccountWrites(user.tenantId, String(accountId), Boolean(enabled), clientNotifiedOn ? String(clientNotifiedOn) : null, user);
    refresh(String(accountId));
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo cambiar la cuenta');
  }
}

/** «Reanudar» a mano una campaña que pausó la herramienta (funciona aunque las escrituras estén apagadas). */
export async function resumeAdsPauseAction(pauseId: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    if (!isId(pauseId)) return { ok: false, error: 'Esa pausa no existe.' };
    const r = await resumePauseManually(user.tenantId, user, String(pauseId));
    refresh();
    return { ok: true, message: r.message };
  } catch (e) {
    return fail(e, 'No se pudo reanudar');
  }
}
