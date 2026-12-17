// ADS-17-LAB · laboratorio de experimentos manuales (T42, T48, T50). Puro: valida, diseña (tamaño mínimo), lleva el
// ciclo de vida, evalúa sin autoengaño, prepara la vista previa del cuerpo de la API y simula con datos sintéticos.
//
// - T48 «semanas alternas»: encender y apagar algo (marca, socios, remarketing) por semanas completas, 4-8 semanas,
//   midiendo leads totales del CRM. Con menos de unos 10 leads por semana, «no concluyente».
// - T42 «anuncios»: dos anuncios en el mismo grupo; métrica conversiones por impresión; horizonte fijado antes; no se
//   juzga antes de llegar (nunca parar al primer «95 %» mirado a diario). Sin volumen: mejor no testar que testar mal.
// - T50 «nativo»: experimento de campaña de Google (reparto de tráfico) para puja, AI Max o concordancias.
//
// Nada de esto escribe en Google Ads: el cuerpo de la API es una vista previa (`sendable: false`, `validateOnly: true`)
// para copiar o revisar; los nombres de campos están por verificar en v26. Lo aplica una persona en Google Ads.

import { parseEsNumber } from '@/lib/ads/es-number';
import { AdsLabError } from '@/lib/ads/lab/errors';
import { binomialSample, comparePoissonRates, compareProportions, poissonSample, poissonUnitsPerArm, proportionUnitsPerArm, seededRandom, splitPoissonWeeks, type Comparison } from '@/lib/ads/lab/stats';

export type LabExperimentKind = 'semanas_alternas' | 'anuncios' | 'nativo';
export type LabMetric = 'leads_totales' | 'leads_cualificados' | 'conv_por_impresion' | 'conversiones' | 'cpl';
export type LabStatus = 'borrador' | 'en_curso' | 'terminado' | 'cancelado';
export type LabSubject = 'marca' | 'socios' | 'remarketing' | 'otro';
export type LabNativeType = 'puja' | 'ai_max' | 'concordancia' | 'otro';
export type LabVerdict = 'a_favor' | 'en_contra' | 'sin_diferencia' | 'no_concluyente' | 'esperar';

export const LAB_KIND_LABELS: Record<LabExperimentKind, string> = { semanas_alternas: 'Semanas alternas (T48)', anuncios: 'Anuncios (T42)', nativo: 'Experimento de Google (T50)' };
export const LAB_VERDICT_LABELS: Record<LabVerdict, string> = { a_favor: 'Funciona', en_contra: 'Perjudica', sin_diferencia: 'Sin diferencia', no_concluyente: 'No concluyente', esperar: 'Esperando datos' };

export const LAB_RULES = {
  alternateMinWeeks: 4,
  alternateMaxWeeks: 8,
  alternateMinLeadsPerWeek: 10,
  adsMaxWeeks: 12,
  minConversionsPerArm: 20,
  nativeMinWeeks: 2,
  nativeMaxWeeks: 8,
  nativeSplitMin: 10,
  nativeSplitMax: 90,
  defaultMinEffect: 0.2,
  minEffectMin: 0.05,
  minEffectMax: 1,
  maxBackdateDays: 28,
  maxAheadDays: 90,
  maxCampaigns: 20,
  titleMax: 120,
  hypothesisMax: 600,
  noteMax: 300,
  simRunsDefault: 200,
  simRunsMax: 1000
} as const;

export type AlternateWeek = { weekStart: string; on: boolean; leads: number | null; organicClicks: number | null; profileCalls: number | null; note: string | null };
export type ArmTotals = { impressions: number; clicks: number; conversions: number; cost: number };
export type AdVariant = { headlines: string[]; descriptions: string[]; finalUrl: string };
export type LabDesign = {
  /** alternas: leads por semana; anuncios: conversiones por impresión (fracción); nativo: conversiones por semana de la campaña. */
  baseline: number | null;
  minEffect: number;
  unitsPerArm: number | null;
  unit: 'semanas' | 'impresiones' | 'semanas_totales';
  weeksNeeded: number | null;
  /** false: con este volumen no se puede concluir; null: falta la línea base para saberlo. */
  reachable: boolean | null;
  notes: string[];
};
export type LabEvaluation = {
  verdict: LabVerdict;
  text: string;
  /** En la unidad de la métrica: leads/semana, conversiones por impresión, CPL o conversiones por 1.000 impresiones. */
  control: number | null;
  test: number | null;
  relative: number | null;
  p: number | null;
  progress: number;
  reasons: string[];
  evaluatedOn: string;
};
export type LabExperiment = {
  id: string;
  kind: LabExperimentKind;
  title: string;
  hypothesis: string | null;
  metric: LabMetric;
  status: LabStatus;
  campaignIds: string[];
  adGroupId: string | null;
  subject: LabSubject | null;
  firstOn: boolean | null;
  nativeType: LabNativeType | null;
  split: number | null;
  startsOn: string;
  endsOn: string;
  design: LabDesign;
  weeks: AlternateWeek[];
  arms: { control: ArmTotals; test: ArmTotals; updatedOn: string } | null;
  variant: AdVariant | null;
  evaluation: LabEvaluation | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: number | null;
};

export type LabExperimentInput = {
  kind?: unknown;
  title?: unknown;
  hypothesis?: unknown;
  startsOn?: unknown;
  campaignIds?: unknown;
  adGroupId?: unknown;
  weeks?: unknown;
  firstOn?: unknown;
  subject?: unknown;
  metric?: unknown;
  baseline?: unknown;
  impressionsPerWeek?: unknown;
  minEffect?: unknown;
  nativeType?: unknown;
  split?: unknown;
  durationWeeks?: unknown;
  variant?: unknown;
};

export type LabCampaignRef = { nativeId: string; name: string | null };

// --- Ayudantes ----------------------------------------------------------------------------------------------------------

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const NATIVE_ID = /^\d{1,24}$/;

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function addDaysIso(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86_400_000);
/** El lunes de esa fecha o el siguiente (las semanas alternas van por semanas completas, de lunes a domingo). */
export function mondayOnOrAfter(day: string): string {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 domingo
  return addDaysIso(day, (8 - dow) % 7);
}

export function cleanText(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}
/** Número de un campo: número finito o texto a la española («1.500», «0,8»). */
export function labNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') return parseEsNumber(v);
  return null;
}
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T | null, label: string): T => {
  if (v === undefined || v === null || v === '') {
    if (fallback === null) throw new AdsLabError(`Falta ${label}.`);
    return fallback;
  }
  if (typeof v === 'string' && (options as readonly string[]).includes(v)) return v as T;
  throw new AdsLabError(`${label[0].toUpperCase()}${label.slice(1)} no válido.`);
};
const clampInt = (v: unknown, min: number, max: number, label: string, fallback: number | null): number => {
  const n = labNumber(v);
  if (n === null) {
    if (fallback === null) throw new AdsLabError(`Falta ${label}.`);
    return fallback;
  }
  if (!Number.isInteger(n) || n < min || n > max) throw new AdsLabError(`${label[0].toUpperCase()}${label.slice(1)}: entre ${min} y ${max}.`);
  return n;
};

function minEffectOf(v: unknown): number {
  const n = labNumber(v);
  if (n === null) return LAB_RULES.defaultMinEffect;
  // Se escribe en porcentaje («20» = 20 %); un valor ≤ 1 se entiende ya como fracción.
  const f = n > 1 ? n / 100 : n;
  if (f < LAB_RULES.minEffectMin || f > LAB_RULES.minEffectMax) throw new AdsLabError('El efecto mínimo a detectar va del 5 % al 100 %.');
  return Math.round(f * 1000) / 1000;
}

function campaignIdsOf(v: unknown, campaigns: Map<string, LabCampaignRef> | null): string[] {
  const list = Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
  const ids = [...new Set(list.map((x) => String(x ?? '').trim()).filter(Boolean))];
  if (ids.length > LAB_RULES.maxCampaigns) throw new AdsLabError(`Como mucho ${LAB_RULES.maxCampaigns} campañas.`);
  for (const id of ids) {
    if (!NATIVE_ID.test(id)) throw new AdsLabError('Identificador de campaña no válido.');
    if (campaigns && !campaigns.has(id)) throw new AdsLabError('Esa campaña no es de esta cuenta.');
  }
  return ids;
}

export function validateAdVariant(v: unknown): AdVariant {
  if (!v || typeof v !== 'object') throw new AdsLabError('Falta el anuncio de prueba (títulos, descripciones y URL final).');
  const o = v as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x.map((s) => cleanText(s, 200)).filter(Boolean) : []);
  const headlines = list(o.headlines);
  const descriptions = list(o.descriptions);
  if (headlines.length < 3 || headlines.length > 15) throw new AdsLabError('El anuncio lleva de 3 a 15 títulos.');
  if (descriptions.length < 2 || descriptions.length > 4) throw new AdsLabError('El anuncio lleva de 2 a 4 descripciones.');
  const longH = headlines.find((h) => [...h].length > 30);
  if (longH) throw new AdsLabError(`Título de más de 30 caracteres: «${longH.slice(0, 40)}».`);
  const longD = descriptions.find((d) => [...d].length > 90);
  if (longD) throw new AdsLabError(`Descripción de más de 90 caracteres: «${longD.slice(0, 40)}…».`);
  if (new Set(headlines.map((h) => h.toLowerCase())).size !== headlines.length) throw new AdsLabError('Hay títulos repetidos.');
  const finalUrl = cleanText(o.finalUrl, 2048);
  let url: URL | null = null;
  try {
    url = new URL(finalUrl);
  } catch {
    url = null;
  }
  if (!url || url.protocol !== 'https:' || !url.hostname.includes('.')) throw new AdsLabError('La URL final debe empezar por https://');
  return { headlines, descriptions, finalUrl: url.toString() };
}

// --- Diseño (tamaño mínimo) ---------------------------------------------------------------------------------------------

export function designAlternate(baseline: number | null, minEffect: number, weeks: number): LabDesign {
  const notes: string[] = [];
  if (baseline === null) return { baseline, minEffect, unitsPerArm: null, unit: 'semanas', weeksNeeded: null, reachable: null, notes: ['Sin leads por semana de referencia no se sabe si la prueba puede concluir.'] };
  // Lo que se quiere detectar es una caída al apagar: control encendido (base) y prueba apagada (base × (1 − efecto)).
  const perArm = poissonUnitsPerArm(baseline, -minEffect);
  const weeksNeeded = perArm === null ? null : perArm * 2;
  let reachable = weeksNeeded !== null && weeksNeeded <= LAB_RULES.alternateMaxWeeks;
  if (baseline < LAB_RULES.alternateMinLeadsPerWeek) {
    reachable = false;
    notes.push(`Menos de ${LAB_RULES.alternateMinLeadsPerWeek} leads por semana: saldrá «no concluyente» (T48).`);
  }
  if (weeksNeeded !== null && weeksNeeded > LAB_RULES.alternateMaxWeeks) notes.push(`Harían falta ${weeksNeeded} semanas para ver un cambio del ${Math.round(minEffect * 100)} %; el máximo es ${LAB_RULES.alternateMaxWeeks}.`);
  else if (weeksNeeded !== null && weeksNeeded > weeks) notes.push(`Con ${weeks} semanas no basta: harían falta ${weeksNeeded}.`);
  if (weeksNeeded !== null && weeksNeeded > weeks) reachable = false;
  return { baseline, minEffect, unitsPerArm: perArm, unit: 'semanas', weeksNeeded, reachable, notes };
}

export function designAds(baselineRate: number, minEffect: number, impressionsPerWeek: number | null): LabDesign {
  const notes: string[] = [];
  let perArm = proportionUnitsPerArm(baselineRate, minEffect);
  if (perArm !== null) perArm = Math.max(perArm, Math.ceil(LAB_RULES.minConversionsPerArm / baselineRate));
  const weeksNeeded = perArm !== null && impressionsPerWeek && impressionsPerWeek > 0 ? Math.ceil((2 * perArm) / impressionsPerWeek) : null;
  const reachable = perArm === null ? false : weeksNeeded === null ? null : weeksNeeded <= LAB_RULES.adsMaxWeeks;
  if (perArm !== null) notes.push(`Horizonte: ${perArm.toLocaleString('es-ES')} impresiones por anuncio. No se mira el resultado antes.`);
  if (weeksNeeded === null) notes.push('Sin impresiones por semana no se sabe cuánto tardará.');
  else if (!reachable) notes.push(`Tardaría ${weeksNeeded} semanas (máximo ${LAB_RULES.adsMaxWeeks}): mejor no testar que testar mal (T42).`);
  return { baseline: baselineRate, minEffect, unitsPerArm: perArm, unit: 'impresiones', weeksNeeded, reachable, notes };
}

export function designNative(baseline: number | null, minEffect: number, split: number): LabDesign {
  const notes: string[] = [];
  if (baseline === null) return { baseline, minEffect, unitsPerArm: null, unit: 'semanas_totales', weeksNeeded: null, reachable: null, notes: ['Sin conversiones por semana de referencia no se sabe cuánto debe durar.'] };
  const s = split / 100;
  const byPower = splitPoissonWeeks(baseline, minEffect, s);
  const byFloor = Math.ceil(LAB_RULES.minConversionsPerArm / (baseline * Math.min(s, 1 - s)));
  const weeksNeeded = byPower === null ? null : Math.max(byPower, byFloor, LAB_RULES.nativeMinWeeks);
  const reachable = weeksNeeded !== null && weeksNeeded <= LAB_RULES.nativeMaxWeeks;
  if (!reachable && weeksNeeded !== null) notes.push(`Harían falta ${weeksNeeded} semanas (máximo ${LAB_RULES.nativeMaxWeeks}): la cuenta no tiene volumen para este experimento (T50).`);
  return { baseline, minEffect, unitsPerArm: weeksNeeded, unit: 'semanas_totales', weeksNeeded, reachable, notes };
}

// --- Creación y edición -----------------------------------------------------------------------------------------------

/**
 * Valida la entrada del formulario y devuelve el experimento en borrador. `campaigns` = campañas de la cuenta (null no
 * comprueba, solo para pruebas). `prev` conserva id, autor y fecha al editar un borrador.
 */
export function buildLabExperiment(
  input: LabExperimentInput,
  ctx: { id: string; today: string; nowIso: string; userId: number | null; campaigns: Map<string, LabCampaignRef> | null; prev?: LabExperiment | null }
): LabExperiment {
  if (!input || typeof input !== 'object') throw new AdsLabError('Datos del experimento no válidos.');
  const kind = oneOf<LabExperimentKind>(input.kind, ['semanas_alternas', 'anuncios', 'nativo'], null, 'el tipo de experimento');
  const title = cleanText(input.title, LAB_RULES.titleMax);
  if (title.length < 3) throw new AdsLabError('Ponle un título (al menos 3 caracteres).');
  const hypothesis = cleanText(input.hypothesis, LAB_RULES.hypothesisMax) || null;
  if (!isIsoDate(input.startsOn)) throw new AdsLabError('Fecha de inicio no válida.');
  let startsOn = input.startsOn;
  if (daysBetween(startsOn, ctx.today) > LAB_RULES.maxBackdateDays) throw new AdsLabError(`El inicio no puede ser de hace más de ${LAB_RULES.maxBackdateDays} días.`);
  if (daysBetween(ctx.today, startsOn) > LAB_RULES.maxAheadDays) throw new AdsLabError(`El inicio no puede ser dentro de más de ${LAB_RULES.maxAheadDays} días.`);
  const campaignIds = campaignIdsOf(input.campaignIds, ctx.campaigns);
  const minEffect = minEffectOf(input.minEffect);
  const base = {
    id: ctx.prev?.id ?? ctx.id,
    title,
    hypothesis,
    status: 'borrador' as LabStatus,
    evaluation: null,
    cancelReason: null,
    createdAt: ctx.prev?.createdAt ?? ctx.nowIso,
    updatedAt: ctx.nowIso,
    createdBy: ctx.prev?.createdBy ?? ctx.userId,
    arms: null
  };

  if (kind === 'semanas_alternas') {
    if (!campaignIds.length) throw new AdsLabError('Elige al menos una campaña que se enciende y se apaga.');
    const weeks = clampInt(input.weeks, LAB_RULES.alternateMinWeeks, LAB_RULES.alternateMaxWeeks, 'el número de semanas', 6);
    if (weeks % 2 !== 0) throw new AdsLabError('El número de semanas debe ser par (mismas semanas encendida y apagada).');
    const monday = mondayOnOrAfter(startsOn);
    const notesStart = monday !== startsOn ? [`El inicio pasa al lunes ${monday} (semanas completas).`] : [];
    startsOn = monday;
    const baselineRaw = labNumber(input.baseline);
    if (baselineRaw !== null && (baselineRaw < 0 || baselineRaw > 100_000)) throw new AdsLabError('Leads por semana fuera de rango.');
    const firstOn = typeof input.firstOn === 'boolean' ? input.firstOn : seededRandom(base.id)() < 0.5;
    const design = designAlternate(baselineRaw, minEffect, weeks);
    design.notes.unshift(...notesStart);
    return {
      ...base,
      kind,
      metric: oneOf<LabMetric>(input.metric, ['leads_totales', 'leads_cualificados'], 'leads_totales', 'la métrica'),
      campaignIds,
      adGroupId: null,
      subject: oneOf<LabSubject>(input.subject, ['marca', 'socios', 'remarketing', 'otro'], 'otro', 'qué se enciende y apaga'),
      firstOn,
      nativeType: null,
      split: null,
      startsOn,
      endsOn: addDaysIso(startsOn, weeks * 7 - 1),
      design,
      weeks: Array.from({ length: weeks }, (_, i) => ({ weekStart: addDaysIso(startsOn, i * 7), on: i % 2 === 0 ? firstOn : !firstOn, leads: null, organicClicks: null, profileCalls: null, note: null })),
      variant: null
    };
  }

  if (kind === 'anuncios') {
    if (campaignIds.length !== 1) throw new AdsLabError('Un test de anuncios va en una sola campaña.');
    const adGroupId = String(input.adGroupId ?? '').trim();
    if (!NATIVE_ID.test(adGroupId)) throw new AdsLabError('Falta el grupo de anuncios (identificador numérico).');
    const pctBase = labNumber(input.baseline);
    if (pctBase === null || pctBase <= 0 || pctBase > 50) throw new AdsLabError('Indica las conversiones por impresión actuales en % (p. ej. 0,8).');
    const ipw = labNumber(input.impressionsPerWeek);
    if (ipw !== null && (ipw <= 0 || ipw > 100_000_000)) throw new AdsLabError('Impresiones por semana fuera de rango.');
    const design = designAds(pctBase / 100, minEffect, ipw);
    const weeks = Math.max(2, Math.min(design.weeksNeeded ?? 4, LAB_RULES.adsMaxWeeks));
    return {
      ...base,
      kind,
      metric: 'conv_por_impresion',
      campaignIds,
      adGroupId,
      subject: null,
      firstOn: null,
      nativeType: null,
      split: null,
      startsOn,
      endsOn: addDaysIso(startsOn, weeks * 7 - 1),
      design,
      weeks: [],
      variant: validateAdVariant(input.variant)
    };
  }

  if (campaignIds.length !== 1) throw new AdsLabError('Un experimento de Google parte de una sola campaña.');
  const split = clampInt(input.split, LAB_RULES.nativeSplitMin, LAB_RULES.nativeSplitMax, 'el reparto de tráfico', 50);
  const baselineRaw = labNumber(input.baseline);
  if (baselineRaw !== null && (baselineRaw <= 0 || baselineRaw > 1_000_000)) throw new AdsLabError('Conversiones por semana fuera de rango.');
  const design = designNative(baselineRaw, minEffect, split);
  const fallbackWeeks = design.weeksNeeded !== null ? Math.max(LAB_RULES.nativeMinWeeks, Math.min(design.weeksNeeded, LAB_RULES.nativeMaxWeeks)) : 4;
  const duration = clampInt(input.durationWeeks, LAB_RULES.nativeMinWeeks, LAB_RULES.nativeMaxWeeks, 'la duración en semanas', fallbackWeeks);
  if (design.weeksNeeded !== null && duration < design.weeksNeeded) {
    design.notes.push(`Con ${duration} semanas probablemente no habrá veredicto (harían falta ${design.weeksNeeded}).`);
    design.reachable = false;
  }
  return {
    ...base,
    kind,
    metric: oneOf<LabMetric>(input.metric, ['cpl', 'conversiones'], 'cpl', 'la métrica'),
    campaignIds,
    adGroupId: null,
    subject: null,
    firstOn: null,
    nativeType: oneOf<LabNativeType>(input.nativeType, ['puja', 'ai_max', 'concordancia', 'otro'], 'otro', 'qué se prueba'),
    split,
    startsOn,
    endsOn: addDaysIso(startsOn, duration * 7 - 1),
    design,
    weeks: [],
    variant: null
  };
}

// --- Ciclo de vida ------------------------------------------------------------------------------------------------------

const touch = (e: LabExperiment, nowIso: string): LabExperiment => ({ ...e, updatedAt: nowIso });

export function startLabExperiment(e: LabExperiment, today: string, nowIso: string): LabExperiment {
  if (e.status !== 'borrador') throw new AdsLabError('Solo se puede empezar un borrador.');
  if (e.design.reachable === false) throw new AdsLabError('Con este volumen la prueba no puede concluir: mejor no hacerla (T42, T48). Revisa el diseño.');
  if (daysBetween(e.startsOn, today) > LAB_RULES.maxBackdateDays) throw new AdsLabError('La fecha de inicio ya queda muy atrás: edita el borrador.');
  return touch({ ...e, status: 'en_curso' }, nowIso);
}

export function recordAlternateWeek(e: LabExperiment, input: { weekStart?: unknown; leads?: unknown; organicClicks?: unknown; profileCalls?: unknown; note?: unknown }, today: string, nowIso: string): LabExperiment {
  if (e.kind !== 'semanas_alternas') throw new AdsLabError('Este experimento no va por semanas.');
  if (e.status !== 'en_curso') throw new AdsLabError('Solo se apuntan semanas de un experimento en curso.');
  const idx = e.weeks.findIndex((w) => w.weekStart === input.weekStart);
  if (idx === -1) throw new AdsLabError('Esa semana no es del experimento.');
  if (addDaysIso(e.weeks[idx].weekStart, 6) >= today) throw new AdsLabError('Esa semana aún no ha terminado.');
  const leads = clampInt(input.leads, 0, 100_000, 'los leads de la semana', null);
  const opt = (v: unknown, label: string) => (v === undefined || v === null || v === '' ? null : clampInt(v, 0, 10_000_000, label, null));
  const weeks = e.weeks.map((w, i) => (i === idx ? { ...w, leads, organicClicks: opt(input.organicClicks, 'los clics orgánicos'), profileCalls: opt(input.profileCalls, 'las llamadas desde la ficha'), note: cleanText(input.note, LAB_RULES.noteMax) || null } : w));
  return touch({ ...e, weeks }, nowIso);
}

function armOf(v: unknown, label: string): ArmTotals {
  if (!v || typeof v !== 'object') throw new AdsLabError(`Faltan las cifras del brazo «${label}».`);
  const o = v as Record<string, unknown>;
  const n = (x: unknown, what: string, integer: boolean) => {
    const num = labNumber(x);
    if (num === null || num < 0 || num > 1e10 || (integer && !Number.isInteger(num))) throw new AdsLabError(`${what} del brazo «${label}»: valor no válido.`);
    return num;
  };
  const arm = { impressions: n(o.impressions, 'Impresiones', true), clicks: n(o.clicks, 'Clics', true), conversions: n(o.conversions, 'Conversiones', false), cost: n(o.cost, 'Coste', false) };
  if (arm.clicks > arm.impressions) throw new AdsLabError(`En el brazo «${label}» hay más clics que impresiones.`);
  if (arm.conversions > arm.impressions) throw new AdsLabError(`En el brazo «${label}» hay más conversiones que impresiones.`);
  return arm;
}

/** Totales acumulados de cada brazo (control y prueba), copiados del informe de Google Ads. Sustituyen a los anteriores. */
export function recordArms(e: LabExperiment, input: { control?: unknown; test?: unknown }, today: string, nowIso: string): LabExperiment {
  if (e.kind === 'semanas_alternas') throw new AdsLabError('Este experimento se apunta por semanas.');
  if (e.status !== 'en_curso') throw new AdsLabError('Solo se apuntan cifras de un experimento en curso.');
  return touch({ ...e, arms: { control: armOf(input?.control, 'control'), test: armOf(input?.test, 'prueba'), updatedOn: today } }, nowIso);
}

export function finishLabExperiment(e: LabExperiment, today: string, nowIso: string): LabExperiment {
  if (e.status !== 'en_curso') throw new AdsLabError('Solo se cierra un experimento en curso.');
  let evaluation = evaluateLabExperiment(e, today, { final: true });
  if (evaluation.verdict === 'esperar') evaluation = { ...evaluation, verdict: 'no_concluyente', text: 'Cerrado antes del horizonte fijado: no se juzga.', reasons: [...evaluation.reasons, 'Cerrado antes del horizonte (T42).'] };
  return touch({ ...e, status: 'terminado', evaluation }, nowIso);
}

export function cancelLabExperiment(e: LabExperiment, reason: unknown, nowIso: string): LabExperiment {
  if (e.status !== 'borrador' && e.status !== 'en_curso') throw new AdsLabError('Este experimento ya está cerrado.');
  return touch({ ...e, status: 'cancelado', cancelReason: cleanText(reason, LAB_RULES.noteMax) || null }, nowIso);
}

// --- Evaluación ---------------------------------------------------------------------------------------------------------

const pctTxt = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)} %`;
const round = (v: number | null, d = 4) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

function verdictOf(cmp: Comparison): 'a_favor' | 'en_contra' | 'sin_diferencia' | null {
  if (cmp.p === null || cmp.rateA === null || cmp.rateB === null) return null;
  if (cmp.p < 0.05) return cmp.rateB > cmp.rateA ? 'a_favor' : 'en_contra';
  return 'sin_diferencia';
}

/**
 * Evaluación honesta. Sin `final`, nunca juzga antes del horizonte (devuelve «esperar» aunque ya pareciera significativo).
 * Con `final` (al cerrar), evalúa lo que haya y, si no llega al mínimo, «no concluyente».
 */
export function evaluateLabExperiment(e: LabExperiment, today: string, opts: { final?: boolean } = {}): LabEvaluation {
  const final = opts.final === true;
  const out = (verdict: LabVerdict, text: string, extra: Partial<LabEvaluation> = {}): LabEvaluation => ({ verdict, text, control: null, test: null, relative: null, p: null, progress: 0, reasons: [], evaluatedOn: today, ...extra });

  if (e.kind === 'semanas_alternas') {
    const done = e.weeks.filter((w) => w.leads !== null);
    const progress = e.weeks.length ? done.length / e.weeks.length : 0;
    if (done.length < e.weeks.length && !final) return out('esperar', `Faltan ${e.weeks.length - done.length} semana(s) por apuntar.`, { progress });
    const on = done.filter((w) => w.on);
    const off = done.filter((w) => !w.on);
    if (on.length < 2 || off.length < 2) return out('no_concluyente', 'Hacen falta al menos 2 semanas encendida y 2 apagada.', { progress, reasons: ['Pocas semanas apuntadas.'] });
    const sumOn = on.reduce((s, w) => s + (w.leads as number), 0);
    const sumOff = off.reduce((s, w) => s + (w.leads as number), 0);
    const mean = (sumOn + sumOff) / done.length;
    const cmp = comparePoissonRates(sumOff, off.length, sumOn, on.length);
    const base = { control: round(cmp.rateA, 2), test: round(cmp.rateB, 2), relative: round(cmp.relative), p: round(cmp.p), progress };
    if (mean < LAB_RULES.alternateMinLeadsPerWeek) return out('no_concluyente', `Menos de ${LAB_RULES.alternateMinLeadsPerWeek} leads por semana de media: no concluyente (T48).`, { ...base, reasons: ['Poco volumen.'] });
    const v = verdictOf(cmp);
    if (v === null) return out('no_concluyente', 'No se puede comparar (sin leads).', base);
    const what = e.subject === 'marca' ? 'la marca' : e.subject === 'socios' ? 'los socios de búsqueda' : e.subject === 'remarketing' ? 'el remarketing' : 'la campaña';
    const diff = (cmp.rateB as number) - (cmp.rateA as number);
    if (v === 'a_favor') return out(v, `Con ${what} encendida hay ${diff.toFixed(1).replace('.', ',')} leads totales más por semana (${pctTxt(cmp.relative ?? 0)}): mantenerla.`, base);
    if (v === 'en_contra') return out(v, `Con ${what} encendida hay menos leads totales por semana (${pctTxt(cmp.relative ?? 0)}): revisar si canibaliza.`, base);
    return out(v, `Sin diferencia detectable en leads totales. No prueba que no haya efecto: solo que no se ve con este volumen.`, base);
  }

  const arms = e.arms;
  if (!arms) return out(final ? 'no_concluyente' : 'esperar', final ? 'Sin cifras apuntadas.' : 'Aún no hay cifras apuntadas.');
  const { control: A, test: B } = arms;
  const minConv = Math.min(A.conversions, B.conversions);

  if (e.kind === 'anuncios') {
    const need = e.design.unitsPerArm ?? Infinity;
    const minImpr = Math.min(A.impressions, B.impressions);
    const progress = Number.isFinite(need) ? Math.min(1, minImpr / need) : 0;
    const reached = minImpr >= need && minConv >= LAB_RULES.minConversionsPerArm;
    if (!reached && !final) return out('esperar', `Horizonte: ${Number.isFinite(need) ? need.toLocaleString('es-ES') : '—'} impresiones por anuncio; van ${minImpr.toLocaleString('es-ES')}. No se juzga antes (T42).`, { progress });
    const cmp = compareProportions(A.conversions, A.impressions, B.conversions, B.impressions);
    const base = { control: round(cmp.rateA, 6), test: round(cmp.rateB, 6), relative: round(cmp.relative), p: round(cmp.p), progress };
    if (!reached) return out('no_concluyente', 'No llegó al horizonte fijado: no concluyente.', { ...base, reasons: ['Por debajo del tamaño mínimo.'] });
    const v = verdictOf(cmp);
    if (v === null) return out('no_concluyente', 'No se puede comparar.', base);
    if (v === 'a_favor') return out(v, `El anuncio nuevo convierte más por impresión (${pctTxt(cmp.relative ?? 0)}): quedarse con él.`, base);
    if (v === 'en_contra') return out(v, `El anuncio nuevo convierte menos por impresión (${pctTxt(cmp.relative ?? 0)}): pausarlo.`, base);
    return out(v, 'Sin diferencia detectable: cualquiera de los dos vale.', base);
  }

  // nativo
  const ended = today > e.endsOn;
  const totalDays = daysBetween(e.startsOn, e.endsOn) + 1;
  const progress = Math.max(0, Math.min(1, (daysBetween(e.startsOn, today) + 0) / totalDays));
  const reached = ended && minConv >= LAB_RULES.minConversionsPerArm;
  if (!reached && !final) return out('esperar', ended ? `Menos de ${LAB_RULES.minConversionsPerArm} conversiones en algún brazo.` : `Termina el ${e.endsOn}. No se juzga antes.`, { progress });
  let cmp: Comparison;
  let control: number | null;
  let test: number | null;
  let relative: number | null;
  if (e.metric === 'cpl') {
    cmp = comparePoissonRates(A.conversions, A.cost, B.conversions, B.cost);
    control = A.conversions > 0 ? A.cost / A.conversions : null;
    test = B.conversions > 0 ? B.cost / B.conversions : null;
    relative = control && test !== null ? (test - control) / control : null;
  } else {
    cmp = comparePoissonRates(A.conversions, A.impressions, B.conversions, B.impressions);
    control = cmp.rateA === null ? null : cmp.rateA * 1000;
    test = cmp.rateB === null ? null : cmp.rateB * 1000;
    relative = cmp.relative;
  }
  const base = { control: round(control, 2), test: round(test, 2), relative: round(relative), p: round(cmp.p), progress };
  if (!reached) return out('no_concluyente', 'No llegó al final o al mínimo de conversiones: no concluyente.', { ...base, reasons: ['Por debajo del mínimo.'] });
  const v = verdictOf(cmp);
  if (v === null) return out('no_concluyente', 'No se puede comparar.', base);
  const label = e.metric === 'cpl' ? 'CPL' : 'conversiones por 1.000 impresiones';
  if (v === 'a_favor') return out(v, `La prueba mejora (${label} ${pctTxt(relative ?? 0)}): aplicarla en Google Ads.`, base);
  if (v === 'en_contra') return out(v, `La prueba empeora (${label} ${pctTxt(relative ?? 0)}): no aplicarla.`, base);
  return out(v, 'Sin diferencia detectable: no compensa el cambio.', base);
}

// --- Calendario de semanas alternas -------------------------------------------------------------------------------------

export type AlternatePlanLine = { weekStart: string; weekEnd: string; on: boolean; action: string; recorded: boolean; current: boolean };

export function alternateCalendar(e: LabExperiment, today: string): AlternatePlanLine[] {
  if (e.kind !== 'semanas_alternas') return [];
  return e.weeks.map((w, i) => {
    const prev = i > 0 ? e.weeks[i - 1].on : null;
    const weekEnd = addDaysIso(w.weekStart, 6);
    const action = prev === null ? (w.on ? 'Lunes: dejarla encendida.' : 'Lunes: pausarla.') : prev === w.on ? 'Sin cambios.' : w.on ? 'Lunes: volver a activarla.' : 'Lunes: pausarla.';
    return { weekStart: w.weekStart, weekEnd, on: w.on, action, recorded: w.leads !== null, current: w.weekStart <= today && today <= weekEnd };
  });
}

// --- Vista previa del cuerpo de la API (nunca se envía) -----------------------------------------------------------------

export type LabPayloadStep = { service: string; method: string; body: Record<string, unknown> };
export type LabPayloadPreview = { sendable: false; verify: string; note: string; steps: LabPayloadStep[] };

const CUSTOMER = /^\d{10}$/;

/** Lo que haría falta enviar a la API para montar la prueba. Solo para revisar o copiar: la herramienta no lo envía. */
export function labApiPayload(e: LabExperiment, customerId: string): LabPayloadPreview | null {
  if (!CUSTOMER.test(customerId)) throw new AdsLabError('Cuenta no válida.');
  const cust = `customers/${customerId}`;
  if (e.kind === 'anuncios' && e.variant && e.adGroupId) {
    return {
      sendable: false,
      verify: 'Nombres de campos por verificar en la API v26.',
      note: 'Crea el anuncio de prueba en pausa, en el mismo grupo. Se activa a mano en Google Ads el día de inicio.',
      steps: [
        {
          service: 'AdGroupAdService',
          method: 'MutateAdGroupAds',
          body: {
            customerId,
            validateOnly: true,
            operations: [
              {
                create: {
                  adGroup: `${cust}/adGroups/${e.adGroupId}`,
                  status: 'PAUSED',
                  ad: { finalUrls: [e.variant.finalUrl], responsiveSearchAd: { headlines: e.variant.headlines.map((text) => ({ text })), descriptions: e.variant.descriptions.map((text) => ({ text })) } }
                }
              }
            ]
          }
        }
      ]
    };
  }
  if (e.kind === 'nativo' && e.split !== null && e.campaignIds.length === 1) {
    const tmp = `${cust}/experiments/-1`;
    return {
      sendable: false,
      verify: 'Nombres de campos por verificar en la API v26.',
      note: 'El cambio que se prueba (puja, AI Max o concordancia) se hace a mano en la campaña de prueba antes de programar.',
      steps: [
        { service: 'ExperimentService', method: 'MutateExperiments', body: { customerId, validateOnly: true, operations: [{ create: { resourceName: tmp, name: e.title.slice(0, 100), type: 'SEARCH_CUSTOM', status: 'SETUP', suffix: '[prueba]', startDate: e.startsOn, endDate: e.endsOn } }] } },
        {
          service: 'ExperimentArmService',
          method: 'MutateExperimentArms',
          body: {
            customerId,
            validateOnly: true,
            operations: [
              { create: { experiment: tmp, name: 'Control', control: true, trafficSplit: 100 - e.split, campaigns: [`${cust}/campaigns/${e.campaignIds[0]}`] } },
              { create: { experiment: tmp, name: 'Prueba', control: false, trafficSplit: e.split } }
            ]
          }
        },
        { service: 'ExperimentService', method: 'ScheduleExperiment', body: { resourceName: tmp, validateOnly: true } }
      ]
    };
  }
  return null;
}

// --- Simulación con datos sintéticos -----------------------------------------------------------------------------------

export type LabSimulation = { runs: number; effect: number; power: number | null; falseAlarm: number | null; example: LabEvaluation | null; note: string };

/**
 * Repite la prueba `runs` veces con datos inventados (semilla reproducible): con el efecto supuesto (potencia: cuántas
 * veces lo detecta) y sin efecto (falsas alarmas). No usa datos reales ni guarda nada.
 */
export function simulateLabExperiment(e: LabExperiment, opts: { runs?: number; effect?: number; seed?: string } = {}): LabSimulation {
  const runs = Math.max(20, Math.min(LAB_RULES.simRunsMax, Math.floor(opts.runs ?? LAB_RULES.simRunsDefault)));
  const effect = opts.effect ?? (e.kind === 'semanas_alternas' ? -e.design.minEffect : e.design.minEffect);
  const note = 'Simulación con datos inventados a partir de la línea base: orienta, no predice.';
  if (e.design.baseline === null || !(e.design.baseline > 0)) return { runs: 0, effect, power: null, falseAlarm: null, example: null, note: 'Sin línea base no se puede simular.' };
  const rnd = seededRandom(opts.seed ?? e.id);
  const after = addDaysIso(e.endsOn, 1);
  const running: LabExperiment = { ...e, status: 'en_curso' };

  const once = (eff: number): LabEvaluation => {
    if (e.kind === 'semanas_alternas') {
      const lambda = e.design.baseline as number;
      // Control = encendida (base); apagada = base × (1 + efecto). El efecto es negativo si apagar quita leads.
      const weeks = e.weeks.map((w) => ({ ...w, leads: poissonSample(w.on ? lambda : lambda * (1 + eff), rnd) }));
      return evaluateLabExperiment({ ...running, weeks }, after, { final: true });
    }
    if (e.kind === 'anuncios') {
      const p = e.design.baseline as number;
      const n = e.design.unitsPerArm ?? 0;
      const pB = Math.min(0.999, Math.max(0, p * (1 + eff)));
      const arm = (rate: number): ArmTotals => ({ impressions: n, clicks: 0, conversions: binomialSample(n, rate, rnd), cost: 0 });
      return evaluateLabExperiment({ ...running, arms: { control: arm(p), test: arm(pB), updatedOn: after } }, after, { final: true });
    }
    const s = (e.split ?? 50) / 100;
    const weeks = (daysBetween(e.startsOn, e.endsOn) + 1) / 7;
    const lambda = e.design.baseline as number;
    const arm = (share: number, mult: number): ArmTotals => ({ impressions: Math.round(share * 100_000 * weeks), clicks: 0, conversions: poissonSample(lambda * share * weeks * mult, rnd), cost: share * 1000 * weeks });
    return evaluateLabExperiment({ ...running, arms: { control: arm(1 - s, 1), test: arm(s, 1 + eff), updatedOn: after } }, after, { final: true });
  };

  let detected = 0;
  let alarms = 0;
  let example: LabEvaluation | null = null;
  for (let i = 0; i < runs; i++) {
    const r = once(effect);
    if (!example) example = r;
    // En semanas alternas el efecto supuesto es apagar (prueba = encendida frente a apagada): detectar = «a favor».
    const wanted = e.kind === 'semanas_alternas' ? (effect < 0 ? 'a_favor' : 'en_contra') : effect > 0 ? 'a_favor' : 'en_contra';
    if (r.verdict === wanted) detected++;
    const z = once(0);
    if (z.verdict === 'a_favor' || z.verdict === 'en_contra') alarms++;
  }
  return { runs, effect, power: Math.round((detected / runs) * 1000) / 1000, falseAlarm: Math.round((alarms / runs) * 1000) / 1000, example, note };
}
