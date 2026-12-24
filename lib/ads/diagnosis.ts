// Módulo Google Ads · paso 6: motor de diagnóstico con el porqué (código puro: sin base de datos, sin red y sin IA).
// Diseño: docs/ads/DISENO-TECNICO-ADS.md «Paso diagnostico». Investigación: 4 (árbol, descomposición, confianza,
// plantilla de 4.7), 5.1 (binomial negativa sobre clics), 5.4 (madurez), 5.5 (línea base por día de la semana y
// umbrales adaptativos), 7.3 (silencios) y 9.4-9.5 (retrasos y calendario de Google).
//
// Regla de oro (4.1): el código calcula; la IA, si algún día redacta, solo puede citar lo que está aquí. Aquí no hay IA:
// las cuatro líneas de 4.7 se rellenan con plantillas sobre cifras ya calculadas.
//
// Orden (4.2): A. hechos duros (siempre; solo cuentan si su fuente está sana) → B. anomalía estadística: 1 ¿es real?
// (ruido, madurez, festivo, cierre, periodo especial) → 2 medición → 3 cambios (con filtro de peso), Smart Bidding y
// calendario de Google → 3b negocio del cliente (DIA-07) → 4 descomposición (LMDI con volumen; aditiva con ceros; solo el
// orden con menos de 30 conversiones) → 5 ¿dónde? (campañas, mezcla frente a tasa) → 6 ¿se sostiene? (fecha, magnitud,
// contraste) → confianza alta / media / posible / baja, o «no concluyente» con la siguiente comprobación guiada.
import { addDays, daysBetween, type SourceHealth } from '@/lib/ads/rules';
import { estimateK, money } from '@/lib/ads/finding-rules';
import { checkEvidence, evidenceSchema, type Evidence } from '@/lib/ads/diagnostic-evidence';
import { mentionsObsolete, PLATFORM_CHANGES, specialPeriod } from '@/lib/ads/diagnosis-calendar';
import { biddingKind, pujObservations } from '@/lib/ads/bidding-status';
import type { Thresholds } from '@/lib/ads/thresholds';
import { changeRowText } from '@/lib/ads/glossary';

// --- Entrada -----------------------------------------------------------------------------------------------------------

export type DiagCampaignDay = {
  campaign: string;
  day: string;
  cost: number;
  impressions: number;
  clicks: number;
  /** Conversiones primarias por fecha de clic (métrica «conversions» de la campaña). */
  conversions: number;
  /** Cuota de impresiones de Búsqueda y sus pérdidas (ext de ads_daily_campaign); null si Google no la da (PMax, < 10 %). */
  is: number | null;
  budgetLost: number | null;
  rankLost: number | null;
  topIs: number | null;
};
export type DiagAction = { resourceName: string; name: string | null; primary: boolean };
export type DiagActionDay = { action: string; day: string; byClick: number };
export type DiagCampaign = { nativeId: string; name: string | null; channelType: string | null; status: string | null; biddingStrategyType: string | null; budgetNativeId: string | null; /** Lleva CPA o ROAS objetivo (también maximizar conversiones con objetivo). */ hasTarget?: boolean };
export type DiagChange = {
  day: string;
  actorClass: string;
  userEmail: string | null;
  clientType: string | null;
  resourceType: string | null;
  campaignNativeId: string | null;
  operation: string | null;
  changedFields: string[];
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
};
export type DiagStatusDay = { campaign: string; day: string; biddingStatus: string | null; primaryStatus: string | null; reasons: string[] };
export type DiagEventKind = 'plataforma' | 'festivo' | 'cierre' | 'marketing' | 'precio' | 'otro' | 'google';
export type DiagEvent = { evidence?: unknown; day: string; endDay: string | null; kind: DiagEventKind; title: string; measuredForLeads: boolean; onlyTargetBidding?: boolean; scope: 'cuenta' | 'agencia' };
/** Hallazgo abierto de otra regla (hechos duros y medición): el árbol lo usa como hecho, no lo recalcula. */
export type DiagFact = { kind: string; title: string; campaignNativeId: string | null; since: string; /** Mejora D1: «media» si es una medición rota en nivel sospecha (no es un hecho firme). */ confidence?: 'alta' | 'media' };
/** Mejora D1: una medición rota en nivel «sospecha» entra en el árbol con confianza «media», no como hecho firme. */
export function factConfidence(f: { kind: string; evidence: unknown }): 'alta' | 'media' {
  const level = (f.evidence as { data?: { level?: unknown } } | null)?.data?.level;
  // B2 (tanda 2): la alarma sin segunda señal de la rama inflada tampoco es un hecho firme.
  return f.kind === 'medicion_rota' && (level === 'sospecha' || level === 'alarma_sola' || level === 'racha') ? 'media' : 'alta';
}
/** Curva de madurez de una acción: F[edad en días] = parte de las conversiones ya registradas (5.4). */
export type LagCurve = { action: string; F: number[] };
export type DiagSourceFlags = { searchConsole: boolean; crm: boolean; calls: boolean; ga4: boolean; webChanges: boolean; auctions: boolean; segments: boolean };

export type DiagInput = {
  accountId: string;
  name: string;
  customerId: string | null;
  currency: string | null;
  /** Hoy en la zona de la cuenta (el día en curso nunca se puntúa). */
  today: string;
  /** Último día con las conversiones ya llegadas (anteayer hasta las 15:00 de la cuenta). Sin él, lo dice la curva. */
  convThrough?: string;
  daily: DiagCampaignDay[];
  /** Días completos (sin fila = 0 solo en un día cubierto). */
  covered: Set<string>;
  actions: DiagAction[];
  actionDays: DiagActionDay[];
  campaigns: DiagCampaign[];
  changes: DiagChange[];
  statuses: DiagStatusDay[];
  events: DiagEvent[];
  facts: DiagFact[];
  lag: LagCurve[];
  health: Partial<Record<'metricas' | 'estructura' | 'cambios', SourceHealth>>;
  cplTarget: number | null;
  /** Días ya marcados como anómalos en diagnósticos anteriores (no entran en la línea base). */
  flaggedDays: Set<string>;
  /** PRO-09: cuántas cuentas tienen anomalía hoy (incluida esta) y cuántas se miraron. */
  peers?: { anomalous: number; total: number } | null;
  sources?: Partial<DiagSourceFlags>;
  t: Thresholds;
};

// --- Estadística -------------------------------------------------------------------------------------------------------

const ln = Math.log;
const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;
const pct = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))} %`;
const pctAbs = (v: number) => `${Math.round(v * 100)} %`;
const num1 = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });

/** P(X ≤ x) de una binomial negativa de media μ y dispersión k (k muy grande o inválido = Poisson). En logaritmos. */
export function nbCdf(x: number, mu: number, k: number): number {
  if (!(mu > 0)) return 1;
  const n = Math.floor(x + 1e-9);
  if (n < 0) return 0;
  const poisson = !Number.isFinite(k) || k <= 0 || k > 1e6;
  let lp = poisson ? -mu : k * ln(k / (k + mu));
  const q = poisson ? 0 : mu / (k + mu);
  const logs = [lp];
  for (let i = 0; i < n && i < 50_000; i++) {
    lp += poisson ? ln(mu / (i + 1)) : ln((i + k) / (i + 1)) + ln(q);
    logs.push(lp);
  }
  const m = Math.max(...logs);
  const s = logs.reduce((acc, l) => acc + Math.exp(l - m), 0);
  return Math.min(1, Math.exp(m + ln(s)));
}

export function median(v: number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const h = Math.floor(s.length / 2);
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
export function mad(v: number[]): number {
  const m = median(v);
  return median(v.map((x) => Math.abs(x - m)));
}
/** z robusto de 5.5: 0,6745 × (valor − mediana) / MAD. Con MAD 0, null (recuento bajo: va por Poisson). */
export function robustZ(value: number, history: number[]): number | null {
  const d = mad(history);
  if (d <= 0) return null;
  return (0.6745 * (value - median(history))) / d;
}

/** Edad de un día respecto a hoy (ayer = 1). */
const ageOf = (day: string, today: string) => daysBetween(day, today);

// --- Madurez (5.4) -----------------------------------------------------------------------------------------------------

/** Intervalos de `segments.conversion_lag_bucket` en días [desde, hasta) [verificar nombres en v26]. */
export const LAG_BUCKETS: Record<string, [number, number]> = {
  LESS_THAN_ONE_DAY: [0, 1],
  ONE_TO_TWO_DAYS: [1, 2],
  TWO_TO_THREE_DAYS: [2, 3],
  THREE_TO_FOUR_DAYS: [3, 4],
  FOUR_TO_FIVE_DAYS: [4, 5],
  FIVE_TO_SIX_DAYS: [5, 6],
  SIX_TO_SEVEN_DAYS: [6, 7],
  SEVEN_TO_EIGHT_DAYS: [7, 8],
  EIGHT_TO_NINE_DAYS: [8, 9],
  NINE_TO_TEN_DAYS: [9, 10],
  TEN_TO_ELEVEN_DAYS: [10, 11],
  ELEVEN_TO_TWELVE_DAYS: [11, 12],
  TWELVE_TO_THIRTEEN_DAYS: [12, 13],
  THIRTEEN_TO_FOURTEEN_DAYS: [13, 14],
  FOURTEEN_TO_TWENTY_ONE_DAYS: [14, 21],
  TWENTY_ONE_TO_THIRTY_DAYS: [21, 30],
  THIRTY_TO_FORTY_FIVE_DAYS: [30, 45],
  FORTY_FIVE_TO_SIXTY_DAYS: [45, 60],
  SIXTY_TO_NINETY_DAYS: [60, 90]
};

/**
 * Curva F(edad) a partir del reparto por tramos de retraso: un día de edad d (ayer = 1) ya tiene registradas las
 * conversiones con retraso < d; dentro de un tramo se reparte de forma uniforme. F(0) del día en curso no se puntúa.
 * Con menos de 30 conversiones en la muestra, la curva no se puede medir: se devuelve null (se supone plana y se dice).
 */
export function lagCurve(buckets: Record<string, number>, maxAge = 60): number[] | null {
  const entries = Object.entries(buckets).filter(([k, v]) => LAG_BUCKETS[k] && v > 0);
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (total < 30) return null;
  const F: number[] = [];
  for (let d = 0; d <= maxAge; d++) {
    let got = 0;
    for (const [k, v] of entries) {
      const [a, b] = LAG_BUCKETS[k];
      if (b <= d) got += v;
      else if (a < d) got += (v * (d - a)) / (b - a);
    }
    F.push(Math.min(1, got / total));
  }
  return F;
}

/** Madurez de la cuenta en un día: media de F de cada acción primaria, pesada por su parte de conversiones. */
export function dayMaturity(day: string, today: string, curves: Map<string, number[]>, shares: Map<string, number>): number {
  const age = ageOf(day, today);
  if (age <= 0) return 0;
  let w = 0;
  let f = 0;
  for (const [action, share] of shares) {
    const c = curves.get(action);
    w += share;
    f += share * (c ? (c[Math.min(age, c.length - 1)] ?? 1) : 1);
  }
  return w > 0 ? f / w : 1;
}

// --- Serie de la cuenta --------------------------------------------------------------------------------------------------

type DayTotals = { cost: number; impressions: number; clicks: number; leads: number; leadsRaw: number; maturity: number; elig: number; imprIs: number; budgetLostW: number; rankLostW: number; topW: number };
const ZERO: DayTotals = { cost: 0, impressions: 0, clicks: 0, leads: 0, leadsRaw: 0, maturity: 1, elig: 0, imprIs: 0, budgetLostW: 0, rankLostW: 0, topW: 0 };

export type Series = { days: Map<string, DayTotals>; byCampaign: Map<string, Map<string, DiagCampaignDay>>; shares: Map<string, number>; curves: Map<string, number[]>; curveMeasured: boolean };

/** Totales por día de la cuenta (solo días cubiertos), con las conversiones corregidas por madurez y la cuota de Búsqueda. */
export function buildSeries(a: DiagInput, opts: { correctMaturity?: boolean } = {}): Series {
  const correct = opts.correctMaturity !== false;
  const primary = new Set(a.actions.filter((x) => x.primary).map((x) => x.resourceName));
  const byAction = new Map<string, number>();
  for (const r of a.actionDays) if (primary.has(r.action)) byAction.set(r.action, (byAction.get(r.action) ?? 0) + r.byClick);
  const totalAct = [...byAction.values()].reduce((s, v) => s + v, 0);
  const shares = new Map<string, number>([...byAction].map(([k, v]) => [k, totalAct > 0 ? v / totalAct : 0]));
  const curves = new Map(a.lag.map((l) => [l.action, l.F]));
  const curveMeasured = [...shares.keys()].some((k) => curves.has(k));
  const days = new Map<string, DayTotals>();
  const byCampaign = new Map<string, Map<string, DiagCampaignDay>>();
  for (const d of a.covered) days.set(d, { ...ZERO });
  for (const r of a.daily) {
    const t = days.get(r.day);
    if (!t) continue;
    t.cost += r.cost;
    t.impressions += r.impressions;
    t.clicks += r.clicks;
    t.leadsRaw += r.conversions;
    if (r.is !== null && r.is >= 0.1 && r.impressions > 0) {
      const elig = r.impressions / r.is;
      t.elig += elig;
      t.imprIs += r.impressions;
      t.budgetLostW += (r.budgetLost ?? 0) * elig;
      t.rankLostW += (r.rankLost ?? 0) * elig;
      t.topW += (r.topIs ?? 0) * elig;
    }
    (byCampaign.get(r.campaign) ?? byCampaign.set(r.campaign, new Map()).get(r.campaign)!).set(r.day, r);
  }
  for (const [d, t] of days) {
    t.maturity = correct ? dayMaturity(d, a.today, curves, shares) : 1;
    t.leads = t.maturity >= 0.5 && t.maturity < 1 ? t.leadsRaw / t.maturity : t.leadsRaw;
  }
  return { days, byCampaign, shares, curves, curveMeasured };
}

const metric = (t: DayTotals | undefined, k: keyof DayTotals) => (t ? t[k] : 0);

/** Días que no entran en la línea base: periodo especial, festivo o cierre del cliente, ya marcado como anómalo. */
export function excludedReason(a: DiagInput, day: string): string | null {
  const sp = specialPeriod(day);
  if (sp) return sp;
  const ev = a.events.find((e) => (e.kind === 'festivo' || e.kind === 'cierre') && day >= e.day && day <= (e.endDay ?? e.day));
  if (ev) return ev.kind === 'festivo' ? `festivo (${ev.title})` : `cierre del cliente (${ev.title})`;
  if (a.flaggedDays.has(day)) return 'ya marcado como anómalo';
  return null;
}

/** Línea base: 8 semanas antes de `before` (sin los días excluidos); si quedan menos de 40 días, hasta 26 semanas atrás. */
export function baselineDays(a: DiagInput, series: Series, before: string): string[] {
  const out: string[] = [];
  for (let i = 1; i <= 26 * 7; i++) {
    const d = addDays(before, -i);
    if (i > 56 && out.length >= 40) break;
    if (!series.days.has(d)) continue;
    if (excludedReason(a, d)) continue;
    out.push(d);
  }
  return out;
}

const wd = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** Valores del mismo día de la semana en la línea base. */
function sameWeekday(series: Series, base: string[], day: string, k: keyof DayTotals): number[] {
  const w = wd(day);
  return base.filter((d) => wd(d) === w).map((d) => metric(series.days.get(d), k));
}

/** Esperado de un día: media del mismo día de la semana (si hay menos de 3, media de todos los días de la base). */
export function expectedOn(series: Series, base: string[], day: string, k: keyof DayTotals): number {
  const same = sameWeekday(series, base, day, k);
  const pool = same.length >= 3 ? same : base.map((d) => metric(series.days.get(d), k));
  return pool.length ? pool.reduce((s, v) => s + v, 0) / pool.length : 0;
}

/** Desviación de un día: 1,4826 × MAD del mismo día de la semana, con el suelo de Poisson (√media) para recuentos bajos. */
function sigmaOn(series: Series, base: string[], day: string, k: keyof DayTotals): number {
  const same = sameWeekday(series, base, day, k);
  const pool = same.length >= 3 ? same : base.map((d) => metric(series.days.get(d), k));
  const mean = pool.length ? pool.reduce((s, v) => s + v, 0) / pool.length : 0;
  return Math.max(1.4826 * mad(pool), Math.sqrt(Math.max(mean, 0)));
}

const sumOver = (series: Series, days: string[], k: keyof DayTotals) => days.reduce((s, d) => s + metric(series.days.get(d), k), 0);

// --- Detección (PRO-02 y PRO-03) -----------------------------------------------------------------------------------------

export type Kpi = 'leads' | 'cpl' | 'clics';
export type Detection = {
  ok: boolean;
  /** Motivo si no se puede comprobar o no hay datos para afirmar. */
  reason: string | null;
  window: { from: string; to: string; days: string[] };
  baseDays: number;
  immatureDays: string[];
  leads: { obs: number; exp: number; p: number; k: number } | null;
  cpl: { obs: number | null; base: number; p: number; extraCost: number } | null;
  clicks: { obs: number; exp: number; z: number } | null;
  clicksDay: { day: string; obs: number; exp: number; z: number | null; drop: number } | null;
  anomaly: { kpi: Kpi; scope: 'semana' | 'dia'; lostLeads: number; extraCost: number | null; p: number | null; z: number | null } | null;
  /** Tasa de conversión, coste por lead y coste por clic de la línea base. */
  base: { cr: number; cpl: number | null; cpc: number | null; leads: number; clicks: number; leadsPerDay: number };
};

/**
 * ¿Hay una caída de leads o una subida de CPL que no sea ruido? Ventana: los 7 días completos que terminan ayer (sin los
 * días inmaduros). Pruebas, de más a menos directa: leads frente a lo esperado por su volumen (binomial negativa), leads
 * frente a lo esperado por el gasto (CPL), clics de la semana (z robusto, señal adelantada) y clics de ayer. Además del
 * estadístico, cambio relativo mínimo y leads o euros mínimos (5.5: suelo siempre). α y z vienen de los umbrales.
 */
export function detect(a: DiagInput, opts: { series?: Series; alfa?: number; z?: number; skip?: Set<string> } = {}): Detection {
  const t = a.t;
  const alfa = opts.alfa ?? t.diagAlfa;
  const zCut = opts.z ?? t.diagZ;
  const s = opts.series ?? buildSeries(a);
  // La semana termina en el último día completo: ayer, o anteayer si ayer aún no ha cerrado (Google tarda unas horas).
  const to = a.covered.has(addDays(a.today, -1)) ? addDays(a.today, -1) : addDays(a.today, -2);
  const from = addDays(to, -6);
  const allDays: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) allDays.push(d);
  // `skip`: días que no cuentan (un festivo, para repetir la prueba sin él).
  const wDays = allDays.filter((d) => !opts.skip?.has(d));
  const empty: Detection = { ok: false, reason: null, window: { from, to, days: allDays }, baseDays: 0, immatureDays: [], leads: null, cpl: null, clicks: null, clicksDay: null, anomaly: null, base: { cr: 0, cpl: null, cpc: null, leads: 0, clicks: 0, leadsPerDay: 0 } };
  if (wDays.length < 4) return { ...empty, reason: 'quedan menos de 4 días que cuenten en la semana' };
  const missing = wDays.filter((d) => !a.covered.has(d));
  if (missing.length) return { ...empty, reason: `faltan días completos en la semana (${missing.join(', ')})` };
  const base = baselineDays(a, s, from);
  if (base.length < 28) return { ...empty, reason: `línea base corta (${base.length} días válidos; hacen falta 28)` };
  const bLeads = sumOver(s, base, 'leads');
  const bClicks = sumOver(s, base, 'clicks');
  const bCost = sumOver(s, base, 'cost');
  const cr = bClicks > 0 ? bLeads / bClicks : 0;
  const baseInfo = { cr, cpl: bLeads > 0 ? bCost / bLeads : null, cpc: bClicks > 0 ? bCost / bClicks : null, leads: bLeads, clicks: bClicks, leadsPerDay: bLeads / base.length };
  const immature = wDays.filter((d) => (s.days.get(d)?.maturity ?? 1) < 0.85 || (a.convThrough !== undefined && d > a.convThrough));
  const mDays = wDays.filter((d) => !immature.includes(d));
  const out: Detection = { ...empty, ok: true, baseDays: base.length, immatureDays: immature, base: baseInfo };

  // Clics de la semana y de ayer (volumen: mediana y MAD del mismo día de la semana, con suelo de Poisson).
  const cObs = sumOver(s, wDays, 'clicks');
  const cExp = wDays.reduce((acc, d) => acc + expectedOn(s, base, d, 'clicks'), 0);
  const cSigma = Math.sqrt(wDays.reduce((acc, d) => acc + sigmaOn(s, base, d, 'clicks') ** 2, 0));
  out.clicks = { obs: cObs, exp: round1(cExp), z: cSigma > 0 ? round2((cObs - cExp) / cSigma) : 0 };
  const yObs = metric(s.days.get(to), 'clicks');
  const yHist = sameWeekday(s, base, to, 'clicks');
  const yExp = expectedOn(s, base, to, 'clicks');
  const yZ = robustZ(yObs, yHist) ?? (yExp > 0 ? (yObs - yExp) / Math.sqrt(yExp) : null);
  out.clicksDay = opts.skip?.has(to) ? null : { day: to, obs: yObs, exp: round1(yExp), z: yZ === null ? null : round2(yZ), drop: yExp > 0 ? 1 - yObs / yExp : 0 };

  // Leads (solo días maduros): esperado por volumen habitual y k de la cuenta (5.1; k = el de partida si no hay datos).
  const k = estimateK(base.map((d) => ({ x: metric(s.days.get(d), 'leads'), e: expectedOn(s, base, d, 'leads') })), t.diagKDefecto);
  if (mDays.length >= 4) {
    const lObs = sumOver(s, mDays, 'leads');
    const lExp = mDays.reduce((acc, d) => acc + expectedOn(s, base, d, 'leads'), 0);
    out.leads = { obs: round2(lObs), exp: round2(lExp), p: nbCdf(lObs, lExp, k), k: round1(k) };
    // CPL: leads frente a lo esperado por el gasto de la semana.
    const wCost = sumOver(s, mDays, 'cost');
    if (bCost > 0 && bLeads > 0) {
      const muCost = wCost * (bLeads / bCost);
      const baseCpl = bCost / bLeads;
      out.cpl = { obs: lObs > 0 ? round2(wCost / lObs) : null, base: round2(baseCpl), p: nbCdf(lObs, muCost, k), extraCost: round2(wCost - lObs * baseCpl) };
    }
  }
  if (bLeads / base.length < 0.05 && bClicks / base.length < 1) return { ...out, reason: 'sin datos para afirmar: la cuenta apenas tiene actividad' };

  const floorMoney = (t.sueloMoneda || 0) * 7;
  // Por orden: leads, CPL, clics de la semana, clics de ayer.
  const L = out.leads;
  if (L && L.exp >= 2 && L.exp - L.obs >= t.diagMinLeads && L.obs <= L.exp * (1 - t.diagMinCambio) && L.p < alfa) {
    out.anomaly = { kpi: 'leads', scope: 'semana', lostLeads: round2(L.exp - L.obs), extraCost: null, p: L.p, z: null };
  } else if (out.cpl && L && out.cpl.obs !== null && out.cpl.obs >= out.cpl.base * (1 + t.diagMinCambio) && out.cpl.extraCost >= floorMoney && out.cpl.p < alfa) {
    out.anomaly = { kpi: 'cpl', scope: 'semana', lostLeads: round2(out.cpl.extraCost / out.cpl.base), extraCost: out.cpl.extraCost, p: out.cpl.p, z: null };
  } else if (out.clicks.z <= -zCut && cExp > 0 && 1 - cObs / cExp >= t.diagMinCambio && (cExp - cObs) * cr >= t.diagMinLeads) {
    out.anomaly = { kpi: 'clics', scope: 'semana', lostLeads: round2((cExp - cObs) * cr), extraCost: null, p: null, z: out.clicks.z };
  } else if (out.clicksDay && out.clicksDay.z !== null && out.clicksDay.z <= -zCut && out.clicksDay.drop >= Math.max(0.5, t.diagMinCambio) && (yExp - yObs) * (baseInfo.cpc ?? 0) >= (t.sueloMoneda || 0)) {
    out.anomaly = { kpi: 'clics', scope: 'dia', lostLeads: round2((yExp - yObs) * cr), extraCost: null, p: null, z: out.clicksDay.z };
  }
  return out;
}

/**
 * Día de inicio del cambio (21 días hacia atrás): el que hace más fuerte la caída media de la cola, con la cola de
 * residuos tipificados (observado − esperado) / σ: máximo de (Σ r)² / n con Σ r < 0 (CUSUM de un solo cambio).
 */
export function changeStart(a: DiagInput, s: Series, base: string[], k: keyof DayTotals, to: string): string {
  let best = to;
  let bestStat = 0;
  let acc = 0;
  let n = 0;
  for (let i = 0; i < 21; i++) {
    const d = addDays(to, -i);
    if (!s.days.has(d)) continue;
    acc += (metric(s.days.get(d), k) - expectedOn(s, base, d, k)) / Math.max(1e-9, sigmaOn(s, base, d, k));
    n++;
    const stat = acc < 0 ? (acc * acc) / n : 0;
    if (stat > bestStat) {
      bestStat = stat;
      best = d;
    }
  }
  return best;
}

// --- Cambios (paso 3 del árbol) ----------------------------------------------------------------------------------------

export type ChangeEffect = 'presupuesto_baja' | 'presupuesto_sube' | 'objetivo_baja' | 'objetivo_sube' | 'pausa' | 'activacion' | 'estrategia' | 'palabras' | 'negativas' | 'segmentacion' | 'conversion' | 'anuncios' | 'otro';
const EFFECT_LABEL: Record<ChangeEffect, string> = {
  presupuesto_baja: 'bajada de presupuesto',
  presupuesto_sube: 'subida de presupuesto',
  objetivo_baja: 'objetivo de CPA más bajo (o de ROAS más alto)',
  objetivo_sube: 'objetivo de CPA más alto (o de ROAS más bajo)',
  pausa: 'pausa',
  activacion: 'activación',
  estrategia: 'cambio de estrategia de puja',
  palabras: 'palabras clave',
  negativas: 'negativas',
  segmentacion: 'zona, horario o audiencia',
  conversion: 'acción de conversión',
  anuncios: 'anuncios',
  otro: 'otro cambio'
};

/** Primer número cuyo camino de claves cumple `re` (p. ej. amountMicros o targetCpaMicros). */
function findNumber(v: unknown, re: RegExp, path = ''): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))) return re.test(path) ? Number(v) : null;
  if (typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const r = findNumber(x, re, `${path}.${k}`);
      if (r !== null) return r;
    }
  }
  return null;
}
function findString(v: unknown, re: RegExp, path = ''): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return re.test(path) ? v : null;
  if (typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const r = findString(x, re, `${path}.${k}`);
      if (r !== null) return r;
    }
  }
  return null;
}

/** Qué hizo un cambio del historial, leído de su tipo de recurso y de los valores antes y después. */
export function classifyChange(c: DiagChange): ChangeEffect {
  const rt = (c.resourceType ?? '').toUpperCase();
  const fields = c.changedFields.join(',').toLowerCase();
  if (rt === 'CAMPAIGN_BUDGET') {
    const o = findNumber(c.oldValue, /amountmicros$/i);
    const n = findNumber(c.newValue, /amountmicros$/i);
    if (o !== null && n !== null) return n < o ? 'presupuesto_baja' : 'presupuesto_sube';
    return 'otro';
  }
  if (/target_?cpa|targetcpa|target_?roas|targetroas/.test(fields)) {
    const o = findNumber(c.oldValue, /targetcpamicros$/i);
    const n = findNumber(c.newValue, /targetcpamicros$/i);
    if (o !== null && n !== null) return n < o ? 'objetivo_baja' : 'objetivo_sube';
    const or = findNumber(c.oldValue, /targetroas$/i);
    const nr = findNumber(c.newValue, /targetroas$/i);
    if (or !== null && nr !== null) return nr > or ? 'objetivo_baja' : 'objetivo_sube';
    return 'estrategia';
  }
  if (rt === 'CONVERSION_ACTION') return 'conversion';
  if (/status/.test(fields)) {
    const st = findString(c.newValue, /status$/i);
    if (st === 'PAUSED' || st === 'REMOVED') return 'pausa';
    if (st === 'ENABLED') return 'activacion';
  }
  if (/bidding_?strategy|biddingstrategy/.test(fields) || rt === 'BIDDING_STRATEGY') return 'estrategia';
  if (/negative/.test(fields)) return 'negativas';
  if (/keyword/.test(fields) || rt === 'AD_GROUP_CRITERION') return 'palabras';
  if (/location|proximity|ad_?schedule|adschedule|language|user_?list|audience/.test(fields) || rt === 'CAMPAIGN_CRITERION') return 'segmentacion';
  if (rt === 'AD_GROUP_AD' || rt === 'AD' || rt === 'ASSET') return 'anuncios';
  return 'otro';
}

/** Cambios que pueden explicar una caída (los de subida no). */
const DOWNWARD: Set<ChangeEffect> = new Set(['presupuesto_baja', 'objetivo_baja', 'pausa', 'estrategia', 'palabras', 'negativas', 'segmentacion', 'conversion', 'anuncios']);
const ACTOR_LABEL: Record<string, string> = { agencia: 'de la agencia', herramienta: 'de una herramienta', cliente: 'del cliente', google: 'de Google (recomendación aplicada sola)', desconocido: 'de autor desconocido' };

// --- Salida ------------------------------------------------------------------------------------------------------------

export type Confidence = 'alta' | 'media' | 'posible' | 'baja';
export type CauseKind =
  | 'hecho'
  | 'definicion'
  | 'medicion_accion'
  | 'cambio_propio'
  | 'cambio_cliente'
  | 'cambio_google'
  // D11 (lote 5B): sin correo ni tipo de cliente de Google no se sabe quién fue; antes caía en «cambio nuestro».
  | 'cambio_desconocido'
  | 'smart_bidding'
  | 'plataforma'
  | 'externa'
  | 'causa_comun'
  | 'cuota_presupuesto'
  | 'competencia'
  | 'ranking'
  | 'demanda'
  | 'impresiones'
  | 'ctr'
  | 'cpc'
  | 'conversion'
  | 'mezcla';

export type Cause = {
  kind: CauseKind;
  label: string;
  confidence: Confidence;
  evidence: string[];
  /** Parte del cambio que explica (0-1) o null si no se puede medir. */
  explains: number | null;
  day: string | null;
  checks: { date: boolean | null; magnitude: boolean | null; contrast: boolean | null };
  campaignNativeIds: string[];
  /** Orden del árbol (0 hechos … 4 factores): desempata a igual confianza. */
  step: number;
};
export type GuidedCheck = { branch: string; text: string; how: string };
export type Factor = { key: string; label: string; from: number | null; to: number | null; log: number; share: number | null; significant: boolean };
export type DiagnosisStatus = 'sin_anomalia' | 'anotado' | 'diagnosticado' | 'no_concluyente' | 'no_comprobado';
export type Diagnosis = {
  version: 1;
  accountId: string;
  asOf: string;
  status: DiagnosisStatus;
  reason: string | null;
  kpi: Kpi | null;
  wouldAlert: boolean;
  fyi: boolean;
  fyiReason: string | null;
  window: { from: string; to: string };
  startDay: string | null;
  title: string;
  confidence: Confidence | null;
  numbers: Record<string, number | string | null>;
  facts: { kind: string; title: string; since: string }[];
  causes: Cause[];
  discarded: { branch: string; text: string }[];
  unchecked: GuidedCheck[];
  decomposition: { method: 'lmdi' | 'aditiva' | 'orden' | 'no_disponible'; factors: Factor[]; note: string | null };
  where: { campaign: string; name: string; expected: number; observed: number; share: number }[];
  mix: { mix: number; rate: number; note: string } | null;
  observations: string[];
  coverage: { checked: number; total: number };
  lines: { que: string; porQue: string; creo: string; haria: string };
  exposure: number | null;
  causeKey: string;
};

const CONF_RANK: Record<Confidence, number> = { alta: 0, media: 1, posible: 2, baja: 3 };
const CONF_LABEL: Record<Confidence, string> = { alta: 'confianza alta', media: 'confianza media', posible: 'posible, sin medir en leads', baja: 'confianza baja' };

/** Qué haría yo, por causa (sin nada obsoleto: APR-08). */
const ACTION_BY_CAUSE: Record<CauseKind, string> = {
  hecho: 'Ya está avisado como hallazgo propio: resuélvelo allí primero; esta caída es su consecuencia.',
  definicion: 'Nada en las pujas: es un cambio de lo que se cuenta como conversión. Confirma si fue a propósito y, si no, vuelve a dejar la acción como estaba.',
  medicion_accion: 'Nada en las pujas ni en el presupuesto. Envía tú un formulario de prueba desde el móvil y mira la etiqueta o la importación de esa acción.',
  cambio_propio: 'Evalúa el cambio como «efecto de un cambio»: revertir, esperar a que pase el aprendizaje o ajustarlo. No añadas otro cambio encima hasta decidir.',
  cambio_cliente: 'Habla con el cliente antes de tocar nada: pregúntale qué cambió y por qué, y decidid juntos si se deshace.',
  cambio_google: 'Revisa la recomendación que Google aplicó sola y desactiva su aplicación automática si no encaja con el objetivo del cliente.',
  cambio_desconocido: 'Mira en el historial de cambios de Google Ads quién lo hizo antes de decidir: si fue la agencia, evalúalo como un cambio propio; si fue el cliente, habla con él primero.',
  smart_bidding: 'No toques objetivo ni presupuesto mientras la estrategia aprende (manos quietas); si está mal configurada, corrige la conversión que usa.',
  plataforma: 'Puede ser el cambio de Google, no un fallo nuestro. Antes de tocar pujas: acercar el objetivo al CPA real, redistribuir presupuesto o pasar a maximizar conversiones, y medirlo.',
  externa: 'No toques la cuenta: la causa viene de fuera. Anótalo en la cuenta y vuelve a mirarlo cuando pase.',
  causa_comun: 'Mira primero lo común a todas las cuentas (Google, festivo, nuestra medición) antes de tocar esta.',
  cuota_presupuesto: 'Comprueba si hay margen en la banda de presupuesto del acuerdo; si no, propón al cliente subirla o concentrar el presupuesto en lo que mejor convierte.',
  competencia: 'Mira quién aparece en los resultados y compara su oferta con la del cliente antes de subir pujas.',
  ranking: 'Separa las tres causas posibles: objetivo o puja (¿se cambió?), calidad (nivel de calidad y landing) o competencia.',
  demanda: 'Probablemente es el mercado: no persigas el volumen con más puja. Compara con la misma época del año pasado.',
  impresiones: 'Mira en Google Ads qué campañas perdieron impresiones y por qué (cuota de impresiones, estado de las palabras clave).',
  ctr: 'Revisa los anuncios de la campaña señalada y qué aparece encima en los resultados.',
  cpc: 'Si el CPA aguanta, no hagas nada (el sistema funciona); si no, revisa competencia y objetivo.',
  conversion: 'Antes de tocar la campaña: prueba la página y el formulario, llama al teléfono del anuncio y pregunta al cliente si cambió algo (precio, horario, quién atiende).',
  mezcla: 'El tráfico se movió hacia lo que peor convierte: revisa el reparto entre campañas antes de tocar pujas.'
};

const CAUSE_LABEL: Record<CauseKind, string> = {
  hecho: 'Hecho duro ya detectado',
  definicion: 'Cambio de lo que se cuenta como conversión',
  medicion_accion: 'Una acción de conversión dejó de contar (medición o formulario)',
  cambio_propio: 'Un cambio nuestro en la cuenta',
  cambio_cliente: 'Un cambio del cliente en la cuenta',
  cambio_google: 'Un cambio aplicado por Google',
  cambio_desconocido: 'Un cambio en la cuenta de autor desconocido',
  smart_bidding: 'La estrategia de puja está aprendiendo o mal configurada',
  plataforma: 'Un cambio de la plataforma de Google',
  externa: 'Algo cambió fuera de la cuenta (negocio o marketing del cliente)',
  causa_comun: 'Causa común a varias cuentas',
  cuota_presupuesto: 'Se pierden impresiones por presupuesto',
  competencia: 'Más competencia en la subasta',
  ranking: 'Se pierden impresiones por ranking (puja, objetivo o calidad)',
  demanda: 'Hay menos búsquedas (demanda)',
  impresiones: 'Bajan las impresiones',
  ctr: 'Baja el porcentaje de clics',
  cpc: 'Sube el coste por clic',
  conversion: 'Los clics convierten menos',
  mezcla: 'El tráfico se movió hacia lo que peor convierte'
};

/** Comprobación guiada por rama: dónde mirar y qué se espera ver (4.1 regla 3: «no concluyente» nunca es un callejón). */
const GUIDE: Record<string, { text: string; how: string }> = {
  searchConsole: { text: 'Demanda orgánica (Search Console)', how: 'En Search Console, impresiones de las mismas consultas en estas dos semanas: si también bajan, es el mercado; si no, es nuestro.' },
  crm: { text: 'Leads que llegan al CRM', how: 'En el CRM del cliente, leads de Google de esta semana frente a la anterior: si allí no bajan, el problema es de medición.' },
  calls: { text: 'Llamadas', how: 'En Google Ads → Llamadas, llamadas perdidas o cortas de esta semana; o llama tú al número del anuncio en horario.' },
  ga4: { text: 'Sesiones y formularios en la web (GA4)', how: 'En GA4, sesiones de google / cpc e inicios de formulario por página de destino: si caen igual que los clics, es entrega; si no, conversión.' },
  webChanges: { text: 'Cambios en la web', how: 'Pregunta al equipo de web si se tocó la página, el formulario o las etiquetas desde el inicio de la caída.' },
  auctions: { text: 'Subastas (quién compite)', how: 'En Google Ads → Estadísticas de subasta de la campaña señalada: un dominio nuevo con cuota alta confirma la competencia.' },
  segments: { text: 'Dispositivo, red, zona y hora', how: 'En Google Ads, segmenta la campaña señalada por dispositivo y por red: si la caída se concentra en uno, ahí está.' },
  cliente: { text: 'Negocio y marketing del cliente', how: 'Pregunta al cliente si cambió algo esta semana: otra campaña (Meta, radio, buzoneo), precio, horario, quién atiende o una feria.' },
  cambios: { text: 'Historial de cambios', how: 'Nuestra descarga del historial no está al día: mira el historial de cambios en Google Ads de las dos últimas semanas.' },
  cuota: { text: 'Cuota de impresiones', how: 'La cuota llega con unos 3 días de retraso: vuelve a mirarlo cuando estén los últimos días.' },
  landing: { text: 'Página y formulario', how: 'Abre la página del anuncio desde el móvil y envía un formulario de prueba: debe llegar al cliente en minutos.' }
};

// --- El árbol ----------------------------------------------------------------------------------------------------------

export const HARD_FACT_KINDS = new Set(['cuenta_no_sirve', 'landing_caida', 'rechazo_con_gasto', 'campana_parada_desbocada', 'lead_no_llega', 'llamadas', 'pausado_aportaba', 'lanzamiento', 'termino_come_gasto']);
/** CPA o ROAS objetivo: la estrategia lo es, o maximizar conversiones (o su valor) con un objetivo puesto. */
const hasTarget = (c: DiagCampaign) => /TARGET_CPA|TARGET_ROAS/.test(c.biddingStrategyType ?? '') || (/MAXIMIZE_CONVERSION/.test(c.biddingStrategyType ?? '') && c.hasTarget === true);

function scoreConfidence(c: Pick<Cause, 'checks'>): Confidence {
  const { date, magnitude, contrast } = c.checks;
  const s = (date === true ? 2 : date === null ? 1 : 0) + (magnitude === true ? 2 : magnitude === null ? 1 : 0) + (contrast === true ? 1 : contrast === null ? 0.5 : 0);
  return s >= 4 ? 'alta' : s >= 2.5 ? 'media' : 'baja';
}
const capConf = (c: Confidence, cap: Confidence): Confidence => (CONF_RANK[c] < CONF_RANK[cap] ? cap : c);

/**
 * El diagnóstico completo de una cuenta a fecha de hoy. Siempre devuelve algo: si la fuente de métricas no está sana,
 * «sin comprobar» (caso 27: nunca «todo bien» ni «formulario roto»).
 */
export function diagnose(a: DiagInput): Diagnosis {
  const d = diagnoseMetrics(a);
  if (d.status === 'no_comprobado' || a.health.metricas !== 'sana') return d;
  // Los contrastes se anotan en sombra. No desplazan un diagnóstico activo ni generan avisos.
  const seen = new Set<Evidence['type']>();
  for (const e of [...a.events].sort((x,y) => y.day.localeCompare(x.day))) {
    if (!e.evidence || e.scope !== 'cuenta' || e.kind !== 'otro' || e.day > a.today || e.day < addDays(a.today,-6)) continue;
    const parsed = evidenceSchema.safeParse(e.evidence);
    if (!parsed.success || seen.has(parsed.data.type)) continue;
    seen.add(parsed.data.type);
    const hit = checkEvidence(parsed.data);
    if (!hit) continue;
    d.observations.push(hit.title + '. ' + hit.detail + ' ' + hit.next);
    if (d.status !== 'sin_anomalia' || d.reason || d.wouldAlert || d.facts.length) continue;
    d.status = 'anotado';
    d.title = a.name + ' · ' + hit.title;
    d.reason = 'Contraste con datos aportados para la cuenta';
    d.startDay = e.day;
    d.confidence = hit.confidence;
    d.lines = { que: hit.title, porQue: hit.detail, creo: d.reason, haria: hit.next };
    d.causes.push({kind:'externa', label:hit.title, confidence:hit.confidence, evidence:[hit.detail],
      explains:null, day:e.day, checks:{date:null,magnitude:null,contrast:null}, campaignNativeIds:[], step:3});
  }
  return d;
}

function diagnoseMetrics(a: DiagInput): Diagnosis {
  const t = a.t;
  const src: DiagSourceFlags = { searchConsole: false, crm: false, calls: false, ga4: false, webChanges: false, auctions: false, segments: false, ...(a.sources ?? {}) };
  const series = buildSeries(a);
  const det = detect(a, { series });
  const to = det.window.to;
  const from = det.window.from;
  const cur = a.currency;
  const camName = new Map(a.campaigns.map((c) => [c.nativeId, c.name ?? c.nativeId]));
  const blank = (status: DiagnosisStatus, reason: string | null, title: string): Diagnosis => ({
    version: 1,
    accountId: a.accountId,
    asOf: a.today,
    status,
    reason,
    kpi: null,
    wouldAlert: false,
    fyi: false,
    fyiReason: null,
    window: { from, to },
    startDay: null,
    title,
    confidence: null,
    numbers: {},
    facts: [],
    causes: [],
    discarded: [],
    unchecked: [],
    decomposition: { method: 'no_disponible', factors: [], note: null },
    where: [],
    mix: null,
    observations: [],
    coverage: { checked: 0, total: 0 },
    lines: { que: '', porQue: '', creo: '', haria: '' },
    exposure: null,
    causeKey: `diagnostico:${a.accountId}`
  });

  // MED-00: sin métricas sanas no se afirma nada (caso 27).
  const mh = a.health.metricas ?? 'sin_datos';
  if (mh !== 'sana') {
    const d = blank('no_comprobado', `métricas de Google Ads ${mh === 'sin_datos' ? 'sin datos' : mh === 'caida' ? 'caídas' : 'atrasadas'}`, `Sin comprobar: sin métricas al día de ${a.name}`);
    d.lines = {
      que: 'No he podido comprobar si los leads o el CPL se han movido.',
      porQue: 'Nuestra descarga de métricas no está al día: mientras tanto esta cuenta no se vigila, y eso no es «todo bien».',
      creo: 'No afirmo nada sobre la cuenta, ni bueno ni malo.',
      haria: 'Que el responsable técnico mire el hallazgo «Nuestra fuente está sin datos»; mientras, mira la cuenta en Google Ads si te preocupa.'
    };
    return d;
  }
  if (!det.ok) return { ...blank(det.reason?.startsWith('sin datos') ? 'sin_anomalia' : 'no_comprobado', det.reason, `${a.name}: ${det.reason ?? 'sin comprobar'}`) };

  // A. Hechos duros: siempre, haya o no anomalía (aquí se citan; tienen su propio hallazgo y su aviso).
  const facts = a.facts.filter((f) => HARD_FACT_KINDS.has(f.kind) || f.kind === 'medicion_rota');
  const observations = observe(a, series);
  // EST-10 (cierre del cliente sin pausar): gasto en días de cierre apuntados. Es su propio hallazgo (6, paso 5): aquí se cita.
  for (const e of a.events.filter((x) => x.kind === 'cierre')) {
    const days = det.window.days.filter((d) => d >= e.day && d <= (e.endDay ?? e.day));
    const spent = round2(days.reduce((acc, d) => acc + metric(series.days.get(d), 'cost'), 0));
    if (days.length && spent >= (t.sueloMoneda || 0)) observations.unshift(`EST-10 · ${money(spent, cur)} gastados durante «${e.title}» con el negocio cerrado: pausa o programa los anuncios en los cierres.`);
  }
  const numbersBase: Record<string, number | string | null> = {
    leadsObs: det.leads?.obs ?? null,
    leadsEsp: det.leads?.exp ?? null,
    p: det.leads?.p ?? null,
    k: det.leads?.k ?? null,
    cplSemana: det.cpl?.obs ?? null,
    cplBase: det.cpl?.base ?? null,
    clicsObs: det.clicks?.obs ?? null,
    clicsEsp: det.clicks?.exp ?? null,
    zClics: det.clicks?.z ?? null,
    diasBase: det.baseDays,
    diasInmaduros: det.immatureDays.length,
    curvaMedida: series.curveMeasured ? 'sí' : 'no'
  };

  if (!det.anomaly) {
    // ¿La habría visto sin corregir la madurez? Entonces se anota: los últimos días solo parecían peores (5.4).
    const raw = detect(a, { series: buildSeries(a, { correctMaturity: false }) });
    const d = blank(raw.anomaly ? 'anotado' : 'sin_anomalia', raw.anomaly ? 'datos inmaduros: con la curva de madurez de la cuenta los últimos días no están por debajo de lo normal' : null, raw.anomaly ? `${a.name}: los últimos días parecían flojos, pero son conversiones que aún no han llegado` : `${a.name}: leads y CPL dentro de lo normal`);
    d.numbers = numbersBase;
    d.facts = facts.map((f) => ({ kind: f.kind, title: f.title, since: f.since }));
    d.observations = observations;
    return d;
  }

  const an = det.anomaly;
  // 1. ¿Es real? Festivo o cierre en la ventana: se repite la prueba sin esos días.
  const eventDays = det.window.days.filter((d) => a.events.some((e) => (e.kind === 'festivo' || e.kind === 'cierre') && d >= e.day && d <= (e.endDay ?? e.day)));
  const sp = det.window.days.map(specialPeriod).find(Boolean) ?? null;
  const numbers = { ...numbersBase, kpi: an.kpi, leadsPerdidos: an.lostLeads, costeExtra: an.extraCost };
  if (eventDays.length) {
    const evs = a.events.filter((e) => (e.kind === 'festivo' || e.kind === 'cierre') && eventDays.some((d) => d >= e.day && d <= (e.endDay ?? e.day)));
    // Sin esos días: si la caída era de ayer y ayer fue festivo, o si sin ellos la semana ya no es anómala, se anota.
    const reDet = detect(a, { series, skip: new Set(eventDays) });
    const onlyEvent = an.scope === 'dia' ? eventDays.includes(to) : !(reDet.ok && reDet.anomaly && reDet.anomaly.scope === 'semana');
    if (onlyEvent) {
      const d = blank('anotado', `${evs.map((e) => `${e.kind === 'festivo' ? 'festivo' : 'cierre del cliente'}: ${e.title}`).join('; ')}`, `${a.name}: bajada en ${evs.map((e) => e.title).join(', ')} (se anota, no se avisa)`);
      d.kpi = an.kpi;
      d.numbers = numbers;
      d.facts = facts.map((f) => ({ kind: f.kind, title: f.title, since: f.since }));
      d.observations = observations;
      d.lines = {
        que: queLine(a, det, an),
        porQue: 'Coincide con un día que no cuenta como normal; sin ese día no hay caída que explicar.',
        creo: `Es ${evs.map((e) => (e.kind === 'festivo' ? `el festivo «${e.title}»` : `el cierre del cliente «${e.title}»`)).join(' y ')}. Se anota y no se avisa.`,
        haria: 'Nada. Si el negocio estaba cerrado y los anuncios activos, eso sí es un hallazgo propio (cierre sin pausar).'
      };
      return d;
    }
  }

  const base = baselineDays(a, series, from);
  const kpiKey: keyof DayTotals = an.kpi === 'clics' ? 'clicks' : 'leads';
  const startKey = (det.clicks?.z ?? 0) <= -2 ? 'clicks' : kpiKey;
  // Los leads de un día sin madurar no dicen cuándo empezó la caída.
  const startTo = startKey === 'leads' && a.convThrough !== undefined && a.convThrough < to ? a.convThrough : to;
  const startDay = an.scope === 'dia' ? to : changeStart(a, series, base, startKey, startTo);
  const lag = an.kpi === 'clics' ? 0 : 1;
  const causes: Cause[] = [];
  const discarded: { branch: string; text: string }[] = [];
  const unchecked: GuidedCheck[] = [];
  const addUnchecked = (key: string, extra?: string) => {
    const g = GUIDE[key];
    if (g && !unchecked.some((u) => u.branch === key)) unchecked.push({ branch: key, text: extra ? `${g.text} (${extra})` : g.text, how: g.how });
  };

  // Campañas: esperado y observado del KPI en la semana (para «¿dónde?» y para el contraste).
  const wDays = det.window.days.filter((d) => !det.immatureDays.includes(d) || an.kpi === 'clics');
  const camp = campaignShortfalls(a, series, base, wDays, kpiKey === 'clicks' ? 'clicks' : 'conversions');
  const totalShort = camp.reduce((s, c) => s + Math.max(0, c.expected - c.observed), 0);
  const ratioOf = (ids: string[]) => {
    const e = camp.filter((c) => ids.includes(c.campaign)).reduce((s, c) => s + c.expected, 0);
    const o = camp.filter((c) => ids.includes(c.campaign)).reduce((s, c) => s + c.observed, 0);
    return e > 0 ? o / e : null;
  };
  const shareOf = (ids: string[]) => (totalShort > 0 ? camp.filter((c) => ids.includes(c.campaign)).reduce((s, c) => s + Math.max(0, c.expected - c.observed), 0) / totalShort : null);
  const contrastFor = (ids: string[]): boolean | null => {
    const others = camp.filter((c) => !ids.includes(c.campaign) && c.expected >= 1).map((c) => c.campaign);
    if (!others.length || !ids.length) return null;
    const r = ratioOf(others);
    return r === null ? null : r >= 0.85;
  };
  const dateNear = (day: string | null, before = 2 + lag, after = 2) => (day ? daysBetween(startDay, day) <= after && daysBetween(day, startDay) <= before : null);
  const spendShare = (ids: string[] | null) => {
    const totalCost = base.reduce((s, d) => s + metric(series.days.get(d), 'cost'), 0);
    if (!ids || totalCost <= 0) return 1;
    let c = 0;
    for (const id of ids) for (const d of base) c += series.byCampaign.get(id)?.get(d)?.cost ?? 0;
    return c / totalCost;
  };
  const peersCommon = Boolean(a.peers && a.peers.total >= 6 && a.peers.anomalous >= 3 && a.peers.anomalous / a.peers.total >= t.diagComunPct);

  // A en el árbol: un hecho duro con su fuente sana explica por sí solo (confianza alta).
  for (const f of facts) {
    causes.push({ kind: f.kind === 'medicion_rota' ? 'medicion_accion' : 'hecho', label: f.title, confidence: f.confidence ?? 'alta', evidence: [`Hallazgo abierto desde el ${f.since}: ${f.title}`], explains: f.campaignNativeId ? shareOf([f.campaignNativeId]) : null, day: f.since, checks: { date: null, magnitude: null, contrast: null }, campaignNativeIds: f.campaignNativeId ? [f.campaignNativeId] : [], step: 0 });
  }
  if (!facts.length) discarded.push({ branch: 'hechos', text: 'Hechos duros: cuenta, anuncios, páginas, campañas paradas y medición, sin hallazgos abiertos (con las fuentes sanas).' });

  // 1b. Cambio de definición: una acción de conversión tocada en la ventana.
  const convChanges = a.changes.filter((c) => classifyChange(c) === 'conversion' && c.day >= addDays(startDay, -7) && c.day <= to);
  for (const c of convChanges) causes.push({ kind: 'definicion', label: `Se cambió una acción de conversión el ${c.day} (${ACTOR_LABEL[c.actorClass] ?? c.actorClass})`, confidence: 'alta', evidence: [`Historial: ${changeRowText(c.resourceType, c.operation, c.changedFields, 4)}${c.userEmail ? ` · ${c.userEmail}` : ''}`], explains: null, day: c.day, checks: { date: true, magnitude: null, contrast: null }, campaignNativeIds: [], step: 1 });

  // 2. Medición: una acción primaria con peso que cae a casi cero con los clics de siempre (firma de MED-03).
  if (an.kpi !== 'clics') {
    const m = measurementCheck(a, series, base, det);
    if (m.cause) causes.push(m.cause);
    else discarded.push({ branch: 'medicion', text: m.text });
  }

  // 3. Cambios (con filtro de peso), Smart Bidding y calendario de Google.
  const ch = a.health.cambios ?? 'sin_datos';
  if (ch !== 'sana') addUnchecked('cambios', `descarga ${ch === 'sin_datos' ? 'sin datos' : ch}`);
  else {
    const windowFrom = addDays(startDay, -(14 + lag));
    const cand = a.changes.filter((c) => c.day >= windowFrom && c.day <= to && DOWNWARD.has(classifyChange(c)));
    const groups = new Map<string, { effect: ChangeEffect; actor: string; ids: string[]; days: string[]; who: Set<string> }>();
    for (const c of cand) {
      const effect = classifyChange(c);
      const actor = c.actorClass === 'herramienta' ? 'agencia' : c.actorClass;
      const key = `${effect}|${actor}|${c.campaignNativeId ?? '*'}`;
      const g = groups.get(key) ?? { effect, actor, ids: c.campaignNativeId ? [c.campaignNativeId] : [], days: [], who: new Set<string>() };
      g.days.push(c.day);
      if (c.userEmail) g.who.add(c.userEmail);
      groups.set(key, g);
    }
    let weighed = 0;
    for (const g of groups.values()) {
      const weight = spendShare(g.ids.length ? g.ids : null);
      if (weight < t.diagPesoCambio) continue;
      weighed++;
      const day = g.days.sort().find((d) => dateNear(d)) ?? g.days[g.days.length - 1];
      const kind: CauseKind = g.actor === 'cliente' ? 'cambio_cliente' : g.actor === 'google' ? 'cambio_google' : g.actor === 'desconocido' ? 'cambio_desconocido' : 'cambio_propio';
      const ids = g.ids;
      const explains = ids.length ? shareOf(ids) : 1;
      const cause: Cause = {
        kind,
        label: `${EFFECT_LABEL[g.effect][0].toUpperCase()}${EFFECT_LABEL[g.effect].slice(1)} ${ACTOR_LABEL[g.actor] ?? ''} el ${day}${ids.length ? ` en ${ids.map((i) => `«${camName.get(i) ?? i}»`).join(', ')}` : ''}`,
        confidence: 'baja',
        evidence: [`${g.days.length} cambio${g.days.length > 1 ? 's' : ''} de este tipo; tocan el ${pctAbs(weight)} del gasto${g.who.size ? ` · ${[...g.who].slice(0, 2).join(', ')}` : ''}.`],
        explains,
        day,
        checks: { date: dateNear(day), magnitude: explains === null ? null : explains >= 0.5, contrast: ids.length ? contrastFor(ids) : null },
        campaignNativeIds: ids,
        step: 2
      };
      cause.confidence = scoreConfidence(cause);
      causes.push(cause);
    }
    const all = a.changes.filter((c) => c.day >= windowFrom && c.day <= to).length;
    if (!causes.some((c) => c.step === 2 && c.checks.date)) discarded.push({ branch: 'cambios', text: `Cambios: ${all} en los ${14 + lag} días previos; ${weighed ? `${weighed} con peso, pero ninguno en la fecha del inicio (${startDay})` : `ninguno toca el ${pctAbs(t.diagPesoCambio)} del gasto`}.` });
  }
  // Smart Bidding (PUJ-01) en la ventana.
  const sb = smartBiddingCheck(a, startDay, to);
  if (sb) {
    const cause: Cause = { kind: 'smart_bidding', label: sb.label, confidence: 'baja', evidence: sb.evidence, explains: shareOf(sb.ids), day: sb.day, checks: { date: dateNear(sb.day, 7, 2), magnitude: null, contrast: contrastFor(sb.ids) }, campaignNativeIds: sb.ids, step: 2 };
    cause.confidence = scoreConfidence(cause);
    causes.push(cause);
  }
  // Calendario de Google (GOO-04 / DIA-05): nunca más que «posible» si el efecto no está medido en leads.
  const plat = [...PLATFORM_CHANGES.map((p) => ({ ...p, kind: 'plataforma' as const, scope: 'agencia' as const })), ...a.events.filter((e) => e.kind === 'plataforma' || e.kind === 'google')];
  for (const p of plat) {
    const near = (p.day >= addDays(startDay, -7) && p.day <= addDays(startDay, 2)) || (p.endDay !== null && p.day <= startDay && startDay <= p.endDay);
    if (!near) continue;
    const ids = p.onlyTargetBidding ? a.campaigns.filter(hasTarget).map((c) => c.nativeId) : [];
    if (p.onlyTargetBidding && !ids.length) {
      discarded.push({ branch: 'plataforma', text: `Cambio de Google del ${p.day} («${p.title}»): no afecta a esta cuenta (sin CPA ni ROAS objetivo).` });
      continue;
    }
    const cause: Cause = { kind: 'plataforma', label: `${p.title} (${p.day})`, confidence: 'baja', evidence: [String(('effect' in p && p.effect) || 'Cambio de la plataforma con fecha')], explains: ids.length ? shareOf(ids) : null, day: p.day, checks: { date: dateNear(p.day, 7, 2), magnitude: null, contrast: ids.length ? contrastFor(ids) : null }, campaignNativeIds: ids, step: 3 };
    cause.confidence = p.measuredForLeads ? scoreConfidence(cause) : capConf(scoreConfidence(cause), 'posible');
    causes.push(cause);
  }

  // 3b. Negocio o marketing del cliente (DIA-07).
  const ext = a.events.filter((e) => (e.kind === 'marketing' || e.kind === 'precio' || e.kind === 'otro') && e.scope === 'cuenta' && e.day <= to && (e.endDay ?? e.day) >= addDays(startDay, -7));
  for (const e of ext) {
    const cause: Cause = { kind: 'externa', label: `${e.title} (${e.day})`, confidence: 'baja', evidence: ['Apuntado por el equipo en la cuenta.'], explains: null, day: e.day, checks: { date: dateNear(e.day, 7, 2), magnitude: null, contrast: null }, campaignNativeIds: [], step: 3 };
    cause.confidence = capConf(scoreConfidence(cause), 'media');
    causes.push(cause);
  }
  if (!ext.length) addUnchecked('cliente');

  // PRO-09: causa común entre cuentas.
  if (peersCommon) {
    causes.push({ kind: 'causa_comun', label: `${a.peers!.anomalous} de ${a.peers!.total} cuentas tienen una anomalía hoy`, confidence: 'media', evidence: ['Cuando muchas cuentas se desvían el mismo día, lo probable es una causa común (Google, festivo, nuestra medición).'], explains: null, day: to, checks: { date: true, magnitude: null, contrast: false }, campaignNativeIds: [], step: 3 });
  }

  // 4. Descomposición del KPI (4.3) y las ramas de cuota, CTR, CPC y conversión.
  const dec = decompose(a, series, base, wDays, an.kpi);
  for (const fc of dec.causes) causes.push(fc);
  if (!dec.causes.length && dec.decomposition.method !== 'no_disponible') discarded.push({ branch: 'factores', text: 'Descomposición: ningún factor (impresiones, cuota, CTR, conversión, CPC) cambia más que su propio ruido.' });
  for (const u of dec.unchecked) addUnchecked(u);

  // 5. ¿Dónde? Campañas y mezcla frente a tasa (DIA-03; apagado en cuentas de menos de 15 leads al mes).
  const where = camp
    .filter((c) => c.expected - c.observed > 0)
    .map((c) => ({ campaign: c.campaign, name: camName.get(c.campaign) ?? c.campaign, expected: round1(c.expected), observed: round1(c.observed), share: totalShort > 0 ? round2(Math.max(0, c.expected - c.observed) / totalShort) : 0 }))
    .sort((x, y) => y.share - x.share);
  const top3 = where.slice(0, 3).reduce((s, w) => s + w.share, 0);
  const monthlyLeads = det.base.leadsPerDay * 30;
  const mix = monthlyLeads >= 15 && an.kpi !== 'clics' ? mixVsRate(series, base, wDays) : null;
  if (mix && Math.abs(mix.mix) > Math.abs(mix.rate) && Math.abs(mix.mix) > 0.2 * det.base.cr) {
    causes.push({ kind: 'mezcla', label: 'El tráfico se movió hacia las campañas que peor convierten', confidence: 'media', evidence: [mix.note], explains: null, day: null, checks: { date: null, magnitude: null, contrast: null }, campaignNativeIds: [], step: 4 });
  }

  // Lo que no se puede mirar con los datos de hoy (se dice, no se calla).
  if (!src.searchConsole) addUnchecked('searchConsole', 'no está cruzado con Google Ads');
  if (!src.crm) addUnchecked('crm', 'sin CRM conectado');
  if (!src.calls && an.kpi !== 'clics') addUnchecked('calls', 'sin detalle de llamadas');
  if (!src.segments) addUnchecked('segments', 'aún no se descargan por segmento');
  if (!src.auctions && causes.some((c) => c.kind === 'competencia' || c.kind === 'ranking')) addUnchecked('auctions', 'sin informe de subastas');
  if (!src.webChanges && causes.some((c) => c.kind === 'conversion')) addUnchecked('webChanges', 'el historial de la web no está publicado');
  if (causes.some((c) => c.kind === 'conversion')) addUnchecked('landing');

  // PRO-09: con causa común, lo propio de esta cuenta pierde el contraste (otras cuentas sin esa causa también cayeron).
  if (peersCommon) {
    for (const c of causes) {
      if (c.step < 2 || c.kind === 'causa_comun') continue;
      c.checks.contrast = false;
      const nc = scoreConfidence(c);
      if (CONF_RANK[nc] > CONF_RANK[c.confidence]) c.confidence = nc;
    }
  }

  // 6. ¿Se sostiene? Orden: confianza, luego el paso del árbol (hechos > medición > cambios > fuera > factores).
  causes.sort((x, y) => CONF_RANK[x.confidence] - CONF_RANK[y.confidence] || x.step - y.step || (y.explains ?? 0) - (x.explains ?? 0));
  const winner = causes[0] && CONF_RANK[causes[0].confidence] <= CONF_RANK.posible ? causes[0] : null;
  const status: DiagnosisStatus = winner ? 'diagnosticado' : 'no_concluyente';
  const factAlready = winner && (winner.step === 0 || (winner.kind === 'medicion_accion' && facts.some((f) => f.kind === 'medicion_rota')));
  // Silencios de 7.3 que no ocultan: periodo especial, causa de fuera, cambio propio reciente (manos quietas) y un solo día.
  const ownRecent = winner?.kind === 'cambio_propio' && winner.day !== null && daysBetween(winner.day, a.today) <= 14;
  const fyiReason = sp
    ? `periodo especial (${sp}): las anomalías de volumen van como «para que lo sepas»`
    : winner?.kind === 'externa'
      ? 'la causa es de fuera de la cuenta'
      : ownRecent
        ? 'efecto de un cambio nuestro de hace menos de 14 días (manos quietas): para que lo sepas, no para decidir'
        : an.scope === 'dia'
          ? 'caída de un solo día: señal adelantada'
          : null;
  const cpl = det.base.cpl ?? null;
  const valuePerLead = a.cplTarget ?? cpl ?? 0;
  const exposure = an.extraCost !== null ? round2((an.extraCost / 7) * 30) : round2((an.lostLeads / (an.scope === 'dia' ? 1 : 7)) * 30 * valuePerLead);
  const kpiLabel = an.kpi === 'leads' ? 'Caída de leads' : an.kpi === 'cpl' ? 'Subida del CPL' : an.scope === 'dia' ? 'Caída de clics ayer' : 'Caída de clics';
  const title = `${kpiLabel} en ${a.name}: ${winner ? winner.label : 'causa no concluyente'}`.slice(0, 300);
  const checkedBranches = 6 + (ch === 'sana' ? 1 : 0);
  const totalBranches = checkedBranches + unchecked.length;

  const d: Diagnosis = {
    ...blank(status, null, title),
    kpi: an.kpi,
    wouldAlert: !factAlready,
    fyi: Boolean(fyiReason),
    fyiReason,
    startDay,
    confidence: winner?.confidence ?? null,
    numbers: { ...numbers, inicio: startDay },
    facts: facts.map((f) => ({ kind: f.kind, title: f.title, since: f.since })),
    causes,
    discarded,
    unchecked,
    decomposition: dec.decomposition,
    where,
    mix,
    observations,
    coverage: { checked: checkedBranches, total: totalBranches },
    exposure: exposure > 0 ? exposure : null,
    // Una causa viva por cuenta: si el porqué cambia de un día a otro, el mismo hallazgo se actualiza (no abre otro).
    causeKey: `diagnostico:${a.accountId}`
  };
  if (where.length && top3 >= 0.6) d.observations = [`Dónde: ${where.slice(0, 3).map((w) => `«${w.name}» (${pctAbs(w.share)})`).join(', ')} concentran el ${pctAbs(Math.min(1, top3))} de lo que falta.`, ...d.observations];
  d.lines = {
    que: queLine(a, det, an),
    porQue: porQueLine(det, an, valuePerLead, cur),
    creo: creoLine(winner, causes, discarded, unchecked),
    haria: harialine(winner, unchecked, factAlready)
  };
  return d;
}

function queLine(a: DiagInput, det: Detection, an: NonNullable<Detection['anomaly']>): string {
  const w = `del ${det.window.from} al ${det.window.to}`;
  if (an.kpi === 'leads' && det.leads) return `${num1(det.leads.obs)} leads ${w}; con su ritmo habitual se esperaban unos ${num1(det.leads.exp)}.${det.immatureDays.length ? ` (Sin contar ${det.immatureDays.length} día${det.immatureDays.length > 1 ? 's' : ''} con conversiones aún por llegar.)` : ''}`;
  if (an.kpi === 'cpl' && det.cpl) return `CPL de ${det.cpl.obs === null ? '—' : money(det.cpl.obs, a.currency)} ${w}, frente a ${money(det.cpl.base, a.currency)} de su línea base.`;
  if (an.scope === 'dia' && det.clicksDay) return `${det.clicksDay.obs} clics ayer (${det.clicksDay.day}); un ${['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][wd(det.clicksDay.day)]} normal tiene unos ${num1(det.clicksDay.exp)}.`;
  return `${det.clicks?.obs ?? 0} clics ${w}; lo normal serían unos ${num1(det.clicks?.exp ?? 0)}.`;
}

function porQueLine(det: Detection, an: NonNullable<Detection['anomaly']>, valuePerLead: number, cur: string | null): string {
  const perDay = an.extraCost !== null ? an.extraCost / 7 : (an.lostLeads / (an.scope === 'dia' ? 1 : 7)) * valuePerLead;
  const cost = perDay > 0 ? ` Cada día así son unos ${money(round2(perDay), cur)}.` : '';
  if (an.p !== null) {
    const n = an.p > 0 ? Math.round(1 / an.p) : null;
    return `Si nada hubiera cambiado, ver tan pocos leads pasaría ${n && n < 100_000 ? `menos de 1 vez de cada ${n.toLocaleString('es-ES')}` : 'casi nunca'} (binomial negativa, k = ${det.leads?.k ?? '—'}). No es una prueba de que algo esté roto.${cost}`;
  }
  return `Una caída así queda muy fuera de lo normal para ese día de la semana (z = ${num1(an.z ?? 0)} con mediana y MAD de 8 semanas): es una señal adelantada de leads (unos ${num1(an.lostLeads)} menos).${cost}`;
}

function creoLine(winner: Cause | null, causes: Cause[], discarded: { text: string }[], unchecked: GuidedCheck[]): string {
  const head = winner ? `Creo que es: ${winner.label.charAt(0).toLowerCase()}${winner.label.slice(1)} (${CONF_LABEL[winner.confidence]}).` : 'No lo sé todavía: ninguna causa reúne fecha, magnitud y contraste.';
  const others = causes.filter((c) => c !== winner && CONF_RANK[c.confidence] <= CONF_RANK.posible).slice(0, 2);
  const also = others.length ? ` También encaja, con menos peso: ${others.map((c) => c.label.charAt(0).toLowerCase() + c.label.slice(1)).join('; ')}.` : '';
  const disc = discarded.length ? ` Descartado con datos: ${discarded.slice(0, 3).map((d) => d.text.replace(/\.$/, '')).join('; ')}.` : '';
  const nope = unchecked.length ? ` No he podido mirar: ${unchecked.slice(0, 4).map((u) => u.text.charAt(0).toLowerCase() + u.text.slice(1)).join('; ')}.` : '';
  return `${head}${also}${disc}${nope}`;
}

function harialine(winner: Cause | null, unchecked: GuidedCheck[], factAlready: boolean | null): string {
  if (factAlready && winner) return ACTION_BY_CAUSE.hecho;
  if (winner) return ACTION_BY_CAUSE[winner.kind];
  const steps = unchecked.slice(0, 2).map((u) => u.how);
  return `Nada en la cuenta todavía. ${steps.length ? `Dos comprobaciones: ${steps.join(' ')}` : 'Vuelve a mirarlo con la semana cerrada.'} Te lo vuelvo a enseñar con los datos de la semana cerrada.`;
}

// --- Ramas -------------------------------------------------------------------------------------------------------------

function campaignShortfalls(a: DiagInput, s: Series, base: string[], wDays: string[], field: 'clicks' | 'conversions'): { campaign: string; expected: number; observed: number }[] {
  const out: { campaign: string; expected: number; observed: number }[] = [];
  for (const [id, rows] of s.byCampaign) {
    const val = (d: string) => (a.covered.has(d) ? (rows.get(d)?.[field] ?? 0) / (field === 'conversions' ? Math.max(0.5, s.days.get(d)?.maturity ?? 1) : 1) : 0);
    let expected = 0;
    for (const d of wDays) {
      const same = base.filter((b) => wd(b) === wd(d));
      const pool = same.length >= 3 ? same : base;
      expected += pool.length ? pool.reduce((acc, b) => acc + (rows.get(b)?.[field] ?? 0), 0) / pool.length : 0;
    }
    const observed = wDays.reduce((acc, d) => acc + val(d), 0);
    if (expected > 0 || observed > 0) out.push({ campaign: id, expected, observed });
  }
  return out;
}

function measurementCheck(a: DiagInput, s: Series, base: string[], det: Detection): { cause: Cause | null; text: string } {
  const primary = a.actions.filter((x) => x.primary);
  if (!primary.length) return { cause: null, text: 'Medición: la cuenta no tiene acciones primarias que mirar.' };
  const idx = new Map<string, number>();
  for (const r of a.actionDays) idx.set(`${r.action}|${r.day}`, (idx.get(`${r.action}|${r.day}`) ?? 0) + r.byClick);
  const wDays = det.window.days.filter((d) => !det.immatureDays.includes(d));
  const clicksOk = det.clicks ? det.clicks.obs >= det.clicks.exp * 0.7 : true;
  const lines: string[] = [];
  for (const act of primary) {
    const share = s.shares.get(act.resourceName) ?? 0;
    const bSum = base.reduce((acc, d) => acc + (idx.get(`${act.resourceName}|${d}`) ?? 0), 0);
    const expW = (bSum / Math.max(1, base.length)) * wDays.length;
    const obsW = wDays.reduce((acc, d) => acc + (idx.get(`${act.resourceName}|${d}`) ?? 0), 0);
    const label = act.name ?? act.resourceName;
    lines.push(`«${label}» ${num1(obsW)} de ~${num1(expW)}`);
    if (share >= 0.3 && expW >= 2 && obsW <= expW * 0.1 && clicksOk) {
      const others = primary.filter((o) => o !== act);
      const othersOk = others.some((o) => {
        const ob = base.reduce((acc, d) => acc + (idx.get(`${o.resourceName}|${d}`) ?? 0), 0);
        const ex = (ob / Math.max(1, base.length)) * wDays.length;
        const ow = wDays.reduce((acc, d) => acc + (idx.get(`${o.resourceName}|${d}`) ?? 0), 0);
        return ex >= 1 && ow >= ex * 0.5;
      });
      let lastDay: string | null = null;
      for (const d of [...base, ...wDays].sort()) if ((idx.get(`${act.resourceName}|${d}`) ?? 0) > 0) lastDay = d;
      const cause: Cause = {
        kind: 'medicion_accion',
        label: `«${label}» dejó de contar${lastDay ? ` tras el ${lastDay}` : ''} con los clics de siempre`,
        confidence: othersOk ? 'alta' : 'media',
        evidence: [`${num1(obsW)} conversiones de «${label}» en la semana frente a ~${num1(expW)} esperadas; aportaba el ${pctAbs(share)} de los leads.`, othersOk ? 'Las demás acciones siguen contando: no es la demanda.' : 'Las demás acciones también bajan: puede ser medición o la web.'],
        explains: Math.min(1, share / Math.max(0.01, 1 - (det.leads ? det.leads.obs / Math.max(det.leads.exp, 0.01) : 0))),
        day: lastDay ? addDays(lastDay, 1) : null,
        checks: { date: null, magnitude: true, contrast: othersOk },
        campaignNativeIds: [],
        step: 1
      };
      return { cause, text: '' };
    }
  }
  return { cause: null, text: `Medición: ninguna acción primaria se ha quedado a cero (${lines.slice(0, 3).join('; ')}).` };
}

function smartBiddingCheck(a: DiagInput, startDay: string, to: string): { label: string; evidence: string[]; ids: string[]; day: string } | null {
  const bad = a.statuses.filter((s) => s.day >= addDays(startDay, -7) && s.day <= to && (biddingKind(s.biddingStatus) === 'aprendiendo' || biddingKind(s.biddingStatus) === 'mal_configurada'));
  if (!bad.length) return null;
  const ids = [...new Set(bad.map((s) => s.campaign))];
  const first = bad.map((s) => s.day).sort()[0];
  const mis = bad.some((s) => biddingKind(s.biddingStatus) === 'mal_configurada');
  return { label: mis ? 'La estrategia de puja está mal configurada' : 'La estrategia de puja está aprendiendo', evidence: [`Estado de Smart Bidding: ${[...new Set(bad.map((s) => s.biddingStatus))].join(', ')} desde el ${first}.`], ids, day: first };
}

/** Descomposición (4.3) y causas de los factores que superan su propio ruido. */
function decompose(a: DiagInput, s: Series, base: string[], wDays: string[], kpi: Kpi): { decomposition: Diagnosis['decomposition']; causes: Cause[]; unchecked: string[] } {
  const sum = (days: string[], k: keyof DayTotals) => days.reduce((acc, d) => acc + metric(s.days.get(d), k), 0);
  const exp = (k: keyof DayTotals) => wDays.reduce((acc, d) => acc + expectedOn(s, base, d, k), 0);
  const I1 = sum(wDays, 'impressions');
  const C1 = sum(wDays, 'clicks');
  const L1 = sum(wDays, 'leads');
  const K1 = sum(wDays, 'cost');
  const I0b = sum(base, 'impressions');
  const C0b = sum(base, 'clicks');
  const L0b = sum(base, 'leads');
  const K0b = sum(base, 'cost');
  const I0 = exp('impressions');
  const unchecked: string[] = [];
  const causes: Cause[] = [];
  if (I0 <= 0 || C0b <= 0 || I1 <= 0) return { decomposition: { method: 'no_disponible', factors: [], note: 'Sin impresiones suficientes para repartir el cambio.' }, causes, unchecked };
  const ctr0 = C0b / I0b;
  const ctr1 = C1 / I1;
  const cr0 = L0b / C0b;
  const cr1 = C1 > 0 ? L1 / C1 : 0;
  const cpc0 = K0b / C0b;
  const cpc1 = C1 > 0 ? K1 / C1 : cpc0;
  // Cuota (solo Búsqueda, ≥ 10 %): con los días que la traen (llega con ~3 días de retraso).
  const isDays1 = wDays.filter((d) => (s.days.get(d)?.elig ?? 0) > 0);
  const isDays0 = base.filter((d) => (s.days.get(d)?.elig ?? 0) > 0);
  const share = (days: string[]) => (days.length ? sum(days, 'imprIs') / Math.max(1, sum(days, 'impressions')) : 0);
  // Con PMax en la cuenta, la cuota solo cubre parte de las impresiones: se usa si cubre al menos el 30 % en la base.
  const isUsable = isDays1.length >= 3 && isDays0.length >= 14 && share(isDays0) >= 0.3;
  const IS = (days: string[]) => sum(days, 'imprIs') / Math.max(1e-9, sum(days, 'elig'));
  const W = (days: string[], k: 'budgetLostW' | 'rankLostW' | 'topW') => sum(days, k) / Math.max(1e-9, sum(days, 'elig'));
  if (!isUsable) unchecked.push('cuota');
  // Ruido de cada factor: recuentos (Poisson) y variación diaria del cociente en la base.
  const dailySd = (k: (d: string) => number | null) => {
    const v = base.map(k).filter((x): x is number => x !== null && Number.isFinite(x));
    if (v.length < 7) return 0.2;
    const m = v.reduce((acc, x) => acc + x, 0) / v.length;
    return Math.sqrt(v.reduce((acc, x) => acc + (x - m) ** 2, 0) / (v.length - 1));
  };
  const sdImpr = Math.sqrt(wDays.reduce((acc, d) => acc + sigmaOn(s, base, d, 'impressions') ** 2, 0)) / I0;
  const factors: Factor[] = [];
  const add = (key: string, label: string, f0: number, f1: number, se: number) => {
    if (!(f0 > 0) || !(f1 > 0)) return;
    const l = ln(f1 / f0);
    factors.push({ key, label, from: round2(f0), to: round2(f1), log: round2(l), share: null, significant: Math.abs(l) > 2 * se });
  };
  let isLog = 0;
  if (isUsable) {
    const is0 = IS(isDays0);
    const is1 = IS(isDays1);
    const seIs = dailySd((d) => {
      const t = s.days.get(d);
      return t && t.elig > 0 ? ln(Math.max(1e-6, t.imprIs / t.elig)) : null;
    }) / Math.sqrt(isDays1.length);
    add('cuota', 'Cuota de impresiones', is0, is1, seIs);
    isLog = is1 > 0 && is0 > 0 ? ln(is1 / is0) : 0;
    add('demanda', 'Búsquedas elegibles (impresiones / cuota)', I0 / is0, I1 / is1, sdImpr + seIs);
  } else add('impresiones', 'Impresiones', I0, I1, sdImpr);
  add('ctr', 'CTR', ctr0, ctr1, Math.sqrt(1 / Math.max(1, C1) + 1 / Math.max(1, C0b)));
  if (kpi !== 'clics') {
    if (L1 > 0) add('cr', 'Tasa de conversión', cr0, cr1, Math.sqrt(1 / Math.max(0.5, L1) + 1 / Math.max(0.5, L0b)));
    const seCpc = dailySd((d) => {
      const t = s.days.get(d);
      return t && t.clicks > 0 ? ln(t.cost / t.clicks) : null;
    }) / Math.sqrt(Math.max(1, wDays.length));
    add('cpc', 'Coste por clic', cpc0, cpc1, seCpc);
  }
  // Reparto: LMDI con volumen; aditivo sobre lo esperado con cero conversiones; solo el orden con < 30 conversiones.
  let method: Diagnosis['decomposition']['method'] = 'lmdi';
  let note: string | null = null;
  const chain = factors.filter((f) => f.key !== 'cpc');
  const total = kpi === 'cpl' ? ln(Math.max(1e-9, cpc1 / Math.max(cr1, 1e-9)) / (cpc0 / cr0)) : chain.reduce((acc, f) => acc + f.log, 0);
  if (kpi !== 'clics' && L1 === 0) {
    method = 'aditiva';
    const expected = exp('leads');
    const delivery = Math.max(0, exp('clicks') - C1) * cr0;
    const conversion = Math.max(0, C1 * cr0 - L1);
    const tot = delivery + conversion || 1;
    note = `Cero leads: faltaron ~${num1(expected)}. ${pctAbs(delivery / tot)} por clics que no llegaron (entrega) y ${pctAbs(conversion / tot)} porque los clics no convirtieron.`;
    factors.push({ key: 'entrega', label: 'Faltaron clics (entrega)', from: null, to: null, log: 0, share: round2(delivery / tot), significant: delivery / tot >= 0.3 });
    factors.push({ key: 'conversion', label: 'Los clics no convirtieron', from: null, to: null, log: 0, share: round2(conversion / tot), significant: conversion / tot >= 0.3 });
  } else if (kpi !== 'clics' && L0b < 30) {
    method = 'orden';
    note = `Menos de 30 conversiones en la línea base: se enseña el orden de los factores, no porcentajes.`;
  } else if (Math.abs(total) > 1e-6) {
    for (const f of factors) if (f.key !== 'cpc' || kpi === 'cpl') f.share = round2((kpi === 'cpl' && f.key === 'cr' ? -f.log : f.log) / total);
  }
  factors.sort((x, y) => Math.abs(y.log) - Math.abs(x.log) || (y.share ?? 0) - (x.share ?? 0));

  // Causas de los factores significativos y en la dirección de la caída (o de la subida del CPC).
  const sig = (key: string) => factors.find((f) => f.key === key && f.significant);
  const explains = (f: Factor | undefined) => (f && f.share !== null ? Math.max(0, Math.min(1, f.share)) : null);
  const mk = (kind: CauseKind, evidence: string[], f: Factor | undefined, conf?: Confidence): Cause => {
    const c: Cause = { kind, label: CAUSE_LABEL[kind], confidence: 'baja', evidence, explains: explains(f), day: null, checks: { date: null, magnitude: explains(f) === null ? null : (explains(f) ?? 0) >= 0.5, contrast: null }, campaignNativeIds: [], step: 4 };
    c.confidence = conf ? capConf(scoreConfidence(c), conf) : scoreConfidence(c);
    return c;
  };
  const cuota = sig('cuota');
  if (cuota && cuota.log < 0 && isUsable) {
    const bl0 = W(isDays0, 'budgetLostW');
    const bl1 = W(isDays1, 'budgetLostW');
    const rl0 = W(isDays0, 'rankLostW');
    const rl1 = W(isDays1, 'rankLostW');
    const top0 = W(isDays0, 'topW');
    const top1 = W(isDays1, 'topW');
    const ev = [`Cuota ${pctAbs(cuota.from ?? 0)} → ${pctAbs(cuota.to ?? 0)}; perdida por presupuesto ${pctAbs(bl0)} → ${pctAbs(bl1)}; por ranking ${pctAbs(rl0)} → ${pctAbs(rl1)}.`];
    if (bl1 - bl0 >= rl1 - rl0 && bl1 - bl0 > 0.05) causes.push(mk('cuota_presupuesto', ev, cuota));
    else if (rl1 - rl0 > 0.05) {
      const cpcF = factors.find((f) => f.key === 'cpc');
      const cpcUp = cpcF ? cpcF.log > ln(1.1) : false;
      const topDown = top0 > 0 && top1 < top0 - 0.05;
      if (cpcUp && topDown) causes.push(mk('competencia', [...ev, `CPC ${pct((cpcF!.to ?? 0) / (cpcF!.from ?? 1) - 1)} y parte superior ${pctAbs(top0)} → ${pctAbs(top1)} a la vez (CUO-05: confianza media como máximo; llega con 3-7 días).`], cuota, 'media'));
      else causes.push(mk('ranking', [...ev, 'Frente a su propia línea base de 8 semanas (CUO-03), no frente a un umbral fijo.'], cuota));
    }
  }
  const dem = sig('demanda');
  if (dem && dem.log < 0 && Math.abs(isLog) < Math.abs(dem.log) / 2) causes.push(mk('demanda', [`Búsquedas elegibles ${pct(Math.exp(dem.log) - 1)} con la cuota estable (CUO-07). Con concordancia amplia o AI Max esto no mide bien la demanda.`], dem, 'media'));
  const imp = sig('impresiones');
  if (imp && imp.log < 0) causes.push(mk('impresiones', [`Impresiones ${pct(Math.exp(imp.log) - 1)}; sin cuota de impresiones utilizable no se puede separar demanda, presupuesto y subasta.`], imp));
  const ctr = sig('ctr');
  if (ctr && ctr.log < 0) causes.push(mk('ctr', [`CTR ${pctAbs(ctr.from ?? 0)} → ${pctAbs(ctr.to ?? 0)}.`], ctr));
  const crF = sig('cr');
  if (crF && crF.log < 0) causes.push(mk('conversion', [`Tasa de conversión ${(100 * (crF.from ?? 0)).toFixed(1)} % → ${(100 * (crF.to ?? 0)).toFixed(1)} %.`], crF));
  const addF = factors.find((f) => f.key === 'conversion' && f.significant);
  if (addF && !crF) causes.push(mk('conversion', [note ?? ''], addF));
  const cpcSig = sig('cpc');
  if (cpcSig && cpcSig.log > 0 && kpi === 'cpl' && !causes.some((c) => c.kind === 'competencia')) causes.push(mk('cpc', [`CPC ${pct(Math.exp(cpcSig.log) - 1)}. Regla de Geddes: si el CPC sube y el CPA no, el sistema funciona.`], cpcSig));
  return { decomposition: { method, factors, note }, causes, unchecked };
}

/** Reparto exacto de un producto de factores (LMDI, 4.3): la parte de cada uno es su logaritmo entre el del total. */
export function lmdiShares(factors: Record<string, [number, number]>): { total: number; shares: Record<string, number> } {
  const logs = Object.fromEntries(Object.entries(factors).map(([k, [f0, f1]]) => [k, ln(f1 / f0)]));
  const total = Object.values(logs).reduce((s, v) => s + v, 0);
  return { total, shares: Object.fromEntries(Object.entries(logs).map(([k, v]) => [k, total !== 0 ? v / total : 0])) };
}

/** Efecto mezcla frente a efecto tasa sobre la tasa de conversión, por campaña (4.3). */
export function mixVsRate(s: Series, base: string[], wDays: string[]): { mix: number; rate: number; note: string } | null {
  const agg = (days: string[]) => {
    const m = new Map<string, { c: number; l: number }>();
    for (const [id, rows] of s.byCampaign) {
      let c = 0;
      let l = 0;
      for (const d of days) {
        const r = rows.get(d);
        if (r) {
          c += r.clicks;
          l += r.conversions;
        }
      }
      if (c > 0) m.set(id, { c, l });
    }
    return m;
  };
  const p0 = agg(base);
  const p1 = agg(wDays);
  const C0 = [...p0.values()].reduce((x, v) => x + v.c, 0);
  const C1 = [...p1.values()].reduce((x, v) => x + v.c, 0);
  if (C0 <= 0 || C1 <= 0 || p0.size < 2) return null;
  let mix = 0;
  let rate = 0;
  for (const id of new Set([...p0.keys(), ...p1.keys()])) {
    const a0 = p0.get(id) ?? { c: 0, l: 0 };
    const a1 = p1.get(id) ?? { c: 0, l: 0 };
    const w0 = a0.c / C0;
    const w1 = a1.c / C1;
    const cr0 = a0.c > 0 ? a0.l / a0.c : 0;
    const cr1 = a1.c > 0 ? a1.l / a1.c : cr0;
    mix += (w1 - w0) * cr0;
    rate += w0 * (cr1 - cr0);
  }
  return { mix: Math.round(mix * 10000) / 10000, rate: Math.round(rate * 10000) / 10000, note: `Efecto mezcla ${(mix * 100).toFixed(2)} puntos de tasa; efecto tasa ${(rate * 100).toFixed(2)} puntos.` };
}

/** Observaciones de contexto (PUJ-01, PUJ-03, CUO-01, CUO-03): no son avisos, van como evidencia. */
export function observe(a: DiagInput, s: Series): string[] {
  const out: string[] = [];
  // PUJ-01: más de 21 días aprendiendo, mal configurada o limitada por datos (reglas compartidas con los hallazgos, G3).
  const name = (id: string) => a.campaigns.find((c) => c.nativeId === id)?.name ?? id;
  out.push(...pujObservations(a.statuses, name));
  // PUJ-03: CPA o ROAS objetivo + limitada por presupuesto + CPC al alza desde el 17 ago 2026 → «posible».
  const aug17 = '2026-08-17';
  if (a.today > addDays(aug17, 14)) {
    for (const c of a.campaigns.filter((x) => hasTarget(x) && x.status === 'ENABLED')) {
      const rows = s.byCampaign.get(c.nativeId);
      if (!rows) continue;
      const cpcOf = (fromD: string, toD: string) => {
        let k = 0;
        let cl = 0;
        for (const [d, r] of rows) if (d >= fromD && d <= toD) {
          k += r.cost;
          cl += r.clicks;
        }
        return cl > 0 ? k / cl : null;
      };
      const before = cpcOf(addDays(aug17, -28), addDays(aug17, -1));
      const after = cpcOf(addDays(a.today, -28), addDays(a.today, -1));
      const recent = [...rows.values()].filter((r) => r.day >= addDays(a.today, -28) && r.budgetLost !== null);
      const bl = recent.length ? recent.reduce((x, r) => x + (r.budgetLost ?? 0), 0) / recent.length : 0;
      const limited = bl >= 0.2 || a.statuses.some((st) => st.campaign === c.nativeId && st.day >= addDays(a.today, -7) && (/BUDGET/.test(st.biddingStatus ?? '') || st.reasons.includes('BUDGET_CONSTRAINED')));
      if (before && after && limited && after >= before * 1.1) out.push(`PUJ-03 · «${c.name ?? c.nativeId}»: objetivo de CPA o ROAS, limitada por presupuesto y CPC ${pct(after / before - 1)} desde el 17 ago 2026. Posible efecto del cambio de Google (en leads no hay cifras publicadas): acercar el objetivo al CPA real, redistribuir o pasar a maximizar conversiones.`);
    }
  }
  // CUO-01 y CUO-03: visibilidad de las campañas de Búsqueda (últimos 7 días con dato frente a 8 semanas).
  for (const [id, rows] of s.byCampaign) {
    const all = [...rows.values()].filter((r) => r.is !== null).sort((x, y) => x.day.localeCompare(y.day));
    if (all.length < 21 || all[all.length - 1].day < addDays(a.today, -14)) continue;
    const recent = all.slice(-7);
    const prev = all.slice(-63, -7);
    const avg = (list: DiagCampaignDay[], k: 'is' | 'budgetLost' | 'rankLost' | 'topIs') => list.reduce((x, r) => x + (r[k] ?? 0), 0) / Math.max(1, list.length);
    const rl1 = avg(recent, 'rankLost');
    const rl0 = avg(prev, 'rankLost');
    const line = `«${name(id)}»: cuota ${pctAbs(avg(prev, 'is'))} → ${pctAbs(avg(recent, 'is'))}, perdida por presupuesto ${pctAbs(avg(prev, 'budgetLost'))} → ${pctAbs(avg(recent, 'budgetLost'))}, por ranking ${pctAbs(rl0)} → ${pctAbs(rl1)} (hasta el ${recent[recent.length - 1].day}; la cuota llega con ~3 días de retraso).`;
    if (rl1 - rl0 >= 0.1) out.push(`CUO-03 · La pérdida por ranking sube frente a su propia línea base: ${line}`);
    else out.push(`CUO-01 · ${line}`);
  }
  return out;
}

// --- Calibración con 90 días de histórico (5.1 punto 5; 13.2) ----------------------------------------------------------

export const CALIBRATION_GRID: { alfa: number; z: number }[] = [
  { alfa: 0.05, z: 2.5 },
  { alfa: 0.02, z: 3 },
  { alfa: 0.01, z: 3.5 },
  { alfa: 0.005, z: 4 },
  { alfa: 0.001, z: 5 }
];
export type Calibration = {
  at: string;
  days: number;
  accounts: number;
  grid: { alfa: number; z: number; alerts: number; perDay: number }[];
  /** El umbral menos estricto cuyas alertas caben en el presupuesto de atención; null si ya es el actual. */
  proposal: { alfa: number; z: number } | null;
  current: { alfa: number; z: number };
  maxPerDay: number;
  note: string;
};

/**
 * Repite la detección como si cada uno de los últimos `days` días fuera hoy, para cada cuenta y cada pareja (α, z) de la
 * rejilla, y cuenta cuántas veces habría hablado. Propone el umbral menos estricto que cabe en el presupuesto de
 * atención (diagMaxPorDia en toda la agencia). Es una PROPUESTA: la aprueba una persona (APR-07, nunca automática).
 */
export function calibrateDiagnosis(inputs: DiagInput[], at: Date, days = 90): Calibration {
  const t = inputs[0]?.t;
  const current = { alfa: t?.diagAlfa ?? 0.01, z: t?.diagZ ?? 3.5 };
  const maxPerDay = t?.diagMaxPorDia ?? 1;
  const grid = CALIBRATION_GRID.map((g) => ({ ...g, alerts: 0, perDay: 0 }));
  for (const a of inputs) {
    const series = buildSeries(a, { correctMaturity: false });
    // Sin los 2 días más recientes: sus conversiones aún no han llegado enteras y sesgarían el recuento (sin corregir madurez).
    for (let i = 3; i < days + 3; i++) {
      const asOf = addDays(a.today, -i);
      const ai = { ...a, today: asOf };
      for (const g of grid) if (detect(ai, { series, alfa: g.alfa, z: g.z }).anomaly) g.alerts++;
    }
  }
  for (const g of grid) g.perDay = Math.round((g.alerts / days) * 100) / 100;
  const fit = grid.find((g) => g.perDay <= maxPerDay) ?? grid[grid.length - 1];
  const same = fit.alfa === current.alfa && fit.z === current.z;
  return {
    at: at.toISOString(),
    days,
    accounts: inputs.length,
    grid,
    proposal: same ? null : { alfa: fit.alfa, z: fit.z },
    current,
    maxPerDay,
    note: `Con ${inputs.length} cuenta${inputs.length === 1 ? '' : 's'} y ${days} días repetidos, α = ${fit.alfa} y z = ${fit.z} dan ${fit.perDay} avisos al día (tope: ${maxPerDay}).${same ? ' Es el umbral actual.' : ' Es una propuesta: la aprueba una persona.'}`
  };
}

/** APR-08: ningún texto del diagnóstico recomienda algo obsoleto. Devuelve los textos que fallan (para las pruebas). */
export function obsoleteMentions(d: Diagnosis): string[] {
  return [d.lines.haria, d.lines.creo, ...Object.values(ACTION_BY_CAUSE)].map((x) => mentionsObsolete(x)).filter((x): x is string => x !== null);
}

export const CAUSE_LABELS = CAUSE_LABEL;
export const CONFIDENCE_LABELS = CONF_LABEL;
