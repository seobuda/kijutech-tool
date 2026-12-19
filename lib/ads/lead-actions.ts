'use server';

// Acciones web de leads de Google Ads (paquete D; diseño «Paso leads», L.11). Todas comprueban el permiso en el servidor:
//  - users (super_admin): «consulta legal hecha», credencial de la Data Manager API, encender la subida a Google de un
//    cliente (primera subida real: irreversible) y permitir guardar el enlace en un cliente de sector sensible.
//  - admin: autorización del cliente, sector sensible, lista semanal, configuración de la subida, supresión y borrado.
//  - edit: lista semanal (preparar, enviar, respuesta, marcas), marcar leads, plan de saneamiento.
// Nada se envía a un cliente sin que una persona pulse «Enviar»; nada escribe en Google Ads salvo «Subir ahora».
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import {
  AdsLeadError,
  confirmListMarks,
  createListFor,
  deleteClientLeadData,
  discardList,
  getLeadClient,
  markLink,
  markListSentElsewhere,
  pasteReply,
  saveDmKey,
  saveLeadValues,
  sendList,
  setLegal,
  suppressLink,
  upsertLeadClient,
  checkCaptureLandings
} from '@/lib/ads/lead-store';
import { closePlanStep, markChangeDone, refreshPlan, sendNotice } from '@/lib/ads/lead-measure';
import { prepareLeadBatch, sendLeadBatch, type LeadPreview, type LeadScope } from '@/lib/ads/lead-manual';
import { mondayOf, isStage, isInvalidReason, type LeadStage, type InvalidReason } from '@/lib/ads/lead-rules';
import { ensureScheduleIfMissing } from '@/lib/core/jobs';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof AdsLeadError ? e.userMessage : publicError(e, fallback) });
const who = (u: { name: string | null; email: string }) => (u.name || u.email).slice(0, 120);
const refresh = (clientId?: string) => {
  revalidatePath('/dashboard/ads/leads');
  if (clientId) revalidatePath(`/dashboard/ads/leads/${clientId}`);
};
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : '');
const text = (v: unknown, max = 1000) => String(v ?? '').trim().slice(0, max);

// --- Interruptores de la cuenta (super_admin) ------------------------------------------------------------------------

export async function setLeadsLegalAction(done: boolean, note: string): Promise<Ok> {
  try {
    const user = await requirePermission('users');
    await setLegal(user.tenantId, Boolean(done), text(note), who(user));
    if (done) await ensureScheduleIfMissing(user.tenantId, 'ads.leads', '', 1440, new Date(Date.now() + 5 * 60_000));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function saveLeadsDmKeyAction(key: string | null): Promise<Ok<{ hint: string | null }>> {
  try {
    const user = await requirePermission('users');
    const hint = await saveDmKey(user.tenantId, key === null ? null : String(key), who(user));
    refresh();
    return { ok: true, hint };
  } catch (e) {
    return fail(e, 'No se pudo guardar la credencial');
  }
}

export async function saveLeadValuesAction(v: { retentionMonths?: number; planPerWeek?: number; qualifiedValue?: number; currency?: string }): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const clean = v && typeof v === 'object' ? { retentionMonths: v.retentionMonths, planPerWeek: v.planPerWeek, qualifiedValue: v.qualifiedValue, currency: v.currency } : {};
    await saveLeadValues(user.tenantId, clean, who(user));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudieron guardar los valores');
  }
}

// --- Interruptores del cliente ---------------------------------------------------------------------------------------

export async function setLeadClientAuthAction(clientId: string, authorized: boolean, note: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const id = uuid(clientId);
    const n = text(note);
    if (authorized && n.length < 5) throw new AdsLeadError('Anota cómo autorizó el cliente (por ejemplo: «contrato de encargo firmado el 3 dic»).');
    await upsertLeadClient(user.tenantId, id, authorized ? { authorized: true, authorizedBy: who(user), authorizedAt: new Date(), authorizationNote: n, revokedAt: null, updatedBy: who(user) } : { authorized: false, revokedAt: new Date(), uploadEnabled: false, weeklyList: false, authorizationNote: n || null, updatedBy: who(user) });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar la autorización');
  }
}

export async function setLeadPurgeHoldAction(clientId: string, note: string | null): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const id = uuid(clientId);
    const n = note === null ? null : text(note);
    if (n !== null && n.length < 5) throw new AdsLeadError('Escribe por qué se conservan los datos.');
    await upsertLeadClient(user.tenantId, id, { purgeHoldNote: n, updatedBy: who(user) });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function setLeadSensitiveAction(clientId: string, sensitive: boolean | null, note: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const id = uuid(clientId);
    const n = text(note);
    if (sensitive === false && n.length < 5) throw new AdsLeadError('Para marcar «no sensible» escribe por qué (ante la duda, sensible).');
    await upsertLeadClient(user.tenantId, id, { sensitive: sensitive === null ? null : Boolean(sensitive), sensitiveBy: who(user), sensitiveNote: n || null, ...(sensitive !== false ? { uploadEnabled: false } : {}), updatedBy: who(user) });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function setLeadSensitiveCaptureAction(clientId: string, allowed: boolean, note: string): Promise<Ok> {
  try {
    const user = await requirePermission('users');
    const id = uuid(clientId);
    const n = text(note);
    if (allowed && n.length < 5) throw new AdsLeadError('Anota qué dijo la asesoría para este cliente de sector sensible.');
    await upsertLeadClient(user.tenantId, id, { sensitiveCaptureAllowed: Boolean(allowed), sensitiveNote: n || null, updatedBy: who(user) });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function setLeadWeeklyListAction(clientId: string, on: boolean): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const id = uuid(clientId);
    await upsertLeadClient(user.tenantId, id, { weeklyList: Boolean(on), updatedBy: who(user) });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

/** Encender la subida a Google: primera subida real e irreversible → solo super_admin (auditoría Opus). */
export async function setLeadUploadAction(clientId: string, on: boolean): Promise<Ok> {
  try {
    const user = await requirePermission('users');
    const id = uuid(clientId);
    const c = await getLeadClient(user.tenantId, id);
    if (on && c?.sensitive !== false) throw new AdsLeadError('Solo se puede encender con el cliente marcado expresamente como «no sensible».');
    if (on && !c?.authorized) throw new AdsLeadError('El cliente no ha autorizado el tratamiento.');
    await upsertLeadClient(user.tenantId, id, { uploadEnabled: Boolean(on), uploadEnabledBy: who(user), uploadEnabledAt: new Date(), updatedBy: who(user) });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function setLeadUploadConfigAction(clientId: string, v: { accountId?: string | null; actionQualified?: string | null; actionSale?: string | null; nativeOffConfirmed?: boolean; primaryConfirmed?: boolean }): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const id = uuid(clientId);
    const patch: Parameters<typeof upsertLeadClient>[2] = { updatedBy: who(user) };
    if (v && 'accountId' in v) patch.uploadAccountId = v.accountId ? uuid(v.accountId) || null : null;
    if (v && 'actionQualified' in v) patch.actionQualified = v.actionQualified ? text(v.actionQualified, 200) : null;
    if (v && 'actionSale' in v) patch.actionSale = v.actionSale ? text(v.actionSale, 200) : null;
    if (v && 'nativeOffConfirmed' in v) patch.nativeOffConfirmed = Boolean(v.nativeOffConfirmed);
    if (v && 'primaryConfirmed' in v) patch.primaryConfirmedAt = v.primaryConfirmed ? new Date() : null;
    await upsertLeadClient(user.tenantId, id, patch);
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function setLeadTestConsentAction(clientId: string, given: boolean): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const id = uuid(clientId);
    await upsertLeadClient(user.tenantId, id, { testConsentAt: given ? new Date() : null, updatedBy: who(user) });
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function runCaptureCheckAction(clientId: string): Promise<Ok<{ checked: number; carrying: number; script: number }>> {
  try {
    const user = await requirePermission('edit');
    const id = uuid(clientId);
    const r = await checkCaptureLandings(user.tenantId, id);
    refresh(id);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo comprobar');
  }
}

// --- Lista semanal y marcas (edit) ------------------------------------------------------------------------------------

export async function prepareLeadListNowAction(clientId: string): Promise<Ok<{ created: boolean }>> {
  try {
    const user = await requirePermission('edit');
    const id = uuid(clientId);
    const c = await getLeadClient(user.tenantId, id);
    if (!c?.authorized || !c.weeklyList) throw new AdsLeadError('La lista semanal no está activa para este cliente.');
    const prev = new Date(`${mondayOf(new Date())}T00:00:00Z`);
    prev.setUTCDate(prev.getUTCDate() - 7);
    const created = await createListFor(user.tenantId, id, prev.toISOString().slice(0, 10));
    refresh(id);
    return { ok: true, created };
  } catch (e) {
    return fail(e, 'No se pudo preparar la lista');
  }
}

export async function sendLeadListAction(listId: string, subject: string, body: string): Promise<Ok<{ status: string; recipients: string[] }>> {
  try {
    const user = await requirePermission('edit');
    const r = await sendList(user.tenantId, uuid(listId), { subject: text(subject, 300), body: text(body, 20000) }, { id: user.id, name: who(user) });
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo enviar la lista');
  }
}

export async function markLeadListSentElsewhereAction(listId: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await markListSentElsewhere(user.tenantId, uuid(listId), who(user));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function discardLeadListAction(listId: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await discardList(user.tenantId, uuid(listId));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo descartar');
  }
}

export async function pasteLeadReplyAction(listId: string, reply: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await pasteReply(user.tenantId, uuid(listId), text(reply, 4000));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar la respuesta');
  }
}

/** Lote 6A (U22): `close` = false es «Guardar marcas» (la lista sigue abierta); true, «Cerrar la lista». */
export async function confirmLeadListAction(listId: string, marks: { n: number; stage: string; invalidReason?: string | null }[], close = true): Promise<Ok<{ marked: number; closed: boolean; reverted: number; kept: number }>> {
  try {
    const user = await requirePermission('edit');
    const clean = (Array.isArray(marks) ? marks : []).filter((m) => m && isStage(m.stage)).map((m) => ({ n: Number(m.n), stage: m.stage as LeadStage, invalidReason: isInvalidReason(m.invalidReason) ? (m.invalidReason as InvalidReason) : null }));
    const r = await confirmListMarks(user.tenantId, uuid(listId), clean, who(user), { close: close !== false });
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudieron guardar las marcas');
  }
}

export async function markLeadAction(linkId: string, mark: { stage: string; invalidReason?: string | null; value?: number | null; service?: string | null }): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    if (!mark || !isStage(mark.stage)) throw new AdsLeadError('Etapa no válida.');
    await markLink(user.tenantId, uuid(linkId), { stage: mark.stage, invalidReason: isInvalidReason(mark.invalidReason) ? mark.invalidReason : null, value: mark.value ?? null, service: mark.service ?? null }, who(user));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo marcar');
  }
}

// --- Supresión y borrado (admin) --------------------------------------------------------------------------------------

export async function suppressLeadAction(linkId: string): Promise<Ok<{ uploaded: boolean }>> {
  try {
    const user = await requirePermission('admin');
    const r = await suppressLink(user.tenantId, uuid(linkId), who(user));
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo suprimir');
  }
}

export async function deleteClientLeadDataAction(clientId: string): Promise<Ok<{ links: number; lists: number }>> {
  try {
    const user = await requirePermission('admin');
    const id = uuid(clientId);
    // Sin retirar la autorización, la siguiente descarga volvería a crear los enlaces recientes.
    await upsertLeadClient(user.tenantId, id, { authorized: false, revokedAt: new Date(), uploadEnabled: false, weeklyList: false, updatedBy: who(user) });
    const r = await deleteClientLeadData(user.tenantId, id);
    refresh(id);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudieron borrar los datos');
  }
}

export async function prepareLeadUploadAction(scope:LeadScope):Promise<Ok<{plan:LeadPreview}>>{
  try {
    const user = await requirePermission('admin');
    return {ok:true,plan:await prepareLeadBatch(user,scope)};
  } catch(e) {
    return fail(e,'No se pudo preparar la importación');
  }
}

export async function runLeadUploadsNowAction(plan?:LeadPreview):Promise<Ok<{sent:number}>> {
  try {
    const user = await requirePermission('admin');
    if(!plan) return {ok:false,error:'Prepara una importación para un solo cliente, cuenta y tipo de conversión.'};
    const sent=await sendLeadBatch(user,plan);
    refresh(plan.clientId);
    return {ok:true,sent};
  } catch(e){
    return fail(e,'No se pudo verificar el envío. Comprueba el registro antes de continuar');
  }
}

// --- Saneamiento de la medición (edit) --------------------------------------------------------------------------------

export async function refreshMeasurementPlanAction(): Promise<Ok<{ added: number }>> {
  try {
    const user = await requirePermission('edit');
    const r = await refreshPlan(user.tenantId);
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo recalcular el plan');
  }
}

export async function sendMeasurementNoticeAction(id: string, subject: string, body: string): Promise<Ok<{ status: string }>> {
  try {
    const user = await requirePermission('edit');
    const r = await sendNotice(user.tenantId, uuid(id), { subject: text(subject, 300), body: text(body, 20000) }, { id: user.id, name: who(user) });
    refresh();
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo enviar el aviso');
  }
}

export async function markMeasurementChangeAction(id: string, v: { oldAction?: string | null; newAction?: string | null; weeks?: number }): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await markChangeDone(user.tenantId, uuid(id), { oldAction: v?.oldAction ?? null, newAction: v?.newAction ?? null, weeks: Number(v?.weeks ?? 6) }, who(user));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function closeMeasurementStepAction(id: string, outcome: string, note: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    await closePlanStep(user.tenantId, uuid(id), outcome === 'descartado' ? 'descartado' : 'hecho', text(note), who(user));
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo cerrar');
  }
}
