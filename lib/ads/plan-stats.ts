// Módulo Google Ads · estadística de planificación y aprendizaje (paso 10 y paso final; investigación 4.3, 5.3, 5.5, 5.7,
// 5.8 y 6.2). Puro: sin red ni base de datos. Ninguna cifra la calcula un modelo (6.1).
//
//  - Curva de rendimientos decrecientes Conv = a × gasto^b (5.7): de las simulaciones de Google o del histórico semanal.
//    Sin curva estimable no hay escenario: se dice y no se inventa.
//  - Escenarios de presupuesto con rango (PLAN-02), coste del lead ADICIONAL frente al CPL máximo, tope de capacidad.
//  - Reparto por retorno marginal (PUJ-05): se iguala valor del lead ÷ CPA marginal, dentro de la banda y la capacidad.
//  - Descomposición del KPI (DIA-02, 4.3): logarítmica (LMDI) con ruido por factor; con < 30 conversiones solo el orden;
//    con conversiones a cero, aditiva sobre lo esperado; mezcla frente a tasa entre campañas.
//  - Deriva lenta (PRO-04): CUSUM sobre series semanales contra una referencia fija.
//  - Benchmark interno y referencia del sector (APR-04/05, 5.3): medianas y punto de partida Beta por bayes empírico,
//    SOLO en celdas con 3 o más cuentas; encogimiento jerárquico campaña → cuenta → sector.
//  - Evaluación de una propuesta aplicada contra su predicción (APR-02) con el mejor control disponible, y reparto al azar
//    de un experimento dentro de una cuenta (APR-03).
import { createHash } from 'node:crypto';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
export const median = (xs: number[]): number | null => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// --- Intervalos ---------------------------------------------------------------------------------------------------------

/** Intervalo de Wilson de una proporción (5.3: 2 en 40 → 1,4 % a 16,5 %). */
export function wilson(successes: number, n: number, z = 1.96): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const p = successes / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const r = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { low: Math.max(0, (c - r) / d), high: Math.min(1, (c + r) / d) };
}

/** Intervalo aproximado de un recuento de Poisson (80 % por defecto). */
export function poissonRange(mean: number, z = 1.2816): { low: number; high: number } {
  if (mean <= 0) return { low: 0, high: 0 };
  const sd = Math.sqrt(mean);
  return { low: Math.max(0, mean - z * sd), high: mean + z * sd };
}

// --- Curva de rendimientos decrecientes (5.7) ---------------------------------------------------------------------------

export type Curve = { a: number; b: number; bLow: number; bHigh: number; r2: number; n: number; source: 'simulador' | 'historico' };

/** Ajuste log-log por mínimos cuadrados. Devuelve null si los gastos no varían lo bastante o la pendiente no tiene sentido. */
export function fitPowerCurve(points: { cost: number; conversions: number }[], source: Curve['source'], opts: { minPoints?: number; minSpread?: number } = {}): Curve | null {
  const pts = points.filter((p) => p.cost > 0 && p.conversions > 0);
  const minPoints = opts.minPoints ?? 3;
  if (pts.length < minPoints) return null;
  const xs = pts.map((p) => Math.log(p.cost));
  const ys = pts.map((p) => Math.log(p.conversions));
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, y) => s + y, 0) / ys.length;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  // Gastos casi iguales: la pendiente sería ruido (la curva no se puede estimar con este histórico).
  if (Math.sqrt(sxx / xs.length) < (opts.minSpread ?? 0.12)) return null;
  const sxy = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const b = sxy / sxx;
  const a = Math.exp(my - b * mx);
  const resid = ys.map((y, i) => y - (Math.log(a) + b * xs[i]));
  const sse = resid.reduce((s, e) => s + e * e, 0);
  const sst = ys.reduce((s, y) => s + (y - my) ** 2, 0);
  const se = pts.length > 2 ? Math.sqrt(sse / (pts.length - 2) / sxx) : 0.15;
  if (!Number.isFinite(b) || b <= 0.05 || b > 1.3) return null;
  return { a, b: clamp(b, 0.1, 1), bLow: clamp(b - 1.96 * se, 0.1, 1), bHigh: clamp(b + 1.96 * se, 0.1, 1), r2: sst > 0 ? round(1 - sse / sst, 3) : 0, n: pts.length, source };
}

export type Scenario = {
  /** Cambio sobre el gasto actual (−0,2 = −20 %). */
  delta: number;
  spend: number;
  leads: number;
  leadsLow: number;
  leadsHigh: number;
  /** Leads adicionales frente a «igual» (negativo si se pierden). */
  extraLeads: number;
  /** Coste del lead adicional (o lo que se ahorra por lead perdido, si el escenario baja). */
  marginalCpl: number | null;
  /** El escenario supera la capacidad del cliente (leads al mes). */
  overCapacity: boolean;
};

/**
 * Escenarios −20 %, igual, +20 % (PLAN-02) con la curva: leads = leads actuales × (gasto'/gasto)^b. El rango junta la
 * incertidumbre de b y el ruido de Poisson (80 %). El coste del lead adicional sale del gasto extra entre los leads extra.
 */
export function budgetScenarios(input: { spend: number; leads: number; curve: Curve; deltas?: number[]; capacityMonth?: number | null }): Scenario[] {
  const { spend, leads, curve } = input;
  if (spend <= 0 || leads <= 0) return [];
  const deltas = input.deltas ?? [-0.2, 0, 0.2];
  return deltas.map((delta) => {
    const f = 1 + delta;
    const mid = leads * f ** curve.b;
    const lo = Math.min(leads * f ** curve.bLow, leads * f ** curve.bHigh);
    const hi = Math.max(leads * f ** curve.bLow, leads * f ** curve.bHigh);
    const pl = poissonRange(lo);
    const ph = poissonRange(hi);
    const extra = mid - leads;
    const cap = input.capacityMonth ?? null;
    return {
      delta,
      spend: round(spend * f),
      leads: round(mid, 1),
      leadsLow: round(pl.low, 1),
      leadsHigh: round(ph.high, 1),
      extraLeads: round(extra, 1),
      marginalCpl: Math.abs(extra) > 0.05 ? round((spend * delta) / extra) : null,
      overCapacity: cap !== null && cap > 0 && mid > cap
    };
  });
}

/** Coste del lead adicional en el punto actual: CPA medio ÷ b (5.7). */
export const marginalCplAt = (spend: number, leads: number, b: number): number | null => (leads > 0 && b > 0 ? round(spend / leads / b) : null);

// --- Reparto por retorno marginal (PUJ-05) -----------------------------------------------------------------------------

export type AllocCampaign = { id: string; name: string; spend: number; leads: number; b: number; leadValue: number | null };
export type Transfer = { from: string; to: string; amount: number };

/**
 * Mueve gasto de la campaña con menor retorno marginal (valor del lead ÷ CPA marginal) a la de mayor, por pasos del 5 %
 * del total, sin cambiar el total, con ±20 % como mucho por campaña en un cambio (6.2) y sin que ninguna pase de su
 * tope de leads (capacidad). Sin valor por lead, se supone el mismo en todas (= igualar el CPA marginal) y se dice.
 */
export function marginalAllocation(camps: AllocCampaign[], opts: { maxChange?: number; step?: number; leadCap?: Record<string, number> } = {}): { transfers: Transfer[]; equalValue: boolean; gainLeads: number } {
  const live = camps.filter((c) => c.spend > 0 && c.leads > 0 && c.b > 0);
  if (live.length < 2) return { transfers: [], equalValue: true, gainLeads: 0 };
  const equalValue = live.every((c) => c.leadValue === null);
  const value = (c: AllocCampaign) => c.leadValue ?? 1;
  const maxChange = opts.maxChange ?? 0.2;
  const total = live.reduce((s, c) => s + c.spend, 0);
  const step = total * (opts.step ?? 0.05);
  const spend = new Map(live.map((c) => [c.id, c.spend]));
  const leadsAt = (c: AllocCampaign, s: number) => c.leads * (s / c.spend) ** c.b;
  const ret = (c: AllocCampaign, s: number) => {
    const l = leadsAt(c, s);
    return l > 0 ? (value(c) * c.b * l) / s : 0; // valor × dLeads/dGasto
  };
  const moved = new Map<string, number>();
  for (let i = 0; i < 40; i++) {
    const sorted = [...live].sort((x, y) => ret(x, spend.get(x.id)!) - ret(y, spend.get(y.id)!));
    const lo = sorted.find((c) => spend.get(c.id)! - step >= c.spend * (1 - maxChange));
    const hi = [...sorted].reverse().find((c) => spend.get(c.id)! + step <= c.spend * (1 + maxChange) && (opts.leadCap?.[c.id] === undefined || leadsAt(c, spend.get(c.id)! + step) <= opts.leadCap[c.id]));
    if (!lo || !hi || lo.id === hi.id) break;
    // Solo si el euro rinde de verdad más en la otra (con un 10 % de margen para no mover por ruido).
    if (ret(hi, spend.get(hi.id)! + step) <= ret(lo, spend.get(lo.id)! - step) * 1.1) break;
    spend.set(lo.id, spend.get(lo.id)! - step);
    spend.set(hi.id, spend.get(hi.id)! + step);
    moved.set(`${lo.id}>${hi.id}`, (moved.get(`${lo.id}>${hi.id}`) ?? 0) + step);
  }
  const transfers = [...moved].map(([k, amount]) => ({ from: k.split('>')[0], to: k.split('>')[1], amount: round(amount) }));
  const gainLeads = round(live.reduce((s, c) => s + leadsAt(c, spend.get(c.id)!) - c.leads, 0), 2);
  return { transfers, equalValue, gainLeads };
}

// --- Descomposición del KPI (DIA-02, 4.3) ------------------------------------------------------------------------------

export type PeriodTotals = { impressions: number; clicks: number; cost: number; conversions: number; /** impresiones ÷ cuota (búsquedas elegibles); null si la cuota no es fiable */ eligible: number | null };
export type FactorKey = 'elegibles' | 'cuota' | 'impresiones' | 'ctr' | 'cr' | 'cpc';
export type Decomposition =
  | { mode: 'lmdi'; kpi: 'conversiones'; change: number; factors: { key: FactorKey; ln: number; noise: number; significant: boolean; share: number | null }[]; showPercent: boolean; cpa: { change: number | null; cpc: number | null; cr: number | null }; order: FactorKey[]; conclusive: boolean }
  | { mode: 'aditiva'; expected: number; actual: number; missingByClicks: number; missingByConversion: number }
  | { mode: 'sin_datos'; reason: string };

const ln = (a: number, b: number) => Math.log(a / b);

/**
 * Reparto exacto del cambio de conversiones entre factores con logaritmos. `noise` = ruido de cada factor (desviación del
 * logaritmo): un factor solo entra si su cambio lo supera; con < 30 conversiones en el periodo de comparación se enseña el
 * orden, no porcentajes. Con conversiones a cero, versión aditiva: lo que faltó por clics y lo que faltó por conversión.
 */
export function decomposeKpi(before: PeriodTotals, after: PeriodTotals, noise: Partial<Record<FactorKey, number>> = {}, minConv = 30): Decomposition {
  if (before.clicks <= 0 || before.impressions <= 0) return { mode: 'sin_datos', reason: 'sin clics en el periodo de comparación' };
  if (after.conversions <= 0 || before.conversions <= 0) {
    if (before.conversions <= 0) return { mode: 'sin_datos', reason: 'sin conversiones en el periodo de comparación' };
    const cr0 = before.conversions / before.clicks;
    const expected = after.clicks * cr0 + (before.clicks - after.clicks) * cr0; // = clics de antes × tasa de antes
    const byClicks = (before.clicks - after.clicks) * cr0;
    const byConv = after.clicks * cr0 - after.conversions;
    return { mode: 'aditiva', expected: round(expected, 1), actual: after.conversions, missingByClicks: round(byClicks, 1), missingByConversion: round(byConv, 1) };
  }
  const total = ln(after.conversions, before.conversions);
  const parts: { key: FactorKey; ln: number }[] = [];
  const useEligible = before.eligible !== null && after.eligible !== null && before.eligible > 0 && after.eligible > 0;
  if (useEligible) {
    parts.push({ key: 'elegibles', ln: ln(after.eligible!, before.eligible!) });
    parts.push({ key: 'cuota', ln: ln(after.impressions / after.eligible!, before.impressions / before.eligible!) });
  } else parts.push({ key: 'impresiones', ln: ln(after.impressions, before.impressions) });
  parts.push({ key: 'ctr', ln: ln(after.clicks / after.impressions, before.clicks / before.impressions) });
  parts.push({ key: 'cr', ln: ln(after.conversions / after.clicks, before.conversions / before.clicks) });
  // Ruido mínimo de Poisson en las tasas, además del que traiga quien llama (variación semanal).
  const poissonNoise: Partial<Record<FactorKey, number>> = {
    ctr: Math.sqrt(1 / after.clicks + 1 / before.clicks),
    cr: Math.sqrt(1 / after.conversions + 1 / before.conversions),
    impresiones: Math.sqrt(1 / after.impressions + 1 / before.impressions)
  };
  const factors = parts.map((p) => {
    const nz = Math.max(noise[p.key] ?? 0, poissonNoise[p.key] ?? 0);
    const significant = Math.abs(p.ln) > nz;
    return { key: p.key, ln: round(p.ln, 4), noise: round(nz, 4), significant, share: Math.abs(total) > 1e-9 ? round(p.ln / total, 3) : null };
  });
  const showPercent = before.conversions >= minConv;
  const order = [...factors].filter((f) => f.significant).sort((a, b) => Math.abs(b.ln) - Math.abs(a.ln)).map((f) => f.key);
  const cpc = before.cost > 0 && after.cost > 0 ? ln(after.cost / after.clicks, before.cost / before.clicks) : null;
  const cr = ln(after.conversions / after.clicks, before.conversions / before.clicks);
  return {
    mode: 'lmdi',
    kpi: 'conversiones',
    change: round(Math.exp(total) - 1, 4),
    factors: factors.map((f) => ({ ...f, share: showPercent && f.significant ? f.share : null })),
    showPercent,
    cpa: { change: cpc === null ? null : round(Math.exp(cpc - cr) - 1, 4), cpc: cpc === null ? null : round(cpc, 4), cr: round(cr, 4) },
    order,
    conclusive: order.length > 0
  };
}

/** Mezcla frente a tasa (4.3): ΔCR = Σ(peso₁ − peso₀)·CR₀ + Σ peso₀·(CR₁ − CR₀) + interacción. */
export function mixVsRate(groups: { key: string; before: { clicks: number; conversions: number }; after: { clicks: number; conversions: number } }[]): { mix: number; rate: number; interaction: number; total: number } | null {
  const c0 = groups.reduce((s, g) => s + g.before.clicks, 0);
  const c1 = groups.reduce((s, g) => s + g.after.clicks, 0);
  if (c0 <= 0 || c1 <= 0) return null;
  let mix = 0;
  let rate = 0;
  let inter = 0;
  for (const g of groups) {
    const w0 = g.before.clicks / c0;
    const w1 = g.after.clicks / c1;
    const r0 = g.before.clicks > 0 ? g.before.conversions / g.before.clicks : 0;
    const r1 = g.after.clicks > 0 ? g.after.conversions / g.after.clicks : r0;
    mix += (w1 - w0) * r0;
    rate += w0 * (r1 - r0);
    inter += (w1 - w0) * (r1 - r0);
  }
  return { mix: round(mix, 5), rate: round(rate, 5), interaction: round(inter, 5), total: round(mix + rate + inter, 5) };
}

/** Ruido semanal de un factor: desviación típica del logaritmo semana a semana, escalada a un periodo de `weeks` semanas. */
export function weeklyNoise(values: number[], weeks = 4): number {
  const logs = values.filter((v) => v > 0).map((v) => Math.log(v));
  if (logs.length < 4) return 0;
  const mu = logs.reduce((s, x) => s + x, 0) / logs.length;
  const sd = Math.sqrt(logs.reduce((s, x) => s + (x - mu) ** 2, 0) / (logs.length - 1));
  // Diferencia de dos medias de `weeks` semanas: √2 × sd ÷ √weeks.
  return (Math.SQRT2 * sd) / Math.sqrt(weeks);
}

// --- Deriva lenta (PRO-04) ---------------------------------------------------------------------------------------------

/**
 * CUSUM de dos lados con referencia fija: z = (x − μ₀)/σ₀ con μ₀ y σ₀ de las semanas de referencia; S⁺ = max(0, S⁺ + z − k),
 * S⁻ igual hacia abajo; alarma si alguno pasa de h. Además se exige que la media de las últimas 4 semanas se separe de μ₀
 * al menos `minRel` (un −2 % diario son −25 % en dos semanas: lo que un umbral diario no ve).
 */
export function cusumDrift(reference: number[], recent: number[], opts: { k?: number; h?: number; minRel?: number } = {}): { drift: 'sube' | 'baja' | null; relative: number | null; sPlus: number; sMinus: number } {
  const ref = reference.filter((x) => Number.isFinite(x));
  const rec = recent.filter((x) => Number.isFinite(x));
  if (ref.length < 4 || rec.length < 4) return { drift: null, relative: null, sPlus: 0, sMinus: 0 };
  const mu = ref.reduce((s, x) => s + x, 0) / ref.length;
  const sd = Math.sqrt(ref.reduce((s, x) => s + (x - mu) ** 2, 0) / (ref.length - 1)) || Math.abs(mu) * 0.05 || 1;
  const k = opts.k ?? 0.5;
  const h = opts.h ?? 4;
  let sp = 0;
  let sm = 0;
  for (const x of rec) {
    const z = (x - mu) / sd;
    sp = Math.max(0, sp + z - k);
    sm = Math.max(0, sm - z - k);
  }
  const last4 = rec.slice(-4);
  const m4 = last4.reduce((s, x) => s + x, 0) / last4.length;
  const relative = mu !== 0 ? round(m4 / mu - 1, 4) : null;
  const minRel = opts.minRel ?? 0.25;
  const drift = relative !== null && Math.abs(relative) >= minRel ? (sp >= h && relative > 0 ? 'sube' : sm >= h && relative < 0 ? 'baja' : null) : null;
  return { drift, relative, sPlus: round(sp, 2), sMinus: round(sm, 2) };
}

// --- Benchmark interno y referencia del sector (APR-04, APR-05) -------------------------------------------------------

/** Celda mínima: con una o dos cuentas no hay benchmark (5.3, decisión 22: uso interno). */
export const SECTOR_MIN_ACCOUNTS = 3;

export type AccountAgg = { accountKey: string; sector: string; campaignType: string; impressions: number; clicks: number; cost: number; conversions: number };
export type SectorCell = {
  sector: string;
  campaignType: string;
  nAccounts: number;
  medians: { cpc: number | null; ctr: number | null; cr: number | null; cpl: number | null };
  prior: { mu: number; m: number } | null;
};

/**
 * Agrupa por sector × tipo de campaña (las cifras ya vienen sin marca) y calcula medianas por cuenta y el punto de
 * partida Beta(m·μ, m·(1−μ)) de la tasa de conversión por bayes empírico (momentos entre cuentas). m no baja de 50
 * (regla 4 de 5.3) ni sube de 500. Las celdas con menos de 3 cuentas no se devuelven.
 */
export function sectorCells(aggs: AccountAgg[]): SectorCell[] {
  const cells = new Map<string, AccountAgg[]>();
  for (const a of aggs) {
    if (a.clicks <= 0) continue;
    const k = `${a.sector}|${a.campaignType}`;
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(a);
  }
  const out: SectorCell[] = [];
  for (const [k, list] of cells) {
    const accounts = new Map<string, AccountAgg>();
    for (const a of list) {
      const p = accounts.get(a.accountKey);
      accounts.set(a.accountKey, p ? { ...p, impressions: p.impressions + a.impressions, clicks: p.clicks + a.clicks, cost: p.cost + a.cost, conversions: p.conversions + a.conversions } : a);
    }
    const accs = [...accounts.values()];
    if (accs.length < SECTOR_MIN_ACCOUNTS) continue;
    const [sector, campaignType] = k.split('|');
    out.push({
      sector,
      campaignType,
      nAccounts: accs.length,
      medians: {
        cpc: median(accs.map((a) => a.cost / a.clicks)),
        ctr: median(accs.filter((a) => a.impressions > 0).map((a) => a.clicks / a.impressions)),
        cr: median(accs.map((a) => a.conversions / a.clicks)),
        cpl: median(accs.filter((a) => a.conversions > 0).map((a) => a.cost / a.conversions))
      },
      prior: betaPrior(accs.map((a) => ({ clicks: a.clicks, conversions: a.conversions })))
    });
  }
  return out;
}

/** Bayes empírico por momentos: μ ponderado; varianza entre cuentas menos la binomial → m. */
export function betaPrior(units: { clicks: number; conversions: number }[], mMin = 50, mMax = 500): { mu: number; m: number } | null {
  const u = units.filter((x) => x.clicks > 0);
  if (u.length < 2) return null;
  const n = u.reduce((s, x) => s + x.clicks, 0);
  const mu = u.reduce((s, x) => s + x.conversions, 0) / n;
  if (mu <= 0 || mu >= 1) return null;
  const rates = u.map((x) => x.conversions / x.clicks);
  const mean = rates.reduce((s, r) => s + r, 0) / rates.length;
  const varObs = rates.reduce((s, r) => s + (r - mean) ** 2, 0) / (rates.length - 1);
  const varBin = u.reduce((s, x) => s + (mu * (1 - mu)) / x.clicks, 0) / u.length;
  const between = varObs - varBin;
  const m = between > 0 ? (mu * (1 - mu)) / between - 1 : mMax;
  return { mu: round(mu, 5), m: Math.round(clamp(m, mMin, mMax)) };
}

/** Estimación encogida (m·μ + c) / (m + n): de la campaña a la cuenta, y de la cuenta al sector si la celda existe. */
export function shrinkRate(conversions: number, clicks: number, prior: { mu: number; m: number } | null): number | null {
  if (!prior) return clicks > 0 ? conversions / clicks : null;
  return (prior.m * prior.mu + conversions) / (prior.m + clicks);
}

/** Cadena jerárquica: sector (si hay celda) → cuenta → campaña. Devuelve la tasa encogida de la campaña y la de la cuenta. */
export function hierarchicalRate(campaign: { clicks: number; conversions: number }, account: { clicks: number; conversions: number }, sector: { mu: number; m: number } | null, accountM = 100): { account: number | null; campaign: number | null } {
  const acc = shrinkRate(account.conversions, account.clicks, sector);
  const camp = acc === null ? null : shrinkRate(campaign.conversions, campaign.clicks, { mu: acc, m: accountM });
  return { account: acc === null ? null : round(acc, 5), campaign: camp === null ? null : round(camp, 5) };
}

// --- Evaluación de propuestas aplicadas (APR-02) -----------------------------------------------------------------------

export type Window = { cost: number; conversions: number; clicks: number };
export type Expect = { metric: 'coste' | 'conversiones' | 'cpl'; low: number; high: number };
export type Verdict = 'funciono' | 'no_concluyente' | 'perjudico';
export type Evaluation = {
  verdict: Verdict;
  controlKind: 'experimento' | 'serie_control' | 'antes_despues';
  measured: { metric: Expect['metric']; change: number; low: number; high: number; conversionsChange: number; conversionsLow: number; conversionsHigh: number; predicted: { low: number; high: number } };
  note: string;
};

/**
 * Antes y después (mismas longitudes) de lo tocado, ajustado por un control si lo hay (diferencias en diferencias sobre
 * logaritmos). Rango al 90 % con varianza de Poisson en las conversiones (+0,5 con ceros). Veredicto:
 *  - «perjudicó»: las conversiones caen con todo el rango por debajo de −10 % y el CPL sube con todo su rango por encima
 *    de +10 % (es decir, se perdieron leads sin ahorrar en proporción);
 *  - «funcionó»: la métrica prometida se mueve en el sentido de la predicción con todo su rango y las conversiones no
 *    caen más de lo que la predicción aceptaba;
 *  - si no, «no concluyente» (con estos volúmenes, lo más frecuente, y se dice).
 */
export function evaluateOutcome(input: { before: Window; after: Window; control?: { before: Window; after: Window } | null; experiment?: boolean; expect: Expect | null }): Evaluation {
  const z = 1.645;
  const c = input.control && input.control.before.conversions + input.control.after.conversions > 0 && input.control.before.cost > 0 ? input.control : null;
  const lnr = (a: number, b: number) => Math.log((a + 0.5) / (b + 0.5));
  const convLn = lnr(input.after.conversions, input.before.conversions) - (c ? lnr(c.after.conversions, c.before.conversions) : 0);
  const convVar = 1 / (input.after.conversions + 0.5) + 1 / (input.before.conversions + 0.5) + (c ? 1 / (c.after.conversions + 0.5) + 1 / (c.before.conversions + 0.5) : 0);
  const costLn = Math.log(Math.max(input.after.cost, 0.01) / Math.max(input.before.cost, 0.01)) - (c ? Math.log(Math.max(c.after.cost, 0.01) / Math.max(c.before.cost, 0.01)) : 0);
  const cplLn = costLn - convLn;
  const se = Math.sqrt(convVar);
  const conv = { change: Math.exp(convLn) - 1, low: Math.exp(convLn - z * se) - 1, high: Math.exp(convLn + z * se) - 1 };
  const cpl = { change: Math.exp(cplLn) - 1, low: Math.exp(cplLn - z * se) - 1, high: Math.exp(cplLn + z * se) - 1 };
  // El coste casi no tiene ruido de muestreo frente a las conversiones: se le da un margen fijo del 5 %.
  const cost = { change: Math.exp(costLn) - 1, low: Math.exp(costLn) - 1 - 0.05, high: Math.exp(costLn) - 1 + 0.05 };
  const expect = input.expect ?? { metric: 'cpl' as const, low: -1, high: 0 };
  const target = expect.metric === 'coste' ? cost : expect.metric === 'conversiones' ? conv : cpl;
  const controlKind: Evaluation['controlKind'] = input.experiment ? 'experimento' : c ? 'serie_control' : 'antes_despues';
  let verdict: Verdict = 'no_concluyente';
  if (conv.high < -0.1 && cpl.low > 0.1) verdict = 'perjudico';
  else {
    const goingDown = expect.high <= 0;
    const moved = goingDown ? target.high < 0 : target.low > 0;
    const convTolerated = expect.metric === 'conversiones' ? true : conv.low > Math.min(-0.2, expect.metric === 'coste' ? expect.low : -0.2);
    if (moved && convTolerated) verdict = 'funciono';
  }
  const pct = (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)} %`;
  const note =
    verdict === 'no_concluyente'
      ? `No concluyente: ${expect.metric} ${pct(target.change)} (rango ${pct(target.low)} a ${pct(target.high)}); con este volumen no se puede separar del ruido.`
      : `${verdict === 'funciono' ? 'Funcionó' : 'Perjudicó'}: ${expect.metric} ${pct(target.change)} (rango ${pct(target.low)} a ${pct(target.high)}); conversiones ${pct(conv.change)}.`;
  return {
    verdict,
    controlKind,
    measured: { metric: expect.metric, change: round(target.change, 4), low: round(target.low, 4), high: round(target.high, 4), conversionsChange: round(conv.change, 4), conversionsLow: round(conv.low, 4), conversionsHigh: round(conv.high, 4), predicted: { low: expect.low, high: expect.high } },
    note: `${note} Control: ${controlKind === 'experimento' ? 'la mitad sin tocar del experimento' : controlKind === 'serie_control' ? 'las campañas no tocadas de la cuenta' : 'ninguno (antes y después)'}.`
  };
}

/** Memoria de resultados medidos por tipo de acción (6.2 paso 6), con caducidad: nunca reflexiones en prosa. */
export function learningMemory(outcomes: { actionKey: string; verdict: string | null; evaluatedAt: Date | null }[], now: Date, maxAgeDays = 365): Map<string, { funciono: number; no_concluyente: number; perjudico: number; total: number }> {
  const out = new Map<string, { funciono: number; no_concluyente: number; perjudico: number; total: number }>();
  for (const o of outcomes) {
    if (!o.verdict || !o.evaluatedAt || now.getTime() - o.evaluatedAt.getTime() > maxAgeDays * 86_400_000) continue;
    const m = out.get(o.actionKey) ?? { funciono: 0, no_concluyente: 0, perjudico: 0, total: 0 };
    if (o.verdict === 'funciono' || o.verdict === 'no_concluyente' || o.verdict === 'perjudico') m[o.verdict]++;
    m.total++;
    out.set(o.actionKey, m);
  }
  return out;
}

// --- Experimentos dentro de una cuenta (APR-03) ------------------------------------------------------------------------

/** Reparto al azar reproducible (semilla) en dos mitades: tratada y control. Mínimo 4 entidades. */
export function splitHalves(entities: string[], seed: string): { treated: string[]; control: string[] } | null {
  const uniq = [...new Set(entities)].sort();
  if (uniq.length < 4) return null;
  const keyed = uniq.map((e) => ({ e, k: createHash('sha256').update(`${seed}|${e}`).digest('hex') })).sort((a, b) => a.k.localeCompare(b.k));
  const half = Math.floor(keyed.length / 2);
  return { treated: keyed.slice(0, half).map((x) => x.e), control: keyed.slice(half).map((x) => x.e) };
}

// --- Estacionalidad propia (ESC-05) -----------------------------------------------------------------------------------

/** Índice mensual con el histórico propio: media diaria de cada mes del año ÷ media diaria global (meses con ≥ 20 días). */
export function seasonalIndex(daily: { day: string; value: number }[]): { month: number; index: number; years: number }[] {
  const byYm = new Map<string, { sum: number; days: number }>();
  for (const d of daily) {
    const ym = d.day.slice(0, 7);
    const p = byYm.get(ym) ?? { sum: 0, days: 0 };
    p.sum += d.value;
    p.days++;
    byYm.set(ym, p);
  }
  const full = [...byYm].filter(([, v]) => v.days >= 20).map(([ym, v]) => ({ month: Number(ym.slice(5, 7)), avg: v.sum / v.days }));
  if (full.length < 6) return [];
  const overall = full.reduce((s, x) => s + x.avg, 0) / full.length;
  if (overall <= 0) return [];
  const out: { month: number; index: number; years: number }[] = [];
  for (let mth = 1; mth <= 12; mth++) {
    const xs = full.filter((x) => x.month === mth);
    if (xs.length) out.push({ month: mth, index: round(xs.reduce((s, x) => s + x.avg, 0) / xs.length / overall, 2), years: xs.length });
  }
  return out;
}
