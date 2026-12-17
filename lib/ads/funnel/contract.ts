// Módulo Google Ads · embudo después del clic (LAN-07, T39; ADS-17-GA4). Contratos de integración. Puro: sin red ni base.
//
// El embudo cruza, por página de destino, los clics de Google Ads con las sesiones de Búsqueda de pago de GA4 y con los
// eventos de formulario form_start y form_submit (separados). Hace falta un informe de GA4 (runReport) por
// landingPagePlusQueryString, que la fuente de métricas del núcleo aún no ofrece de forma tipada: este módulo NO importa
// lib/agentes ni llama a Google por su cuenta. Usa la función `runReport` de la fuente de Analytics registrada en el núcleo
// si existe (ver `MetricSourceReportExtension`); si no existe, el embudo queda «sin comprobar» y la planificación sigue.
// Solo lectura: nunca envía formularios ni toca la web ni Google Ads.

/** Petición de GA4 Data API v1beta (subconjunto que usa el embudo). */
export type Ga4ReportRequest = {
  dateRanges: { startDate: string; endDate: string }[];
  dimensions: { name: string }[];
  metrics: { name: string }[];
  dimensionFilter?: Record<string, unknown>;
  orderBys?: Record<string, unknown>[];
  limit: number;
  offset: number;
  keepEmptyRows?: boolean;
};

/** Respuesta de GA4 Data API v1beta (lo que lee el embudo; todo opcional porque llega de fuera). */
export type Ga4ReportResponse = {
  rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[];
  rowCount?: number;
  metadata?: {
    dataLossFromOtherRow?: boolean;
    subjectToThresholding?: boolean;
    samplingMetadatas?: unknown[];
    emptyReason?: string;
  };
};

/** Quien ejecuta el informe para una propiedad «properties/123» del tenant. */
export type Ga4ReportFn = (tenantId: string, property: string, request: Ga4ReportRequest) => Promise<Ga4ReportResponse>;

/**
 * Extensión opcional que la fuente de métricas de Google puede ofrecer en el núcleo (MetricSource). Mientras no la ofrezca,
 * el embudo dice «sin comprobar». Firma acordada: misma autenticación y mismo tenant que fetchDaily; solo lectura.
 */
export type MetricSourceReportExtension = {
  runReport?: (tenantId: string, source: 'ga4', property: string, request: Ga4ReportRequest) => Promise<Ga4ReportResponse>;
};

/** Eventos de formulario que se miden (medición mejorada de GA4). Separados: empezar no es enviar. */
export const FORM_EVENTS = ['form_start', 'form_submit'] as const;
export type FormEvent = (typeof FORM_EVENTS)[number];

/** Canal de GA4 que corresponde a los clics de búsqueda de Google Ads. */
export const PAID_SEARCH_CHANNEL = 'Paid Search';

/** Límites del embudo: privacidad, paginación y umbrales de diagnóstico. */
export const FUNNEL_RULES = {
  /** Filas por página de la API y páginas como mucho por informe (tope de 10.000 filas). */
  pageSize: 2000,
  maxPages: 5,
  /** Una página con menos sesiones no se guarda por separado: va a «otras» (privacidad y ruido). */
  minSessionsPerPage: 10,
  /** Páginas guardadas como mucho por cuenta. */
  maxPagesStored: 150,
  /** Largo máximo de la ruta guardada. */
  maxPathLength: 160,
  /** Diagnóstico: clics de Ads mínimos para comparar clics y sesiones de una página. */
  minClicks: 50,
  /** Sesiones mínimas para hablar del inicio del formulario; inicios mínimos para hablar del abandono. */
  minSessions: 80,
  minStarts: 20,
  /** Por debajo de esta proporción de sesiones por clic se pierden visitas antes de medir. */
  sessionsPerClickLow: 0.5,
  /** Proporción de inicios que acaban en envío por debajo de la cual hay abandono del formulario. */
  completionLow: 0.4,
  /** Envíos mínimos y proporción de conversiones de Ads por envío por debajo de la cual falta medición. */
  minSubmits: 8,
  conversionsPerSubmitLow: 0.5,
  /** Páginas con diagnóstico como mucho en la revisión. */
  maxItems: 5
} as const;

/** Una página de destino ya saneada (solo ruta, sin dominio ni parámetros). */
export type FunnelPage = {
  path: string;
  sessions: number;
  /** Sesiones con el evento (si GA4 no las da, el número de eventos acotado a las sesiones). */
  formStart: number;
  formSubmit: number;
  formStartEvents: number;
  formSubmitEvents: number;
};

/** Lo que se guarda en ads_plan_data (kind «embudo»). Nada de dominios, parámetros, correos ni identificadores. */
export type FunnelData = {
  version: 1;
  from: string;
  to: string;
  pages: FunnelPage[];
  /** Sesiones de pago agrupadas (páginas pequeñas, rutas sin valor o «(other)» de GA4). */
  otherSessions: number;
  totalSessions: number;
  /** ¿Se vio el evento en alguna página de la propiedad (con tráfico de pago)? */
  seen: Record<FormEvent, boolean>;
  quality: { truncated: boolean; thresholded: boolean; sampled: boolean; otherRow: boolean };
};

/**
 * Propiedad de Analytics que acepta el embudo: «properties/» y de 5 a 20 cifras. Es el mismo criterio que la fuente de
 * Analytics del núcleo (buildGa4ReportRequest); las pruebas de contrato comprueban que coinciden en los bordes.
 */
export const GA4_PROPERTY_PATTERN = /^properties\/\d{5,20}$/;

/**
 * Resultado de una descarga: datos o un motivo público (sin detalle técnico). `detail` es para el registro de errores y
 * nunca lleva el mensaje crudo: solo un resumen de una lista cerrada (código HTTP, estado de Google, tipo de fallo).
 */
export type FunnelFetchResult = { ok: true; data: FunnelData } | { ok: false; error: string; detail?: string };
