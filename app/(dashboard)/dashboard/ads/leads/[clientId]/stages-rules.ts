// Google Ads · embudo por etapas del CRM — reglas puras de la vista (ADS-17-STAGEUI, 17 dic 2026).
// Sin estado, sin servidor y sin identificadores personales: entra el agregado de lib/ads/stages/model.ts (stageReport), la
// vista de configuración (StageView) y el impacto por segmento; salen filas y textos para pintar. Se prueban en
// tests/ads-stage-ui.test.ts.
//
// Cada cliente tiene sus propios embudos (hasta STAGE_MAX_PIPELINES) con sus etapas. «qualified» es el hito de
// cualificación que cada negocio configure (una demo, una visita, una asistencia…): aquí nunca se traduce por un
// significado fijo. Los dos ejemplos (clase gratuita y venta B2B sin clase) son solo eso, ejemplos.
import { STAGE_LIMITS, stageDemo, stageDemoB2B, stageReport, validateStageConfig, type StageConfig, type StageEvent, type StageReport, type StageReportBlocked, type StageReportPair, type StageStep, type StageView } from '@/lib/ads/stages';
import type { getStageImpactAction } from '@/lib/ads/stages/impact-actions';
import { num, pct } from '@/lib/ads/format';

// --- Tipos de la vista ------------------------------------------------------------------------------------------------

export type StageConfigView = StageView['configs'][number];
type ImpactRes = Awaited<ReturnType<typeof getStageImpactAction>>;
export type StageImpactResult = Extract<ImpactRes, { ok: true }>['impact'];
export type StageImpactReport = Extract<StageImpactResult, { state: 'ok' }>['report'];

/**
 * Embudo elegible: id y nombre de GoHighLevel (o su recorrido, si no se ha leído) y sus etapas en el orden del CRM.
 * `named`: GoHighLevel dio un nombre no vacío (si no, el nombre es el recorrido y puede repetirse).
 */
export type StagePipelineOption = { id: string; name: string; stages: { id: string; label: string }[]; saved: StageConfigView | null; fromGhl: boolean; named?: boolean };

export type StageMode = 'ejemplo' | 'real';
export type KindChoice = StageStep['kind'] | 'fuera';
export type StageDraft = { pipelineId: string; enabled: boolean; kinds: Record<string, KindChoice> };

/** «qualified» es un hito configurable, no un significado fijo. */
export const KIND_LABEL: Record<KindChoice, string> = { fuera: 'No cuenta', step: 'Paso', qualified: 'Hito de cualificación', won: 'Venta' };
export const KIND_SHORT: Record<StageStep['kind'], string> = { step: 'Paso', qualified: 'Hito', won: 'Venta' };

export const BLOCKED_TEXT: Record<Exclude<StageReportBlocked, null>, string> = {
  invalid_config: 'La configuración del embudo no es válida.',
  disabled: 'Embudo apagado: no se analiza.',
  mixed_locations: 'Hay eventos de más de una subcuenta: no se suman clientes distintos.',
  too_many_events: 'Demasiados eventos para un informe. Acota el periodo.'
};

export const SMALL_SAMPLE = 30;
export const REPORT_DAYS = [30, 90, 180, 365] as const;
export const DEFAULT_DAYS = 90;
/** Ruta de la recepción (app/api/ads/ghl/events/route.ts). Apagada en el servidor salvo que se active su variable. */
export const STAGE_ENDPOINT_PATH = '/api/ads/ghl/events';

// --- Ejemplos (dos negocios distintos; ninguno es la regla) -----------------------------------------------------------

export type DemoKey = 'clase' | 'b2b';
export const DEMO_KEYS: DemoKey[] = ['clase', 'b2b'];
const DEMO_NAME: Record<DemoKey, string> = { clase: 'Ejemplo · clase gratuita', b2b: 'Ejemplo · venta B2B sin clase' };
const demoData = (k: DemoKey): { config: StageConfig; events: StageEvent[] } => (k === 'b2b' ? stageDemoB2B() : stageDemo());

/** Embudo del ejemplo como si viniera de GoHighLevel (mismas etapas, mismo orden). */
export function demoPipeline(k: DemoKey = 'clase'): StagePipelineOption {
  const { config } = demoData(k);
  return { id: config.pipelineId, name: DEMO_NAME[k], stages: config.steps.map((s) => ({ id: s.id, label: s.label })), saved: null, fromGhl: false };
}

export function demoConfig(k: DemoKey = 'clase'): StageConfig {
  return demoData(k).config;
}

/** Ejemplo calculado con la configuración en pantalla (mismas reglas que el informe real). */
export function demoReport(k: DemoKey = 'clase', cfg?: StageConfig): StageReport {
  const d = demoData(k);
  return stageReport(d.events, cfg ?? d.config);
}

export function demoKeyOf(pipelineId: string): DemoKey | null {
  return DEMO_KEYS.find((k) => demoData(k).config.pipelineId === pipelineId) ?? null;
}

// --- Embudos reales: GoHighLevel leído a petición + lo guardado ------------------------------------------------------

/** Nombre legible sin leer GoHighLevel: el recorrido guardado (primera → última etapa). */
export function savedName(c: Pick<StageConfig, 'steps'>): string {
  const s = c.steps;
  if (!s.length) return 'Embudo sin etapas';
  return s.length === 1 ? s[0].label : `${s[0].label} → ${s[s.length - 1].label}`;
}

/**
 * Opciones de embudo: las de GoHighLevel (si se han leído) con su configuración guardada, y después las guardadas que no
 * vienen en esa lectura (con sus etapas guardadas). Nunca se repite un id.
 */
export function pipelineOptions(configs: StageConfigView[], ghl: { id: string; name: string; steps: { id: string; label: string }[] }[] | null): StagePipelineOption[] {
  const byId = new Map(configs.map((c) => [c.pipelineId, c]));
  const out: StagePipelineOption[] = [];
  const seen = new Set<string>();
  for (const p of ghl ?? []) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const named = typeof p.name === 'string' && p.name.trim().length > 0;
    out.push({ id: p.id, name: named ? p.name.trim() : savedName({ steps: p.steps.map((s) => ({ ...s, kind: 'step' as const })) }), stages: p.steps.map((s) => ({ id: s.id, label: s.label })), saved: byId.get(p.id) ?? null, fromGhl: true, named });
  }
  for (const c of configs) {
    if (seen.has(c.pipelineId)) continue;
    seen.add(c.pipelineId);
    out.push({ id: c.pipelineId, name: savedName(c), stages: c.steps.map((s) => ({ id: s.id, label: s.label })), saved: c, fromGhl: false, named: false });
  }
  return out;
}

/**
 * Nombre inequívoco del embudo para el selector y las confirmaciones: el nombre de GoHighLevel si existe y no se repite;
 * si no (recorrido guardado, nombre vacío o repetido), añade el id del embudo. Nunca ids de oportunidad ni de subcuenta.
 */
export function pipelineTitle(o: Pick<StagePipelineOption, 'id' | 'name' | 'named'>, all: Pick<StagePipelineOption, 'id' | 'name'>[] = []): string {
  const dup = all.some((x) => x.id !== o.id && x.name === o.name);
  return o.named && !dup ? o.name : `${o.name} · id ${o.id}`;
}

/** Clave que reinicia las confirmaciones abiertas al cambiar de cliente, de modo o de embudo. */
export function confirmKey(clientId: string, mode: StageMode, pipelineId: string | null): string {
  return `${clientId}|${mode}|${pipelineId ?? '-'}`;
}

/** Primer embudo a mostrar: el primero encendido, si no el primero guardado, si no el primero leído. */
export function firstPipelineId(opts: StagePipelineOption[]): string | null {
  return (opts.find((o) => o.saved?.enabled) ?? opts.find((o) => o.saved) ?? opts[0])?.id ?? null;
}

// --- Configuración --------------------------------------------------------------------------------------------------

/** Borrador a partir de las etapas del embudo y lo guardado: lo que no está en la configuración, «No cuenta». */
export function draftFrom(p: Pick<StagePipelineOption, 'id' | 'stages'>, saved: StageConfig | null): StageDraft {
  const kinds: Record<string, KindChoice> = {};
  const byId = new Map((saved?.steps ?? []).map((s) => [s.id, s.kind] as const));
  for (const s of p.stages) kinds[s.id] = byId.get(s.id) ?? 'fuera';
  return { pipelineId: p.id, enabled: saved?.enabled ?? false, kinds };
}

/** Configuración a guardar: solo etapas que existen en el embudo, en el orden del CRM, con su nombre real. */
export function configFrom(p: Pick<StagePipelineOption, 'id' | 'stages'>, d: StageDraft): StageConfig {
  const steps: StageStep[] = [];
  for (const s of p.stages) {
    const k = d.kinds[s.id];
    if (k && k !== 'fuera') steps.push({ id: s.id, label: s.label.slice(0, STAGE_LIMITS.maxLabelLength), kind: k });
  }
  return { pipelineId: p.id, enabled: d.enabled, steps };
}

/** Errores legibles del borrador (validación compartida con el servidor; el servidor vuelve a validar). */
export function draftErrors(cfg: StageConfig): string[] {
  const v = validateStageConfig(cfg);
  const out: string[] = [];
  if (!v.ok) {
    if (v.errors.includes('steps')) out.push('Marca al menos una etapa.');
    if (v.errors.includes('steps_too_many')) out.push(`Como mucho ${STAGE_LIMITS.maxSteps} etapas.`);
    if (v.errors.includes('won_multiple')) out.push('Solo una etapa puede ser la venta.');
    if (out.length === 0) out.push('Configuración no válida.');
  }
  const meaningful = cfg.steps.some((s) => s.kind === 'qualified' || s.kind === 'won');
  if (cfg.steps.length && cfg.enabled && !meaningful) out.push('Para encenderlo, marca un hito de cualificación o la venta.');
  else if (cfg.steps.length && !cfg.steps.some((s) => s.kind === 'qualified')) out.push('Sin hito de cualificación: no se calcula quién lo alcanza y compra.');
  return out;
}

/** Errores que impiden guardar (los mismos que el servidor rechaza sin consultar la base). */
export function blockingErrors(cfg: StageConfig): boolean {
  if (!validateStageConfig(cfg).ok) return true;
  return cfg.enabled && !cfg.steps.some((s) => s.kind === 'qualified' || s.kind === 'won');
}

export function sameConfig(a: StageConfig | null, b: StageConfig): boolean {
  if (!a) return false;
  return a.enabled === b.enabled && a.steps.length === b.steps.length && a.steps.every((s, i) => s.id === b.steps[i].id && s.kind === b.steps[i].kind && s.label === b.steps[i].label);
}

/**
 * Borrador vigente de un embudo: parte de lo guardado y conserva lo marcado en pantalla (`prev`) para las etapas que
 * existen. Un borrador de otro embudo no se mezcla. Sirve igual para embudos nuevos (sin guardar).
 */
export function resolveDraft(p: Pick<StagePipelineOption, 'id' | 'stages'>, saved: StageConfig | null, prev?: StageDraft | null): StageDraft {
  const base = draftFrom(p, saved);
  if (!prev || prev.pipelineId !== p.id) return base;
  const kinds = { ...base.kinds };
  for (const s of p.stages) if (prev.kinds[s.id]) kinds[s.id] = prev.kinds[s.id];
  return { ...base, enabled: prev.enabled, kinds };
}

/** Cambios sin guardar: frente a lo guardado o, si el embudo es nuevo, cualquier etapa marcada o el encendido. */
export function draftDirty(p: Pick<StagePipelineOption, 'id' | 'stages' | 'saved'>, d: StageDraft | null): boolean {
  if (!d || d.pipelineId !== p.id) return false;
  const cfg = configFrom(p, d);
  return p.saved ? !sameConfig(p.saved, cfg) : cfg.enabled || cfg.steps.length > 0;
}

// --- Informe ---------------------------------------------------------------------------------------------------------

export type StageRow = { id: string; label: string; kind: StageStep['kind']; reached: number; current: number; skipped: number; fromPrev: number | null; fromFirst: number | null; over: boolean };

/** Tabla en el orden del embudo: llegadas, tasa desde la anterior y desde la primera. Más del 100 %, marcado. */
export function stageRows(r: StageReport): StageRow[] {
  const first = r.stages[0]?.reached ?? 0;
  return r.stages.map((s, i) => {
    const prev = i > 0 ? r.stages[i - 1].reached : null;
    const fromPrev = prev === null || prev <= 0 ? null : s.reached / prev;
    const fromFirst = i === 0 || first <= 0 ? null : s.reached / first;
    return { id: s.id, label: s.label, kind: s.kind, reached: s.reached, current: s.current, skipped: s.skipped, fromPrev, fromFirst, over: (fromPrev ?? 0) > 1 };
  });
}

/** Nombre del hito de cualificación tal como lo configuró el cliente: una etapa, varias o ninguna. */
export function qualifiedName(steps: { label: string; kind: StageStep['kind'] }[]): string | null {
  const q = steps.filter((s) => s.kind === 'qualified');
  if (!q.length) return null;
  return q.length === 1 ? `«${q[0].label}»` : `un hito (${q.length})`;
}

/** Cifras a la vista (4): entrada, hito de cualificación, hito y venta, venta sin hito. Nombres del propio embudo. */
export function stageFigures(r: StageReport): { label: string; value: string }[] {
  const o = r.outcome;
  const first = r.stages[0];
  const q = qualifiedName(r.stages) ?? 'el hito';
  return [
    { label: first ? first.label : 'Entrada', value: num(first?.reached ?? 0) },
    { label: `Llegan a ${q}`, value: o.qualifiedTracked ? num(o.qualified) : '—' },
    { label: 'Hito y venta', value: o.qualifiedTracked ? `${num(o.qualifiedWon)} · ${pct(o.qualifiedToWonRate)}` : '—' },
    { label: 'Venta sin hito', value: num(o.wonWithoutObservedQualified) }
  ];
}

/** Cautelas del informe, de más a menos importante. Solo las que aplican; cada una en una frase corta. */
export function stageCautions(r: StageReport): string[] {
  const a = r.anomalies;
  const o = r.outcome;
  const i = r.input;
  const out: string[] = [];
  if (r.opportunities > 0 && r.opportunities < SMALL_SAMPLE) out.push(`Muestra pequeña (${r.opportunities}): las tasas orientan, no concluyen.`);
  if (!o.qualifiedTracked) out.push('Sin hito de cualificación configurado: no se inventa.');
  if (o.wonWithoutObservedQualified) out.push(`${o.wonWithoutObservedQualified} ventas sin el hito registrado: no cuentan como cualificadas.`);
  if (o.wonByStatusOnly) out.push(`${o.wonByStatusOnly} ganadas solo por estado, sin la etapa de venta.`);
  if (a.skippedOpportunities) out.push(`${a.skippedOpportunities} saltan etapas (${a.skippedSteps} sin evento).`);
  if (a.repeatedOpportunities) out.push(`${a.repeatedOpportunities} repiten etapa (${a.reentries} vueltas, ${a.repeatedEvents} reenvíos).`);
  if (a.regressionOpportunities) out.push(`${a.regressionOpportunities} retroceden de etapa.`);
  if (a.startedMidway) out.push(`${a.startedMidway} empiezan a mitad: alta importada o seguimiento tardío.`);
  if (a.outOfOrderOpportunities) out.push(`${a.outOfOrderOpportunities} con eventos llegados fuera de orden; se ordenan por fecha.`);
  if (a.uncertainTimeOpportunities) out.push(`${a.uncertainTimeOpportunities} con hora observada o empatada: tiempos aproximados.`);
  if (r.contactsWithSeveralOpportunities) out.push(`${r.contactsWithSeveralOpportunities} contactos con varias oportunidades: cada una cuenta aparte.`);
  const dropped = i.duplicates + i.invalid + i.otherPipeline + i.unknownStage;
  if (dropped) out.push(`Fuera: ${i.duplicates} repetidos, ${i.invalid} no válidos, ${i.otherPipeline} de otro embudo, ${i.unknownStage} de etapa sin configurar.`);
  return out;
}

// --- Comparar dos etapas cualesquiera (stageReport.pairs) ------------------------------------------------------------

export type PairChoice = { fromId: string; toId: string };
export type PairView = {
  from: { id: string; label: string };
  to: { id: string; label: string };
  fromCount: number;
  both: number;
  uncertain: number;
  /** both / fromCount: solo pasos seguros. */
  rate: number | null;
  /** Límite superior si todas las inciertas hubieran pasado: (both + uncertain) / fromCount. */
  high: number | null;
  contiguous: boolean;
  cautions: string[];
};

/** Pareja por defecto: la primera etapa frente al primer hito; si no hay, frente a la venta o a la última. */
export function defaultPair(r: Pick<StageReport, 'stages'>): PairChoice | null {
  const s = r.stages;
  if (s.length < 2) return null;
  const target = s.findIndex((x, i) => i > 0 && x.kind === 'qualified');
  const won = s.findIndex((x, i) => i > 0 && x.kind === 'won');
  const j = target > 0 ? target : won > 0 ? won : s.length - 1;
  return { fromId: s[0].id, toId: s[j].id };
}

/** Etapas que pueden ser destino de `fromId`: las posteriores en el orden configurado. */
export function pairTargets(r: Pick<StageReport, 'stages'>, fromId: string): { id: string; label: string }[] {
  const i = r.stages.findIndex((s) => s.id === fromId);
  return i < 0 ? [] : r.stages.slice(i + 1).map((s) => ({ id: s.id, label: s.label }));
}

/** Ajusta una elección al informe: si el origen o el destino ya no valen, el destino pasa a la etapa siguiente. */
export function fixPair(r: Pick<StageReport, 'stages'>, c: PairChoice | null): PairChoice | null {
  if (!c) return defaultPair(r);
  const i = r.stages.findIndex((s) => s.id === c.fromId);
  if (i < 0 || i >= r.stages.length - 1) return defaultPair(r);
  const j = r.stages.findIndex((s) => s.id === c.toId);
  return j > i ? c : { fromId: c.fromId, toId: r.stages[i + 1].id };
}

/** Lectura de una pareja del modelo con su tasa y sus límites. null si no existe (destino anterior al origen). */
export function pairView(r: Pick<StageReport, 'stages' | 'pairs'>, c: PairChoice | null): PairView | null {
  if (!c) return null;
  const p: StageReportPair | undefined = r.pairs.find((x) => x.fromId === c.fromId && x.toId === c.toId);
  if (!p) return null;
  const fi = r.stages.findIndex((s) => s.id === p.fromId);
  const ti = r.stages.findIndex((s) => s.id === p.toId);
  const from = r.stages[fi];
  const to = r.stages[ti];
  const high = p.fromCount > 0 ? Math.min(1, (p.both + p.uncertain) / p.fromCount) : null;
  const cautions: string[] = [];
  if (p.fromCount === 0) cautions.push(`Ninguna oportunidad pasó por «${from.label}» en este periodo.`);
  else if (p.fromCount < SMALL_SAMPLE) cautions.push(`Muestra pequeña (${p.fromCount}): orienta, no concluye.`);
  if (p.uncertain) cautions.push(`${p.uncertain} con orden incierto (hora observada o empate): no suman a la tasa.`);
  if (ti - fi > 1) cautions.push('Solo cuenta quien tiene evento en las dos etapas; no se suponen las intermedias.');
  return { from: { id: from.id, label: from.label }, to: { id: to.id, label: to.label }, fromCount: p.fromCount, both: p.both, uncertain: p.uncertain, rate: p.rate, high, contiguous: ti - fi === 1, cautions };
}

/** Texto de la tasa con su límite: «33 %» o «33 % – 50 %» si hay inciertas. */
export function pairRateText(v: Pick<PairView, 'rate' | 'high' | 'uncertain'>): string {
  if (v.rate === null) return '—';
  return v.uncertain && v.high !== null && pct(v.high) !== pct(v.rate) ? `${pct(v.rate)} – ${pct(v.high)}` : pct(v.rate);
}

/** Pareja de un segmento o cubo del impacto: etapas en orden y parejas compactadas (sin las que están a cero). */
export type PairSource = { stages: { id: string; reached: number }[]; pairs?: StageReportPair[] | null };

/**
 * Misma regla que `impactPair` de lib/ads/stages/impact.ts (server-only, no se importa en el navegador): una pareja
 * omitida por estar a cero se reconstruye con fromCount = stages[A].reached. null si falta una etapa, B no va después de
 * A o el servidor no envió parejas.
 */
export function impactPairOf(x: PairSource, fromId: string, toId: string): StageReportPair | null {
  if (!Array.isArray(x.pairs) || !Array.isArray(x.stages)) return null;
  const i = x.stages.findIndex((s) => s.id === fromId);
  const j = x.stages.findIndex((s) => s.id === toId);
  if (i < 0 || j < 0 || j <= i) return null;
  const found = x.pairs.find((p) => p.fromId === fromId && p.toId === toId);
  if (found) return { ...found };
  const fromCount = x.stages[i].reached;
  return { fromId, toId, fromCount, both: 0, rate: fromCount > 0 ? 0 : null, uncertain: 0 };
}

/** Celda de la pareja elegida en un segmento: «2/5 · 40 %» o con su límite si hay inciertas; «—» si no hay base. */
export function pairCell(x: PairSource, c: PairChoice | null): string {
  if (!c) return '—';
  const p = impactPairOf(x, c.fromId, c.toId);
  if (!p || p.fromCount <= 0 || p.rate === null) return '—';
  const high = Math.min(1, (p.both + p.uncertain) / p.fromCount);
  return `${num(p.both)}/${num(p.fromCount)} · ${pairRateText({ rate: p.rate, high, uncertain: p.uncertain })}`;
}

// --- Puesta en marcha (solo booleanos y fechas de StageView; nunca el secreto) ---------------------------------------

export type SetupStep = { id: string; label: string; state: 'hecho' | 'pendiente' | 'error'; detail?: string };

export function setupSteps(v: StageView | null): SetupStep[] {
  const st = (ok: boolean | undefined): SetupStep['state'] => (ok ? 'hecho' : 'pendiente');
  const events = (v?.configs ?? []).reduce((s, c) => s + c.events, 0);
  return [
    { id: 'conexion', label: 'GoHighLevel conectado en la ficha', state: v?.connection.status === 'error' ? 'error' : st(v?.connection.connected) },
    { id: 'autorizado', label: 'Leads autorizados en Ads', state: st(v?.authorized) },
    { id: 'embudo', label: 'Embudo configurado y encendido', state: st(v?.configs.some((c) => c.enabled)) },
    { id: 'secreto', label: 'Secreto del workflow creado', state: st(v?.secret.active) },
    { id: 'eventos', label: 'Eventos recibidos', state: st(events > 0), ...(events ? { detail: num(events) } : {}) }
  ];
}

/** Cuerpo del webhook del workflow (contrato de lib/ads/stages/webhook.ts) con marcadores; sin secretos ni subcuenta. */
export function workflowBody(pipelineId: string | null): string {
  return JSON.stringify(
    {
      locationId: '<id de la subcuenta>',
      pipelineId: pipelineId ?? '<id del embudo>',
      stageId: '<id de la etapa nueva>',
      opportunityId: '<id de la oportunidad>',
      eventId: '<id único de este envío>',
      occurredAt: '<fecha ISO con zona, p. ej. 2026-12-17T10:15:00Z>',
      status: 'open | won | lost | abandoned',
      submissionId: '<opcional: id del envío del formulario>'
    },
    null,
    2
  );
}

// --- Impacto por campaña y formulario -------------------------------------------------------------------------------

export const IMPACT_STATE_TEXT: Record<Exclude<StageImpactResult['state'], 'ok'>, string> = {
  sin_calidad: 'Falta la consulta legal o la autorización del cliente: no se leen sus leads.',
  sin_conexion: 'GoHighLevel sin conectar o con la última lectura fallida.',
  sin_embudo: 'Guarda antes este embudo.',
  apagado: 'Embudo apagado: enciéndelo para ver el impacto.'
};

export type ImpactRow = { key: string; account: string; campaign: string; form: string; opportunities: number; lowVolume: boolean; qualified: string; won: string; rate: string; pair: string; muted: boolean };

/** El impacto no depende del periodo elegido: usa todos los eventos conservados (retención). */
export const IMPACT_SCOPE_TEXT = 'Todo el histórico conservado, no el periodo elegido.';

const outcomeCells = (o: StageImpactReport['total']['outcome']) => ({
  qualified: o.qualifiedTracked ? num(o.qualified) : '—',
  won: num(o.won),
  rate: o.qualifiedTracked ? pct(o.qualifiedToWonRate) : '—'
});

/** Pareja por defecto del impacto: la misma regla que el informe, sobre las etapas del total. */
export function impactDefaultPair(rep: StageImpactReport): PairChoice | null {
  return rep.blocked ? null : defaultPair(rep.total);
}

/**
 * Segmentos (cuenta · campaña · formulario) y, al final, sin atribuir y ambiguas. Solo nombres y agregados. `pair` es la
 * pareja elegida en cada fila (parejas por segmento de impact.ts, reconstruidas sin importar el servidor).
 */
export function impactRows(rep: StageImpactReport, choice: PairChoice | null = null): ImpactRow[] {
  const rows: ImpactRow[] = rep.segments.map((s, i) => ({
    key: `seg-${i}`,
    account: s.account.name ?? (s.account.id ? 'Cuenta sin nombre' : 'Sin cuenta'),
    campaign: s.campaign.name ?? (s.campaign.nativeId ? 'Campaña sin nombre' : 'Sin campaña'),
    form: s.form.name ?? (s.form.id ? 'Formulario sin nombre' : 'Sin formulario'),
    opportunities: s.opportunities,
    lowVolume: s.lowVolume,
    ...outcomeCells(s.outcome),
    pair: pairCell(s, choice),
    muted: false
  }));
  const un = rep.unattributed;
  const amb = rep.ambiguous;
  if (un.opportunities) rows.push({ key: 'sin-atribuir', account: 'Sin atribuir', campaign: '—', form: '—', opportunities: un.opportunities, lowVolume: false, ...outcomeCells(un.outcome), pair: pairCell(un, choice), muted: true });
  if (amb.opportunities) rows.push({ key: 'ambiguas', account: 'Ambiguas', campaign: '—', form: '—', opportunities: amb.opportunities, lowVolume: false, ...outcomeCells(amb.outcome), pair: pairCell(amb, choice), muted: true });
  return rows;
}

/** Cautelas del impacto: cobertura de la atribución, retiradas y cuadre con el total. */
export function impactCautions(rep: StageImpactReport): string[] {
  const a = rep.attribution;
  const out: string[] = [];
  if (a.opportunities) out.push(`${num(a.attributed)} de ${num(a.opportunities)} oportunidades atribuidas a una campaña.`);
  const rejected = a.rejected.linkMissing + a.rejected.otherScope + a.rejected.expired + a.rejected.leadMissing;
  if (rejected) out.push(`${rejected} con enlace no válido o caducado: van a «Sin atribuir».`);
  if (a.excluded.suppressed + a.excluded.test) out.push(`Retiradas: ${a.excluded.suppressed} suprimidas y ${a.excluded.test} de prueba.`);
  if (!(rep.milestones?.consistent ?? rep.buyers.consistent)) out.push('Los segmentos no cuadran con el total: revisa antes de concluir.');
  if (rep.pairsConsistent === false) out.push('Las parejas por segmento no cuadran con el total: revisa antes de concluir.');
  if (rep.segments.some((s) => s.lowVolume)) out.push('Segmentos con poco volumen marcados: no los compares entre sí.');
  return out;
}
