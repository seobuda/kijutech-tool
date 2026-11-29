// Módulo Google Ads · cuota de impresiones y «profesor de subasta» (lote 5A, 29 nov 2026; docs/ads/REVISION-FABLE-29NOV.md
// D5, G1 y D12). PURO: sin red ni base de datos.
//
// D5 · La cuota se agregaba mal y de dos maneras: ponderada por las impresiones CONSEGUIDAS (planificación) y como media
// simple de los días (guion de revisión). Las dos infravaloran la pérdida: los días en que más se pierde por presupuesto son
// los de menos impresiones. La cuota es una fracción de las impresiones ELEGIBLES (impresiones ÷ cuota), así que se pondera
// por las elegibles. Mejor aún: la cifra que enseña Google Ads para la ventana entera (consulta `campaign_share_window`,
// tabla `ads_campaign_share`); sumar días nunca la reproduce.
// Google entrega «menos del 10 %» como 0,0999 y «más del 90 %» como 0,9001: esos días no sirven para calcular las elegibles
// (saldrían infladas) y se excluyen; si lo que queda no cubre el 80 % de las impresiones de la ventana, no hay cifra.
//
// G1 · El profesor de subasta traduce la cuota a lo que Eury ve («de cada 100 búsquedas en las que podías salir, saliste en
// 62…»), compara la tendencia con la propia línea base de la campaña (nunca un umbral absoluto) y recorre un árbol de
// decisión escrito: presupuesto, competencia, calidad o mercado. Cada recomendación dice qué hacer, cuánto costaría y con qué
// confianza. Sin IA: es aritmética y reglas fijas.
//
// D12 · Con solo el histórico semanal no se enseñan escenarios con cifra de leads (la pendiente mide la temporada, no el
// presupuesto). En su lugar, la cota del oficio: lo que se pierde por presupuesto es lo máximo que se puede recuperar.
import { addDays } from '@/lib/ads/rules';

// --- Valores especiales de Google -----------------------------------------------------------------------------------------

/** «Menos del 10 %» y «más del 90 %» tal y como los entrega la API [según la investigación; comprobar con la primera respuesta real]. */
export const SHARE_FLOOR = 0.0999;
export const SHARE_CEIL = 0.9001;
const near = (v: number, ref: number) => Math.abs(v - ref) < 5e-5;
export const isShareFloor = (v: number | null | undefined): boolean => typeof v === 'number' && near(v, SHARE_FLOOR);
export const isShareCeil = (v: number | null | undefined): boolean => typeof v === 'number' && near(v, SHARE_CEIL);

/**
 * Cuota de impresiones que sirve para calcular elegibles (impresiones ÷ cuota): null si falta, si no es una fracción válida o
 * si es «menos del 10 %» (≤ 0,1: el 0,0999 de Google; dividir por él infla las elegibles). Mejora D6/D5: es el filtro que
 * pedía Fable para `budgetLostShare7`.
 */
export function usableShare(v: number | null | undefined): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0.1 || v > 1) return null;
  return v;
}

const pctInt = (v: number) => Math.round(v * 100);

/** Una cuota en palabras: «62 %», «menos del 10 %», «más del 90 %» o «Google no la da para esta campaña». */
export function formatShare(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'Google no la da para esta campaña';
  if (isShareFloor(v)) return 'menos del 10 %';
  if (isShareCeil(v)) return 'más del 90 %';
  return `${pctInt(Math.max(0, Math.min(1, v)))} %`;
}

/**
 * Una fracción como «1 de cada N» o «N de cada 10», para quien no maneja porcentajes: 0,34 → «1 de cada 3», 0,5 → «1 de cada
 * 2», 0,7 → «7 de cada 10», 0,04 → «menos de 1 de cada 10». Busca el «1 de cada N» (N de 2 a 10) más cercano si queda a menos
 * de un 12 % de error relativo; si no, redondea a décimas.
 */
export function fractionPhrase(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return 'ninguna';
  if (v >= 0.95) return 'casi todas';
  if (v < 0.075) return 'menos de 1 de cada 10';
  let best: { n: number; err: number } | null = null;
  for (let n = 2; n <= 10; n++) {
    const err = Math.abs(v - 1 / n) / v;
    if (!best || err < best.err) best = { n, err };
  }
  if (best && best.err <= 0.12) return `1 de cada ${best.n}`;
  return `${Math.max(1, Math.min(9, Math.round(v * 10)))} de cada 10`;
}

/** U10: «deja de salir en 1 de cada 3 búsquedas porque se le acaba el presupuesto del día» (en vez de «pierde 34 % de cuota»). */
export function budgetLostPhrase(v: number): string {
  return isShareCeil(v) ? 'deja de salir en casi todas las búsquedas porque se le acaba el presupuesto del día' : `deja de salir en ${fractionPhrase(v)} búsquedas porque se le acaba el presupuesto del día`;
}
/** La misma frase para el ranking: «otro anunciante queda por delante en 1 de cada 4 búsquedas». */
export function rankLostPhrase(v: number): string {
  return `queda por detrás de otro anunciante en ${fractionPhrase(v)} búsquedas en las que podía salir`;
}

// --- Agregación (D5) --------------------------------------------------------------------------------------------------------

/** Un día de una campaña con sus cuotas (null = Google no la dio ese día). */
export type ShareDayRow = { campaignNativeId?: string; day: string; impressions: number; clicks?: number; cost?: number; is: number | null; budgetLost: number | null; rankLost?: number | null; top?: number | null };

/** Cuota de una ventana. `source`: «google» = la cifra de Google para la ventana entera; «dias» = agregada de los días. */
export type ShareWindow = {
  is: number | null;
  budgetLost: number | null;
  rankLost: number | null;
  top: number | null;
  absTop?: number | null;
  exact?: number | null;
  clickShare?: number | null;
  impressions: number;
  /** Impresiones elegibles estimadas (impresiones ÷ cuota). null si la cuota es «menos del 10 %» o no hay. */
  eligible: number | null;
  source: 'google' | 'dias';
  from: string;
  to: string;
  /** Solo «dias»: parte de las impresiones de la ventana con una cuota utilizable. */
  coverage?: number;
};

/** Cobertura mínima de impresiones con cuota utilizable para dar una cifra a partir de los días. */
export const MIN_SHARE_COVERAGE = 0.8;

/**
 * Cuota de una ventana a partir de los días, ponderada por las impresiones ELEGIBLES (D5). Los días sin cuota o con
 * «menos del 10 %» no entran; si lo que entra no llega al 80 % de las impresiones de la ventana, devuelve null («sin cifra»,
 * no cero). Las pérdidas y la parte superior también se ponderan por las elegibles (son fracciones de ellas).
 */
export function windowShare(rows: ShareDayRow[], from: string, to: string, minCoverage = MIN_SHARE_COVERAGE): ShareWindow | null {
  let impAll = 0;
  let impUsed = 0;
  let elig = 0;
  let bl = 0;
  let blW = 0;
  let rl = 0;
  let rlW = 0;
  let top = 0;
  let topW = 0;
  for (const r of rows) {
    if (r.day < from || r.day > to || !(r.impressions > 0)) continue;
    impAll += r.impressions;
    const s = usableShare(r.is);
    if (s === null) continue;
    const e = r.impressions / s;
    impUsed += r.impressions;
    elig += e;
    if (typeof r.budgetLost === 'number' && r.budgetLost >= 0 && r.budgetLost <= 1) {
      bl += r.budgetLost * e;
      blW += e;
    }
    if (typeof r.rankLost === 'number' && r.rankLost >= 0 && r.rankLost <= 1) {
      rl += r.rankLost * e;
      rlW += e;
    }
    if (typeof r.top === 'number' && r.top >= 0 && r.top <= 1) {
      top += r.top * e;
      topW += e;
    }
  }
  if (impAll <= 0 || elig <= 0) return null;
  const coverage = impUsed / impAll;
  if (coverage < minCoverage) return null;
  return {
    is: impUsed / elig,
    budgetLost: blW > 0 ? bl / blW : null,
    rankLost: rlW > 0 ? rl / rlW : null,
    top: topW > 0 ? top / topW : null,
    impressions: impAll,
    eligible: elig / coverage,
    source: 'dias',
    from,
    to,
    coverage
  };
}

/** Fila de `ads_campaign_share` ya convertida a números. */
export type ShareSnapshot = { campaignNativeId: string; snapshotDay: string; windowDays: number; from: string; to: string; impressions: number; clicks: number; is: number | null; budgetLost: number | null; rankLost: number | null; top: number | null; absTop: number | null; exact: number | null; clickShare: number | null };

/** La foto de Google como ventana (elegibles solo si la cuota es una cifra, no «menos del 10 %»). */
export function snapshotWindow(s: ShareSnapshot): ShareWindow {
  const u = usableShare(s.is);
  return { is: s.is, budgetLost: s.budgetLost, rankLost: s.rankLost, top: s.top, absTop: s.absTop, exact: s.exact, clickShare: s.clickShare, impressions: s.impressions, eligible: u !== null ? s.impressions / u : null, source: 'google', from: s.from, to: s.to };
}

/**
 * La mejor cuota de una campaña para una ventana: la foto de Google si es reciente (su ventana acaba como mucho 3 días antes
 * de `to`), si no, la agregada de los días. null si no hay ninguna.
 */
export function bestShare(snapshot: ShareSnapshot | null | undefined, days: ShareDayRow[], from: string, to: string): ShareWindow | null {
  // Una foto sin cuota (Google no la dio para la ventana) no tapa lo que sí digan los días (revisor).
  if (snapshot && snapshot.to >= addDays(to, -3) && snapshot.is !== null) return snapshotWindow(snapshot);
  return windowShare(days, from, to);
}

/** Cuota de varias campañas juntas (la de la cuenta): ponderada por sus elegibles. Las que no tienen elegibles no entran. */
export function combineShares(list: ShareWindow[]): { is: number | null; budgetLost: number | null; rankLost: number | null; eligible: number; impressions: number; campaigns: number } | null {
  const ok = list.filter((w) => w.eligible !== null && w.eligible > 0 && w.is !== null);
  if (!ok.length) return null;
  const elig = ok.reduce((s, w) => s + w.eligible!, 0);
  const imp = ok.reduce((s, w) => s + w.impressions, 0);
  const wavg = (f: (w: ShareWindow) => number | null) => {
    const xs = ok.filter((w) => f(w) !== null);
    const e = xs.reduce((s, w) => s + w.eligible!, 0);
    return e > 0 ? xs.reduce((s, w) => s + f(w)! * w.eligible!, 0) / e : null;
  };
  return { is: imp / elig, budgetLost: wavg((w) => w.budgetLost), rankLost: wavg((w) => w.rankLost), eligible: elig, impressions: imp, campaigns: ok.length };
}

// --- Frase y barra (G1) -----------------------------------------------------------------------------------------------------

/** Barra de tres tramos que suman 100: lo que sale, lo que se pierde por presupuesto y por ranking. */
export type ShareBar = { shown: number; budget: number; rank: number; approx: boolean };
export function shareBar(w: ShareWindow | null): ShareBar | null {
  if (!w || w.is === null) return null;
  const approx = isShareFloor(w.is) || isShareCeil(w.is) || isShareFloor(w.budgetLost) || isShareCeil(w.budgetLost);
  const shown = Math.max(0, Math.min(100, pctInt(w.is)));
  const budget = Math.max(0, Math.min(100 - shown, pctInt(w.budgetLost ?? 0)));
  // Cuota + perdida por presupuesto + perdida por ranking = 100 por definición: el ranking es el resto (así la barra suma 100
  // aunque cada cifra venga redondeada).
  return { shown, budget, rank: Math.max(0, 100 - shown - budget), approx };
}

/** «De cada 100 búsquedas en las que podías salir, saliste en 62. Perdiste 25 porque se acabó el presupuesto y 13 porque otro anunciante quedó por delante.» */
export function shareSentence(w: ShareWindow | null, voice: 'tu' | 'cuenta' = 'tu'): string {
  const v = voice === 'tu' ? { could: 'podías salir', did: 'saliste', lost: 'Perdiste', none: 'No perdiste casi ninguna.' } : { could: 'la búsqueda de esta cuenta podía salir', did: 'salió', lost: 'Perdió', none: 'No perdió casi ninguna.' };
  if (!w || w.is === null) return 'Google no da la cuota de esta campaña (no es de Búsqueda o tiene poco volumen): no se puede decir en cuántas búsquedas sale.';
  if (isShareFloor(w.is)) return `De cada 100 búsquedas en las que ${v.could}, ${v.did} en menos de 10 (Google no da la cifra exacta por debajo del 10 %).`;
  const b = shareBar(w)!;
  const head = `De cada 100 búsquedas en las que ${v.could}, ${v.did} en ${isShareCeil(w.is) ? 'más de 90' : b.shown}.`;
  const parts: string[] = [];
  if (b.budget > 0) parts.push(`${b.budget} porque se acabó el presupuesto del día`);
  if (b.rank > 0) parts.push(`${b.rank} porque otro anunciante quedó por delante`);
  if (!parts.length) return `${head} ${v.none}`;
  return `${head} ${v.lost} ${parts.join(' y ')}.`;
}

// --- Tendencia de 8 semanas frente a la propia línea base -----------------------------------------------------------------

export type WeekShare = { from: string; to: string; impressions: number; clicks: number; cost: number; is: number | null; budgetLost: number | null; rankLost: number | null; top: number | null };

/** 8 semanas cerradas (la última termina ayer), de la más antigua a la más reciente, con la cuota de cada una (D5). */
export function weeklyShares(days: ShareDayRow[], today: string, weeks = 8): WeekShare[] {
  const out: WeekShare[] = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const to = addDays(today, -1 - 7 * w);
    const from = addDays(to, -6);
    const rows = days.filter((d) => d.day >= from && d.day <= to);
    const ws = windowShare(rows, from, to);
    out.push({ from, to, impressions: rows.reduce((s, d) => s + d.impressions, 0), clicks: rows.reduce((s, d) => s + (d.clicks ?? 0), 0), cost: rows.reduce((s, d) => s + (d.cost ?? 0), 0), is: ws?.is ?? null, budgetLost: ws?.budgetLost ?? null, rankLost: ws?.rankLost ?? null, top: ws?.top ?? null });
  }
  return out;
}

export type ShareTrend = {
  /** Últimas 2 semanas frente a las 6 anteriores (su línea base). */
  rankLostDelta: number | null;
  isDelta: number | null;
  topDelta: number | null;
  cpcRatio: number | null;
  impressionsRatio: number | null;
  weeksWithShare: number;
};

export function shareTrend(weeks: WeekShare[]): ShareTrend {
  const recent = weeks.slice(-2);
  const base = weeks.slice(0, -2);
  // Media ponderada por impresiones de las semanas con cifra (las semanas ya son cifras ponderadas por elegibles).
  const avg = (ws: WeekShare[], f: (w: WeekShare) => number | null) => {
    const xs = ws.filter((w) => f(w) !== null && w.impressions > 0);
    const imp = xs.reduce((s, w) => s + w.impressions, 0);
    return xs.length >= Math.ceil(ws.length / 2) && imp > 0 ? xs.reduce((s, w) => s + f(w)! * w.impressions, 0) / imp : null;
  };
  const diff = (f: (w: WeekShare) => number | null) => {
    const a = avg(recent, f);
    const b = avg(base, f);
    return a !== null && b !== null ? a - b : null;
  };
  const sum = (ws: WeekShare[], f: (w: WeekShare) => number) => ws.reduce((s, w) => s + f(w), 0);
  const cpcR = sum(recent, (w) => w.clicks) > 0 && sum(base, (w) => w.clicks) > 0 ? sum(recent, (w) => w.cost) / sum(recent, (w) => w.clicks) / (sum(base, (w) => w.cost) / sum(base, (w) => w.clicks)) : null;
  const impR = base.length && recent.length && sum(base, (w) => w.impressions) > 0 ? sum(recent, (w) => w.impressions) / recent.length / (sum(base, (w) => w.impressions) / base.length) : null;
  return { rankLostDelta: diff((w) => w.rankLost), isDelta: diff((w) => w.is), topDelta: diff((w) => w.top), cpcRatio: cpcR, impressionsRatio: impR, weeksWithShare: weeks.filter((w) => w.is !== null).length };
}

// --- D12 · Cota del presupuesto ---------------------------------------------------------------------------------------------

export type BudgetHeadroom = {
  /** Lo que se pierde por presupuesto (fracción de las elegibles). */
  budgetLost: number;
  /** Como mucho, este aumento de impresiones (fracción): perdidas por presupuesto ÷ cuota actual. */
  maxImpressionsUp: number;
  /** Como mucho, este gasto de más al mes con el CPC actual (en la práctica, el clic de más suele salir más caro). */
  maxExtraCost: number;
  /** Entre 0 y estos leads de más al mes, con el CTR y la tasa de conversión actuales. */
  maxExtraLeads: number;
};

/**
 * La cota que usa el oficio (D12): si la campaña pierde el X % de las búsquedas por presupuesto y sale en el S %, recuperar
 * todo lo perdido daría como mucho +X ÷ S de impresiones; con el CTR y la tasa actuales, entre 0 y N leads más, y normalmente
 * más caros que los actuales. Nota: la revisión de Fable escribe X ÷ (1 − X), que es el caso sin pérdida por ranking; con
 * ranking, la cuota es menor que 1 − X y la cota correcta es X ÷ S (mayor o igual). null sin cuota utilizable o sin pérdida.
 */
export function budgetHeadroom(w: ShareWindow | null, month: { cost: number; conversions: number }): BudgetHeadroom | null {
  if (!w || w.budgetLost === null || w.budgetLost < 0.01) return null;
  const s = usableShare(w.is);
  if (s === null) return null;
  const up = Math.min(w.budgetLost, 1 - s) / s;
  return { budgetLost: w.budgetLost, maxImpressionsUp: up, maxExtraCost: Math.round(month.cost * up * 100) / 100, maxExtraLeads: Math.round(month.conversions * up * 10) / 10 };
}

// --- El profesor de subasta (G1) ------------------------------------------------------------------------------------------

export type Confidence = 'alta' | 'media' | 'baja';
export const CONFIDENCE_LABEL: Record<Confidence, string> = { alta: 'confianza alta', media: 'confianza media', baja: 'confianza baja' };

export type ReadingKey = 'sin_datos' | 'presupuesto' | 'presupuesto_diseno' | 'presupuesto_caro' | 'competencia' | 'calidad' | 'mercado' | 'ranking_normal' | 'ranking_sube' | 'estable';
export const READING_LABEL: Record<ReadingKey, string> = {
  sin_datos: 'Sin cifra de Google',
  presupuesto: 'Se queda sin presupuesto',
  presupuesto_diseno: 'Sin presupuesto, por diseño',
  presupuesto_caro: 'Sin presupuesto, pero el lead ya sale caro',
  competencia: 'Entra más competencia',
  calidad: 'El anuncio o la página pierden fuerza',
  mercado: 'Hay menos búsquedas',
  ranking_normal: 'Pierde por ranking (normal con objetivo)',
  ranking_sube: 'Pierde cada vez más por ranking',
  estable: 'Estable'
};

export type ShareAction = { what: string; cost: string; confidence: Confidence; why: string };
export type ShareReading = { key: ReadingKey; label: string; sentence: string; bar: ShareBar | null; explanation: string; trend: string | null; action: ShareAction | null; headroom: BudgetHeadroom | null };

export type ShareReadingInput = {
  name: string;
  /** Cuota de los 30 días cerrados (la de Google o la agregada de los días). */
  window: ShareWindow | null;
  weeks: WeekShare[];
  month: { cost: number; clicks: number; conversions: number };
  /** true/false = tiene o no objetivo de CPA o ROAS; null = no se sabe (la consulta de objetivos falló). */
  hasTarget: boolean | null;
  /** Estrategia de maximizar conversiones (o su valor). */
  maximize: boolean;
  cplMax: number | null;
  budgetDaily: number | null;
  currency: string | null;
  /** Nivel de calidad medio de 30 días frente al de hace 30 (null = sin dato). */
  qualityNow?: number | null;
  qualityBefore?: number | null;
};

/** Umbrales del árbol [criterio propuesto, no medido: se ajustan con la repetición de 90 días]. */
export const READING_THRESHOLDS = {
  /** Pérdida por presupuesto a partir de la que se habla de presupuesto (CUO-02). */
  budgetLost: 0.1,
  /** Subida de la pérdida por ranking frente a la línea base (puntos). */
  rankRise: 0.08,
  /** Subida del CPC frente a la línea base. */
  cpcRise: 1.1,
  /** Bajada de la parte superior frente a la línea base (puntos). */
  topDrop: -0.05,
  /** Bajada de impresiones con la cuota estable: mercado. */
  impressionsDrop: 0.8,
  shareStable: 0.05,
  /** Con objetivo de CPA, perder por ranking hasta este nivel es normal (CUO-03). */
  rankNormalWithTarget: 0.4
} as const;

function fmtMoney(v: number, currency: string | null): string {
  try {
    return v.toLocaleString('es-ES', { style: 'currency', currency: currency || 'EUR', maximumFractionDigits: v >= 100 ? 0 : 2 });
  } catch {
    return `${Math.round(v * 100) / 100} ${currency ?? 'EUR'}`;
  }
}
const lower = (c: Confidence): Confidence => (c === 'alta' ? 'media' : 'baja');

/** Confianza en la cifra: la de Google con volumen es alta; la de los días o con poco volumen, menos. */
export function shareConfidence(w: ShareWindow | null, weeksWithShare: number): Confidence {
  if (!w || w.is === null) return 'baja';
  if (w.impressions < 300 || (w.source === 'dias' && (w.coverage ?? 0) < 0.9)) return 'baja';
  if (w.source === 'google' && w.impressions >= 1000 && weeksWithShare >= 6) return 'alta';
  return 'media';
}

function trendText(t: ShareTrend): string | null {
  if (t.weeksWithShare < 4) return t.weeksWithShare ? `Solo ${t.weeksWithShare} de las últimas 8 semanas tienen cifra: aún no hay tendencia.` : null;
  const bits: string[] = [];
  if (t.isDelta !== null) bits.push(Math.abs(t.isDelta) < 0.03 ? 'sale en las mismas búsquedas que su media de las 6 semanas anteriores' : `sale en ${t.isDelta > 0 ? 'más' : 'menos'} búsquedas que su media de las 6 semanas anteriores (${t.isDelta > 0 ? '+' : '−'}${Math.abs(pctInt(t.isDelta))} puntos)`);
  if (t.rankLostDelta !== null && Math.abs(t.rankLostDelta) >= 0.03) bits.push(`la pérdida por ranking ${t.rankLostDelta > 0 ? 'sube' : 'baja'} ${Math.abs(pctInt(t.rankLostDelta))} puntos`);
  if (t.cpcRatio !== null && Math.abs(t.cpcRatio - 1) >= 0.05) bits.push(`el clic cuesta un ${Math.abs(pctInt(t.cpcRatio - 1))} % ${t.cpcRatio > 1 ? 'más' : 'menos'}`);
  if (t.impressionsRatio !== null && Math.abs(t.impressionsRatio - 1) >= 0.1) bits.push(`hay un ${Math.abs(pctInt(t.impressionsRatio - 1))} % ${t.impressionsRatio > 1 ? 'más' : 'menos'} de impresiones a la semana`);
  return bits.length ? `Últimas 2 semanas: ${bits.join('; ')}.` : null;
}

/**
 * Lectura de la cuota de una campaña con su árbol de decisión (G1). Orden: sin cifra → presupuesto (con sus tres variantes:
 * por diseño, lead caro o argumento) → competencia (ranking que sube + CPC que sube + parte superior que baja) → calidad
 * (ranking que sube + nivel de calidad que baja) → mercado (impresiones que bajan con la cuota estable) → ranking normal con
 * objetivo → ranking que sube sin causa clara → estable. Nunca compara con un umbral absoluto de ranking sin objetivo.
 */
export function shareReading(x: ShareReadingInput): ShareReading {
  const t = shareTrend(x.weeks);
  const w = x.window;
  const bar = shareBar(w);
  const sentence = shareSentence(w);
  const trend = trendText(t);
  const conf = shareConfidence(w, t.weeksWithShare);
  const done = (key: ReadingKey, explanation: string, action: ShareAction | null, headroom: BudgetHeadroom | null = null): ShareReading => ({ key, label: READING_LABEL[key], sentence, bar, explanation, trend, action, headroom });
  if (!w || w.is === null) return done('sin_datos', 'Sin la cuota no se puede separar presupuesto de competencia. En campañas que no son de Búsqueda (Performance Max), Google no la da.', null);

  const TH = READING_THRESHOLDS;
  const bl = w.budgetLost ?? 0;
  const rl = w.rankLost ?? 0;
  const cpl = x.month.conversions > 0 ? x.month.cost / x.month.conversions : null;
  const head = budgetHeadroom(w, x.month);

  if (bl >= TH.budgetLost) {
    const phrase = `Esta campaña ${budgetLostPhrase(bl)}.`;
    if (x.maximize && x.hasTarget === false) {
      const ok = cpl !== null && x.cplMax !== null && cpl <= x.cplMax;
      return done(
        'presupuesto_diseno',
        `${phrase} Con «maximizar conversiones» sin objetivo, Google gasta todo el presupuesto del día: estar limitada es el diseño, no un fallo. Solo importa si el CPL está dentro del máximo.`,
        ok && head
          ? { what: `Solo si el cliente quiere más leads: subir el presupuesto diario${x.budgetDaily ? ` (hoy ${fmtMoney(x.budgetDaily, x.currency)})` : ''} por tramos del 10-20 % y mirar el CPL tras dos semanas.`, cost: `Como mucho ${fmtMoney(head.maxExtraCost, x.currency)} más al mes; entre 0 y ${head.maxExtraLeads} leads más, normalmente más caros que los de ahora.`, confidence: lower(conf), why: `El CPL de 30 días (${fmtMoney(cpl!, x.currency)}) está dentro del máximo (${fmtMoney(x.cplMax!, x.currency)}).` }
          : null,
        head
      );
    }
    if (x.month.conversions <= 0) return done('presupuesto_caro', `${phrase} Pero en 30 días no ha conseguido ningún lead: más presupuesto sería más gasto sin resultado.`, { what: 'No subir el presupuesto. Primero averiguar por qué no convierte (términos, anuncios, página de destino y medición).', cost: 'Nada en Google Ads; tiempo del gestor.', confidence: conf, why: `Gastó ${fmtMoney(x.month.cost, x.currency)} en 30 días sin leads.` }, head);
    if (cpl !== null && x.cplMax !== null && cpl > x.cplMax)
      return done('presupuesto_caro', `${phrase} Pero cada lead ya cuesta ${fmtMoney(cpl, x.currency)}, más que el máximo de ${fmtMoney(x.cplMax, x.currency)}: los leads de más saldrían aún más caros.`, { what: 'No subir el presupuesto. Primero bajar el CPL (términos que no convierten, anuncios, página) o mover presupuesto de esta campaña a una con margen.', cost: 'Nada en Google Ads; tiempo del gestor.', confidence: conf, why: 'El lead adicional siempre cuesta más que el medio: si el medio ya pasa del máximo, subir empeora el CPL.' }, head);
    const unknownTarget = x.hasTarget === null ? ' No sabemos si la campaña tiene objetivo de CPA: compruébalo en Google Ads antes de hablar con el cliente.' : '';
    return done(
      'presupuesto',
      `${phrase} El CPL de 30 días (${cpl !== null ? fmtMoney(cpl, x.currency) : '—'}) está ${x.cplMax !== null ? `dentro del máximo (${fmtMoney(x.cplMax, x.currency)})` : 'sin máximo con el que compararlo'}: es un argumento para pedir más presupuesto al cliente.${unknownTarget}`,
      head
        ? {
            what: `Proponer al cliente subir el presupuesto diario${x.budgetDaily ? ` de ${fmtMoney(x.budgetDaily, x.currency)}` : ''} por tramos del 10-20 %, con este argumento: hoy ${budgetLostPhrase(bl)}.`,
            cost: `Recuperar todo lo perdido costaría como mucho ${fmtMoney(head.maxExtraCost, x.currency)} más al mes (+${pctInt(head.maxImpressionsUp)} % de impresiones como mucho) y traería entre 0 y ${head.maxExtraLeads} leads más, normalmente más caros que los de ahora.`,
            confidence: x.month.conversions < 10 ? lower(conf) : conf,
            why: 'Lo perdido por presupuesto es el techo de lo que se puede ganar subiéndolo; el clic de más suele salir más caro, así que la cifra real queda por debajo.'
          }
        : null,
      head
    );
  }

  const rankUp = t.rankLostDelta !== null && t.rankLostDelta >= TH.rankRise;
  if (rankUp && t.cpcRatio !== null && t.cpcRatio >= TH.cpcRise && t.topDelta !== null && t.topDelta <= TH.topDrop)
    return done(
      'competencia',
      `Otro anunciante puja más fuerte: en las últimas 2 semanas la campaña ${rankLostPhrase(rl)}, el clic cuesta un ${pctInt(t.cpcRatio - 1)} % más y sale menos veces arriba del todo.`,
      { what: 'Decidir con el cliente si compensa pagar más por clic para recuperar posiciones. Si sí: subir el objetivo de CPA (o la puja) un 10-20 %; si no: aceptar menos volumen y vigilar el CPL.', cost: `Subir un 10-20 % el objetivo suele encarecer el clic en la misma proporción: unos ${fmtMoney(x.month.cost * 0.1, x.currency)}-${fmtMoney(x.month.cost * 0.2, x.currency)} más al mes con el mismo volumen.`, confidence: lower(conf), why: 'Ranking que sube, CPC que sube y menos veces arriba a la vez es la firma de más competencia (CUO-05).' }
    );
  const qDrop = typeof x.qualityNow === 'number' && typeof x.qualityBefore === 'number' && x.qualityNow <= x.qualityBefore - 0.5;
  if (rankUp && qDrop)
    return done('calidad', `La campaña pierde subastas por ranking y su nivel de calidad baja (de ${x.qualityBefore!.toFixed(1)} a ${x.qualityNow!.toFixed(1)}): Google ve el anuncio o la página menos relevantes que antes.`, { what: 'Revisar los anuncios y la página de destino de esta campaña (que respondan a lo que se busca y que la página cargue bien).', cost: 'Nada en Google Ads; tiempo del gestor o de la web.', confidence: lower(conf), why: 'Con mejor nivel de calidad se gana la misma posición pagando menos por clic.' });
  if (t.impressionsRatio !== null && t.impressionsRatio <= TH.impressionsDrop && t.isDelta !== null && Math.abs(t.isDelta) < TH.shareStable)
    return done('mercado', `Hay un ${pctInt(1 - t.impressionsRatio)} % menos de impresiones a la semana, pero la campaña sigue saliendo en la misma parte de las búsquedas: baja la demanda, no la cuenta.`, { what: 'Nada que cambiar en la cuenta. Explicárselo al cliente con este dato (temporada, festivos o menos interés).', cost: 'Ninguno.', confidence: conf, why: 'Si la cuota se mantiene y las impresiones caen, lo que cae es el número de búsquedas (CUO-07).' });
  if (rl >= TH.rankNormalWithTarget && x.hasTarget === true && !rankUp)
    return done('ranking_normal', `La campaña ${rankLostPhrase(rl)}. Con objetivo de CPA es normal perder entre 4 y 7 de cada 10 por ranking: Google no puja donde el lead saldría caro.`, null);
  if (rankUp)
    return done('ranking_sube', `La campaña ${rankLostPhrase(rl)} y la pérdida por ranking sube frente a su media, sin que suba el CPC ni baje la calidad lo bastante para saber por qué.`, { what: 'Vigilar dos semanas más. Si sigue subiendo, mirar la subasta (quién aparece) y el nivel de calidad.', cost: 'Ninguno.', confidence: 'baja', why: 'Una sola señal no basta para elegir entre competencia y calidad.' });
  const lostText = `Pierde ${bl > 0.02 ? `${pctInt(bl)} de cada 100 por presupuesto` : ''}${bl > 0.02 && rl > 0.02 ? ' y ' : ''}${rl > 0.02 ? `${pctInt(rl)} de cada 100 por ranking` : ''}`;
  // Sin tendencia calculable no se afirma «en la línea de sus semanas anteriores» (revisor).
  const tail = t.rankLostDelta === null ? ': aún no hay semanas suficientes para compararlo con su media.' : ', en la línea de sus semanas anteriores: nada que mover por la cuota.';
  return done('estable', bl > 0.02 || rl > 0.02 ? `${lostText}${tail}` : 'Sale en casi todas las búsquedas en las que puede salir.', null);
}
