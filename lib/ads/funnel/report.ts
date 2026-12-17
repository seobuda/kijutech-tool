// Módulo Google Ads · embudo (LAN-07): peticiones a GA4, paginación y lectura. Puro salvo la función que se le inyecta.
//
// Dos informes por landingPagePlusQueryString, los dos filtrados al canal «Paid Search»:
//   1. sesiones por página;
//   2. por página y evento, solo form_start y form_submit (sesiones con el evento y número de eventos).
// Cada uno se pide por páginas (offset + limit, con rowCount) hasta FUNNEL_RULES.maxPages; si queda más, se marca truncado.
// Lo que sale ya está saneado (privacy.ts) y agregado por ruta: ni dominios, ni parámetros, ni filas de menos de
// FUNNEL_RULES.minSessionsPerPage sesiones por separado.
import { FORM_EVENTS, FUNNEL_RULES, GA4_PROPERTY_PATTERN, PAID_SEARCH_CHANNEL, type FormEvent, type FunnelData, type FunnelFetchResult, type FunnelPage, type Ga4ReportFn, type Ga4ReportRequest, type Ga4ReportResponse, type MetricSourceReportExtension } from '@/lib/ads/funnel/contract';
import { sanitizePath } from '@/lib/ads/funnel/privacy';

const channelFilter = { filter: { fieldName: 'sessionDefaultChannelGroup', stringFilter: { matchType: 'EXACT', value: PAID_SEARCH_CHANNEL, caseSensitive: false } } };

/** Informe 1: sesiones de Búsqueda de pago por página de destino. */
export function sessionsRequest(from: string, to: string, offset = 0, limit: number = FUNNEL_RULES.pageSize): Ga4ReportRequest {
  return {
    dateRanges: [{ startDate: from, endDate: to }],
    dimensions: [{ name: 'landingPagePlusQueryString' }],
    metrics: [{ name: 'sessions' }],
    dimensionFilter: channelFilter,
    orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
    limit,
    offset,
    keepEmptyRows: false
  };
}

/** Informe 2: sesiones con el evento y número de eventos, solo form_start y form_submit, por página de destino. */
export function formEventsRequest(from: string, to: string, offset = 0, limit: number = FUNNEL_RULES.pageSize): Ga4ReportRequest {
  return {
    dateRanges: [{ startDate: from, endDate: to }],
    dimensions: [{ name: 'landingPagePlusQueryString' }, { name: 'eventName' }],
    metrics: [{ name: 'sessions' }, { name: 'eventCount' }],
    dimensionFilter: { andGroup: { expressions: [channelFilter, { filter: { fieldName: 'eventName', inListFilter: { values: [...FORM_EVENTS], caseSensitive: true } } }] } },
    orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
    limit,
    offset,
    keepEmptyRows: false
  };
}

type Paged = { rows: NonNullable<Ga4ReportResponse['rows']>; truncated: boolean; thresholded: boolean; sampled: boolean; otherRow: boolean };

/** Pide un informe página a página. Se para con una página corta, con rowCount alcanzado o en el tope (truncado). */
export async function fetchAllPages(run: (offset: number, limit: number) => Promise<Ga4ReportResponse>, pageSize: number = FUNNEL_RULES.pageSize, maxPages: number = FUNNEL_RULES.maxPages): Promise<Paged> {
  const out: Paged = { rows: [], truncated: false, thresholded: false, sampled: false, otherRow: false };
  for (let page = 0; page < maxPages; page++) {
    const offset = page * pageSize;
    const r = (await run(offset, pageSize)) ?? {};
    const rows = Array.isArray(r.rows) ? r.rows : [];
    out.rows.push(...rows);
    out.thresholded ||= r.metadata?.subjectToThresholding === true;
    out.sampled ||= Array.isArray(r.metadata?.samplingMetadatas) && r.metadata!.samplingMetadatas!.length > 0;
    out.otherRow ||= r.metadata?.dataLossFromOtherRow === true;
    const total = typeof r.rowCount === 'number' && Number.isFinite(r.rowCount) ? r.rowCount : null;
    const done = rows.length < pageSize || (total !== null && offset + rows.length >= total);
    if (done) return out;
    if (page === maxPages - 1) out.truncated = true;
  }
  return out;
}


const num = (v: string | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Junta los dos informes en páginas saneadas. Pura: se prueba con respuestas sintéticas. */
export function buildFunnelData(from: string, to: string, sessions: Paged, events: Paged): FunnelData {
  const by = new Map<string, FunnelPage>();
  let lost = 0;
  const get = (path: string) => by.get(path) ?? by.set(path, { path, sessions: 0, formStart: 0, formSubmit: 0, formStartEvents: 0, formSubmitEvents: 0 }).get(path)!;
  for (const r of sessions.rows) {
    const s = num(r.metricValues?.[0]?.value);
    const path = sanitizePath(r.dimensionValues?.[0]?.value);
    if (!s) continue;
    if (!path) lost += s;
    else get(path).sessions += s;
  }
  const seen: Record<FormEvent, boolean> = { form_start: false, form_submit: false };
  for (const r of events.rows) {
    const ev = r.dimensionValues?.[1]?.value as FormEvent | undefined;
    if (!ev || !(FORM_EVENTS as readonly string[]).includes(ev)) continue;
    const withEvent = num(r.metricValues?.[0]?.value);
    const count = num(r.metricValues?.[1]?.value);
    if (!withEvent && !count) continue;
    seen[ev] = true;
    const path = sanitizePath(r.dimensionValues?.[0]?.value);
    if (!path || !by.has(path)) continue; // eventos de una página sin sesiones de pago guardadas: no se inventa la base
    const p = by.get(path)!;
    if (ev === 'form_start') {
      p.formStart += withEvent;
      p.formStartEvents += count;
    } else {
      p.formSubmit += withEvent;
      p.formSubmitEvents += count;
    }
  }
  const pages: FunnelPage[] = [];
  let other = lost;
  for (const p of by.values()) {
    if (p.sessions < FUNNEL_RULES.minSessionsPerPage) {
      other += p.sessions;
      continue;
    }
    // Si GA4 no da sesiones con el evento, se usa el número de eventos acotado a las sesiones (un envío no supera la visita).
    const cap = (withEvent: number, count: number) => Math.min(p.sessions, withEvent > 0 ? withEvent : count);
    pages.push({ ...p, formStart: cap(p.formStart, p.formStartEvents), formSubmit: cap(p.formSubmit, p.formSubmitEvents) });
  }
  pages.sort((a, b) => b.sessions - a.sessions);
  const kept = pages.slice(0, FUNNEL_RULES.maxPagesStored);
  for (const p of pages.slice(FUNNEL_RULES.maxPagesStored)) other += p.sessions;
  return {
    version: 1,
    from,
    to,
    pages: kept,
    otherSessions: other,
    totalSessions: other + kept.reduce((s, p) => s + p.sessions, 0),
    seen,
    quality: { truncated: sessions.truncated || events.truncated, thresholded: sessions.thresholded || events.thresholded, sampled: sessions.sampled || events.sampled, otherRow: sessions.otherRow || events.otherRow }
  };
}

/** Estados de error de las API de Google que se pueden apuntar tal cual (lista cerrada). */
const GOOGLE_STATUS = /\b(PERMISSION_DENIED|UNAUTHENTICATED|RESOURCE_EXHAUSTED|INVALID_ARGUMENT|NOT_FOUND|UNAVAILABLE|DEADLINE_EXCEEDED|INTERNAL|FAILED_PRECONDITION|ABORTED|CANCELLED|UNIMPLEMENTED|OUT_OF_RANGE|DATA_LOSS)\b/;

/**
 * Resumen del fallo para el registro de errores. Nunca copia el mensaje: en él pueden ir cabeceras, tokens, correos o la
 * respuesta de Google. Solo se extraen piezas de una lista cerrada: el código HTTP (4xx/5xx), el estado de Google, si la
 * fuente rechazó la petición y si fue la red o un tiempo agotado. Pura.
 */
export function funnelErrorDetail(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  const name = e instanceof Error ? e.name : '';
  const parts: string[] = [];
  if (/Informe de Analytics no autorizado/.test(msg)) parts.push('informe no autorizado por la fuente de Analytics');
  const http = /(?<![\d.])([45]\d{2})(?![\d.])/.exec(msg);
  if (http) parts.push(`HTTP ${http[1]}`);
  const status = GOOGLE_STATUS.exec(msg);
  if (status) parts.push(status[1]);
  if (/no está conectado|vuelve a conectar|invalid_grant/i.test(msg)) parts.push('conexión de Google ausente o caducada');
  if (name === 'AbortError' || name === 'TimeoutError' || /\btime(?:d)?\s?out\b/i.test(msg)) parts.push('tiempo agotado');
  else if (name === 'TypeError' && /fetch failed|network/i.test(msg)) parts.push('fallo de red');
  return `Analytics (embudo): ${parts.length ? parts.join(' · ') : 'error sin código reconocido'}`;
}

/**
 * Descarga el embudo de una propiedad. Nunca lanza: un fallo devuelve un motivo público genérico y un resumen aparte
 * (para el registro de errores, nunca para el navegador; sin el mensaje crudo ni secretos).
 */
export async function fetchFunnel(run: Ga4ReportFn, tenantId: string, property: string, from: string, to: string): Promise<FunnelFetchResult> {
  if (!tenantId || typeof property !== 'string' || !GA4_PROPERTY_PATTERN.test(property)) return { ok: false, error: 'la propiedad de Analytics de la ficha no es válida' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) return { ok: false, error: 'periodo del embudo no válido' };
  try {
    const sessions = await fetchAllPages((offset, limit) => run(tenantId, property, sessionsRequest(from, to, offset, limit)));
    const events = await fetchAllPages((offset, limit) => run(tenantId, property, formEventsRequest(from, to, offset, limit)));
    return { ok: true, data: buildFunnelData(from, to, sessions, events) };
  } catch (e) {
    return { ok: false, error: 'Analytics no devolvió el informe por página de destino (detalle en el registro de errores)', detail: funnelErrorDetail(e) };
  }
}

/** La función de informes de la fuente de Analytics del núcleo, si la ofrece (sin ampliar el contrato del núcleo). */
export function reportRunnerOf(src: unknown): Ga4ReportFn | null {
  const fn = (src as MetricSourceReportExtension | null)?.runReport;
  if (typeof fn !== 'function') return null;
  return (tenantId, property, request) => fn.call(src, tenantId, 'ga4', property, request);
}

/** Lee lo guardado con desconfianza (jsonb antiguo o roto): null si no tiene la forma esperada. */
export function asFunnelData(v: unknown): FunnelData | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const d = v as Partial<FunnelData>;
  if (d.version !== 1 || !Array.isArray(d.pages) || typeof d.from !== 'string' || typeof d.to !== 'string') return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);
  const pages: FunnelPage[] = [];
  for (const p of d.pages as unknown[]) {
    if (!p || typeof p !== 'object') continue;
    const q = p as Record<string, unknown>;
    const path = typeof q.path === 'string' ? sanitizePath(q.path) : null;
    if (!path) continue;
    pages.push({ path, sessions: n(q.sessions), formStart: n(q.formStart), formSubmit: n(q.formSubmit), formStartEvents: n(q.formStartEvents), formSubmitEvents: n(q.formSubmitEvents) });
  }
  const seen = (d.seen ?? {}) as Partial<Record<FormEvent, unknown>>;
  const ql = (d.quality ?? {}) as Partial<Record<keyof FunnelData['quality'], unknown>>;
  return {
    version: 1,
    from: d.from,
    to: d.to,
    pages,
    otherSessions: n(d.otherSessions),
    totalSessions: n(d.totalSessions),
    seen: { form_start: seen.form_start === true, form_submit: seen.form_submit === true },
    quality: { truncated: ql.truncated === true, thresholded: ql.thresholded === true, sampled: ql.sampled === true, otherRow: ql.otherRow === true }
  };
}
