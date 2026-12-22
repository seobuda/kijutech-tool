// Módulo Google Ads · cuota de impresiones y «profesor de subasta» (lote 5A, 29 nov 2026; docs/ads/REVISION-FABLE-29NOV.md
// D5, G1 y D12). PURO: sin red ni base de datos.
//
// D5 · La cuota se agregaba mal y de dos maneras: ponderada por las impresiones CONSEGUIDAS (planificación) y como media
// simple de los días (guion de revisión). Las dos infravaloran la pérdida: los días en que más se pierde por presupuesto son
// los de menos impresiones. La cuota es una fracción de las impresiones ELEGIBLES (impresiones ÷ cuota), así que se pondera
// por las elegibles. Mejor aún: la cifra que enseña Google Ads para la ventana entera (consulta `campaign_share_window`,
// tabla `ads_campaign_share`); sumar días nunca la reproduce.
// Google entrega «menos del 10 %» como 0,0999 y «más del 90 %» como 0,9001: esos días no sirven para calcular las elegibles
// (saldrían infladas) y se excluyen; si lo que queda no cubre el 80 % de las ELEGIBLES de la ventana, no hay cifra (tanda 6,
// R5: antes se medía en impresiones conseguidas y los días «menos del 10 %» casi no la bajaban).
//
// G1 · El profesor de subasta traduce la cuota a lo que Eury ve («de cada 100 búsquedas en las que podías salir, saliste en
// 62…»), compara la tendencia con la propia línea base de la campaña (nunca un umbral absoluto) y recorre un árbol de
// decisión escrito: presupuesto, competencia, calidad o mercado. Cada recomendación dice qué hacer, cuánto costaría y con qué
// confianza. Sin IA: es aritmética y reglas fijas.
//
// D12 · Con solo el histórico semanal no se enseñan escenarios con cifra de leads (la pendiente mide la temporada, no el
// presupuesto). En su lugar, lo esperable con más presupuesto, X ÷ (1 − X), y el techo teórico, X ÷ S (tanda 6, R1).
//
// Tanda 6.2 · Subasta, segunda vuelta: las campañas de marca van aparte (perder por presupuesto es urgente y perder por
// ranking no es normal) y los cambios propios (puja, objetivo, palabras y negativas) se miran antes de culpar a la
// competencia o al mercado.
import { addDays } from '@/lib/ads/rules';
import { money, num } from '@/lib/ads/format';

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
/**
 * La misma frase para el ranking. Tanda 6 (Fable, §2 textos): la pérdida por ranking también ocurre sin competidor (puja o
 * calidad insuficientes), así que no se dice «otro anunciante quedó por delante».
 */
export function rankLostPhrase(v: number): string {
  return `no sale por falta de fuerza del anuncio (puja o calidad) en ${fractionPhrase(v)} búsquedas en las que podía salir`;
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
  /** Solo «dias»: parte de las búsquedas ELEGIBLES de la ventana que caen en días con una cuota utilizable (R5). */
  coverage?: number;
};

/** Cobertura mínima de elegibles con cuota utilizable para dar una cifra a partir de los días. */
export const MIN_SHARE_COVERAGE = 0.8;

/**
 * Cuota de una ventana a partir de los días, ponderada por las impresiones ELEGIBLES (D5). Los días sin cuota o con
 * «menos del 10 %» no entran en la cifra; si lo que entra no llega al 80 % de las ELEGIBLES de la ventana, devuelve null
 * («sin cifra», no cero). Las pérdidas y la parte superior también se ponderan por las elegibles (son fracciones de ellas).
 *
 * Tanda 6 (Fable, R5): la cobertura se mide en elegibles, no en impresiones conseguidas. Los días «menos del 10 %» tienen
 * pocas impresiones y muchas elegibles: medida en impresiones casi nunca bajaba del 80 % y la cifra salía inflada (el mismo
 * sesgo que D5 quitaba). Un día «menos del 10 %» pesa como mínimo impresiones ÷ 0,0999 elegibles; un día sin cuota, sus
 * impresiones ÷ la cuota media de los días con cifra.
 */
export function windowShare(rows: ShareDayRow[], from: string, to: string, minCoverage = MIN_SHARE_COVERAGE): ShareWindow | null {
  let impAll = 0;
  let impUsed = 0;
  let impNull = 0;
  let eligFloor = 0;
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
    if (s === null) {
      // «Menos del 10 %» (≤ 0,1): elegibles mínimas. Sin cuota (o un valor raro): se estiman con la cuota media, abajo.
      if (typeof r.is === 'number' && Number.isFinite(r.is) && r.is > 0 && r.is <= 0.1) eligFloor += r.impressions / SHARE_FLOOR;
      else impNull += r.impressions;
      continue;
    }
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
  const eligNull = impUsed > 0 ? (impNull * elig) / impUsed : 0;
  const eligAll = elig + eligFloor + eligNull;
  const coverage = elig / eligAll;
  if (coverage < minCoverage) return null;
  return {
    is: impUsed / elig,
    budgetLost: blW > 0 ? bl / blW : null,
    rankLost: rlW > 0 ? rl / rlW : null,
    top: topW > 0 ? top / topW : null,
    impressions: impAll,
    eligible: eligAll,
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
 * La mejor cuota de una campaña para una ventana: la foto de Google solo si cubre exactamente `from`–`to`; si no, la agregada
 * de los días. null si no hay ninguna. Una foto de otras fechas no se acepta: mezclaría periodos distintos (R2).
 */
export function bestShare(snapshot: ShareSnapshot | null | undefined, days: ShareDayRow[], from: string, to: string): ShareWindow | null {
  // Una foto sin cuota (Google no la dio para la ventana) no tapa lo que sí digan los días (revisor).
  if (snapshot && snapshot.from === from && snapshot.to === to && snapshot.is !== null) return snapshotWindow(snapshot);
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
  // Tanda 6 (Fable): sin la pérdida por presupuesto la barra pintaría 0 de presupuesto y todo al ranking: aproximada.
  const approx = w.budgetLost === null || isShareFloor(w.is) || isShareCeil(w.is) || isShareFloor(w.budgetLost) || isShareCeil(w.budgetLost);
  const shown = Math.max(0, Math.min(100, pctInt(w.is)));
  const budget = Math.max(0, Math.min(100 - shown, pctInt(w.budgetLost ?? 0)));
  // Cuota + perdida por presupuesto + perdida por ranking = 100 por definición: el ranking es el resto (así la barra suma 100
  // aunque cada cifra venga redondeada).
  return { shown, budget, rank: Math.max(0, 100 - shown - budget), approx };
}

/** «De cada 100 búsquedas en las que podías salir, saliste en 62. Perdiste 25 porque se acabó el presupuesto y 13 porque al anuncio le faltó fuerza (puja o calidad).» */
export function shareSentence(w: ShareWindow | null, voice: 'tu' | 'cuenta' = 'tu'): string {
  const v = voice === 'tu' ? { could: 'podías salir', did: 'saliste', lost: 'Perdiste', none: 'No perdiste casi ninguna.', rest: 'No saliste en' } : { could: 'la búsqueda de esta cuenta podía salir', did: 'salió', lost: 'Perdió', none: 'No perdió casi ninguna.', rest: 'No salió en' };
  if (!w || w.is === null) return 'Google no da la cuota de esta campaña (no es de Búsqueda o tiene poco volumen): no se puede decir en cuántas búsquedas sale.';
  if (isShareFloor(w.is)) return `De cada 100 búsquedas en las que ${v.could}, ${v.did} en menos de 10 (Google no da la cifra exacta por debajo del 10 %).`;
  const b = shareBar(w)!;
  const head = `De cada 100 búsquedas en las que ${v.could}, ${v.did} en ${isShareCeil(w.is) ? 'más de 90' : b.shown}.`;
  // Sin la pérdida por presupuesto no se reparte lo perdido (Fable, tanda 5 §1).
  if (w.budgetLost === null) return b.shown >= 100 ? `${head} ${v.none}` : `${head} ${v.rest} ${100 - b.shown}: Google no dice cuántas fueron por presupuesto y cuántas por ranking.`;
  const parts: string[] = [];
  if (b.budget > 0) parts.push(`${b.budget} porque se acabó el presupuesto del día`);
  if (b.rank > 0) parts.push(`${b.rank} porque al anuncio le faltó fuerza (puja o calidad)`);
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

/**
 * Últimas 2 semanas frente a las 6 anteriores. Con los días (`days`), las dos medias son la cuota de la ventana entera
 * agregada por elegibles (`windowShare` sobre los 14 y los 42 días: Fable, tanda 5 §1, el sesgo de D5 en pequeño); sin
 * ellos, la media de las semanas ponderada por impresiones.
 */
export function shareTrend(weeks: WeekShare[], days?: ShareDayRow[]): ShareTrend {
  const recent = weeks.slice(-2);
  const base = weeks.slice(0, -2);
  const win = (ws: WeekShare[]) => (days && ws.length ? windowShare(days, ws[0].from, ws[ws.length - 1].to) : null);
  const wr = win(recent);
  const wb = win(base);
  // Media ponderada por impresiones de las semanas con cifra (las semanas ya son cifras ponderadas por elegibles).
  const avg = (ws: WeekShare[], f: (w: WeekShare) => number | null) => {
    const xs = ws.filter((w) => f(w) !== null && w.impressions > 0);
    const imp = xs.reduce((s, w) => s + w.impressions, 0);
    return xs.length >= Math.ceil(ws.length / 2) && imp > 0 ? xs.reduce((s, w) => s + f(w)! * w.impressions, 0) / imp : null;
  };
  const diff = (f: (w: { is: number | null; rankLost: number | null; top: number | null }) => number | null) => {
    if (days) {
      const a = wr ? f(wr) : null;
      const b = wb ? f(wb) : null;
      return a !== null && b !== null ? a - b : null;
    }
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
  /**
   * Lo esperable (tanda 6, Fable R1): aumento de impresiones si las búsquedas recuperadas se ganan como las de ahora:
   * X ÷ (1 − X). Con más presupuesto la campaña entra en más subastas, pero sigue perdiendo por ranking la misma parte.
   */
  impressionsUp: number;
  /** Techo teórico: X ÷ S, si además se ganaran todas las recuperadas (solo con mejor ranking). Va en «Todas las cifras». */
  ceilingImpressionsUp: number;
  /** Gasto de más al mes con lo esperable y el CPC actual (en la práctica, el clic de más suele salir más caro). */
  extraCost: number;
  /** Entre 0 y estos leads de más al mes con lo esperable, el CTR y la tasa de conversión actuales. */
  extraLeads: number;
};

/**
 * Cuánto daría subir el presupuesto (D12; tanda 6, Fable R1). Si la campaña pierde el X % de las búsquedas por presupuesto
 * y sale en el S %:
 *  - lo esperable es +X ÷ (1 − X) de impresiones: las búsquedas recuperadas se ganan como las de ahora (la pérdida por
 *    ranking no cambia por tener más presupuesto);
 *  - el techo teórico es +X ÷ S: solo si además se ganaran todas (mejor ranking). Sin pérdida por ranking coinciden.
 * Enseñar el techo como cifra principal era el argumento comercial inflado que D12 quería evitar. Gasto y leads van con lo
 * esperable; los leads de más, entre 0 y N y normalmente más caros. null sin cuota utilizable o sin pérdida.
 */
export function budgetHeadroom(w: ShareWindow | null, month: { cost: number; conversions: number }): BudgetHeadroom | null {
  if (!w || w.budgetLost === null || w.budgetLost < 0.01 || w.budgetLost >= 1) return null;
  const s = usableShare(w.is);
  if (s === null) return null;
  const ceiling = Math.min(w.budgetLost, 1 - s) / s;
  // Con cifras coherentes (S + X ≤ 1) lo esperable nunca pasa del techo; con redondeos de Google, se recorta.
  const up = Math.min(w.budgetLost / (1 - w.budgetLost), ceiling);
  return { budgetLost: w.budgetLost, impressionsUp: up, ceilingImpressionsUp: ceiling, extraCost: Math.round(month.cost * up * 100) / 100, extraLeads: Math.round(month.conversions * up * 10) / 10 };
}

// --- Marca (tanda 6.2) ---------------------------------------------------------------------------------------------------

/** «Sin marca», «no marca», «non-brand»: el nombre dice que NO es de marca (revisor de la tanda 6). */
const NOT_BRAND = /\b(sin|no|non)[\s_-]*(marca|brand)\b/i;

/**
 * Campaña de marca para el profesor de subasta: la de `isBrandCampaign` (nombre con «marca»/«brand» o la marca de la
 * ficha), salvo que el nombre diga «sin marca» o «non-brand». Aquí decide umbrales más bajos y la prioridad, así que un
 * falso positivo pesa: se recibe la función para no importar `plan.ts` (servidor) desde este archivo puro.
 */
export function isBrandName(name: string | null, brands: string[], base: (name: string | null, brands: string[]) => boolean = defaultBrand): boolean {
  if (name && NOT_BRAND.test(name)) return false;
  return base(name, brands);
}
function defaultBrand(name: string | null, brands: string[]): boolean {
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const n = norm(name ?? '');
  if (/\b(marca|brand)\b/.test(n)) return true;
  return brands.map(norm).filter((b) => b.length >= 4).some((b) => n.includes(b));
}

// --- Cambios propios (tanda 6.2) ---------------------------------------------------------------------------------------------

/** Un cambio del historial que puede explicar la cuota sin culpar a la competencia ni al mercado. */
export type OwnChange = { day: string; kind: 'puja' | 'cobertura' | 'presupuesto'; who: string };
/** Fila del historial de cambios (la de `ads_change_events`, ya leída). */
export type ChangeRow = { day: string; actorClass: string; userEmail: string | null; resourceType: string | null; campaignNativeId: string | null; changedFields: string[] };

const BID_RESOURCES = new Set(['BIDDING_STRATEGY', 'AD_GROUP_BID_MODIFIER', 'CAMPAIGN_BID_MODIFIER']);
const BID_FIELD = /bidding|target_?cpa|target_?roas|cpc_bid|maximize_conv|manual_cpc|bid_modifier/i;
const COVER_RESOURCES = new Set(['AD_GROUP_CRITERION', 'CAMPAIGN_CRITERION', 'SHARED_SET', 'SHARED_CRITERION', 'CAMPAIGN_SHARED_SET', 'AD_GROUP']);
/** Cambios de toda la cuenta (sin campaña) que tocan a todas: estrategias de cartera y listas de negativas compartidas. */
const ACCOUNT_WIDE = new Set(['BIDDING_STRATEGY', 'SHARED_SET', 'SHARED_CRITERION']);
const WHO: Record<string, string> = { agencia: 'la agencia', cliente: 'el cliente', google: 'Google', herramienta: 'una herramienta', desconocido: 'alguien sin identificar' };

/**
 * Los cambios propios de una campaña desde `from` (tanda 6.2, «cambios propios antes de culpar a la competencia»): puja u
 * objetivo, cobertura (palabras, negativas, zona u horario, grupos) y presupuesto. Cuentan también los de toda la cuenta
 * que la tocan (estrategia de cartera, listas de negativas). Puro.
 */
export function ownChangesOf(rows: ChangeRow[], campaignNativeId: string, from: string): OwnChange[] {
  const out: OwnChange[] = [];
  for (const r of rows) {
    if (r.day < from) continue;
    const rt = r.resourceType ?? '';
    if (r.campaignNativeId !== campaignNativeId && !(r.campaignNativeId === null && ACCOUNT_WIDE.has(rt))) continue;
    const kind: OwnChange['kind'] | null = BID_RESOURCES.has(rt) || r.changedFields.some((f) => BID_FIELD.test(f)) ? 'puja' : rt === 'CAMPAIGN_BUDGET' ? 'presupuesto' : COVER_RESOURCES.has(rt) ? 'cobertura' : null;
    if (!kind) continue;
    // Revisor: las pujas que mueve Google solo (estrategias automáticas) no son un cambio que se pueda deshacer.
    if (kind === 'puja' && r.actorClass === 'google') continue;
    out.push({ day: r.day, kind, who: r.userEmail || WHO[r.actorClass] || 'alguien sin identificar' });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}

const dayEs = (ymd: string) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : ymd);

// --- El profesor de subasta (G1) ------------------------------------------------------------------------------------------

export type Confidence = 'alta' | 'media' | 'baja';
export const CONFIDENCE_LABEL: Record<Confidence, string> = { alta: 'confianza alta', media: 'confianza media', baja: 'confianza baja' };

export type ReadingKey =
  | 'sin_datos'
  | 'marca_presupuesto'
  | 'presupuesto'
  | 'presupuesto_diseno'
  | 'presupuesto_caro'
  | 'cambio_propio'
  | 'marca_ranking'
  | 'competencia'
  | 'calidad'
  | 'mercado'
  | 'ranking_normal'
  | 'objetivo_exigente'
  | 'ranking_sube'
  | 'estable';
export const READING_LABEL: Record<ReadingKey, string> = {
  sin_datos: 'Sin cifra de Google',
  marca_presupuesto: 'Marca sin presupuesto',
  presupuesto: 'Se queda sin presupuesto',
  presupuesto_diseno: 'Sin presupuesto, por diseño',
  presupuesto_caro: 'Sin presupuesto, pero el lead ya sale caro',
  cambio_propio: 'Pierde más por ranking tras un cambio propio',
  marca_ranking: 'Marca: pierde búsquedas por ranking',
  competencia: 'Entra más competencia',
  calidad: 'El anuncio o la página pierden fuerza',
  mercado: 'Hay menos búsquedas',
  ranking_normal: 'Pierde por ranking (normal con objetivo)',
  objetivo_exigente: 'El objetivo es demasiado exigente',
  ranking_sube: 'Pierde cada vez más por ranking',
  estable: 'Estable'
};

export type ShareAction = { what: string; cost: string; confidence: Confidence; why: string };
export type ShareReading = {
  key: ReadingKey;
  label: string;
  sentence: string;
  bar: ShareBar | null;
  explanation: string;
  trend: string | null;
  action: ShareAction | null;
  headroom: BudgetHeadroom | null;
  /** Orden en la ficha (tanda 6, R2): 0 = marca en apuros, 1 = sin presupuesto, 2 = otra acción, 3 = nada que hacer. */
  priority: number;
};

export type ShareReadingInput = {
  name: string;
  /** Cuota de los 30 días cerrados (la de Google o la agregada de los días). */
  window: ShareWindow | null;
  weeks: WeekShare[];
  /** Los días de la campaña (para la tendencia por elegibles); sin ellos, la media de las semanas. */
  days?: ShareDayRow[];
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
  /** Tanda 6.2: campaña de marca (su nombre o la marca de la ficha). */
  brand?: boolean;
  /** Tanda 6.2: cambios propios de las últimas 2 semanas (`ownChangesOf`); null o sin dar = no se sabe (sin historial). */
  changes?: OwnChange[] | null;
};

/** Umbrales del árbol [criterio propuesto, no medido: se ajustan con la repetición de 90 días]. */
export const READING_THRESHOLDS = {
  /** Pérdida por presupuesto a partir de la que se habla de presupuesto (CUO-02). */
  budgetLost: 0.1,
  /** Subida de la pérdida por ranking frente a la línea base (puntos). */
  rankRise: 0.08,
  /** Tanda 6 (Fable): impresiones mínimas de las 2 últimas semanas para creerse una subida del ranking (con menos, es azar). */
  rankRiseMinImpressions: 300,
  /** Subida del CPC frente a la línea base. */
  cpcRise: 1.1,
  /** Bajada de la parte superior frente a la línea base (puntos). */
  topDrop: -0.05,
  /** Bajada de impresiones con la cuota estable: mercado. */
  impressionsDrop: 0.8,
  shareStable: 0.05,
  /** Con objetivo de CPA, perder por ranking hasta este nivel es normal (CUO-03). */
  rankNormalWithTarget: 0.4,
  /** Tanda 6 (Fable): por encima de esto, ni con objetivo es normal: el objetivo es demasiado exigente. */
  rankTooHighWithTarget: 0.7,
  /** Tanda 6.2: en marca, perder por presupuesto ya es urgente a partir de aquí. */
  brandBudgetLost: 0.05,
  /** Tanda 6.2: en marca casi no se pierde por ranking; a partir de aquí, algo pasa. */
  brandRankLost: 0.1
} as const;

/** Dinero con el formato común del módulo (tanda 6, Fable §4): «1.500 €», «20 €», «23,50 €». */
const fmtMoney = (v: number, currency: string | null): string => money(v, currency);
const lower = (c: Confidence): Confidence => (c === 'alta' ? 'media' : 'baja');

/** Confianza en la cifra: la de Google con volumen es alta; la de los días o con poco volumen, menos. */
export function shareConfidence(w: ShareWindow | null, weeksWithShare: number): Confidence {
  if (!w || w.is === null) return 'baja';
  if (w.impressions < 300 || (w.source === 'dias' && (w.coverage ?? 0) < 0.9)) return 'baja';
  if (w.source === 'google' && w.impressions >= 1000 && weeksWithShare >= 6) return 'alta';
  return 'media';
}

/** «8 búsquedas más de cada 100» (Fable, §4: en vez de «+8 puntos»). */
const per100 = (d: number, more: string, less: string) => `${Math.abs(pctInt(d))} búsqueda${Math.abs(pctInt(d)) === 1 ? '' : 's'} ${d > 0 ? more : less} de cada 100`;

function trendText(t: ShareTrend): string | null {
  if (t.weeksWithShare < 4) return t.weeksWithShare ? `Solo ${t.weeksWithShare} de las últimas 8 semanas tienen cifra: aún no hay tendencia.` : null;
  const bits: string[] = [];
  if (t.isDelta !== null) bits.push(Math.abs(t.isDelta) < 0.03 ? 'sale en las mismas búsquedas que su media de las 6 semanas anteriores' : `sale en ${per100(t.isDelta, 'más', 'menos')} que su media de las 6 semanas anteriores`);
  if (t.rankLostDelta !== null && Math.abs(t.rankLostDelta) >= 0.03) bits.push(`pierde por ranking ${per100(t.rankLostDelta, 'más', 'menos')}`);
  if (t.cpcRatio !== null && Math.abs(t.cpcRatio - 1) >= 0.05) bits.push(`el clic cuesta un ${Math.abs(pctInt(t.cpcRatio - 1))} % ${t.cpcRatio > 1 ? 'más' : 'menos'}`);
  if (t.impressionsRatio !== null && Math.abs(t.impressionsRatio - 1) >= 0.1) bits.push(`hay un ${Math.abs(pctInt(t.impressionsRatio - 1))} % ${t.impressionsRatio > 1 ? 'más' : 'menos'} de impresiones a la semana`);
  return bits.length ? `Últimas 2 semanas: ${bits.join('; ')}.` : null;
}

/** «el 12 nov (eury@…)» de los cambios de un tipo, como mucho dos. */
function changesText(cs: OwnChange[]): string {
  const xs = cs.slice(0, 2).map((c) => `el ${dayEs(c.day)} (${c.who})`);
  return `${xs.join(' y ')}${cs.length > 2 ? ` y ${cs.length - 2} vez${cs.length - 2 === 1 ? '' : 'es'} más` : ''}`;
}

/**
 * Lectura de la cuota de una campaña con su árbol de decisión (G1; tanda 6: R1, R2, R4 y 6.2). Orden:
 *  sin cifra → presupuesto (marca primero; luego por diseño, lead caro o argumento; «menos del 10 %» con acción sin cifra)
 *  → cambio propio de puja u objetivo (antes de culpar a nadie) → marca que pierde por ranking → calidad y competencia (con
 *  el nivel de calidad bajando, es calidad aunque el CPC suba: R4) → mercado (salvo cambios de cobertura) → ranking normal
 *  u objetivo demasiado exigente → ranking que sube sin causa clara → estable.
 * Nunca compara con un umbral absoluto de ranking sin objetivo (salvo en marca, donde casi no se debería perder).
 */
export function shareReading(x: ShareReadingInput): ShareReading {
  const t = shareTrend(x.weeks, x.days);
  const w = x.window;
  const bar = shareBar(w);
  const sentence = shareSentence(w);
  const trend = trendText(t);
  const conf = shareConfidence(w, t.weeksWithShare);
  const done = (key: ReadingKey, explanation: string, action: ShareAction | null, headroom: BudgetHeadroom | null = null): ShareReading => ({
    key,
    label: READING_LABEL[key],
    sentence,
    bar,
    explanation,
    trend,
    action,
    headroom,
    priority: key === 'marca_presupuesto' || key === 'marca_ranking' ? 0 : !action ? 3 : key.startsWith('presupuesto') ? 1 : 2
  });
  if (!w || w.is === null) return done('sin_datos', 'Sin la cuota no se puede separar presupuesto de competencia. En campañas que no son de Búsqueda (Performance Max), Google no la da.', null);

  const TH = READING_THRESHOLDS;
  const bl = w.budgetLost ?? 0;
  const rl = w.rankLost ?? 0;
  const cpl = x.month.conversions > 0 ? x.month.cost / x.month.conversions : null;
  const head = budgetHeadroom(w, x.month);
  const floor = isShareFloor(w.is);
  const changes = x.changes ?? null;
  const bidChanges = changes ? changes.filter((c) => c.kind === 'puja') : [];
  const coverChanges = changes ? changes.filter((c) => c.kind === 'cobertura') : [];
  /** R2: con «menos del 10 %» Google no da cifra con la que acotar, pero sí hay algo que hacer. */
  const floorAction: ShareAction = {
    what: 'El presupuesto es muy pequeño para todo lo que cubre la campaña. Antes de pedir más, reducir lo que cubre (menos palabras, menos zona u horario) hasta que salga en al menos 3 de cada 10 búsquedas.',
    cost: 'No se puede acotar: Google solo dice «menos del 10 %».',
    confidence: 'baja',
    why: 'Con tan poca presencia, el poco presupuesto se reparte entre demasiadas búsquedas: concentrarlo en las mejores rinde más que estirarlo.'
  };
  const headCost = (h: BudgetHeadroom) => `unos ${fmtMoney(h.extraCost, x.currency)} más al mes (+${pctInt(h.impressionsUp)} % de impresiones, si las búsquedas recuperadas se ganan como las de ahora) y entre 0 y ${num(h.extraLeads, 1)} leads más, normalmente más caros que los de ahora`;

  // Tanda 6.2 · marca: perder por presupuesto es urgente (quien busca la marca ya te eligió) y el umbral es más bajo.
  if (x.brand && bl >= TH.brandBudgetLost) {
    return done(
      'marca_presupuesto',
      `Esta campaña de marca ${budgetLostPhrase(bl)}. En marca es urgente: quien busca tu marca ya te ha elegido, su clic suele ser el más barato de la cuenta y, si no sales, el primer anuncio puede ser de un competidor.`,
      {
        what: `Subir el presupuesto de la campaña de marca${x.budgetDaily ? ` (hoy ${fmtMoney(x.budgetDaily, x.currency)} al día)` : ''} hasta que deje de quedarse sin presupuesto. Si comparte presupuesto con otras campañas, darle uno propio.`,
        cost: head ? `Recuperarlo costaría ${headCost(head)}.` : floor ? 'No se puede acotar: Google solo dice «menos del 10 %».' : 'Poco: el clic de marca suele ser barato.',
        confidence: floor ? 'baja' : conf,
        why: 'La marca es la búsqueda que mejor convierte: perderla por presupuesto es perder leads que ya eran tuyos.'
      },
      head
    );
  }

  if (bl >= TH.budgetLost) {
    const phrase = `Esta campaña ${budgetLostPhrase(bl)}.`;
    if (x.maximize && x.hasTarget === false) {
      const ok = cpl !== null && x.cplMax !== null && cpl <= x.cplMax;
      return done(
        'presupuesto_diseno',
        `${phrase} Con «maximizar conversiones» sin objetivo, Google gasta todo el presupuesto del día: estar limitada es el diseño, no un fallo. Solo importa si el CPL está dentro del máximo.`,
        ok && head
          ? { what: `Solo si el cliente quiere más leads: subir el presupuesto diario${x.budgetDaily ? ` (hoy ${fmtMoney(x.budgetDaily, x.currency)})` : ''} por tramos del 10-20 % y mirar el CPL tras dos semanas.`, cost: `Recuperar lo perdido costaría ${headCost(head)}.`, confidence: lower(conf), why: `El CPL de 30 días (${fmtMoney(cpl!, x.currency)}) está dentro del máximo (${fmtMoney(x.cplMax!, x.currency)}).` }
          : floor
            ? floorAction
            : null,
        head
      );
    }
    if (x.month.conversions <= 0) return done('presupuesto_caro', `${phrase} Pero en 30 días no ha conseguido ningún lead: más presupuesto sería más gasto sin resultado.`, { what: 'No subir el presupuesto. Primero averiguar por qué no convierte (términos, anuncios, página de destino y medición).', cost: 'Nada en Google Ads; tiempo del gestor.', confidence: conf, why: `Gastó ${fmtMoney(x.month.cost, x.currency)} en 30 días sin leads.` }, head);
    if (cpl !== null && x.cplMax !== null && cpl > x.cplMax)
      return done('presupuesto_caro', `${phrase} Pero cada lead ya cuesta ${fmtMoney(cpl, x.currency)}, más que el máximo de ${fmtMoney(x.cplMax, x.currency)}: los leads de más saldrían aún más caros.`, { what: 'No subir el presupuesto. Primero bajar el CPL (términos que no convierten, anuncios, página) o mover presupuesto de esta campaña a una con margen.', cost: 'Nada en Google Ads; tiempo del gestor.', confidence: conf, why: 'El lead adicional siempre cuesta más que el medio: si el medio ya pasa del máximo, subir empeora el CPL.' }, head);
    const unknownTarget = x.hasTarget === null ? ' No sabemos si la campaña tiene objetivo de CPA: compruébalo en Google Ads antes de hablar con el cliente.' : '';
    const noMax = x.cplMax === null;
    // R2: con «menos del 10 %» no hay cifra, pero sí acción (y no va la última).
    if (!head && floor) return done('presupuesto', `${phrase} Sale en menos de 10 de cada 100 búsquedas en las que podía salir.${unknownTarget}`, floorAction, null);
    // Fable (§2): con objetivo de CPA y limitada por presupuesto, apretar el objetivo da leads más baratos con el mismo dinero.
    const freeLever = x.hasTarget === true ? ' Alternativa sin coste: bajar el objetivo de CPA un 10 % (más leads con el mismo dinero, quizá algo menos de volumen).' : '';
    return done(
      'presupuesto',
      noMax
        ? `${phrase} El CPL de 30 días (${cpl !== null ? fmtMoney(cpl, x.currency) : '—'}) no tiene máximo con el que compararlo: antes de pedir más presupuesto, fija el CPL máximo en el acuerdo con el cliente.${unknownTarget}`
        : `${phrase} El CPL de 30 días (${cpl !== null ? fmtMoney(cpl, x.currency) : '—'}) está dentro del máximo (${fmtMoney(x.cplMax!, x.currency)}): es un argumento para pedir más presupuesto al cliente.${unknownTarget}`,
      head
        ? {
            what: `Proponer al cliente subir el presupuesto diario${x.budgetDaily ? ` de ${fmtMoney(x.budgetDaily, x.currency)}` : ''} por tramos del 10-20 %, con este argumento: hoy ${budgetLostPhrase(bl)}.${freeLever}`,
            cost: `Recuperar lo perdido costaría ${headCost(head)}. Como mucho, si además mejorara el ranking: +${pctInt(head.ceilingImpressionsUp)} % de impresiones.`,
            confidence: noMax ? 'baja' : x.month.conversions < 10 ? lower(conf) : conf,
            why: 'Con más presupuesto la campaña entra en más subastas, pero sigue perdiendo por ranking la misma parte: lo esperable es menos que todo lo perdido, y el clic de más suele salir más caro.'
          }
        : null,
      head
    );
  }

  const recentImpressions = x.weeks.slice(-2).reduce((s, wk) => s + wk.impressions, 0);
  const rankUp = t.rankLostDelta !== null && t.rankLostDelta >= TH.rankRise && recentImpressions >= TH.rankRiseMinImpressions;
  const rankUpText = t.rankLostDelta !== null ? per100(t.rankLostDelta, 'más', 'menos') : '';
  // Tanda 6.2 · cambios propios antes de culpar a la competencia: bajar el objetivo o la puja da la misma firma.
  if (rankUp && bidChanges.length)
    return done(
      'cambio_propio',
      `En las últimas 2 semanas la campaña pierde por ranking ${rankUpText}, y se cambió la puja o el objetivo ${changesText(bidChanges)}. Antes de culpar a la competencia: si se bajó el objetivo o la puja, ese cambio lo explica.`,
      { what: 'Mirar en el historial de cambios qué se cambió esos días. Si se bajó la puja o el objetivo, decidir con el cliente si se deshace; si se subió, esperar 2 semanas a que la campaña se asiente.', cost: 'Ninguno para comprobarlo.', confidence: lower(conf), why: 'La pérdida por ranking depende de la puja: un cambio propio reciente es la explicación más sencilla.' }
    );
  // Tanda 6.2 · marca: casi no se debería perder por ranking.
  if (x.brand && rl >= TH.brandRankLost)
    return done(
      'marca_ranking',
      `Esta campaña de marca ${rankLostPhrase(rl)}. En marca casi no se debería perder por ranking: o alguien puja por tu marca con más fuerza, o la puja o el objetivo de la campaña de marca son demasiado bajos.`,
      { what: 'Mirar la subasta de la marca (quién aparece) y subir la puja o el objetivo de la campaña de marca. Si un competidor usa tu marca en sus anuncios, valorar una reclamación de marca a Google.', cost: 'Poco: el clic de marca suele ser barato.', confidence: lower(conf), why: 'Quien busca tu marca ya te ha elegido: cada búsqueda que pierdes ahí es un lead casi seguro que se va.' }
    );
  // R4 (Fable): ranking que sube, clic más caro y menos veces arriba es también la firma de una bajada de calidad. Si el
  // nivel de calidad baja, es calidad (no se recomienda pagar más).
  const qDrop = typeof x.qualityNow === 'number' && typeof x.qualityBefore === 'number' && x.qualityNow <= x.qualityBefore - 0.5;
  if (rankUp && !qDrop && t.cpcRatio !== null && t.cpcRatio >= TH.cpcRise && t.topDelta !== null && t.topDelta <= TH.topDrop) {
    const check = changes === null ? 'Comprueba antes que no se cambió el objetivo ni las pujas en estas 2 semanas. ' : 'En el historial no hay cambios de puja ni de objetivo en estas 2 semanas. ';
    return done(
      'competencia',
      `Otro anunciante puja más fuerte: en las últimas 2 semanas la campaña ${rankLostPhrase(rl)}, el clic cuesta un ${pctInt(t.cpcRatio - 1)} % más y sale menos veces arriba del todo.`,
      { what: `${check}Decidir con el cliente si compensa pagar más por clic para recuperar posiciones. Si sí: subir el objetivo de CPA (o la puja) un 10-20 %; si no: aceptar menos volumen y vigilar el CPL.`, cost: `Subir un 10-20 % el objetivo suele encarecer el clic en la misma proporción: unos ${fmtMoney(x.month.cost * 0.1, x.currency)}-${fmtMoney(x.month.cost * 0.2, x.currency)} más al mes con el mismo volumen.`, confidence: lower(conf), why: 'Ranking que sube, CPC que sube y menos veces arriba a la vez, con el nivel de calidad estable, es la firma de más competencia.' }
    );
  }
  if (rankUp && qDrop)
    return done('calidad', `La campaña pierde subastas por ranking y su nivel de calidad baja (de ${x.qualityBefore!.toFixed(1).replace('.', ',')} a ${x.qualityNow!.toFixed(1).replace('.', ',')}): Google ve el anuncio o la página menos relevantes que antes.`, { what: 'Revisar los anuncios y la página de destino de esta campaña (que respondan a lo que se busca y que la página cargue bien). No subir la puja para compensar.', cost: 'Nada en Google Ads; tiempo del gestor o de la web.', confidence: lower(conf), why: 'Con mejor nivel de calidad se gana la misma posición pagando menos por clic.' });
  if (t.impressionsRatio !== null && t.impressionsRatio <= TH.impressionsDrop && t.isDelta !== null && Math.abs(t.isDelta) < TH.shareStable) {
    const drop = pctInt(1 - t.impressionsRatio);
    // Fable (§2) y 6.2: las búsquedas en las que puede salir también bajan si se pausan palabras o se añaden negativas.
    if (coverChanges.length)
      return done('mercado', `Hay un ${drop} % menos de impresiones a la semana con la campaña saliendo en la misma parte de las búsquedas, pero se tocaron palabras, negativas, zona u horario ${changesText(coverChanges)}: puede ser eso y no la demanda.`, { what: 'Mirar esos cambios en el historial: si se pausaron palabras o se añadieron negativas, la bajada es propia. Si no, explicárselo al cliente como bajada de demanda.', cost: 'Ninguno.', confidence: 'baja', why: 'Pausar palabras o añadir negativas reduce las búsquedas en las que se puede salir, igual que una bajada de la demanda.' });
    return done(
      'mercado',
      `Hay un ${drop} % menos de impresiones a la semana, pero la campaña sigue saliendo en la misma parte de las búsquedas: baja la demanda, no la cuenta${changes === null ? ' (si no se pausaron palabras ni se añadieron negativas en esas semanas)' : ''}.`,
      { what: 'Nada que cambiar en la cuenta. Explicárselo al cliente con este dato (temporada, festivos o menos interés).', cost: 'Ninguno.', confidence: changes === null ? lower(conf) : conf, why: `Si la cuota se mantiene y las impresiones caen, lo que cae es el número de búsquedas${changes === null ? '' : ' (y en el historial no hay palabras pausadas ni negativas nuevas)'}.` }
    );
  }
  if (rl > TH.rankTooHighWithTarget && x.hasTarget === true && !rankUp)
    return done('objetivo_exigente', `La campaña ${rankLostPhrase(rl)}. Con objetivo de CPA es normal perder entre 4 y 7 de cada 10 por ranking, pero no más: el objetivo es tan exigente que la campaña casi no entra en las subastas.`, { what: 'Revisar con el cliente si el objetivo de CPA es realista. Subirlo un 10-20 % y mirar volumen y CPL tras 2 semanas.', cost: 'El clic saldrá algo más caro; a cambio, más volumen.', confidence: lower(conf), why: 'Un objetivo por debajo de lo que cuesta de verdad un lead deja la campaña casi parada.' });
  if (rl >= TH.rankNormalWithTarget && x.hasTarget === true && !rankUp)
    return done('ranking_normal', `La campaña ${rankLostPhrase(rl)}. Con objetivo de CPA es normal perder entre 4 y 7 de cada 10 por ranking: Google no puja donde el lead saldría caro.`, null);
  if (rankUp)
    return done('ranking_sube', `La campaña ${rankLostPhrase(rl)} y pierde por ranking ${rankUpText} que su media, sin que suba el CPC ni baje la calidad lo bastante para saber por qué.`, { what: 'Vigilar dos semanas más. Si sigue subiendo, mirar la subasta (quién aparece) y el nivel de calidad.', cost: 'Ninguno.', confidence: 'baja', why: 'Una sola señal no basta para elegir entre competencia y calidad.' });
  const lostText = `Pierde ${bl > 0.02 ? `${pctInt(bl)} de cada 100 por presupuesto` : ''}${bl > 0.02 && rl > 0.02 ? ' y ' : ''}${rl > 0.02 ? `${pctInt(rl)} de cada 100 por ranking` : ''}`;
  // Sin tendencia calculable no se afirma «en la línea de sus semanas anteriores» (revisor).
  const tail = t.rankLostDelta === null ? ': aún no hay semanas suficientes para compararlo con su media.' : ', en la línea de sus semanas anteriores: nada que mover por la cuota.';
  return done('estable', bl > 0.02 || rl > 0.02 ? `${lostText}${tail}` : 'Sale en casi todas las búsquedas en las que puede salir.', null);
}
