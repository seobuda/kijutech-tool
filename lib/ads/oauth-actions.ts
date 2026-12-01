'use server';

// Acciones web de la conexión «Conectar con Google» de Google Ads (30 nov 2026). Todas son de super_admin (permiso
// «users»: G3 de la auditoría), porque el permiso de Google Ads puede escribir: cliente OAuth, desconectar, buscar las
// cuentas que ve el correo y «Guardar conexión» con las elegidas. El conectar y la vuelta van por rutas
// (app/api/ads/google/…), con el mismo permiso. Nada de esto escribe en Google Ads; los secretos nunca vuelven al navegador.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { AdsApiError } from '@/lib/ads/client';
import { AdsSettingsError, disconnectOAuth, removeOAuthClient, saveOAuthClient } from '@/lib/ads/settings';
import { discoverOAuthAccounts, saveAccountChoice } from '@/lib/ads/oauth-discovery';
import { syncSchedules } from '@/lib/ads/sync';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof AdsSettingsError ? e.userMessage : e instanceof AdsApiError ? e.message : publicError(e, fallback) });
const who = (u: { name: string | null; email: string }) => (u.name || u.email).slice(0, 120);
const refresh = () => ['/dashboard/ads', '/dashboard/ads/ajustes', '/dashboard/ads/ajustes/conexion'].forEach((p) => revalidatePath(p));

export async function saveAdsOAuthClientAction(clientId: string, clientSecret: string): Promise<Ok> {
  try {
    const user = await requirePermission('users');
    await saveOAuthClient(user.tenantId, String(clientId ?? ''), String(clientSecret ?? ''), who(user));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar el cliente OAuth');
  }
}

export async function removeAdsOAuthClientAction(): Promise<Ok> {
  try {
    const user = await requirePermission('users');
    await removeOAuthClient(user.tenantId, who(user));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo quitar el cliente OAuth');
  }
}

/** «Desconectar»: revoca el permiso en Google y borra el token; la descarga se apaga si no queda otra credencial. */
export async function disconnectAdsGoogleAction(): Promise<Ok<{ revoked: boolean }>> {
  try {
    const user = await requirePermission('users');
    const r = await disconnectOAuth(user.tenantId, who(user));
    await syncSchedules(user.tenantId);
    refresh();
    return { ok: true, revoked: r.revoked };
  } catch (e) {
    return fail(e, 'No se pudo desconectar');
  }
}

/** «Buscar cuentas»: lo que ve ahora el correo conectado (MCC, sub-MCC y cuentas sueltas). Solo lectura. */
export async function discoverAdsAccountsAction(): Promise<Ok<{ visible: number; managers: number; lost: string[]; failed: string[]; failedReason: string | null }>> {
  try {
    const user = await requirePermission('users');
    const r = await discoverOAuthAccounts(user.tenantId);
    refresh();
    return { ok: true, visible: r.visible, managers: r.managers, lost: r.lostTracked, failed: r.failed, failedReason: r.failedReason };
  } catch (e) {
    return fail(e, 'No se pudieron buscar las cuentas');
  }
}

/** «Guardar conexión»: se siguen las elegidas (con su MCC de acceso); las desmarcadas dejan de seguirse (nada se borra). */
export async function saveAdsAccountChoiceAction(customerIds: string[]): Promise<Ok<{ followed: number; added: number; unfollowed: number }>> {
  try {
    const user = await requirePermission('users');
    const r = await saveAccountChoice(user.tenantId, Array.isArray(customerIds) ? customerIds.map(String) : []);
    await syncSchedules(user.tenantId);
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo guardar la elección de cuentas');
  }
}
