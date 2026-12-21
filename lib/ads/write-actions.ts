'use server';

// Acciones web de las escrituras acotadas en Google Ads (paquete C; desde el 30 nov 2026 SOLO con confirmación humana:
// diseño «Conexión OAuth y bloqueo de escrituras»). Todas comprueban el permiso en el servidor antes de hacer nada.
//  - Cada escritura va en dos pasos de la MISMA persona: «Preparar» (arma el plan con lo de ahora, lo guarda y la pantalla
//    lo enseña en palabras) y «Confirmar» (rehace el plan, y si sale igual gasta el billete y escribe lo guardado).
//    Requisitos (ADS-V2-PERMISOS): permiso «admin» (responsable; super_admin por jerarquía) + estar en la lista de
//    personas que pueden escribir (lo comprueba writes.ts). Confirmar vuelve a pedir «admin» con el rol de AHORA.
//  - Este es el ÚNICO archivo que crea planes (`createWritePlan`): barrera en tests/arquitectura-guardrails.test.ts. La IA,
//    el bot, el planificador y los avisos no pueden crear uno.
//  - Interruptores, límites, personas que pueden escribir, credencial de escritura e interruptor por cuenta: solo
//    super_admin (permiso «users»: G3 de la auditoría).
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { AdsApiError } from '@/lib/ads/client';
import { resolvePpcRecord } from '@/lib/ads/write-store';
import type { PpcInput,PpcInventory } from '@/lib/ads/ppc-types';
import { loadPpc,planPpc,setPpcEnabled,planTrial } from '@/lib/ads/writes';
import { createWritePlan, getPlan, setPlanStatus, type SavedPlan } from '@/lib/ads/write-confirm';
import { AdsWriteError, discardPauseProposal, executeConfirmed, planNegatives, planPause, planResume, planUndo, removeWriteCredentials, saveWriteCredentials, saveWriteSettings, setAccountWrites, type WriteSettingsInput } from '@/lib/ads/writes';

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

// --- Paso 1: preparar el plan (no escribe nada en Google Ads) ---------------------------------------------------------------

export async function prepareAdsTrialAction(accountId:string,create=false,checks:boolean|'devices'|'coverage'|'apps'|'placement'|'crear_prueba'|'retirar_prueba'|'verify'|'pausedAds'=false):Promise<Ok<{plan:SavedPlan}>> {
  try {
    const user=await requirePermission('admin');
    if(!isId(accountId))return {ok:false,error:'Cuenta inválida.'};
    if(typeof create!=='boolean'||(typeof checks!=='boolean'&&!['devices','coverage','apps','placement','crear_prueba','retirar_prueba','verify','pausedAds'].includes(checks)))
      return {ok:false,error:'Tipo de ensayo desconocido.'};
    const p=await planTrial(user.tenantId,user,accountId,undefined,create,checks);
    return {ok:true,plan:await createWritePlan(user.tenantId,user.id,p)};
  } catch(e) {return fail(e,'No se pudo preparar la validación.');}
}

/** «Aplicar en Google Ads…» las negativas aprobadas de UNA cuenta: devuelve el plan para que la persona lo revise. */
export async function prepareAdsNegativesAction(ids: string[]): Promise<Ok<{ plan: SavedPlan }>> {
  try {
    const user = await requirePermission('admin');
    const list = (Array.isArray(ids) ? ids : []).map(String).filter(isId);
    if (!list.length) return { ok: false, error: 'No hay negativas elegidas.' };
    const p = await planNegatives(user.tenantId, user, list);
    return { ok: true, plan: await createWritePlan(user.tenantId, user.id, p) };
  } catch (e) {
    return fail(e, 'No se pudo preparar la aplicación');
  }
}

/** «Deshacer…» una aplicación de la herramienta: plan para quitar exactamente lo que creó. */
export async function prepareAdsUndoAction(writeId: string): Promise<Ok<{ plan: SavedPlan }>> {
  try {
    const user = await requirePermission('admin');
    if (!isId(writeId)) return { ok: false, error: 'Esa aplicación no existe.' };
    const p = await planUndo(user.tenantId, user, String(writeId));
    return { ok: true, plan: await createWritePlan(user.tenantId, user.id, p) };
  } catch (e) {
    return fail(e, 'No se pudo preparar el deshacer');
  }
}

/** «Pausar campaña…» desde una propuesta de la herramienta (comprueba otra vez que la página sigue caída). */
export async function prepareAdsPauseAction(proposalId: string): Promise<Ok<{ plan: SavedPlan }>> {
  try {
    const user = await requirePermission('admin');
    if (!isId(proposalId)) return { ok: false, error: 'Esa propuesta no existe.' };
    const p = await planPause(user.tenantId, user, String(proposalId));
    return { ok: true, plan: await createWritePlan(user.tenantId, user.id, p) };
  } catch (e) {
    refresh();
    return fail(e, 'No se pudo preparar la pausa');
  }
}

/** «Reanudar…» desde una propuesta o desde una pausa activa de la herramienta. */
export async function prepareAdsResumeAction(target: { proposalId?: string; pauseId?: string }): Promise<Ok<{ plan: SavedPlan }>> {
  try {
    const user = await requirePermission('admin');
    const t = target && typeof target === 'object' ? target : {};
    const clean = isId(t.proposalId) ? { proposalId: String(t.proposalId) } : isId(t.pauseId) ? { pauseId: String(t.pauseId) } : null;
    if (!clean) return { ok: false, error: 'Esa pausa no existe.' };
    const p = await planResume(user.tenantId, user, clean);
    return { ok: true, plan: await createWritePlan(user.tenantId, user.id, p) };
  } catch (e) {
    refresh();
    return fail(e, 'No se pudo preparar la reanudación');
  }
}

// --- Paso 2: confirmar (gasta el billete y escribe lo guardado) o cancelar ---------------------------------------------------

export async function confirmAdsWriteAction(ticketId: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    if (!isId(ticketId)) return { ok: false, error: 'Ese plan no existe.' };
    const plan = await getPlan(user.tenantId, String(ticketId));
    const r = await executeConfirmed(user.tenantId, user, String(ticketId));
    refresh(plan?.accountId);
    return { ok: true, message: r.message };
  } catch (e) {
    refresh();
    return fail(e, 'No se pudo escribir en Google Ads');
  }
}

export async function cancelAdsWriteAction(ticketId: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    if (!isId(ticketId)) return { ok: false, error: 'Ese plan no existe.' };
    const plan = await getPlan(user.tenantId, String(ticketId));
    if (plan && plan.userId === user.id) await setPlanStatus(user.tenantId, plan.id, 'anulada');
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo cancelar');
  }
}

/** Descartar una propuesta de pausa o de reanudar (no escribe nada en Google Ads). */
export async function discardAdsPauseProposalAction(proposalId: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    if (!isId(proposalId)) return { ok: false, error: 'Esa propuesta no existe.' };
    await discardPauseProposal(user.tenantId, user, String(proposalId));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo descartar');
  }
}

// --- Ajustes de escritura: solo super_admin (G3) -------------------------------------------------------------------------

export async function saveAdsWriteCredentialsAction(text: string): Promise<Ok<{ hint: string }>> {
  try {
    const user = await requirePermission('users');
    const r = await saveWriteCredentials(user.tenantId, String(text ?? ''), user);
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo guardar la credencial de escritura');
  }
}

export async function removeAdsWriteCredentialsAction(): Promise<Ok> {
  try {
    const user = await requirePermission('users');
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
    const user = await requirePermission('users');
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
    const user = await requirePermission('users');
    if (!isId(accountId)) return { ok: false, error: 'Esa cuenta no existe.' };
    await setAccountWrites(user.tenantId, String(accountId), Boolean(enabled), clientNotifiedOn ? String(clientNotifiedOn) : null, user);
    refresh(String(accountId));
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo cambiar la cuenta');
  }
}

export async function loadPpcAction(accountId:string,campaignId?:string,op=0):Promise<Ok<{data:PpcInventory}>>{
  try{
    const user=await requirePermission('edit');
    if(!isId(accountId))return {ok:false,error:'Cuenta inválida.'};
    if([18,32,59,60].includes(op))await requirePermission('users');
    const {inventory}=await loadPpc(user.tenantId,user,accountId,campaignId,op);
    if(inventory.assets)inventory.assets=inventory.assets.map(({phone,country,action,reporting,...safe})=>safe);
    return {ok:true,data:inventory};
  }catch(e){return fail(e,'No se pudo verificar el inventario de Google Ads. Revisa las campañas y la conexión.');}
}

export async function preparePpcAction(accountId:string,input:PpcInput):Promise<Ok<{plan:SavedPlan}>>{
  try{
    const user=await requirePermission('admin');
    if(!isId(accountId))return {ok:false,error:'Cuenta inválida.'};
    const proposal=await planPpc(user.tenantId,user,accountId,input);
    return {ok:true,plan:await createWritePlan(user.tenantId,user.id,proposal)};
  }catch(e){return fail(e,'No se pudo preparar el cambio. Vuelve a consultar la campaña.');}
}

export async function setPpcEnabledAction(accountId:string,enabled:boolean):Promise<Ok>{
  try{
    const user=await requirePermission('users');
    if(!isId(accountId)||typeof enabled!=='boolean')return {ok:false,error:'Permiso inválido.'};
    await setPpcEnabled(user.tenantId,user,accountId,enabled);
    refresh(accountId);
    return {ok:true};
  }catch(e){return fail(e,'No se pudo actualizar el permiso de optimización.');}
}

export async function resolvePpcAction(writeId:string,applied:boolean,evidence:string):Promise<Ok>{
  try{
    const user=await requirePermission('users');
    if(!isId(writeId)||typeof applied!=='boolean'||typeof evidence!=='string'||evidence.trim().length<12||evidence.length>400)
      return {ok:false,error:'Indica cómo comprobaste el resultado en Google Ads.'};
    const account=await resolvePpcRecord(user.tenantId,writeId,user.id,applied,evidence.trim());
    if(!account)return {ok:false,error:'No hay una comprobación pendiente con ese identificador.'};
    refresh(account);
    return {ok:true};
  }catch(e){return fail(e,'No se pudo registrar la revisión manual.');}
}
