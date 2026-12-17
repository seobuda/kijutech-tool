// Módulo Google Ads · oportunidades del CRM (ADS-17-OPORT): reglas PURAS, sin base de datos ni red. Se prueban en
// tests/ads-opportunities.test.ts. Contrato y criterio de fechas en lib/ads/opportunities/contract.ts.
//  - Normaliza una oportunidad de GoHighLevel quedándose solo con lo necesario para medir (nada de nombre ni contacto).
//  - Etapa actual ≠ fecha real: la fecha exacta de cualificado solo existe si la etapa ACTUAL es la de cualificado; si ya
//    pasó a venta, es una cota. La venta tiene fecha exacta con el cambio de estado a ganada.
//  - Duplicados por id, cruce con el envío del formulario por contacto (en memoria) y coincidencias ambiguas.
//  - T11 (curva de cualificación por cohorte con censura), T31 (leads del negocio por mes) y T32 (tasa de cierre, que
//    reutiliza closeRateTrend de lead-rules para no tener dos definiciones).
// Sin IA: todo es contar, ordenar y comparar fechas (directiva de optimización de IA).
import { closeRateTrend, STAGE_RANK, type LeadStage, type QLead } from '@/lib/ads/lead-rules';
import {
  EMPTY_TOTALS,
  LAG_HORIZONS,
  LAG_MIN_EVENTS,
  MATCH_AFTER_MS,
  MATCH_BEFORE_MS,
  PUBLIC_ROWS_MAX,
  type BusinessLeadMonth,
  type CloseRateView,
  type DateQuality,
  type LagCurve,
  type MatchKind,
  type OppLoadState,
  type OpportunitySnapshot,
  type OpportunityTotals,
  type OppSourceKind,
  type OppStatus,
  type PublicDate,
  type PublicOppRow,
  type PublicStage,
  type StageMap
} from '@/lib/ads/opportunities/contract';

const DAY = 86_400_000;
const MIN_PLAUSIBLE = Date.UTC(2015, 0, 1);

// --- Registros internos (solo servidor: llevan referencias externas que nunca salen a la pantalla) ----------------------

export type OppRecord = {
  /** Id externo (GoHighLevel) o referencia opaca del CSV. */
  key: string;
  /** Solo para cruzar con los envíos en memoria; nunca se guarda ni se devuelve. */
  contactKey: string | null;
  pipelineId: string | null;
  stageId: string | null;
  stageLabel: string | null;
  status: OppStatus;
  createdAt: Date;
  /** Entrada en la etapa ACTUAL (lastStageChangeAt). */
  stageEnteredAt: Date | null;
  /** Último cambio de estado (lastStatusChangeAt): es la fecha de la venta si el estado es ganada. */
  statusChangedAt: Date | null;
  /** Envío del formulario indicado por el propio CSV (opaco). */
  submissionRef: string | null;
  value: number | null;
};

export type SubmissionRef = { ref: string; contactKey: string | null; submittedAt: Date };

const str = (v: unknown, max = 100): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Fecha plausible (desde 2015 y como mucho un día en el futuro) o null. */
export function plausibleDate(v: unknown, now: Date): Date | null {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : typeof v === 'number' ? new Date(v) : typeof v === 'string' ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const t = d.getTime();
  return t >= MIN_PLAUSIBLE && t <= now.getTime() + DAY ? d : null;
}

const GHL_STATUS: Record<string, OppStatus> = { open: 'abierta', won: 'ganada', lost: 'perdida', abandoned: 'abandonada' };

export type GhlNormalized = { ok: true; record: OppRecord; invalidDate: boolean } | { ok: false; why: 'otra_ubicacion' | 'invalida' };

/**
 * Una oportunidad de GET /opportunities/search. Se queda con id, contacto (solo para cruzar), embudo, etapa, estado,
 * fechas y valor. Descarta el nombre de la oportunidad, el objeto contact (nombre, correo, teléfono), la persona asignada,
 * la fuente en texto libre y los campos personalizados. Si la oportunidad es de otra subcuenta, se descarta.
 */
export function normalizeGhlOpportunity(raw: unknown, locationId: string, now: Date): GhlNormalized {
  if (!raw || typeof raw !== 'object') return { ok: false, why: 'invalida' };
  const r = raw as Record<string, unknown>;
  const loc = str(r.locationId, 60);
  if (loc && loc !== locationId) return { ok: false, why: 'otra_ubicacion' };
  const key = str(r.id, 100);
  const status = GHL_STATUS[String(r.status ?? '').toLowerCase()];
  const createdAt = plausibleDate(r.createdAt, now);
  if (!key || !status || !createdAt) return { ok: false, why: 'invalida' };
  const contact = r.contact && typeof r.contact === 'object' ? (r.contact as Record<string, unknown>) : {};
  let invalidDate = false;
  const sane = (v: unknown): Date | null => {
    if (v === null || v === undefined || v === '') return null;
    const d = plausibleDate(v, now);
    // Antes del alta (con un minuto de margen) no puede ser: la fecha no es fiable.
    if (!d || d.getTime() < createdAt.getTime() - 60_000) {
      invalidDate = true;
      return null;
    }
    return d;
  };
  const stageEnteredAt = sane(r.lastStageChangeAt);
  const statusChangedAt = sane(r.lastStatusChangeAt);
  const mv = typeof r.monetaryValue === 'number' ? r.monetaryValue : Number.NaN;
  return {
    ok: true,
    invalidDate,
    record: {
      key,
      contactKey: str(r.contactId, 100) ?? str(contact.id, 100),
      pipelineId: str(r.pipelineId, 100),
      stageId: str(r.pipelineStageId, 100),
      stageLabel: null,
      status,
      createdAt,
      stageEnteredAt,
      statusChangedAt,
      submissionRef: null,
      value: Number.isFinite(mv) && mv >= 0 ? Math.round(mv * 100) / 100 : null
    }
  };
}

/** Etiquetas de las etapas de GET /opportunities/pipelines (configuración del cliente, no datos personales). */
export function parseGhlPipelines(raw: unknown): { pipelines: { id: string; name: string }[]; stageLabels: Record<string, string> } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(r.pipelines) ? r.pipelines : [];
  const pipelines: { id: string; name: string }[] = [];
  const stageLabels: Record<string, string> = {};
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const pp = p as Record<string, unknown>;
    const id = str(pp.id);
    if (!id) continue;
    const name = str(pp.name, 80) ?? 'Embudo';
    pipelines.push({ id, name });
    for (const s of Array.isArray(pp.stages) ? pp.stages : []) {
      if (!s || typeof s !== 'object') continue;
      const sid = str((s as Record<string, unknown>).id);
      const sname = str((s as Record<string, unknown>).name, 80);
      if (sid) stageLabels[sid] = list.length > 1 ?`${name} · ${sname ?? 'Etapa'}` : (sname ?? 'Etapa');
    }
  }
  return { pipelines: pipelines.slice(0, 50), stageLabels };
}

/** Sugerencia de etapa de Kijutech por el nombre de la etapa. Solo sugiere: hasta que alguien la confirma no cuenta. */
export function suggestStage(label: string | null): LeadStage | null {
  const s = (label ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  if (!s) return null;
  if (/no valid|spam|basura|junk|descartad|falso|duplicad|invalid/.test(s)) return 'no_valido';
  if (/perdid|lost/.test(s)) return null;
  if (/ganad|\bwon\b|venta|vendid|contratad|firmad|cerrado ganado|closed won/.test(s)) return 'venta';
  if (/cualific|qualif|presupuest|propuesta|visita|cita|reunion|demo/.test(s)) return 'cualificado';
  if (/contactad|contacted|valido|interesad/.test(s)) return 'valido';
  if (/nuev|\bnew\b|entrante|sin contactar/.test(s)) return 'nuevo';
  return null;
}

/** Etapa de Kijutech: ganada siempre es venta; si no, la del mapa confirmado (null si la etapa no está mapeada). */
export function effectiveStage(r: Pick<OppRecord, 'status' | 'stageId'>, map: StageMap): LeadStage | null {
  if (r.status === 'ganada') return 'venta';
  return r.stageId && map[r.stageId] ? map[r.stageId] : null;
}

export type StageEvent = { reached: boolean; at: Date | null; quality: DateQuality };

/** Cualificación: exacta solo si la etapa actual ES la de cualificado; si ya está más adelante, la fecha es una cota. */
export function qualifiedEvent(r: OppRecord, map: StageMap): StageEvent {
  const st = effectiveStage(r, map);
  if (!st || STAGE_RANK[st] < STAGE_RANK.cualificado) return { reached: false, at: null, quality: 'desconocida' };
  // La etapa en la que está (aunque esté ganada o perdida): si es la de cualificado, su entrada es la fecha exacta.
  const current = r.stageId ? (map[r.stageId] ?? null) : null;
  // Con varias etapas mapeadas como cualificado, la entrada en la actual puede no ser la primera: solo es cota.
  const severalQualified = Object.values(map).filter((v) => v === 'cualificado').length > 1;
  if (current === 'cualificado' && severalQualified) return r.stageEnteredAt ? { reached: true, at: r.stageEnteredAt, quality: 'cota' } : { reached: true, at: null, quality: 'desconocida' };
  if (current === 'cualificado') return r.stageEnteredAt ? { reached: true, at: r.stageEnteredAt, quality: 'exacta' } : { reached: true, at: null, quality: 'desconocida' };
  // Está más adelante (o ganada desde otra etapa): se cualificó antes de entrar en la etapa actual o de ganarse.
  const bound = (current && STAGE_RANK[current] > STAGE_RANK.cualificado ? r.stageEnteredAt : null) ?? (r.status === 'ganada' ? r.statusChangedAt : null);
  return bound ? { reached: true, at: bound, quality: 'cota' } : { reached: true, at: null, quality: 'desconocida' };
}

/** Venta: exacta con el cambio de estado a ganada; si solo está en una etapa mapeada como venta, la entrada en ella. */
export function wonEvent(r: OppRecord, map: StageMap): StageEvent {
  if (r.status === 'ganada') return r.statusChangedAt ? { reached: true, at: r.statusChangedAt, quality: 'exacta' } : { reached: true, at: null, quality: 'desconocida' };
  if (effectiveStage(r, map) === 'venta' && r.status === 'abierta') {
    const severalSale = Object.values(map).filter((v) => v === 'venta').length > 1;
    return r.stageEnteredAt ? { reached: true, at: r.stageEnteredAt, quality: severalSale ? 'cota' : 'exacta' } : { reached: true, at: null, quality: 'desconocida' };
  }
  return { reached: false, at: null, quality: 'desconocida' };
}

/** Quita duplicados por id (p. ej. la misma oportunidad en dos páginas): se queda con la que cambió más tarde. */
export function dedupeRecords(records: OppRecord[]): { records: OppRecord[]; dropped: number } {
  const last = (r: OppRecord) => Math.max(r.createdAt.getTime(), r.stageEnteredAt?.getTime() ?? 0, r.statusChangedAt?.getTime() ?? 0);
  const by = new Map<string, OppRecord>();
  for (const r of records) {
    const prev = by.get(r.key);
    if (!prev || last(r) > last(prev)) by.set(r.key, r);
  }
  return { records: [...by.values()], dropped: records.length - by.size };
}

export type MatchResult = { match: MatchKind; sub: SubmissionRef | null };

/**
 * Cruce con los envíos de formulario. Por contacto (en memoria) o por la referencia de envío del CSV. Un envío reclamado
 * por dos oportunidades no se atribuye a ninguna (ambigua): mejor sin atribuir que contar dos veces el mismo lead.
 */
export function matchSubmissions(records: OppRecord[], subs: SubmissionRef[] | null): Map<string, MatchResult> {
  const out = new Map<string, MatchResult>();
  const byContact = new Map<string, SubmissionRef[]>();
  const byRef = new Map<string, SubmissionRef>();
  for (const s of subs ?? []) {
    byRef.set(s.ref, s);
    if (s.contactKey) byContact.set(s.contactKey, [...(byContact.get(s.contactKey) ?? []), s]);
  }
  const claims = new Map<string, string[]>();
  for (const r of records) {
    if (r.submissionRef) {
      // El CSV ya dice de qué envío viene; si además tenemos la lista, se usa su fecha.
      const sub = byRef.get(r.submissionRef) ?? { ref: r.submissionRef, contactKey: null, submittedAt: r.createdAt };
      out.set(r.key, { match: 'envio', sub });
      claims.set(sub.ref, [...(claims.get(sub.ref) ?? []), r.key]);
      continue;
    }
    if (!subs || !r.contactKey) {
      out.set(r.key, { match: 'no_cruzado', sub: null });
      continue;
    }
    const t = r.createdAt.getTime();
    const cands = (byContact.get(r.contactKey) ?? []).filter((s) => s.submittedAt.getTime() >= t - MATCH_BEFORE_MS && s.submittedAt.getTime() <= t + MATCH_AFTER_MS);
    if (cands.length === 0) out.set(r.key, { match: 'sin_envio', sub: null });
    else if (cands.length > 1) out.set(r.key, { match: 'ambigua', sub: null });
    else {
      out.set(r.key, { match: 'envio', sub: cands[0] });
      claims.set(cands[0].ref, [...(claims.get(cands[0].ref) ?? []), r.key]);
    }
  }
  for (const keys of claims.values()) if (keys.length > 1) for (const k of keys) out.set(k, { match: 'ambigua', sub: null });
  return out;
}

// --- Fechas en hora de Madrid ----------------------------------------------------------------------------------------

const YMD = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' });
export const ymdMadrid = (d: Date): string => YMD.format(d);
const monthOf = (d: Date) => ymdMadrid(d).slice(0, 7);
const pub = (e: StageEvent | null): PublicDate | null => (e && e.reached ? { date: e.at ? ymdMadrid(e.at) : null, quality: e.quality } : null);

// --- Filas de trabajo (servidor) -------------------------------------------------------------------------------------

export type WorkRow = {
  r: OppRecord;
  stage: LeadStage | null;
  match: MatchKind;
  leadAt: Date;
  leadFrom: 'envio' | 'alta';
  unit: string;
  qualified: StageEvent;
  won: StageEvent;
};

export function workRows(records: OppRecord[], subs: SubmissionRef[] | null, map: StageMap): WorkRow[] {
  const m = matchSubmissions(records, subs);
  return records.map((r): WorkRow => {
    const mr = m.get(r.key) ?? { match: 'no_cruzado' as const, sub: null };
    // La fecha del lead es la del envío si se cruzó sin duda y no es posterior al alta (con el margen del cruce).
    const useSub = mr.match === 'envio' && mr.sub && mr.sub.submittedAt.getTime() <= r.createdAt.getTime() + MATCH_AFTER_MS;
    return {
      r,
      stage: effectiveStage(r, map),
      match: mr.match,
      leadAt: useSub ? mr.sub!.submittedAt : r.createdAt,
      // Un envío que solo conocemos por la referencia del CSV no trae fecha propia (lleva la del alta, el mismo objeto).
      leadFrom: useSub && mr.sub!.submittedAt !== r.createdAt ? 'envio' : 'alta',
      unit: mr.match === 'envio' && mr.sub ? `s:${mr.sub.ref}` : `o:${r.key}`,
      qualified: qualifiedEvent(r, map),
      won: wonEvent(r, map)
    };
  });
}

// --- T11: curva de cualificación / venta ------------------------------------------------------------------------------

function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i];
}

export function lagCurve(rows: WorkRow[], now: Date, kind: 'cualificado' | 'venta', hasMap: boolean): LagCurve {
  const ev = (w: WorkRow) => (kind === 'cualificado' ? w.qualified : w.won);
  const lagOf = (w: WorkRow): number | null => {
    const e = ev(w);
    if (!e.reached || e.quality !== 'exacta' || !e.at) return null;
    const d = (e.at.getTime() - w.leadAt.getTime()) / DAY;
    // Un evento claramente anterior al lead no es una fecha fiable.
    return d < -1 / 24 ? null : Math.max(0, d);
  };
  let exact = 0;
  let bounded = 0;
  let unknown = 0;
  const base: { w: WorkRow; lag: number | null }[] = [];
  for (const w of rows) {
    const e = ev(w);
    const lag = lagOf(w);
    if (e.reached && lag === null) {
      if (e.quality === 'cota') bounded++;
      else unknown++;
      continue; // fuera de la curva: no se sabe cuándo llegó
    }
    if (lag !== null) exact++;
    base.push({ w, lag });
  }
  const age = (w: WorkRow) => (now.getTime() - w.leadAt.getTime()) / DAY;
  const horizons = LAG_HORIZONS.map((days) => {
    const mature = base.filter((b) => age(b.w) >= days);
    const reached = mature.filter((b) => b.lag !== null && b.lag <= days).length;
    return { days, mature: mature.length, reached, rate: mature.length ? reached / mature.length : null };
  });
  const lags = base
    .map((b) => b.lag)
    .filter((x): x is number => x !== null)
    .sort((a, b) => a - b);
  // Espera recomendada: entre los leads con 90 días, en qué horizonte ya ha llegado el 80 % de lo que llega a 90 días.
  const lags90 = base
    .filter((b) => age(b.w) >= 90 && b.lag !== null && b.lag <= 90)
    .map((b) => b.lag!)
    .sort((a, b) => a - b);
  const waitDays = lags90.length >= LAG_MIN_EVENTS ? (LAG_HORIZONS.find((h) => lags90.filter((l) => l <= h).length / lags90.length >= 0.8) ?? 90) : null;
  const cohortMap = new Map<string, { leads: number; reached: number; last: number }>();
  for (const w of rows) {
    const k = monthOf(w.leadAt);
    const c = cohortMap.get(k) ?? { leads: 0, reached: 0, last: 0 };
    c.leads++;
    if (ev(w).reached) c.reached++;
    c.last = Math.max(c.last, w.leadAt.getTime());
    cohortMap.set(k, c);
  }
  const cohorts = [...cohortMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, c]) => {
      const [y, mo] = month.split('-').map(Number);
      const monthEnd = Date.UTC(y, mo, 1);
      return { month, leads: c.leads, reached: c.reached, rate: c.leads ? c.reached / c.leads : null, mature: monthEnd + 90 * DAY <= now.getTime() };
    });
  const enough = (kind === 'venta' || hasMap) && exact >= LAG_MIN_EVENTS;
  const reason = kind === 'cualificado' && !hasMap ? 'Falta confirmar qué etapa del embudo es «cualificado».' : exact < LAG_MIN_EVENTS ? `Hacen falta al menos ${LAG_MIN_EVENTS} casos con fecha exacta (hay ${exact}).` : null;
  return { kind, enough, reason, exactEvents: exact, boundedEvents: bounded, unknownEvents: unknown, medianDays: quantile(lags, 0.5), p80Days: quantile(lags, 0.8), horizons, waitDays, cohorts };
}

// --- T31: leads del negocio por mes -----------------------------------------------------------------------------------

export function businessLeadsByMonth(rows: WorkRow[]): BusinessLeadMonth[] {
  const by = new Map<string, { units: Set<string>; fromForm: Set<string>; withoutForm: number; ambiguous: number; notCrossed: number }>();
  for (const w of rows) {
    const k = monthOf(w.leadAt);
    const b = by.get(k) ?? { units: new Set<string>(), fromForm: new Set<string>(), withoutForm: 0, ambiguous: 0, notCrossed: 0 };
    if (!b.units.has(w.unit)) {
      b.units.add(w.unit);
      if (w.match === 'envio') b.fromForm.add(w.unit);
      else if (w.match === 'sin_envio') b.withoutForm++;
      else if (w.match === 'ambigua') b.ambiguous++;
      else b.notCrossed++;
    }
    by.set(k, b);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, b]) => ({ month, total: b.units.size, fromForm: b.fromForm.size, withoutForm: b.withoutForm, ambiguous: b.ambiguous, notCrossed: b.notCrossed }));
}

/** Entrada para totalLeadsArbiter (NEG-06) con los leads del negocio en lugar de solo los formularios. */
export function arbiterMonths(months: BusinessLeadMonth[], googleByMonth: Record<string, number | null>): { month: string; totalLeads: number; googleConversions: number | null }[] {
  return months.map((m) => ({ month: m.month, totalLeads: m.total, googleConversions: googleByMonth[m.month] ?? null }));
}

// --- T32: tasa de cierre ----------------------------------------------------------------------------------------------

/** Convierte las filas a QLead para reutilizar closeRateTrend (misma definición de válido y venta que el resto de Ads). */
export function toQLeads(rows: WorkRow[]): QLead[] {
  return rows.map((w) => ({ id: w.r.key, submittedAt: w.leadAt, stage: w.stage ?? 'nuevo', invalidReason: null, campaignNativeId: null, formName: null, service: null, value: w.r.value, isTest: false }));
}

export const IMMATURE_P80_DAYS = 45;

export function closeRateView(rows: WorkRow[], now: Date, saleLag: LagCurve, hasMap: boolean): CloseRateView {
  const t = closeRateTrend(toQLeads(rows), now);
  const q = 91 * DAY;
  const n = now.getTime();
  const salesByDate = { current: 0, previous: 0, unknownDate: 0 };
  for (const w of rows) {
    if (!w.won.reached) continue;
    if (w.won.quality !== 'exacta' || !w.won.at) {
      salesByDate.unknownDate++;
      continue;
    }
    const at = w.won.at.getTime();
    if (at >= n - q && at < n) salesByDate.current++;
    else if (at >= n - 2 * q && at < n - q) salesByDate.previous++;
  }
  // Sin curva de venta fiable no se puede saber si el trimestre ha madurado: se trata como inmaduro (prudencia).
  const currentImmature = saleLag.p80Days === null || !saleLag.enough || saleLag.p80Days > IMMATURE_P80_DAYS;
  const enough = hasMap && t.enough;
  const reason = !hasMap ? 'Falta confirmar qué etapas del embudo son lead válido.' : !t.enough ? 'Hacen falta al menos 3 ventas en cada trimestre.' : null;
  return { enough, reason, cohort: { current: t.current, previous: t.previous }, salesByDate, currentImmature, drop: enough && t.drop, dropTrusted: enough && t.drop && !currentImmature };
}

// --- Instantánea para la pantalla ---------------------------------------------------------------------------------------

export function emptySnapshot(state: OppLoadState, message: string | null, source: OppSourceKind | null = null): OpportunitySnapshot {
  return { state, source, message, fetchedAt: null, truncated: false, totals: { ...EMPTY_TOTALS }, stages: [], rows: [], qualificationLag: null, saleLag: null, businessLeads: [], closeRate: null, warnings: [] };
}

export type SnapshotInput = {
  source: OppSourceKind;
  records: OppRecord[];
  submissions: SubmissionRef[] | null;
  stageMap: StageMap;
  stageLabels: Record<string, string>;
  now: Date;
  /** Solo leads desde esta fecha (por defecto, 15 meses: dos trimestres más 90 días de maduración y margen). */
  since?: Date;
  truncated?: boolean;
  warnings?: string[];
  counts?: Partial<Pick<OpportunityTotals, 'droppedOtherLocation' | 'invalidDates'>>;
};

export function buildOpportunitySnapshot(input: SnapshotInput): OpportunitySnapshot {
  const { now } = input;
  const since = input.since ?? new Date(now.getTime() - 15 * 31 * DAY);
  const { records: deduped, dropped } = dedupeRecords(input.records);
  // El mapa solo vale para etapas que existen (un id inventado no cuenta como mapeado).
  const stageMap: StageMap = {};
  for (const [k, v] of Object.entries(input.stageMap)) if (k && STAGE_RANK[v] !== undefined) stageMap[k] = v;
  const hasMap = Object.keys(stageMap).length > 0;
  const all = workRows(deduped, input.submissions, stageMap);
  const rows = all.filter((w) => w.leadAt.getTime() >= since.getTime());
  const totals: OpportunityTotals = {
    ...EMPTY_TOTALS,
    opportunities: rows.length,
    duplicatesDropped: dropped,
    matched: rows.filter((w) => w.match === 'envio').length,
    ambiguous: rows.filter((w) => w.match === 'ambigua').length,
    withoutSubmission: rows.filter((w) => w.match === 'sin_envio').length,
    notCrossed: rows.filter((w) => w.match === 'no_cruzado').length,
    unmappedStages: rows.filter((w) => w.stage === null && w.r.status !== 'ganada').length,
    droppedOtherLocation: input.counts?.droppedOtherLocation ?? 0,
    invalidDates: input.counts?.invalidDates ?? 0,
    outsideWindow: all.length - rows.length
  };
  const stageCount = new Map<string, number>();
  for (const w of rows) if (w.r.stageId) stageCount.set(w.r.stageId, (stageCount.get(w.r.stageId) ?? 0) + 1);
  const stageIds = new Set<string>([...Object.keys(input.stageLabels), ...stageCount.keys()]);
  const stages: PublicStage[] = [...stageIds].map((id) => {
    const label = input.stageLabels[id] ?? rows.find((w) => w.r.stageId === id)?.r.stageLabel ?? 'Etapa sin nombre';
    return { stageId: id, label, mappedTo: stageMap[id] ?? null, suggested: suggestStage(label), count: stageCount.get(id) ?? 0 };
  });
  const sorted = [...rows].sort((a, b) => b.leadAt.getTime() - a.leadAt.getTime()).slice(0, PUBLIC_ROWS_MAX);
  const publicRows: PublicOppRow[] = sorted.map((w, i): PublicOppRow => ({
    ref: `O${i + 1}`,
    cohortMonth: monthOf(w.leadAt),
    leadDate: ymdMadrid(w.leadAt),
    leadDateFrom: w.leadFrom,
    stageLabel: w.r.stageId ? (input.stageLabels[w.r.stageId] ?? w.r.stageLabel ?? null) : null,
    stage: w.stage,
    status: w.r.status,
    stageSince: { date: w.r.stageEnteredAt ? ymdMadrid(w.r.stageEnteredAt) : null, quality: w.r.stageEnteredAt ? 'exacta' : 'desconocida' },
    qualifiedAt: pub(w.qualified),
    wonAt: pub(w.won),
    match: w.match,
    value: w.r.value
  }));
  const qualificationLag = lagCurve(rows, now, 'cualificado', hasMap);
  const saleLag = lagCurve(rows, now, 'venta', hasMap);
  const warnings = [...(input.warnings ?? [])];
  if (!hasMap) warnings.push('Las etapas del embudo no están mapeadas: solo cuentan las ganadas.');
  if (totals.ambiguous) warnings.push(`${totals.ambiguous} oportunidad(es) con cruce ambiguo no se atribuyen a ningún formulario.`);
  if (input.truncated) warnings.push('Se alcanzó el máximo de páginas: faltan oportunidades antiguas.');
  return {
    state: 'ok',
    source: input.source,
    message: null,
    fetchedAt: now.toISOString(),
    truncated: Boolean(input.truncated),
    totals,
    stages,
    rows: publicRows,
    qualificationLag,
    saleLag,
    businessLeads: businessLeadsByMonth(rows),
    closeRate: closeRateView(rows, now, saleLag, hasMap),
    warnings
  };
}
