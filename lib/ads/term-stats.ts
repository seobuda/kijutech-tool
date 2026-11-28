// Módulo Google Ads · regla estadística del lote de términos (paso 4; investigación 5.2 y 5.3 v3; diseño §14.6). Puro:
// sin base de datos ni red. Es la traducción de docs/ads/investigacion/calc_v3.py (mismas fórmulas y mismo cálculo exacto
// por programación dinámica), para que la pantalla y las pruebas den las mismas cifras que la investigación.
//
//  - Punto de partida Beta(m·μ, m·(1−μ)); tras c conversiones en n clics, Beta(m·μ + c, m·(1−μ) + n − c).
//  - Tasa objetivo CR* = CPC / CPL máximo. «Malo con margen»: P(CR < CR*/1,5) = P(CPA real > 1,5 × CPL máximo).
//  - Negativa exacta solo si: (1) P(malo con margen) > umbral (0,9); (2) gasto de su vida ≥ 2 × CPL máximo; (3) la
//    pérdida esperada de seguir 4 semanas supera la de cortar 26 (horizonte asimétrico a propósito).
//  - Simulación previa por cuenta (regla 5): qué parte de los términos que convierten JUSTO en objetivo negativizaría en un
//    año de miradas semanales; tope 10 %; si no cabe, el umbral sube (0,95; 0,975; 0,99) y, si ni así, no se usa.

// --- Beta regularizada (fracción continua de Lentz) ---------------------------------------------------------------------

function lgamma(x: number): number {
  // Lanczos (g = 7, n = 9): error < 1e-13 para x > 0.
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 500;
  const EPS = 3e-14;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const de = d * c;
    h *= de;
    if (Math.abs(de - 1) < EPS) break;
  }
  return h;
}

/** Función beta regularizada I_x(a, b) = P(X ≤ x) con X ~ Beta(a, b). */
export function betai(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

// --- La regla -----------------------------------------------------------------------------------------------------------

export const STAT_DEFAULTS = { m: 50, margin: 1.5, minSpendX: 2, threshold: 0.9, watchBelow: 0.3, priorFloor: 0.8, priorMinTerms: 200, fpCap: 0.1 } as const;
export const THRESHOLD_STEPS = [0.9, 0.95, 0.975, 0.99];

export type Prior = { mu: number; m: number };

const post = (p: Prior, n: number, c: number) => ({ a: p.m * p.mu + c, b: p.m * (1 - p.mu) + Math.max(0, n - c) });
const clamp01 = (v: number) => Math.min(0.999, Math.max(0.0001, v));

/** P(el término cumple el objetivo) = P(CR ≥ CR*). */
export function pMeets(p: Prior, n: number, c: number, crTarget: number): number {
  const { a, b } = post(p, n, c);
  return 1 - betai(a, b, clamp01(crTarget));
}

/** P(CPA real > margen × CPL máximo) = P(CR < CR* ÷ margen). */
export function pBadMargin(p: Prior, n: number, c: number, crTarget: number, margin: number = STAT_DEFAULTS.margin): number {
  const { a, b } = post(p, n, c);
  return betai(a, b, clamp01(crTarget / margin));
}

/** Pérdidas esperadas por clic (lead valorado al CPL máximo): `under` si se sigue (clics que no valen lo que cuestan) y `over` si se corta (valor neto que se pierde). */
export function expectedLosses(p: Prior, n: number, c: number, crTarget: number, cpl: number): { under: number; over: number } {
  const { a, b } = post(p, n, c);
  const crt = clamp01(crTarget);
  const mean = a / (a + b);
  const i0 = betai(a, b, crt);
  const i1 = betai(a + 1, b, crt);
  return { under: cpl * (crt * i0 - mean * i1), over: cpl * (mean * (1 - i1) - crt * (1 - i0)) };
}

export type StatParams = { prior: Prior; cpl: number; threshold: number; margin?: number; minSpendX?: number };

/** ¿Se propone la negativa? Sobre el total del término en su vida (n clics, c conversiones, gasto con su CPC). */
export function statNegative(sp: StatParams, n: number, c: number, cpc: number): boolean {
  if (!(cpc > 0) || !(sp.cpl > 0) || n <= 0) return false;
  if (n * cpc < (sp.minSpendX ?? STAT_DEFAULTS.minSpendX) * sp.cpl) return false;
  const crt = cpc / sp.cpl;
  if (pBadMargin(sp.prior, n, c, crt, sp.margin) <= sp.threshold) return false;
  const { under, over } = expectedLosses(sp.prior, n, c, crt, sp.cpl);
  // Seguir 4 semanas frente a cortar 26 (los clics por semana se cancelan a ambos lados).
  return 4 * under > 26 * over;
}

export type StatVerdict = {
  action: 'negativa' | 'vigilar' | 'nada';
  pMeets: number;
  pBad: number;
  crTarget: number;
  spendX: number;
  /** Escalera de gasto: cuántas veces el CPL máximo hace falta con 0, 1, 2 y 3 conversiones (null = más de 40 ×). */
  ladder: (number | null)[];
};

/** Veredicto completo de un término (para la pantalla y el lote). */
export function statVerdict(sp: StatParams, n: number, c: number, cost: number, withLadder = true): StatVerdict | null {
  if (n <= 0 || !(sp.cpl > 0) || !(cost > 0)) return null;
  const cpc = cost / n;
  const crt = cpc / sp.cpl;
  const neg = statNegative(sp, n, c, cpc);
  const pm = pMeets(sp.prior, n, c, crt);
  return {
    action: neg ? 'negativa' : pm < STAT_DEFAULTS.watchBelow ? 'vigilar' : 'nada',
    pMeets: round4(pm),
    pBad: round4(pBadMargin(sp.prior, n, c, crt, sp.margin)),
    crTarget: round4(crt),
    spendX: Math.round(((n * cpc) / sp.cpl) * 10) / 10,
    ladder: withLadder ? spendLadder(sp, cpc) : []
  };
}

/** Gasto (en veces el CPL máximo) a partir del cual la regla corta con 0, 1, 2 y 3 conversiones. */
export function spendLadder(sp: StatParams, cpc: number, maxX = 40): (number | null)[] {
  const out: (number | null)[] = [];
  const maxN = Math.ceil((maxX * sp.cpl) / cpc);
  const step = Math.max(1, Math.floor(maxN / 2000));
  for (let c = 0; c <= 3; c++) {
    let found: number | null = null;
    for (let n = Math.max(c, 1); n <= maxN; n += step) {
      if (statNegative(sp, n, c, cpc)) {
        found = Math.round(((n * cpc) / sp.cpl) * 10) / 10;
        break;
      }
    }
    out.push(found);
  }
  return out;
}

const round4 = (v: number) => Math.round(v * 10_000) / 10_000;

// --- Punto de partida relativo al objetivo (auditoría I4) ---------------------------------------------------------------

/**
 * ρ de la cuenta: CPL máximo / CPA de sus términos (sin marca, sin protegidos a mano y sin PMax) en 90 días. El punto de
 * partida de un término es μ = ρ × CR*_término: así un término con CPC alto no parte de la mitad de su objetivo (mezclar
 * la tasa de la cuenta con el CR* de cada término negativizaba de más). En esta versión ρ nunca baja de 0,8 (regla 4 de
 * 5.3: el suelo del 80 % se mantiene mientras no haya 200 términos NUEVOS con datos, que no se cuentan todavía) y no sube
 * de 3. m = 50 (con 20 la regla negativiza el 16 % de los términos buenos).
 */
export function accountRho(pool: { cost: number; conversions: number }[], cpl: number): { rho: number; estimated: number | null; floored: boolean; terms: number } {
  const cost = pool.reduce((s, x) => s + x.cost, 0);
  const conv = pool.reduce((s, x) => s + x.conversions, 0);
  const est = conv > 0 && cost > 0 ? cpl / (cost / conv) : null;
  let rho = est ?? STAT_DEFAULTS.priorFloor;
  let floored = false;
  if (rho < STAT_DEFAULTS.priorFloor) {
    rho = STAT_DEFAULTS.priorFloor;
    floored = true;
  }
  return { rho: Math.min(3, rho), estimated: est === null ? null : round4(est), floored, terms: pool.length };
}

/** Punto de partida de un término con su tasa objetivo. */
export function termPrior(rho: number, crTargetTerm: number): Prior {
  return { mu: Math.min(0.9, Math.max(0.0005, rho * crTargetTerm)), m: STAT_DEFAULTS.m };
}

/** Parámetros de la regla para un término (su CPC fija su CR* y su punto de partida). */
export function paramsFor(rho: number, cpl: number, threshold: number, cpc: number): StatParams {
  return { prior: termPrior(rho, cpc / cpl), cpl, threshold };
}

/** Veredicto de un término con el ρ de la cuenta. */
export function termVerdict(rho: number, cpl: number, threshold: number, n: number, c: number, cost: number, withLadder = false): StatVerdict | null {
  if (n <= 0 || !(cost > 0) || !(cpl > 0)) return null;
  return statVerdict(paramsFor(rho, cpl, threshold, cost / n), n, c, cost, withLadder);
}

// --- Simulación exacta con miradas semanales (regla 5) ------------------------------------------------------------------

function binomPmf(n: number, p: number): number[] {
  const out: number[] = [];
  let lc = 0; // log C(n, k)
  for (let k = 0; k <= n; k++) {
    if (k > 0) lc += Math.log(n - k + 1) - Math.log(k);
    out.push(p <= 0 ? (k === 0 ? 1 : 0) : p >= 1 ? (k === n ? 1 : 0) : Math.exp(lc + k * Math.log(p) + (n - k) * Math.log(1 - p)));
  }
  return out;
}

/**
 * Probabilidad exacta de que la regla negativice, en `weeks` miradas semanales, un término con tasa real `trueCr` y
 * `clicksPerWeek` clics por semana (el mismo cálculo que `run` de calc_v3.py). Devuelve también el gasto mediano al cortar.
 */
export function simulateCut(sp: StatParams, trueCr: number, clicksPerWeek: number, cpc: number, weeks = 52): { probability: number; medianSpend: number | null } {
  const cw = Math.max(1, Math.min(60, Math.round(clicksPerWeek)));
  const pmf = binomPmf(cw, trueCr);
  let state = new Map<number, number>([[0, 1]]);
  const cutByWeek: number[] = [];
  const cache = new Map<string, boolean>();
  for (let w = 1; w <= weeks; w++) {
    const next = new Map<number, number>();
    for (const [c, pr] of state) {
      for (let k = 0; k < pmf.length; k++) {
        const pk = pmf[k];
        if (pk < 1e-15) continue;
        next.set(c + k, (next.get(c + k) ?? 0) + pr * pk);
      }
    }
    const n = w * cw;
    let cut = 0;
    for (const [c, pr] of [...next]) {
      const key = `${n}|${c}`;
      let r = cache.get(key);
      if (r === undefined) {
        r = statNegative(sp, n, c, cpc);
        cache.set(key, r);
      }
      if (r) {
        cut += pr;
        next.delete(c);
      }
    }
    cutByWeek.push(cut);
    state = next;
  }
  const total = cutByWeek.reduce((s, x) => s + x, 0);
  let median: number | null = null;
  if (total > 0) {
    let acc = 0;
    for (let i = 0; i < cutByWeek.length; i++) {
      acc += cutByWeek[i];
      if (acc >= total / 2) {
        median = Math.round((i + 1) * cw * cpc);
        break;
      }
    }
  }
  return { probability: total, medianSpend: median };
}


export type Calibration = {
  ok: boolean;
  enabled: boolean;
  reason: string | null;
  cpl: number | null;
  cplSource: 'acordado' | 'provisional' | 'linea_base' | null;
  rho: { rho: number; estimated: number | null; floored: boolean; terms: number } | null;
  cpcs: number[];
  clicksPerWeek: number[];
  tried: { threshold: number; falsePositive: number }[];
  threshold: number | null;
  falsePositive: number | null;
  replay: { looks: number; proposed: number; laterConverted: number; examples: string[] } | null;
  historyDays: number;
};

/** Percentil (0-1) de una lista de números. */
export function percentile(values: number[], q: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))));
  return s[i];
}

const P3 = [0.25, 0.5, 0.75];

/**
 * Simulación previa de la cuenta (regla 5 de 5.3): con su CPL máximo, su ρ, y los percentiles 25, 50 y 75 de los CPC y de
 * los clics por semana de sus términos, qué parte de los términos que convierten JUSTO en objetivo negativiza en un año de
 * miradas semanales (el peor de las combinaciones). Elige el primer umbral de THRESHOLD_STEPS que deja esa parte en el
 * tope (10 %); si ninguno, la estadística no se usa en la cuenta.
 */
export function calibrate(input: { cpl: number | null; cplSource: Calibration['cplSource']; pool: { cost: number; clicks: number; conversions: number }[]; termCpcs: number[]; weeklyClicks: number[]; historyDays: number; minHistoryDays?: number }): Calibration {
  const base: Calibration = { ok: false, enabled: false, reason: null, cpl: input.cpl, cplSource: input.cplSource, rho: null, cpcs: [], clicksPerWeek: [], tried: [], threshold: null, falsePositive: null, replay: null, historyDays: input.historyDays };
  const minDays = input.minHistoryDays ?? 60;
  if (!input.cpl || input.cpl <= 0) return { ...base, reason: 'sin CPL máximo (ni objetivo ni 15 conversiones en 90 días para la línea base)' };
  const cpcsAll = input.termCpcs.filter((x) => x > 0);
  if (!cpcsAll.length) return { ...base, reason: 'sin clics con coste para calcular el CPC' };
  if (input.historyDays < minDays) return { ...base, reason: `solo ${input.historyDays} días de términos guardados (hacen falta ${minDays} para simular)` };
  const rho = accountRho(input.pool, input.cpl);
  const cpcs = [...new Set(P3.map((q) => Math.round(percentile(cpcsAll, q) * 100) / 100))].filter((x) => x > 0 && x / input.cpl! < 0.9);
  if (!cpcs.length) return { ...base, rho, reason: 'el CPC es casi tan alto como el CPL máximo: la regla no tiene sentido' };
  const levels = input.weeklyClicks.filter((x) => x > 0);
  const cws = levels.length ? [...new Set(P3.map((q) => Math.max(1, Math.round(percentile(levels, q)))))] : [5];
  const tried: Calibration['tried'] = [];
  for (const threshold of THRESHOLD_STEPS) {
    let fp = 0;
    for (const cpc of cpcs) for (const cw of cws) fp = Math.max(fp, simulateCut(paramsFor(rho.rho, input.cpl, threshold, cpc), cpc / input.cpl, cw, cpc).probability);
    tried.push({ threshold, falsePositive: round4(fp) });
    if (fp <= STAT_DEFAULTS.fpCap) return { ...base, ok: true, enabled: true, rho, cpcs, clicksPerWeek: cws, tried, threshold, falsePositive: round4(fp) };
  }
  return { ...base, ok: true, enabled: false, rho, cpcs, clicksPerWeek: cws, tried, reason: `ni con umbral 0,99 cabe en el tope del ${Math.round(STAT_DEFAULTS.fpCap * 100)} % de términos buenos negativizados` };
}

/**
 * Reproduce el histórico con miradas semanales (indicativo: con 90 días dice poco): qué términos habría propuesto la regla
 * (la primera vez que cumple) y cuántos de esos convirtieron después. `weeks`: total acumulado al final de cada semana.
 */
export function replayHistory(rho: number, cpl: number, threshold: number, terms: { term: string; weeks: { n: number; c: number; cost: number }[]; convertedAfter: (week: number) => boolean }[]): { looks: number; proposed: number; laterConverted: number; examples: string[] } {
  let proposed = 0;
  let later = 0;
  const examples: string[] = [];
  let looks = 0;
  for (const t of terms) {
    looks = Math.max(looks, t.weeks.length);
    for (let w = 0; w < t.weeks.length; w++) {
      const x = t.weeks[w];
      if (x.n <= 0 || x.cost <= 0) continue;
      const cpc = x.cost / x.n;
      if (statNegative(paramsFor(rho, cpl, threshold, cpc), x.n, x.c, cpc)) {
        proposed++;
        if (t.convertedAfter(w)) {
          later++;
          if (examples.length < 5) examples.push(t.term);
        }
        break;
      }
    }
  }
  return { looks, proposed, laterConverted: later, examples };
}
