import 'server-only';

// Módulo Google Ads · lote de términos (paso 4; diseño §14 con los cambios de la auditoría de §14.12). SOLO LECTURA de
// Google Ads: nada de aquí escribe en ninguna cuenta. Aplicar negativas con un clic es la decisión 9 de Enric (pendiente).
//
//  1. Descarga (trabajo «ads.terminos», 24 h por cuenta): términos por día (92 días cerrados la primera vez, o si el
//     histórico guardado no llega a tanto: 90 maduros más los 2 últimos, que aún reciben leads; después desde 3 días
//     antes del último dato), los de PMax y el origen del emparejamiento (aislados) y las palabras clave activas.
//  2. Cierre automático: una negativa del lote que aparece en el historial de cambios queda «aplicada».
//  3. Hallazgo 9 (control diario): un término nuevo que se lleva una parte grande del gasto del día sin convertir.
//  4. Lote (según el nivel del cliente: A y B cada 7 días, C cada 14): cascada de clasificación, simulación previa de la
//     estadística, propuestas con conflictos, y el hallazgo 10 mientras queden propuestas sin decidir.
import { AdsApiError, runQuery, type AdsConnection } from '@/lib/ads/client';
import { connectionFor } from '@/lib/ads/settings';
import { thresholdsOf, applyRuleResults } from '@/lib/ads/findings';
import { fichaFor } from '@/lib/ads/audit';
import { saveAuditData, auditDataRows } from '@/lib/ads/audit-store';
import { SIM_FICHAS } from '@/lib/ads/sim';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { isInflatedMeasurement, provisionalGoal, type FindingKind, type RuleResult } from '@/lib/ads/finding-rules';
import * as store from '@/lib/ads/store';
import * as fs from '@/lib/ads/findings-store';
import * as ts from '@/lib/ads/term-store';
import { TQ, parseKeywords, parseMatchSources, parseTermsDaily, parseTermsPmax, type KeywordRow } from '@/lib/ads/term-queries';
import { aggregateTerms, batchCadenceDays, buildProposals, classify, hardProtection, hiddenSpend, judgeOrder, lowSimilarityCut, matchApplied, normTerm, proposalKey, ruleNewTermEatsSpend, serviceParts, type JudgeVerdict, type ProposalDraft, type TermAgg, type TermClass, type TermCtx, type TermFicha } from '@/lib/ads/term-rules';
import { calibrate, replayHistory, type Calibration } from '@/lib/ads/term-stats';
import { JUDGE_MODEL, judgeGate, judgeTerms, relativeSimHigh, similarities, type JudgeGate } from '@/lib/ads/term-ai';
import { BY_HAND_PREFIX, isByHand, MOTIVE_INFO, type TermMotive } from '@/lib/ads/term-labels';
import { reportError } from '@/lib/core/errors';
import { inflightProposalIds, ourResources } from '@/lib/ads/write-store';
import { terminosHref } from '@/lib/ads/vistas';
import { maturePeriod } from '@/lib/ads/periodo';
import type { AdsAccount } from '@/lib/db/schema';

// --- Dónde se trabaja un hallazgo de términos (ADS-17-AVISOS) -------------------------------------------------------------

/** Los hallazgos que se resuelven en la pantalla Términos de su cuenta: el 9 (gasto en búsquedas) y el 10 (lote). */
export const TERM_FINDING_KINDS = ['termino_come_gasto', 'lote_terminos'] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ruta interna de Términos (vista «Lote») de la cuenta del hallazgo. Sale del `accountId` de la fila, nunca de la evidencia
 * guardada. null si no es de términos o no tiene una cuenta válida (entonces se usa el enlace normal del hallazgo).
 */
export function termFindingPath(f: { kind: string; accountId?: string | null }): string | null {
  if (!(TERM_FINDING_KINDS as readonly string[]).includes(f.kind)) return null;
  if (!f.accountId || !UUID_RE.test(f.accountId)) return null;
  return terminosHref(f.accountId, 'lote');
}

/** La misma ruta con la dirección pública (solo http o https); null sin BASE_URL válida o si no es de términos. */
export function termFindingUrl(baseUrl: string | null | undefined, f: { kind: string; accountId?: string | null }): string | null {
  const path = termFindingPath(f);
  const b = String(baseUrl ?? '').replace(/\/+$/, '');
  return path && /^https?:\/\//.test(b) ? `${b}${path}` : null;
}

const DEFAULT_TZ = 'Europe/Madrid';
const KEYWORDS_KIND = 'palabras_clave';
/** Días cerrados de la primera descarga: 90 maduros más los 2 últimos, que se guardan aunque aún reciban leads. */
const FIRST_DAYS = 92;
const KEEP_DAYS = 400;
const WINDOW_DAYS = 30;

export class AdsTermError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsTermError';
  }
}

const todayOf = (acc: AdsAccount, now: Date) => zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
const errMsg = (e: unknown) => (e instanceof AdsApiError ? e.message : 'Error interno (detalle en el registro de errores).');
const isQuota = (e: unknown) => e instanceof AdsApiError && (e.code === 'cupo_dia' || e.code === 'cupo_propio');

// --- 1. Descarga --------------------------------------------------------------------------------------------------------

/**
 * Días que pide la descarga de términos (fechas AAAA-MM-DD, ambas incluidas), siempre hasta ayer. Lo normal es refrescar
 * desde 3 días antes del último dato. Si el histórico guardado no cubre los 92 días cerrados (cuenta nueva o descargada
 * con la ventana antigua de 90), se amplía hasta ahí. Una recuperación más larga, tras muchos días de fallos, no se recorta.
 */
export function termDownloadRange(today: string, state?: { lastDataDate?: string | null; historyFrom?: string | null } | null): { from: string; to: string } {
  const to = addDays(today, -1);
  const floor = addDays(today, -FIRST_DAYS);
  const refresh = state?.lastDataDate ? addDays(state.lastDataDate, -3) : floor;
  const shortHistory = !state?.historyFrom || state.historyFrom > floor;
  return { from: shortHistory && floor < refresh ? floor : refresh, to };
}

export type TermSyncSummary = { accountId: string; from: string; to: string; rows: number; pmax: number | string; keywords: number | string; matchSource: string; applied: number; batch: string | null; finding9: string };

/** Descarga de términos de una cuenta y lo que va detrás (cierre, hallazgo 9 y lote si toca). */
export async function syncTerms(tenantId: string, accountId: string, opts: { now?: Date; signal?: AbortSignal; forceBatch?: boolean; readOnlyRefresh?:boolean; quota?:import('@/lib/ads/client').QuotaOpts } = {}): Promise<TermSyncSummary | { skipped: string }> {
  const now = opts.now ?? new Date();
  const { conn, reason, row } = await connectionFor(tenantId);
  if (!conn) return { skipped: reason ?? 'Google Ads no está configurado' };
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) return { skipped: 'esa cuenta ya no existe' };
  if (!acc.tracked) return { skipped: 'la cuenta no se sigue' };
  if (acc.simulated !== (row?.authMode === 'sim')) return { skipped: 'cuenta de otro modo (simulado o real)' };
  const today = todayOf(acc, now);
  const state = await ts.termAccount(tenantId, acc.id);
  const { from, to } = termDownloadRange(today, state);
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(conn, acc.customerId, q, { now, signal: opts.signal,...opts.quota });
  await ts.patchTermAccount(tenantId, acc.id, { lastAttemptAt: now });
  let rows = 0;
  try {
    const daily = parseTermsDaily(await run(TQ.daily(from, to)));
    rows = await ts.replaceTermDays(tenantId, acc.id, 'busqueda', from, to, daily);
  } catch (e) {
    if (isQuota(e)) return { skipped: errMsg(e) };
    if (!(e instanceof AdsApiError)) reportError({ source: 'ads', area: 'terminos', tenantId, message: 'Google Ads: error interno al descargar términos', error: e, severity: 'error' });
    await ts.patchTermAccount(tenantId, acc.id, { lastError: errMsg(e).slice(0, 1000), consecutiveFailures: (state?.consecutiveFailures ?? 0) + 1 });
    throw e;
  }
  const extraOk: Record<string, string> = { ...(state?.extraOkAt ?? {}) };
  const extraErr: Record<string, string> = { ...(state?.extraErrors ?? {}) };
  const isolated = async <T,>(key: string, fn: () => Promise<T>): Promise<T | string> => {
    try {
      const r = await fn();
      extraOk[key] = now.toISOString();
      delete extraErr[key];
      return r;
    } catch (e) {
      if (isQuota(e)) return 'cupo';
      extraErr[key] = errMsg(e).slice(0, 500);
      return `error: ${extraErr[key]}`;
    }
  };
  // PMax tiene su propia cobertura: sin un éxito conocido, o con un error pendiente, vuelve a pedir los 92 días aunque la
  // descarga principal ya solo necesite el refresco corto.
  const pmaxPending = !state?.extraOkAt?.pmax || Boolean(state?.extraErrors?.pmax);
  const pmaxFloor = addDays(today, -FIRST_DAYS);
  const pmaxFrom = pmaxPending && pmaxFloor < from ? pmaxFloor : from;
  const pmax = await isolated('pmax', async () => ts.replaceTermDays(tenantId, acc.id, 'pmax', pmaxFrom, to, parseTermsPmax(await run(TQ.pmax(pmaxFrom, to)))));
  // Sin cupo no hay error de Google, pero el tramo sigue sin descargar: se anota para que el próximo intento pida los 92 días.
  if (pmax === 'cupo') extraErr.pmax = 'Cupo agotado: descarga de PMax pendiente.';
  const keywords = await isolated('palabras', async () => {
    const list = parseKeywords(await run(TQ.keywords()));
    await saveAuditData(tenantId, acc.id, KEYWORDS_KIND, { ok: true, from: null, to: null, data: list }, now);
    return list.length;
  });
  let matchSource = 'al día';
  const lastMs = extraOk.origen ? Date.parse(extraOk.origen) : 0;
  if (now.getTime() - lastMs > 7 * 86_400_000) {
    const r = await isolated('origen', async () => {
      const map = parseMatchSources(await run(TQ.matchSource(addDays(today, -30), to)));
      await ts.setMatchSources(tenantId, acc.id, map);
      return map.size;
    });
    matchSource = typeof r === 'number' ? `${r} términos` : r;
  }
  await ts.purgeTermDays(tenantId, acc.id, addDays(today, -KEEP_DAYS));
  // Solo se llega aquí si la descarga principal ha ido bien: un fallo o el cupo no amplían el histórico declarado.
  const historyFrom = state?.historyFrom && state.historyFrom < from ? state.historyFrom : from;
  await ts.patchTermAccount(tenantId, acc.id, { lastOkAt: now, lastError: null, consecutiveFailures: 0, lastDataDate: to, historyFrom, extraOkAt: extraOk, extraErrors: extraErr });

  // Una visita no genera lotes, llamadas a IA ni avisos de términos.
  if(opts.readOnlyRefresh)return {accountId:acc.id,from,to,rows,pmax,keywords,matchSource,applied:0,batch:null,finding9:'sin evaluación'};
  const applied = await closeByHistory(tenantId, acc.id, now);
  const f9 = await evaluateNewTerms(tenantId, acc, now);
  let batch: string | null = null;
  if (opts.forceBatch || (await batchDue(tenantId, acc, today))) {
    const b = await buildBatch(tenantId, acc.id, { now });
    batch = 'batchId' in b ? `lote ${b.proposals} propuestas` : b.skipped;
  }
  return { accountId: acc.id, from, to, rows, pmax: typeof pmax === 'number' ? pmax : pmax, keywords: typeof keywords === 'number' ? keywords : keywords, matchSource, applied, batch, finding9: f9 };
}

async function batchDue(tenantId: string, acc: AdsAccount, today: string): Promise<boolean> {
  const st = await ts.termAccount(tenantId, acc.id);
  if (!st?.lastBatchAt) return true;
  return Boolean(st.nextBatchOn && st.nextBatchOn <= today);
}

// --- 2. Cierre automático por el historial de cambios -------------------------------------------------------------------

/**
 * Marca «aplicada» cada negativa pendiente o aprobada que ya aparece en el historial (desde 14 días antes del lote). Lote
 * final: las marcadas «a mano, sin verificar» también se buscan; si el historial las ve, pasan a verificadas (evento de Google).
 */
export async function closeByHistory(tenantId: string, accountId: string, now = new Date()): Promise<number> {
  const byHand = (await ts.appliedProposals(tenantId, accountId)).filter((p) => p.kind === 'negativa' && isByHand(p.appliedEvent));
  const open = [...(await ts.unappliedProposals(tenantId, accountId)), ...byHand];
  if (!open.length) return 0;
  const since = new Date(Math.min(...open.map((p) => p.createdAt.getTime())) - 14 * 86_400_000);
  // Escritura (paquete C): lo que creó o quitó la herramienta lo sabe su propio registro; esos eventos no cierran nada aquí
  // (así una negativa deshecha no vuelve a marcarse «aplicada» por su CREATE antiguo).
  const ours = await ourResources(tenantId, accountId);
  const events = (await ts.criterionEventsSince(tenantId, accountId, since)).filter((e) => !e.changedResource || !ours.has(e.changedResource));
  const hits = matchApplied(
    open.map((p) => ({ id: p.id, textNorm: normTerm(p.text), matchType: p.matchType, campaignNativeId: p.campaignNativeId, since: new Date(p.createdAt.getTime() - 14 * 86_400_000) })),
    events
  );
  for (const [id, e] of hits) await ts.updateProposals(tenantId, [id], { appliedAt: e.changeAt, appliedEvent: e.eventResourceName.slice(0, 300), appliedByEmail: e.userEmail?.slice(0, 255) ?? null });
  if (hits.size) {
    const batches = new Set(open.filter((p) => hits.has(p.id)).map((p) => p.batchId));
    for (const b of batches) await maybeCloseBatch(tenantId, b, now);
  }
  return hits.size;
}

/** Un lote se cierra solo cuando no queda nada pendiente ni aprobado sin aplicar. */
export async function maybeCloseBatch(tenantId: string, batchId: string, now: Date): Promise<void> {
  const b = await ts.getBatch(tenantId, batchId);
  if (!b || b.status !== 'abierto') return;
  const props = await ts.batchProposals(tenantId, batchId);
  // Una aplicada sin aprobar antes (el gestor la puso directamente en Google Ads) ya no está pendiente (revisor, 6).
  const pending = props.filter((p) => !p.appliedAt && (p.decision === 'pendiente' || (p.decision === 'aprobada' && p.kind === 'negativa')));
  if (!pending.length) await ts.updateBatch(tenantId, batchId, { status: 'cerrado', closedAt: now });
  const acc = await store.getAccount(tenantId, b.accountId);
  if (acc) await refreshLotFinding(tenantId, acc, now);
}

// --- Contexto de la cuenta ------------------------------------------------------------------------------------------------

type Cpl = { value: number | null; source: Calibration['cplSource']; note: string };

async function cplOf(tenantId: string, acc: AdsAccount, today: string): Promise<Cpl> {
  const goal = acc.clientId ? await fs.latestGoal(tenantId, acc.clientId) : null;
  if (goal?.cplMax && Number(goal.cplMax) > 0) return { value: Number(goal.cplMax), source: goal.kind === 'acordado' ? 'acordado' : 'provisional', note: goal.kind === 'acordado' ? 'objetivo acordado' : 'objetivo provisional (supuesto)' };
  const rows = await fs.dailyTotalsByAccount([acc.id], addDays(today, -110), today, tenantId);
  const g = provisionalGoal(rows, today);
  if (g.ok) return { value: g.cpl, source: 'linea_base', note: 'línea base de la cuenta (90 días), sin objetivo de negocio' };
  return { value: null, source: null, note: g.error };
}

async function termFicha(tenantId: string, acc: AdsAccount, now: Date): Promise<{ ficha: TermFicha | null; noOfrece: string[]; protegidos: string[]; rules: Awaited<ReturnType<typeof ts.termRules>> }> {
  const f = await fichaFor(tenantId, acc, now);
  const rules = await ts.termRules(tenantId, acc.id);
  const simNo = acc.simulated ? (SIM_FICHAS[acc.customerId]?.notOffered ?? []) : [];
  const noOfrece = [...new Set([...rules.filter((r) => r.kind === 'no_ofrece').map((r) => r.valueNorm), ...simNo.map((x) => normTerm(x))])].filter(Boolean);
  const protegidos = rules.filter((r) => r.kind === 'protegido').map((r) => r.valueNorm).filter(Boolean);
  return { ficha: f ? { brands: f.brands, competitors: f.competitors, zoneText: f.zoneText, services: f.services, sector: f.sector } : null, noOfrece, protegidos, rules };
}

/** Palabras clave activas guardadas. «known»: descargadas bien en los 3 últimos días (si no, no se proponen frases). */
async function keywordsOf(tenantId: string, accountId: string, st: { extraErrors?: Record<string, string> | null } | null, now: Date): Promise<{ map: Map<string, { text: string; match: string }[]>; known: boolean }> {
  const r = (await auditDataRows(tenantId, accountId)).find((x) => x.kind === KEYWORDS_KIND);
  const known = Boolean(r?.ok && now.getTime() - r.syncedAt.getTime() < 3 * 86_400_000 && !st?.extraErrors?.palabras);
  const list = (r?.ok ? (r.data as KeywordRow[]) : []) ?? [];
  const m = new Map<string, { text: string; match: string }[]>();
  for (const k of list) (m.get(k.campaignNativeId) ?? m.set(k.campaignNativeId, []).get(k.campaignNativeId)!).push({ text: k.text, match: k.match });
  return { map: m, known };
}

/** Rama de la medición rota abierta de la cuenta (hallazgo 12): «cero», «inflada», las dos o ninguna. */
export type MeasurementGate = { broken: boolean; branch: 'cero' | 'inflada' | 'ambas' | null; judgeOff: boolean; statOff: boolean };

/**
 * Tanda 3 (M7 de la revisión experta de la tanda 2): qué apaga en el lote una medición rota abierta.
 * - Rama «cero» (los contactos dejaron de contarse): juez y estadística apagados. Un término que sí convierte parecería
 *   no convertir y se propondría como negativa.
 * - Rama «inflada» (se cuentan de más): la estadística sigue apagada (la tasa de la cuenta está inflada y cortaría antes
 *   de tiempo), pero el juez sigue: contar de más nunca crea un falso «sin conversiones», solo protege de más.
 * El lote dice siempre qué rama está abierta.
 */
export function measurementGateOf(rows: { kind: string; status: string; title?: string | null; evidence?: unknown }[]): MeasurementGate {
  // --- E5 (feature/ads-final-avisos2): la rama «etiqueta» no apaga el juez ni la estadística ----------------------------
  // «La página ya no carga la etiqueta» es una sospecha del HTML (confianza media, sin racha a cero): sola no dice que los
  // contactos dejaran de contarse, y antes apagaba el juez de términos hasta 45 días.
  const isTagBranch = (f: { evidence?: unknown }) => ((f.evidence as { data?: { branch?: unknown } } | null | undefined)?.data?.branch ?? null) === 'etiqueta';
  const open = rows.filter((f) => f.kind === 'medicion_rota' && f.status === 'abierto' && !isTagBranch(f));
  // --- fin E5 --------------------------------------------------------------------------------------------------------------
  if (!open.length) return { broken: false, branch: null, judgeOff: false, statOff: false };
  const inflated = open.filter((f) => isInflatedMeasurement(f)).length;
  const branch = inflated === open.length ? 'inflada' : inflated ? 'ambas' : 'cero';
  return { broken: true, branch, judgeOff: branch !== 'inflada', statOff: true };
}

async function measurementGate(tenantId: string, accountId: string): Promise<MeasurementGate> {
  return measurementGateOf(await fs.liveFindings(tenantId, accountId));
}

// --- 3. Hallazgo 9 --------------------------------------------------------------------------------------------------------

export async function evaluateNewTerms(tenantId: string, acc: AdsAccount, now = new Date()): Promise<string> {
  const today = todayOf(acc, now);
  const settings = await store.getSettingsRow(tenantId);
  const t = thresholdsOf(settings);
  const st = await ts.termAccount(tenantId, acc.id);
  const rows = await ts.termRows(tenantId, acc.id, addDays(today, -4));
  const daily = await ts.campaignDaily(tenantId, acc.id, addDays(today, -4));
  const accountCost = new Map<string, number>();
  for (const d of daily) accountCost.set(d.day, (accountCost.get(d.day) ?? 0) + d.cost);
  const covered = (await fs.coveredDaysByAccount([acc.id], addDays(today, -4), today, tenantId)).get(acc.id) ?? new Set<string>();
  const { ficha, protegidos } = await termFicha(tenantId, acc, now);
  const cpl = await cplOf(tenantId, acc, today);
  const recent = aggregateTerms(rows, { from: addDays(today, -3), to: addDays(today, -1) }, today);
  // Solo los términos de estos días, con sus 90 días (para la protección dura), no toda la cuenta (revisor, 7).
  const all90 = aggregateTerms(await ts.termRows(tenantId, acc.id, addDays(today, -90), [...recent.keys()]), { from: addDays(today, -90), to: today }, today);
  const prot = new Set<string>();
  for (const a of recent.values()) if (hardProtection(all90.get(a.termNorm) ?? a, ficha, protegidos, cpl.value)) prot.add(a.termNorm);
  const campaigns = await ts.campaignInfo(tenantId, acc.id);
  const sourceOk = Boolean(st?.lastOkAt && now.getTime() - st.lastOkAt.getTime() < 48 * 3_600_000);
  const result: RuleResult = ruleNewTermEatsSpend({ accountId: acc.id, currency: acc.currency, today, rows, accountCost, covered, firstSeen: await ts.firstSeenMap(tenantId, acc.id), protectedTerms: prot, historyFrom: st?.historyFrom ?? null, cpl: cpl.value, sourceOk, campaignNames: new Map([...campaigns].map(([k, v]) => [k, v.name ?? k])), t });
  await fs.upsertRuleRun(tenantId, acc.id, 'termino_come_gasto', result.outcome, result.reason, result.dataThrough, now);
  await applyRuleResults(tenantId, acc, new Map<FindingKind, RuleResult>([['termino_come_gasto', result]]), now);
  return `${result.outcome}${result.findings.length ? ` (${result.findings.length})` : ''}`;
}

// --- 4. El lote ------------------------------------------------------------------------------------------------------------

export type BatchSummary = {
  groups: { motive: TermMotive; count: number; cost: number }[];
  info: Record<'protegido' | 'dudoso' | 'vigilar', { count: number; cost: number; items: { term: string; cost: number; clicks: number; conv: number; reason: string }[] }>;
  reviewedCost: number;
  reviewedTerms: number;
  hidden: ReturnType<typeof hiddenSpend>;
  blocked: { text: string; campaign: string; by: string }[];
  skipped: number;
  cpl: { value: number | null; source: string | null; note: string };
  judge: { mode: string; reason: string | null; asked: number; cached: number; calls: number; failed: number; wanted: number; capped: number; costUsd?: number };
  embeddings: { used: boolean; simHigh: number | null; error: string | null; embedded: number };
  measurementBroken: boolean;
  /** Tanda 3 (M7): rama de la medición rota abierta y qué apagó (sin campo en los lotes anteriores). */
  measurement?: MeasurementGate;
  stat: { enabled: boolean; reason: string | null; threshold: number | null; falsePositive: number | null };
  sources: Record<string, string | null>;
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Crea el lote de la cuenta (y deja el anterior abierto como sustituido, conservando lo aprobado sin aplicar). Sin términos
 * descargados todavía no se crea.
 */
export async function buildBatch(tenantId: string, accountId: string, opts: { now?: Date; userId?: number | null } = {}): Promise<{ batchId: string; proposals: number } | { skipped: string }> {
  const now = opts.now ?? new Date();
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) return { skipped: 'esa cuenta ya no existe' };
  const settings = await store.getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return { skipped: 'Google Ads no está configurado' };
  if (acc.simulated !== (settings.authMode === 'sim')) return { skipped: 'cuenta de otro modo (simulado o real)' };
  const t = thresholdsOf(settings);
  const st = await ts.termAccount(tenantId, acc.id);
  if (!st?.lastOkAt) return { skipped: 'todavía no se han descargado los términos de esta cuenta' };
  const today = todayOf(acc, now);
  const mature = maturePeriod({ p: String(WINDOW_DAYS) }, today).effective;
  if (!mature) return { skipped: 'no hay un periodo maduro que analizar' };
  const win = { from: mature.from, to: mature.to };
  // Desde lo que descargó el propio lote; conserva también la protección de conversiones recientes. Los meses anteriores que trae
  // el relleno de fondo (lib/ads/backfill.ts) no entran en la estadística ni en el juez: solo suman sus conversiones, que protegen.
  const rows = await ts.termRows(tenantId, acc.id, st.historyFrom ?? undefined);
  const aggs = aggregateTerms(rows, win, today);
  if (st.historyFrom) {
    for (const [term, conv] of await ts.termConversionsBefore(tenantId, acc.id, st.historyFrom)) {
      const a = aggs.get(term);
      if (a) a.life.conv += conv;
    }
  }
  const { ficha, noOfrece, protegidos } = await termFicha(tenantId, acc, now);
  const cpl = await cplOf(tenantId, acc, today);
  const measurement = await measurementGate(tenantId, acc.id);
  const historyDays = st.historyFrom ? Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${st.historyFrom}T12:00:00Z`)) / 86_400_000) : 0;

  // Simulación previa (regla 5 de 5.3): cada 30 días o si cambia el CPL máximo.
  let cal = st.calibration as unknown as Calibration | Record<string, never>;
  const stale = !st.calibratedAt || now.getTime() - st.calibratedAt.getTime() > 30 * 86_400_000 || (cal as Calibration).cpl !== cpl.value;
  if (stale) {
    cal = calibrateAccount(aggs, ficha, protegidos, cpl, historyDays, today, rows);
    await ts.patchTermAccount(tenantId, acc.id, { calibration: cal as unknown as Record<string, unknown>, calibratedAt: now });
  }
  const c = cal as Calibration;
  const statOn = Boolean(c.enabled && c.rho && c.threshold && cpl.value);

  // Embeddings: similitud con los servicios (solo evita el juez); umbral relativo a los protegidos duros de la cuenta.
  const services = serviceParts(ficha?.services);
  const candidates = [...aggs.values()].filter((a) => a.win.cost > 0 && !a.googleStatus);
  const known = await ts.termStates(tenantId, acc.id);
  const simRun = services.length ? await similarities(tenantId, Boolean(acc.simulated), services, [...candidates].sort((x, y) => y.win.cost - x.win.cost).map((a) => ({ termNorm: a.termNorm, display: a.display, known: known.get(a.termNorm)?.similarity !== null && known.get(a.termNorm) ? { value: known.get(a.termNorm)!.similarity!, ref: known.get(a.termNorm)!.similarityRef } : null })), { deadlineMs: opts.userId ? 45_000 : 200_000 }) : { values: new Map<string, number>(), ref: null, error: null, embedded: 0 };
  const hardSims = candidates.filter((a) => hardProtection(a, ficha, protegidos, cpl.value)).map((a) => simRun.values.get(a.termNorm)).filter((x): x is number => typeof x === 'number');
  const simHigh = simRun.values.size ? relativeSimHigh(hardSims, t.terminosSimSuelo) : null;

  const gate: JudgeGate = await judgeGate(tenantId, Boolean(acc.simulated), Number(settings.aiMonthlyCapUsd), now);
  const ctx: TermCtx = { ficha, noOfrece, protegidos, cpl: cpl.value, t, stat: statOn && !measurement.statOff ? { rho: c.rho!.rho, threshold: c.threshold! } : null, historyFrom: st.historyFrom, measurementBroken: measurement.judgeOff, judgeAllowed: gate.mode !== 'apagado', simHigh };
  const sim = (a: TermAgg) => simRun.values.get(a.termNorm) ?? null;

  // Pasada 1 sin juez: quién lo querría. Con tope por lote. Mejora D8: la cola larga también entra; primero los muy poco
  // parecidos a los servicios (por debajo del percentil 10 de la cuenta: los embeddings solo ordenan, no deciden) y,
  // dentro de cada grupo, los de más gasto.
  const first = candidates.map((a) => classify(a, ctx, null, sim(a)));
  const lowSim = lowSimilarityCut([...simRun.values.values()]);
  const isLow = (a: TermAgg) => lowSim !== null && (sim(a) ?? 1) < lowSim;
  const wanted = first
    .filter((x) => x.wantsJudge)
    .map((x) => aggs.get(x.termNorm)!)
    .sort((x, y) => y.win.cost - x.win.cost);
  // Revisor: los poco parecidos van primero, pero con media plaza del tope como mucho, para no desplazar a los de más gasto.
  // B4: la cola va entera (lo juzgado está en caché y no ocupa plaza); el tope limita solo las preguntas nuevas, y B3 las
  // mezcla con una semilla de cuenta y día antes de partirlas en lotes (`judgeQueue`).
  const toJudge = judgeOrder(wanted, isLow, t.terminosJuezMaxPorLote);
  const campaigns = await ts.campaignInfo(tenantId, acc.id);
  const decisions = (await ts.recentProposals(tenantId, acc.id, new Date(now.getTime() - 180 * 86_400_000)))
    .filter((p) => p.decision !== 'pendiente')
    .slice(0, 10)
    .map((p) => `<<<DATO NO FIABLE «${p.text}» FIN>>> → ${p.decision === 'aprobada' ? `negativa aprobada (${MOTIVE_INFO[p.motive as TermMotive]?.label ?? p.motive})` : `el gestor la sacó${p.decisionReason ? `: ${p.decisionReason}` : ''}`}`);
  const jr = await judgeTerms(
    tenantId,
    gate,
    ficha,
    noOfrece,
    decisions,
    toJudge.map((a) => ({ termNorm: a.termNorm, display: a.display, campaign: campaigns.get([...a.byCampaign.keys()][0] ?? '')?.name ?? '' })),
    Number(settings.aiMonthlyCapUsd),
    t.terminosJuezMaxPorLote,
    `${acc.id}|${today}`,
    now
  );
  // Las decisiones del gestor mandan sobre la caché (I8): lo sacado no se vuelve a proponer (skipKeys, abajo).
  const classes: TermClass[] = candidates.map((a) => classify(a, ctx, jr.verdicts.get(a.termNorm) ?? null, sim(a)));

  // Lo aplicado y lo sacado en 90 días no se repite; lo aprobado sin aplicar del lote anterior se conserva.
  const prev = await ts.recentProposals(tenantId, acc.id, new Date(now.getTime() - 90 * 86_400_000));
  const applied = await ts.appliedProposals(tenantId, acc.id);
  const skipKeys = new Set<string>([...prev.filter((p) => p.decision === 'excluida').map((p) => proposalKey({ text: p.text, matchType: p.matchType, campaignNativeId: p.campaignNativeId })), ...applied.map((p) => proposalKey({ text: p.text, matchType: p.matchType, campaignNativeId: p.campaignNativeId }))]);
  const kw = await keywordsOf(tenantId, acc.id, st, now);
  const built = buildProposals(classes, aggs, { keywords: kw.map, keywordsKnown: kw.known, skipKeys, cpl: cpl.value, ficha, protegidos }, t);

  // TER-12: negativas estadísticas o del juez aplicadas cuya revisión a 6 meses ya venció.
  const reviews: ProposalDraft[] = applied
    .filter((p) => p.kind === 'negativa' && p.reviewOn && p.reviewOn <= today && !prev.some((q) => q.kind === 'revisar_negativa' && q.text === p.text && q.campaignNativeId === p.campaignNativeId))
    .map((p) => ({ kind: 'revisar_negativa', motive: 'revisar_negativa', risk: 'R1', text: p.text, textNorm: normTerm(p.text), matchType: p.matchType as 'EXACT' | 'PHRASE', level: 'campana', campaignNativeId: p.campaignNativeId, termNorms: p.termNorms, cost: 0, clicks: 0, conversions: 0, reviewMonths: null, evidence: { reason: `aplicada el ${p.appliedAt?.toISOString().slice(0, 10)} por ${MOTIVE_INFO[p.motive as TermMotive]?.label ?? p.motive}; revisión a 6 meses (TER-12)`, terms: [] } }));
  const drafts = [...built.proposals, ...reviews];

  // Lote anterior abierto: lo aprobado sin aplicar pasa al nuevo (con su decisión); el anterior queda sustituido. Todo en
  // una transacción con candado por cuenta (revisor, importante 3): o se hace entero o no se hace, y dos lotes a la vez no.
  const summary = summarize(classes, aggs, drafts, built, cpl, gate, jr, wanted.length, simRun, simHigh, measurement, c, st, campaigns);
  summary.hidden = hiddenSpend(await ts.campaignDaily(tenantId, acc.id, win.from), rows, (await fs.coveredDaysByAccount([acc.id], win.from, win.to, tenantId)).get(acc.id) ?? new Set(), win);
  if (!kw.known) summary.blocked.unshift({ text: 'frases y fragmentos', campaign: 'todas', by: 'sin palabras clave activas al día: solo se proponen exactas' });
  const reviewOn = (m: number | null) => (m ? addDays(today, Math.round(m * 30.4)) : null);
  const committed = await ts.commitBatch(tenantId, acc.id, { tenantId, accountId: acc.id, createdAt: now, createdBy: opts.userId ?? null, periodFrom: win.from, periodTo: win.to, status: 'abierto', summary: summary as unknown as Record<string, unknown>, calibration: c as unknown as Record<string, unknown> }, now, (batchId, carried) => {
    const carriedKeys = new Map(carried.map((p) => [proposalKey({ text: p.text, matchType: p.matchType, campaignNativeId: p.campaignNativeId }), p]));
    const out: Parameters<typeof ts.insertProposals>[0] = drafts.map((d) => {
      const keep = carriedKeys.get(proposalKey(d));
      if (keep) carriedKeys.delete(proposalKey(d));
      return {
        tenantId,
        batchId,
        accountId: acc.id,
        kind: d.kind,
        motive: d.motive,
        risk: d.risk,
        text: d.text.slice(0, 300),
        matchType: d.matchType,
        level: d.level,
        campaignNativeId: d.campaignNativeId,
        termNorms: d.termNorms.slice(0, 200).map((x) => x.slice(0, 300)),
        cost: d.cost.toFixed(2),
        clicks: d.clicks,
        conversions: d.conversions.toFixed(4),
        currency: acc.currency,
        evidence: { ...d.evidence, campaignName: d.campaignNativeId ? (campaigns.get(d.campaignNativeId)?.name ?? null) : null } as Record<string, unknown>,
        decision: keep ? 'aprobada' : 'pendiente',
        decidedBy: keep?.decidedBy ?? null,
        decidedAt: keep?.decidedAt ?? null,
        reviewOn: reviewOn(d.reviewMonths),
        createdAt: now
      };
    });
    // Lo aprobado sin aplicar que esta vez no salió (p. ej. el término dejó de gastar) sigue pendiente de aplicar.
    for (const p of carriedKeys.values()) out.push({ tenantId, batchId, accountId: acc.id, kind: p.kind, motive: p.motive, risk: p.risk, text: p.text, matchType: p.matchType, level: p.level, campaignNativeId: p.campaignNativeId, termNorms: p.termNorms, cost: p.cost, clicks: p.clicks, conversions: p.conversions, currency: p.currency, evidence: p.evidence, decision: 'aprobada', decidedBy: p.decidedBy, decidedAt: p.decidedAt, reviewOn: p.reviewOn, createdAt: now });
    return out;
  });
  const { batchId, rows: newRows } = committed;

  // Clasificación por término (para la pantalla y el siguiente lote).
  const ms = await ts.matchSourcesOf(tenantId, acc.id);
  await ts.upsertTerms(
    classes.map((x) => {
      const a = aggs.get(x.termNorm)!;
      const s = simRun.values.get(x.termNorm);
      return {
        tenantId,
        accountId: acc.id,
        termNorm: x.termNorm,
        firstSeenDay: a.firstSeen,
        lastSeenDay: a.lastSeen,
        matchSources: ms.get(x.termNorm) ?? [],
        excluded: Boolean(a.googleStatus),
        motive: x.group,
        motiveMethod: x.method === 'proteccion' ? 'regla' : x.method === 'ninguno' ? null : x.method,
        protected: x.group === 'protegido',
        protectedReason: x.protectedReason?.slice(0, 200) ?? null,
        similarity: typeof s === 'number' ? s.toFixed(4) : null,
        similarityRef: typeof s === 'number' ? simRun.ref : null,
        judge: x.judge ? (x.judge as unknown as Record<string, unknown>) : null,
        stats: x.stat ? (x.stat as unknown as Record<string, unknown>) : {}
      };
    })
  );
  const level = acc.clientId ? ((await store.clientLevels(tenantId)).get(acc.clientId) ?? null) : null;
  await ts.patchTermAccount(tenantId, acc.id, { lastBatchAt: now, nextBatchOn: addDays(today, batchCadenceDays(level)) });
  if (!newRows.some((r) => r.decision === 'pendiente' || (r.decision === 'aprobada' && r.kind === 'negativa'))) await ts.updateBatch(tenantId, batchId, { status: 'cerrado', closedAt: now });
  await closeByHistory(tenantId, acc.id, now);
  await refreshLotFinding(tenantId, acc, now);
  return { batchId, proposals: newRows.length };
}

function calibrateAccount(aggs: Map<string, TermAgg>, ficha: TermFicha | null, protegidos: string[], cpl: Cpl, historyDays: number, today: string, rows: Awaited<ReturnType<typeof ts.termRows>>): Calibration {
  // Pool de ρ: términos de Búsqueda sin marca ni protegidos a mano (los de PMax tienen métricas parciales).
  const pool = [...aggs.values()].filter((a) => a.lifeMature.searchOnly && a.lifeMature.clicks > 0 && !(ficha && hardProtection({ termNorm: a.termNorm, win90: { cost: 0, clicks: 0, conv: 0 } }, ficha, protegidos, null)));
  const cal = calibrate({ cpl: cpl.value, cplSource: cpl.source, pool: pool.map((a) => ({ cost: a.lifeMature.cost, clicks: a.lifeMature.clicks, conversions: a.lifeMature.conv })), termCpcs: pool.map((a) => a.lifeMature.cost / a.lifeMature.clicks), weeklyClicks: pool.map((a) => a.weeklyClicks), historyDays });
  if (cal.enabled && cal.rho && cal.threshold && cpl.value) {
    // Reproducción indicativa: miradas semanales sobre lo guardado.
    const start = addDays(today, -historyDays);
    const weeks = Math.max(1, Math.floor(historyDays / 7));
    const byTerm = new Map<string, { day: string; clicks: number; conv: number; cost: number }[]>();
    for (const r of rows) if (r.source === 'busqueda') (byTerm.get(r.termNorm) ?? byTerm.set(r.termNorm, []).get(r.termNorm)!).push({ day: r.day, clicks: r.clicks, conv: r.conversions, cost: r.cost });
    const terms = [...byTerm].map(([term, list]) => {
      const cum = Array.from({ length: weeks }, (_, w) => {
        const until = addDays(start, (w + 1) * 7);
        const xs = list.filter((x) => x.day < until);
        return { n: xs.reduce((s, x) => s + x.clicks, 0), c: xs.reduce((s, x) => s + x.conv, 0), cost: xs.reduce((s, x) => s + x.cost, 0) };
      });
      return { term, weeks: cum, convertedAfter: (w: number) => list.some((x) => x.day >= addDays(start, (w + 1) * 7) && x.conv > 0) };
    });
    cal.replay = replayHistory(cal.rho.rho, cpl.value, cal.threshold, terms);
  }
  return cal;
}

function summarize(classes: TermClass[], aggs: Map<string, TermAgg>, drafts: ProposalDraft[], built: ReturnType<typeof buildProposals>, cpl: Cpl, gate: JudgeGate, jr: Awaited<ReturnType<typeof judgeTerms>>, wanted: number, simRun: Awaited<ReturnType<typeof similarities>>, simHigh: number | null, measurement: MeasurementGate, cal: Calibration, st: NonNullable<Awaited<ReturnType<typeof ts.termAccount>>>, campaigns: Map<string, { name: string | null }>): BatchSummary {
  const groups = new Map<TermMotive, { count: number; cost: number }>();
  for (const d of drafts) {
    const g = groups.get(d.motive) ?? groups.set(d.motive, { count: 0, cost: 0 }).get(d.motive)!;
    g.count++;
    g.cost = r2(g.cost + d.cost);
  }
  const info = { protegido: { count: 0, cost: 0, items: [] as BatchSummary['info']['protegido']['items'] }, dudoso: { count: 0, cost: 0, items: [] as BatchSummary['info']['dudoso']['items'] }, vigilar: { count: 0, cost: 0, items: [] as BatchSummary['info']['vigilar']['items'] } };
  for (const c of classes) {
    if (c.group !== 'protegido' && c.group !== 'dudoso' && c.group !== 'vigilar') continue;
    const a = aggs.get(c.termNorm)!;
    const g = info[c.group];
    g.count++;
    g.cost = r2(g.cost + a.win.cost);
    g.items.push({ term: a.display, cost: r2(a.win.cost), clicks: a.win.clicks, conv: r2(a.life.conv), reason: c.reason });
  }
  for (const g of Object.values(info)) g.items = g.items.sort((x, y) => y.cost - x.cost).slice(0, 60);
  const reviewed = classes.filter((c) => c.group !== 'fuera');
  return {
    groups: [...groups].map(([motive, v]) => ({ motive, ...v })),
    info,
    reviewedCost: r2(reviewed.reduce((s, c) => s + (aggs.get(c.termNorm)?.win.cost ?? 0), 0)),
    reviewedTerms: reviewed.length,
    hidden: { total: 0, hidden: 0, share: null, byCampaign: [] },
    blocked: built.blocked.slice(0, 30).map((b) => ({ text: b.text, campaign: campaigns.get(b.campaignNativeId)?.name ?? b.campaignNativeId, by: b.by })),
    skipped: built.skipped,
    cpl: { value: cpl.value, source: cpl.source, note: cpl.note },
    judge: { mode: gate.mode, reason: gate.reason, asked: jr.asked, cached: jr.cached, calls: jr.calls, failed: jr.failed, wanted, capped: Math.max(0, wanted - jr.verdicts.size), costUsd: Math.round(jr.costUsd * 10000) / 10000 },
    embeddings: { used: simRun.values.size > 0, simHigh, error: simRun.error, embedded: simRun.embedded },
    measurementBroken: measurement.broken,
    measurement,
    stat: { enabled: Boolean(cal.enabled), reason: cal.reason, threshold: cal.threshold, falsePositive: cal.falsePositive },
    sources: { terminos: st.lastError, pmax: st.extraErrors?.pmax ?? null, origen: st.extraErrors?.origen ?? null, palabras: st.extraErrors?.palabras ?? null }
  };
}

// --- Hallazgo 10 --------------------------------------------------------------------------------------------------------

/** Un hallazgo «lote de términos» por cuenta mientras su lote abierto tiene propuestas sin decidir; si no, se resuelve. */
export async function refreshLotFinding(tenantId: string, acc: AdsAccount, now = new Date()): Promise<void> {
  const batch = await ts.openBatch(tenantId, acc.id);
  const pending = batch ? await ts.countPending(tenantId, batch.id) : 0;
  const live = (await fs.liveFindings(tenantId, acc.id)).filter((f) => f.kind === 'lote_terminos');
  const causeKey = `lote:${acc.id}`;
  if (!batch || pending === 0) {
    for (const f of live) await fs.updateFinding(tenantId, f.id, { status: 'resuelto', resolvedAt: now, lastCheckedAt: now });
    await fs.upsertRuleRun(tenantId, acc.id, 'lote_terminos', 'ok', batch ? null : 'sin lote abierto', null, now);
    return;
  }
  const s = batch.summary as unknown as BatchSummary;
  const cost = (s.groups ?? []).reduce((x, g) => x + g.cost, 0);
  const title = `Lote de términos de ${acc.name ?? acc.customerId}: ${pending} propuesta${pending === 1 ? '' : 's'} por decidir`;
  const lines = [...(s.groups ?? []).map((g) => `${MOTIVE_INFO[g.motive]?.label ?? g.motive}: ${g.count} · ${r2(g.cost)} ${acc.currency ?? ''}`.trim()), `Periodo: ${batch.periodFrom} a ${batch.periodTo}.`];
  const evidence = { lines, data: { batchId: batch.id, pending, href: termFindingPath({ kind: 'lote_terminos', accountId: acc.id }) ?? `/dashboard/ads/cuentas/${acc.id}/terminos` }, fyi: false, campaignNativeId: null };
  const f = live.find((x) => x.causeKey === causeKey);
  if (f) await fs.updateFinding(tenantId, f.id, { title: title.slice(0, 300), evidence, exposure: cost.toFixed(2), lastSeenAt: now, lastCheckedAt: now });
  else await fs.insertFinding({ tenantId, accountId: acc.id, scope: 'cuenta', kind: 'lote_terminos', causeKey, episodeStartedAt: now, channel: 'lote', recipient: 'gestor', severity: 'baja', title: title.slice(0, 300), evidence, exposure: cost.toFixed(2), currency: acc.currency, confidence: 'alta', status: 'abierto', firstSeenAt: now, lastSeenAt: now, lastCheckedAt: now });
  await fs.upsertRuleRun(tenantId, acc.id, 'lote_terminos', 'hallazgo', null, batch.periodTo, now);
}

// --- Decisiones del gestor --------------------------------------------------------------------------------------------

type Who = { id: number };

/** Aprobar, sacar (excepción) o volver a pendiente. Solo propuestas de un lote abierto de la cuenta de la herramienta. */
export async function decideProposals(tenantId: string, user: Who, ids: string[], decision: 'aprobada' | 'excluida' | 'pendiente', reason: string | null, now = new Date()): Promise<{ message: string; batchId: string }> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length > 5000) throw new AdsTermError('Demasiadas propuestas a la vez (máximo 5.000).');
  const list = await ts.proposalsByIds(tenantId, uniqueIds);
  if (!list.length) throw new AdsTermError('Esas propuestas no existen.');
  const batchIds = new Set(list.map((p) => p.batchId));
  if (batchIds.size !== 1) throw new AdsTermError('Las propuestas son de lotes distintos.');
  const batch = await ts.getBatch(tenantId, [...batchIds][0]);
  if (!batch || batch.status !== 'abierto') throw new AdsTermError('Ese lote ya está cerrado o sustituido: abre el lote vigente.');
  // Escritura (paquete C): lo que se está aplicando ahora mismo en Google Ads no se puede decidir hasta que termine.
  const applying = await inflightProposalIds(tenantId, [batch.accountId]);
  if (list.some((p) => applying.has(p.id))) throw new AdsTermError('Alguna se está aplicando en Google Ads ahora mismo: espera un momento.');
  const editable = list.filter((p) => !p.appliedAt);
  if (!editable.length) throw new AdsTermError('Ya están aplicadas en Google Ads: no cambian.');
  await ts.updateProposals(
    tenantId,
    editable.map((p) => p.id),
    decision === 'pendiente' ? { decision, decidedBy: null, decidedAt: null, decisionReason: null } : { decision, decidedBy: user.id, decidedAt: now, decisionReason: reason?.trim().slice(0, 300) || null }
  );
  await maybeCloseBatch(tenantId, batch.id, now);
  const n = editable.length;
  const msg = decision === 'aprobada' ? `${n} aprobada${n === 1 ? '' : 's'}: cópialas abajo y pégalas en Google Ads; se marcarán «aplicadas» solas cuando salgan en el historial.` : decision === 'excluida' ? `${n} sacada${n === 1 ? '' : 's'} del lote: no se volverá${n === 1 ? '' : 'n'} a proponer en 90 días.` : `${n} de vuelta a pendiente.`;
  return { message: msg, batchId: batch.id };
}

/** Deshacer una decisión: vuelve a pendiente y reabre el lote si se cerró al decidir. SOLO ANOTA: no escribe en Google Ads. */
export async function undoDecision(tenantId: string, ids: string[], now = new Date()): Promise<{ accountId: string }> {
  const list = await ts.proposalsByIds(tenantId, [...new Set(ids)].slice(0, 5000));
  if (!list.length) throw new AdsTermError('Esas propuestas no existen.');
  if (new Set(list.map((p) => p.batchId)).size !== 1) throw new AdsTermError('Las propuestas son de lotes distintos.');
  const { batchId, accountId } = list[0];
  const applying = await inflightProposalIds(tenantId, [accountId]);
  if (list.some((p) => applying.has(p.id))) throw new AdsTermError('Alguna se está aplicando en Google Ads ahora mismo: espera un momento.');
  const r = await ts.undoDecisionInBatch(tenantId, accountId, batchId, list.map((p) => p.id));
  if (r.reason === 'no_vigente') throw new AdsTermError('Ya hay un lote más reciente: esta decisión no se puede deshacer.');
  if (r.reason === 'nada') throw new AdsTermError('Ya están aplicadas en Google Ads: no cambian.');
  const acc = await store.getAccount(tenantId, accountId);
  if (acc) await refreshLotFinding(tenantId, acc, now);
  return { accountId };
}

/**
 * Lote 6A (U13): «Marcar como pegadas a mano». Lo aprobado y sin aplicar del lote (negativas, también las que solo se pegan
 * a mano) queda «aplicada» con la fecha y quien lo marca, para que el lote no se quede abierto para siempre cuando el
 * historial de cambios no recoge la negativa. SOLO ANOTA: no escribe nada en Google Ads. Si después el historial la ve, no
 * cambia nada (ya no está sin aplicar).
 */
export async function markPastedByHand(tenantId: string, user: Who & { label: string }, batchId: string, now = new Date()): Promise<{ message: string; accountId: string; ids: string[] }> {
  const batch = await ts.getBatch(tenantId, batchId);
  if (!batch || batch.status !== 'abierto') throw new AdsTermError('Ese lote ya está cerrado o sustituido: abre el lote vigente.');
  const props = await ts.batchProposals(tenantId, batch.id);
  const applying = await inflightProposalIds(tenantId, [batch.accountId]);
  const ids = props.filter((p) => p.kind === 'negativa' && p.decision === 'aprobada' && !p.appliedAt && !applying.has(p.id)).map((p) => p.id);
  if (!ids.length) throw new AdsTermError(applying.size ? 'Lo aprobado se está aplicando en Google Ads ahora mismo: espera un momento.' : 'No hay nada aprobado pendiente de pegar.');
  await ts.updateProposals(tenantId, ids, { appliedAt: now, appliedEvent: `${BY_HAND_PREFIX}${user.id}`.slice(0, 300), appliedByEmail: `a mano, sin verificar (${user.label})`.slice(0, 255) });
  await maybeCloseBatch(tenantId, batch.id, now);
  const n = ids.length;
  return { message: `${n} negativa${n === 1 ? '' : 's'} marcada${n === 1 ? '' : 's'} como pegada${n === 1 ? '' : 's'} a mano, sin verificar (no se ha escrito nada en Google Ads; si el historial de cambios las ve, se verifican solas).`, accountId: batch.accountId, ids };
}

/**
 * Lote final (revisor de la tanda 6, MEDIO): «Quitar la marca». Lo marcado «a mano, sin verificar» en el lote vuelve a
 * «aprobada · por pegar». Solo en el lote vigente de la cuenta (abierto, o cerrado por la propia marca y sin otro después):
 * si estaba cerrado, se reabre. Lo verificado por el historial o aplicado por la herramienta no se toca. SOLO ANOTA.
 */
export async function unmarkPastedByHand(tenantId: string, batchId: string, now = new Date()): Promise<{ message: string; accountId: string; ids: string[] }> {
  const batch = await ts.getBatch(tenantId, batchId);
  if (!batch || (batch.status !== 'abierto' && batch.status !== 'cerrado')) throw new AdsTermError('Ese lote ya está sustituido: abre el lote vigente.');
  // Revisor: la comprobación de «lote vigente», el desmarcado y la reapertura van juntos con el candado de la cuenta.
  const r = await ts.unmarkByHandInBatch(tenantId, batch.accountId, batch.id, BY_HAND_PREFIX);
  if (r.reason === 'sustituido') throw new AdsTermError('Ese lote ya está sustituido: abre el lote vigente.');
  if (r.reason === 'no_vigente') throw new AdsTermError('Ya hay un lote más reciente: la marca de este ya no se puede quitar.');
  if (r.reason === 'nada') throw new AdsTermError('No hay nada marcado a mano en este lote.');
  const ids = r.ids;
  const acc = await store.getAccount(tenantId, batch.accountId);
  if (acc) await refreshLotFinding(tenantId, acc, now);
  const n = ids.length;
  return { message: `Marca quitada: ${n} negativa${n === 1 ? '' : 's'} vuelve${n === 1 ? '' : 'n'} a «por pegar».`, accountId: batch.accountId, ids };
}

/** Lista de la cuenta: «no ofrece» o «protegido». Cuenta desde el lote siguiente (o «Rehacer el lote»). */
export async function addTermListValue(tenantId: string, user: Who, accountId: string, kind: string, value: string): Promise<{ message: string }> {
  if (kind !== 'no_ofrece' && kind !== 'protegido') throw new AdsTermError('Esa lista no existe.');
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsTermError('Esa cuenta no existe.');
  const v = String(value ?? '').trim().slice(0, 120);
  const vn = normTerm(v);
  if (vn.length < 3) throw new AdsTermError('Escribe al menos 3 letras.');
  await ts.addTermRule({ tenantId, accountId: acc.id, kind, value: v, valueNorm: vn.slice(0, 200), createdBy: user.id });
  return { message: kind === 'no_ofrece' ? `«${v}» añadido a lo que no ofrece: cuenta desde el próximo lote (o «Rehacer el lote»).` : `«${v}» protegido: ninguna negativa lo tocará desde el próximo lote.` };
}

export async function removeTermListValue(tenantId: string, id: string): Promise<void> {
  if (!(await ts.deleteTermRule(tenantId, id))) throw new AdsTermError('Ese valor ya no está en la lista.');
}

export type { JudgeVerdict };
