// Módulo Google Ads · oportunidades del CRM (encargo ADS-17-OPORT; T11, T31 y T32 de docs/ads/OPTIMIZACION-PPC.md).
// Contrato entre el adaptador (servidor) y la interfaz. Solo tipos y constantes: se puede importar desde un componente.
//
// Qué NO lleva nunca lo que sale de aquí hacia el navegador: token, id de la subcuenta, id externo de la oportunidad, id
// del contacto, nombre, correo, teléfono ni el nombre de la oportunidad (suele ser el de la persona). Cada fila pública
// lleva una referencia opaca («O1», «O2»…) que solo vale dentro de la misma instantánea.
//
// Etapa actual frente a fecha real: GoHighLevel guarda la etapa EN LA QUE ESTÁ la oportunidad (pipelineStageId) y la fecha
// en que entró en ella (lastStageChangeAt), no el historial. Si una oportunidad pasó por «cualificado» y hoy está en
// «venta», se sabe que se cualificó, pero no cuándo: esa fecha es una cota («antes de…»), nunca una fecha exacta. Igual con
// la venta: la fecha exacta es la del cambio de estado a «won» (lastStatusChangeAt); `updatedAt` cambia con cualquier
// edición y no se usa como fecha de nada.
import type { LeadStage } from '@/lib/ads/lead-rules';

export const OPP_STATUSES = ['abierta', 'ganada', 'perdida', 'abandonada'] as const;
export type OppStatus = (typeof OPP_STATUSES)[number];
export const OPP_STATUS_LABEL: Record<OppStatus, string> = { abierta: 'Abierta', ganada: 'Ganada', perdida: 'Perdida', abandonada: 'Abandonada' };

/** exacta: la fecha del evento; cota: solo se sabe que ocurrió antes de esa fecha; desconocida: no hay fecha fiable. */
export type DateQuality = 'exacta' | 'cota' | 'desconocida';
export const DATE_QUALITY_LABEL: Record<DateQuality, string> = { exacta: 'Fecha exacta', cota: 'Antes de esta fecha', desconocida: 'Sin fecha fiable' };

/**
 * Cruce de la oportunidad con un envío de formulario:
 *  - envio: un único envío del mismo contacto en la ventana, y ninguna otra oportunidad lo reclama;
 *  - ambigua: varios envíos posibles, o el mismo envío reclamado por varias oportunidades (no se atribuye a ninguno);
 *  - sin_envio: el contacto no tiene envío en la ventana (llamada, WhatsApp, alta manual…);
 *  - no_cruzado: no había datos para cruzar (sin lista de envíos o sin contacto).
 */
export type MatchKind = 'envio' | 'ambigua' | 'sin_envio' | 'no_cruzado';
export const MATCH_LABEL: Record<MatchKind, string> = { envio: 'Con su formulario', ambigua: 'Cruce ambiguo', sin_envio: 'Sin formulario', no_cruzado: 'Sin cruzar' };

export type OppSourceKind = 'ghl' | 'csv' | 'simulado';
export const OPP_SOURCE_LABEL: Record<OppSourceKind, string> = { ghl: 'GoHighLevel (solo lectura)', csv: 'CSV anonimizado', simulado: 'Datos simulados' };

/** Estado de la carga. «apagado» es el valor por defecto: el adaptador es opcional y no se usa si nadie lo enciende. */
export type OppLoadState = 'apagado' | 'sin_conexion' | 'sin_permiso' | 'error' | 'ok';

/** Etapa del embudo del cliente (id de GoHighLevel o nombre normalizado del CSV) → etapa de Kijutech. */
export type StageMap = Record<string, LeadStage>;

/** Horizontes de la curva de cualificación (días desde el lead). */
export const LAG_HORIZONS = [7, 14, 30, 60, 90] as const;
/** Eventos con fecha exacta necesarios para dar una curva por buena. */
export const LAG_MIN_EVENTS = 10;
/** Ventana del cruce con el formulario: el envío hasta 30 días antes del alta de la oportunidad y hasta 1 hora después. */
export const MATCH_BEFORE_MS = 30 * 86_400_000;
export const MATCH_AFTER_MS = 3_600_000;
/** Filas de detalle que se envían a la pantalla como mucho (las más recientes). */
export const PUBLIC_ROWS_MAX = 500;

export type PublicDate = { date: string | null; quality: DateQuality };

/** Una oportunidad tal como la ve la pantalla: sin identificadores externos ni datos personales. */
export type PublicOppRow = {
  ref: string;
  /** Mes del lead (YYYY-MM, hora de Madrid). */
  cohortMonth: string;
  /** Día del lead (YYYY-MM-DD). Del envío del formulario si se cruzó; si no, del alta de la oportunidad. */
  leadDate: string;
  leadDateFrom: 'envio' | 'alta';
  /** Etapa ACTUAL en el embudo del cliente (texto de su configuración) y su equivalente en Kijutech (null si no está mapeada). */
  stageLabel: string | null;
  stage: LeadStage | null;
  status: OppStatus;
  /** Desde cuándo está en la etapa actual. */
  stageSince: PublicDate;
  /** Cuándo se cualificó (exacta solo si la etapa actual es la de cualificado). */
  qualifiedAt: PublicDate | null;
  /** Cuándo se ganó (exacta solo con el cambio de estado a ganada). */
  wonAt: PublicDate | null;
  match: MatchKind;
  value: number | null;
};

export type PublicStage = { stageId: string; label: string; mappedTo: LeadStage | null; suggested: LeadStage | null; count: number };

/** T11: curva de cualificación (o de venta) por días desde el lead, con censura: solo cuentan los leads con edad suficiente. */
export type LagCurve = {
  kind: 'cualificado' | 'venta';
  enough: boolean;
  reason: string | null;
  /** Eventos con fecha exacta (los únicos que entran en la curva). */
  exactEvents: number;
  /** Alcanzaron la etapa pero solo hay cota o ninguna fecha: fuera de la curva, contados aparte. */
  boundedEvents: number;
  unknownEvents: number;
  medianDays: number | null;
  p80Days: number | null;
  horizons: { days: number; mature: number; reached: number; rate: number | null }[];
  /** Días que conviene esperar antes de juzgar la tasa de una semana (horizonte con ≥ 80 % de lo que llega a 90 días). */
  waitDays: number | null;
  cohorts: { month: string; leads: number; reached: number; rate: number | null; mature: boolean }[];
};

/** T31: leads del negocio por mes (todas las vías que acaban en el embudo), con lo que vino por formulario y lo que no. */
export type BusinessLeadMonth = { month: string; total: number; fromForm: number; withoutForm: number; ambiguous: number; notCrossed: number };

/** T32: tasa de cierre del último trimestre frente al anterior, por cohorte de lead y por fecha real de venta. */
export type CloseRateView = {
  enough: boolean;
  reason: string | null;
  cohort: { current: { valid: number; sales: number; rate: number | null }; previous: { valid: number; sales: number; rate: number | null } };
  /** Ventas por su fecha real (solo fecha exacta) en cada trimestre, y las ganadas sin fecha fiable. */
  salesByDate: { current: number; previous: number; unknownDate: number };
  /** El trimestre actual aún no ha tenido tiempo de cerrar (el 80 % de las ventas tarda más de 45 días). */
  currentImmature: boolean;
  drop: boolean;
  /** Caída que se puede afirmar: hay datos, cae y el trimestre actual no está inmaduro. */
  dropTrusted: boolean;
};

export type OpportunityTotals = {
  opportunities: number;
  duplicatesDropped: number;
  matched: number;
  ambiguous: number;
  withoutSubmission: number;
  notCrossed: number;
  unmappedStages: number;
  droppedOtherLocation: number;
  invalidDates: number;
  outsideWindow: number;
};

/** Lo que recibe la pantalla. Se puede serializar tal cual (sin Date ni Map). */
export type OpportunitySnapshot = {
  state: OppLoadState;
  source: OppSourceKind | null;
  message: string | null;
  fetchedAt: string | null;
  truncated: boolean;
  totals: OpportunityTotals;
  stages: PublicStage[];
  rows: PublicOppRow[];
  qualificationLag: LagCurve | null;
  saleLag: LagCurve | null;
  businessLeads: BusinessLeadMonth[];
  closeRate: CloseRateView | null;
  warnings: string[];
};

export const EMPTY_TOTALS: OpportunityTotals = { opportunities: 0, duplicatesDropped: 0, matched: 0, ambiguous: 0, withoutSubmission: 0, notCrossed: 0, unmappedStages: 0, droppedOtherLocation: 0, invalidDates: 0, outsideWindow: 0 };
