// Módulo Google Ads · franjas horarias a revisar por campaña (ADS-17-HORAS; amplía PUJ-07 más allá de la madrugada).
// Puro: sin red ni base de datos. Solo LEE el desglose «segmentos» (90 días por campaña × dispositivo × día de la semana ×
// hora, en la hora de la cuenta) y devuelve DIAGNÓSTICOS EXPLORATORIOS «Revisar»: nunca propone porcentajes de puja,
// exclusiones, ahorros ni predicciones, nunca activa nada ni escribe en Google Ads.
//
// Por qué es exploratorio y no una recomendación: se prueban muchas franjas (anchos de 2 a 6 horas × 24 inicios = 120)
// sobre el mismo periodo. Con tantas comparaciones, la franja «peor» siempre parece rara: no se puede afirmar una
// probabilidad de azar ni el efecto de un ajuste. El cálculo de Poisson queda como CRIBADO interno (corregido por el
// número de franjas probadas) para descartar falsos positivos; nunca se enseña como probabilidad.
//
// Qué se pide antes de señalar algo (y si falta, se dice por qué no se comprobó, sin inventar):
//  - medición sana en todo el periodo (sin caída abierta, sin huecos de la auditoría, sin caída resuelta dentro);
//  - datos horarios recientes (≤ 14 días), con cobertura diaria y que cuadren con el diario de la campaña (±20 % de clics);
//  - campaña de búsqueda (PMax no admite franjas). Con Smart Bidding también se analiza, como investigación: Google ya
//    ajusta la puja por hora, así que la salida es revisar calidad, seguimiento y mensajes, nunca un ajuste manual;
//  - sin cambio de estrategia de puja dentro del periodo, sin límite de presupuesto (≥ 20 % perdido distorsiona las horas),
//    con al menos 60 días con gasto, 300 clics y 15 conversiones;
//  - la franja con ≥ 30 clics, ≥ 4 conversiones esperadas con la tasa del resto del día, como mucho la mitad de las
//    esperadas, cribado de Poisson corregido por las franjas probadas y gasto ≥ 2 × CPA del resto;
//  - con desglose por día de la semana, que se repita en ≥ 3 días y ningún día concentre más del 60 % del gasto;
//  - el gasto de los 3 últimos días por debajo del 15 % del periodo. Aun así NO se da por madura la conversión: el retardo
//    real de cada cuenta se comprueba a mano.
// Si el historial de cambios no acredita cubrir el periodo, no se afirma que la puja no cambiara: queda como límite.
// En la madrugada de PUJ-07 ese límite, o un cambio de puja dentro del periodo, la deja como «Revisar» (sin recorte).
// La madrugada que ya señala PUJ-07 (0-6 h sin conversiones) no se repite aquí: esas horas quedan fuera de las franjas.
import { addDays, daysBetween, zonedParts } from '@/lib/ads/rules';
import type { SegmentRow } from '@/lib/ads/plan-queries';
import type { CampaignIn, PlanInput, PlanItemDraft } from '@/lib/ads/plan-rules';

const DEFAULT_TZ = 'Europe/Madrid';

/** Umbrales de la detección (fijos y con su motivo en la cabecera; no son ajustes del panel). */
export const HOUR_RULES = {
  windowDays: 90,
  staleDays: 14,
  minCampaignClicks: 300,
  minCampaignConv: 15,
  minActiveDays: 60,
  minCoverage: 0.8,
  segmentMatchTolerance: 0.2,
  maxBudgetLost: 0.2,
  immatureDays: 3,
  maxImmatureShare: 0.15,
  maxNullHourShare: 0.2,
  minWidth: 2,
  maxWidth: 6,
  minBandClicks: 30,
  minRestConv: 10,
  minExpectedConv: 4,
  maxRateRatio: 0.5,
  /** Nivel de la familia de franjas: el cribado usa este valor dividido entre las franjas probadas (Bonferroni). */
  familyAlpha: 0.05,
  minCostVsCpa: 2,
  minDowClicks: 5,
  minRepeatDays: 3,
  minRepeatShare: 0.6,
  maxDowCostShare: 0.6,
  maxBandsPerCampaign: 2,
  nightEndHour: 7
} as const;

/** Franjas que se prueban por campaña (anchos de minWidth a maxWidth × 24 inicios). */
export const TESTED_BANDS = (HOUR_RULES.maxWidth - HOUR_RULES.minWidth + 1) * 24;
/** Umbral del cribado interno (no es una probabilidad que se pueda enseñar). */
const SCREEN_P = HOUR_RULES.familyAlpha / TESTED_BANDS;

/** Estrategias en las que la puja es manual o a clics; el resto es Smart Bidding (Google ya ajusta por hora). */
const MANUAL_BIDDING = new Set(['MANUAL_CPC', 'ENHANCED_CPC', 'TARGET_SPEND', 'MAXIMIZE_CLICKS']);

/** Lo que este diagnóstico nunca afirma ni propone (se guarda con cada señal). */
export const NOT_CLAIMED = ['probabilidad de azar', 'porcentaje de ajuste de puja', 'exclusión de la franja', 'ahorro o predicción de coste'] as const;

export type Agg = { clicks: number; cost: number; conv: number };
const zero = (): Agg => ({ clicks: 0, cost: 0, conv: 0 });
const add = (x: Agg, y: Agg): Agg => ({ clicks: x.clicks + y.clicks, cost: x.cost + y.cost, conv: x.conv + y.conv });
const sub = (x: Agg, y: Agg): Agg => ({ clicks: x.clicks - y.clicks, cost: x.cost - y.cost, conv: x.conv - y.conv });
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const pct = (v: number) => `${Math.round(v * 100)} %`;
const money = (v: number, currency: string | null) => `${round(v).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency ?? 'EUR'}`;
const num = (v: number, d = 1) => round(v, d).toLocaleString('es-ES');
const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;

// --- Madrugada de PUJ-07 (una sola definición para las dos reglas) ----------------------------------------------------

/** Totales de la madrugada (0-6 h) de unas filas de segmentos. */
export function nightTotals(rows: SegmentRow[]): Agg {
  return rows.filter((r) => r.hour !== null && r.hour < HOUR_RULES.nightEndHour).reduce((s, r) => add(s, { clicks: r.clicks, cost: r.cost, conv: r.conversions }), zero());
}
/** ¿Señala PUJ-07 la madrugada? (gasto ≥ 2 CPL máximos, ≥ 20 clics y ninguna conversión en 90 días). */
export function nightFlagged(night: Agg, cpl: number | null): boolean {
  return Boolean(cpl) && night.conv === 0 && night.cost >= 2 * (cpl as number) && night.clicks >= 20;
}

// --- Estadística ---------------------------------------------------------------------------------------------------

/** P(X ≤ k) con X ~ Poisson(λ). */
export function poissonCdf(k: number, lambda: number): number {
  if (lambda <= 0) return 1;
  if (k < 0) return 0;
  let term = Math.exp(-lambda);
  let sum = term;
  for (let i = 1; i <= Math.floor(k); i++) {
    term *= lambda / i;
    sum += term;
  }
  return Math.min(1, sum);
}

// --- Periodo y evidencia común ---------------------------------------------------------------------------------------

export type HourWindow = { from: string; to: string; timeZone: string; blocked: string | null };

/** Periodo real del desglose (los 90 días anteriores a su descarga) y bloqueo global si los datos no sirven. */
export function hourWindow(a: PlanInput): HourWindow | null {
  const R = HOUR_RULES;
  const slot = a.data.segmentos;
  if (!slot || !slot.ok || !slot.rows) return null;
  const tz = a.timeZone || DEFAULT_TZ;
  const synced = slot.syncedAt instanceof Date && !Number.isNaN(slot.syncedAt.getTime()) ? zonedParts(slot.syncedAt, tz).date : a.today;
  const syncDay = synced > a.today ? a.today : synced;
  const to = addDays(syncDay, -1);
  const from = addDays(syncDay, -R.windowDays);
  const w: HourWindow = { from, to, timeZone: tz, blocked: null };
  const age = daysBetween(syncDay, a.today);
  if (age > R.staleDays) w.blocked = `el desglose por horas es de hace ${age} días (más de ${R.staleDays}): se espera a la próxima descarga.`;
  else if (a.measurement.open) w.blocked = 'la medición de conversiones está rota (hallazgo abierto): una franja sin leads puede ser un hueco del seguimiento.';
  else if (a.measurement.auditBad) w.blocked = 'la auditoría ve huecos en las conversiones: no se afirma que una franja no convierta.';
  else {
    const brokeInside = a.measurement.resolved.find((e) => zonedParts(e.resolvedAt, tz).date >= from && zonedParts(e.startedAt, tz).date <= to);
    if (brokeInside) w.blocked = `la medición estuvo rota dentro del periodo (desde el ${zonedParts(brokeInside.startedAt, tz).date}): el desglose horario no separa esos días.`;
    else {
      let coveredDays = 0;
      for (let d = from; d <= to; d = addDays(d, 1)) if (a.covered.has(d)) coveredDays++;
      if (coveredDays < R.minCoverage * R.windowDays) w.blocked = `solo hay datos diarios de ${coveredDays} de ${R.windowDays} días del periodo: no se puede contrastar el desglose horario.`;
    }
  }
  return w;
}

/** ¿Acredita el historial de cambios cubrir todo el periodo? (sin dato de cobertura, o leído desde más tarde, no). */
export function changesCover(a: PlanInput, from: string): boolean {
  const h = a.changeHistory;
  return Boolean(h) && typeof h!.coveredFrom === 'string' && h!.coveredFrom <= from && h!.readFrom <= from;
}

/** Cambios para buscar un cambio de puja en la ventana: el historial largo si está, si no los 40 días de siempre. */
function changesForWindow(a: PlanInput): PlanInput['changes'] {
  return a.changeHistory?.changes ?? a.changes;
}

function tailShareOf(a: PlanInput, campaignNativeId: string, from: string, to: string): number {
  const daily = a.daily.filter((d) => d.campaignNativeId === campaignNativeId && d.day >= from && d.day <= to);
  const total = daily.reduce((s, d) => s + d.clicks, 0);
  const tail = daily.filter((d) => d.day > addDays(to, -HOUR_RULES.immatureDays)).reduce((s, d) => s + d.clicks, 0);
  return total > 0 ? tail / total : 0;
}

/**
 * PUJ-07 madrugada: qué falta para poder proponer un recorte. Vacío = los datos alcanzan para la propuesta de siempre;
 * con algo dentro, la madrugada se enseña como «Revisar» (exploratorio) y sin orden de recorte ni predicción.
 */
export function nightGaps(a: PlanInput, campaignNativeId: string, rows: SegmentRow[]): string[] {
  const w = hourWindow(a);
  if (!w) return ['no hay desglose horario'];
  const gaps: string[] = [];
  if (w.blocked) gaps.push(w.blocked.replace(/\.$/, ''));
  // Igual que en las franjas: un cambio de puja mezcla dos formas de pujar, y sin historial acreditado no se descarta.
  const bidChange = changesForWindow(a).find((ch) => ch.campaignNativeId === campaignNativeId && ch.day >= w.from && ch.day <= w.to && ch.changedFields.some(isBidChange));
  if (bidChange) gaps.push(`cambió la estrategia de puja el ${bidChange.day}: el periodo mezcla dos formas de pujar`);
  else if (!changesCover(a, w.from)) gaps.push(`el historial de cambios no acredita cubrir desde el ${w.from}: no se descarta un cambio de puja`);
  const all =rows.reduce((s, r) => add(s, { clicks: r.clicks, cost: r.cost, conv: r.conversions }), zero());
  const night = nightTotals(rows);
  const rest = sub(all, night);
  const expected = rest.clicks > 0 ? night.clicks * (rest.conv / rest.clicks) : 0;
  if (expected < HOUR_RULES.minExpectedConv) gaps.push(`con la tasa del resto del día se esperaban ${num(expected)} conversiones: pocas para afirmar que la madrugada no convierte`);
  const tail = tailShareOf(a, campaignNativeId, w.from, w.to);
  if (tail > HOUR_RULES.maxImmatureShare) gaps.push(`el ${pct(tail)} de los clics es de los ${HOUR_RULES.immatureDays} últimos días: conversiones que aún pueden llegar`);
  return gaps;
}

// --- Detección ------------------------------------------------------------------------------------------------------

export type HourBand = {
  campaignNativeId: string;
  startHour: number;
  /** Hora en que termina (exclusiva, 0-23; 2 = «hasta las 02:00»). */
  endHour: number;
  hours: number[];
  band: Agg;
  rest: Agg;
  expectedConv: number;
  /** Cribado interno (Poisson sin corregir): se compara con el umbral corregido; nunca se enseña como probabilidad. */
  screenP: number;
  restCpa: number;
  /** Gasto por encima del CPA del resto: solo ordena las franjas; no es un ahorro y no se enseña. */
  rankCost: number;
  costShare: number;
  repeat: { checked: boolean; bad: number; withData: number; maxCostShare: number };
  /** Smart Bidding: Google ya ajusta por hora; la señal es solo de investigación. */
  smartBidding: boolean;
  /** Límites de la evidencia de esta campaña (lo que no se pudo acreditar). */
  limits: string[];
};

export type HourAnalysis = {
  bands: HourBand[];
  /** Motivo global (medición, datos viejos o sin cobertura): no se evalúa ninguna campaña. */
  blocked: string | null;
  /** Campañas que no se evaluaron o cuya franja no se pudo señalar, con el motivo. */
  /** `structural`: no aplica por diseño (PMax, no búsqueda); no es una limitación de los datos. */
  skipped: { campaignNativeId: string; reason: string; structural: boolean }[];
  window: { from: string; to: string } | null;
  timeZone: string;
  testedBands: number;
};

function bandAgg(hourly: Agg[], hours: number[]): Agg {
  return hours.reduce((s, h) => add(s, hourly[h]), zero());
}

type Candidate = Omit<HourBand, 'campaignNativeId' | 'repeat' | 'smartBidding' | 'limits'>;

function evaluateBand(hourly: Agg[], total: Agg, hours: number[]): Candidate | null {
  const R = HOUR_RULES;
  const band = bandAgg(hourly, hours);
  const rest = sub(total, band);
  if (band.clicks < R.minBandClicks || rest.conv < R.minRestConv || rest.clicks <= 0) return null;
  const restRate = rest.conv / rest.clicks;
  const restCpa = rest.cost / rest.conv;
  const expectedConv = band.clicks * restRate;
  if (expectedConv < R.minExpectedConv) return null;
  if (band.conv > R.maxRateRatio * expectedConv) return null;
  // Conversiones fraccionadas (atribución): redondear hacia arriba es lo conservador.
  const screenP = poissonCdf(Math.ceil(band.conv - 1e-9), expectedConv);
  if (screenP >= SCREEN_P) return null;
  if (band.cost < R.minCostVsCpa * restCpa) return null;
  const startHour = hours[0];
  const endHour = (hours[hours.length - 1] + 1) % 24;
  return { startHour, endHour, hours, band, rest, expectedConv, screenP, restCpa, rankCost: band.cost - band.conv * restCpa, costShare: total.cost > 0 ? band.cost / total.cost : 0 };
}

/** Quita de los bordes las horas sin clics o que convierten como el resto del día (≥ 75 % de su tasa): no son el problema. */
function trim(hourly: Agg[], hours: number[], restRate: number): number[] {
  const ok = (h: number) => hourly[h].clicks > 0 && hourly[h].conv / hourly[h].clicks < 0.75 * restRate;
  let s = 0;
  let e = hours.length - 1;
  while (s <= e && !ok(hours[s])) s++;
  while (e >= s && !ok(hours[e])) e--;
  return hours.slice(s, e + 1);
}

function repeatCheck(rows: SegmentRow[], hours: number[], restRate: number): HourBand['repeat'] {
  const R = HOUR_RULES;
  const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
  const withDow = rows.filter((r) => r.dayOfWeek).reduce((s, r) => s + r.clicks, 0);
  if (totalClicks <= 0 || withDow / totalClicks < 0.8) return { checked: false, bad: 0, withData: 0, maxCostShare: 0 };
  const set = new Set(hours);
  const byDow = new Map<string, Agg>();
  for (const r of rows) {
    if (!r.dayOfWeek || r.hour === null || !set.has(r.hour)) continue;
    byDow.set(r.dayOfWeek, add(byDow.get(r.dayOfWeek) ?? zero(), { clicks: r.clicks, cost: r.cost, conv: r.conversions }));
  }
  const all = [...byDow.values()].reduce(add, zero());
  let bad = 0;
  let withData = 0;
  for (const x of byDow.values()) {
    if (x.clicks < R.minDowClicks) continue;
    withData++;
    if (x.conv <= R.maxRateRatio * x.clicks * restRate) bad++;
  }
  const maxCostShare = all.cost > 0 ? Math.max(...[...byDow.values()].map((x) => x.cost / all.cost)) : 1;
  return { checked: true, bad, withData, maxCostShare };
}

function repeats(r: HourBand['repeat']): boolean {
  const R = HOUR_RULES;
  return !r.checked || (r.bad >= R.minRepeatDays && r.bad >= R.minRepeatShare * r.withData && r.maxCostShare <= R.maxDowCostShare);
}

const isBidChange = (f: string) => /bidding_?strategy(_type)?$|biddingStrategyType|bidding_strategy|biddingStrategy/i.test(f);

/** Analiza las franjas horarias de todas las campañas en marcha. Sin datos de segmentos devuelve null (PUJ-07 ya lo dice). */
export function analyzeHours(a: PlanInput): HourAnalysis | null {
  const R = HOUR_RULES;
  const w = hourWindow(a);
  if (!w) return null;
  const rows = a.data.segmentos!.rows!;
  const { from, to } = w;
  const out: HourAnalysis = { bands: [], blocked: w.blocked, skipped: [], window: { from, to }, timeZone: w.timeZone, testedBands: TESTED_BANDS };
  if (w.blocked) return out;

  const changesOk = changesCover(a, from);
  const skip = (c: CampaignIn, reason: string, structural = false) => out.skipped.push({ campaignNativeId: c.nativeId, reason, structural });
  for (const c of a.campaigns.filter((x) => x.status === 'ENABLED')) {
    const crow = rows.filter((r) => r.campaignNativeId === c.nativeId);
    if (!crow.length) continue;
    if (c.channelType === 'PERFORMANCE_MAX') {
      skip(c, 'Máximo rendimiento: Google decide cuándo se muestra y no admite ajustes por franja útiles', true);
      continue;
    }
    if (c.channelType !== 'SEARCH') {
      skip(c, `solo se evalúan campañas de búsqueda (esta es ${c.channelType ?? 'de tipo desconocido'})`, true);
      continue;
    }
    const limits: string[] = [];
    const smartBidding = Boolean(c.biddingStrategyType) && !MANUAL_BIDDING.has(c.biddingStrategyType ?? '');
    if (!c.biddingStrategyType) limits.push('No se sabe la estrategia de puja de la campaña.');
    const bidChange = changesForWindow(a).find((ch) => ch.campaignNativeId === c.nativeId && ch.day >= from && ch.day <= to && ch.changedFields.some(isBidChange));
    if (bidChange) {
      skip(c, `cambió la estrategia de puja el ${bidChange.day}: el periodo mezcla dos formas de pujar`);
      continue;
    }
    if (!changesOk) limits.push(`El historial de cambios no acredita cubrir desde el ${from}: no se descarta un cambio de puja.`);
    const daily = a.daily.filter((d) => d.campaignNativeId === c.nativeId && d.day >= from && d.day <= to);
    const activeDays = daily.filter((d) => d.cost > 0).length;
    if (activeDays < R.minActiveDays) {
      skip(c, `periodo reciente: ${activeDays} días con gasto de ${R.windowDays} (hacen falta ${R.minActiveDays})`);
      continue;
    }
    const lost = daily.filter((d) => d.budgetLost !== null);
    const lostAvg = lost.length ? lost.reduce((s, d) => s + (d.budgetLost ?? 0), 0) / lost.length : 0;
    if (lostAvg >= R.maxBudgetLost) {
      skip(c, `pierde de media el ${pct(lostAvg)} de las búsquedas por presupuesto: las horas reflejan cuándo se agota, no cuándo convierte`);
      continue;
    }
    const total = crow.reduce((s, r) => add(s, { clicks: r.clicks, cost: r.cost, conv: r.conversions }), zero());
    const dailyClicks = daily.reduce((s, d) => s + d.clicks, 0);
    const tailShare = tailShareOf(a, c.nativeId, from, to);
    if (tailShare > R.maxImmatureShare) {
      skip(c, `el ${pct(tailShare)} de los clics es de los ${R.immatureDays} últimos días, con conversiones que aún pueden llegar`);
      continue;
    }
    if (dailyClicks <= 0 || Math.abs(total.clicks / dailyClicks - 1) > R.segmentMatchTolerance) {
      skip(c, `el desglose horario no cuadra con el diario (${total.clicks} frente a ${round(dailyClicks)} clics)`);
      continue;
    }
    if (total.clicks < R.minCampaignClicks || total.conv < R.minCampaignConv) {
      skip(c, `pocos datos: ${num(total.conv)} conversiones y ${num(total.clicks, 0)} clics en ${R.windowDays} días (hacen falta ${R.minCampaignConv} y ${R.minCampaignClicks})`);
      continue;
    }
    const nullHour = crow.filter((r) => r.hour === null).reduce((s, r) => s + r.clicks, 0);
    if (nullHour / total.clicks > R.maxNullHourShare) {
      skip(c, `el ${pct(nullHour / total.clicks)} de los clics llega sin hora`);
      continue;
    }

    const hourly = Array.from({ length: 24 }, zero);
    for (const r of crow) if (r.hour !== null && r.hour >= 0 && r.hour < 24) hourly[r.hour] = add(hourly[r.hour], { clicks: r.clicks, cost: r.cost, conv: r.conversions });
    const hourTotal = hourly.reduce(add, zero());
    // La madrugada que ya señala PUJ-07 no entra en ninguna franja (un elemento por problema).
    const banned = nightFlagged(nightTotals(crow), a.cpl.value) ? new Set(Array.from({ length: R.nightEndHour }, (_, i) => i)) : new Set<number>();

    const candidates: Candidate[] = [];
    for (let wd = R.minWidth; wd <= R.maxWidth; wd++)
      for (let s = 0; s < 24; s++) {
        const hours = Array.from({ length: wd }, (_, i) => (s + i) % 24);
        if (hours.some((h) => banned.has(h))) continue;
        const ev = evaluateBand(hourly, hourTotal, hours);
        if (ev) candidates.push(ev);
      }
    if (!candidates.length) continue;
    candidates.sort((x, y) => y.rankCost - x.rankCost || x.hours.length - y.hours.length || x.screenP - y.screenP);
    const used = new Set<number>();
    let notRepeated: HourBand | null = null;
    let picked = 0;
    for (const cand of candidates) {
      if (picked >= R.maxBandsPerCampaign) break;
      if (cand.hours.some((h) => used.has(h))) continue;
      const restRate = cand.rest.conv / cand.rest.clicks;
      const trimmed = trim(hourly, cand.hours, restRate);
      const ev = trimmed.length >= R.minWidth ? evaluateBand(hourly, hourTotal, trimmed) : null;
      const best = ev ?? cand;
      if (best.hours.some((h) => used.has(h))) continue;
      const band: HourBand = { ...best, campaignNativeId: c.nativeId, repeat: repeatCheck(crow, best.hours, best.rest.conv / best.rest.clicks), smartBidding, limits: [...limits] };
      for (const h of cand.hours) used.add(h);
      if (!repeats(band.repeat)) {
        notRepeated ??= band;
        continue;
      }
      if (!band.repeat.checked) band.limits.push('Sin desglose por día de la semana: no se ha comprobado que se repita.');
      out.bands.push(band);
      picked++;
    }
    if (!picked && notRepeated)
      skip(c, `de ${hh(notRepeated.startHour)} a ${hh(notRepeated.endHour)} convierte poco, pero no se repite: ${notRepeated.repeat.bad} de ${notRepeated.repeat.withData} días de la semana con datos${notRepeated.repeat.maxCostShare > R.maxDowCostShare ? `, y un solo día lleva el ${pct(notRepeated.repeat.maxCostShare)} del gasto` : ''}`);
  }
  return out;
}

// --- Elementos de la revisión ------------------------------------------------------------------------------------

function draft(extra: Partial<PlanItemDraft> & Pick<PlanItemDraft, 'kind' | 'status' | 'title'>): PlanItemDraft {
  return { capability: 'PUJ-07', section: 'planificacion', risk: 'R0', entityKey: '', lines: [], todo: [], exposure: null, prediction: null, priority: 0, actionKey: 'revisar_franja_horaria', campaignNativeIds: [], blockedUntil: null, data: {}, ...extra };
}

/** Pasos de la revisión: comunes a toda señal exploratoria de horario (franjas y madrugada sin datos suficientes). */
export const REVIEW_TODO = [
  'Validar en otro periodo (los 90 días anteriores o los próximos 28) antes de concluir nada.',
  'Comprobar el retardo de conversión de la cuenta: los leads de esas horas pueden llegar días después.',
  'Revisar la calidad de los leads y los formularios de esas horas (envíos fallidos, llamadas perdidas).',
  'Comprobar el seguimiento a esas horas: etiqueta, consentimiento y conversiones de llamada.',
  'Es un diagnóstico: no aplicar desde aquí ajustes de puja, exclusiones ni recortes.'
] as const;

function bandItem(a: PlanInput, an: HourAnalysis, b: HourBand): PlanItemDraft {
  const R = HOUR_RULES;
  const c = a.campaigns.find((x) => x.nativeId === b.campaignNativeId);
  const name = c?.name ?? `campaña ${b.campaignNativeId}`;
  const span = `de ${hh(b.startHour)} a ${hh(b.endHour)}`;
  const cur = a.currency;
  const title =
    b.band.conv === 0
      ? `Revisar «${name}» ${span}: ${money(b.band.cost, cur)} y ${num(b.band.clicks, 0)} clics sin conversiones`
      : `Revisar «${name}» ${span}: ${num(b.band.conv)} conversiones en ${num(b.band.clicks, 0)} clics`;
  const lines = [
    `Periodo ${an.window!.from} a ${an.window!.to}, hora de la cuenta (${an.timeZone}): ${num(b.band.clicks, 0)} clics, ${money(b.band.cost, cur)} y ${num(b.band.conv)} conversiones.`,
    `Con la tasa del resto del día (${pct(b.rest.conv / b.rest.clicks)}) serían unas ${num(b.expectedConv)}.`,
    `Señal exploratoria: se probaron ${an.testedBands} franjas, así que no se afirma probabilidad de azar ni efecto.`,
    ...(b.repeat.checked ? [`Se repite en ${b.repeat.bad} de ${b.repeat.withData} días de la semana con datos.`] : []),
    ...(b.smartBidding ? [`Puja automática (${c?.biddingStrategyType}): Google ya ajusta por hora. Sirve para investigar, no para ajustar a mano.`] : []),
    ...b.limits,
    'No se da por madura la conversión de los últimos días: depende del retardo de la cuenta.'
  ];
  if (a.ficha?.hours) lines.push(`Horario de la ficha: ${a.ficha.hours}. Llamadas y formularios se revisan por separado.`);
  return draft({
    kind: 'evidencia',
    status: 'mal',
    title,
    entityKey: `${b.campaignNativeId}:franja:${b.startHour}-${b.endHour}`,
    campaignNativeIds: [b.campaignNativeId],
    lines,
    todo: [...REVIEW_TODO],
    priority: b.limits.length || !b.repeat.checked ? 2 : 3,
    data: {
      exploratory: true,
      band: { startHour: b.startHour, endHour: b.endHour, hours: b.hours, clicks: b.band.clicks, cost: round(b.band.cost), conversions: round(b.band.conv, 2), expected: round(b.expectedConv, 2), restRate: round(b.rest.conv / b.rest.clicks, 4), costShare: round(b.costShare, 3), repeat: b.repeat },
      evidence: { testedBands: an.testedBands, screen: `Poisson corregido: ${R.familyAlpha} / ${an.testedBands} franjas`, smartBidding: b.smartBidding, changesCovered: changesCover(a, an.window!.from), limits: b.limits, notClaimed: [...NOT_CLAIMED] },
      window: an.window,
      timeZone: an.timeZone
    }
  });
}

/** Elementos de franjas horarias para la revisión: un «Revisar» por franja y, si hay, una nota con lo no comprobado. */
export function hourOpportunities(a: PlanInput): PlanItemDraft[] {
  const an = analyzeHours(a);
  if (!an) return [];
  if (an.blocked) return [draft({ kind: 'evidencia', status: 'no_comprobado', title: 'Franjas horarias: sin comprobar', lines: [`No se buscan franjas a revisar: ${an.blocked}`], actionKey: 'puj-07' })];
  const out = an.bands.map((b) => bandItem(a, an, b));
  // Solo se enseñan las limitaciones de los datos; lo que no aplica por diseño (PMax, no búsqueda) va en una línea.
  const limits = an.skipped.filter((s) => !s.structural);
  if (limits.length) {
    const nameOf = (id: string) => a.campaigns.find((x) => x.nativeId === id)?.name ?? `campaña ${id}`;
    const structural = an.skipped.length - limits.length;
    out.push(
      draft({
        kind: 'evidencia',
        status: 'info',
        title: 'Franjas horarias: campañas que no se pudieron evaluar',
        lines: [...limits.slice(0, 10).map((s) => `«${nameOf(s.campaignNativeId)}»: ${s.reason}.`), ...(structural ? [`Otras ${structural} no aplican: Máximo rendimiento o no son de búsqueda.`] : [])],
        campaignNativeIds: limits.map((s) => s.campaignNativeId),
        actionKey: 'puj-07',
        data: { skipped: an.skipped, window: an.window }
      })
    );
  }
  return out;
}
