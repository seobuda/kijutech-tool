// Módulo Google Ads · Cartera y Hoy con el lenguaje del panel de la cuenta (4 dic 2026, petición de Enric): reglas PURAS
// de las cifras de la cartera en un periodo. Sin servidor ni consultas: las usan la carga (lib/ads/cartera-periodo.ts), el
// panel de la cartera, la franja de Hoy, la tabla (componente de cliente) y las pruebas (tests/ads-cartera-periodo.test.ts).
//
// Reglas de honestidad:
//  - Las monedas NO se suman: un total por moneda, la mayoritaria primero.
//  - Las sumas se suman; los ratios (CPL, CPC, CTR, tasa) se recalculan de las sumas (lib/ads/perf-rules.ts), nunca se
//    promedian; sin denominador, null («—»).
//  - Un dato que falta no es 0: una cuenta sin filas en el periodo y con algún día sin cobertura completa no tiene cifra.
//  - Con días sin datos o en curso en alguno de los dos periodos no se compara (ni el total ni la cuenta).
//  - Con menos de 10 conversiones antes, el cambio va en unidades y no en porcentaje (misma regla que `campaignChanges`).
import { accountHealth, HEALTH_ORDER, type Health, type HealthLevel } from '@/lib/ads/cartera-health';
// Solo tipo: cartera-maturity también toma tipos de aquí y no debe haber ciclo en ejecución.
import type { CarteraMaturity } from '@/lib/ads/cartera-maturity';
import { daysOf, parsePeriod, type PeriodKey } from '@/lib/ads/datos';
import { dayRange, num } from '@/lib/ads/format';
import { METRICS, type Tone } from '@/lib/ads/metric-rules';
import { addPerf, derivePerf, ZERO_PERF, type PerfDerived, type PerfSums } from '@/lib/ads/perf-rules';
import { PERIOD_OPTIONS, type MaturePeriod } from '@/lib/ads/periodo';
import { percentShares, periodChange, type PeriodChange } from '@/lib/ads/resumen-panel-rules';
import type { PortfolioRow } from '@/lib/ads/views';

// --- Lo que llega de la carga ---------------------------------------------------------------------------------------------

/** Una fila de la consulta agrupada: lo de una cuenta en un día (todas sus campañas sumadas). */
export type CarteraDailyRow = { accountId: string; day: string; cost: number; impressions: number; clicks: number; conversions: number };
export type CarteraRange = { from: string; to: string; prevFrom: string; prevTo: string; days: number };
/** `timeZone`: la zona de la cuenta en Google Ads (las fechas de sus cifras van en esa zona). Sin ella, la de la agencia. */
export type CarteraAccountRef = { id: string; currency: string | null; timeZone?: string | null };
/** El periodo de cada cuenta cuando no coincide con el de la agencia (ver `accountRanges`). */
export type CarteraAccountRanges = Map<string, CarteraRange>;

/** Las cifras de una cuenta en el periodo y en el anterior. `null` = no hay dato (nunca un 0). */
export type CarteraAccountPeriod = {
  accountId: string;
  cur: PerfDerived | null;
  prev: PerfDerived | null;
  /** Días del periodo (y del anterior) sin cobertura completa: sin datos, a medias o en curso. */
  gapCur: number;
  gapPrev: number;
  /** `pending`: lo pedido aún no tiene ningún día maduro en esta cuenta. No es un hueco de datos. */
  status?: 'ready' | 'pending';
  /** El periodo maduro propio de la cuenta (solo con `matureCarteraFigures`). */
  maturity?: MaturePeriod;
};

export type CarteraSeriesDay = { day: string; m: PerfDerived | null };
export type CurrencyTotal = {
  currency: string;
  /** Cuentas de esta moneda, y cuántas tienen cifra en el periodo. */
  accounts: number;
  withData: number;
  cur: PerfDerived | null;
  prev: PerfDerived | null;
  /** Cuentas con algún día sin datos o en curso en cualquiera de los periodos consultados: si hay alguna, no se compara. */
  gapAccounts: number;
  /** Cuentas sin ningún día maduro todavía. Cuentan en `accounts`, pero no en `gapAccounts`. */
  pendingAccounts: number;
  /** El total no es comparable: hay cuentas con huecos o pendientes. */
  gap: boolean;
  /** Serie diaria del total (para los mini gráficos); solo la lleva lo que calcula la carga. */
  series: CarteraSeriesDay[];
};

export type CarteraFigures = {
  /** El periodo de todas las cuentas; null si no comparten uno (cada una lleva el suyo en `periods[id].maturity`). */
  range: CarteraRange | null;
  periods: Record<string, CarteraAccountPeriod>;
  /** Un total por moneda; primero la de más cuentas. */
  totals: CurrencyTotal[];
  /** Solo con `matureCarteraFigures`. */
  maturity?: CarteraMaturity;
};

// --- El periodo de cada cuenta en su zona horaria (deuda del 4 dic, arreglada el 10 dic 2026) -------------------------------

/**
 * Las cifras de Google Ads van por días de la zona de cada cuenta, y la Cartera calcula su periodo con el «hoy» de la agencia
 * (Madrid). Con una cuenta de una zona por detrás (América), de madrugada en Madrid su «ayer de Madrid» es aún su hoy, en
 * curso: salía cada mañana con «falta 1 día» y dejaba sin comparar el total de su moneda.
 *
 * Regla: en los «últimos N días» (7, 14, 30, 90), cada cuenta usa la MISMA opción con SU «hoy» (lo mismo que verías en
 * su ficha con el mismo selector). En los meses naturales («este mes», «mes pasado») y con fechas a mano, las fechas
 * mandan para todas: cambiar de mes entero una cuenta enseñaría otro mes bajo el mismo rótulo (revisor, 10 dic); un día
 * en curso en la zona de la cuenta sale como tal. Solo devuelve las cuentas cuyo periodo cambia; el resto usa el común.
 *  - `todayOf`: el «hoy» (AAAA-MM-DD) de cada cuenta en su zona; sin entrada, el de la agencia.
 */
/** Las opciones del selector que son «últimos N días cerrados» (las únicas con periodo propio por cuenta). */
const ROLLING_KEYS = ['7', '14', '30', '90'] as const;

export function accountRanges(key: PeriodKey | null | undefined, agencyToday: string, todayOf: Map<string, string>): CarteraAccountRanges {
  const out: CarteraAccountRanges = new Map();
  if (!key || !(ROLLING_KEYS as readonly string[]).includes(key)) return out;
  const byToday = new Map<string, CarteraRange>();
  for (const [id, today] of todayOf) {
    if (!today || today === agencyToday) continue;
    let r = byToday.get(today);
    if (!r) {
      const p = parsePeriod({ p: key }, today);
      r = { from: p.from, to: p.to, prevFrom: p.prevFrom, prevTo: p.prevTo, days: p.days };
      byToday.set(today, r);
    }
    out.set(id, r);
  }
  return out;
}

/** Del primer día del periodo anterior al último día del actual, cubriendo los periodos de todas las cuentas (para la consulta). */
export function rangeSpan(range: CarteraRange, ranges?: CarteraAccountRanges): { from: string; to: string } {
  let from = range.prevFrom;
  let to = range.to;
  for (const r of ranges?.values() ?? []) {
    if (r.prevFrom < from) from = r.prevFrom;
    if (r.to > to) to = r.to;
  }
  return { from, to };
}

// --- Sumar y derivar ------------------------------------------------------------------------------------------------------

/** La moneda con la que se agrupa y se escribe (sin moneda guardada, euros: como `money` de lib/ads/format.ts). */
export const currencyKey = (c: string | null | undefined): string => (c || 'EUR').toUpperCase();

const sumsOf = (r: CarteraDailyRow): PerfSums => ({ impressions: r.impressions, clicks: r.clicks, cost: r.cost, conversions: r.conversions, value: 0 });

/**
 * Las cifras de cada cuenta en el periodo y en el anterior. Una cuenta sin filas pero con todos sus días completos tiene un
 * 0 de verdad; sin filas y con algún día sin cobertura, no tiene cifra (null). `ranges`: el periodo propio de las cuentas
 * de otra zona horaria (`accountRanges`); las demás usan `range`.
 */
export function accountPeriods(accountIds: string[], rows: CarteraDailyRow[], covered: Map<string, Set<string>>, range: CarteraRange, ranges?: CarteraAccountRanges): Record<string, CarteraAccountPeriod> {
  const out: Record<string, CarteraAccountPeriod> = {};
  const rangeOf = (id: string): CarteraRange => ranges?.get(id) ?? range;
  const daysCache = new Map<CarteraRange, { cur: string[]; prev: string[] }>();
  const daysFor = (r: CarteraRange) => daysCache.get(r) ?? daysCache.set(r, { cur: daysOf(r.from, r.to), prev: daysOf(r.prevFrom, r.prevTo) }).get(r)!;
  const acc = new Map<string, { cur: PerfSums; prev: PerfSums; nCur: number; nPrev: number }>();
  for (const id of accountIds) acc.set(id, { cur: ZERO_PERF, prev: ZERO_PERF, nCur: 0, nPrev: 0 });
  for (const r of rows) {
    const a = acc.get(r.accountId);
    if (!a) continue;
    const rg = rangeOf(r.accountId);
    if (r.day >= rg.from && r.day <= rg.to) {
      a.cur = addPerf(a.cur, sumsOf(r));
      a.nCur++;
    } else if (r.day >= rg.prevFrom && r.day <= rg.prevTo) {
      a.prev = addPerf(a.prev, sumsOf(r));
      a.nPrev++;
    }
  }
  for (const id of accountIds) {
    const a = acc.get(id)!;
    const cov = covered.get(id) ?? new Set<string>();
    const days = daysFor(rangeOf(id));
    const gapCur = days.cur.filter((d) => !cov.has(d)).length;
    const gapPrev = days.prev.filter((d) => !cov.has(d)).length;
    out[id] = { accountId: id, cur: a.nCur > 0 || gapCur === 0 ? derivePerf(a.cur) : null, prev: a.nPrev > 0 || gapPrev === 0 ? derivePerf(a.prev) : null, gapCur, gapPrev };
  }
  return out;
}

const addDerived = (a: PerfSums | null, b: PerfDerived | null): PerfSums | null => (b ? addPerf(a ?? ZERO_PERF, b) : a);

/**
 * Totales por moneda de las cuentas dadas (las de la tabla tras filtrar, o toda la cartera). Sin serie diaria (la añade
 * `carteraFigures`). Orden: la moneda con más cuentas primero; a igualdad, la de más gasto y luego por nombre.
 * Con cuentas pendientes no hay total anterior: compararía grupos de cuentas distintos.
 */
export function currencyTotals(accounts: CarteraAccountRef[], periods: Record<string, CarteraAccountPeriod>): CurrencyTotal[] {
  const by = new Map<string, { accounts: number; withData: number; cur: PerfSums | null; prev: PerfSums | null; gapAccounts: number; pendingAccounts: number }>();
  for (const a of accounts) {
    const k = currencyKey(a.currency);
    const g = by.get(k) ?? by.set(k, { accounts: 0, withData: 0, cur: null, prev: null, gapAccounts: 0, pendingAccounts: 0 }).get(k)!;
    const p = periods[a.id];
    g.accounts++;
    if (!p) {
      g.gapAccounts++;
      continue;
    }
    if (p.status === 'pending') {
      g.pendingAccounts++;
      continue;
    }
    // Sin comparación pedida, el periodo anterior no se consulta: que falte no es un hueco.
    const compared = p.maturity?.effective?.compare ?? true;
    if (p.cur) g.withData++;
    g.cur = addDerived(g.cur, p.cur);
    if (compared) g.prev = addDerived(g.prev, p.prev);
    if (p.gapCur > 0 || !p.cur || (compared && (p.gapPrev > 0 || !p.prev))) g.gapAccounts++;
  }
  return [...by.entries()]
    .map(([currency, g]) => ({
      currency,
      accounts: g.accounts,
      withData: g.withData,
      cur: g.cur ? derivePerf(g.cur) : null,
      prev: g.prev && g.pendingAccounts === 0 ? derivePerf(g.prev) : null,
      gapAccounts: g.gapAccounts,
      pendingAccounts: g.pendingAccounts,
      gap: g.gapAccounts > 0 || g.pendingAccounts > 0,
      series: [] as CarteraSeriesDay[]
    }))
    .sort((a, b) => b.accounts - a.accounts || (b.cur?.cost ?? 0) - (a.cur?.cost ?? 0) || a.currency.localeCompare(b.currency));
}

/**
 * Serie diaria del total de un grupo de cuentas. Un día sin filas en el que ninguna cuenta tiene cobertura completa es un
 * hueco (null: el mini gráfico corta la línea), no un 0.
 */
export function dailySeries(accountIds: string[], rows: CarteraDailyRow[], covered: Map<string, Set<string>>, from: string, to: string, ranges?: CarteraAccountRanges): CarteraSeriesDay[] {
  const ids = new Set(accountIds);
  const byDay = new Map<string, PerfSums>();
  for (const r of rows) {
    if (!ids.has(r.accountId) || r.day < from || r.day > to) continue;
    // Una cuenta de otra zona horaria solo suma los días de su propio periodo (su día en curso no entra en la serie).
    const own = ranges?.get(r.accountId);
    if (own && (r.day < own.from || r.day > own.to)) continue;
    byDay.set(r.day, addPerf(byDay.get(r.day) ?? ZERO_PERF, sumsOf(r)));
  }
  // Un día que no está en el periodo propio de alguna cuenta del grupo (su día en curso, o uno de antes de su periodo) se
  // queda sin punto: sumarlo sin esa cuenta dibujaría una caída falsa (revisor, 10 dic).
  const partial = (day: string) =>
    accountIds.some((id) => {
      const own = ranges?.get(id);
      return Boolean(own && (day < own.from || day > own.to));
    });
  return daysOf(from, to).map((day) => {
    if (partial(day)) return { day, m: null };
    const s = byDay.get(day);
    if (s) return { day, m: derivePerf(s) };
    return { day, m: accountIds.some((id) => covered.get(id)?.has(day)) ? derivePerf(ZERO_PERF) : null };
  });
}

/** Todo lo que pintan el panel de la cartera, la tabla y la franja de Hoy, a partir de las dos lecturas de la carga. */
export function carteraFigures(accounts: CarteraAccountRef[], rows: CarteraDailyRow[], covered: Map<string, Set<string>>, range: CarteraRange, ranges?: CarteraAccountRanges): CarteraFigures {
  const periods = accountPeriods(accounts.map((a) => a.id), rows, covered, range, ranges);
  const totals = currencyTotals(accounts, periods).map((t) => ({
    ...t,
    series: dailySeries(accounts.filter((a) => currencyKey(a.currency) === t.currency).map((a) => a.id), rows, covered, range.from, range.to, ranges)
  }));
  return { range, periods, totals };
}

/** El rango de un grupo si todas sus cuentas están listas y comparten fechas; si no, null. */
function sharedRange(accountIds: string[], ranges: CarteraAccountRanges): CarteraRange | null {
  const first = ranges.get(accountIds[0]);
  if (!first) return null;
  const same = accountIds.every((id) => {
    const r = ranges.get(id);
    return r !== undefined && r.from === first.from && r.to === first.to;
  });
  return same ? first : null;
}

/**
 * Como `carteraFigures`, con la regla de cifras maduras: cada cuenta usa su propio periodo y las pendientes se quedan sin
 * cifra ni rango. Una cuenta que no está en `maturity` tampoco recibe periodo: en los totales cuenta como hueco.
 */
export function matureCarteraFigures(accounts: CarteraAccountRef[], rows: CarteraDailyRow[], covered: Map<string, Set<string>>, maturity: CarteraMaturity): CarteraFigures {
  const { readyRanges } = maturity;
  const readyIds = accounts.map((a) => a.id).filter((id) => readyRanges.has(id));
  const firstRange = readyRanges.get(readyIds[0]);
  // `firstRange` solo cumple la firma: todas las cuentas de `readyIds` tienen su rango en `readyRanges`.
  const figures = firstRange ? accountPeriods(readyIds, rows, covered, firstRange, readyRanges) : {};

  const periods: Record<string, CarteraAccountPeriod> = {};
  for (const { id } of accounts) {
    const own = maturity.accounts.get(id);
    if (!own) continue;
    const p = figures[id];
    if (!p) {
      periods[id] = { accountId: id, cur: null, prev: null, gapCur: 0, gapPrev: 0, status: 'pending', maturity: own };
    } else if (own.effective?.compare) {
      periods[id] = { ...p, status: 'ready', maturity: own };
    } else {
      periods[id] = { ...p, prev: null, gapPrev: 0, status: 'ready', maturity: own };
    }
  }

  const totals = currencyTotals(accounts, periods).map((t) => {
    const ids = accounts.filter((a) => currencyKey(a.currency) === t.currency).map((a) => a.id);
    // Con cuentas pendientes o con fechas distintas, la serie dibujaría una caída falsa: se deja vacía.
    const shared = sharedRange(ids, readyRanges);
    return { ...t, series: shared ? dailySeries(ids, rows, covered, shared.from, shared.to, readyRanges) : [] };
  });

  return { range: maturity.commonEffective, periods, totals, maturity };
}

// --- Qué cuentas han cambiado más ------------------------------------------------------------------------------------------

export type AccountMover = { accountId: string; name: string; before: number; after: number; change: PeriodChange; /** Solo fuera del ruido y con base suficiente se colorea. */ tone: Tone };

/**
 * Las `n` cuentas con el mayor cambio de conversiones frente al periodo anterior, medido en conversiones (unidades), que
 * es lo que pesa en la cartera: una cuenta que pasa de 1 a 2 no adelanta a una que pierde 30. Solo entran las que se
 * pueden comparar (cifra en los dos periodos y ningún día sin datos o en curso); el resto se cuenta en `skipped`.
 */
export function accountMovers(accounts: { id: string; name: string }[], periods: Record<string, CarteraAccountPeriod>, n = 5): { items: AccountMover[]; comparable: number; skipped: number; changed: number } {
  const all: AccountMover[] = [];
  let comparable = 0;
  let skipped = 0;
  for (const a of accounts) {
    const p = periods[a.id];
    if (!p || !p.cur || !p.prev || p.gapCur > 0 || p.gapPrev > 0) {
      skipped++;
      continue;
    }
    comparable++;
    const change = periodChange(p.prev.conversions, p.cur.conversions, METRICS.conversions.minBase, (v) => num(v, 1));
    if (!change || change.kind === 'igual') continue;
    const tone: Tone = change.kind === 'pct' && Math.abs(change.value) >= METRICS.conversions.noise ? (change.value > 0 ? 'good' : 'bad') : 'neutral';
    all.push({ accountId: a.id, name: a.name, before: p.prev.conversions, after: p.cur.conversions, change, tone });
  }
  all.sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before) || x.name.localeCompare(y.name));
  return { items: all.slice(0, n), comparable, skipped, changed: all.length };
}

// --- Salud de las cuentas --------------------------------------------------------------------------------------------------

/** La salud de una fila de la Cartera (estado de hoy: no depende del periodo elegido). */
export function portfolioHealth(r: PortfolioRow): Health {
  return accountHealth({ checked: r.checked, urgentFindings: r.urgentFindings, decideFindings: r.decideFindings, measurement: r.measurement, paceRatio: r.paceRatio, paceReliable: r.paceComplete && !r.pacePending, paceBand: r.paceBand, reviewOverdue: r.reviewOverdue, noLeads: r.cost30 > 0 && r.conv30 === 0, cpl30: r.cpl30, conv30: r.conv30, target: r.target, simulated: r.simulated });
}

/** De peor a mejor, como se leen. */
export const HEALTH_LEVELS = ['mal', 'sin_comprobar', 'vigilar', 'bien'] as const satisfies readonly HealthLevel[];
export const HEALTH_WORD: Record<HealthLevel, string> = { mal: 'mal', sin_comprobar: 'sin comprobar', vigilar: 'vigilar', bien: 'bien' };

export type HealthSummary = {
  total: number;
  counts: Record<HealthLevel, number>;
  /** Porcentajes enteros que suman 100, en el orden de `HEALTH_LEVELS` (para la barra). */
  pct: Record<HealthLevel, number>;
  /** Las que no están «bien», las peores primero (a igual nivel, las reales antes que las simuladas y con más motivos antes). */
  ranked: { r: PortfolioRow; h: Health }[];
};

/** Bloque 4 (3 dic): «¿qué cuenta necesita atención?» de la cartera entera, SIN IA (la Salud ya lo calcula por cuenta). */
export function healthSummary(rows: PortfolioRow[]): HealthSummary {
  const all = rows.map((r) => ({ r, h: portfolioHealth(r) }));
  const counts: Record<HealthLevel, number> = { mal: 0, sin_comprobar: 0, vigilar: 0, bien: 0 };
  for (const x of all) counts[x.h.level]++;
  const shares = percentShares(HEALTH_LEVELS.map((l) => counts[l]));
  const pct = Object.fromEntries(HEALTH_LEVELS.map((l, i) => [l, shares[i]])) as Record<HealthLevel, number>;
  const ranked = all.filter((x) => x.h.level !== 'bien').sort((a, b) => HEALTH_ORDER[a.h.level] - HEALTH_ORDER[b.h.level] || Number(a.r.simulated) - Number(b.r.simulated) || b.h.reasons.length - a.h.reasons.length);
  return { total: rows.length, counts, pct, ranked };
}

// --- Ritmo del mes ---------------------------------------------------------------------------------------------------------

export type PaceState = 'dentro' | 'encima' | 'debajo' | 'sin_afirmar';
export type PaceRow = Pick<PortfolioRow, 'accountId' | 'name' | 'currency' | 'paceRatio' | 'paceBand' | 'paceComplete' | 'pacePending' | 'paceHasta' | 'projection' | 'reference'>;
export type PaceOut = { accountId: string; name: string; currency: string | null; state: 'encima' | 'debajo'; /** «+18 %» o «−12 %» de la proyección frente a la referencia. */ deviation: string; pct: number; projection: number; reference: { amount: number; mode: 'acuerdo' | 'presupuestos' }; /** Último día que incluye la proyección, si aún falta ayer. */ hasta?: string | null };

/**
 * El ritmo de una cuenta frente a la banda del motor. No se afirma sin referencia (ni acuerdo ni presupuestos), con el mes
 * sin días completos, a principio de mes (menos de 7 días maduros) o con el presupuesto recién cambiado: el mismo criterio que la Salud.
 */
export function paceState(r: PaceRow): PaceState {
  if (r.paceRatio === null || r.projection === null || !r.reference || !r.paceComplete || r.pacePending) return 'sin_afirmar';
  if (Math.abs(r.paceRatio - 1) <= r.paceBand) return 'dentro';
  return r.paceRatio > 1 ? 'encima' : 'debajo';
}

/** Por qué no se dice cómo acabará el mes: el mismo motivo, en el mismo orden y con las mismas palabras en cada pantalla. */
export function motivoSinRitmo(r: Pick<PortfolioRow, 'reference' | 'paceComplete' | 'paceEarly' | 'pacePending'>): { corto: string; frase: string } | null {
  if (!r.reference) return { corto: 'sin presupuesto previsto', frase: 'No hay un presupuesto previsto con el que comparar.' };
  if (!r.paceComplete) return { corto: 'faltan días', frase: 'Faltan días por descargar: todavía no se puede decir cómo acabará el mes.' };
  if (r.paceEarly) return { corto: 'aún es pronto', frase: 'Aún es pronto para saber cómo acabará el mes.' };
  if (r.pacePending) return { corto: 'presupuesto recién cambiado', frase: 'El presupuesto acaba de cambiar: hacen falta 3 días completos para saber cómo acabará el mes.' };
  return null;
}

/** Cuántas cuentas van dentro de la banda, por encima y por debajo, y las que se salen (las más desviadas primero). */
export function paceSummary(rows: PaceRow[]): { counts: Record<PaceState, number>; out: PaceOut[] } {
  const counts: Record<PaceState, number> = { dentro: 0, encima: 0, debajo: 0, sin_afirmar: 0 };
  const out: PaceOut[] = [];
  for (const r of rows) {
    const state = paceState(r);
    counts[state]++;
    if ((state === 'encima' || state === 'debajo') && r.reference && r.paceRatio !== null && r.projection !== null) {
      const pct = Math.round((r.paceRatio - 1) * 100);
      out.push({ accountId: r.accountId, name: r.name, currency: r.currency, state, deviation: `${pct > 0 ? '+' : '−'}${Math.abs(pct)} %`, pct, projection: r.projection, reference: r.reference, hasta: r.paceHasta });
    }
  }
  out.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct) || a.name.localeCompare(b.name));
  return { counts, out };
}

// --- Cómo se nombra el periodo ---------------------------------------------------------------------------------------------

/** Rótulo corto del periodo para cabeceras: «30 días», «Este mes», «Mes pasado» o, con fechas a mano, las fechas. */
export function periodShort(period: { key: string; from: string; to: string }): string {
  return PERIOD_OPTIONS.find((o) => o.key === period.key)?.short ?? dayRange(period.from, period.to);
}
