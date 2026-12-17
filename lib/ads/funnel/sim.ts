// Módulo Google Ads · embudo (LAN-07): GA4 simulado. Puro y determinista (sin azar ni red).
//
// Imita runReport de GA4 Data API para las cuentas simuladas: responde a las dos peticiones del embudo (sesiones por
// página; form_start y form_submit por página), con paginación (offset, limit, rowCount), parámetros con aspecto de dato
// personal en la URL (para probar el saneado) y una fila «(not set)». Así la simulación recorre el mismo camino que la
// cuenta real. Un caso por cuenta simulada:
//   9990000001 dental: el blog recibe tráfico y nadie empieza el formulario.
//   9990000002 fontanería: lo empiezan y casi nadie lo envía (abandono).
//   9990000003 abogados: envíos en Analytics que Ads no cuenta (medición).
//   9990000004 reformas: muchos clics que no llegan a sesión.
//   9990000005 academia: sin eventos de formulario (medición mejorada apagada).
import type { Ga4ReportFn, Ga4ReportRequest, Ga4ReportResponse } from '@/lib/ads/funnel/contract';

type SimPage = { url: string; clicks: number; conversions: number };
type Profile = { sessionsPerClick: number; startRate: number; submitPerStart: number; events: boolean; blogStart?: number };

const PROFILES: Record<string, Profile> = {
  '9990000001': { sessionsPerClick: 0.92, startRate: 0.18, submitPerStart: 0.6, events: true, blogStart: 0 },
  '9990000002': { sessionsPerClick: 0.9, startRate: 0.2, submitPerStart: 0.15, events: true },
  '9990000003': { sessionsPerClick: 0.9, startRate: 0.22, submitPerStart: 0.7, events: true },
  '9990000004': { sessionsPerClick: 0.3, startRate: 0.18, submitPerStart: 0.6, events: true },
  '9990000005': { sessionsPerClick: 0.9, startRate: 0, submitPerStart: 0, events: false }
};

function pathAndQuery(url: string, i: number): string {
  const path = url.replace(/^[a-z]+:\/\/[^/]+/i, '') || '/';
  // Parámetros con aspecto de dato personal: el saneado debe quitarlos antes de guardar nada.
  return i % 2 === 0 ? `${path}?gclid=SIM${1000 + i}&email=persona${i}%40example.com` : `${path}?utm_source=google&tel=600000${String(i).padStart(3, '0')}`;
}

type Row = { dims: string[]; metrics: number[] };

/** Filas simuladas de los dos informes para una cuenta y sus páginas de Ads. */
export function simFunnelRows(customerId: string, pages: SimPage[]): { sessions: Row[]; events: Row[] } {
  const p = PROFILES[customerId] ?? PROFILES['9990000001'];
  const sessions: Row[] = [];
  const events: Row[] = [];
  pages.forEach((pg, i) => {
    const s = Math.round(pg.clicks * p.sessionsPerClick);
    if (s <= 0) return;
    const pq = pathAndQuery(pg.url, i);
    sessions.push({ dims: [pq], metrics: [s] });
    if (!p.events) return;
    const rate = pg.url.includes('/blog/') && p.blogStart !== undefined ? p.blogStart : p.startRate;
    const starts = Math.round(s * rate);
    // Abogados: Analytics ve envíos y Ads apenas convierte (la acción de conversión no los importa).
    const submits = customerId === '9990000003' ? Math.max(Math.round(starts * p.submitPerStart), Math.round(pg.conversions * 3) + 10) : Math.round(starts * p.submitPerStart);
    if (starts > 0) events.push({ dims: [pq, 'form_start'], metrics: [Math.min(s, starts), starts + Math.round(starts / 5)] });
    if (submits > 0) events.push({ dims: [pq, 'form_submit'], metrics: [Math.min(s, submits), submits] });
  });
  // Sesiones sin página útil: se agrupan aparte, nunca se pierden.
  sessions.push({ dims: ['(not set)'], metrics: [7] });
  sessions.sort((a, b) => b.metrics[0] - a.metrics[0]);
  events.sort((a, b) => b.metrics[1] - a.metrics[1]);
  return { sessions, events };
}

/** runReport simulado: elige el informe por sus dimensiones y respeta offset y limit. */
export function simGa4ReportRunner(customerId: string, pages: SimPage[]): Ga4ReportFn {
  const data = simFunnelRows(customerId, pages);
  return async (_tenantId: string, _property: string, req: Ga4ReportRequest): Promise<Ga4ReportResponse> => {
    const isEvents = req.dimensions.some((d) => d.name === 'eventName');
    const all = isEvents ? data.events : data.sessions;
    const slice = all.slice(req.offset, req.offset + req.limit);
    return {
      rowCount: all.length,
      rows: slice.map((r) => ({ dimensionValues: r.dims.map((value) => ({ value })), metricValues: r.metrics.map((m) => ({ value: String(m) })) })),
      metadata: { subjectToThresholding: false, dataLossFromOtherRow: false }
    };
  };
}

/** Propiedad ficticia para el modo simulado (nunca se envía a Google). */
export const SIM_GA4_PROPERTY = 'properties/999000000';
