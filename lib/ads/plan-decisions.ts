import 'server-only';

// Módulo Google Ads · lo que decide el gestor en planificación (paso 10 y paso final). Nada escribe en Google Ads: «hecho»
// significa «lo apliqué a mano» y deja aprobada la predicción (APR-01) para evaluarla después (APR-02).
import * as ps from '@/lib/ads/plan-store';
import * as store from '@/lib/ads/store';
import { AdsPlanError, createExperiment, refreshExternal } from '@/lib/ads/plan';
import { CAP_LABEL, LOW_VOLUME_CAPS } from '@/lib/ads/plan-rules';
import { draftAd, drafterGate, type DraftInput } from '@/lib/ads/plan-ai';
import { fichaFor } from '@/lib/ads/audit';
import { zonedParts } from '@/lib/ads/rules';
import type { AdRow, KeywordPerfRow } from '@/lib/ads/plan-queries';

import { PLAN_RESPONSES, PLAN_RESPONSE_NEEDS_REASON, type PlanResponse } from '@/lib/ads/plan-labels';

type Who = { id: number; name: string | null; email: string };

const clean = (s: string | null | undefined, n = 300) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n) || null;

/** Respuesta a un elemento de la revisión. Un «hecho» en R2/R3 aprueba su predicción (queda en el historial). */
export async function respondToPlanItem(tenantId: string, user: Who, itemId: string, response: string, reason: string | null, now = new Date()): Promise<{ message: string }> {
  if (!(PLAN_RESPONSES as readonly string[]).includes(response)) throw new AdsPlanError('Esa respuesta no existe.');
  const it = await ps.getItem(tenantId, itemId);
  if (!it) throw new AdsPlanError('Ese elemento ya no existe.');
  const review = await ps.getReview(tenantId, it.reviewId);
  if (!review || review.status !== 'abierta') throw new AdsPlanError('Esa revisión ya se rehízo: responde en la vigente.');
  const r = clean(reason);
  if (PLAN_RESPONSE_NEEDS_REASON.includes(response as PlanResponse) && (!r || r.length < 3)) throw new AdsPlanError('Escribe el motivo en una línea: queda registrado como decisión de no actuar.');
  if ((response === 'aprobado' || response === 'descartado') && it.kind !== 'borrador') throw new AdsPlanError('Esa respuesta es solo para borradores de anuncio.');
  if (response === 'hecho' && (it.kind === 'evidencia' || it.kind === 'borrador')) throw new AdsPlanError('Una evidencia no se «hace»: responde a la propuesta o márcala «no aplica».');
  const entry: Record<string, unknown> = { at: now.toISOString(), by: user.name || user.email, response, reason: r };
  if (response === 'hecho' && it.prediction && (it.risk === 'R2' || it.risk === 'R3')) entry.approvedPrediction = it.prediction;
  await ps.updateItem(tenantId, it.id, { response, responseReason: r, respondedBy: user.id, respondedAt: now, history: [...(it.history ?? []), entry].slice(-30) });
  const message =
    response === 'hecho'
      ? it.prediction
        ? 'Anotado con su predicción: se medirá al cerrar la ventana contra lo previsto.'
        : 'Anotado como hecho.'
      : response === 'mas_tarde'
        ? 'Queda pendiente; sigue en la lista.'
        : response === 'aprobado'
          ? 'Borrador aprobado para aplicarlo a mano en Google Ads.'
          : 'Anotado con su motivo: no volverá a salir entre los primeros.';
  return { message };
}

export async function markPlanReviewRead(tenantId: string, user: Who, reviewId: string, now = new Date()): Promise<void> {
  const r = await ps.getReview(tenantId, reviewId);
  if (!r) throw new AdsPlanError('Esa revisión ya no existe.');
  if (r.status !== 'abierta') throw new AdsPlanError('Esa revisión ya se rehízo: marca como leída la vigente.');
  await ps.updateReview(tenantId, reviewId, { readAt: now, readBy: user.id });
}

/** Luz 2 del semáforo (ESC-03): lo que dice el cliente de sus leads, con fecha (caduca a los 90 días). */
export async function setLeadQuality(tenantId: string, user: Who, accountId: string, status: string, note: string | null, now = new Date()): Promise<{ message: string }> {
  if (status !== 'ok' && status !== 'mal' && status !== 'borrar') throw new AdsPlanError('Valor no válido.');
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsPlanError('Esa cuenta no existe.');
  await ps.patchPlanAccount(tenantId, accountId, { leadQuality: status === 'borrar' ? null : { status, note: clean(note, 200), by: user.name || user.email, at: now.toISOString() } });
  return { message: status === 'borrar' ? 'Quitado: la luz de calidad del lead vuelve a gris.' : 'Anotado. Cuenta para el semáforo durante 90 días; se verá en la próxima revisión (o «Rehacer»).' };
}

/** Encender o apagar por cuenta una capacidad «de volumen» (3, regla 2). */
export async function setLowVolumeCap(tenantId: string, accountId: string, cap: string, on: boolean): Promise<{ message: string }> {
  if (!(LOW_VOLUME_CAPS as readonly string[]).includes(cap)) throw new AdsPlanError('Esa capacidad no se enciende por volumen.');
  if (!(await store.getAccount(tenantId, accountId))) throw new AdsPlanError('Esa cuenta no existe.');
  const pa = await ps.getPlanAccount(tenantId, accountId);
  const set = new Set(pa?.lowVolumeOn ?? []);
  if (on) set.add(cap);
  else set.delete(cap);
  await ps.patchPlanAccount(tenantId, accountId, { lowVolumeOn: [...set] });
  return { message: `${CAP_LABEL[cap.replace('%', '')] ?? cap}: ${on ? 'encendida' : 'apagada'} para esta cuenta. Cuenta desde la próxima revisión (o «Rehacer»).` };
}

/** Sector de la cuenta para el benchmark (si la ficha no lo deja claro). */
export async function setPlanSector(tenantId: string, accountId: string, sector: string | null): Promise<void> {
  if (!(await store.getAccount(tenantId, accountId))) throw new AdsPlanError('Esa cuenta no existe.');
  const v = clean(sector, 40)?.toLowerCase().replace(/[^a-zñ0-9 _-]/g, '') ?? null;
  await ps.patchPlanAccount(tenantId, accountId, { sectorKey: v });
}

/** EST-03: motivo de negocio de una separación (presupuesto por servicio o por sede que pide el cliente). */
export async function setSeparationReason(tenantId: string, accountId: string, campaignNativeId: string, reason: string | null): Promise<void> {
  if (!/^\d{1,24}$/.test(campaignNativeId)) throw new AdsPlanError('Campaña no válida.');
  if (!(await store.getAccount(tenantId, accountId))) throw new AdsPlanError('Esa cuenta no existe.');
  const pa = await ps.getPlanAccount(tenantId, accountId);
  const next = { ...(pa?.separationReasons ?? {}) };
  const r = clean(reason, 200);
  if (r) next[campaignNativeId] = r;
  else delete next[campaignNativeId];
  await ps.patchPlanAccount(tenantId, accountId, { separationReasons: next });
}

/** ANU-05: borrador de anuncio para un grupo, solo cuando lo pide una persona. Queda en la revisión vigente. */
export async function requestAdDraft(tenantId: string, user: Who, accountId: string, adGroupNativeId: string, now = new Date()): Promise<{ message: string; itemId: string }> {
  if (!/^\d{1,24}$/.test(adGroupNativeId)) throw new AdsPlanError('Grupo de anuncios no válido.');
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsPlanError('Esa cuenta no existe.');
  const review = await ps.currentReview(tenantId, accountId);
  if (!review) throw new AdsPlanError('Aún no hay revisión de planificación: créala primero.');
  const rows = await ps.planDataRows(tenantId, accountId);
  const ads = (rows.find((r) => r.kind === 'anuncios' && r.ok)?.data ?? []) as AdRow[];
  const kws = (rows.find((r) => r.kind === 'palabras' && r.ok)?.data ?? []) as KeywordPerfRow[];
  const texts = (rows.find((r) => r.kind === 'textos_landing' && r.ok)?.data ?? []) as { url: string; ok: boolean; text: string }[];
  const group = ads.find((a) => a.adGroupNativeId === adGroupNativeId);
  if (!group) throw new AdsPlanError('No encuentro ese grupo entre los anuncios descargados.');
  const f = await fichaFor(tenantId, acc, now);
  if (!f) throw new AdsPlanError('La cuenta no tiene ficha: sin ficha no se puede anclar un anuncio.');
  const landing = texts.find((t) => t.ok && group.finalUrls.includes(t.url))?.text ?? '';
  const fichaText = `Servicios: ${f.services ?? '—'}\nZona: ${f.zoneText || '—'}\nSector: ${f.sector ?? '—'}\nMarca: ${f.brands.join(', ')}\nHorario: ${f.hours ?? '—'}\nTeléfono: ${f.phones.join(', ') || '—'}`;
  const groupText = `Grupo: ${group.adGroupName ?? adGroupNativeId}\nPalabras: ${kws.filter((k) => k.adGroupNativeId === adGroupNativeId).map((k) => k.text).join(', ') || '—'}`;
  const input: DraftInput = { fichaText, landingText: landing, groupText, sector: f.sector, sources: `${fichaText}\n${landing}` };
  const settings = await store.getSettingsRow(tenantId);
  const gate = await drafterGate(tenantId, acc.simulated, Number(settings?.aiMonthlyCapUsd ?? 25), now);
  const d = await draftAd(tenantId, gate, input);
  if ('error' in d) throw new AdsPlanError(`No se pudo redactar: ${d.error}.`);
  const flagged = [...d.headlines, ...d.descriptions].filter((l) => l.issues.length).length;
  const id = await ps.insertItem({
    tenantId,
    reviewId: review.id,
    accountId,
    capability: 'ANU-05',
    section: 'anuncios',
    kind: 'borrador',
    status: 'info',
    risk: 'R1',
    title: `Borrador de anuncio para «${(group.adGroupName ?? adGroupNativeId).slice(0, 200)}»`,
    entityKey: `${adGroupNativeId}:${zonedParts(now, acc.timeZone || 'Europe/Madrid').date}`,
    evidence: { lines: [`${d.headlines.length} titulares y ${d.descriptions.length} descripciones; ${flagged} con algo que revisar.`, `Hecho por ${d.model}${d.costUsd ? ` (${d.costUsd.toFixed(4)} $)` : ''} a petición de ${user.name || user.email}.`], todo: ['Revisarlo, aprobarlo y aplicarlo a mano en Google Ads. Nunca se publica solo.'], data: { headlines: d.headlines, descriptions: d.descriptions, model: d.model } },
    currency: acc.currency,
    priority: 1
  });
  return { message: flagged ? `Borrador listo: ${flagged} línea(s) marcadas para revisar.` : 'Borrador listo, sin nada marcado.', itemId: id };
}

/** APR-03: experimento a partir de una propuesta R1 que aplica a 4 o más campañas de la cuenta. */
export async function experimentFromItem(tenantId: string, user: Who, itemId: string, now = new Date()): Promise<{ message: string }> {
  const it = await ps.getItem(tenantId, itemId);
  if (!it) throw new AdsPlanError('Ese elemento ya no existe.');
  if (it.risk !== 'R1' && it.risk !== 'R0') throw new AdsPlanError('Solo las recomendaciones de riesgo bajo se prueban por mitades (APR-03).');
  const camps = ((it.evidence as { campaignNativeIds?: string[] }).campaignNativeIds ?? []).map(String);
  if ((await ps.listExperiments(tenantId, it.accountId)).some((x) => x.status === 'en_curso' && x.planItemId === it.id)) throw new AdsPlanError('Ya hay un experimento en curso para esta propuesta.');
  const e = await createExperiment(tenantId, user, it.accountId, { title: it.title, capability: it.capability, campaignNativeIds: camps, planItemId: it.id }, now);
  return { message: `Experimento creado: aplicar solo en ${e.treated.length} campaña(s) (${e.treated.join(', ')}); las otras ${e.control.length} quedan de control.` };
}

/** «Refrescar textos y sintonía» a mano (semanal por defecto). */
export async function refreshPlanSources(tenantId: string, accountId: string, now = new Date()): Promise<string[]> {
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsPlanError('Esa cuenta no existe.');
  const settings = await store.getSettingsRow(tenantId);
  return refreshExternal(tenantId, acc, now, Number(settings?.aiMonthlyCapUsd ?? 25), true);
}
