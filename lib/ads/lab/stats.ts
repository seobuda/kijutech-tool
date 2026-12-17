// ADS-17-LAB · estadística mínima del laboratorio. Puro y sin dependencias (lo usan las pruebas y el servidor).
//  - Comparación de tasas de Poisson (leads por semana, conversiones por euro o por impresión) y de proporciones.
//  - Tamaño mínimo por brazo con confianza del 95 % (bilateral) y potencia del 80 %.
//  - Generador pseudoaleatorio con semilla (simulaciones reproducibles; nunca datos reales).

export const Z_ALPHA = 1.959964; // 95 % bilateral
export const Z_POWER = 0.841621; // 80 % de potencia

/** Función de distribución normal estándar (aproximación de Abramowitz y Stegun 7.1.26, error < 1,5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

export function twoSidedP(z: number): number {
  return Math.max(0, Math.min(1, 2 * (1 - normalCdf(Math.abs(z)))));
}

/** Resultado de comparar la prueba (B) con el control (A). `relative` = (B − A) / A. */
export type Comparison = { rateA: number | null; rateB: number | null; relative: number | null; z: number | null; p: number | null };

const EMPTY: Comparison = { rateA: null, rateB: null, relative: null, z: null, p: null };
const finite = (...v: number[]) => v.every((x) => Number.isFinite(x));

/** Tasas de Poisson con exposición (semanas, euros, impresiones). Aproximación normal de la diferencia. */
export function comparePoissonRates(xA: number, expA: number, xB: number, expB: number): Comparison {
  if (!finite(xA, expA, xB, expB) || expA <= 0 || expB <= 0 || xA < 0 || xB < 0) return EMPTY;
  const rateA = xA / expA;
  const rateB = xB / expB;
  const variance = xA / (expA * expA) + xB / (expB * expB);
  const relative = rateA > 0 ? (rateB - rateA) / rateA : null;
  if (variance <= 0) return { rateA, rateB, relative, z: null, p: null };
  const z = (rateB - rateA) / Math.sqrt(variance);
  return { rateA, rateB, relative, z, p: twoSidedP(z) };
}

/** Dos proporciones (conversiones sobre impresiones) con varianza agrupada. */
export function compareProportions(xA: number, nA: number, xB: number, nB: number): Comparison {
  if (!finite(xA, nA, xB, nB) || nA <= 0 || nB <= 0 || xA < 0 || xB < 0 || xA > nA || xB > nB) return EMPTY;
  const rateA = xA / nA;
  const rateB = xB / nB;
  const pooled = (xA + xB) / (nA + nB);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
  const relative = rateA > 0 ? (rateB - rateA) / rateA : null;
  if (!(se > 0)) return { rateA, rateB, relative, z: null, p: null };
  const z = (rateB - rateA) / se;
  return { rateA, rateB, relative, z, p: twoSidedP(z) };
}

/**
 * Unidades de exposición por brazo (p. ej. semanas) para detectar un cambio relativo `effect` en una tasa de Poisson
 * `base` por unidad, con los dos brazos del mismo tamaño. null si no tiene sentido (base ≤ 0, efecto 0 o ≤ −100 %).
 */
export function poissonUnitsPerArm(base: number, effect: number): number | null {
  if (!finite(base, effect) || base <= 0 || effect === 0 || effect <= -1) return null;
  const l2 = base * (1 + effect);
  const n = ((Z_ALPHA + Z_POWER) ** 2 * (base + l2)) / (base - l2) ** 2;
  return Math.ceil(n);
}

/**
 * Semanas de un experimento con reparto de tráfico (`split` = parte de la prueba, 0-1) para detectar `effect` en
 * `base` conversiones por semana de toda la campaña. Las tasas se comparan normalizadas por su parte de tráfico.
 */
export function splitPoissonWeeks(base: number, effect: number, split: number): number | null {
  if (!finite(base, effect, split) || base <= 0 || effect === 0 || effect <= -1 || split <= 0 || split >= 1) return null;
  const varPerWeek = base / (1 - split) + (base * (1 + effect)) / split;
  return Math.ceil(((Z_ALPHA + Z_POWER) ** 2 * varPerWeek) / (base * effect) ** 2);
}

/** Observaciones por brazo (impresiones) para detectar un cambio relativo `effect` en una proporción `p1`. */
export function proportionUnitsPerArm(p1: number, effect: number): number | null {
  if (!finite(p1, effect) || p1 <= 0 || p1 >= 1 || effect === 0) return null;
  const p2 = p1 * (1 + effect);
  if (p2 <= 0 || p2 >= 1) return null;
  const pBar = (p1 + p2) / 2;
  const num = Z_ALPHA * Math.sqrt(2 * pBar * (1 - pBar)) + Z_POWER * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  return Math.ceil(num ** 2 / (p1 - p2) ** 2);
}

// --- Pseudoaleatorio con semilla (FNV-1a + mulberry32) ----------------------------------------------------------------

export function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  let a = h || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rnd: () => number): number {
  const u = Math.max(rnd(), 1e-12);
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Muestra de Poisson (Knuth para λ < 50; normal redondeada por encima). */
export function poissonSample(lambda: number, rnd: () => number): number {
  if (!(lambda > 0)) return 0;
  if (lambda < 50) {
    const limit = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= rnd();
    } while (p > limit);
    return k - 1;
  }
  return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * gaussian(rnd)));
}

/** Muestra binomial aproximada (Poisson con p pequeña; normal si n·p·(1 − p) es grande). Nunca pasa de n. */
export function binomialSample(n: number, p: number, rnd: () => number): number {
  if (!(n > 0) || !(p > 0)) return 0;
  if (p >= 1) return n;
  const mean = n * p;
  const variance = mean * (1 - p);
  const x = variance > 50 ? Math.round(mean + Math.sqrt(variance) * gaussian(rnd)) : poissonSample(mean, rnd);
  return Math.max(0, Math.min(n, x));
}
