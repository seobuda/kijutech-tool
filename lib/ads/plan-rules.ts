// Módulo Google Ads · reglas de planificación (paso 10 y paso final; diseño «Paso planificacion»). Puro: sin red ni base de
// datos. Cada capacidad devuelve elementos para la REVISIÓN DE CUENTA (pasos 4, 5 y 6 del guion), nunca avisos sueltos: la
// lista cerrada de 15 hallazgos no crece (7.1). Todo «qué hacer» es texto para aplicarlo a mano: la herramienta no escribe
// en Google Ads. Las capacidades «de volumen» van apagadas en cuentas con menos de `planLeadsMesMin` leads al mes (3, regla
// 2) salvo que se enciendan por cuenta. Las propuestas R2 y R3 llevan su predicción previa (APR-01) con un efecto numérico
// esperado para poder evaluarlas después (APR-02).
import { addDays, daysBetween, isYmd } from '@/lib/ads/rules';
import { maturePeriod } from '@/lib/ads/periodo';
import { normTerm } from '@/lib/ads/term-rules';
import type { Prediction } from '@/lib/ads/audit-rules';
import type { Thresholds } from '@/lib/ads/thresholds';
import { pickSimulations, type AdRow, type AssetCoverage, type AssetPerfRow, type AudienceRow, type BidCapRow, type GeoRow, type KeywordPerfRow, type LandingPerfRow, type QualityRow, type SegmentRow, type SimulationRow } from '@/lib/ads/plan-queries';
import { budgetScenarios, cusumDrift, decomposeKpi, fitPowerCurve, hierarchicalRate, marginalAllocation, marginalCplAt, median, mixVsRate, seasonalIndex, weeklyNoise, wilson, type AccountAgg, type Curve, type Decomposition, type Expect, type PeriodTotals, type Scenario, type SectorCell } from '@/lib/ads/plan-stats';
// Lote 5A (D5, D12): la cuota se agrega con un único ayudante (ponderada por elegibles o la cifra de Google).
// ADS-17-HORAS: franjas horarias a revisar, exploratorias (ese archivo solo importa tipos de este: no hay ciclo en ejecución).
import { REVIEW_TODO, hourOpportunities, nightFlagged, nightGaps, nightTotals } from '@/lib/ads/hour-opportunities';
// ADS-17-GA4: embudo después del clic (LAN-07) con GA4 por página de destino (ese módulo solo importa tipos de este).
import { funnelDiagnosis } from '@/lib/ads/funnel/rules';
import type { FunnelData } from '@/lib/ads/funnel/contract';
import { bestShare, budgetHeadroom, budgetLostPhrase, combineShares, rankLostPhrase, usableShare, type BudgetHeadroom, type ShareSnapshot, type ShareWindow } from '@/lib/ads/share';

// --- Tipos ----------------------------------------------------------------------------------------------------------------

export type Section = 'margen' | 'dinero' | 'anuncios' | 'planificacion' | 'terceros';
export type ItemKind = 'propuesta' | 'evidencia' | 'oportunidad' | 'argumento' | 'borrador' | 'tarea';
export type ItemStatus = 'mal' | 'bien' | 'no_comprobado' | 'apagada' | 'info';
export type Risk = 'R0' | 'R1' | 'R2' | 'R3' | 'RC';
export type PlanPrediction = Prediction & { expect: Expect };

export type PlanItemDraft = {
  capability: string;
  section: Section;
  kind: ItemKind;
  status: ItemStatus;
  risk: Risk;
  title: string;
  entityKey: string;
  lines: string[];
  todo: string[];
  exposure: number | null;
  prediction: PlanPrediction | null;
  priority: number;
  /** Tipo de acción para la memoria de resultados (APR-02): misma acción, mismo cajón. */
  actionKey: string;
  campaignNativeIds: string[];
  /** Hasta cuándo no conviene tocar lo afectado («manos quietas», PUJ-06). */
  blockedUntil: string | null;
  data: Record<string, unknown>;
};

export type CampaignIn = {
  nativeId: string;
  name: string | null;
  status: string | null;
  channelType: string | null;
  biddingStrategyType: string | null;
  biddingStrategyNativeId: string | null;
  targetCpa: number | null;
  brand: boolean;
  /** Lote 5A: el objetivo de puja no se sabe (su consulta falló sin valor anterior): «sin objetivo» no se afirma. */
  targetsUnknown?: boolean;
  /** Lote 5A: presupuesto diario de su presupuesto (null si es de periodo total o no se sabe). */
  budgetAmount?: number | null;
  /** Lote 5A (D5): la última foto de la cuota de 30 días tal y como la da Google. */
  share30?: ShareSnapshot | null;
};
export type DailyIn = { campaignNativeId: string; day: string; cost: number; impressions: number; clicks: number; conversions: number; is: number | null; budgetLost: number | null; rankLost: number | null; top?: number | null };
export type ChangeIn = { changeAt: Date; day: string; userEmail: string | null; actorClass: string; resourceType: string | null; campaignNativeId: string | null; changedFields: string[]; oldValue: Record<string, unknown> | null; newValue: Record<string, unknown> | null };
export type TermIn = { termNorm: string; term: string; source: string; campaignNativeId: string; adGroupNativeId: string; cost: number; clicks: number; conversions: number; firstSeenDay: string | null; matchSources: string[] };
export type TermWeekIn = { termNorm: string; week: number; impressions: number; clicks: number };
export type FichaIn = { brands: string[]; competitors: string[]; zoneText: string; phones: string[]; hours: string | null; sector: string | null; services: string | null; notOffered: string[]; local: boolean } | null;
export type Slot<T> = { ok: boolean; error: string | null; syncedAt: Date; rows: T | null } | undefined;
export type TuningRow = { term: string; adGroupNativeId: string; campaignNativeId: string; cost: number; termAd: number | null; termLanding: number | null; adLanding: number | null; url: string | null };
export type LandingText = { url: string; ok: boolean; title: string | null; h1: string | null; text: string; hasTel: boolean; formFields: number | null; mentionsReviews: boolean };
export type SpeedIn = { url: string; cost7d: number; lcpMs: number | null; inpMs: number | null; cls: number | null };
export type GscIn = { query: string; clicks: number; impressions: number; position: number };
export type LightState = 'verde' | 'ambar' | 'rojo' | 'gris';
export type Lights = { medicion: { state: LightState; why: string }; calidad: { state: LightState; why: string }; capacidad: { state: LightState; why: string }; green: boolean };

export type PlanInput = {
  accountId: string;
  name: string;
  currency: string | null;
  today: string;
  now: Date;
  /** ADS-17-HORAS: huso de la cuenta (las horas de Google Ads van en él). Opcional: sin él se supone Europe/Madrid. */
  timeZone?: string;
  t: Thresholds;
  lowVolumeOn: Set<string>;
  cpl: { value: number | null; source: string | null; note: string };
  goal: { budgetMin: number | null; budgetUsual: number | null; budgetMax: number | null; calendar: Record<string, unknown> } | null;
  capacityPerWeek: number | null;
  capacitySource: string | null;
  /** Director de cuenta (M3): directrices vigentes del cliente (presupuesto y exclusiones). Solo informan: nunca escriben. */
  directives?: { quarter: string; adsBudgetMin: number | null; adsBudgetMax: number | null; noHacer: string[]; clientSpend30d?: number | null } | null;
  ficha: FichaIn;
  campaigns: CampaignIn[];
  /** Diario por campaña de los últimos ~200 días (sin fila = 0 solo en días cubiertos). */
  daily: DailyIn[];
  covered: Set<string>;
  /** Totales diarios de la cuenta de todo el histórico guardado (ESC-05). */
  history: { day: string; clicks: number; conversions: number }[];
  changes: ChangeIn[];
  /**
   * ADS-17-HORAS: historial de cambios leído para cubrir la ventana horaria (90 días + 14 de antigüedad del desglose),
   * aparte de `changes` (40 días) para no alterar las demás reglas. `coveredFrom` = primer día ACREDITADO como completo;
   * sin él (lo normal hoy: no hay registro de cobertura de esa sincronización) no se afirma que la puja no cambiara.
   */
  changeHistory?: { readFrom: string; coveredFrom: string | null; changes: ChangeIn[] } | null;
  learning: { campaignNativeId: string; day: string; biddingStatus: string | null }[];
  measurement: { open: { startedAt: Date } | null; resolved: { startedAt: Date; resolvedAt: Date }[]; auditBad: boolean; ruleOutcome: string | null };
  leadQuality: { status: 'ok' | 'mal'; note: string | null; at: string } | null;
  separationReasons: Record<string, string>;
  data: {
    simulaciones?: Slot<SimulationRow[]>;
    calidad?: Slot<QualityRow[]>;
    palabras?: Slot<KeywordPerfRow[]>;
    anuncios?: Slot<AdRow[]>;
    recursos_rendimiento?: Slot<AssetPerfRow[]>;
    recursos_cobertura?: Slot<AssetCoverage>;
    audiencias?: Slot<AudienceRow[]>;
    segmentos?: Slot<SegmentRow[]>;
    zonas?: Slot<{ rows: GeoRow[]; names: { id: string; name: string | null }[] }>;
    paginas?: Slot<LandingPerfRow[]>;
    topes?: Slot<BidCapRow[]>;
    ga4?: Slot<{ day: string; sessions: number }[]>;
    gsc?: Slot<GscIn[]>;
    velocidad?: Slot<SpeedIn[]>;
    textos_landing?: Slot<LandingText[]>;
    /** ADS-17-GA4: sesiones de pago y form_start/form_submit por página (saneado: solo rutas, sin parámetros). */
    embudo?: Slot<FunnelData>;
  };
  qualityBefore: number | null;
  terms: TermIn[];
  termWeeks: TermWeekIn[];
  hiddenShare: number | null;
  keywordList: { campaignNativeId: string; text: string; match: string }[] | null;
  networks: { campaignNativeId: string; channelType: string | null; network: string; cost: number; conversions: number }[] | null;
  lowSince: Record<string, string>;
  tuning: TuningRow[] | null;
  sector: { key: string | null; cell: SectorCell | null; peers: number; own: AccountAgg | null };
  memory: Map<string, { funciono: number; no_concluyente: number; perjudico: number; total: number }>;
};

// --- Capacidades apagadas por volumen (3, regla 2) ----------------------------------------------------------------------

export const LOW_VOLUME_CAPS = ['PRO-04', 'DIA-02%', 'TER-09', 'TER-10', 'PUJ-05', 'PUJ-07', 'LAN-02', 'LAN-07', 'ANU-02', 'ANU-04', 'GOO-02', 'ESC-06', 'APR-05'] as const;
export const CAP_LABEL: Record<string, string> = {
  'PLAN-02': 'Escenarios de presupuesto',
  'PLAN-03': 'Propuesta de reducción honesta',
  'PLAN-04': 'Oportunidades de expansión',
  'PLAN-05': 'Revisión trimestral',
  'PUJ-02': 'Estrategia coherente con el volumen',
  'PUJ-04': 'Objetivo irreal',
  'PUJ-05': 'Reparto por retorno marginal',
  'PUJ-06': 'Manos quietas',
  'PUJ-07': 'Horario y dispositivo',
  'PUJ-08': 'Exclusión de datos',
  'PUJ-10': 'CPC anómalo y topes',
  'PUJ-11': 'Marca con Smart Bidding',
  'CUO-02': 'Cuota perdida por presupuesto',
  'CUO-06': 'Regla única de marca',
  'LAN-01': 'Nivel de calidad',
  'LAN-02': 'Sintonía término → anuncio → landing',
  'LAN-03': 'Velocidad de las páginas con gasto',
  'LAN-05': 'Landing con gasto y sin resultado',
  'LAN-07': 'Embudo después del clic',
  'ANU-01': 'Cobertura mínima de anuncios',
  'ANU-02': 'Recursos que no rinden',
  'ANU-04': 'CTR en caída',
  'ANU-05': 'Borrador de anuncio',
  'ANU-06': 'Cumplimiento del sector',
  'ANU-07': 'Coherencia con el negocio',
  'ESC-01': 'Puente Ads ↔ SEO',
  'ESC-02': 'Palabras nuevas desde lo orgánico',
  'ESC-03': 'Semáforo de escalado',
  'ESC-04': 'Escalar donde hay margen',
  'ESC-05': 'Estacionalidad propia',
  'ESC-06': 'Zonas y servicios sin cubrir',
  'ESC-07': 'Dentro de la estrategia del Director',
  'NEG-02': 'Capacidad del cliente',
  'AGE-03': 'Venta adicional con evidencia',
  'TER-07': 'Higiene de palabras',
  'TER-09': 'Lo que Google esconde',
  'TER-10': 'Términos nuevos y en tendencia',
  'PRO-04': 'Deriva lenta',
  'PRO-10': 'Clics sin sesión',
  'EST-03': 'Demasiado partida o demasiado junta',
  'EST-05': 'Audiencias',
  'EST-09': 'Funciones elegibles sin usar',
  'GOO-02': 'Canibalización PMax/AI Max ↔ Búsqueda',
  'GOO-05': 'Socios y Display en búsqueda',
  'DIA-02': 'Descomposición del KPI',
  'APR-04': 'Benchmark interno',
  'APR-05': 'Referencia del sector'
};

// --- Ayudas -------------------------------------------------------------------------------------------------------------

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
export function money(v: number, currency: string | null): string {
  return `${round(v).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency ?? 'EUR'}`;
}
const pct = (v: number) => `${Math.round(v * 100)} %`;
const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))} %`;

function item(capability: string, section: Section, kind: ItemKind, status: ItemStatus, title: string, extra: Partial<PlanItemDraft> = {}): PlanItemDraft {
  return { capability, section, kind, status, risk: 'R0', title, entityKey: '', lines: [], todo: [], exposure: null, prediction: null, priority: 0, actionKey: capability.toLowerCase(), campaignNativeIds: [], blockedUntil: null, data: {}, ...extra };
}
const unchecked = (cap: string, section: Section, reason: string, lines: string[] = []) => item(cap, section, 'evidencia', 'no_comprobado', `${CAP_LABEL[cap] ?? cap}: sin comprobar`, { lines: [reason, ...lines] });
const fine = (cap: string, section: Section, title: string, lines: string[] = []) => item(cap, section, 'evidencia', 'bien', title, { lines });

/** Datos de un grupo: si falta o falló, el elemento dice por qué no se comprobó. */
function need<T>(slot: Slot<T>, cap: string, section: Section, label: string): { ok: true; rows: T } | { ok: false; res: PlanItemDraft } {
  if (!slot || slot.rows === null) return { ok: false, res: unchecked(cap, section, `aún no se han descargado los datos de «${label}»`) };
  if (!slot.ok) return { ok: false, res: unchecked(cap, section, `no se pudieron leer los datos de «${label}»: ${(slot.error ?? 'sin detalle').slice(0, 200)}`) };
  return { ok: true, rows: slot.rows };
}

export type Totals = { cost: number; impressions: number; clicks: number; conversions: number };
export function totals(daily: DailyIn[], from: string, to: string, filter?: (d: DailyIn) => boolean): Totals {
  const t = { cost: 0, impressions: 0, clicks: 0, conversions: 0 };
  for (const d of daily) {
    if (d.day < from || d.day > to || (filter && !filter(d))) continue;
    t.cost += d.cost;
    t.impressions += d.impressions;
    t.clicks += d.clicks;
    t.conversions += d.conversions;
  }
  return t;
}
const yesterday = (a: PlanInput) => addDays(a.today, -1);
/** R2: último día maduro, el mismo final que la ventana de 30 días (sin los 2 últimos días). */
const matureTo = (a: PlanInput) => matureWindow30(a).to;
/** R2: los 30 días maduros comunes a todas las pantallas (sin los 2 últimos días). Coste, leads y cuota usan este mismo intervalo. */
function matureWindow30(a: Pick<PlanInput, 'today'>): { from: string; to: string } {
  const period = maturePeriod({ p: '30' }, a.today).effective;
  // Un periodo móvil siempre está listo; si dejara de estarlo, mejor fallar que devolver un 0 que parezca un dato.
  if (!period) throw new Error('plan-rules: el periodo maduro de 30 días no está disponible');
  return { from: period.from, to: period.to };
}

export function leadsMonth(a: Pick<PlanInput, 'daily' | 'today'>): number {
  const { from, to } = matureWindow30(a);
  return round(totals(a.daily, from, to).conversions, 1);
}
const campaignName = (a: PlanInput, id: string | null) => a.campaigns.find((c) => c.nativeId === id)?.name ?? `campaña ${id}`;
const isSmart = (s: string | null) => ['MAXIMIZE_CONVERSIONS', 'TARGET_CPA', 'MAXIMIZE_CONVERSION_VALUE', 'TARGET_ROAS'].includes(s ?? '');
const hasTarget = (c: CampaignIn) => c.targetCpa !== null || ['TARGET_CPA', 'TARGET_ROAS'].includes(c.biddingStrategyType ?? '');
/** Lote 5A: true/false si se sabe; null si el objetivo no se pudo leer (y la estrategia no lo dice por sí misma). */
const targetState = (c: CampaignIn): boolean | null => (hasTarget(c) ? true : c.targetsUnknown ? null : false);
/** Cuota de 30 días maduros: fotografía del rango exacto o agregado diario ponderado por elegibles. */
export function campaignShare30(a: Pick<PlanInput, 'daily' | 'today'>, c: CampaignIn): ShareWindow | null {
  // R2: foto de Google solo si sus extremos son exactamente los de los 30 días maduros; si no, agregado diario
  // ponderado de esos mismos 30 días. Quien carga `share30` debe pedir la foto con ese rango.
  const { from, to } = matureWindow30(a);
  return bestShare(c.share30 ?? null, a.daily.filter((d) => d.campaignNativeId === c.nativeId), from, to);
}
const live = (a: PlanInput) => a.campaigns.filter((c) => c.status === 'ENABLED');
const nonBrand = (a: PlanInput) => new Set(a.campaigns.filter((c) => !c.brand).map((c) => c.nativeId));

/** Sector regulado o sensible (12.3; ANU-06). */
export function regulatedSector(sector: string | null | undefined): 'sanidad' | 'legal' | 'financiero' | 'cerrajeria' | null {
  const s = normTerm(sector ?? '');
  if (/(dent|clinic|medic|sanid|estetic|fisio|psicolog|salud|odonto)/.test(s)) return 'sanidad';
  if (/(abogad|legal|jurid|despacho)/.test(s)) return 'legal';
  if (/(financ|prestam|credito|seguro|hipotec|inversion)/.test(s)) return 'financiero';
  if (/cerrajer/.test(s)) return 'cerrajeria';
  return null;
}

/** Recorre un objeto de valores del historial y devuelve el primer número con uno de esos nombres (micros → unidades). */
export function numericLeaf(v: unknown, keys: string[]): number | null {
  if (!v || typeof v !== 'object') return null;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (keys.includes(k) && (typeof x === 'number' || (typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x)))) return /Micros$/.test(k) ? Number(x) / 1e6 : Number(x);
    const inner = numericLeaf(x, keys);
    if (inner !== null) return inner;
  }
  return null;
}
const BIG_KEYS = ['amountMicros', 'targetCpaMicros', 'targetRoas', 'cpcBidCeilingMicros'];

function predict(hipotesis: string, metrica: string, expect: Expect, vueltaAtras: string, ventanaDias: number, a: PlanInput): PlanPrediction {
  const r = (x: number) => signed(x);
  return { hipotesis, metrica, esperado: `${expect.metric} ${r(expect.low)} a ${r(expect.high)} en ${ventanaDias} días`, ventanaDias, vueltaAtras, expect };
}
function memoryLine(a: PlanInput, actionKey: string): string | null {
  const m = a.memory.get(actionKey);
  if (!m || !m.total) return null;
  return `En la agencia, esta acción medida ${m.total} ${m.total === 1 ? 'vez' : 'veces'} (12 meses): ${m.funciono} funcionó, ${m.no_concluyente} no concluyente, ${m.perjudico} perjudicó.`;
}

// --- 0. Semáforo de escalado (ESC-03, NEG-02) ---------------------------------------------------------------------------

export function leadsPerWeek(a: Pick<PlanInput, 'daily' | 'today'>): number {
  const { to } = matureWindow30(a);
  return round(totals(a.daily, addDays(to, -27), to).conversions / 4, 1);
}

export function scalingLights(a: PlanInput): Lights {
  const medicion: Lights['medicion'] = a.measurement.open
    ? { state: 'rojo', why: 'medición rota (hallazgo 12 abierto)' }
    : a.measurement.auditBad
      ? { state: 'ambar', why: 'la auditoría ve huecos en las conversiones de entrada' }
      : a.measurement.ruleOutcome === 'ok'
        ? { state: 'verde', why: 'la regla de medición está sana' }
        : { state: 'gris', why: a.measurement.ruleOutcome === 'no_comprobado' ? 'la medición no se pudo comprobar' : 'la medición aún no se ha evaluado' };
  const ageDays = a.leadQuality ? (a.now.getTime() - Date.parse(a.leadQuality.at)) / 86_400_000 : null;
  const calidad: Lights['calidad'] = !a.leadQuality
    ? { state: 'gris', why: 'sin dato de calidad del lead (el cliente no lo ha confirmado; el CRM llega en el paso 9)' }
    : ageDays !== null && ageDays > 90
      ? { state: 'gris', why: `la última confirmación tiene ${Math.round(ageDays)} días (más de 90)` }
      : a.leadQuality.status === 'ok'
        ? { state: 'verde', why: `el cliente dice que los leads son buenos${a.leadQuality.note ? ` («${a.leadQuality.note}»)` : ''}` }
        : { state: 'rojo', why: `el cliente dice que los leads no son buenos${a.leadQuality.note ? ` («${a.leadQuality.note}»)` : ''}` };
  const perWeek = leadsPerWeek(a);
  const cap = a.capacityPerWeek;
  const capacidad: Lights['capacidad'] =
    !cap || cap <= 0
      ? { state: 'gris', why: 'sin capacidad en el acuerdo de objetivos' }
      : perWeek >= cap * a.t.planCapacidadPct
        ? { state: 'rojo', why: `${perWeek} leads a la semana para una capacidad de ${cap}: llena` }
        : perWeek >= cap * a.t.planCapacidadPct * 0.8
          ? { state: 'ambar', why: `${perWeek} leads a la semana de ${cap}: cerca del tope` }
          : { state: 'verde', why: `${perWeek} leads a la semana de ${cap}` };
  return { medicion, calidad, capacidad, green: medicion.state === 'verde' && calidad.state === 'verde' && capacidad.state === 'verde' };
}

// --- 1. Curva y escenarios (PLAN-02, PLAN-03, ESC-04, CUO-02, PUJ-05) ---------------------------------------------------

/** Curva por campaña desde sus simulaciones de presupuesto. */
export function campaignCurves(sims: SimulationRow[] | null): Map<string, Curve> {
  const out = new Map<string, Curve>();
  // Una por campaña y tipo con el mismo criterio que al guardar (2 dic 2026): no depende del orden de llegada.
  for (const s of pickSimulations(sims ?? [])) {
    if (s.type !== 'BUDGET') continue;
    const c = fitPowerCurve(s.points, 'simulador', { minPoints: 3, minSpread: 0.05 });
    if (c) out.set(s.campaignNativeId, c);
  }
  return out;
}

/**
 * Curva de la cuenta (sin marca): media de las b de las campañas con simulación, ponderada por sus leads, si cubren al menos
 * el 60 % del gasto; si no, ajuste del histórico semanal (26 semanas) con su advertencia; si tampoco, no hay curva.
 */
export function accountCurve(a: PlanInput): { curve: Curve | null; note: string } {
  const nb = nonBrand(a);
  // R2: 30 días maduros para los pesos de los simuladores; el histórico de 26 semanas termina en ese mismo corte maduro.
  const { from, to } = matureWindow30(a);
  const curves = campaignCurves(a.data.simulaciones?.ok ? (a.data.simulaciones.rows ?? []) : []);
  const spendBy = new Map<string, Totals>();
  for (const c of nb) spendBy.set(c, totals(a.daily, from, to, (d) => d.campaignNativeId === c));
  const total = [...spendBy.values()].reduce((s, t) => s + t.cost, 0);
  const withSim = [...curves].filter(([id]) => nb.has(id) && (spendBy.get(id)?.conversions ?? 0) > 0);
  const simSpend = withSim.reduce((s, [id]) => s + (spendBy.get(id)?.cost ?? 0), 0);
  if (total > 0 && simSpend / total >= 0.6 && withSim.length) {
    const w = withSim.map(([id, c]) => ({ c, w: spendBy.get(id)!.conversions }));
    const sw = w.reduce((s, x) => s + x.w, 0);
    const avg = (f: (c: Curve) => number) => w.reduce((s, x) => s + f(x.c) * x.w, 0) / sw;
    return { curve: { a: 0, b: round(avg((c) => c.b), 3), bLow: round(avg((c) => c.bLow), 3), bHigh: round(avg((c) => c.bHigh), 3), r2: round(avg((c) => c.r2), 3), n: withSim.length, source: 'simulador' }, note: `simuladores de Google de ${withSim.length} campaña(s) (${pct(simSpend / total)} del gasto) [cobertura por comprobar en v26]` };
  }
  const weeks: { cost: number; conversions: number }[] = [];
  for (let w = 0; w < 26; w++) {
    const to7 = addDays(matureTo(a), -7 * w);
    const t = totals(a.daily, addDays(to7, -6), to7, (d) => nb.has(d.campaignNativeId));
    if (t.cost > 0) weeks.push({ cost: t.cost, conversions: t.conversions });
  }
  const hist = weeks.length >= 12 ? fitPowerCurve(weeks, 'historico') : null;
  if (hist) return { curve: hist, note: `histórico de ${weeks.length} semanas (estimación débil: la temporada y los cambios de puja se mezclan con el gasto)` };
  return { curve: null, note: weeks.length < 12 ? 'menos de 12 semanas de histórico con gasto' : 'el gasto semanal apenas ha variado: no se puede estimar la curva' };
}

export type PlanSummary = {
  leadsMonth: number;
  leadsWeek: number;
  spend30: number;
  cpl30: number | null;
  cplMax: { value: number | null; source: string | null; note: string };
  lights: Lights;
  curve: { b: number; bLow: number; bHigh: number; source: string; note: string } | null;
  curveNote: string;
  marginalCpl: number | null;
  scenarios: Scenario[];
  brandSpend30: number;
  decomposition: Decomposition | null;
  mix: ReturnType<typeof mixVsRate>;
  seasonal: { month: number; index: number; years: number }[];
  benchmark: { sector: string | null; cell: SectorCell | null; peers: number; own: { cpc: number | null; ctr: number | null; cr: number | null; cpl: number | null } | null };
  /** Lote 5A (D12): la cota del presupuesto por la cuota perdida (búsqueda sin marca), en vez de escenarios con el histórico.
   *  Opcional: las revisiones guardadas antes no la tienen. */
  budgetBound?: (BudgetHeadroom & { text: string; campaigns: number }) | null;
  /** Lote 5A (D12): cambios reales de presupuesto de ±20 % o más con su antes y después (evidencia, no curva). */
  budgetChanges?: string[];
  quarterly: string;
};

// --- Lote 5A (D12): cota del presupuesto y cambios reales -----------------------------------------------------------------

/**
 * La cota del oficio para la cuenta (búsqueda sin marca, 30 días): pierde el X % de las búsquedas por presupuesto; recuperar
 * todo daría como mucho +X ÷ S de impresiones y, con el CTR y la tasa de ahora, entre 0 y N leads más (normalmente más
 * caros). null si no hay cuota o no se pierde nada por presupuesto.
 */
export function budgetBound(a: PlanInput): (BudgetHeadroom & { text: string; campaigns: number }) | null {
  const { from, to } = matureWindow30(a);
  const camps = live(a).filter((c) => c.channelType === 'SEARCH' && !c.brand);
  // Coste y leads solo de las campañas que entran en la cuota combinada (con elegibles): mismo universo (revisor).
  const used = camps.map((c) => ({ c, w: campaignShare30(a, c) })).filter((x): x is { c: CampaignIn; w: ShareWindow } => x.w !== null && x.w.eligible !== null && x.w.eligible > 0 && x.w.is !== null);
  const windows = used.map((x) => x.w);
  const all = combineShares(windows);
  if (!all || all.is === null) return null;
  const ids = new Set(used.map((x) => x.c.nativeId));
  const t = totals(a.daily, from, to, (d) => ids.has(d.campaignNativeId));
  const h = budgetHeadroom({ is: all.is, budgetLost: all.budgetLost, rankLost: all.rankLost, top: null, impressions: all.impressions, eligible: all.eligible, source: 'dias', from, to }, { cost: t.cost, conversions: t.conversions });
  // Por debajo del 5 % no hay nada que contar: «como mucho +3 %» no es un argumento.
  if (!h || h.budgetLost < 0.05) return null;
  // Tanda 6 (Fable R1): lo esperable es X ÷ (1 − X); X ÷ S es el techo teórico (si además mejorara el ranking).
  const text = `La búsqueda sin marca ${budgetLostPhrase(h.budgetLost)}. Con más presupuesto, lo esperable es +${Math.round(h.impressionsUp * 100)} % de impresiones (si las búsquedas recuperadas se ganan como las de ahora; como mucho +${Math.round(h.ceilingImpressionsUp * 100)} % si además mejorara el ranking); con el CTR y la tasa de conversión actuales, entre 0 y ${h.extraLeads} leads más al mes por unos ${money(h.extraCost, a.currency)} más, y normalmente más caros que los de ahora.`;
  return { ...h, text, campaigns: windows.length };
}

/**
 * Cambios reales de presupuesto de ±20 % o más (historial), con 14 días antes y 14 después de la cuenta sin marca. Es lo más
 * parecido a un experimento que tiene la cuenta; se enseña como evidencia (la temporada también cuenta), no como curva.
 */
export function budgetChangeEvidence(a: PlanInput): string[] {
  const nb = nonBrand(a);
  const matureEnd = matureWindow30(a).to;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of [...a.changes].sort((x, y) => x.changeAt.getTime() - y.changeAt.getTime())) {
    if (c.resourceType !== 'CAMPAIGN_BUDGET') continue;
    const before = numericLeaf(c.oldValue, ['amountMicros']);
    const after = numericLeaf(c.newValue, ['amountMicros']);
    if (before === null || after === null || before <= 0) continue;
    const ch = after / before - 1;
    if (Math.abs(ch) < 0.2 || seen.has(c.day)) continue;
    if (addDays(c.day, 14) > matureEnd) continue; // aún no hay 14 días maduros después
    seen.add(c.day);
    const pre = totals(a.daily, addDays(c.day, -14), addDays(c.day, -1), (d) => nb.has(d.campaignNativeId));
    const post = totals(a.daily, addDays(c.day, 1), addDays(c.day, 14), (d) => nb.has(d.campaignNativeId));
    out.push(`El ${c.day} se cambió un presupuesto de ${money(before, a.currency)} a ${money(after, a.currency)} al día (${signed(ch)}): 14 días antes ${round(pre.conversions, 1)} leads con ${money(pre.cost, a.currency)}; 14 días después ${round(post.conversions, 1)} leads con ${money(post.cost, a.currency)}.`);
  }
  return out.slice(-3);
}

// --- 2. Capacidades --------------------------------------------------------------------------------------------------

/** PLAN-02 · escenarios −20 %, igual, +20 % con rango y coste del lead adicional (argumento para el cliente). */
function planScenarios(a: PlanInput, ctx: Ctx): PlanItemDraft[] {
  // Lote 5A (D12): sin simuladores de Google no hay escenario con cifra de leads; se da la cota de la cuota perdida.
  if (!ctx.curve && (ctx.bound || ctx.budgetChanges.length))
    return [
      item('PLAN-02', 'planificacion', 'argumento', 'info', 'Cuánto se podría crecer con más presupuesto (sin marca)', {
        risk: 'RC',
        lines: [
          ...(ctx.bound ? [ctx.bound.text] : ['La búsqueda sin marca no pierde búsquedas por presupuesto (o Google no da la cuota): más presupuesto no traería más impresiones.']),
          ...ctx.budgetChanges,
          `No se da un escenario con cifra de leads: ${ctx.curveNote}.`
        ],
        todo: ['Es un argumento para hablar con el cliente: el presupuesto es suyo y no hay botón de aprobar. Si sube, hacerlo por tramos del 10-20 % y medir dos semanas.'],
        data: { bound: ctx.bound, budgetChanges: ctx.budgetChanges },
        priority: 5
      })
    ];
  if (!ctx.curve) return [unchecked('PLAN-02', 'planificacion', `sin curva estimable: ${ctx.curveNote}. No se inventa un escenario.`)];
  if (ctx.spend30 <= 0 || ctx.leads30 <= 0) return [unchecked('PLAN-02', 'planificacion', 'sin gasto o sin leads en los 30 días cerrados (sin marca)')];
  const cpl = a.cpl.value;
  const lines = ctx.scenarios.map((s) => {
    const marg = s.marginalCpl !== null && s.delta !== 0 ? ` · ${s.delta > 0 ? 'cada lead adicional cuesta' : 'cada lead que se deja de tener ahorra'} ${money(Math.abs(s.marginalCpl), a.currency)}${cpl && s.delta > 0 ? (s.marginalCpl > cpl ? ` (más que el CPL máximo de ${money(cpl, a.currency)})` : ` (dentro del CPL máximo de ${money(cpl, a.currency)})`) : ''}` : '';
    return `${s.delta === 0 ? 'Igual' : signed(s.delta)}: ${money(s.spend, a.currency)} al mes → ${s.leadsLow}–${s.leadsHigh} leads (central ${s.leads})${marg}${s.overCapacity ? ' · SUPERA LA CAPACIDAD del cliente' : ''}.`;
  });
  return [
    item('PLAN-02', 'planificacion', 'argumento', 'info', 'Escenarios de presupuesto (sin marca)', {
      risk: 'RC',
      lines: [...lines, `Curva: ${ctx.curveNote}; b = ${ctx.curve.b} (${ctx.curve.bLow}–${ctx.curve.bHigh}).`, `CPL máximo: ${cpl ? `${money(cpl, a.currency)} (${a.cpl.note})` : `sin CPL máximo (${a.cpl.note})`}.`],
      todo: ['Es un argumento para hablar con el cliente: el presupuesto es suyo y no hay botón de aprobar.'],
      data: { scenarios: ctx.scenarios, curve: ctx.curve },
      priority: 5
    })
  ];
}

/** PLAN-03 · propuesta de reducción honesta: cuánto se ahorra y qué se pierde. */
function planReduction(a: PlanInput, ctx: Ctx): PlanItemDraft[] {
  const reasons: string[] = [];
  const up = ctx.scenarios.find((s) => s.delta > 0);
  const down = ctx.scenarios.find((s) => s.delta < 0);
  if (a.cpl.value && ctx.marginal !== null && ctx.marginal > a.cpl.value) reasons.push(`el lead adicional ya cuesta ${money(ctx.marginal, a.currency)}, más que el CPL máximo (${money(a.cpl.value, a.currency)})`);
  if (ctx.lights.capacidad.state === 'rojo') reasons.push(`la capacidad del cliente está llena (${ctx.lights.capacidad.why})`);
  const next = ctx.seasonal.find((s) => s.month === Number(addDays(a.today, 31).slice(5, 7)));
  if (next && next.index < 0.8 && next.years >= 2) reasons.push(`el mes que viene la demanda suele bajar (índice ${next.index} con ${next.years} años de histórico)`);
  if (!reasons.length) return [fine('PLAN-03', 'planificacion', 'Sin motivo para proponer una reducción', [up && a.cpl.value && up.marginalCpl !== null ? `El lead adicional con +20 % costaría ${money(up.marginalCpl, a.currency)} (máximo ${money(a.cpl.value, a.currency)}).` : 'Sin curva, capacidad ni temporada que lo pidan.'])];
  const lines = [`Motivo: ${reasons.join('; ')}.`];
  if (down && down.marginalCpl !== null) lines.push(`Con −20 %: se ahorran ${money(ctx.spend30 - down.spend, a.currency)} al mes y se pierden ${round(-down.extraLeads, 1)} leads (rango ${round(ctx.leads30 - down.leadsHigh, 1)} a ${round(ctx.leads30 - down.leadsLow, 1)}).`);
  else lines.push('Sin curva estimable: no se puede decir cuántos leads se pierden; se propone bajar por tramos de 10 % y medir.');
  return [
    item('PLAN-03', 'planificacion', 'argumento', 'mal', 'Propuesta de reducción honesta', {
      risk: 'RC',
      lines,
      todo: ['Contárselo al cliente con estas cifras (ahorro y lo que se pierde). Si hay un servicio con la agenda llena, bajar o pausar ese servicio y decirlo.'],
      exposure: down ? round(ctx.spend30 - down.spend) : null,
      data: { reasons },
      priority: 8
    })
  ];
}

/** ESC-04 · escalar donde hay margen (solo con el semáforo en verde y el lead adicional por debajo del máximo). */
function escalate(a: PlanInput, ctx: Ctx): PlanItemDraft[] {
  const up = ctx.scenarios.find((s) => s.delta > 0);
  if (!ctx.lights.green) {
    const off = (['medicion', 'calidad', 'capacidad'] as const).filter((k) => ctx.lights[k].state !== 'verde').map((k) => `${k}: ${ctx.lights[k].why}`);
    return [item('ESC-04', 'margen', 'evidencia', 'info', 'Escalar: bloqueado por el semáforo', { lines: [`No se propone subir presupuesto ni objetivo hasta que las tres luces estén en verde. Falta: ${off.join('; ')}.`] })];
  }
  if (!up || up.marginalCpl === null || !a.cpl.value) return [unchecked('ESC-04', 'margen', !a.cpl.value ? 'sin CPL máximo' : 'sin curva estimable para el escenario de subida')];
  if (up.marginalCpl > a.cpl.value) return [fine('ESC-04', 'margen', 'No hay margen para escalar', [`El lead adicional con +20 % costaría ${money(up.marginalCpl, a.currency)}, más que el máximo (${money(a.cpl.value, a.currency)}).`])];
  return [
    item('ESC-04', 'margen', 'argumento', 'mal', 'Hay margen: argumento para subir un 10-20 %', {
      risk: 'RC',
      lines: [`Semáforo en verde. Con +20 %: ${up.leadsLow}–${up.leadsHigh} leads al mes (central ${up.leads}); el lead adicional costaría ${money(up.marginalCpl, a.currency)} frente a un máximo de ${money(a.cpl.value, a.currency)}.`, 'Subir el presupuesto es dinero del cliente: la salida es un argumento con escenario, no un botón.'],
      todo: ['Proponerlo al cliente; si acepta, subir un 10-20 % y evaluar tras 1-2 ciclos de conversión.'],
      exposure: round(up.spend - ctx.spend30),
      priority: 7
    })
  ];
}

/** NEG-02 · capacidad del cliente como puerta: con la agenda llena, bajar o pausar ese servicio y decirlo; nunca subir. */
function capacityGate(a: PlanInput, ctx: Ctx): PlanItemDraft[] {
  const c = ctx.lights.capacidad;
  if (c.state === 'gris') return [unchecked('NEG-02', 'margen', `${c.why}${a.capacitySource ? ` (${a.capacitySource})` : ''}. Sin ese dato no se propone escalar.`)];
  if (c.state !== 'rojo') return [fine('NEG-02', 'margen', 'Capacidad del cliente con hueco', [c.why])];
  return [
    item('NEG-02', 'margen', 'propuesta', 'mal', 'El cliente no puede atender más leads', {
      risk: 'R2',
      lines: [`${c.why}. Cada lead de más ahora es un lead que nadie atiende.`],
      todo: ['Bajar el presupuesto un 15-25 % (o pausar el servicio con la agenda llena) dentro de la banda acordada, y decírselo al cliente. Nunca subir.'],
      exposure: round(ctx.spend30 * 0.2),
      prediction: predict('Con la agenda llena, bajar el gasto no reduce las ventas: reduce leads que no se atendían.', 'Coste y leads', { metric: 'coste', low: -0.25, high: -0.15 }, 'Si la capacidad vuelve a tener hueco (menos del 70 %), volver al presupuesto anterior.', a.t.evalVentanaDias, a),
      actionKey: 'bajar_presupuesto_capacidad',
      priority: 9
    })
  ];
}

/** CUO-02 · cuota perdida por presupuesto: redistribuir dentro del contrato o argumento para el cliente. */
function budgetLostShare(a: PlanInput, ctx: Ctx): PlanItemDraft[] {
  const { from, to } = matureWindow30(a);
  const out: PlanItemDraft[] = [];
  for (const c of live(a).filter((x) => x.channelType === 'SEARCH' && !x.brand)) {
    // Lote 5A (D5): la cifra de Google de 30 días o la de los días ponderada por las ELEGIBLES (antes, por las conseguidas,
    // que infravalora la pérdida: los días que más se pierde son los de menos impresiones).
    const share = campaignShare30(a, c);
    const lost = share?.budgetLost ?? null;
    if (lost === null || lost < 0.1) continue;
    const t = totals(a.daily, from, to, (d) => d.campaignNativeId === c.nativeId);
    const head = budgetHeadroom(share, { cost: t.cost, conversions: t.conversions });
    const headLine = head ? `Recuperar lo perdido costaría unos ${money(head.extraCost, a.currency)} más al mes (+${Math.round(head.impressionsUp * 100)} % de impresiones, si las búsquedas recuperadas se ganan como las de ahora) y traería entre 0 y ${head.extraLeads} leads más, normalmente más caros que los de ahora.` : null;
    // U10: «deja de salir en 1 de cada 3 búsquedas porque se le acaba el presupuesto del día» (no «pierde 34 % de cuota»).
    const says = budgetLostPhrase(lost);
    const ts = targetState(c);
    if (ts !== true && /MAXIMIZE_CONVERSION/.test(c.biddingStrategyType ?? '')) {
      out.push(
        item('CUO-02', 'margen', 'evidencia', 'info', `«${c.name}» ${says}${ts === false ? ' (sin objetivo de CPA)' : ''}`, {
          lines: ts === false ? ['En maximizar conversiones sin objetivo, estar limitada por presupuesto es el diseño: solo importa si el CPL está dentro del máximo.', ...(headLine ? [headLine] : [])] : ['No se ha podido leer si la campaña tiene objetivo de CPA: compruébalo en Google Ads. Sin objetivo, estar limitada es el diseño; con objetivo, es margen.', ...(headLine ? [headLine] : [])],
          entityKey: c.nativeId,
          campaignNativeIds: [c.nativeId]
        })
      );
      continue;
    }
    const curve = ctx.campaignCurves.get(c.nativeId) ?? ctx.curve;
    const marg = curve && t.conversions > 0 ? marginalCplAt(t.cost, t.conversions, curve.b) : null;
    const cpl = a.cpl.value;
    if (marg !== null && cpl && marg <= cpl && ctx.transfers.some((x) => x.to === c.nativeId)) {
      const tr = ctx.transfers.filter((x) => x.to === c.nativeId);
      out.push(
        item('CUO-02', 'margen', 'propuesta', 'mal', `Mover presupuesto a «${c.name}»: ${says}`, {
          risk: 'R2',
          entityKey: c.nativeId,
          campaignNativeIds: [c.nativeId, ...tr.map((x) => x.from)],
          lines: [`El lead adicional ahí costaría ${money(marg, a.currency)} (máximo ${money(cpl, a.currency)}).`, ...tr.map((x) => `Desde «${campaignName(a, x.from)}»: ${money(x.amount, a.currency)} al mes.`)],
          todo: ['Redistribuir dentro del presupuesto del contrato (mismo total), en pasos de ±20 % como mucho.'],
          prediction: predict('El euro rinde más en la campaña limitada que en la que cede presupuesto.', 'Conversiones de las campañas afectadas', { metric: 'conversiones', low: 0, high: 0.15 }, 'Si las conversiones bajan más de un 10 % en 28 días, volver al reparto anterior.', a.t.evalVentanaDias, a),
          actionKey: 'redistribuir_presupuesto',
          priority: 7
        })
      );
    } else {
      out.push(
        item('CUO-02', 'margen', 'argumento', marg !== null && cpl && marg <= cpl ? 'mal' : 'info', `«${c.name}» ${says}`, {
          risk: 'RC',
          entityKey: c.nativeId,
          campaignNativeIds: [c.nativeId],
          lines: [marg !== null ? `El lead adicional costaría ${money(marg, a.currency)}${cpl ? ` (máximo ${money(cpl, a.currency)})` : ''}: se compara el lead ADICIONAL, no el medio.` : 'Sin los simuladores de Google no se estima el coste del lead adicional.', ...(headLine ? [headLine] : [])],
          todo: ['Si el lead adicional está dentro del máximo y no hay de dónde redistribuir: argumento para el cliente con la cota de crecimiento (Escenarios de presupuesto).']
        })
      );
    }
  }
  return out.length ? out : [fine('CUO-02', 'margen', 'Ninguna campaña de búsqueda pierde más del 10 % de cuota por presupuesto')];
}

/** PUJ-05 · reparto por retorno marginal entre campañas (con las curvas de los simuladores). */
function marginalSplit(a: PlanInput, ctx: Ctx): PlanItemDraft[] {
  if (!ctx.transfers.length) return [fine('PUJ-05', 'margen', 'El reparto entre campañas ya está equilibrado (o no hay curvas para afirmar otra cosa)', [ctx.campaignCurves.size < 2 ? 'Hacen falta simulaciones de al menos dos campañas.' : 'Ningún traslado mejora más de un 10 % el retorno del euro.'])];
  return [
    item('PUJ-05', 'margen', 'propuesta', 'mal', 'Reparto del presupuesto por retorno marginal', {
      risk: 'R2',
      campaignNativeIds: [...new Set(ctx.transfers.flatMap((x) => [x.from, x.to]))],
      lines: [
        ...ctx.transfers.map((x) => `De «${campaignName(a, x.from)}» a «${campaignName(a, x.to)}»: ${money(x.amount, a.currency)} al mes.`),
        `Leads esperados de más: ${ctx.gainLeads} al mes, mismo total de gasto.`,
        ctx.equalValue ? 'Sin valor del lead por servicio en el acuerdo: se supone que un lead vale lo mismo en todas (se iguala el CPA marginal).' : 'Se iguala valor del lead ÷ CPA marginal.'
      ],
      todo: ['Cambiar los presupuestos a mano, ±20 % como mucho por campaña, sin salir de la banda acordada ni de la capacidad.'],
      prediction: predict('Igualar el retorno marginal da más leads con el mismo gasto.', 'Conversiones de la cuenta', { metric: 'conversiones', low: 0, high: Math.max(0.02, round(ctx.gainLeads / Math.max(1, ctx.leads30), 2)) }, 'Si las conversiones bajan más de un 10 % en 28 días, volver al reparto anterior.', a.t.evalVentanaDias, a),
      actionKey: 'redistribuir_presupuesto',
      priority: 6
    })
  ];
}

/** PUJ-02 · estrategia coherente con el volumen (por cuenta y cartera, no por campaña). */
function strategyVolume(a: PlanInput): PlanItemDraft[] {
  const { from, to } = matureWindow30(a);
  const lm = leadsMonth(a);
  if (lm < 15) return [item('PUJ-02', 'margen', 'evidencia', 'info', `Contexto: ${lm} conversiones al mes en toda la cuenta`, { lines: ['Con menos de 15 al mes: maximizar conversiones sin objetivo o cartera común. No es una alerta, es contexto.'] })];
  const out: PlanItemDraft[] = [];
  const groups = new Map<string, CampaignIn[]>();
  for (const c of live(a)) {
    const k = c.biddingStrategyNativeId ? `cartera:${c.biddingStrategyNativeId}` : `campana:${c.nativeId}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(c);
  }
  for (const [k, cs] of groups) {
    const conv = cs.reduce((s, c) => s + totals(a.daily, from, to, (d) => d.campaignNativeId === c.nativeId).conversions, 0);
    const withTarget = cs.filter(hasTarget);
    if (withTarget.length && conv < 15) {
      out.push(
        item('PUJ-02', 'margen', 'propuesta', 'mal', `Objetivo exigente con ${round(conv, 1)} conversiones en 30 días: ${cs.map((c) => `«${c.name}»`).join(', ')}`, {
          risk: 'R3',
          entityKey: k,
          campaignNativeIds: cs.map((c) => c.nativeId),
          lines: ['Google no recomienda objetivo por debajo de 7 conversiones; los practicantes piden 15 al mes para pujar a una acción [umbrales con origen en 10 §1.6 y 06].'],
          todo: ['Cartera común o estrategia menos exigente (maximizar conversiones sin objetivo). Fusionar solo si no hay motivo de negocio para la separación. R3: con Enric.'],
          prediction: predict('Con más señal por estrategia, el algoritmo deja de ir a ciegas.', 'CPL de las campañas afectadas', { metric: 'cpl', low: -0.15, high: 0.05 }, 'Si el CPL sube más de un 20 % en 28 días, volver a la estrategia anterior.', 28, a),
          actionKey: 'estrategia_menos_exigente',
          priority: 5
        })
      );
    }
    for (const c of cs.filter((x) => x.biddingStrategyType === 'TARGET_SPEND' || x.biddingStrategyType === 'MAXIMIZE_CLICKS')) {
      // R2: 60 días maduros, con el mismo final que la ventana de 30.
      const t = totals(a.daily, addDays(to, -59), to, (d) => d.campaignNativeId === c.nativeId);
      if (c.brand || t.conversions <= 0 || a.daily.filter((d) => d.campaignNativeId === c.nativeId).length < 30) continue;
      out.push(item('PUJ-02', 'margen', 'propuesta', 'mal', `«${c.name}» puja a clics teniendo conversiones medidas`, { risk: 'R3', entityKey: c.nativeId, campaignNativeIds: [c.nativeId], lines: [`${round(t.conversions, 1)} conversiones en 60 días.`], todo: ['Pasar a maximizar conversiones (sin objetivo al principio).'], prediction: predict('Pujar a conversiones con conversiones medidas baja el coste por lead.', 'CPL', { metric: 'cpl', low: -0.2, high: 0 }, 'Si el CPL sube más de un 20 % en 28 días, volver a clics.', 28, a), actionKey: 'pasar_a_conversiones', priority: 5 }));
    }
  }
  return out.length ? out : [fine('PUJ-02', 'margen', 'Las estrategias encajan con el volumen de conversiones')];
}

/** PUJ-04 · objetivo irreal y «bajar el tCPA como pide Google». */
function unrealTarget(a: PlanInput): PlanItemDraft[] {
  const out: PlanItemDraft[] = [];
  const to = matureTo(a);
  // R2: el resultado de un cambio solo se admite cuando su ventana posterior ya es madura; las ventanas siguen ancladas al cambio.
  const matureEnd = matureWindow30(a).to;
  for (const c of live(a).filter((x) => x.targetCpa !== null && x.targetCpa > 0)) {
    const t = totals(a.daily, addDays(to, -89), to, (d) => d.campaignNativeId === c.nativeId);
    const cpa = t.conversions >= 5 ? t.cost / t.conversions : null;
    if (cpa !== null && c.targetCpa! < 0.7 * cpa) {
      out.push(item('PUJ-04', 'margen', 'propuesta', 'mal', `«${c.name}»: CPA objetivo de ${money(c.targetCpa!, a.currency)} frente a ${money(cpa, a.currency)} real en 90 días`, { risk: 'R3', entityKey: c.nativeId, campaignNativeIds: [c.nativeId], lines: ['Un objetivo muy por debajo del CPA histórico ahoga la entrega.'], todo: ['Receta de Rooijmans: CPA objetivo que el negocio acepta (el CPL máximo), tope de CPC en el percentil 90-95 de los términos que convierten y cambios de 10-20 %.'], prediction: predict('Un objetivo alcanzable devuelve volumen sin subir el CPL por encima del máximo.', 'Conversiones', { metric: 'conversiones', low: 0, high: 0.3 }, 'Si el CPL pasa del máximo durante 28 días, volver al objetivo anterior.', 28, a), actionKey: 'objetivo_realista', priority: 6 }));
    }
  }
  for (const ch of a.changes.filter((x) => x.changedFields.some((f) => /target_?cpa/i.test(f)))) {
    const cid = ch.campaignNativeId;
    if (!cid) continue;
    const before = totals(a.daily, addDays(ch.day, -14), addDays(ch.day, -1), (d) => d.campaignNativeId === cid);
    const after = totals(a.daily, addDays(ch.day, 7), addDays(ch.day, 14), (d) => d.campaignNativeId === cid);
    if (addDays(ch.day, 14) > matureEnd || before.clicks < 20 || after.clicks < 10) continue;
    const cpcUp = after.cost / after.clicks / (before.cost / before.clicks) - 1;
    const convDown = (after.conversions / 8) / Math.max(0.01, before.conversions / 14) - 1;
    if (cpcUp > 0.15 && convDown < -0.2) out.push(item('PUJ-04', 'margen', 'propuesta', 'mal', `«${campaignName(a, cid)}»: tras cambiar el objetivo el ${ch.day}, CPC ${signed(cpcUp)} y conversiones ${signed(convDown)}`, { risk: 'R3', entityKey: `${cid}:${ch.day}`, campaignNativeIds: [cid], lines: [`Cambio de ${ch.userEmail ?? 'alguien'} (${ch.actorClass}).`], todo: ['Volver al objetivo anterior o aplicar la receta de Rooijmans (objetivo que el negocio acepta, tope de CPC, pasos de 10-20 %).'], prediction: predict('Deshacer un objetivo irreal recupera conversiones.', 'Conversiones', { metric: 'conversiones', low: 0, high: 0.3 }, 'Si no se recuperan en 28 días, revisar con Enric.', 28, a), actionKey: 'objetivo_realista', priority: 6 }));
  }
  return out.length ? out : [fine('PUJ-04', 'margen', 'Ningún objetivo de CPA irreal ni cambio de objetivo con mal resultado')];
}

/** PUJ-06 · «manos quietas»: no tocar hasta el día X (semáforo; en solo lectura no bloquea nada). */
export function handsOff(a: PlanInput): Map<string, { until: string; reason: string; touches: number }> {
  const out = new Map<string, { until: string; reason: string; touches: number }>();
  for (const c of live(a)) {
    const big = a.changes
      .filter((ch) => ch.campaignNativeId === c.nativeId)
      .filter((ch) => {
        if (ch.changedFields.some((f) => /bidding_?strategy(_type)?$|biddingStrategyType/i.test(f))) return true;
        const o = numericLeaf(ch.oldValue, BIG_KEYS);
        const n = numericLeaf(ch.newValue, BIG_KEYS);
        return o !== null && n !== null && o > 0 && Math.abs(n / o - 1) > a.t.planCambioGrandePct;
      })
      .sort((x, y) => y.day.localeCompare(x.day));
    const learning = a.learning.filter((l) => l.campaignNativeId === c.nativeId && /LEARNING/.test(l.biddingStatus ?? '')).sort((x, y) => y.day.localeCompare(x.day))[0];
    if (!big.length && !learning) continue;
    const last = big[0]?.day ?? learning!.day;
    const until = addDays(last, a.t.planManosQuietasDias);
    if (until < a.today && !learning) continue;
    const touches = big.filter((b) => b.day >= addDays(a.today, -a.t.planManosQuietasDias)).length;
    out.set(c.nativeId, { until, reason: learning && learning.day >= addDays(a.today, -2) ? 'en aprendizaje' : `cambio grande el ${last}`, touches });
  }
  return out;
}
function handsOffItems(a: PlanInput, ctx: Ctx): PlanItemDraft[] {
  if (!ctx.handsOff.size) return [fine('PUJ-06', 'margen', 'Ninguna campaña en «manos quietas»')];
  return [...ctx.handsOff].map(([id, h]) =>
    item('PUJ-06', 'margen', 'evidencia', h.touches >= 2 ? 'mal' : 'info', `«${campaignName(a, id)}»: no tocar hasta el ${h.until}`, {
      entityKey: id,
      campaignNativeIds: [id],
      blockedUntil: h.until,
      lines: [`Motivo: ${h.reason}.`, ...(h.touches >= 2 ? [`Se ha tocado ${h.touches} veces en ${a.t.planManosQuietasDias} días con cambios de más de ${pct(a.t.planCambioGrandePct)}: el algoritmo no llega a aprender.`] : [])],
      todo: ['Las propuestas sobre esta campaña esperan a esa fecha (en solo lectura la herramienta no bloquea nada: es un semáforo).']
    })
  );
}

/** PUJ-07 · horario y dispositivo (≥ 10 conversiones por segmento; llamada y formulario por separado). */
function hourDevice(a: PlanInput): PlanItemDraft[] {
  const seg = need(a.data.segmentos, 'PUJ-07', 'margen', 'segmentos');
  if (!seg.ok) return [seg.res];
  const out: PlanItemDraft[] = [];
  const cpl = a.cpl.value;
  for (const c of live(a)) {
    const rows = seg.rows.filter((r) => r.campaignNativeId === c.nativeId);
    const byDev = new Map<string, { clicks: number; cost: number; conv: number }>();
    for (const r of rows) {
      const k = r.device ?? 'OTRO';
      const p = byDev.get(k) ?? { clicks: 0, cost: 0, conv: 0 };
      byDev.set(k, { clicks: p.clicks + r.clicks, cost: p.cost + r.cost, conv: p.conv + r.conversions });
    }
    const all = [...byDev.values()].reduce((s, x) => ({ clicks: s.clicks + x.clicks, cost: s.cost + x.cost, conv: s.conv + x.conv }), { clicks: 0, cost: 0, conv: 0 });
    for (const [dev, x] of byDev) {
      const rest = { clicks: all.clicks - x.clicks, cost: all.cost - x.cost, conv: all.conv - x.conv };
      if (x.conv < 10 || rest.conv < 10) continue;
      const wi = wilson(x.conv, x.clicks);
      const wr = wilson(rest.conv, rest.clicks);
      const cpaD = x.cost / x.conv;
      const cpaR = rest.cost / rest.conv;
      if (wi.high < wr.low && cpaD > 1.5 * cpaR)
        out.push(item('PUJ-07', 'margen', 'propuesta', 'mal', `«${c.name}»: en ${dev.toLowerCase()} el lead cuesta ${money(cpaD, a.currency)} frente a ${money(cpaR, a.currency)} en el resto`, { risk: 'R2', entityKey: `${c.nativeId}:${dev}`, campaignNativeIds: [c.nativeId], lines: [`90 días: ${round(x.conv, 1)} conversiones en ${x.clicks} clics; tasa ${pct(x.conv / x.clicks)} (intervalo ${pct(wi.low)}–${pct(wi.high)}) frente a ${pct(rest.conv / rest.clicks)}.`], todo: ['Con Smart Bidding solo sirven tres cosas: −100 % en ese dispositivo, CPA objetivo distinto por dispositivo, o nada. Preferir el CPA distinto.'], prediction: predict('Pagar menos donde el lead sale caro baja el CPL sin perder leads baratos.', 'CPL', { metric: 'cpl', low: -0.15, high: 0 }, 'Si las conversiones caen más de un 15 % en 28 días, quitar el ajuste.', 28, a), actionKey: 'ajuste_dispositivo', priority: 4 }));
    }
    // Franja de madrugada (0-6 h) con gasto y sin ninguna conversión en 90 días. Formulario y llamada se deciden aparte.
    // ADS-17-HORAS: la misma definición que excluye estas horas de las franjas de hour-opportunities.ts (sin solaparse).
    // Si faltan datos (desglose viejo, medición rota, pocas conversiones esperadas, días sin madurar) no hay orden de
    // recorte ni predicción: se enseña como «Revisar», igual que las franjas exploratorias.
    const night = nightTotals(rows);
    const gaps = nightFlagged(night, cpl) ? nightGaps(a, c.nativeId, rows) : [];
    if (nightFlagged(night, cpl) && gaps.length)
      out.push(
        item('PUJ-07', 'margen', 'evidencia', 'mal', `Revisar «${c.name}» de madrugada: ${money(night.cost, a.currency)} y ${night.clicks} clics sin conversiones`, {
          entityKey: `${c.nativeId}:madrugada`,
          campaignNativeIds: [c.nativeId],
          lines: [`${night.clicks} clics entre las 0 y las 7 h en 90 días.`, 'Señal exploratoria: faltan datos para proponer un recorte.', ...gaps.map((g) => `Falta: ${g}.`)],
          todo: [...REVIEW_TODO],
          actionKey: 'revisar_franja_horaria',
          priority: 2,
          data: { exploratory: true, gaps }
        })
      );
    else if (nightFlagged(night, cpl))
      out.push(item('PUJ-07', 'margen', 'propuesta', 'mal', `«${c.name}»: ${money(night.cost, a.currency)} de madrugada en 90 días sin ninguna conversión`, { risk: 'R2', entityKey: `${c.nativeId}:madrugada`, campaignNativeIds: [c.nativeId], lines: [`${night.clicks} clics entre las 0 y las 7 h.`], todo: ['Quitar el recurso de llamada fuera del horario de la ficha (no la campaña: los formularios nocturnos suelen ser los leads más baratos). Apagar la franja solo si tampoco llegan formularios.'], prediction: predict('El gasto nocturno sin leads se recorta sin perder conversiones.', 'Coste', { metric: 'coste', low: -0.1, high: 0 }, 'Si las conversiones caen más de un 10 % en 28 días, volver a la programación anterior.', 28, a), actionKey: 'programacion_horaria', priority: 4 }));
  }
  return out.length ? out : [fine('PUJ-07', 'margen', 'Horario y dispositivo sin diferencias que se puedan afirmar (≥ 10 conversiones por segmento)')];
}

/**
 * PUJ-07 completo: dispositivo y madrugada (arriba) más las franjas horarias del resto del día (ADS-17-HORAS,
 * hour-opportunities.ts), bajo el mismo apagado por volumen. Las franjas son diagnósticos «Revisar» (exploratorios, sin
 * ajuste ni predicción); si hay alguno, se quita el «sin diferencias» para no contradecirlo.
 */
function hourDeviceAndBands(a: PlanInput): PlanItemDraft[] {
  const base = hourDevice(a);
  const bands = hourOpportunities(a);
  if (!bands.some((b) => b.status === 'mal')) return [...base, ...bands];
  return [...base.filter((b) => !(b.capability === 'PUJ-07' && b.status === 'bien')), ...bands];
}

/** PUJ-08 · exclusión de datos con las fechas ya calculadas (medición rota). */
function dataExclusion(a: PlanInput): PlanItemDraft[] {
  const lag = 1;
  const out: PlanItemDraft[] = [];
  const episodes = [...(a.measurement.open ? [{ startedAt: a.measurement.open.startedAt, resolvedAt: null as Date | null }] : []), ...a.measurement.resolved.filter((r) => a.now.getTime() - r.resolvedAt.getTime() < 30 * 86_400_000)];
  for (const e of episodes) {
    const start = addDays(e.startedAt.toISOString().slice(0, 10), -lag);
    const end = e.resolvedAt ? e.resolvedAt.toISOString().slice(0, 10) : a.today;
    out.push(
      item('PUJ-08', 'margen', 'propuesta', 'mal', `Exclusión de datos del ${start} al ${end}${e.resolvedAt ? '' : ' (medición aún rota: alargar el fin hasta el arreglo)'}`, {
        risk: 'R3',
        entityKey: `exclusion:${start}`,
        lines: [`Desde el inicio de la caída menos ${lag} día de retraso de conversión hasta el arreglo, para que la puja no aprenda de días sin medir (cubre ≥ 90 % de los clics afectados).`],
        todo: ['Herramientas → Exclusiones de datos: aplicarla cuanto antes, en las campañas afectadas. No rellenar conversiones; si se rellenan, al menos 5 días después.'],
        prediction: predict('Sin la exclusión, Smart Bidding baja pujas por un hueco de medición, no por el mercado.', 'Conversiones tras el arreglo', { metric: 'conversiones', low: -0.05, high: 0.2 }, 'Una exclusión no se deshace: si el periodo estaba mal, se corrige su fecha.', 28, a),
        actionKey: 'exclusion_de_datos',
        priority: 9
      })
    );
  }
  return out.length ? out : [fine('PUJ-08', 'margen', 'Sin medición rota reciente: no hace falta excluir datos')];
}

/** PUJ-10 · CPC anómalo y topes de cartera que impiden entrar en subastas. */
function cpcAnomaly(a: PlanInput): PlanItemDraft[] {
  const out: PlanItemDraft[] = [];
  const { to } = matureWindow30(a);
  for (const c of live(a)) {
    const last = totals(a.daily, addDays(to, -6), to, (d) => d.campaignNativeId === c.nativeId);
    if (last.clicks < 10 || last.cost < 7 * a.t.sueloMoneda) continue;
    const weekly: number[] = [];
    for (let w = 1; w <= 12; w++) {
      const t = totals(a.daily, addDays(to, -6 - 7 * w), addDays(to, -7 * w), (d) => d.campaignNativeId === c.nativeId);
      if (t.clicks >= 5) weekly.push(t.cost / t.clicks);
    }
    const med = median(weekly);
    const cpc = last.cost / last.clicks;
    if (med && weekly.length >= 6 && cpc >= a.t.planCpcFactor * med) out.push(item('PUJ-10', 'dinero', 'evidencia', 'mal', `«${c.name}»: CPC de ${money(cpc, a.currency)} en 7 días, ${round(cpc / med, 1)} veces su mediana semanal`, { entityKey: `${c.nativeId}:cpc`, campaignNativeIds: [c.nativeId], exposure: round(last.cost - last.clicks * med), lines: [`Mediana de 12 semanas: ${money(med, a.currency)}.`], todo: ['Mirar qué términos y qué cambios lo explican (historial); si es la puja, revisar el objetivo o poner tope.'] }));
  }
  const caps = a.data.topes?.ok ? (a.data.topes.rows ?? []) : [];
  const convTerms = a.terms.filter((t) => t.conversions > 0 && t.clicks > 0).map((t) => t.cost / t.clicks).sort((x, y) => x - y);
  const p90 = convTerms.length >= 3 ? convTerms[Math.floor(0.9 * (convTerms.length - 1))] : null;
  for (const cap of caps.filter((x) => x.cpcCeiling !== null)) {
    const camps = live(a).filter((c) => c.biddingStrategyNativeId === cap.strategyNativeId);
    for (const c of camps) {
      // Lote 5A (D5): ponderada por elegibles (o la cifra de Google), no por las impresiones conseguidas.
      const rankLost = campaignShare30(a, c)?.rankLost ?? null;
      if (p90 !== null && rankLost !== null && rankLost >= 0.15 && cap.cpcCeiling! < p90)
        out.push(item('PUJ-10', 'margen', 'propuesta', 'mal', `Tope de CPC de ${money(cap.cpcCeiling!, a.currency)} en «${cap.name ?? cap.strategyNativeId}» por debajo de lo que cuestan los términos que convierten`, { risk: 'R2', entityKey: `tope:${cap.strategyNativeId}:${c.nativeId}`, campaignNativeIds: [c.nativeId], lines: [`Percentil 90 del CPC de los términos con conversión: ${money(p90, a.currency)}; «${c.name}» ${rankLostPhrase(rankLost)}.`], todo: [`Subir el tope hacia ${money(p90, a.currency)} en pasos de 10-20 %.`], prediction: predict('Con el tope a la altura de los términos que convierten, la campaña entra en las subastas buenas.', 'Conversiones', { metric: 'conversiones', low: 0, high: 0.2 }, 'Si el CPL pasa del máximo en 28 días, volver al tope anterior.', 28, a), actionKey: 'subir_tope_cpc', priority: 5 }));
    }
  }
  return out.length ? out : [fine('PUJ-10', 'dinero', 'CPC dentro de lo habitual y sin topes que estorben')];
}

/** PUJ-11 y CUO-06 · marca: gasto defensivo, aparte, con su regla única. */
function brandRules(a: PlanInput): PlanItemDraft[] {
  const brandCamps = live(a).filter((c) => c.brand);
  if (!brandCamps.length) return [fine('CUO-06', 'margen', 'Sin campaña de marca', ['La marca dentro de lo genérico la mira la auditoría (paso 3).'])];
  const out: PlanItemDraft[] = [];
  const { from, to } = matureWindow30(a);
  for (const c of brandCamps) {
    const t = totals(a.daily, from, to, (d) => d.campaignNativeId === c.nativeId);
    if (isSmart(c.biddingStrategyType))
      out.push(item('PUJ-11', 'margen', 'propuesta', 'mal', `Marca con Smart Bidding: «${c.name}» (${c.biddingStrategyType})`, { risk: 'R2', entityKey: c.nativeId, campaignNativeIds: [c.nativeId], exposure: round(t.cost), lines: [`${money(t.cost, a.currency)} en 30 días; CPC ${t.clicks ? money(t.cost / t.clicks, a.currency) : '—'}. Una campaña de marca en conversiones paga de más de forma sistemática.`], todo: ['Cuota de impresiones objetivo con tope de CPC bajo (o CPC manual).'], prediction: predict('La marca se gana igual pagando menos por clic.', 'Coste de la campaña de marca', { metric: 'coste', low: -0.4, high: -0.1 }, 'Si los leads de marca caen más de un 15 % en 28 días, volver a la estrategia anterior.', 28, a), actionKey: 'marca_cuota_tope', priority: 6 }));
    const perWeek = t.conversions / 4.3;
    out.push(
      item('CUO-06', 'margen', 'propuesta', 'info', `Marca: ${money(t.cost, a.currency)} en 30 días, informada aparte (gasto defensivo)`, {
        risk: 'R2',
        entityKey: `marca:${c.nativeId}`,
        campaignNativeIds: [c.nativeId],
        lines: ['Se mantiene si hay competidores pujando por ella (la API no da el informe de subastas: hay que mirarlo en la interfaz) o si una prueba midió que al apagarla se pierden leads totales.', perWeek >= 10 ? `Con ${round(perWeek, 1)} leads de marca a la semana se puede probar.` : `Con ${round(perWeek, 1)} leads de marca a la semana una prueba saldría «no concluyente» [opinión]: mantenerla con tope de CPC bajo.`],
        todo: [perWeek >= 10 ? 'Prueba por semanas alternas (4-8 semanas), midiendo leads totales del CRM, clics orgánicos y llamadas desde la ficha; la marca en campaña aparte y con puja sencilla.' : 'Mantenerla con tope de CPC bajo (PUJ-11).'],
        actionKey: 'prueba_marca'
      })
    );
  }
  return out;
}

/** LAN-01 · nivel de calidad guardado a diario, ponderado; es diagnóstico, no objetivo. */
function qualityScore(a: PlanInput): PlanItemDraft[] {
  const q = need(a.data.calidad, 'LAN-01', 'dinero', 'nivel de calidad');
  if (!q.ok) return [q.res];
  const rows = q.rows.filter((r) => r.impressions > 0 || r.cost > 0);
  const totalCost = rows.reduce((s, r) => s + r.cost, 0);
  const withQs = rows.filter((r) => r.qs !== null);
  if (!withQs.length) return [item('LAN-01', 'dinero', 'evidencia', 'info', 'Nivel de calidad: ninguna palabra con nota', { lines: ['En cuentas locales la mayoría de palabras no la tienen: es normal.'] })];
  const imp = withQs.reduce((s, r) => s + r.impressions, 0) || 1;
  const avg = withQs.reduce((s, r) => s + r.qs! * r.impressions, 0) / imp;
  const coverage = totalCost > 0 ? withQs.reduce((s, r) => s + r.cost, 0) / totalCost : 0;
  const below = (k: 'creative' | 'postClick' | 'predictedCtr') => withQs.filter((r) => r[k] === 'BELOW_AVERAGE').reduce((s, r) => s + r.impressions, 0) / imp;
  const prio = [...withQs].sort((x, y) => y.cost * (10 - y.qs!) - x.cost * (10 - x.qs!)).slice(0, 5);
  const bad = prio.filter((r) => r.qs! <= 4 && r.cost >= 2 * a.t.sueloMoneda);
  return [
    item('LAN-01', 'dinero', 'evidencia', bad.length ? 'mal' : 'info', `Nivel de calidad medio ${round(avg, 1)} (ponderado por impresiones)${a.qualityBefore !== null ? `, hace 30 días ${round(a.qualityBefore, 1)}` : ''}`, {
      lines: [
        `Cobertura: ${pct(coverage)} del gasto tiene nota.`,
        `Por debajo de la media: CTR esperado ${pct(below('predictedCtr'))}, anuncio ${pct(below('creative'))}, página ${pct(below('postClick'))} de las impresiones.`,
        ...prio.map((r) => `«${r.text}» (${r.match ?? '—'}): nota ${r.qs}, ${money(r.cost, a.currency)} en 30 días.`)
      ],
      todo: bad.length ? ['Primero lo que más pesa (gasto × (10 − nota)): el componente «por debajo de la media» dice si es el anuncio, la página o la relevancia.'] : [],
      exposure: bad.length ? round(bad.reduce((s, r) => s + r.cost, 0)) : null,
      data: { avg: round(avg, 2), coverage: round(coverage, 3) }
    })
  ];
}

/** LAN-02 · sintonía término → anuncio → landing con embeddings; se ordena por coste × (1 − similitud). */
function tuning(a: PlanInput): PlanItemDraft[] {
  if (!a.tuning) return [unchecked('LAN-02', 'dinero', 'sin textos de anuncios o de landing para comparar todavía')];
  const scored = a.tuning
    .map((t) => {
      const sims = [t.termAd, t.termLanding, t.adLanding].filter((x): x is number => x !== null);
      const s = sims.length ? sims.reduce((x, y) => x + y, 0) / sims.length : null;
      return { ...t, score: s === null ? null : t.cost * (1 - s) };
    })
    .filter((t) => t.score !== null)
    .sort((x, y) => y.score! - x.score!)
    .slice(0, 10);
  if (!scored.length) return [unchecked('LAN-02', 'dinero', 'no se pudo calcular ninguna similitud')];
  const worst = scored.filter((t) => Math.min(t.termAd ?? 1, t.termLanding ?? 1, t.adLanding ?? 1) < 0.45);
  return [
    item('LAN-02', 'dinero', 'evidencia', worst.length ? 'mal' : 'info', worst.length ? `${worst.length} término(s) con gasto lejos de su anuncio o de su página` : 'Términos, anuncios y páginas en sintonía', {
      lines: scored.map((t) => {
        const fix = (t.termAd ?? 1) < 0.45 && (t.termLanding ?? 1) < 0.45 ? 'negativa o página nueva' : (t.adLanding ?? 1) < 0.45 ? 'landing distinta' : (t.termAd ?? 1) < 0.45 ? 'anuncio propio para ese término' : 'bien';
        const f = (v: number | null) => (v === null ? '—' : round(v, 2));
        return `«${t.term}» (${money(t.cost, a.currency)}): término↔anuncio ${f(t.termAd)}, término↔página ${f(t.termLanding)}, anuncio↔página ${f(t.adLanding)} → ${fix}.`;
      }),
      todo: worst.length ? ['Para cada uno: negativa, landing distinta o encargo de página nueva (si la página es de la web del cliente, va al equipo web).'] : [],
      exposure: worst.length ? round(worst.reduce((s, t) => s + t.cost, 0)) : null
    })
  ];
}

/** LAN-03 · velocidad de las páginas que reciben gasto (CrUX y PageSpeed del núcleo). */
function speed(a: PlanInput): PlanItemDraft[] {
  const s = need(a.data.velocidad, 'LAN-03', 'terceros', 'velocidad');
  if (!s.ok) return [s.res];
  const slow = s.rows.filter((r) => (r.lcpMs !== null && r.lcpMs > 2500) || (r.inpMs !== null && r.inpMs > 200) || (r.cls !== null && r.cls > 0.1));
  if (!slow.length) return [fine('LAN-03', 'terceros', s.rows.length ? 'Las páginas con gasto cumplen LCP, INP y CLS en móvil' : 'Sin datos de velocidad de Google para estas páginas')];
  return slow.map((r) =>
    item('LAN-03', 'terceros', 'tarea', 'mal', `Página lenta con gasto: ${r.url}`, {
      entityKey: r.url.slice(0, 160),
      lines: [`LCP ${r.lcpMs === null ? '—' : `${round(r.lcpMs / 1000, 1)} s`} (≤ 2,5), INP ${r.inpMs ?? '—'} ms (≤ 200), CLS ${r.cls ?? '—'} (≤ 0,1); ${money(r.cost7d, a.currency)} en 7 días.`, 'No se estima el impacto en euros con estudios de proveedor: son correlaciones.'],
      todo: ['Encargo al equipo web con el gasto afectado; si la web no está en el contrato, es una oportunidad comercial (AGE-03).'],
      exposure: round(r.cost7d)
    })
  );
}

/** LAN-05 · landing con gasto y sin resultado, con la lista objetiva. */
function landingNoResult(a: PlanInput): PlanItemDraft[] {
  const p = need(a.data.paginas, 'LAN-05', 'terceros', 'páginas de destino');
  if (!p.ok) return [p.res];
  const cpl = a.cpl.value;
  if (!cpl) return [unchecked('LAN-05', 'terceros', `sin CPL máximo (${a.cpl.note})`)];
  const texts = new Map((a.data.textos_landing?.rows ?? []).map((t) => [t.url, t]));
  const bad = p.rows.filter((r) => r.conversions === 0 && r.cost >= a.t.planLandingFactorCpl * cpl);
  if (!bad.length) return [fine('LAN-05', 'terceros', 'Ninguna página con gasto alto y sin conversiones en 90 días')];
  const city = a.ficha?.zoneText ? normTerm(a.ficha.zoneText).split(/[ ,]+/).filter((w) => w.length > 3) : [];
  return bad.map((r) => {
    const t = texts.get(r.url);
    const check = t?.ok
      ? [`Teléfono visible (enlace tel:): ${t.hasTel ? 'sí' : 'NO'}.`, `Campos del formulario: ${t.formFields ?? 'sin formulario'}.`, `Ciudad o zona en la página: ${city.some((w) => normTerm(t.text).includes(w)) ? 'sí' : 'NO'}.`, `Reseñas u opiniones: ${t.mentionsReviews ? 'sí' : 'NO'}.`]
      : ['No se pudo leer la página para la lista objetiva.'];
    return item('LAN-05', 'terceros', 'tarea', 'mal', `${money(r.cost, a.currency)} en 90 días sin conversiones: ${r.url}`, { entityKey: r.url.slice(0, 160), exposure: round(r.cost), lines: [`${r.clicks} clics.`, ...check, 'Clics de rabia y abandono del formulario: sin Clarity conectado, sin comprobar.'], todo: ['Tarea de mejora de la página (equipo web) o cambiar la URL final a una que convierta.'] });
  });
}

/**
 * LAN-07 · embudo después del clic (ADS-17-GA4): clics de Ads → sesiones de pago → form_start → form_submit por página,
 * en lib/ads/funnel/. Un fallo inesperado no rompe la revisión: el elemento queda «sin comprobar».
 */
function funnel(a: PlanInput): PlanItemDraft[] {
  try {
    return funnelDiagnosis(a);
  } catch {
    return [unchecked('LAN-07', 'terceros', 'error interno al leer el embudo de Analytics; el resto de la revisión sigue')];
  }
}

/** PRO-10 · clics sin sesión: picos de clics de Ads sin sesiones de pago en GA4 (por día; la API no da IP). */
function clicksWithoutSession(a: PlanInput): PlanItemDraft[] {
  const g = need(a.data.ga4, 'PRO-10', 'dinero', 'sesiones de Analytics');
  if (!g.ok) return [g.res];
  const sessions = new Map(g.rows.map((r) => [r.day, r.sessions]));
  const days: { day: string; clicks: number; sessions: number; ratio: number }[] = [];
  for (let i = 1; i <= 28; i++) {
    const d = addDays(a.today, -i);
    const clicks = totals(a.daily, d, d).clicks;
    const s = sessions.get(d);
    if (s !== undefined && s > 0 && clicks > 0) days.push({ day: d, clicks, sessions: s, ratio: clicks / s });
  }
  if (days.length < 14) return [unchecked('PRO-10', 'dinero', `solo ${days.length} días con sesiones de pago en Analytics`)];
  const med = median(days.map((d) => d.ratio))!;
  const spikes = days.filter((d) => d.ratio > 2 * med && d.clicks >= 20);
  if (!spikes.length) return [fine('PRO-10', 'dinero', 'Los clics de Ads y las sesiones de pago de Analytics van a la par', [`Mediana de ${round(med, 2)} clics por sesión.`])];
  return [item('PRO-10', 'dinero', 'evidencia', 'mal', `${spikes.length} día(s) con picos de clics sin sesión`, { risk: 'R1', lines: [...spikes.map((d) => `${d.day}: ${d.clicks} clics y ${d.sessions} sesiones (${round(d.ratio, 1)} frente a ${round(med, 1)} habitual).`), 'Se usa como evidencia para «gasto sin conversiones» y para excluir zonas; NO como expediente de reembolso (Google casi nunca devuelve).'], todo: ['Mirar en Google Ads la zona y la red de esos días; excluir la zona si el pico viene de fuera.'] })];
}

/** ANU-01 · cobertura mínima de anuncios y recursos. */
function adCoverage(a: PlanInput): PlanItemDraft[] {
  const ads = need(a.data.anuncios, 'ANU-01', 'anuncios', 'anuncios');
  if (!ads.ok) return [ads.res];
  const cov = need(a.data.recursos_cobertura, 'ANU-01', 'anuncios', 'recursos');
  if (!cov.ok) return [cov.res];
  const lines: string[] = [];
  const groups = new Map<string, AdRow[]>();
  for (const r of ads.rows) (groups.get(r.adGroupNativeId) ?? groups.set(r.adGroupNativeId, []).get(r.adGroupNativeId)!).push(r);
  for (const [g, list] of groups) {
    const rsa = list.filter((x) => x.type === 'RESPONSIVE_SEARCH_AD');
    if (!rsa.length) lines.push(`Grupo «${list[0].adGroupName ?? g}» sin anuncio adaptable.`);
    for (const r of rsa) if (r.headlines.length < 5) lines.push(`Grupo «${r.adGroupName ?? g}»: anuncio con solo ${r.headlines.length} titulares.`);
  }
  const custSitelinks = cov.rows.customer.filter((f) => f === 'SITELINK').length;
  const hasCust = (f: string) => cov.rows.customer.includes(f);
  for (const c of live(a).filter((x) => x.channelType === 'SEARCH')) {
    const fields = cov.rows.campaign.filter((x) => x.campaignNativeId === c.nativeId).map((x) => x.field);
    const sitelinks = fields.filter((f) => f === 'SITELINK').length + custSitelinks;
    if (sitelinks < 4) lines.push(`«${c.name}»: ${sitelinks} enlaces de sitio (mínimo 4).`);
    if (a.ficha?.local && !fields.includes('CALL') && !hasCust('CALL') && !fields.includes('LOCATION') && !hasCust('LOCATION')) lines.push(`«${c.name}»: negocio local sin llamada ni ubicación.`);
  }
  if (!lines.length) return [fine('ANU-01', 'anuncios', 'Cobertura mínima de anuncios y recursos en orden', ['La «fuerza del anuncio» es higiene, no objetivo.'])];
  return [item('ANU-01', 'anuncios', 'tarea', 'mal', `Cobertura mínima incompleta (${lines.length})`, { risk: 'R1', lines, todo: ['Completar en Google Ads (o pedir un borrador de anuncio desde aquí: lo revisa una persona). La «fuerza del anuncio» es higiene, no objetivo.'] })];
}

/** ANU-02 · recursos que no rinden. */
function weakAssets(a: PlanInput, now: Date): PlanItemDraft[] {
  const p = need(a.data.recursos_rendimiento, 'ANU-02', 'anuncios', 'rendimiento de recursos');
  if (!p.ok) return [p.res];
  const lines: string[] = [];
  const groups = new Map<string, AssetPerfRow[]>();
  for (const r of p.rows) (groups.get(r.adGroupNativeId) ?? groups.set(r.adGroupNativeId, []).get(r.adGroupNativeId)!).push(r);
  for (const list of groups.values()) {
    const ctrs = list.filter((x) => x.impressions >= 200).map((x) => x.clicks / x.impressions);
    const med = median(ctrs);
    for (const r of list) {
      const since = a.lowSince[`${r.adGroupNativeId}~${r.assetId}`];
      if (r.label === 'LOW' && since && (now.getTime() - Date.parse(since)) / 86_400_000 > 30) lines.push(`«${r.text ?? r.assetId}»: etiqueta «bajo» desde el ${since.slice(0, 10)}.`);
      else if (med && r.impressions >= 1000 && r.clicks / r.impressions < 0.5 * med) lines.push(`«${r.text ?? r.assetId}»: CTR ${pct(r.clicks / r.impressions)} con ${r.impressions} impresiones (la mitad que el resto del grupo).`);
      else if (med && r.clicks >= 30 && r.clicks / Math.max(1, r.impressions) >= 1.5 * med && r.conversions === 0) lines.push(`«${r.text ?? r.assetId}»: buen CTR y ninguna conversión en ${r.clicks} clics (promete algo que la página no da).`);
    }
  }
  if (!lines.length) return [fine('ANU-02', 'anuncios', 'Ningún recurso claramente flojo')];
  return [item('ANU-02', 'anuncios', 'tarea', 'mal', `Recursos que no rinden (${lines.length})`, { risk: 'R1', lines, todo: ['Sustituirlos. Mejor no testar que testar mal (5.6): con estos volúmenes no hay test de anuncios posible.'] })];
}

/** ANU-04 · CTR en caída (7 días frente a 30), excluyendo campañas que cambiaron de puja. */
function ctrDrop(a: PlanInput): PlanItemDraft[] {
  const out: PlanItemDraft[] = [];
  const { to } = matureWindow30(a);
  // Los cambios de puja son eventos operativos: se miran hasta hoy, sin el corte de madurez.
  const bidChanged = new Set(a.changes.filter((c) => c.changedFields.some((f) => /bidding|target_?cpa|target_?roas/i.test(f)) && c.day >= addDays(a.today, -30)).map((c) => c.campaignNativeId));
  for (const c of live(a)) {
    if (bidChanged.has(c.nativeId)) continue;
    const w7 = totals(a.daily, addDays(to, -6), to, (d) => d.campaignNativeId === c.nativeId);
    const w30 = totals(a.daily, addDays(to, -29), to, (d) => d.campaignNativeId === c.nativeId);
    if (w7.clicks < 25 || w30.clicks < 100 || w7.impressions <= 0 || w30.impressions <= 0) continue;
    const drop = 1 - w7.clicks / w7.impressions / (w30.clicks / w30.impressions);
    if (drop > a.t.planCtrCaidaPct) out.push(item('ANU-04', 'anuncios', 'evidencia', 'mal', `«${c.name}»: CTR ${signed(-drop)} (7 días frente a 30)`, { entityKey: c.nativeId, campaignNativeIds: [c.nativeId], lines: [`CTR 7 días ${pct(w7.clicks / w7.impressions)}; 30 días ${pct(w30.clicks / w30.impressions)}.`], todo: ['Revisar posición, mezcla de consultas (términos nuevos) y anuncio.'] }));
  }
  return out.length ? out : [fine('ANU-04', 'anuncios', 'CTR estable')];
}

const SUPERLATIVES = /\b(el|la|los|las) mejor(es)?\b|\bnumero 1\b|\bn[ºo°] ?1\b|\blider(es)?\b|\bel mas barato\b/;
const VETOES: Record<string, { re: RegExp; why: string }[]> = {
  sanidad: [
    { re: /\bgarantiz/, why: 'garantías de resultado en sanidad' },
    { re: /\bcura(cion|r)?\b/, why: 'promesa de curación' },
    { re: /\bsin dolor\b/, why: 'promesa de resultado («sin dolor»)' },
    { re: /\bbotox\b|\bbotulin/, why: 'medicamento de prescripción (no en anuncio ni palabra clave)' },
    { re: /antes y despues/, why: '«antes y después» (caso a caso con asesoría)' },
    { re: /\b100 ?%/, why: 'porcentaje de éxito' }
  ],
  legal: [
    { re: /\bganamos\b|\bexito (asegurado|garantizado)\b|\bgarantiz/, why: 'promesa de resultado en abogados' },
    { re: /\b100 ?%/, why: 'porcentaje de éxito' }
  ],
  financiero: [{ re: /\bsin intereses\b|\baprobacion inmediata\b|\bsin papeles\b/, why: 'condición financiera sin TAE ni verificación' }],
  cerrajeria: []
};

/** Problemas de un texto de anuncio: superlativos y vetos del sector (lo usan ANU-06 y el borrador de ANU-05). */
export function textIssues(text: string, sectorText: string | null): string[] {
  const n = normTerm(text);
  const sector = regulatedSector(sectorText);
  const out: string[] = [];
  if (SUPERLATIVES.test(n)) out.push('superlativo sin prueba');
  for (const v of sector ? VETOES[sector] : []) if (v.re.test(n)) out.push(v.why);
  return out;
}

/** ANU-06 · cumplimiento en sectores regulados (código; los vetos están a validar con asesoría). */
function compliance(a: PlanInput): PlanItemDraft[] {
  const ads = need(a.data.anuncios, 'ANU-06', 'anuncios', 'anuncios');
  if (!ads.ok) return [ads.res];
  const sector = regulatedSector(a.ficha?.sector);
  const lines: string[] = [];
  for (const r of ads.rows) {
    for (const txt of [...r.headlines, ...r.descriptions]) {
      const n = normTerm(txt);
      if (SUPERLATIVES.test(n)) lines.push(`«${txt}» (${r.adGroupName ?? r.adGroupNativeId}): superlativo sin prueba.`);
      for (const v of sector ? VETOES[sector] : []) if (v.re.test(n)) lines.push(`«${txt}» (${r.adGroupName ?? r.adGroupNativeId}): ${v.why}.`);
    }
  }
  if (sector === 'cerrajeria') lines.push('Cerrajería: la política leída no admite el sector en algunos formatos [no verificado]: revisarlo con asesoría.');
  const uniq = [...new Set(lines)];
  if (!uniq.length) return [fine('ANU-06', 'anuncios', sector ? `Anuncios sin vetos del sector (${sector})` : 'Anuncios sin superlativos ni promesas', ['Vetos a validar con asesoría (9b §2).'])];
  return [item('ANU-06', 'anuncios', 'tarea', 'mal', `Textos que chocan con la política o la ley (${uniq.length})`, { risk: 'R1', lines: [...uniq.slice(0, 20), 'Vetos a validar con asesoría (9b §2). En sector regulado, los textos automáticos de Google van apagados (auditoría).'], todo: ['Cambiar esos textos a mano; añadir las palabras vetadas a las exclusiones de las guías de texto.'] })];
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** La fecha de «hasta el 31 de octubre», que no dice el año: la más cercana a hoy. En enero, octubre ya pasó; en diciembre, el 5 de enero no. */
export function fechaSinAnio(dia: string, mes: number, hoy: string): string {
  const y = Number(hoy.slice(0, 4));
  const fechas = [y - 1, y, y + 1].map((a) => `${a}-${String(mes).padStart(2, '0')}-${dia.padStart(2, '0')}`).filter(isYmd);
  const lejos = (f: string) => Math.abs(daysBetween(f, hoy));
  return fechas.length ? fechas.reduce((a, b) => (lejos(b) < lejos(a) ? b : a)) : hoy;
}

/** ANU-07 · coherencia con el negocio (código; las faltas de ortografía necesitarían IA y no se miran). */
function coherence(a: PlanInput): PlanItemDraft[] {
  const ads = need(a.data.anuncios, 'ANU-07', 'anuncios', 'anuncios');
  if (!ads.ok) return [ads.res];
  if (!a.ficha) return [unchecked('ANU-07', 'anuncios', 'la cuenta no tiene ficha')];
  const phones = a.ficha.phones.map((p) => p.replace(/\D/g, '').slice(-9));
  const lines: string[] = [];
  for (const r of ads.rows) {
    for (const txt of [...r.headlines, ...r.descriptions]) {
      const n = normTerm(txt);
      const where = r.adGroupName ?? r.adGroupNativeId;
      for (const ph of txt.match(/(\+?\d[\d\s.-]{7,}\d)/g) ?? []) {
        const d = ph.replace(/\D/g, '').slice(-9);
        if (d.length === 9 && phones.length && !phones.includes(d)) lines.push(`«${txt}» (${where}): teléfono distinto del de la ficha.`);
      }
      for (const no of a.ficha.notOffered) if (no && n.includes(normTerm(no))) lines.push(`«${txt}» (${where}): nombra «${no}», que el cliente no ofrece.`);
      const m = n.match(/hasta el (\d{1,2}) de ([a-z]+)/);
      if (m && MONTHS.includes(m[2])) {
        if (fechaSinAnio(m[1], MONTHS.indexOf(m[2]) + 1, a.today) < a.today) lines.push(`«${txt}» (${where}): oferta caducada (${m[1]} de ${m[2]}).`);
      }
      if (/\b24 ?h(oras)?\b/.test(n) && a.ficha.hours && !/24/.test(a.ficha.hours)) lines.push(`«${txt}» (${where}): dice 24 horas y la ficha dice «${a.ficha.hours}».`);
    }
  }
  const uniq = [...new Set(lines)];
  if (!uniq.length) return [fine('ANU-07', 'anuncios', 'Anuncios coherentes con la ficha', ['Faltas de ortografía: sin comprobar (necesitaría IA; no se activa).'])];
  return [item('ANU-07', 'anuncios', 'tarea', 'mal', `Anuncios que no cuadran con la ficha (${uniq.length})`, { risk: 'R1', lines: [...uniq.slice(0, 20), 'Faltas de ortografía: sin comprobar (necesitaría IA; no se activa).'], todo: ['Corregir los textos en Google Ads (o la ficha, si es la ficha la que está vieja).'] })];
}

/** TER-07 · higiene de palabras. */
function keywordHygiene(a: PlanInput): PlanItemDraft[] {
  const p = need(a.data.palabras, 'TER-07', 'dinero', 'palabras clave');
  if (!p.ok) return [p.res];
  const lines: string[] = [];
  const out: PlanItemDraft[] = [];
  const cpl = a.cpl.value;
  const accountCost = p.rows.reduce((s, r) => s + r.cost, 0) || 1;
  if (cpl) {
    for (const r of p.rows.filter((x) => x.conversions === 0 && x.cost >= a.t.planPalabraFactorCpl * cpl)) {
      const share = r.cost / accountCost;
      out.push(item('TER-07', 'dinero', 'propuesta', 'mal', `Palabra «${r.text}» (${r.match ?? '—'}): ${money(r.cost, a.currency)} en 90 días sin conversiones`, { risk: share > 0.1 ? 'R2' : 'R1', entityKey: `${r.adGroupNativeId}~${r.criterionId}`, campaignNativeIds: [r.campaignNativeId], exposure: round(r.cost), lines: [`${r.clicks} clics en «${campaignName(a, r.campaignNativeId)}»; ${pct(share)} del gasto de las palabras.`], todo: ['Pausar la palabra (o bajarla) en Google Ads.'], ...(share > 0.1 ? { prediction: predict('Pausar una palabra cara sin conversiones recorta gasto sin perder leads.', 'Coste', { metric: 'coste', low: -round(share, 2), high: 0 }, 'Si las conversiones caen más de un 10 % en 28 días, reactivarla.', 28, a) } : {}), actionKey: 'pausar_palabra', priority: 4 }));
    }
  }
  const dupKey = new Map<string, KeywordPerfRow[]>();
  for (const r of p.rows) {
    const k = `${normTerm(r.text)}|${r.match}`;
    (dupKey.get(k) ?? dupKey.set(k, []).get(k)!).push(r);
  }
  for (const [k, list] of dupKey) if (new Set(list.map((x) => x.adGroupNativeId)).size >= 2) lines.push(`«${k.split('|')[0]}» (${k.split('|')[1]}) repetida en ${list.length} grupos: fusionar.`);
  const byTerm = new Map<string, TermIn[]>();
  for (const t of a.terms.filter((x) => x.source === 'busqueda' || x.source === 'pmax')) (byTerm.get(t.termNorm) ?? byTerm.set(t.termNorm, []).get(t.termNorm)!).push(t);
  for (const [term, list] of byTerm) {
    const camps = new Set(list.map((x) => x.campaignNativeId));
    if (camps.size >= 2 && list.reduce((s, x) => s + x.cost, 0) >= 3 * a.t.sueloMoneda) {
      const cpcs = list.filter((x) => x.clicks > 0).map((x) => `${campaignName(a, x.campaignNativeId)} ${money(x.cost / x.clicks, a.currency)}/clic`);
      lines.push(`«${term}» lo sirven ${camps.size} campañas (${cpcs.join(', ')}): decidir cuál (negativa exacta en las otras).`);
    }
  }
  if (a.keywordList) {
    const seen = new Set(p.rows.map((r) => `${r.campaignNativeId}|${normTerm(r.text)}|${r.match}`));
    const idle = a.keywordList.filter((k) => !seen.has(`${k.campaignNativeId}|${normTerm(k.text)}|${k.match}`));
    if (idle.length) lines.push(`${idle.length} palabra(s) sin ninguna impresión en 90 días (p. ej. ${idle.slice(0, 3).map((k) => `«${k.text}»`).join(', ')}): archivar.`);
  }
  if (lines.length) out.push(item('TER-07', 'dinero', 'tarea', 'mal', `Higiene de palabras (${lines.length})`, { risk: 'R1', lines: [...lines.slice(0, 20), 'Variante cercana peor que su palabra: sin comprobar (necesita cruzar términos con su palabra clave).'], todo: ['Fusionar, archivar o decidir qué campaña sirve cada término.'] }));
  return out.length ? out : [fine('TER-07', 'dinero', 'Palabras clave limpias (sin caras sin conversión, sin duplicadas, sin términos en dos campañas)')];
}

/** TER-09 · lo que Google esconde: gasto sin término visible y tráfico traído por su IA, con su CPA comparado. */
function hidden(a: PlanInput): PlanItemDraft[] {
  const ai = a.terms.filter((t) => t.matchSources.some((m) => /AI_MAX|BROAD|PERFORMANCE_MAX|DSA|DYNAMIC/i.test(m)));
  const rest = a.terms.filter((t) => !ai.includes(t));
  const sum = (l: TermIn[]) => l.reduce((s, t) => ({ cost: s.cost + t.cost, conv: s.conv + t.conversions }), { cost: 0, conv: 0 });
  const x = sum(ai);
  const y = sum(rest);
  const total = x.cost + y.cost;
  const lines = [
    a.hiddenShare === null ? 'Gasto sin término visible: sin dato todavía (sale del lote de términos).' : `Gasto sin término visible (privacidad): ${pct(a.hiddenShare)}.`,
    total > 0 ? `Tráfico traído por la IA de Google (AI Max, amplia, dinámicos, PMax): ${pct(x.cost / total)} del gasto de términos; CPA ${x.conv ? money(x.cost / x.conv, a.currency) : 'sin conversiones'} frente a ${y.conv ? money(y.cost / y.conv, a.currency) : 'sin conversiones'} del resto.` : 'Sin términos con gasto.',
    'No está probado que lo de la IA sea incremental (LEAD-01).'
  ];
  return [item('TER-09', 'dinero', 'evidencia', 'info', 'Lo que Google esconde', { lines, data: { hiddenShare: a.hiddenShare, aiShare: total > 0 ? round(x.cost / total, 3) : null } })];
}

/** TER-10 · términos nuevos y en tendencia. */
function trendingTerms(a: PlanInput): PlanItemDraft[] {
  const byTerm = new Map<string, Map<number, TermWeekIn>>();
  for (const w of a.termWeeks) (byTerm.get(w.termNorm) ?? byTerm.set(w.termNorm, new Map()).get(w.termNorm)!).set(w.week, w);
  const fresh: string[] = [];
  const rising: string[] = [];
  for (const [term, weeks] of byTerm) {
    const w0 = weeks.get(0);
    const w1 = weeks.get(1);
    const w2 = weeks.get(2);
    if (w0 && w0.impressions >= 30 && (!w1 || w1.impressions === 0)) fresh.push(`«${term}» (${w0.impressions} impresiones esta semana, ninguna la anterior)`);
    else if (w0 && w1 && w2 && w0.clicks >= 10 && w0.clicks > w1.clicks && w1.clicks > w2.clicks && w0.clicks >= 1.5 * w2.clicks) rising.push(`«${term}» (${w2.clicks} → ${w1.clicks} → ${w0.clicks} clics)`);
  }
  if (!fresh.length && !rising.length) return [fine('TER-10', 'dinero', 'Sin términos nuevos ni en subida con volumen')];
  return [item('TER-10', 'dinero', 'evidencia', 'info', `Términos nuevos (${fresh.length}) y en tendencia (${rising.length})`, { lines: [...fresh.slice(0, 8).map((x) => `Nuevo: ${x}.`), ...rising.slice(0, 8).map((x) => `Sube: ${x}.`)], todo: ['Revisar: oportunidad (palabra propia) o negativa temprana (en el lote de términos).'] })];
}

/** PRO-04 · deriva lenta con CUSUM semanal (CPC, CTR, CR, CPL). */
function slowDrift(a: PlanInput): PlanItemDraft[] {
  const weeks: Totals[] = [];
  for (let w = 15; w >= 0; w--) {
    const to = addDays(matureTo(a), -7 * w);
    weeks.push(totals(a.daily, addDays(to, -6), to));
  }
  const series: Record<string, number[]> = {
    CPC: weeks.map((w) => (w.clicks ? w.cost / w.clicks : NaN)),
    CTR: weeks.map((w) => (w.impressions ? w.clicks / w.impressions : NaN)),
    'tasa de conversión': weeks.map((w) => (w.clicks ? w.conversions / w.clicks : NaN)),
    CPL: weeks.map((w) => (w.conversions ? w.cost / w.conversions : NaN))
  };
  const lines: string[] = [];
  for (const [k, s] of Object.entries(series)) {
    const r = cusumDrift(s.slice(0, 8), s.slice(8), { minRel: a.t.planDerivaPct });
    if (r.drift && r.relative !== null) lines.push(`${k}: ${r.drift === 'sube' ? 'sube' : 'baja'} ${signed(r.relative)} en las últimas 4 semanas frente a las 8 de referencia (CUSUM).`);
  }
  if (!lines.length) return [fine('PRO-04', 'dinero', 'Sin deriva lenta en CPC, CTR, tasa de conversión ni CPL')];
  return [item('PRO-04', 'dinero', 'evidencia', 'mal', 'Deriva lenta (lo que un umbral diario no ve)', { lines, todo: ['Buscar la causa en la línea de tiempo (cambios, términos, competencia); dispara el diagnóstico, no un cambio.'] })];
}

/** EST-03 · demasiado partida o demasiado junta (con la excepción del motivo de negocio). */
function structure(a: PlanInput): PlanItemDraft[] {
  const { from, to } = matureWindow30(a);
  const groups = new Map<string, CampaignIn[]>();
  for (const c of live(a).filter((x) => !x.brand)) {
    const k = `${c.biddingStrategyType ?? '—'}|${c.targetCpa ?? ''}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(c);
  }
  const out: PlanItemDraft[] = [];
  for (const [k, cs] of groups) {
    const small = cs.filter((c) => totals(a.daily, from, to, (d) => d.campaignNativeId === c.nativeId).conversions < 15 && !a.separationReasons[c.nativeId]);
    if (small.length < 2) continue;
    out.push(item('EST-03', 'margen', 'propuesta', 'mal', `${small.length} campañas con pocas conversiones y el mismo objetivo: ${small.map((c) => `«${c.name}»`).join(', ')}`, { risk: 'R3', entityKey: k, campaignNativeIds: small.map((c) => c.nativeId), lines: ['Partidas, ninguna llega a 15 conversiones al mes: el algoritmo aprende con menos señal.', 'Si la separación tiene un motivo de negocio (presupuesto por servicio o por sede que pide el cliente), anótalo y deja de salir.'], todo: ['Cartera común de puja o fusión. R3: con Enric.'], prediction: predict('Juntar la señal de campañas pequeñas con el mismo objetivo baja el CPL.', 'CPL', { metric: 'cpl', low: -0.15, high: 0.05 }, 'Si el CPL sube más de un 20 % en 28 días, volver a la estructura anterior.', 28, a), actionKey: 'cartera_comun', priority: 4 }));
  }
  out.push(unchecked('EST-03', 'margen', 'campaña que mezcla servicios de valor muy distinto: necesita la economía por servicio del acuerdo de objetivos (NEG-01), que aún no existe'));
  return out;
}

/** EST-05 · audiencias en «segmentación» en Search (salvo remarketing a propósito); sector sensible sin listas propias. */
function audiences(a: PlanInput): PlanItemDraft[] {
  const p = need(a.data.audiencias, 'EST-05', 'dinero', 'audiencias');
  if (!p.ok) return [p.res];
  const sensitive = regulatedSector(a.ficha?.sector) === 'sanidad';
  const lines: string[] = [];
  for (const r of p.rows) {
    const remarketing = /remarketing|rlsa|clientes|retarget/i.test(`${r.campaignName ?? ''} ${r.adGroupName ?? ''}`);
    if (r.channel === 'SEARCH' && r.restricts && !remarketing) lines.push(`«${r.adGroupName ?? r.adGroupNativeId}» (${r.campaignName ?? ''}): audiencia en «segmentación»; debería estar en «observación».`);
    if (sensitive && r.type === 'USER_LIST') lines.push(`«${r.adGroupName ?? r.adGroupNativeId}»: lista propia en sector sensible (12.3): quitarla.`);
  }
  const uniq = [...new Set(lines)];
  if (!uniq.length) return [fine('EST-05', 'dinero', 'Audiencias en observación (o remarketing a propósito)')];
  return [item('EST-05', 'dinero', 'tarea', 'mal', `Audiencias mal puestas (${uniq.length})`, { risk: 'R1', lines: uniq, todo: ['Cambiar a «observación» en Google Ads (o quitar la lista en sector sensible).'] })];
}

/** EST-09 · funciones elegibles sin usar (sin perseguir la nota de optimización). */
function unusedFeatures(a: PlanInput): PlanItemDraft[] {
  const cov = need(a.data.recursos_cobertura, 'EST-09', 'anuncios', 'recursos');
  if (!cov.ok) return [cov.res];
  const fields = new Set([...cov.rows.customer, ...cov.rows.campaign.map((x) => x.field)]);
  const missing = [!fields.has('MESSAGE') ? 'recurso de mensaje' : null, !fields.has('LEAD_FORM') ? 'formulario de clientes potenciales' : null].filter((x): x is string => Boolean(x));
  const lines = missing.length ? [`Sin usar: ${missing.join(' y ')}.`] : ['Mensaje y formulario en uso.'];
  lines.push('Servicios locales de Google: no se sugieren hasta comprobar las categorías en España [no verificado].');
  return [item('EST-09', 'anuncios', 'oportunidad', missing.length ? 'mal' : 'bien', missing.length ? `Funciones elegibles sin usar (${missing.length})` : 'Funciones elegibles en uso', { lines, todo: missing.length ? ['Sugerencia al responsable de la cuenta; no perseguir la nota de optimización.'] : [] })];
}

/** GOO-02 · canibalización entre PMax/AI Max y Búsqueda: añadir los mejores términos como exacta. */
function cannibal(a: PlanInput): PlanItemDraft[] {
  const pmaxTerms = a.terms.filter((t) => t.source === 'pmax' && t.conversions >= 2);
  const searchTerms = new Set(a.terms.filter((t) => t.source === 'busqueda').map((t) => t.termNorm));
  const exact = new Set((a.keywordList ?? []).filter((k) => k.match === 'EXACT').map((k) => normTerm(k.text)));
  const best = pmaxTerms.filter((t) => !exact.has(t.termNorm)).sort((x, y) => y.conversions - x.conversions).slice(0, 8);
  const lines: string[] = [];
  for (const t of best) lines.push(`«${t.term}»: ${round(t.conversions, 1)} conversiones en PMax${searchTerms.has(t.termNorm) ? ' y también sale en Búsqueda' : ''}; no es palabra exacta.`);
  const pmaxCamps = live(a).filter((c) => c.channelType === 'PERFORMANCE_MAX').map((c) => c.nativeId);
  const searchCamps = live(a).filter((c) => c.channelType === 'SEARCH').map((c) => c.nativeId);
  if (pmaxCamps.length && searchCamps.length) {
    const dp: number[] = [];
    const ds: number[] = [];
    for (let w = 11; w >= 0; w--) {
      const to = addDays(matureTo(a), -7 * w);
      dp.push(totals(a.daily, addDays(to, -6), to, (d) => pmaxCamps.includes(d.campaignNativeId)).conversions);
      ds.push(totals(a.daily, addDays(to, -6), to, (d) => searchCamps.includes(d.campaignNativeId)).conversions);
    }
    const diff = (x: number[]) => x.slice(1).map((v, i) => v - x[i]);
    const xp = diff(dp);
    const xs = diff(ds);
    const mp = xp.reduce((s, v) => s + v, 0) / xp.length;
    const ms = xs.reduce((s, v) => s + v, 0) / xs.length;
    const cov = xp.reduce((s, v, i) => s + (v - mp) * (xs[i] - ms), 0);
    const den = Math.sqrt(xp.reduce((s, v) => s + (v - mp) ** 2, 0) * xs.reduce((s, v) => s + (v - ms) ** 2, 0));
    const r = den > 0 ? cov / den : 0;
    const first = dp.slice(0, 4).reduce((s, v) => s + v, 0) + ds.slice(0, 4).reduce((s, v) => s + v, 0);
    const last = dp.slice(-4).reduce((s, v) => s + v, 0) + ds.slice(-4).reduce((s, v) => s + v, 0);
    if (r < -0.5 && first > 0 && Math.abs(last / first - 1) < 0.15) lines.push(`Semana a semana, cuando PMax sube Búsqueda baja (correlación ${round(r, 2)}) y el total apenas cambia: se mueven leads, no se añaden.`);
  }
  if (!lines.length) return [fine('GOO-02', 'margen', 'Sin señales de canibalización entre PMax y Búsqueda')];
  return [item('GOO-02', 'margen', 'propuesta', 'mal', 'PMax o AI Max se quedan con búsquedas que podría servir Búsqueda', { risk: 'R2', lines, todo: ['Añadir los mejores como palabra exacta en Búsqueda; revisar si PMax aporta leads totales y no solo los de Búsqueda.'], prediction: predict('Con los mejores términos en exacta, Búsqueda los sirve más barato y PMax deja de llevárselos.', 'CPL de la cuenta', { metric: 'cpl', low: -0.1, high: 0 }, 'Si las conversiones totales caen más de un 10 % en 28 días, quitar las exactas.', 28, a), actionKey: 'exactas_desde_pmax', priority: 4 })];
}

/** GOO-05 · socios y Display dentro de Búsqueda con peor coste por lead (prioridad de canal, feb 2027). */
function channelPriority(a: PlanInput): PlanItemDraft[] {
  if (!a.networks) return [unchecked('GOO-05', 'dinero', 'sin el reparto por redes de la auditoría (paso 3)')];
  const out: PlanItemDraft[] = [];
  const byCamp = new Map<string, typeof a.networks>();
  for (const n of a.networks.filter((x) => x.channelType === 'SEARCH')) (byCamp.get(n.campaignNativeId) ?? byCamp.set(n.campaignNativeId, []).get(n.campaignNativeId)!).push(n);
  for (const [cid, list] of byCamp) {
    const total = list.reduce((s, x) => s + x.cost, 0);
    const google = list.filter((x) => x.network === 'SEARCH');
    const other = list.filter((x) => x.network === 'SEARCH_PARTNERS' || x.network === 'CONTENT');
    const oc = other.reduce((s, x) => s + x.cost, 0);
    const ov = other.reduce((s, x) => s + x.conversions, 0);
    const gc = google.reduce((s, x) => s + x.cost, 0);
    const gv = google.reduce((s, x) => s + x.conversions, 0);
    if (total <= 0 || oc / total < a.t.planRedesPct) continue;
    const worse = ov === 0 || (gv > 0 && oc / ov > 1.2 * (gc / gv));
    if (!worse) continue;
    out.push(item('GOO-05', 'dinero', 'propuesta', 'mal', `«${campaignName(a, cid)}»: ${pct(oc / total)} del gasto en socios o Display con peor coste por lead`, { risk: 'R2', entityKey: cid, campaignNativeIds: [cid], exposure: round(oc), lines: [`Socios y Display: ${money(oc, a.currency)} y ${round(ov, 1)} conversiones; Google: ${money(gc, a.currency)} y ${round(gv, 1)}.`, 'La prioridad de canal aún no está en la API (9.2): se usa el segmento de red como aproximación.'], todo: ['Poner Display y socios en prioridad baja con tope (o apagarlos en la campaña).'], prediction: predict('Quitar la red que no convierte recorta gasto sin perder leads de Google.', 'Coste', { metric: 'coste', low: -round(oc / total, 2), high: 0 }, 'Si las conversiones caen más de un 10 % en 28 días, volver a activarlo.', 28, a), actionKey: 'redes_prioridad_baja', priority: 5 }));
  }
  return out.length ? out : [fine('GOO-05', 'dinero', 'Socios y Display por debajo del umbral o con buen coste por lead')];
}

/** ESC-01 y ESC-02 · puente Ads ↔ SEO con Search Console. */
function seoBridge(a: PlanInput): PlanItemDraft[] {
  const g = need(a.data.gsc, 'ESC-01', 'terceros', 'Search Console');
  if (!g.ok) return [g.res, unchecked('ESC-02', 'margen', 'sin Search Console')];
  const gsc = new Map(g.rows.map((r) => [normTerm(r.query), r]));
  const brand = (a.ficha?.brands ?? []).map((b) => normTerm(b)).filter((b) => b.length >= 4);
  const isBrand = (t: string) => brand.some((b) => t.includes(b));
  const convTerms = new Map<string, { term: string; conv: number; cost: number }>();
  for (const t of a.terms) {
    if (isBrand(t.termNorm)) continue;
    const p = convTerms.get(t.termNorm) ?? { term: t.term, conv: 0, cost: 0 };
    convTerms.set(t.termNorm, { term: p.term, conv: p.conv + t.conversions, cost: p.cost + t.cost });
  }
  const noPage: string[] = [];
  const strongOrganic: string[] = [];
  for (const [k, v] of convTerms) {
    const o = gsc.get(k);
    if (v.conv >= 2 && (!o || o.position > 20)) noPage.push(`«${v.term}» (${round(v.conv, 1)} conversiones en Ads; ${o ? `orgánico en posición ${round(o.position, 1)}` : 'sin presencia orgánica'})`);
    if (o && o.position <= 3 && v.cost >= 5 * a.t.sueloMoneda) strongOrganic.push(`«${v.term}» (orgánico en ${round(o.position, 1)}; ${money(v.cost, a.currency)} en Ads)`);
  }
  const out: PlanItemDraft[] = [];
  if (noPage.length) out.push(item('ESC-01', 'terceros', 'tarea', 'mal', `Consultas que convierten en Ads sin página orgánica (${noPage.length})`, { lines: noPage.slice(0, 10), todo: ['Brief al equipo SEO: página que responda a esas consultas. Si el SEO no está en el contrato, es una oportunidad (AGE-03).'] }));
  if (strongOrganic.length) out.push(item('ESC-01', 'margen', 'propuesta', 'info', `Palabras de pago con orgánico en 1-3 (${strongOrganic.length})`, { risk: 'R3', lines: [...strongOrganic.slice(0, 10), 'Una posición alta no demuestra que el anuncio sobre: se prueba midiendo leads totales.'], todo: ['Prueba de reducción por semanas alternas (4-8 semanas), con leads totales del CRM.'], actionKey: 'prueba_reduccion_seo' }));
  if (!out.length) out.push(fine('ESC-01', 'terceros', 'Sin huecos entre Ads y SEO que se puedan afirmar'));
  // ESC-02: consultas orgánicas con clics que el pago no cubre.
  const covered = (q: string) => a.terms.some((t) => t.termNorm.includes(q) || q.includes(t.termNorm)) || (a.keywordList ?? []).some((k) => q.includes(normTerm(k.text)));
  const fresh = g.rows.filter((r) => r.clicks >= 10 && !isBrand(normTerm(r.query)) && !covered(normTerm(r.query))).sort((x, y) => y.clicks - x.clicks).slice(0, 10);
  out.push(fresh.length ? item('ESC-02', 'margen', 'propuesta', 'mal', `Consultas orgánicas con demanda sin cobertura de pago (${fresh.length})`, { risk: 'R1', lines: [...fresh.map((r) => `«${r.query}»: ${r.clicks} clics orgánicos en 90 días.`), 'Search Console no dice qué consultas traen leads: se usan los clics como señal.'], todo: ['Añadir como palabras clave (frase o exacta) en la campaña del servicio.'], actionKey: 'palabras_desde_organico' }) : fine('ESC-02', 'margen', 'Las consultas orgánicas con clics ya tienen cobertura de pago'));
  return out;
}

/** ESC-05 · estacionalidad propia (índice mensual con el histórico de la cuenta) y calendario comercial. */
function seasonality(a: PlanInput, ctx: Ctx): PlanItemDraft[] {
  if (!ctx.seasonal.length) return [unchecked('ESC-05', 'planificacion', 'menos de 6 meses completos de histórico')];
  const next = [1, 2, 3].map((k) => Number(addDays(a.today, 30 * k).slice(5, 7)));
  const label = (m: number) => MONTHS[m - 1];
  const lines = next.map((m) => {
    const s = ctx.seasonal.find((x) => x.month === m);
    return `${label(m)}: ${s ? `índice ${s.index} (${s.years} año${s.years === 1 ? '' : 's'})` : 'sin dato'}.`;
  });
  const low = ctx.seasonal.filter((s) => s.index < 0.8).map((s) => label(s.month));
  if (low.length) lines.push(`Meses flojos de esta cuenta: ${low.join(', ')} (silenciar las alarmas de volumen ahí).`);
  const cal = a.goal?.calendar && Object.keys(a.goal.calendar).length ? `Calendario comercial del acuerdo: ${JSON.stringify(a.goal.calendar).slice(0, 200)}.` : 'Sin calendario comercial en el acuerdo (cierres, picos, servicios que se apagan).';
  lines.push(cal, 'Índice calculado con los datos propios de la cuenta (clics); no existe uno público para España [hipótesis].');
  return [item('ESC-05', 'planificacion', 'evidencia', 'info', 'Estacionalidad propia de la cuenta', { lines, todo: ['Presupuesto por temporada en la revisión trimestral.'], data: { seasonal: ctx.seasonal } })];
}

/** ESC-07 · el gasto de la cuenta frente al rango de la estrategia aprobada del Director (solo aviso; nunca toca la cuenta). */
function withinDirectives(a: PlanInput): PlanItemDraft[] {
  const d = a.directives;
  // Sin rango en la estrategia no hay nada que comprobar (revisor): no se pinta un «bien» vacío.
  if (!d || (d.adsBudgetMin === null && d.adsBudgetMax === null)) return [];
  // El rango es del cliente: se compara con el gasto de TODAS sus cuentas si se conoce; si no, con el de esta.
  // R2: solo el gasto de esta cuenta usa aquí los 30 días maduros; `clientSpend30d` llega calculado de fuera y no se da por maduro.
  const range30 = matureWindow30(a);
  const spend = d.clientSpend30d ?? totals(a.daily, range30.from, range30.to, () => true).cost;
  const lines = [`Estrategia ${d.quarter}: presupuesto de ${d.adsBudgetMin === null ? '—' : money(d.adsBudgetMin, a.currency)} a ${d.adsBudgetMax === null ? '—' : money(d.adsBudgetMax, a.currency)} al mes; ${d.clientSpend30d != null ? 'el cliente' : 'esta cuenta'} ha gastado ${money(spend, a.currency)} en 30 días.`];
  if (d.noHacer.length) lines.push(`No hacer: ${d.noHacer.slice(0, 6).join(' · ')}.`);
  const out = (d.adsBudgetMax !== null && spend > d.adsBudgetMax * 1.05) || (d.adsBudgetMin !== null && spend < d.adsBudgetMin * 0.8);
  return out
    ? [item('ESC-07', 'planificacion', 'evidencia', 'mal', 'El gasto sale del rango de la estrategia del trimestre', { lines, todo: ['Ajustar presupuestos en la cuenta (con su confirmación) o pedir a Enric que cambie la estrategia.'] })]
    : [fine('ESC-07', 'planificacion', 'Gasto dentro de la estrategia del trimestre')];
}

/** ESC-06 · zonas y servicios sin cubrir. */
function uncovered(a: PlanInput): PlanItemDraft[] {
  const out: PlanItemDraft[] = [];
  const z = a.data.zonas;
  if (z?.ok && z.rows) {
    const names = new Map(z.rows.names.map((n) => [n.id, n.name]));
    const zone = normTerm(a.ficha?.zoneText ?? '');
    const byCity = new Map<string, { conv: number; cost: number }>();
    for (const r of z.rows.rows) {
      if (!r.cityId) continue;
      const p = byCity.get(r.cityId) ?? { conv: 0, cost: 0 };
      byCity.set(r.cityId, { conv: p.conv + r.conversions, cost: p.cost + r.cost });
    }
    const fresh = [...byCity].filter(([id, v]) => v.conv >= 3 && names.get(id) && !zone.includes(normTerm(names.get(id)!))).map(([id, v]) => `${names.get(id)}: ${round(v.conv, 1)} conversiones y ${money(v.cost, a.currency)} en 90 días.`);
    if (fresh.length) out.push(item('ESC-06', 'margen', 'propuesta', 'mal', `Ciudades que convierten fuera de la zona de la ficha (${fresh.length})`, { risk: 'R3', lines: fresh, todo: ['Confirmar con el cliente si atiende ahí; si sí, campaña o segmentación propia y actualizar la ficha.'], actionKey: 'ampliar_zona' }));
  } else out.push(unchecked('ESC-06', 'margen', z && !z.ok ? `no se pudieron leer las zonas: ${(z.error ?? '').slice(0, 120)}` : 'aún sin datos de zonas'));
  const services = (a.ficha?.services ?? '').split(/,|;| y /).map((s) => normTerm(s)).filter((s) => s.length >= 4);
  const haystack = [...a.campaigns.map((c) => normTerm(c.name ?? '')), ...(a.keywordList ?? []).map((k) => normTerm(k.text)), ...a.terms.filter((t) => t.cost > 0).map((t) => t.termNorm)].join(' | ');
  const missing = services.filter((s) => !s.split(' ').filter((w) => w.length >= 4).some((w) => haystack.includes(w.slice(0, Math.max(4, w.length - 2)))));
  if (missing.length) out.push(item('ESC-06', 'margen', 'propuesta', 'mal', `Servicios de la ficha sin campaña ni palabras (${missing.length})`, { risk: 'R3', lines: missing.map((s) => `«${s}»`), todo: ['Propuesta de ampliación con inversión de prueba (PLAN-04).'], actionKey: 'ampliar_servicio' }));
  return out.length ? out : [fine('ESC-06', 'margen', 'Zonas y servicios de la ficha cubiertos')];
}

/** PLAN-04 · oportunidades de expansión como recomendación (no gestión). */
function expansion(a: PlanInput, ctx: Ctx, esc06: PlanItemDraft[]): PlanItemDraft[] {
  const cpl = a.cpl.value;
  const test = cpl ? Math.max(300, 10 * cpl) : null;
  const decide = addDays(a.today, 60);
  const ops: string[] = [];
  for (const e of esc06.filter((x) => x.status === 'mal')) ops.push(`${e.title}: inversión de prueba ${test ? `${money(test, a.currency)} al mes durante 2 meses` : 'sin CPL para estimarla'}; éxito si el CPL queda por debajo de ${cpl ? money(cpl, a.currency) : 'el máximo'} con al menos 10 leads; decidir el ${decide}.`);
  const sector = normTerm(a.ficha?.sector ?? '');
  // Lote 5A (D5): cuota de la búsqueda de la cuenta ponderada por las elegibles de cada campaña.
  const searchIs = combineShares(live(a).filter((c) => c.channelType === 'SEARCH').map((c) => campaignShare30(a, c)).filter((w): w is ShareWindow => w !== null))?.is ?? null;
  if (searchIs !== null && searchIs >= 0.8 && cpl && ctx.cpl30 !== null && ctx.cpl30 < cpl) ops.push('Microsoft Ads: Búsqueda rentable y saturada (cuota ≥ 80 %); volumen en España pequeño [no verificado].');
  if (/(estetic|dent|reform|clinic)/.test(sector)) ops.push('Meta: demanda latente en este sector (estética, dental, reformas); necesita creatividad.');
  if (/(reform|abogad|academ)/.test(sector)) ops.push('Demand Gen o YouTube: decisión larga; solo con creatividad y presupuesto de prueba.');
  ops.push('Ficha de Google y reseñas: si el paquete local va por detrás, antes que más anuncios.');
  return [item('PLAN-04', 'planificacion', 'oportunidad', 'info', `Oportunidades de expansión (${ops.length})`, { lines: ops, todo: ['Recomendación al responsable de la cuenta, no gestión: cada una con demanda, inversión de prueba, criterio de éxito y fecha de decisión.'] })];
}

/** AGE-03 · venta adicional con evidencia (nunca se envía sola al cliente). */
function upsell(items: PlanItemDraft[], ctx: Ctx): PlanItemDraft[] {
  const lines: string[] = [];
  if (items.some((i) => (i.capability === 'LAN-03' || i.capability === 'LAN-05') && i.status === 'mal')) lines.push('Web: páginas lentas o que no convierten con gasto (LAN-03, LAN-05).');
  if (items.some((i) => i.capability === 'ESC-01' && i.status === 'mal')) lines.push('SEO: consultas que convierten en Ads sin página orgánica (ESC-01).');
  if (ctx.lights.medicion.state === 'rojo' || ctx.lights.calidad.state === 'gris') lines.push('Medición y CRM: sin dato fiable de leads buenos; automatizar el retorno del dato (NEG-05) o la conexión del CRM.');
  if (items.some((i) => i.capability === 'ESC-04' && i.status === 'mal')) lines.push('Más inversión: el escenario de subida es favorable (ESC-04).');
  if (!lines.length) return [fine('AGE-03', 'terceros', 'Sin oportunidades de venta adicional con evidencia')];
  return [item('AGE-03', 'terceros', 'oportunidad', 'info', `Venta adicional con evidencia (${lines.length})`, { lines: [...lines, 'Si ya está en el contrato, es trabajo pendiente, no venta.'], todo: ['Para el responsable de la cuenta; nunca se envía sola al cliente.'] })];
}

/** DIA-02 · descomposición del KPI (últimos 28 días maduros frente a los 28 anteriores). */
function decompositionItem(a: PlanInput, ctx: Ctx): PlanItemDraft[] {
  const d = ctx.decomposition;
  if (!d || d.mode === 'sin_datos') return [unchecked('DIA-02', 'dinero', d && d.mode === 'sin_datos' ? d.reason : 'sin datos')];
  if (d.mode === 'aditiva') return [item('DIA-02', 'dinero', 'evidencia', 'mal', `Sin conversiones en 28 días: se esperaban ${d.expected}`, { lines: [`Faltaron por clics (entrega): ${d.missingByClicks}. Faltaron porque los clics no convirtieron: ${d.missingByConversion}.`] })];
  const names: Record<string, string> = { elegibles: 'búsquedas elegibles (demanda)', cuota: 'cuota de impresiones', impresiones: 'impresiones', ctr: 'CTR', cr: 'tasa de conversión', cpc: 'CPC' };
  const showPct = d.showPercent && (a.lowVolumeOn.has('DIA-02%') || leadsMonth(a) >= a.t.planLeadsMesMin);
  const lines = d.conclusive
    ? showPct
      ? d.factors.filter((f) => f.significant).map((f) => `${names[f.key]}: ${f.share === null ? '—' : `${Math.round(f.share * 100)} %`} del cambio (${signed(Math.exp(f.ln) - 1)}).`)
      : [`Lo que más pesa, por orden: ${d.order.map((k) => names[k]).join(', ')}. (Con menos de 30 conversiones o pocos leads al mes se enseña el orden, no porcentajes.)`]
    : ['Ningún factor se separa de su propio ruido: no concluyente.'];
  if (d.cpa.change !== null) lines.push(`CPA ${signed(d.cpa.change)} = CPC ${d.cpa.cpc !== null ? signed(Math.exp(d.cpa.cpc) - 1) : '—'} y tasa de conversión ${d.cpa.cr !== null ? signed(Math.exp(d.cpa.cr) - 1) : '—'}.`);
  if (ctx.mix && Math.abs(ctx.mix.total) > 0) lines.push(`Mezcla frente a tasa (entre campañas): efecto mezcla ${round(ctx.mix.mix * 100, 2)} puntos, efecto tasa ${round(ctx.mix.rate * 100, 2)} puntos.`);
  return [item('DIA-02', 'dinero', 'evidencia', Math.abs(d.change) >= 0.2 ? 'mal' : 'info', `Conversiones ${signed(d.change)} (28 días frente a los 28 anteriores)`, { lines, data: { decomposition: d } })];
}

/** APR-04 y APR-05 · benchmark interno (solo búsqueda de no marca, celdas con 3 o más cuentas) y referencia del sector. */
function benchmark(a: PlanInput, ctx: Ctx, apr05On: boolean): PlanItemDraft[] {
  const s = a.sector;
  if (!s.key) return [unchecked('APR-04', 'planificacion', 'la cuenta no tiene sector (ficha o ajuste de planificación)')];
  if (!s.cell) return [item('APR-04', 'planificacion', 'evidencia', 'info', `Sin benchmark: el sector «${s.key}» tiene ${s.peers} cuenta(s) con datos (hacen falta 3)`, { lines: ['Con una o dos cuentas no hay benchmark y se dice (5.3).'] })];
  const own = ctx.ownBench;
  const m = s.cell.medians;
  const cmp = (label: string, v: number | null, ref: number | null, fmt: (x: number) => string) => `${label}: ${v === null ? '—' : fmt(v)} frente a ${ref === null ? '—' : fmt(ref)} de mediana.`;
  const lines = own ? [cmp('CPC', own.cpc, m.cpc, (x) => money(x, a.currency)), cmp('CTR', own.ctr, m.ctr, pct), cmp('Tasa de conversión', own.cr, m.cr, pct), cmp('CPL', own.cpl, m.cpl, (x) => money(x, a.currency))] : ['Sin cifras propias de búsqueda sin marca.'];
  const out = [item('APR-04', 'planificacion', 'evidencia', 'info', `Frente a ${s.cell.nAccounts} cuentas del sector «${s.key}» (búsqueda sin marca, 90 días)`, { lines: [...lines, 'Solo interno (decisión 22): nunca en informes al cliente.'] })];
  if (!apr05On) out.push(item('APR-05', 'planificacion', 'evidencia', 'apagada', 'Referencia del sector: apagada por volumen', { lines: [`Menos de ${a.t.planLeadsMesMin} leads al mes: se enciende por cuenta.`] }));
  else if (s.cell.prior && ctx.hier.length) out.push(item('APR-05', 'planificacion', 'evidencia', 'info', `Punto de partida del sector: tasa ${pct(s.cell.prior.mu)} con fuerza ${s.cell.prior.m} clics`, { lines: ctx.hier.map((h) => `«${h.name}»: ${h.clicks} clics y ${round(h.conv, 1)} conversiones → tasa encogida ${h.rate === null ? '—' : pct(h.rate)} (cuenta ${h.account === null ? '—' : pct(h.account)}).`) }));
  return out;
}

// --- 3. Revisión trimestral (PLAN-05): el código calcula, el texto sale con guion fijo -------------------------------

export function quarterlyText(a: PlanInput, s: Omit<PlanSummary, 'quarterly'>, items: PlanItemDraft[], outcomes: { title: string; verdict: string | null; note: string | null }[]): string {
  // R2: 90 días maduros, los mismos en las cifras y en el rótulo; `a.today` sigue siendo la fecha real de la revisión.
  const { to } = matureWindow30(a);
  const from = addDays(to, -89);
  const q = totals(a.daily, from, to, (d) => nonBrand(a).has(d.campaignNativeId));
  const lines: string[] = [];
  lines.push(`Revisión trimestral · ${a.name} · ${a.today} (90 días cerrados: ${from} a ${to})`, '');
  lines.push('1. Objetivo frente a resultado');
  lines.push(`   Gasto (sin marca) ${money(q.cost, a.currency)}; ${round(q.conversions, 1)} conversiones; CPL ${q.conversions ? money(q.cost / q.conversions, a.currency) : '—'} frente a ${a.cpl.value ? `${money(a.cpl.value, a.currency)} (${a.cpl.note})` : `sin CPL máximo (${a.cpl.note})`}. Marca aparte: ${money(s.brandSpend30, a.currency)} en 30 días.`);
  lines.push('2. Previsión frente a resultado');
  lines.push('   Se compara cuando exista la previsión del trimestre anterior (las revisiones guardan el escenario «igual»).');
  lines.push('3. Qué se probó y qué enseñó');
  if (outcomes.length) for (const o of outcomes.slice(0, 6)) lines.push(`   ${o.title}: ${o.verdict ?? 'esperando'}${o.note ? ` · ${o.note}` : ''}`);
  else lines.push('   Nada aplicado con predicción todavía.');
  lines.push('4. Opciones para el trimestre');
  if (s.scenarios.length) for (const sc of s.scenarios) lines.push(`   ${sc.delta === 0 ? 'Igual' : signed(sc.delta)}: ${money(sc.spend, a.currency)} al mes → ${sc.leadsLow}–${sc.leadsHigh} leads.`);
  else {
    lines.push(`   Sin escenario con cifra de leads (${s.curveNote}).`);
    // Lote 5A (D12): la cota de la cuota perdida por presupuesto, que sí se puede explicar.
    if (s.budgetBound) lines.push(`   ${s.budgetBound.text}`);
    for (const c of s.budgetChanges ?? []) lines.push(`   ${c}`);
  }
  for (const i of items.filter((x) => (x.capability === 'PLAN-03' || x.capability === 'ESC-04') && x.status === 'mal')) lines.push(`   ${i.title}.`);
  lines.push('5. Lo que tiene que hacer el cliente');
  const cli: string[] = [];
  if (s.lights.calidad.state !== 'verde') cli.push('decirnos qué leads eran buenos (lista semanal)');
  if (s.lights.capacidad.state === 'gris') cli.push('su capacidad de atención por semana');
  if (!a.cpl.value || a.cpl.source !== 'acordado') cli.push('pactar el acuerdo de objetivos (ticket, margen y tasa de cierre)');
  lines.push(`   ${cli.length ? cli.join('; ') : 'nada pendiente'}.`);
  lines.push('', 'Vista SEO + ficha + Ads por grupo de consultas: en la sección «Puente Ads ↔ SEO».');
  return lines.join('\n');
}

// --- 4. Todo junto ----------------------------------------------------------------------------------------------------

type Ctx = {
  spend30: number;
  leads30: number;
  cpl30: number | null;
  curve: Curve | null;
  curveNote: string;
  campaignCurves: Map<string, Curve>;
  scenarios: Scenario[];
  marginal: number | null;
  lights: Lights;
  transfers: { from: string; to: string; amount: number }[];
  equalValue: boolean;
  gainLeads: number;
  handsOff: Map<string, { until: string; reason: string; touches: number }>;
  seasonal: { month: number; index: number; years: number }[];
  decomposition: Decomposition | null;
  mix: ReturnType<typeof mixVsRate>;
  ownBench: { cpc: number | null; ctr: number | null; cr: number | null; cpl: number | null } | null;
  hier: { name: string; clicks: number; conv: number; rate: number | null; account: number | null }[];
  /** Lote 5A (D12): cota del presupuesto por la cuota perdida y cambios reales de presupuesto. */
  bound: (BudgetHeadroom & { text: string; campaigns: number }) | null;
  budgetChanges: string[];
};

function buildCtx(a: PlanInput): Ctx {
  const nb = nonBrand(a);
  const range30 = matureWindow30(a);
  const t30 = totals(a.daily, range30.from, range30.to, (d) => nb.has(d.campaignNativeId));
  const fitted = accountCurve(a);
  // Lote 5A (D12): la curva del histórico semanal mide la temporada, no el presupuesto (gasto y leads suben y bajan juntos con
  // la demanda, y las semanas a cero se descartan): no da escenarios con cifra de leads. Solo los simuladores de Google.
  const curve = fitted.curve?.source === 'simulador' ? fitted.curve : null;
  const note = fitted.curve && !curve ? 'con solo el histórico semanal de la cuenta no se puede saber qué pasaría al cambiar el presupuesto (la temporada se mezcla con el gasto); hacen falta los simuladores de Google' : fitted.note;
  const lights = scalingLights(a);
  const capMonth = a.capacityPerWeek ? a.capacityPerWeek * 4.33 : null;
  const scenarios = curve ? budgetScenarios({ spend: t30.cost, leads: t30.conversions, curve, capacityMonth: capMonth }) : [];
  const ccurves = campaignCurves(a.data.simulaciones?.ok ? (a.data.simulaciones.rows ?? []) : []);
  const alloc = marginalAllocation(
    [...ccurves].filter(([id]) => nb.has(id)).map(([id, c]) => {
      const t = totals(a.daily, range30.from, range30.to, (d) => d.campaignNativeId === id);
      return { id, name: campaignName(a, id), spend: t.cost, leads: t.conversions, b: c.b, leadValue: null };
    })
  );
  // Descomposición: 28 días maduros frente a los 28 anteriores; ruido semanal de 8 semanas anteriores.
  const toB = matureTo(a);
  const fromB = addDays(toB, -27);
  const toA = addDays(fromB, -1);
  const fromA = addDays(toA, -27);
  const eligible = (from: string, to: string) => {
    // Lote 5A (D5): el mismo filtro que el ayudante de la cuota (sin «menos del 10 %», que infla las elegibles).
    const rows = a.daily.filter((d) => d.day >= from && d.day <= to && usableShare(d.is) !== null && d.impressions > 0);
    if (!rows.length) return null;
    const share = rows.reduce((s, d) => s + d.impressions, 0) / Math.max(1, totals(a.daily, from, to).impressions);
    if (share < 0.8) return null; // la cuota solo vale si cubre casi todas las impresiones
    return rows.reduce((s, d) => s + d.impressions / d.is!, 0) / share;
  };
  const per = (from: string, to: string): PeriodTotals => ({ ...totals(a.daily, from, to), eligible: eligible(from, to) });
  const weekly = (fn: (t: Totals) => number) => {
    const out: number[] = [];
    for (let w = 0; w < 8; w++) {
      const to = addDays(fromA, -1 - 7 * w);
      out.push(fn(totals(a.daily, addDays(to, -6), to)));
    }
    return out;
  };
  const decomposition = decomposeKpi(per(fromA, toA), per(fromB, toB), { ctr: weeklyNoise(weekly((t) => (t.impressions ? t.clicks / t.impressions : 0))), cr: weeklyNoise(weekly((t) => (t.clicks ? t.conversions / t.clicks : 0))), impresiones: weeklyNoise(weekly((t) => t.impressions)) });
  const mix = mixVsRate(
    a.campaigns.map((c) => {
      const b = totals(a.daily, fromA, toA, (d) => d.campaignNativeId === c.nativeId);
      const f = totals(a.daily, fromB, toB, (d) => d.campaignNativeId === c.nativeId);
      return { key: c.nativeId, before: { clicks: b.clicks, conversions: b.conversions }, after: { clicks: f.clicks, conversions: f.conversions } };
    })
  );
  const own = a.sector.own;
  const ownBench = own && own.clicks > 0 ? { cpc: own.cost / own.clicks, ctr: own.impressions ? own.clicks / own.impressions : null, cr: own.conversions / own.clicks, cpl: own.conversions ? own.cost / own.conversions : null } : null;
  // R2: cuenta y campañas comparan los mismos 90 días maduros.
  const from90 = addDays(range30.to, -89);
  const accT = totals(a.daily, from90, range30.to, (d) => nb.has(d.campaignNativeId));
  const hier = live(a)
    .filter((c) => !c.brand && c.channelType === 'SEARCH')
    .map((c) => {
      const t = totals(a.daily, from90, range30.to, (d) => d.campaignNativeId === c.nativeId);
      const h = hierarchicalRate({ clicks: t.clicks, conversions: t.conversions }, { clicks: accT.clicks, conversions: accT.conversions }, a.sector.cell?.prior ?? null);
      return { name: c.name ?? c.nativeId, clicks: t.clicks, conv: t.conversions, rate: h.campaign, account: h.account };
    })
    .filter((h) => h.clicks < 300);
  return {
    spend30: round(t30.cost),
    leads30: round(t30.conversions, 1),
    cpl30: t30.conversions > 0 ? round(t30.cost / t30.conversions) : null,
    curve,
    curveNote: note,
    campaignCurves: ccurves,
    scenarios,
    marginal: curve && t30.conversions > 0 ? marginalCplAt(t30.cost, t30.conversions, curve.b) : null,
    lights,
    transfers: alloc.transfers,
    equalValue: alloc.equalValue,
    gainLeads: alloc.gainLeads,
    handsOff: handsOff(a),
    seasonal: seasonalIndex(a.history.map((h) => ({ day: h.day, value: h.clicks }))),
    decomposition,
    mix,
    ownBench,
    hier,
    bound: budgetBound(a),
    budgetChanges: budgetChangeEvidence(a)
  };
}

/** ¿Va apagada por volumen esta capacidad en esta cuenta? */
export function lowVolumeOff(a: Pick<PlanInput, 'lowVolumeOn' | 't' | 'daily' | 'today'>, cap: string): boolean {
  return (LOW_VOLUME_CAPS as readonly string[]).includes(cap) && !a.lowVolumeOn.has(cap) && leadsMonth(a) < a.t.planLeadsMesMin;
}

/** Ejecuta todas las capacidades. Las R2/R3 sobre una campaña en «manos quietas» esperan (6.2: validar con código). */
export function runPlan(a: PlanInput, outcomes: { title: string; verdict: string | null; note: string | null }[] = []): { items: PlanItemDraft[]; summary: PlanSummary } {
  const ctx = buildCtx(a);
  const gated = (cap: string, section: Section, fn: () => PlanItemDraft[]): PlanItemDraft[] =>
    lowVolumeOff(a, cap) ? [item(cap, section, 'evidencia', 'apagada', `${CAP_LABEL[cap] ?? cap}: apagada por volumen`, { lines: [`La cuenta tiene ${leadsMonth(a)} leads al mes (menos de ${a.t.planLeadsMesMin}): con tan poco volumen no diría nada fiable. Se puede encender para esta cuenta.`] })] : fn();
  const esc06 = gated('ESC-06', 'margen', () => uncovered(a));
  const items: PlanItemDraft[] = [
    ...planScenarios(a, ctx),
    ...planReduction(a, ctx),
    ...capacityGate(a, ctx),
    ...escalate(a, ctx),
    ...budgetLostShare(a, ctx),
    ...gated('PUJ-05', 'margen', () => marginalSplit(a, ctx)),
    ...strategyVolume(a),
    ...unrealTarget(a),
    ...handsOffItems(a, ctx),
    ...gated('PUJ-07', 'margen', () => hourDeviceAndBands(a)),
    ...dataExclusion(a),
    ...cpcAnomaly(a),
    ...brandRules(a),
    ...qualityScore(a),
    ...gated('LAN-02', 'dinero', () => tuning(a)),
    ...speed(a),
    ...landingNoResult(a),
    ...gated('LAN-07', 'terceros', () => funnel(a)),
    ...clicksWithoutSession(a),
    ...adCoverage(a),
    ...gated('ANU-02', 'anuncios', () => weakAssets(a, a.now)),
    ...gated('ANU-04', 'anuncios', () => ctrDrop(a)),
    ...compliance(a),
    ...coherence(a),
    ...keywordHygiene(a),
    ...gated('TER-09', 'dinero', () => hidden(a)),
    ...gated('TER-10', 'dinero', () => trendingTerms(a)),
    ...gated('PRO-04', 'dinero', () => slowDrift(a)),
    ...structure(a),
    ...audiences(a),
    ...unusedFeatures(a),
    ...gated('GOO-02', 'margen', () => cannibal(a)),
    ...channelPriority(a),
    ...seoBridge(a),
    ...seasonality(a, ctx),
    ...withinDirectives(a),
    ...esc06,
    ...expansion(a, ctx, esc06),
    ...decompositionItem(a, ctx),
    ...benchmark(a, ctx, !lowVolumeOff(a, 'APR-05'))
  ];
  items.push(...upsell(items, ctx));
  for (const it of items) {
    const blocked = it.campaignNativeIds.map((c) => ctx.handsOff.get(c)?.until).filter((x): x is string => Boolean(x)).sort().pop();
    if (blocked && (it.risk === 'R2' || it.risk === 'R3') && it.kind === 'propuesta' && it.capability !== 'PUJ-08') {
      it.blockedUntil = blocked;
      it.lines.push(`Manos quietas: esperar al ${blocked} para tocar esta campaña (PUJ-06).`);
    }
    const mem = it.prediction ? memoryLine(a, it.actionKey) : null;
    if (mem) it.lines.push(mem);
  }
  const brandRange30 = matureWindow30(a);
  const brandSpend30 = totals(a.daily, brandRange30.from, brandRange30.to, (d) => a.campaigns.find((c) => c.nativeId === d.campaignNativeId)?.brand === true).cost;
  const base: Omit<PlanSummary, 'quarterly'> = {
    leadsMonth: leadsMonth(a),
    leadsWeek: leadsPerWeek(a),
    spend30: ctx.spend30,
    cpl30: ctx.cpl30,
    cplMax: a.cpl,
    lights: ctx.lights,
    curve: ctx.curve ? { b: ctx.curve.b, bLow: ctx.curve.bLow, bHigh: ctx.curve.bHigh, source: ctx.curve.source, note: ctx.curveNote } : null,
    curveNote: ctx.curveNote,
    marginalCpl: ctx.marginal,
    scenarios: ctx.scenarios,
    brandSpend30: round(brandSpend30),
    decomposition: ctx.decomposition,
    mix: ctx.mix,
    seasonal: ctx.seasonal,
    benchmark: { sector: a.sector.key, cell: a.sector.cell, peers: a.sector.peers, own: ctx.ownBench },
    budgetBound: ctx.bound,
    budgetChanges: ctx.budgetChanges
  };
  return { items, summary: { ...base, quarterly: quarterlyText(a, base, items, outcomes) } };
}

/** Los 3 primeros de «¿Dónde hay margen?» (paso 5 del guion): propuestas y argumentos en «mal», por prioridad. */
export function marginTop<T extends { section: string; status: string; kind: string; priority: number; response: string | null; exposure: number | null }>(items: T[], n = 3): T[] {
  return items
    .filter((i) => i.section === 'margen' && i.status === 'mal' && (i.kind === 'propuesta' || i.kind === 'argumento') && i.response !== 'no_aplica' && i.response !== 'cliente_lo_quiere' && i.response !== 'hecho')
    .sort((x, y) => y.priority - x.priority || (y.exposure ?? 0) - (x.exposure ?? 0))
    .slice(0, n);
}
