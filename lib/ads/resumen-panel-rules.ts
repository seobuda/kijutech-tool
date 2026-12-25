// Google Ads · Resumen de la cuenta · «panel de la cuenta» (4 dic 2026; docs/ads/REFERENCIA-PANEL-2026-12-04.md): reglas
// PURAS de las tarjetas del panel. Sin servidor ni consultas: las usan la carga (lib/ads/resumen-panel.ts), las tarjetas
// (cuentas/[accountId]/resumen-panel.tsx) y las pruebas (tests/ads-resumen-panel.test.ts).
//
// Reglas de honestidad que se repiten en todas:
//  - Lo que no hay datos para afirmar no se afirma (ni un cero falso ni un porcentaje sobre una base de cero).
//  - Los repartos en porcentaje suman siempre 100 (redondeo por restos mayores), para que la barra y la leyenda cuadren.
//  - Con pocas unidades en el periodo anterior, el cambio se da en unidades («+2»), no en porcentaje (de 1 a 2 es «+100 %»).
import { day, money, num } from '@/lib/ads/format';
import { changeLabel } from '@/lib/ads/glossary';
import { PMAX_MIXED_SHARE, recGroup, type RecGroup } from '@/lib/ads/audit-rules';
import { deltaText, METRICS, type Tone } from '@/lib/ads/metric-rules';
import type { MaturePeriod } from '@/lib/ads/periodo';
import type { WhyLink } from '@/lib/ads/why-rules';

// --- Datos que llegan de la carga (lib/ads/resumen-panel.ts) -------------------------------------------------------------

/** Una palabra clave con su suma del periodo. `name` solo viene relleno en las que se enseñan (las de más gasto). */
export type PanelKeyword = { id: string; name: string; cost: number; clicks: number; conversions: number; cpl: number | null };
/** «sin_descargar»: aún no hay detalle por palabra; «solo_pmax»: la cuenta no tiene campañas de Búsqueda. */
export type PanelKeywords = { state: 'ok' | 'sin_descargar' | 'solo_pmax'; rows: PanelKeyword[]; from: string; to: string; coverageFrom: string | null; lastDay: string | null };
export type PanelSegment = { device: string; network: string; cost: number; impressions: number };
export type PanelSegments = { state: 'ok' | 'sin_descargar'; rows: PanelSegment[]; coverageFrom: string | null; lastDay: string | null };
export type PanelPeriod = { cost: number; conversions: number };
export type PanelCampaign = { id: string; name: string; before: PanelPeriod | null; after: PanelPeriod | null };
export type PanelWhyLink = Pick<WhyLink, 'key' | 'label' | 'kind' | 'before' | 'after' | 'change' | 'significant' | 'good'>;
export type PanelWhy = {
  /** «los 30 días hasta el 1 dic frente a los 30 anteriores (sin los 2 últimos…)». */
  periodLabel: string;
  /** Días sin datos o en curso en alguno de los dos periodos: no se compara. */
  gap: boolean;
  /** false: no se pudo leer el periodo anterior por campaña. */
  hasPrev: boolean;
  campaigns: PanelCampaign[];
  /** La cadena del «¿por qué?» de las conversiones (el primero es el resultado); null si no se puede comparar. */
  chain: PanelWhyLink[] | null;
  headline: string | null;
};
export type PanelChangeGroup = { resourceType: string | null; operation: string | null; n: number };
export type PanelAudit = {
  /** Fecha de la auditoría vigente; null = la cuenta aún no tiene auditoría. */
  date: string | null;
  counts: { bien: number; mal: number; confirmar: number; noComprobado: number; regressed: number };
  top: { id: string; label: string; title: string }[];
};
export type PanelQualityRow = { qs: number | null; impressions: number; predictedCtr: string | null; creative: string | null; postClick: string | null };
export type PanelQuality = { day: string | null; rows: PanelQualityRow[] };
export type PanelLanding = {
  url: string;
  cost7d: number;
  checkedAt: string | null;
  /** true bien, false falló, null no comprobable (o sin comprobar todavía). */
  ok: boolean | null;
  status: string | null;
  failures: number;
  formStatus: string | null;
  formFailures: number;
  /** El destino del formulario resuelve (null: no se sabe o no hay formulario). */
  endpointOk: boolean | null;
};

/**
 * Recomendaciones de Google: la última foto semanal de la auditoría (fuente «recomendaciones»), no del periodo elegido.
 *  - «sin_descargar»: la auditoría aún no las ha pedido para esta cuenta;
 *  - «no_comprobado»: la última descarga falló: no se afirma nada (ni un 0 % ni «sin pendientes»);
 *  - «ok»: el nivel de optimización (0-1; null si Google no lo da) y cuántas hay pendientes de cada tipo (código de Google).
 */
export type PanelRecommendations = { state: 'sin_descargar' } | { state: 'no_comprobado'; at: string } | { state: 'ok'; at: string; score: number | null; types: { type: string; n: number }[] };
/** Una red de las campañas de Máximo rendimiento en el periodo. `label` null = la herramienta no reconoce ese código. */
export type PanelPmaxRow = { network: string; label: string | null; cost: number; impressions: number; conversions: number };
/** «sin_pmax»: la cuenta no tiene campañas de Máximo rendimiento; «sin_descargar»: aún no hay detalle por red. */
export type PanelPmax = { state: 'ok' | 'sin_descargar' | 'sin_pmax'; campaigns: number; rows: PanelPmaxRow[]; coverageFrom: string | null; lastDay: string | null };

/**
 * Las fechas de una tarjeta. `q` es siempre lo pedido en el selector (para los enlaces), no el recorte.
 * `mature`: true = periodo de cifras maduras (R2), que puede no coincidir con lo pedido; false = las fechas pedidas tal cual.
 */
export type PanelRange = { key: string; from: string; to: string; days: number; q: { p?: string; desde?: string; hasta?: string; comparar?: string }; mature?: boolean };

/** Cómo nombran las tarjetas su periodo: «en los últimos 30 días», «9 cambios en 30 días», «no cubre los 30 días». */
export function panelWords(p?: PanelRange | null): { last: string; within: string; all: string } {
  if (!p) return { last: 'los últimos 30 días', within: 'en 30 días', all: 'los 30 días' };
  // Cifras maduras: fechas exactas. «Este mes» o «los últimos 30 días» afirmarían días que se han dejado fuera.
  if (p.mature) {
    return {
      last: p.from === p.to ? `el ${day(p.from)}` : `el periodo del ${day(p.from)} al ${day(p.to)}`,
      within: 'en el periodo',
      all: p.days === 1 ? 'el único día maduro' : `los ${p.days} días maduros`
    };
  }
  if (p.key === 'mes') return { last: 'este mes', within: 'este mes', all: 'todo el mes' };
  if (p.key === 'mes_pasado') return { last: 'el mes pasado', within: 'el mes pasado', all: 'todo el mes pasado' };
  if (p.key === 'custom') return { last: p.from === p.to ? `el ${day(p.from)}` : `el periodo del ${day(p.from)} al ${day(p.to)}`, within: 'en el periodo', all: 'todo el periodo' };
  return { last: `los últimos ${p.days} días`, within: `en ${p.days} días`, all: `los ${p.days} días` };
}

/** Lo que se carga siempre, haya o no días maduros. Cada pieza es null si su lectura falló («No se pudo cargar»). */
export type ResumenPanelBase = {
  accountId: string;
  /** Momento de la carga (ISO): para decir de cuándo es la última comprobación de las páginas de destino. */
  now: string;
  currency: string | null;
  /** Regla de fechas (R2): lo pedido, lo que cuenta y los días que se dejan fuera. */
  maturity: MaturePeriod;
  /** Los cambios son operativos: las fechas pedidas, sin recortar. null = los últimos 30 días hasta ahora. */
  changesPeriod: PanelRange | null;
  why: PanelWhy | null;
  changes: PanelChangeGroup[] | null;
  audit: PanelAudit | null;
  quality: PanelQuality | null;
  landings: PanelLanding[] | null;
  recommendations: PanelRecommendations | null;
};

export type ResumenPanelReady = ResumenPanelBase & {
  status: 'ready';
  /** El periodo maduro: el de palabras clave, dispositivos y redes, y Máximo rendimiento. */
  period: PanelRange;
  keywords: PanelKeywords | null;
  segments: PanelSegments | null;
  pmax: PanelPmax | null;
};

/** Lo pedido aún no tiene días maduros: estas tarjetas no se han consultado (null aquí no es un fallo de lectura). */
export type ResumenPanelPending = ResumenPanelBase & {
  status: 'pending';
  period: null;
  keywords: null;
  segments: null;
  pmax: null;
};

/** Todo lo que pinta el panel. */
export type ResumenPanelData = ResumenPanelReady | ResumenPanelPending;

// --- Utilidades ----------------------------------------------------------------------------------------------------------

/**
 * Reparto en porcentajes enteros que SUMAN 100 (método de los restos mayores). Valores negativos o no finitos cuentan 0.
 * Si todo es 0 no hay reparto: devuelve ceros (quien llama dice «sin datos», no enseña una barra).
 */
export function percentShares(values: number[]): number[] {
  const clean = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = clean.reduce((s, v) => s + v, 0);
  if (total <= 0) return clean.map(() => 0);
  const exact = clean.map((v) => (v / total) * 100);
  const out = exact.map((v) => Math.floor(v));
  let left = 100 - out.reduce((s, v) => s + v, 0);
  const order = exact.map((v, i) => ({ i, rest: v - Math.floor(v) })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k].i]++;
  return out;
}

// --- Palabras clave que más gastan ----------------------------------------------------------------------------------------

export type TopKeyword = PanelKeyword & { /** Ancho de la barra: gasto frente a la que más gasta (0-100). */ bar: number; /** Parte del gasto de todas las palabras (0-1). */ share: number };

/** Las `n` palabras clave de más gasto (solo las que gastaron), con su barra proporcional a la primera. */
export function topKeywords(rows: PanelKeyword[], n = 5): { items: TopKeyword[]; spending: number; totalCost: number } {
  const spending = rows.filter((r) => r.cost > 0).sort((a, b) => b.cost - a.cost || b.conversions - a.conversions || a.name.localeCompare(b.name));
  const totalCost = spending.reduce((s, r) => s + r.cost, 0);
  const max = spending[0]?.cost ?? 0;
  return { items: spending.slice(0, n).map((r) => ({ ...r, bar: max > 0 ? Math.max(2, Math.round((r.cost / max) * 100)) : 0, share: totalCost > 0 ? r.cost / totalCost : 0 })), spending: spending.length, totalCost };
}

// --- Ritmo del mes ------------------------------------------------------------------------------------------------------

export type PaceCard = {
  spent: number;
  projection: number | null;
  reference: { amount: number; mode: 'acuerdo' | 'presupuestos' } | null;
  /** Avance de la barra: gastado y proyectado frente a la referencia (0-100; null sin referencia). */
  spentBar: number | null;
  projectedBar: number | null;
  /** «+12 %» / «−8 %» de la proyección frente a la referencia; null si no se afirma. */
  deviation: string | null;
  over: boolean;
  /** Por qué no se afirma el ritmo (sin referencia, cambio reciente de presupuesto, mes sin días completos). */
  note: string | null;
};

export function paceCard(r: { spentMonth: number; projection: number | null; reference: { amount: number; mode: 'acuerdo' | 'presupuestos' } | null; paceRatio: number | null; paceComplete: boolean; pacePending: boolean; paceEarly?: boolean }): PaceCard {
  const ref = r.reference && r.reference.amount > 0 ? r.reference : null;
  const bar = (v: number) => (ref ? Math.max(0, Math.min(100, Math.round((v / ref.amount) * 100))) : null);
  const affirm = Boolean(ref && r.paceRatio !== null && !r.pacePending);
  const dev = affirm ? Math.round((r.paceRatio! - 1) * 100) : null;
  const note = !ref
    ? 'Sin presupuesto de referencia: ni acuerdo con presupuesto mensual ni presupuestos diarios de los que sacarlo. No se afirma si va por encima o por debajo.'
    : r.paceEarly
      ? r.paceComplete ? null : 'Faltan días por descargar este mes.' // la fila de la proyección ya dice que es pronto
    : r.pacePending
      ? 'El presupuesto cambió hace menos de 3 días completos: la proyección aún no es fiable y no se compara.'
      : r.paceRatio === null
        ? 'Aún no hay días completos este mes para proyectar.'
        : !r.paceComplete
          ? 'Faltan días por descargar este mes: la proyección puede moverse.'
          : null;
  return { spent: r.spentMonth, projection: r.projection, reference: ref, spentBar: bar(r.spentMonth), projectedBar: r.projection === null ? null : bar(r.projection), deviation: dev === null ? null : deltaText({ value: dev, unit: '%' }), over: dev !== null && dev > 0, note };
}

// --- Campañas: cambio frente al periodo anterior -------------------------------------------------------------------------

/**
 * Cambio entre dos periodos, honesto:
 *  - «pct»: % relativo (solo con base suficiente en el periodo anterior);
 *  - «abs»: diferencia en unidades (base pequeña: un porcentaje engañaría);
 *  - «nuevo»: antes 0 y ahora algo (no hay porcentaje sobre cero);
 *  - «igual»: sin cambio (incluye 0 → 0).
 * null si falta alguno de los dos datos.
 */
export type PeriodChange = { kind: 'pct'; value: number; text: string; arrow: 'up' | 'down' } | { kind: 'abs'; value: number; text: string; arrow: 'up' | 'down' } | { kind: 'nuevo'; text: string; arrow: 'up' } | { kind: 'igual'; text: string; arrow: 'flat' };

export function periodChange(before: number | null | undefined, after: number | null | undefined, minBase: number, unit: (v: number) => string = (v) => num(v)): PeriodChange | null {
  if (before == null || after == null || !Number.isFinite(before) || !Number.isFinite(after)) return null;
  if (before === after) return { kind: 'igual', text: 'igual', arrow: 'flat' };
  if (before === 0) return { kind: 'nuevo', text: 'nuevo (antes 0)', arrow: 'up' };
  if (Math.abs(before) < minBase) {
    const diff = Math.round((after - before) * 100) / 100;
    return { kind: 'abs', value: diff, text: `${diff > 0 ? '+' : '−'}${unit(Math.abs(diff))}`, arrow: diff > 0 ? 'up' : 'down' };
  }
  const p = ((after - before) / Math.abs(before)) * 100;
  const value = Math.abs(p) < 10 ? Math.round(p * 10) / 10 : Math.round(p);
  if (value === 0) return { kind: 'igual', text: 'igual', arrow: 'flat' };
  return { kind: 'pct', value, text: deltaText({ value, unit: '%' }), arrow: value > 0 ? 'up' : 'down' };
}

export type CampaignChange = { id: string; name: string; cost: number; conversions: number; costChange: PeriodChange | null; convChange: PeriodChange | null; /** Solo las conversiones se colorean, y solo fuera del ruido. */ convTone: Tone };

/**
 * Cada campaña con gasto en alguno de los dos periodos, por gasto actual. `compare` = false (días sin datos o sin periodo
 * anterior): se enseñan las cifras actuales sin cambio.
 */
export function campaignChanges(camps: PanelCampaign[], opts: { compare: boolean; currency?: string | null }): CampaignChange[] {
  return camps
    .filter((c) => (c.after?.cost ?? 0) > 0 || (c.before?.cost ?? 0) > 0)
    .map((c) => {
      const after = c.after ?? { cost: 0, conversions: 0 };
      // Una campaña que no existía en el periodo anterior gastó 0 entonces (hay periodo, no hay filas suyas).
      const before = opts.compare ? (c.before ?? { cost: 0, conversions: 0 }) : null;
      const costChange = before ? periodChange(before.cost, after.cost, METRICS.cost.minBase, (v) => money(v, opts.currency)) : null;
      const convChange = before ? periodChange(before.conversions, after.conversions, METRICS.conversions.minBase, (v) => num(v, 1)) : null;
      const convTone: Tone = convChange?.kind === 'pct' && Math.abs(convChange.value) >= METRICS.conversions.noise ? (convChange.value > 0 ? 'good' : 'bad') : 'neutral';
      return { id: c.id, name: c.name, cost: after.cost, conversions: after.conversions, costChange, convChange, convTone };
    })
    .sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));
}

// --- Cambios en la cuenta ------------------------------------------------------------------------------------------------

/** Total de cambios y los `n` tipos principales, con el rótulo de Revisión («Cambio en presupuesto»). */
export function changeSummary(groups: PanelChangeGroup[], n = 3): { total: number; top: { label: string; n: number; pct: number }[]; others: number } {
  const byLabel = new Map<string, number>();
  for (const g of groups) {
    if (!(g.n > 0)) continue;
    const label = changeLabel(g.resourceType, g.operation);
    byLabel.set(label, (byLabel.get(label) ?? 0) + g.n);
  }
  const sorted = [...byLabel.entries()].map(([label, k]) => ({ label, n: k })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
  const total = sorted.reduce((s, x) => s + x.n, 0);
  const top = sorted.slice(0, n);
  return { total, top: top.map((x) => ({ ...x, pct: total > 0 ? Math.round((x.n / total) * 100) : 0 })), others: total - top.reduce((s, x) => s + x.n, 0) };
}

// --- Por dispositivo y red -----------------------------------------------------------------------------------------------

export type SharePart = { label: string; value: number; pct: number };
export type SegmentSplit = { cost: SharePart[]; impressions: SharePart[]; totalCost: number; totalImpressions: number };

/** Tramo que agrupa lo que no cabe. No se llama «Otros»: así se rotula el dispositivo OTHER de Google y se confundirían. */
export const REST_LABEL = 'Resto';

/** Como mucho `max` tramos: los mayores y lo demás en «Resto». Porcentajes que suman 100. Mismo orden en las dos barras. */
function split(rows: PanelSegment[], by: 'device' | 'network', max: number): SegmentSplit {
  const agg = new Map<string, { cost: number; impressions: number }>();
  for (const r of rows) {
    const k = r[by];
    const a = agg.get(k) ?? { cost: 0, impressions: 0 };
    a.cost += Math.max(0, r.cost);
    a.impressions += Math.max(0, r.impressions);
    agg.set(k, a);
  }
  let list = [...agg.entries()].map(([label, v]) => ({ label, ...v })).filter((x) => x.cost > 0 || x.impressions > 0).sort((a, b) => b.cost - a.cost || b.impressions - a.impressions || a.label.localeCompare(b.label));
  if (list.length > max) {
    const rest = list.slice(max - 1);
    list = [...list.slice(0, max - 1), { label: REST_LABEL, cost: rest.reduce((s, x) => s + x.cost, 0), impressions: rest.reduce((s, x) => s + x.impressions, 0) }];
  }
  const costPct = percentShares(list.map((x) => x.cost));
  const impPct = percentShares(list.map((x) => x.impressions));
  return {
    cost: list.map((x, i) => ({ label: x.label, value: x.cost, pct: costPct[i] })),
    impressions: list.map((x, i) => ({ label: x.label, value: x.impressions, pct: impPct[i] })),
    totalCost: list.reduce((s, x) => s + x.cost, 0),
    totalImpressions: list.reduce((s, x) => s + x.impressions, 0)
  };
}

/** Reparto del gasto y de las impresiones por dispositivo y por red (las etiquetas ya vienen en español). */
export function segmentSplits(rows: PanelSegment[], max = 4): { devices: SegmentSplit; networks: SegmentSplit } {
  return { devices: split(rows, 'device', max), networks: split(rows, 'network', max) };
}

// --- Canales de Máximo rendimiento ---------------------------------------------------------------------------------------

/** Código con el que Google da lo que no separa por red. */
const MIXED_NETWORK = 'MIXED';
/** Tramo que agrupa en la barra las redes que la herramienta no reconoce (cada una se enseña además aparte, con su código). */
export const UNKNOWN_NETWORKS_LABEL = 'Redes sin reconocer';

export type PmaxTotals = { cost: number; impressions: number; conversions: number };
export type PmaxPart = PmaxTotals & { label: string; /** false: el tramo «Redes sin reconocer». */ known: boolean; pct: PmaxTotals };
export type PmaxCard =
  /** Sin gasto ni impresiones de Máximo rendimiento en el periodo. */
  | { kind: 'vacio' }
  /** Google lo da (casi) todo como «mixto»: no hay reparto que enseñar. `mixedPct` = parte que no separa (90-100). */
  | { kind: 'mixto'; totals: PmaxTotals; mixedPct: number; /** true: medido en gasto; false: en impresiones (no hubo gasto). */ byCost: boolean }
  | {
      kind: 'reparto';
      totals: PmaxTotals;
      /** Por gasto; «Redes sin reconocer», si las hay, al final. Los porcentajes de cada cifra suman 100 (0 si su total es 0). */
      parts: PmaxPart[];
      /** Las redes sin reconocer, una a una con el código de Google: nunca se suman a Display ni a Búsqueda. */
      unknown: (PmaxTotals & { network: string })[];
      /** Parte del gasto (o de las impresiones) que Google da sin separar, si hay alguna (1-89). */
      mixedPct: number | null;
      byCost: boolean;
    };

/**
 * Reparto de las campañas de Máximo rendimiento entre redes, con las reglas de honestidad del control «Redes de
 * Performance Max» de la auditoría (`ctlPmaxNetworks`): si Google da como «mixto» el 90 % o más (mismo umbral,
 * `PMAX_MIXED_SHARE`), no se pinta un reparto; y una red que la herramienta no reconoce no se cuenta como otra.
 */
export function pmaxChannels(rows: PanelPmaxRow[]): PmaxCard {
  const pos = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  const add = (a: PmaxTotals, r: PmaxTotals): PmaxTotals => ({ cost: a.cost + pos(r.cost), impressions: a.impressions + pos(r.impressions), conversions: a.conversions + pos(r.conversions) });
  const zero: PmaxTotals = { cost: 0, impressions: 0, conversions: 0 };
  const totals = rows.reduce(add, zero);
  if (totals.cost <= 0 && totals.impressions <= 0) return { kind: 'vacio' };
  const byCost = totals.cost > 0;
  const mixed = rows.filter((r) => r.network === MIXED_NETWORK).reduce(add, zero);
  const share = byCost ? mixed.cost / totals.cost : mixed.impressions / totals.impressions;
  if (share >= PMAX_MIXED_SHARE) return { kind: 'mixto', totals, mixedPct: Math.min(100, Math.floor(share * 100 + 1e-9)), byCost };
  const known = new Map<string, PmaxTotals>();
  const unknown = new Map<string, PmaxTotals>();
  for (const r of rows) {
    const m = r.label ? known : unknown;
    const k = r.label ?? r.network;
    m.set(k, add(m.get(k) ?? zero, r));
  }
  type Named = PmaxTotals & { name: string };
  const order = (a: Named, b: Named) => b.cost - a.cost || b.impressions - a.impressions || a.name.localeCompare(b.name);
  const some = (x: PmaxTotals) => x.cost > 0 || x.impressions > 0 || x.conversions > 0;
  const knownList: Named[] = [...known].map(([name, v]) => ({ name, ...v })).filter(some).sort(order);
  const unknownList: Named[] = [...unknown].map(([name, v]) => ({ name, ...v })).filter(some).sort(order);
  const list = [...knownList.map((x) => ({ ...x, known: true })), ...(unknownList.length ? [{ name: UNKNOWN_NETWORKS_LABEL, ...unknownList.reduce(add, zero), known: false }] : [])];
  const pct = { cost: percentShares(list.map((x) => x.cost)), impressions: percentShares(list.map((x) => x.impressions)), conversions: percentShares(list.map((x) => x.conversions)) };
  return {
    kind: 'reparto',
    totals,
    parts: list.map((x, i) => ({ label: x.name, known: x.known, cost: x.cost, impressions: x.impressions, conversions: x.conversions, pct: { cost: pct.cost[i], impressions: pct.impressions[i], conversions: pct.conversions[i] } })),
    unknown: unknownList.map(({ name, ...v }) => ({ network: name, ...v })),
    mixedPct: share > 0 ? Math.max(1, Math.floor(share * 100 + 1e-9)) : null,
    byCost
  };
}

// --- Recomendaciones de Google -------------------------------------------------------------------------------------------

/**
 * Nombre legible de cada tipo de recomendación (el código de Google va en mayúsculas y en inglés). Un tipo que no esté aquí
 * se enseña con su código tal cual: mejor eso que esconderlo. Dos códigos de lo mismo (recurso y extensión) comparten nombre
 * y se suman. Qué grupo le toca a cada uno NO se decide aquí, sino en `recGroup` (lib/ads/audit-rules.ts).
 */
export const REC_LABEL: Record<string, string> = {
  // Higiene útil
  SITELINK_ASSET: 'Añadir enlaces de sitio',
  SITELINK_EXTENSION: 'Añadir enlaces de sitio',
  CALLOUT_ASSET: 'Añadir textos destacados',
  CALLOUT_EXTENSION: 'Añadir textos destacados',
  CALL_ASSET: 'Añadir recurso de llamada',
  CALL_EXTENSION: 'Añadir recurso de llamada',
  STRUCTURED_SNIPPET_ASSET: 'Añadir fragmentos estructurados',
  LEAD_FORM_ASSET: 'Añadir formulario de clientes potenciales',
  IMAGE_ASSET: 'Añadir imágenes',
  RESPONSIVE_SEARCH_AD_ASSET: 'Añadir títulos o descripciones a los anuncios adaptables',
  RESPONSIVE_SEARCH_AD: 'Añadir anuncios adaptables de búsqueda',
  RESPONSIVE_SEARCH_AD_IMPROVE_AD_STRENGTH: 'Mejorar la calidad de los anuncios adaptables',
  IMPROVE_PERFORMANCE_MAX_AD_STRENGTH: 'Mejorar los recursos de Máximo rendimiento',
  IMPROVE_DEMAND_GEN_AD_STRENGTH: 'Mejorar los anuncios de Generación de demanda',
  UPGRADE_LOCAL_CAMPAIGN_TO_PERFORMANCE_MAX: 'Pasar la campaña local a Máximo rendimiento',
  UPGRADE_SMART_SHOPPING_CAMPAIGN_TO_PERFORMANCE_MAX: 'Pasar Shopping inteligente a Máximo rendimiento',
  CONVERSION_TRACKING: 'Configurar el seguimiento de conversiones',
  FIX_CONVERSION_TRACKING: 'Arreglar el seguimiento de conversiones',
  ENHANCED_CONVERSIONS: 'Activar las conversiones mejoradas',
  KEYWORD_CONFLICT: 'Resolver conflictos entre palabras clave y negativas',
  DISPLAY_AND_VIDEO_360_CONFLICT: 'Resolver conflictos con Display y Vídeo 360',
  // Sirven sobre todo al gasto
  CAMPAIGN_BUDGET: 'Subir el presupuesto',
  FORECASTING_CAMPAIGN_BUDGET: 'Subir el presupuesto por previsión de demanda',
  MARGINAL_ROI_CAMPAIGN_BUDGET: 'Subir el presupuesto por retorno esperado',
  MOVE_UNUSED_BUDGET: 'Mover presupuesto sin usar a otra campaña',
  KEYWORD: 'Añadir palabras clave nuevas',
  USE_BROAD_MATCH_KEYWORD: 'Pasar palabras clave a concordancia amplia',
  SEARCH_PARTNERS_OPT_IN: 'Activar los socios de búsqueda',
  DISPLAY_EXPANSION_OPT_IN: 'Activar la expansión a Display',
  TARGET_CPA_OPT_IN: 'Pujar con CPA objetivo',
  MAXIMIZE_CONVERSIONS_OPT_IN: 'Pujar con «maximizar conversiones»',
  MAXIMIZE_CLICKS_OPT_IN: 'Pujar con «maximizar clics»',
  RAISE_TARGET_CPA: 'Subir el CPA objetivo',
  RAISE_TARGET_CPA_BID_TOO_LOW: 'Subir el CPA objetivo (puja demasiado baja)',
  LOWER_TARGET_ROAS: 'Bajar el ROAS objetivo',
  TARGET_ROAS_OPT_IN: 'Pujar con ROAS objetivo',
  MAXIMIZE_CONVERSION_VALUE_OPT_IN: 'Pujar con «maximizar valor de conversión»',
  DYNAMIC_IMAGE_EXTENSION_OPT_IN: 'Activar las imágenes dinámicas',
  OPTIMIZE_AD_ROTATION: 'Optimizar la rotación de anuncios',
  TEXT_AD: 'Añadir anuncios de texto',
  // Otras frecuentes
  KEYWORD_MATCH_TYPE: 'Cambiar el tipo de concordancia de palabras clave',
  PERFORMANCE_MAX_OPT_IN: 'Crear una campaña de Máximo rendimiento',
  PERFORMANCE_MAX_FINAL_URL_OPT_IN: 'Activar la expansión de URL final en Máximo rendimiento',
  SET_TARGET_CPA: 'Fijar un CPA objetivo',
  SET_TARGET_ROAS: 'Fijar un ROAS objetivo',
  LOWER_TARGET_CPA: 'Bajar el CPA objetivo',
  RAISE_TARGET_ROAS: 'Subir el ROAS objetivo',
  REFRESH_CUSTOMER_MATCH_LIST: 'Actualizar la lista de clientes',
  CUSTOM_AUDIENCE_OPT_IN: 'Añadir audiencias personalizadas',
  // 12 dic 2026: vistos en crudo en producción (Flippo).
  FORECASTING_SET_TARGET_CPA: 'Fijar un CPA objetivo por previsión',
  FORECASTING_SET_TARGET_ROAS: 'Fijar un ROAS objetivo por previsión',
  SHOPPING_FIX_DISAPPROVED_PRODUCTS: 'Corregir productos rechazados de Shopping'
};

/** Sin traducción, el código de Google tal cual. */
export const recLabel = (type: string) => REC_LABEL[type] ?? type;

export const REC_GROUP_INFO: Record<RecGroup, { title: string; hint: string }> = {
  util: { title: 'Higiene útil', hint: 'aplicar a mano' },
  gasto: { title: 'Sirven sobre todo al gasto', hint: 'descartar con motivo' },
  otras: { title: 'Otras', hint: 'para mirar, sin juicio' }
};
/** Días a partir de los cuales la foto (que se refresca cada 7) ya no se da por reciente. */
export const REC_STALE_DAYS = 10;

export type RecLine = { label: string; n: number };
export type RecommendationsCard = {
  /** Nivel de optimización de Google en porcentaje entero (0-100); null si Google no lo da. */
  scorePct: number | null;
  /** Recomendaciones pendientes en total. */
  total: number;
  /** Los tres grupos del cribado, siempre en este orden (un grupo vacío lleva total 0). */
  groups: { key: RecGroup; title: string; hint: string; total: number; types: RecLine[] }[];
  /** La foto tiene más de `REC_STALE_DAYS` días: puede no ser lo pendiente hoy. */
  stale: boolean;
};

/** El cribado es el de la auditoría (`recGroup` de audit-rules.ts): aquí solo se cuenta y se rotula. */
export function recommendationsCard(r: { at: string; score: number | null; types: { type: string; n: number }[] }, now: Date | string = new Date()): RecommendationsCard {
  const by: Record<RecGroup, Map<string, number>> = { util: new Map(), gasto: new Map(), otras: new Map() };
  for (const t of r.types) {
    if (!t.type || !(t.n > 0)) continue;
    const m = by[recGroup(t.type)];
    const label = recLabel(t.type);
    m.set(label, (m.get(label) ?? 0) + t.n);
  }
  const groups = (['util', 'gasto', 'otras'] as const).map((key) => {
    const types = [...by[key]].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
    return { key, ...REC_GROUP_INFO[key], total: types.reduce((s, t) => s + t.n, 0), types };
  });
  const score = r.score !== null && Number.isFinite(r.score) ? Math.max(0, Math.min(100, Math.round(r.score * 100))) : null;
  const nowMs = typeof now === 'string' ? Date.parse(now) : now.getTime();
  const age = nowMs - Date.parse(r.at);
  return { scorePct: score, total: groups.reduce((s, g) => s + g.total, 0), groups, stale: Number.isFinite(age) && age > REC_STALE_DAYS * 86_400_000 };
}

// --- Auditoría -----------------------------------------------------------------------------------------------------------

export type AuditCard = { total: number; checked: number; bien: number; mal: number; confirmar: number; noComprobado: number; regressed: number; /** bien · a corregir · por confirmar · sin comprobar; suman 100. */ pct: { bien: number; mal: number; confirmar: number; noComprobado: number } };

/** Recuento de la auditoría vigente. No se calcula una «nota» única (patrón del módulo: no reducir la cuenta a un número). */
export function auditCard(a: PanelAudit): AuditCard {
  const c = a.counts;
  const total = c.bien + c.mal + c.confirmar + c.noComprobado;
  const [bien, mal, confirmar, noComprobado] = percentShares([c.bien, c.mal, c.confirmar, c.noComprobado]);
  return { total, checked: total - c.noComprobado, bien: c.bien, mal: c.mal, confirmar: c.confirmar, noComprobado: c.noComprobado, regressed: c.regressed, pct: { bien, mal, confirmar, noComprobado } };
}

// --- Nivel de calidad ----------------------------------------------------------------------------------------------------

export type QualityBand = { key: 'bajo' | 'medio' | 'alto'; label: string; pct: number; keywords: number };
export type QualityComponent = { key: 'predictedCtr' | 'creative' | 'postClick'; label: string; above: number; average: number; below: number };
export type QualityCard = {
  /** Media ponderada por impresiones (por palabra si ninguna tuvo impresiones); null si ninguna palabra tiene nota. */
  avg: number | null;
  withQs: number;
  total: number;
  /** true: ponderado por impresiones; false: por número de palabras (ninguna tenía impresiones). */
  byImpressions: boolean;
  bands: QualityBand[];
  /** Reparto de cada componente (por encima / en la media / por debajo; suman 100). Sin datos del componente, no sale. */
  components: QualityComponent[];
};

const COMPONENT_LABEL: Record<QualityComponent['key'], string> = { predictedCtr: 'CTR esperado', creative: 'Relevancia del anuncio', postClick: 'Experiencia en la página' };

export function qualityCard(rows: PanelQualityRow[]): QualityCard {
  const withQs = rows.filter((r): r is PanelQualityRow & { qs: number } => r.qs != null && Number.isFinite(r.qs));
  const byImpressions = withQs.some((r) => r.impressions > 0);
  const w = (r: PanelQualityRow) => (byImpressions ? Math.max(0, r.impressions) : 1);
  const weight = withQs.reduce((s, r) => s + w(r), 0);
  const avg = weight > 0 ? Math.round((withQs.reduce((s, r) => s + r.qs * w(r), 0) / weight) * 10) / 10 : null;
  const band = (lo: number, hi: number) => withQs.filter((r) => r.qs >= lo && r.qs <= hi);
  const groups = [band(1, 3), band(4, 6), band(7, 10)];
  const pcts = percentShares(groups.map((g) => g.reduce((s, r) => s + w(r), 0)));
  const bands: QualityBand[] = [
    { key: 'bajo', label: '1 a 3', pct: pcts[0], keywords: groups[0].length },
    { key: 'medio', label: '4 a 6', pct: pcts[1], keywords: groups[1].length },
    { key: 'alto', label: '7 a 10', pct: pcts[2], keywords: groups[2].length }
  ];
  const components: QualityComponent[] = [];
  for (const key of ['predictedCtr', 'creative', 'postClick'] as const) {
    const sum = (v: string) => withQs.filter((r) => r[key] === v).reduce((s, r) => s + w(r), 0);
    const [above, average, below] = percentShares([sum('ABOVE_AVERAGE'), sum('AVERAGE'), sum('BELOW_AVERAGE')]);
    if (above + average + below === 100) components.push({ key, label: COMPONENT_LABEL[key], above, average, below });
  }
  return { avg, withQs: withQs.length, total: rows.length, byImpressions, bands, components };
}

// --- Páginas de destino --------------------------------------------------------------------------------------------------

export type LandingProblem = { url: string; cost7d: number; reason: string };
export type LandingCard = {
  /** URL con gasto que la herramienta vigila. */
  watched: number;
  /** De ellas, las que se han podido comprobar (respondieron bien o mal). */
  checked: number;
  /** Comprobadas que responden bien y conservan su formulario. */
  ok: number;
  problems: LandingProblem[];
  /** Fallaron una vez: se confirma en la siguiente comprobación (aún no es «problema», pero tampoco «bien»). */
  toConfirm: number;
  /** Respondieron con un bloqueo a robots (403, 429…): no se sabe. */
  unverifiable: number;
  /** Aún sin ninguna comprobación. */
  pending: number;
  /** La comprobación más reciente de todas (ISO); null si no hay ninguna. */
  lastCheckedAt: string | null;
  /** La más reciente es de hace más de 24 h: lo que se enseña puede no ser el estado de ahora. */
  stale: boolean;
  /** Rojo con algún problema; verde SOLO si todo lo comprobado responde bien y la comprobación es reciente; si no, neutro. */
  tone: Tone;
};

/** Antigüedad a partir de la cual la última comprobación ya no se da por reciente. */
export const LANDING_STALE_MS = 24 * 3_600_000;

/** Mismos criterios que las reglas del módulo: caída = 2 fallos seguidos; formulario = 2 comprobaciones seguidas sin él. */
export function landingCard(rows: PanelLanding[], now: Date | string = new Date()): LandingCard {
  const problems: LandingProblem[] = [];
  let checked = 0;
  let toConfirm = 0;
  let unverifiable = 0;
  let pending = 0;
  let last: string | null = null;
  for (const l of rows) {
    if (!l.checkedAt) {
      pending++;
      continue;
    }
    if (!last || Date.parse(l.checkedAt) > Date.parse(last)) last = l.checkedAt;
    if (l.ok === null) {
      unverifiable++;
      continue;
    }
    checked++;
    if (l.ok === false) {
      if (l.failures >= 2) problems.push({ url: l.url, cost7d: l.cost7d, reason: `no responde${l.status ? ` (${l.status})` : ''}` });
      else toConfirm++;
    } else if (l.formFailures >= 2 && l.formStatus === 'sin_formulario') problems.push({ url: l.url, cost7d: l.cost7d, reason: 'carga, pero ya no tiene formulario' });
    else if (l.formFailures >= 2 && l.formStatus === 'con_formulario' && l.endpointOk === false) problems.push({ url: l.url, cost7d: l.cost7d, reason: 'el destino del formulario no responde' });
  }
  problems.sort((a, b) => b.cost7d - a.cost7d || a.url.localeCompare(b.url));
  const nowMs = typeof now === 'string' ? Date.parse(now) : now.getTime();
  const stale = last !== null && Number.isFinite(nowMs) && nowMs - Date.parse(last) > LANDING_STALE_MS;
  const tone: Tone = problems.length > 0 ? 'bad' : checked > 0 && toConfirm === 0 && !stale ? 'good' : 'neutral';
  return { watched: rows.length, checked, ok: checked - problems.length - toConfirm, problems, toConfirm, unverifiable, pending, lastCheckedAt: last, stale, tone };
}

// --- Ideas rápidas -------------------------------------------------------------------------------------------------------

export type QuickIdea = {
  key: 'convierten' | 'gasto_sin_conversiones' | 'calidad_baja';
  text: string;
  /** Parte señalada (0-100) para la barra. */
  pct: number;
  /** Qué mide la barra, para su texto alternativo. */
  barLabel: string;
  tone: Tone;
  /** Pocos datos (por debajo de la base mínima): la frase se da como dato, sin color de alarma. */
  weak: boolean;
};

/** Base mínima para colorear las ideas de gasto: los mismos mínimos de la tira de cifras (30 clics y 20 de gasto). */
export const IDEAS_MIN_CLICKS = METRICS.clicks.minBase;
export const IDEAS_MIN_COST = METRICS.cost.minBase;

/**
 * Frases por reglas (sin IA). Solo se dice lo que hay datos para afirmar:
 *  - las de gasto salen de las palabras clave del periodo; sin palabras con gasto, no hay frase. Por debajo de la base
 *    mínima (clics y gasto del conjunto) se escriben en tono neutro y marcadas como «pocos datos»;
 *  - si el detalle no cubre los 30 días (`since`), dicen «desde el X», no «en 30 días»;
 *  - la del nivel de calidad sale de la MISMA foto que la tarjeta «Nivel de calidad»; sin ninguna palabra con nota, no sale.
 */
export function quickIdeas(input: { keywords: PanelKeyword[] | null; quality?: PanelQuality | null; currency?: string | null; since?: string | null; /** «en 30 días» por defecto; con otro periodo, sus palabras (`panelWords().within`). */ within?: string }): QuickIdea[] {
  const out: QuickIdea[] = [];
  const period = input.since ? `desde el ${day(input.since)}` : (input.within ?? 'en 30 días');
  const spending = (input.keywords ?? []).filter((r) => r.cost > 0);
  if (spending.length > 0) {
    const totalCost = spending.reduce((s, r) => s + r.cost, 0);
    const totalClicks = spending.reduce((s, r) => s + r.clicks, 0);
    const weak = totalClicks < IDEAS_MIN_CLICKS || totalCost < IDEAS_MIN_COST;
    const converting = spending.filter((r) => r.conversions > 0).length;
    const pct = Math.round((converting / spending.length) * 100);
    out.push({
      key: 'convierten',
      text:
        spending.length === 1
          ? `La única palabra clave con gasto ${converting === 1 ? 'ha' : 'no ha'} traído conversiones ${period}.`
          : converting === 0
            ? `Ninguna de las ${num(spending.length, 0)} palabras clave con gasto ha traído conversiones ${period}.`
            : `${converting === 1 ? 'Solo 1' : num(converting, 0)} de ${num(spending.length, 0)} palabras clave con gasto ${converting === 1 ? 'ha' : 'han'} traído conversiones ${period}.`,
      pct,
      barLabel: `${pct} % de las palabras clave con gasto han traído conversiones`,
      tone: !weak && converting === 0 ? 'bad' : 'neutral',
      weak
    });
    const wasted = spending.filter((r) => r.conversions <= 0).reduce((s, r) => s + r.cost, 0);
    const wPct = Math.round((wasted / totalCost) * 100);
    out.push({
      key: 'gasto_sin_conversiones',
      text: wasted === 0 ? `Todo el gasto en palabras clave ${period} fue a palabras que trajeron alguna conversión.` : `El ${wPct} % del gasto en palabras clave (${money(wasted, input.currency)} de ${money(totalCost, input.currency)}) fue a palabras sin conversiones ${period}.`,
      pct: wPct,
      barLabel: `${wPct} % del gasto en palabras clave fue a palabras sin conversiones`,
      tone: weak ? 'neutral' : wasted === 0 ? 'good' : wPct >= 50 ? 'bad' : wPct >= 25 ? 'warn' : 'neutral',
      weak
    });
  }
  const withQs = (input.quality?.rows ?? []).filter((r) => r.qs != null && Number.isFinite(r.qs));
  if (withQs.length > 0) {
    const low = withQs.filter((r) => r.qs! <= 3).length;
    const pct = Math.round((low / withQs.length) * 100);
    const photo = input.quality?.day ? ` (foto del ${day(input.quality.day)})` : '';
    out.push({
      key: 'calidad_baja',
      text:
        (withQs.length === 1
          ? `La única palabra con nota ${low === 1 ? 'tiene' : 'no tiene'} un nivel de calidad de 3 o menos`
          : low === 0
            ? `Ninguna de las ${num(withQs.length, 0)} palabras con nota tiene un nivel de calidad de 3 o menos`
            : `${num(low, 0)} de ${num(withQs.length, 0)} palabras con nota ${low === 1 ? 'tiene' : 'tienen'} un nivel de calidad de 3 o menos`) + `${photo}.`,
      pct,
      barLabel: `${pct} % de las palabras con nota tienen un nivel de calidad de 3 o menos`,
      tone: low === 0 ? 'good' : 'warn',
      weak: false
    });
  }
  return out;
}
