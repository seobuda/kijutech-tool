import 'server-only';

// Módulo Google Ads · paso 6: datos de las pantallas del diagnóstico (Diagnóstico en sombra y Hallazgo). Funciones
// internas (no se exportan desde 'use server'): quien las llama ya comprobó el permiso. Sin llamadas a Google.
import { addDays, formatCustomerId, zonedParts } from '@/lib/ads/rules';
import { adsDeepLink } from '@/lib/ads/links';
import { CAUSE_LABELS, CONFIDENCE_LABELS, type Diagnosis } from '@/lib/ads/diagnosis';
import { PLATFORM_CHANGES } from '@/lib/ads/diagnosis-calendar';
import * as ds from '@/lib/ads/diagnosis-store';
import { diagnosisState, type DiagnosisState } from '@/lib/ads/diagnostics';
import { findingViewById, type FindingView } from '@/lib/ads/views';
import { getAccount, getSettingsRow, listAccounts } from '@/lib/ads/store';
import { thresholdsOf } from '@/lib/ads/findings';

const TZ = 'Europe/Madrid';
/** Días mínimos de sombra, puntuaciones y acierto para proponer encender (13.2: «al menos dos semanas»). */
export const READY = { days: 14, scored: 10, accuracy: 0.7 };

export type ScoreView = { user: string | null; score: string; note: string | null; at: string; mine: boolean };
export type DiagnosisListItem = {
  id: string;
  asOf: string;
  accountId: string;
  accountName: string | null;
  simulated: boolean;
  status: string;
  kpi: string | null;
  wouldAlert: boolean;
  fyi: boolean;
  confidence: string | null;
  causeLabel: string | null;
  title: string;
  exposure: number | null;
  currency: string | null;
  scores: ScoreView[];
  myScore: string | null;
  findingId: string | null;
};
export type EventView = { hasEvidence?: boolean; id: string; accountId: string | null; accountName: string | null; kind: string; day: string; endDay: string | null; title: string; measuredForLeads: boolean; by: string | null };

export type ShadowView = {
  enabled: boolean;
  state: Pick<DiagnosisState, 'enabledAt' | 'enabledBy' | 'lastRunAt' | 'calibration'>;
  simulatedMode: boolean;
  configured: boolean;
  stats: { days: number; diagnoses: number; wouldAlert: number; perDay: number; maxPerDay: number; scored: number; acertado: number; noAcertado: number; noSe: number; accuracy: number | null; pendingScore: number };
  ready: { ok: boolean; reasons: string[] };
  items: DiagnosisListItem[];
  events: EventView[];
  platform: typeof PLATFORM_CHANGES;
  accounts: { id: string; name: string }[];
  thresholds: { alfa: number; z: number };
};

function toItem(r: ds.DiagnosisListRow, scores: ds.ScoreRow[], userId: number): DiagnosisListItem {
  const d = r.diagnosis as unknown as Partial<Diagnosis>;
  const mine = scores.filter((s) => s.diagnosisId === r.id);
  const first = d.causes?.[0];
  return {
    id: r.id,
    asOf: r.asOf,
    accountId: r.accountId,
    accountName: r.accountName,
    simulated: Boolean(r.simulated),
    status: r.status,
    kpi: r.kpi,
    wouldAlert: r.wouldAlert,
    fyi: r.fyi,
    confidence: r.confidence,
    causeLabel: first ? first.label : null,
    title: r.title,
    exposure: r.exposure === null ? null : Number(r.exposure),
    currency: r.currency,
    scores: mine.map((s) => ({ user: s.userName, score: s.score, note: s.note, at: s.updatedAt.toISOString(), mine: s.userId === userId })),
    myScore: mine.find((s) => s.userId === userId)?.score ?? null,
    findingId: r.findingId
  };
}

/** Pantalla «Diagnóstico en sombra»: lo que habría avisado, cómo se está puntuando y si ya se puede encender. */
export async function shadowView(tenantId: string, userId: number, now: Date = new Date()): Promise<ShadowView> {
  const settings = await getSettingsRow(tenantId);
  const sim = settings?.authMode === 'sim';
  const state = diagnosisState(settings);
  const t = thresholdsOf(settings);
  const today = zonedParts(now, TZ).date;
  const since = addDays(today, -28);
  // Lo que habría avisado se lee aparte (sin el límite de la lista): de ahí salen las estadísticas y «listo para encender».
  const alertRows = (await ds.listDiagnoses(tenantId, { since, onlyAlert: true, limit: 5000 })).filter((r) => Boolean(r.simulated) === sim);
  const quietRows = (await ds.listDiagnoses(tenantId, { since, onlyInteresting: true, limit: 300 })).filter((r) => Boolean(r.simulated) === sim && !r.wouldAlert);
  const rows = [...alertRows, ...quietRows];
  const scores = await ds.scoresFor(tenantId, rows.map((r) => r.id));
  const items = rows.map((r) => toItem(r, scores, userId));
  const alerting = items.filter((i) => i.wouldAlert);
  const days = new Set((await ds.listDiagnoses(tenantId, { since, limit: 5000 })).filter((r) => Boolean(r.simulated) === sim).map((r) => r.asOf)).size;
  const byScore = (k: string) => scores.filter((s) => s.score === k && alerting.some((a) => a.id === s.diagnosisId)).length;
  const acertado = byScore('acertado');
  const noAcertado = byScore('no_acertado');
  const scoredIds = new Set(scores.map((s) => s.diagnosisId));
  const stats = {
    days,
    diagnoses: items.length,
    wouldAlert: alerting.length,
    perDay: days ? Math.round((alerting.length / days) * 100) / 100 : 0,
    maxPerDay: t.diagMaxPorDia,
    scored: alerting.filter((a) => scoredIds.has(a.id)).length,
    acertado,
    noAcertado,
    noSe: byScore('no_se'),
    accuracy: acertado + noAcertado > 0 ? acertado / (acertado + noAcertado) : null,
    pendingScore: alerting.filter((a) => !a.myScore).length
  };
  const reasons: string[] = [];
  if (stats.days < READY.days) reasons.push(`lleva ${stats.days} días en sombra (mínimo ${READY.days})`);
  if (stats.scored < READY.scored) reasons.push(`${stats.scored} diagnósticos puntuados (mínimo ${READY.scored})`);
  if (stats.accuracy !== null && stats.accuracy < READY.accuracy) reasons.push(`acierto del ${Math.round(stats.accuracy * 100)} % (mínimo ${READY.accuracy * 100} %)`);
  if (stats.perDay > stats.maxPerDay) reasons.push(`${stats.perDay} avisos al día, por encima del presupuesto de atención (${stats.maxPerDay})`);
  const accounts = (await listAccounts(tenantId, { simulated: sim, trackedOnly: true })).map((a) => ({ id: a.id, name: a.name ?? formatCustomerId(a.customerId) }));
  const events = (await ds.listEvents(tenantId)).filter((e) => !e.accountId || accounts.some((a) => a.id === e.accountId));
  return {
    enabled: Boolean(state.enabled),
    state: { enabledAt: state.enabledAt ?? null, enabledBy: state.enabledBy ?? null, lastRunAt: state.lastRunAt ?? null, calibration: state.calibration ?? null },
    simulatedMode: sim,
    configured: Boolean(settings && settings.authMode !== 'none'),
    stats,
    ready: { ok: reasons.length === 0, reasons },
    items,
    events: events.map((e) => ({ hasEvidence: !!e.evidence, id: e.id, accountId: e.accountId, accountName: e.accountName, kind: e.kind, day: e.day, endDay: e.endDay, title: e.title, measuredForLeads: e.measuredForLeads, by: e.userName })),
    platform: PLATFORM_CHANGES,
    accounts,
    thresholds: { alfa: t.diagAlfa, z: t.diagZ }
  };
}

/** Cifra corta para la banda de Hoy: diagnósticos en sombra que esta persona aún no ha puntuado (últimos 14 días). */
export async function shadowBadge(tenantId: string, userId: number, now: Date = new Date()): Promise<{ enabled: boolean; pending: number; wouldAlert: number } | null> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return null;
  const sim = settings.authMode === 'sim';
  const rows = (await ds.listDiagnoses(tenantId, { since: addDays(zonedParts(now, TZ).date, -14), onlyAlert: true, limit: 5000 })).filter((r) => Boolean(r.simulated) === sim);
  const scores = await ds.scoresFor(tenantId, rows.map((r) => r.id));
  const mine = new Set(scores.filter((s) => s.userId === userId).map((s) => s.diagnosisId));
  return { enabled: Boolean(diagnosisState(settings).enabled), pending: rows.filter((r) => !mine.has(r.id)).length, wouldAlert: rows.length };
}

export type HallazgoView = {
  finding: FindingView | null;
  diagnosis: Diagnosis | null;
  meta: { id: string; asOf: string; status: string; wouldAlert: boolean; shadow: boolean; findingId: string | null } | null;
  account: { id: string; name: string; customerIdLabel: string; simulated: boolean } | null;
  scores: ScoreView[];
  myScore: { score: string; note: string | null } | null;
  /** Enlaces a Google Ads [formato de URL sin verificar con una cuenta real]. */
  links: { label: string; url: string }[];
  causeLabels: typeof CAUSE_LABELS;
  confidenceLabels: typeof CONFIDENCE_LABELS;
};

/**
 * Pantalla Hallazgo: el id puede ser de un hallazgo (ads_findings) o de un diagnóstico en sombra (ads_diagnoses). Con un
 * hallazgo 13 se enseña también su diagnóstico; con otro hallazgo, solo el hallazgo y sus respuestas.
 */
export async function hallazgoView(tenantId: string, id: string, userId: number, now: Date = new Date()): Promise<HallazgoView | null> {
  const finding = await findingViewById(tenantId, id, now);
  const row = finding ? await ds.diagnosisOfFinding(tenantId, finding.id) : await ds.getDiagnosis(tenantId, id);
  if (!finding && !row) return null;
  const accountId = finding?.accountId ?? row?.accountId ?? null;
  const acc = accountId ? await getAccount(tenantId, accountId) : null;
  const scores = row ? await ds.scoresFor(tenantId, [row.id]) : [];
  const d = row ? (row.diagnosis as unknown as Diagnosis) : null;
  const links: { label: string; url: string }[] = [];
  if (acc) {
    const cid = acc.customerId;
    // G4: los enlaces salen de lib/ads/links.ts (único sitio). Sin verificar con una sesión real no llevan parámetros de
    // cuenta ni de campaña (antes `__e` y `campaignId`, inventados): Google abre la última cuenta usada. Las etiquetas lo
    // dicen y la pantalla enseña el número copiable al lado (U5).
    const check = `comprueba arriba que estás en ${formatCustomerId(cid)}`;
    links.push({ label: `Abrir Google Ads (${check})`, url: adsDeepLink({ customerId: cid, view: 'resumen' }).url });
    for (const w of d?.where?.slice(0, 3) ?? []) links.push({ label: `Campañas en Google Ads: busca «${w.name}» (${check})`, url: adsDeepLink({ customerId: cid, campaignNativeId: w.campaign, view: 'campanas' }).url });
    links.push({ label: `Historial de cambios (${check})`, url: adsDeepLink({ customerId: cid, view: 'historial' }).url });
  }
  return {
    finding,
    diagnosis: d,
    meta: row ? { id: row.id, asOf: row.asOf, status: row.status, wouldAlert: row.wouldAlert, shadow: !row.findingId, findingId: row.findingId } : null,
    account: acc ? { id: acc.id, name: acc.name ?? formatCustomerId(acc.customerId), customerIdLabel: formatCustomerId(acc.customerId), simulated: acc.simulated } : null,
    scores: scores.map((s) => ({ user: s.userName, score: s.score, note: s.note, at: s.updatedAt.toISOString(), mine: s.userId === userId })),
    myScore: (() => {
      const m = scores.find((s) => s.userId === userId);
      return m ? { score: m.score, note: m.note } : null;
    })(),
    links,
    causeLabels: CAUSE_LABELS,
    confidenceLabels: CONFIDENCE_LABELS
  };
}
