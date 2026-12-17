import 'server-only';

// Módulo Google Ads · oportunidades del CRM (ADS-17-OPORT): lectura de GoHighLevel, SOLO LECTURA.
// Documentación oficial consultada para el encargo (sin probar aún con una subcuenta real):
//  - «Search Opportunities Advanced» (https://marketplace.gohighlevel.com/docs/ghl/opportunities/search-opportunities-advanced):
//    POST /opportunities/search con cabecera Version v3 y permiso opportunities.readonly. Es una CONSULTA: el POST lleva
//    el filtro en el cuerpo y no modifica nada. Cuerpo que se envía: { locationId, page (desde 1), limit }, con
//    page * limit <= 10000. No se envía «status: all» (no existe en v3): sin filtro de estado llegan todos. El filtro por
//    embudo NO se envía porque su forma exacta no está verificada: se filtra aquí por pipelineId.
//    Sustituye a GET /opportunities/search (v2021-07-28, obsoleto), que paginaba por cursor.
//  - «Get Pipelines»: GET /opportunities/pipelines?locationId=… (nombres de embudos y etapas). Mismo permiso. Sin cambios.
//  - GET /forms/submissions: el mismo que ya usa el conector del núcleo (forms.readonly), solo para cruzar por contacto.
// Sin verificar con una cuenta real: el nombre exacto del total en la respuesta (se acepta `total` o `meta.total`) y que
// la cabecera sea literalmente «v3». Si la respuesta no trae la lista de oportunidades, se trata como error, no como vacío.
// Límites de este archivo (los comprueba tests/ads-opportunities.test.ts):
//  - Host fijo y lista blanca de rutas con su método: GET para embudos y formularios, POST solo para la búsqueda.
//    No hay forma de crear, cambiar ni borrar nada, ni de llegar a otra API.
//  - Paginación acotada: como mucho GHL_MAX_PAGES páginas y nunca más allá de page * limit = 10000; si queda algo sin leer,
//    `truncated` lo indica.
//  - No pide permisos: si el token no tiene opportunities.readonly, la respuesta es «sin_permiso» y se explica qué falta.
//  - El token llega como argumento y no se guarda, no se registra ni sale en ningún error. Los errores no incluyen cuerpos.
//  - Del cuerpo de cada oportunidad solo pasa lo que deja normalizeGhlOpportunity (nada de nombre, contacto ni campos).
//  - Aislamiento: se descartan las oportunidades de otra subcuenta (locationId distinto) y, si se pide un embudo, las de
//    otro embudo.
//  - Respuesta incompleta (ADS-17-CURSOR): una página corta cuando el total dice que hay más, o una página con más de lo
//    pedido, aborta la lectura con un error genérico; no se devuelven datos parciales como si fueran completos.
import { parseGhlSubmission, readLeadsPage } from '@/lib/core/leads-rules';
import { normalizeGhlOpportunity, parseGhlPipelines, type OppRecord, type SubmissionRef } from '@/lib/ads/opportunities/rules';

export const GHL_HOST = 'https://services.leadconnectorhq.com';
export const GHL_READ_PATHS = ['/opportunities/search', '/opportunities/pipelines', '/forms/submissions'] as const;
export type GhlReadPath = (typeof GHL_READ_PATHS)[number];
/** Método permitido por ruta. El único POST es la búsqueda avanzada, que es de lectura. */
export const GHL_READ_ROUTES: Readonly<Record<GhlReadPath, { method: 'GET' | 'POST'; version: string }>> = Object.freeze({
  '/opportunities/search': { method: 'POST', version: 'v3' },
  '/opportunities/pipelines': { method: 'GET', version: '2021-07-28' },
  '/forms/submissions': { method: 'GET', version: '2021-07-28' }
});
export const GHL_REQUIRED_SCOPE = 'opportunities.readonly';
export const GHL_MAX_PAGES = 30;
/** Tope de la búsqueda avanzada: page * limit no puede pasar de aquí. */
export const GHL_SEARCH_WINDOW = 10_000;
export const GHL_SEARCH_LIMIT = 100;
const PAGE = 100;
const SEARCH_BODY_KEYS = ['locationId', 'page', 'limit'] as const;

export type FetchLike = (
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string; signal?: AbortSignal; cache?: 'no-store' }
) => Promise<{ status: number; ok: boolean; json(): Promise<unknown> }>;
export type GhlDeps = { fetcher?: FetchLike; sleep?: (ms: number) => Promise<void>; maxPages?: number };

export class OppSourceError extends Error {
  constructor(
    public readonly code: 'sin_permiso' | 'error',
    message: string
  ) {
    super(message);
  }
}

const INCOMPLETE_MSG = 'GoHighLevel devolvió una lista de oportunidades incompleta o incoherente: la lectura no se usa.';
const PERMISSION_MSG =`El token de esta subcuenta no tiene el permiso ${GHL_REQUIRED_SCOPE}. No se pide solo: si se quiere usar, hay que añadirlo a la integración privada de GoHighLevel y volver a guardar el token.`;

type SearchBody = { locationId: string; page: number; limit: number };

/** Cuerpo de la búsqueda: solo las claves permitidas y dentro de la ventana de 10.000. Exportado para las pruebas. */
export function buildSearchBody(locationId: string, page: number, limit: number): SearchBody {
  if (typeof locationId !== 'string' || !locationId.trim()) throw new OppSourceError('error', 'Falta la subcuenta de GoHighLevel.');
  if (!Number.isInteger(page) || page < 1) throw new OppSourceError('error', 'Página de búsqueda no válida.');
  if (!Number.isInteger(limit) || limit < 1 || limit > GHL_SEARCH_LIMIT) throw new OppSourceError('error', 'Tamaño de página no válido.');
  if (page * limit > GHL_SEARCH_WINDOW) throw new OppSourceError('error', 'La búsqueda pasaría del máximo de 10.000 resultados.');
  return { locationId, page, limit };
}

async function ghlRead(token: string, path: GhlReadPath, params: Record<string, string>, deps: GhlDeps, body?: SearchBody): Promise<unknown> {
  if (!(GHL_READ_PATHS as readonly string[]).includes(path)) throw new OppSourceError('error', 'Ruta de GoHighLevel no permitida.');
  const route = GHL_READ_ROUTES[path];
  // Solo la búsqueda lleva cuerpo, y solo con las claves de lectura permitidas.
  if (route.method === 'POST') {
    if (!body || Object.keys(body).some((k) => !(SEARCH_BODY_KEYS as readonly string[]).includes(k))) throw new OppSourceError('error', 'Consulta de GoHighLevel no permitida.');
  } else if (body) throw new OppSourceError('error', 'Consulta de GoHighLevel no permitida.');
  const fetcher: FetchLike = deps.fetcher ?? ((url, init) => fetch(url, init));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const qs = new URLSearchParams(params).toString();
  const url = `${GHL_HOST}${path}${qs ? `?${qs}` : ''}`;
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Version: route.version, Accept: 'application/json', 'User-Agent': 'kijutech-tool/1.0' };
  if (body) headers['Content-Type'] = 'application/json';
  for (let attempt = 0; ; attempt++) {
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await fetcher(url, { method: route.method, headers, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30_000), cache: 'no-store' });
    } catch {
      throw new OppSourceError('error', 'No se pudo hablar con GoHighLevel.');
    }
    if (res.status === 429 && attempt < 3) {
      await sleep(11_000);
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new OppSourceError('sin_permiso', PERMISSION_MSG);
    if (!res.ok) throw new OppSourceError('error', `GoHighLevel respondió ${res.status}.`);
    try {
      return await res.json();
    } catch {
      throw new OppSourceError('error', 'GoHighLevel devolvió una respuesta ilegible.');
    }
  }
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Valida la respuesta de la búsqueda: debe ser un objeto con la lista `opportunities`. El total es opcional. */
export function parseSearchResponse(raw: unknown): { list: unknown[]; total: number | null } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new OppSourceError('error', 'GoHighLevel devolvió una respuesta inesperada.');
  const body = raw as Record<string, unknown>;
  if (!Array.isArray(body.opportunities)) throw new OppSourceError('error', 'GoHighLevel devolvió una respuesta inesperada.');
  const pick = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
  return { list: body.opportunities, total: pick(body.total) ?? pick(obj(body.meta).total) };
}

export type GhlRead = {
  records: OppRecord[];
  submissions: SubmissionRef[] | null;
  stageLabels: Record<string, string>;
  truncated: boolean;
  droppedOtherLocation: number;
  invalidDates: number;
  warnings: string[];
};

/** Lee embudos, oportunidades y (opcional) envíos de formulario de una subcuenta. Nada se guarda: todo vuelve en memoria. */
export async function readGhlOpportunities(token: string, locationId: string, opts: { since: Date; now: Date; pipelineId?: string | null; crossWithForms?: boolean }, deps: GhlDeps = {}): Promise<GhlRead> {
  const maxPages = Math.max(1, Math.min(deps.maxPages ?? GHL_MAX_PAGES, GHL_MAX_PAGES, Math.floor(GHL_SEARCH_WINDOW / PAGE)));
  const { stageLabels } = parseGhlPipelines(await ghlRead(token, '/opportunities/pipelines', { locationId }, deps));
  const records: OppRecord[] = [];
  const warnings: string[] = [];
  let droppedOtherLocation = 0;
  let invalidDates = 0;
  let truncated = false;
  let total: number | null = null;
  let received = 0;
  for (let page = 1; ; page++) {
    if (page > maxPages) {
      truncated = true;
      break;
    }
    const parsed = parseSearchResponse(await ghlRead(token, '/opportunities/search', {}, deps, buildSearchBody(locationId, page, PAGE)));
    // ADS-17-CURSOR: una página con más de lo pedido es incoherente (no se sabe qué falta ni qué sobra).
    if (parsed.list.length > PAGE) throw new OppSourceError('error', INCOMPLETE_MSG);
    if (parsed.total != null) total = parsed.total;
    received += parsed.list.length;
    for (const raw of parsed.list) {
      const n = normalizeGhlOpportunity(raw, locationId, opts.now);
      if (!n.ok) {
        if (n.why === 'otra_ubicacion') droppedOtherLocation++;
        continue;
      }
      // Filtro de embudo en local: la búsqueda trae todos los de la subcuenta.
      if (opts.pipelineId && n.record.pipelineId !== opts.pipelineId) continue;
      if (n.invalidDate) invalidDates++;
      records.push(n.record);
    }
    if (total != null && received >= total) break;
    if (parsed.list.length < PAGE) {
      // ADS-17-CURSOR: página corta pero el total dice que hay más. No se trunca en silencio ni se da por «completo»: la
      // lectura se aborta (sin datos parciales, que sesgarían curvas y tasas) con un error genérico.
      if (total != null && received < total) throw new OppSourceError('error', INCOMPLETE_MSG);
      break;
    }
    // Página llena en la última posible: puede quedar algo sin leer.
    if (page === maxPages) {
      truncated = true;
      break;
    }
  }
  if (truncated && total != null && total > received) warnings.push(`GoHighLevel indica ${total} oportunidades y se leyeron ${received}.`);
  let submissions: SubmissionRef[] | null = null;
  if (opts.crossWithForms !== false) {
    try {
      submissions = [];
      const from = new Date(opts.since.getTime() - 31 * 86_400_000);
      const to = new Date(opts.now.getTime() + 86_400_000);
      for (let page = 1; page <= maxPages; page++) {
        // ADS-17-CURSOR: la misma validación que la descarga del núcleo. Una respuesta sin lista, una página vacía que dice
        // que hay más o un total sin alcanzar no se toman como «sin envíos»: el cruce queda sin hacer (submissions = null).
        const pg = readLeadsPage(await ghlRead(token, '/forms/submissions', { locationId, startAt: ymd(from), endAt: ymd(to), page: String(page), limit: String(PAGE) }, deps), page, PAGE);
        if (!pg.ok) throw new OppSourceError('error', 'GoHighLevel devolvió una respuesta inesperada.');
        if (pg.nextPage !== null && (!pg.submissions.length || pg.nextPage <= page)) throw new OppSourceError('error', 'GoHighLevel devolvió una respuesta inesperada.');
        for (const raw of pg.submissions) {
          const p = parseGhlSubmission(raw);
          if (p) submissions.push({ ref: p.externalId, contactKey: p.contactRef, submittedAt: p.submittedAt });
        }
        if (pg.nextPage === null) break;
        if (page === maxPages) warnings.push('Se alcanzó el máximo de páginas de formularios: el cruce puede estar incompleto.');
      }
    } catch (e) {
      submissions = null;
      warnings.push(e instanceof OppSourceError && e.code === 'sin_permiso' ? 'No se pudieron leer los formularios: las oportunidades quedan sin cruzar.' : 'Fallo al leer los formularios: las oportunidades quedan sin cruzar.');
    }
  }
  return { records, submissions, stageLabels, truncated, droppedOtherLocation, invalidDates, warnings };
}
