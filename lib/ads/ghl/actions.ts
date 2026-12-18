'use server';

// Acciones web de GoHighLevel multiformulario en Google Ads (ADS-17-GHL, 17 dic 2026). Todas comprueban el permiso en el
// servidor antes de nada:
//  - view: leer la configuración y usar el simulador (en memoria: no guarda ni llama a nadie).
//  - edit: volver a leer la lista de formularios de GoHighLevel (lectura, forms.readonly).
//  - admin: guardar el reparto de formularios (cambia qué leads entran en Ads; igual que los interruptores de leads).
// Nunca devuelven el token, el id de la subcuenta ni datos de contactos. Ninguna escribe en Google Ads ni en GoHighLevel.
import { revalidatePath } from 'next/cache';
import { getAccount } from '@/lib/ads/store';
import { mergeAccountForms } from '@/lib/ads/ghl/account-scope';
import { connectGoHighLevel, ConnectionError } from '@/lib/core/connections';
import { ADS_GHL_CONSUMER, mappingsToRoutes } from '@/lib/ads/ghl/rules';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { AdsGhlError, getAdsGhlView, refreshAdsGhlForms, saveAdsGhlMappings, simulateAdsGhl, type AdsGhlView } from '@/lib/ads/ghl/store';
import type { MappingError, SimResult } from '@/lib/ads/ghl/rules';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string; errors?: MappingError[] };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (e: unknown, fallback: string): { ok: false; error: string; errors?: MappingError[] } =>
  e instanceof AdsGhlError ? { ok: false, error: e.userMessage, ...(e.errors.length ? { errors: e.errors } : {}) } : { ok: false, error: publicError(e, fallback) };
const who = (u: { name: string | null; email: string }) => (u.name || u.email).slice(0, 120);
/** Tope del cuerpo que acepta el simulador (envíos sintéticos pegados desde la pantalla). */
const SIM_MAX_BYTES = 300_000;

export async function connectAccountFormsAction(accountId:string, clientId:string, locationId:string, token:string, formId:string):Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const account = UUID.test(accountId) && await getAccount(user.tenantId, accountId);
    if (!account || account.simulated || !clientId || account.clientId !== clientId || !formId.trim() || !token.trim())
      return {ok:false,error:'Comprueba la cuenta y los datos de conexión.'};
    await connectGoHighLevel(user.tenantId,clientId,{locationId,token},who(user),{
      consumer:ADS_GHL_CONSUMER, routes:mappingsToRoutes([{formId:formId.trim(),accountId:account.id, campaignNativeId:null}])
    });
    revalidatePath(`/dashboard/ads/cuentas/${accountId}/integraciones`);
    return {ok:true};
  } catch(e) {
    return {ok:false,error:e instanceof ConnectionError ? e.userMessage : 'No se pudo confirmar la conexión. Recarga antes de repetir.'};
  }
}

export async function saveAccountFormsAction(accountId: string, clientId: string, version: number, selected: unknown): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const account = UUID.test(accountId) && await getAccount(user.tenantId, accountId);
    if (!account || account.simulated || !clientId || account.clientId !== clientId) return { ok:false, error:'Cuenta no disponible.' };
    const view = await getAdsGhlView(user.tenantId, clientId);
    if (view.version !== version || view.connection.status !== 'ok' || view.orphanMappings.length || view.connection.formsTruncated)
      return { ok:false, error:'Actualiza los formularios y revisa el reparto del cliente antes de guardar.' };
    let rows;
    try { rows = mergeAccountForms(view.forms, account.id, selected); }
    catch { return { ok:false, error:'Revisa los formularios. Alguno ya no está disponible para esta cuenta.' }; }
    if (!rows.length) return { ok:false, error:'Quitar el último filtro afectaría a todo el cliente. Revisa el reparto en Leads.' };
    await saveAdsGhlMappings(user.tenantId, clientId, rows, version, who(user));
    revalidatePath(`/dashboard/ads/leads/${clientId}`);
    revalidatePath(`/dashboard/ads/cuentas/${accountId}/integraciones`);
    return { ok:true };
  } catch (e) { return fail(e, 'No se pudo guardar el reparto.'); }
}

export async function getAdsGhlConfigAction(clientId: string): Promise<Ok<{ view: AdsGhlView }>> {
  try {
    const user = await requirePermission('view');
    if (!UUID.test(String(clientId ?? ''))) return { ok: false, error: 'Cliente no encontrado' };
    return { ok: true, view: await getAdsGhlView(user.tenantId, clientId) };
  } catch (e) {
    return fail(e, 'No se pudo leer la configuración de GoHighLevel');
  }
}

export async function refreshAdsGhlFormsAction(clientId: string): Promise<Ok<{ forms: number; truncated: boolean }>> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(String(clientId ?? ''))) return { ok: false, error: 'Cliente no encontrado' };
    const r = await refreshAdsGhlForms(user.tenantId, clientId);
    revalidatePath(`/dashboard/ads/leads/${clientId}`);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo leer la lista de formularios');
  }
}

/** `mappings`: [{ formId, accountId | null, campaignNativeId | null }]. Lista vacía = sin configurar. */
export async function saveAdsGhlMappingsAction(clientId: string, mappings: unknown, expectedVersion: number): Promise<Ok<{ version: number; mapped: number }>> {
  try {
    const user = await requirePermission('admin');
    if (!UUID.test(String(clientId ?? ''))) return { ok: false, error: 'Cliente no encontrado' };
    const r = await saveAdsGhlMappings(user.tenantId, clientId, mappings, Number(expectedVersion), who(user));
    revalidatePath('/dashboard/ads/leads');
    revalidatePath(`/dashboard/ads/leads/${clientId}`);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo guardar el reparto de formularios');
  }
}

/**
 * Simulador de entregas en memoria. Sin `submissions`, usa envíos sintéticos de los formularios del cliente. Con
 * `proposed`, simula un reparto aún sin guardar (validado igual que al guardar). No escribe nada ni genera tráfico.
 */
export async function simulateAdsGhlDeliveriesAction(clientId: string, opts?: { submissions?: unknown[] | null; proposed?: unknown }): Promise<Ok<{ result: SimResult & { mode: 'guardado' | 'propuesto' } }>> {
  try {
    const user = await requirePermission('view');
    if (!UUID.test(String(clientId ?? ''))) return { ok: false, error: 'Cliente no encontrado' };
    let size = 0;
    try {
      size = JSON.stringify(opts ?? {}).length;
    } catch {
      return { ok: false, error: 'Datos del simulador no válidos' };
    }
    if (size > SIM_MAX_BYTES) return { ok: false, error: 'Demasiados datos para el simulador' };
    const result = await simulateAdsGhl(user.tenantId, clientId, { submissions: opts?.submissions ?? null, ...(opts && 'proposed' in opts ? { proposed: opts.proposed } : {}) });
    return { ok: true, result };
  } catch (e) {
    return fail(e, 'No se pudo simular');
  }
}
