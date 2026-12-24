'use server';

// Acciones web de planificación y aprendizaje de Google Ads (paso 10 y paso final). Todas comprueban el permiso en el
// servidor antes de hacer nada: responder, confirmar la calidad del lead, encender capacidades, sector, motivos de
// negocio, borradores, experimentos y «Rehacer» son de edición. Ninguna escribe en Google Ads.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { AdsApiError } from '@/lib/ads/client';
import { AdsPlanError, runPlanning } from '@/lib/ads/plan';
import { experimentFromItem, markPlanReviewRead, refreshPlanSources, requestAdDraft, respondToPlanItem, setLeadQuality, setLowVolumeCap, setPlanSector, setSeparationReason } from '@/lib/ads/plan-decisions';
import { getAccount } from '@/lib/ads/store';
import { getItem, getReview } from '@/lib/ads/plan-store';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown, fallback: string): { ok: false; error: string } => ({ ok: false, error: e instanceof AdsPlanError ? e.userMessage : e instanceof AdsApiError ? e.message : publicError(e, fallback) });
const UUID = /^[0-9a-f-]{36}$/i;
const refresh = (accountId: string) => {
  revalidatePath(`/dashboard/ads/cuentas/${accountId}`);
  revalidatePath(`/dashboard/ads/cuentas/${accountId}/planificacion`);
  revalidatePath(`/dashboard/ads/cuentas/${accountId}/tecnicas`);
};
async function accountOf(tenantId: string, accountId: string): Promise<string> {
  if (!UUID.test(String(accountId))) throw new AdsPlanError('Cuenta no válida.');
  const a = await getAccount(tenantId, accountId);
  if (!a) throw new AdsPlanError('Esa cuenta no existe.');
  return a.id;
}

export async function respondAdsPlanItemAction(itemId: string, response: string, reason: string | null = null): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(String(itemId))) throw new AdsPlanError('Elemento no válido.');
    const it = await getItem(user.tenantId, itemId);
    const r = await respondToPlanItem(user.tenantId, user, itemId, String(response ?? ''), reason);
    if (it) refresh(it.accountId);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo guardar la respuesta');
  }
}

export async function markAdsPlanReadAction(reviewId: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(String(reviewId))) throw new AdsPlanError('Revisión no válida.');
    await markPlanReviewRead(user.tenantId, user, reviewId);
    const r = await getReview(user.tenantId, reviewId);
    if (r) refresh(r.accountId);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo marcar como leída');
  }
}

export async function runAdsPlanNowAction(accountId: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const id = await accountOf(user.tenantId, accountId);
    const r = await runPlanning(user.tenantId, id, { fresh: true, userId: user.id });
    refresh(id);
    if ('skipped' in r) return { ok: true, message: `No se hizo: ${r.skipped}.` };
    return { ok: true, message: `Revisión de planificación lista: ${r.items} elementos${r.failed.length ? `; sin datos de ${r.failed.join(', ')}` : ''}.` };
  } catch (e) {
    return fail(e, 'No se pudo hacer la revisión de planificación');
  }
}

export async function setAdsLeadQualityAction(accountId: string, status: string, note: string | null = null): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const id = await accountOf(user.tenantId, accountId);
    const r = await setLeadQuality(user.tenantId, user, id, String(status ?? ''), note);
    refresh(id);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

export async function setAdsLowVolumeCapAction(accountId: string, cap: string, on: boolean): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const id = await accountOf(user.tenantId, accountId);
    const r = await setLowVolumeCap(user.tenantId, id, String(cap ?? ''), Boolean(on));
    refresh(id);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo cambiar');
  }
}

export async function setAdsPlanSectorAction(accountId: string, sector: string | null): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    const id = await accountOf(user.tenantId, accountId);
    await setPlanSector(user.tenantId, id, sector === null ? null : String(sector));
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar el sector');
  }
}

export async function setAdsSeparationReasonAction(accountId: string, campaignNativeId: string, reason: string | null): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    const id = await accountOf(user.tenantId, accountId);
    await setSeparationReason(user.tenantId, id, String(campaignNativeId ?? ''), reason === null ? null : String(reason));
    refresh(id);
    return { ok: true };
  } catch (e) {
    return fail(e, 'No se pudo guardar el motivo');
  }
}

export async function requestAdsAdDraftAction(accountId: string, adGroupNativeId: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const id = await accountOf(user.tenantId, accountId);
    const r = await requestAdDraft(user.tenantId, user, id, String(adGroupNativeId ?? ''));
    refresh(id);
    return { ok: true, message: r.message };
  } catch (e) {
    return fail(e, 'No se pudo redactar el borrador');
  }
}

export async function createAdsExperimentAction(itemId: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(String(itemId))) throw new AdsPlanError('Elemento no válido.');
    const it = await getItem(user.tenantId, itemId);
    const r = await experimentFromItem(user.tenantId, user, itemId);
    if (it) refresh(it.accountId);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo crear el experimento');
  }
}

export async function refreshAdsPlanSourcesAction(accountId: string): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('edit');
    const id = await accountOf(user.tenantId, accountId);
    const done = await refreshPlanSources(user.tenantId, id);
    refresh(id);
    return { ok: true, message: `Refrescado: ${done.join(', ') || 'nada'}. Cuenta en la próxima revisión (o «Rehacer»).` };
  } catch (e) {
    return fail(e, 'No se pudieron refrescar las fuentes');
  }
}
