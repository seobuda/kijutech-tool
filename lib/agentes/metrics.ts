import 'server-only';

// Fuente de métricas de Google para el módulo Rendimiento (15 nov 2026). Se registra en el núcleo
// (registerMetricSource) desde register.ts: Rendimiento pide filas diarias ya normalizadas y no sabe de Google.
//   gsc  Search Console: clics, impresiones y posición por día; y por dispositivo. Consultas y páginas del mes.
//   ga4  Analytics 4: sesiones, usuarios, usuarios nuevos, eventos clave, sesiones con interacción y páginas vistas por
//        día; sesiones y eventos clave por canal; y sesiones y eventos clave que llegan desde asistentes de IA
//        (ChatGPT, Perplexity, Gemini…; lista en el núcleo, lib/core/ai-assistants.ts), por fuente (dim_type «source»).
//   gbp  Business Profile: vistas en Búsqueda y Maps (móvil y ordenador), llamadas, clics a la web, cómo llegar,
//        mensajes y reservas por día (un valor ausente es 0, según Google).
import type { MetricReportRequest, MetricReportResponse, MetricRow, MetricSource, MetricTopRow, SearchQuery, SearchRow, SitemapState, UrlInspection } from '@/lib/core/capabilities';
import { gapiFetch, isConnected } from '@/lib/agentes/integrations';
import { AI_SOURCE_REGEX } from '@/lib/core/ai-assistants';

/** Nombre corto con el que se guarda cada métrica de Business Profile. */
export const GBP_METRIC_KEYS: Record<string, string> = {
  BUSINESS_IMPRESSIONS_MOBILE_SEARCH: 'views_search_mobile',
  BUSINESS_IMPRESSIONS_DESKTOP_SEARCH: 'views_search_desktop',
  BUSINESS_IMPRESSIONS_MOBILE_MAPS: 'views_maps_mobile',
  BUSINESS_IMPRESSIONS_DESKTOP_MAPS: 'views_maps_desktop',
  CALL_CLICKS: 'calls',
  WEBSITE_CLICKS: 'website_clicks',
  BUSINESS_DIRECTION_REQUESTS: 'directions',
  BUSINESS_CONVERSATIONS: 'messages',
  BUSINESS_BOOKINGS: 'bookings'
};

const GA4_DAILY = ['sessions', 'totalUsers', 'newUsers', 'keyEvents', 'engagedSessions', 'screenPageViews'];
const GA4_CHANNEL = ['sessions', 'keyEvents'];

/** Identificador estable: la URL exacta de Search Console, «properties/123» o «locations/123». */
export function normalizeGoogleProperty(source: string, value: string): string | null {
  const v = String(value ?? '').trim();
  if (!v) return null;
  if (source === 'gsc') {
    if (/^sc-domain:[^\s/]+$/i.test(v)) return v.toLowerCase();
    // Prefijo de URL: Google exige la URL exacta y siempre con «/» final (https://cliente.com/).
    if (/^https?:\/\/[^\s/]+$/i.test(v)) return `${v}/`;
    return /^https?:\/\/\S+$/i.test(v) ? v : null;
  }
  if (source === 'ga4') {
    // De 5 a 20 cifras, como exige runReport (buildGa4ReportRequest); una tira más larga no es una propiedad.
    const id = (v.match(/(?<!\d)(\d{5,20})(?!\d)/) ?? [])[1];
    return id ? `properties/${id}` : null;
  }
  if (source === 'gbp') return (v.match(/locations\/\d+/) ?? [])[0] ?? null;
  return null;
}

const ga4Date = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const pad = (n: number) => String(n).padStart(2, '0');

type GscRow = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };
type Ga4Resp = { rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[] };
type GbpResp = { multiDailyMetricTimeSeries?: { dailyMetricTimeSeries?: { dailyMetric: string; timeSeries?: { datedValues?: { date: { year: number; month: number; day: number }; value?: string }[] } }[] }[] };

async function gscQuery(tenantId: string, site: string, body: Record<string, unknown>): Promise<GscRow[]> {
  const r = await gapiFetch<{ rows?: GscRow[] }>(tenantId, `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, body);
  return r.rows ?? [];
}

/** Respuesta de Search Console por día (y por día y dispositivo) a filas. Pura: se prueba sin Google. */
export function gscRowsToMetrics(byDate: GscRow[], byDevice: GscRow[]): MetricRow[] {
  const out: MetricRow[] = [];
  for (const r of byDate) {
    const date = r.keys[0];
    out.push({ date, metric: 'clicks', value: r.clicks }, { date, metric: 'impressions', value: r.impressions }, { date, metric: 'position', value: r.position });
  }
  for (const r of byDevice) {
    const [date, device] = r.keys;
    const dimValue = String(device ?? '').toLowerCase().slice(0, 120);
    out.push({ date, metric: 'clicks', dimType: 'device', dimValue, value: r.clicks }, { date, metric: 'impressions', dimType: 'device', dimValue, value: r.impressions });
  }
  return out;
}

/** Respuesta de Analytics (dimensión date, opcionalmente un desglose) a filas. Pura. */
export function ga4RowsToMetrics(r: Ga4Resp, metrics: string[], dimType: '' | 'channel' | 'source'): MetricRow[] {
  const out: MetricRow[] = [];
  for (const row of r.rows ?? []) {
    const date = ga4Date(row.dimensionValues?.[0]?.value ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const dimValue = dimType ? String(row.dimensionValues?.[1]?.value ?? '(otros)').slice(0, 120) : '';
    metrics.forEach((m, i) => out.push({ date, metric: m, dimType: dimType || undefined, dimValue: dimValue || undefined, value: Number(row.metricValues?.[i]?.value) || 0 }));
  }
  return out;
}

/** Respuesta de Business Profile a filas por día (ausente = 0). Pura. */
export function gbpRowsToMetrics(r: GbpResp): MetricRow[] {
  const out: MetricRow[] = [];
  for (const m of r.multiDailyMetricTimeSeries ?? [])
    for (const s of m.dailyMetricTimeSeries ?? []) {
      const metric = GBP_METRIC_KEYS[s.dailyMetric];
      if (!metric) continue;
      for (const v of s.timeSeries?.datedValues ?? []) out.push({ date: `${v.date.year}-${pad(v.date.month)}-${pad(v.date.day)}`, metric, value: Number(v.value) || 0 });
    }
  return out;
}

async function fetchDaily(tenantId: string, source: string, property: string, from: string, to: string): Promise<MetricRow[]> {
  if (source === 'gsc') {
    const base = { startDate: from, endDate: to, rowLimit: 25000, dataState: 'final' };
    const [byDate, byDevice] = await Promise.all([gscQuery(tenantId, property, { ...base, dimensions: ['date'] }), gscQuery(tenantId, property, { ...base, dimensions: ['date', 'device'] })]);
    return gscRowsToMetrics(byDate, byDevice);
  }
  if (source === 'ga4') {
    const id = property.replace(/\D/g, '');
    const url = `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`;
    const dateRanges = [{ startDate: from, endDate: to }];
    const [daily, channel, ai] = await Promise.all([
      gapiFetch<Ga4Resp>(tenantId, url, { dateRanges, dimensions: [{ name: 'date' }], metrics: GA4_DAILY.map((name) => ({ name })), limit: 100000 }),
      gapiFetch<Ga4Resp>(tenantId, url, { dateRanges, dimensions: [{ name: 'date' }, { name: 'sessionDefaultChannelGroup' }], metrics: GA4_CHANNEL.map((name) => ({ name })), limit: 100000 }),
      // Visitas desde asistentes de IA: solo esas fuentes (filtro en Analytics), para no guardar todas las fuentes.
      // Si falla, no tumba la descarga del resto (es un añadido).
      gapiFetch<Ga4Resp>(tenantId, url, {
        dateRanges,
        dimensions: [{ name: 'date' }, { name: 'sessionSource' }],
        metrics: GA4_CHANNEL.map((name) => ({ name })),
        dimensionFilter: { filter: { fieldName: 'sessionSource', stringFilter: { matchType: 'FULL_REGEXP', value: AI_SOURCE_REGEX, caseSensitive: false } } },
        limit: 100000
      }).catch((e) => {
        console.error('[agentes] GA4 visitas desde IA:', e instanceof Error ? e.message.slice(0, 200) : e);
        return { rows: [] } as Ga4Resp;
      })
    ]);
    return [...ga4RowsToMetrics(daily, GA4_DAILY, ''), ...ga4RowsToMetrics(channel, GA4_CHANNEL, 'channel'), ...ga4RowsToMetrics(ai, GA4_CHANNEL, 'source')];
  }
  if (source === 'gbp') {
    const q = new URLSearchParams();
    for (const m of Object.keys(GBP_METRIC_KEYS)) q.append('dailyMetrics', m);
    const put = (k: string, d: string) => {
      q.set(`dailyRange.${k}.year`, String(Number(d.slice(0, 4))));
      q.set(`dailyRange.${k}.month`, String(Number(d.slice(5, 7))));
      q.set(`dailyRange.${k}.day`, String(Number(d.slice(8, 10))));
    };
    put('start_date', from);
    put('end_date', to);
    return gbpRowsToMetrics(await gapiFetch<GbpResp>(tenantId, `https://businessprofileperformance.googleapis.com/v1/${property}:fetchMultiDailyMetricsTimeSeries?${q}`));
  }
  return [];
}

async function fetchTop(tenantId: string, source: string, property: string, from: string, to: string, kind: 'query' | 'page', limit: number): Promise<MetricTopRow[]> {
  if (source !== 'gsc') return [];
  const rows = await gscQuery(tenantId, property, { startDate: from, endDate: to, dimensions: [kind], rowLimit: Math.min(Math.max(limit, 1), 25000), dataState: 'final' });
  return rows.map((r) => ({ kind, key: r.keys[0], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }));
}

/** Consulta libre a Search Console (módulo Estrategia: palabras clave, URLs trabajadas, detectores). */
async function search(tenantId: string, source: string, property: string, q: SearchQuery): Promise<SearchRow[]> {
  if (source !== 'gsc') return [];
  const body: Record<string, unknown> = {
    startDate: q.from,
    endDate: q.to,
    dimensions: q.dimensions,
    rowLimit: Math.min(Math.max(q.limit ?? 1000, 1), 25000),
    dataState: q.dataState ?? 'final',
    // Paginación y tipo de búsqueda (cimientos, 23 nov 2026: descarga completa del detalle en el núcleo).
    ...(q.startRow ? { startRow: q.startRow } : {}),
    ...(q.searchType && q.searchType !== 'web' ? { type: q.searchType } : {})
  };
  if (q.filters?.length) body.dimensionFilterGroups = [{ groupType: 'and', filters: q.filters.map((f) => ({ dimension: f.dimension, operator: f.operator, expression: f.expression })) }];
  const rows = await gscQuery(tenantId, property, body);
  return rows.map((r) => ({ keys: r.keys ?? [], clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position }));
}

type InspectResp = { inspectionResult?: { indexStatusResult?: { verdict?: string; coverageState?: string; indexingState?: string; robotsTxtState?: string; lastCrawlTime?: string; googleCanonical?: string; userCanonical?: string; pageFetchState?: string }; richResultsResult?: { detectedItems?: { richResultType?: string; items?: { issues?: { issueMessage?: string; severity?: string }[] }[] }[] } } };

/** Inspección de URL de Search Console: último rastreo e indexación (cuota de Google: unas 2.000 al día por propiedad). */
async function inspectUrl(tenantId: string, source: string, property: string, url: string): Promise<UrlInspection | null> {
  if (source !== 'gsc') return null;
  const r = await gapiFetch<InspectResp>(tenantId, 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', { inspectionUrl: url, siteUrl: property, languageCode: 'es' });
  const s = r.inspectionResult?.indexStatusResult;
  if (!s) return null;
  return {
    lastCrawl: s.lastCrawlTime ? s.lastCrawlTime.slice(0, 10) : null,
    verdict: s.verdict ?? null,
    coverage: s.coverageState ?? null,
    indexing: s.indexingState ?? null,
    robots: s.robotsTxtState ?? null,
    canonical: s.googleCanonical ?? null,
    fetch: s.pageFetchState ?? null,
    userCanonical: s.userCanonical ?? null,
    rich: r.inspectionResult?.richResultsResult?.detectedItems?.slice(0, 20).map((d) => {
      const fallos = (d.items ?? []).flatMap((i) => i.issues ?? []);
      const de = (sev: string) => [...new Set(fallos.filter((f) => f.severity === sev).map((f) => (f.issueMessage ?? '').slice(0, 200)))].slice(0, 10);
      return { tipo: (d.richResultType ?? '').slice(0, 80), errores: de('ERROR'), avisos: de('WARNING') };
    }) ?? null
  };
}

/** Los mapas del sitio enviados en Search Console. Solo lectura: enviarlos es cosa de una persona. */
async function sitemaps(tenantId: string, source: string, property: string): Promise<SitemapState[] | null> {
  if (source !== 'gsc') return null;
  const r = await gapiFetch<{ sitemap?: { path?: string; lastDownloaded?: string; isPending?: boolean; errors?: string | number; warnings?: string | number }[] }>(tenantId, `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property)}/sitemaps`);
  return (r.sitemap ?? []).filter((s) => s.path).slice(0, 50).map((s) => ({ url: s.path!, leidoEl: s.lastDownloaded?.slice(0, 10) ?? null, pendiente: Boolean(s.isPending), errores: Number(s.errors) || 0, avisos: Number(s.warnings) || 0 }));
}

// --- Informe agregado acotado de Analytics (ADS-17, 17 dic 2026) ------------------------------------------------------
// runReport de la fuente: NO es una consulta libre. La petición se reconstruye campo a campo desde listas autorizadas
// (dimensiones y métricas agregadas, sin datos personales ni dimensiones personalizadas), con filtros y orden acotados,
// y la respuesta vuelve reducida (solo filas, total y avisos de calidad; rutas sin parámetros ni fragmento). Solo lectura.

/** Dimensiones autorizadas: agregadas y sin datos personales (nada de customUser:, customEvent:, userId ni similares). */
export const GA4_REPORT_DIMENSIONS: readonly string[] = ['date', 'landingPage', 'landingPagePlusQueryString', 'eventName', 'sessionDefaultChannelGroup', 'deviceCategory'];
/** Métricas autorizadas: recuentos agregados. */
export const GA4_REPORT_METRICS: readonly string[] = ['sessions', 'eventCount', 'keyEvents', 'engagedSessions'];
/** Topes de la petición: filas por página y ventana total (offset + limit) como en el contrato del embudo (10.000 filas). */
export const GA4_REPORT_LIMITS = { maxRowsPerPage: 2000, maxWindow: 10000, maxDateRanges: 2, maxDimensions: 3, maxMetrics: 4, maxOrderBys: 2, maxFilterDepth: 3, maxFilterLeaves: 10, maxInList: 20, maxFilterValue: 200, maxDimensionValue: 500 } as const;
const STRING_MATCH = ['EXACT', 'BEGINS_WITH', 'ENDS_WITH', 'CONTAINS'];
/** Dimensiones cuyos valores son rutas: se les quitan dominio, parámetros y fragmento antes de devolverlas. */
const PATH_DIMENSIONS = new Set(['landingPage', 'landingPagePlusQueryString']);

function deny(what: string): never {
  throw new Error(`Informe de Analytics no autorizado: ${what}`);
}
const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const onlyKeys = (o: Record<string, unknown>, allowed: string[], what: string) => {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) deny(`${what} con un campo no permitido`);
};
const isYmd = (s: unknown): s is string => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const optBool = (v: unknown, what: string): boolean | undefined => (v === undefined ? undefined : typeof v === 'boolean' ? v : deny(what));
const shortString = (v: unknown, what: string): string => (typeof v === 'string' && v.length > 0 && v.length <= GA4_REPORT_LIMITS.maxFilterValue ? v : deny(what));

function names(list: unknown, allowed: readonly string[], max: number, what: string): string[] {
  if (!Array.isArray(list) || list.length < 1 || list.length > max) deny(`número de ${what}`);
  const out: string[] = [];
  for (const it of list as unknown[]) {
    if (!isObj(it)) deny(what);
    onlyKeys(it as Record<string, unknown>, ['name'], what);
    const n = (it as { name?: unknown }).name;
    if (typeof n !== 'string' || !allowed.includes(n)) deny(`${what} fuera de la lista autorizada`);
    if (out.includes(n as string)) deny(`${what} repetida`);
    out.push(n as string);
  }
  return out;
}

function cleanFilter(f: unknown, depth: number, budget: { leaves: number }): Record<string, unknown> {
  if (depth > GA4_REPORT_LIMITS.maxFilterDepth) deny('filtro demasiado anidado');
  if (!isObj(f)) deny('filtro');
  const o = f as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length !== 1) deny('filtro');
  const [k] = keys;
  if (k === 'andGroup' || k === 'orGroup') {
    const g = o[k];
    if (!isObj(g)) deny('grupo de filtros');
    onlyKeys(g as Record<string, unknown>, ['expressions'], 'grupo de filtros');
    const ex = (g as { expressions?: unknown }).expressions;
    if (!Array.isArray(ex) || ex.length < 1) deny('grupo de filtros vacío');
    return { [k]: { expressions: (ex as unknown[]).map((e) => cleanFilter(e, depth + 1, budget)) } };
  }
  if (k === 'notExpression') return { notExpression: cleanFilter(o[k], depth + 1, budget) };
  if (k !== 'filter') deny('tipo de filtro');
  if (++budget.leaves > GA4_REPORT_LIMITS.maxFilterLeaves) deny('demasiados filtros');
  const leaf = o.filter;
  if (!isObj(leaf)) deny('filtro');
  const l = leaf as Record<string, unknown>;
  onlyKeys(l, ['fieldName', 'stringFilter', 'inListFilter'], 'filtro');
  if (typeof l.fieldName !== 'string' || !GA4_REPORT_DIMENSIONS.includes(l.fieldName)) deny('filtro sobre un campo fuera de la lista autorizada');
  const hasString = l.stringFilter !== undefined;
  const hasList = l.inListFilter !== undefined;
  if (hasString === hasList) deny('filtro');
  if (hasString) {
    if (!isObj(l.stringFilter)) deny('filtro de texto');
    const s = l.stringFilter as Record<string, unknown>;
    onlyKeys(s, ['matchType', 'value', 'caseSensitive'], 'filtro de texto');
    const matchType = s.matchType === undefined ? 'EXACT' : s.matchType;
    if (typeof matchType !== 'string' || !STRING_MATCH.includes(matchType)) deny('tipo de coincidencia (sin expresiones regulares)');
    const caseSensitive = optBool(s.caseSensitive, 'filtro de texto');
    return { filter: { fieldName: l.fieldName, stringFilter: { matchType, value: shortString(s.value, 'valor del filtro'), ...(caseSensitive === undefined ? {} : { caseSensitive }) } } };
  }
  if (!isObj(l.inListFilter)) deny('filtro de lista');
  const s = l.inListFilter as Record<string, unknown>;
  onlyKeys(s, ['values', 'caseSensitive'], 'filtro de lista');
  if (!Array.isArray(s.values) || s.values.length < 1 || s.values.length > GA4_REPORT_LIMITS.maxInList) deny('valores del filtro de lista');
  const values = (s.values as unknown[]).map((v) => shortString(v, 'valor del filtro de lista'));
  const caseSensitive = optBool(s.caseSensitive, 'filtro de lista');
  return { filter: { fieldName: l.fieldName, inListFilter: { values, ...(caseSensitive === undefined ? {} : { caseSensitive }) } } };
}

function cleanOrderBys(list: unknown, dims: string[], mets: string[]): Record<string, unknown>[] {
  if (!Array.isArray(list) || list.length > GA4_REPORT_LIMITS.maxOrderBys) deny('orden');
  return (list as unknown[]).map((o) => {
    if (!isObj(o)) deny('orden');
    const r = o as Record<string, unknown>;
    onlyKeys(r, ['metric', 'dimension', 'desc'], 'orden');
    const desc = optBool(r.desc, 'orden');
    const tail = desc === undefined ? {} : { desc };
    if ((r.metric === undefined) === (r.dimension === undefined)) deny('orden');
    if (r.metric !== undefined) {
      if (!isObj(r.metric)) deny('orden');
      onlyKeys(r.metric as Record<string, unknown>, ['metricName'], 'orden');
      const n = (r.metric as { metricName?: unknown }).metricName;
      if (typeof n !== 'string' || !mets.includes(n)) deny('orden por una métrica que no se pide');
      return { metric: { metricName: n }, ...tail };
    }
    if (!isObj(r.dimension)) deny('orden');
    onlyKeys(r.dimension as Record<string, unknown>, ['dimensionName'], 'orden');
    const n = (r.dimension as { dimensionName?: unknown }).dimensionName;
    if (typeof n !== 'string' || !dims.includes(n)) deny('orden por una dimensión que no se pide');
    return { dimension: { dimensionName: n }, ...tail };
  });
}

/**
 * Valida la propiedad y reconstruye la petición campo a campo (nada pasa tal cual). Lanza «no autorizado» ante cualquier
 * campo, nombre o tamaño fuera de lo permitido. Pura: se prueba sin Google.
 */
export function buildGa4ReportRequest(property: string, request: unknown): { url: string; body: Record<string, unknown>; dimensions: string[]; metrics: string[]; limit: number } {
  if (typeof property !== 'string' || !/^properties\/\d{5,20}$/.test(property)) deny('propiedad no válida');
  if (!isObj(request)) deny('petición');
  const q = request as Record<string, unknown>;
  onlyKeys(q, ['dateRanges', 'dimensions', 'metrics', 'dimensionFilter', 'orderBys', 'limit', 'offset', 'keepEmptyRows'], 'petición');
  if (!Array.isArray(q.dateRanges) || q.dateRanges.length < 1 || q.dateRanges.length > GA4_REPORT_LIMITS.maxDateRanges) deny('periodos');
  const dateRanges = (q.dateRanges as unknown[]).map((r) => {
    if (!isObj(r)) deny('periodo');
    onlyKeys(r as Record<string, unknown>, ['startDate', 'endDate'], 'periodo');
    const { startDate, endDate } = r as { startDate?: unknown; endDate?: unknown };
    if (!isYmd(startDate) || !isYmd(endDate) || startDate > endDate) deny('periodo');
    return { startDate: startDate as string, endDate: endDate as string };
  });
  const dimensions = names(q.dimensions, GA4_REPORT_DIMENSIONS, GA4_REPORT_LIMITS.maxDimensions, 'dimensión');
  const metrics = names(q.metrics, GA4_REPORT_METRICS, GA4_REPORT_LIMITS.maxMetrics, 'métrica');
  const { limit, offset } = q;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > GA4_REPORT_LIMITS.maxRowsPerPage) deny('límite de filas');
  if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0 || (offset as number) + (limit as number) > GA4_REPORT_LIMITS.maxWindow) deny('desplazamiento');
  const keepEmptyRows = optBool(q.keepEmptyRows, 'filas vacías');
  const body: Record<string, unknown> = {
    dateRanges,
    dimensions: dimensions.map((name) => ({ name })),
    metrics: metrics.map((name) => ({ name })),
    limit,
    offset,
    ...(q.dimensionFilter === undefined ? {} : { dimensionFilter: cleanFilter(q.dimensionFilter, 1, { leaves: 0 }) }),
    ...(q.orderBys === undefined ? {} : { orderBys: cleanOrderBys(q.orderBys, dimensions, metrics) }),
    ...(keepEmptyRows === undefined ? {} : { keepEmptyRows })
  };
  const id = property.slice('properties/'.length);
  return { url: `https://analyticsdata.googleapis.com/v1beta/properties/${id}:runReport`, body, dimensions, metrics, limit: limit as number };
}

// Tramos de ruta con datos personales o identificadores. Misma regla que el saneado del embudo de Ads
// (lib/ads/funnel/privacy.ts, sensitiveSegment): aquí no se importa un módulo, se repite y las pruebas de contrato
// (tests/ads-contract-ga4.test.ts) comprueban que las dos coinciden.
const SEG_MAX_DECODE = 3;
const SEG_MAX = 200;
const SEG_EMAIL = /[^\s/@]+@[^\s/@]+\.[a-z]{2,}/i;
const SEG_LONG_DIGITS = /\d{7,}/;
const SEG_HEX = /^[a-f0-9-]{16,}$/i;
const SEG_OPAQUE = /^[a-z0-9_-]{24,}$/i;
const SEG_PHONE = /\+?\d[\d\s.-]{7,}\d/;
const SEG_SEPARATORS = /[@?#=&;/\\\s\u0000-\u001f\u007f]/;
const SEG_KEYED = /^(?:access[_-]?token|token|auth|key|api[_-]?key|sid|session(?:id)?|jsessionid|email|e?mail|correo|tel|phone|telefono|mobile|movil|gclid|gbraid|wbraid|fbclid|msclkid|dni|nif|nie|otp|code|password|pwd|pass|secret)\s*:/i;
const SEG_JWT = /^eyJ[a-z0-9_-]{4,}\./i;
const SEG_ENCODED = /%[0-9a-f]{2}/i;
/** Valor de dimensión que se mira como mucho (los de Google son cortos; acota el coste de las expresiones). */
const PATH_INPUT_MAX = 4000;

function segDecode(s: string): string {
  let v = s;
  for (let i = 0; i < SEG_MAX_DECODE; i++) {
    let d = v;
    try {
      d = decodeURIComponent(v);
    } catch {
      break;
    }
    if (d === v) break;
    v = d;
  }
  return v;
}

/** ¿Este tramo de ruta (tal cual o codificado una o varias veces) puede ser un dato personal o un identificador? */
export function sensitivePathSegment(seg: string): boolean {
  if (!seg || seg === ':id') return false;
  if (seg.length > SEG_MAX) return true;
  const s = segDecode(seg);
  if (!s) return false;
  if (s.length > SEG_MAX || SEG_ENCODED.test(s)) return true;
  if (SEG_SEPARATORS.test(s) || SEG_KEYED.test(s) || SEG_JWT.test(s)) return true;
  if (SEG_EMAIL.test(s) || SEG_LONG_DIGITS.test(s) || SEG_PHONE.test(s)) return true;
  if (SEG_HEX.test(s) && /\d/.test(s)) return true;
  return SEG_OPAQUE.test(s) && /\d/.test(s) && /[a-z]/i.test(s) && !/^[a-z]+(-[a-z]+)*-?\d{0,4}$/i.test(s);
}

/**
 * Ruta sin dominio, parámetros ni fragmento (en los parámetros pueden ir correos, teléfonos o identificadores de clic), y
 * con cada tramo que parezca un dato personal o un identificador cambiado por «:id» (/gracias/ana@x.es → /gracias/:id;
 * también «token=…» y lo codificado). Conserva mayúsculas y codificación del resto. Como mucho `max` caracteres, cortando
 * en el último «/» para no dejar medio tramo.
 */
export function stripQuery(v: string, max: number = GA4_REPORT_LIMITS.maxDimensionValue): string {
  const t = String(v ?? '').trim();
  if (/^\((not set|other)\)$/i.test(t)) return t;
  const long = t.length > PATH_INPUT_MAX;
  const noHost = (long ? t.slice(0, PATH_INPUT_MAX) : t).replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '');
  const q = noHost.search(/[?#]/);
  const path = q >= 0 ? noHost.slice(0, q) : noHost;
  const segs = path.split('/').map((seg) => (sensitivePathSegment(seg) ? ':id' : seg));
  // Si el valor se cortó dentro de la ruta (antes de los parámetros), el último tramo está a medias: fuera.
  if (long && q < 0) segs[segs.length - 1] = ':id';
  let out = segs.join('/');
  if (out.length > max) {
    const cut = out.slice(0, max);
    const i = cut.lastIndexOf('/');
    out = i > 0 ? cut.slice(0, i) : out.startsWith('/') ? '/:id' : ':id';
  }
  return out;
}

type Ga4RawReport = {
  rows?: { dimensionValues?: { value?: unknown }[]; metricValues?: { value?: unknown }[] }[];
  rowCount?: unknown;
  metadata?: { dataLossFromOtherRow?: unknown; subjectToThresholding?: unknown; samplingMetadatas?: unknown; emptyReason?: unknown };
};

/** Reduce la respuesta de Google a lo autorizado: filas (como mucho «limit»), total y avisos de calidad. Pura. */
export function sanitizeGa4Report(raw: unknown, dimensions: string[], metrics: string[], limit: number): MetricReportResponse {
  const r = (isObj(raw) ? raw : {}) as Ga4RawReport;
  const rows = (Array.isArray(r.rows) ? r.rows : []).slice(0, limit).map((row) => ({
    dimensionValues: dimensions.map((d, i) => {
      const v = String(row?.dimensionValues?.[i]?.value ?? '');
      // Las rutas se sanean ANTES de recortar (un recorte podría dejar medio correo sin «@» al final).
      return { value: PATH_DIMENSIONS.has(d) ? stripQuery(v) : v.slice(0, GA4_REPORT_LIMITS.maxDimensionValue) };
    }),
    metricValues: metrics.map((_, i) => {
      const n = Number(row?.metricValues?.[i]?.value);
      return { value: Number.isFinite(n) ? String(n) : '0' };
    })
  }));
  const out: MetricReportResponse = { rows };
  if (typeof r.rowCount === 'number' && Number.isFinite(r.rowCount) && r.rowCount >= 0) out.rowCount = r.rowCount;
  const m = isObj(r.metadata) ? (r.metadata as Ga4RawReport['metadata'])! : null;
  if (m) {
    out.metadata = {
      dataLossFromOtherRow: m.dataLossFromOtherRow === true,
      subjectToThresholding: m.subjectToThresholding === true,
      // Solo cuántos muestreos hubo (el embudo solo mira si hay alguno); nada del contenido.
      samplingMetadatas: Array.isArray(m.samplingMetadatas) ? m.samplingMetadatas.map(() => ({})) : [],
      ...(typeof m.emptyReason === 'string' ? { emptyReason: m.emptyReason.slice(0, 200) } : {})
    };
  }
  return out;
}

/** Informe agregado acotado de Analytics con la autenticación del tenant (solo GA4, solo lectura). */
async function runReport(tenantId: string, source: 'ga4', property: string, request: MetricReportRequest): Promise<MetricReportResponse> {
  if (source !== 'ga4') deny('fuente');
  if (typeof tenantId !== 'string' || !tenantId) deny('cuenta');
  const q = buildGa4ReportRequest(property, request);
  const raw = await gapiFetch<unknown>(tenantId, q.url, q.body);
  return sanitizeGa4Report(raw, q.dimensions, q.metrics, q.limit);
}

export const GOOGLE_METRIC_SOURCE: MetricSource = {
  provider: 'google',
  kinds: [
    // Search Console guarda 16 meses (también por la API).
    { assetKind: 'search_console', source: 'gsc', label: 'Search Console', historyDays: 486, lagDays: 2, chunkDays: 120, monthlyTop: true },
    // Analytics: desde que existe la propiedad (se para al encontrar un año vacío).
    { assetKind: 'analytics', source: 'ga4', label: 'Analytics', historyDays: 365 * 6, lagDays: 2, chunkDays: 365, monthlyTop: false },
    // Business Profile no documenta el límite: se prueba hasta 18 meses y, si Google lo rechaza, se para.
    { assetKind: 'business_profile', source: 'gbp', label: 'Business Profile', historyDays: 548, lagDays: 3, chunkDays: 180, monthlyTop: false }
  ],
  isConnected: (t) => isConnected(t, 'google'),
  normalize: normalizeGoogleProperty,
  fetchDaily,
  fetchTop,
  search,
  inspectUrl,
  sitemaps,
  runReport
};
