// Núcleo · Leads del cliente: reglas puras (27 nov 2026; docs/DISENO-SEO-CIERRE.md §C). Sin base de datos ni red: se prueban
// en tests/core-conexiones.test.ts. Comprobado con una subcuenta real de GoHighLevel el 27 nov: cada envío de formulario
// trae en others.eventData la página de la web del cliente (page.url, con sus parámetros), el referente, la fuente
// («Social media», «Organic Search»…) y los UTM (url_params). No hace falta pedir el contacto.
// Privacidad: de un envío solo se guarda lo necesario para medir. Nunca nombre, correo, teléfono, IP ni los demás campos.

export const LEAD_CHANNELS = ['organico', 'pago', 'directo', 'social', 'referido', 'otros'] as const;
export type LeadChannel = (typeof LEAD_CHANNELS)[number];
export const CHANNEL_LABEL: Record<LeadChannel, string> = { organico: 'Búsqueda orgánica', pago: 'Anuncios', directo: 'Directo', social: 'Redes sociales', referido: 'Otras webs', otros: 'Otros' };

export type ParsedLead = {
  externalId: string;
  contactRef: string | null;
  formId: string | null;
  submittedAt: Date;
  pageUrl: string | null;
  referrer: string | null;
  channel: LeadChannel;
  utm: Record<string, string>;
  hasGclid: boolean;
};

const str = (v: unknown, max = 500): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** URL sin parámetros ni fragmento (los UTM se guardan aparte; un parámetro puede llevar datos personales). */
export function cleanUrl(u: unknown): string | null {
  const s = str(u, 2000);
  if (!s) return null;
  try {
    const url = new URL(s);
    if (!/^https?:$/.test(url.protocol)) return null;
    return `${url.protocol}//${url.host.toLowerCase()}${url.pathname}`.slice(0, 500);
  } catch {
    return null;
  }
}

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

/** Canal normalizado a partir de la fuente de GoHighLevel, los UTM y si hay identificador de clic de anuncio. */
export function leadChannel(source: string | null, utm: Record<string, string>, paidClick: boolean): LeadChannel {
  const s = (source ?? '').toLowerCase();
  const medium = (utm.utm_medium ?? '').toLowerCase();
  if (paidClick || /paid|cpc|ppc|ads?\b/.test(medium) || /paid/.test(s)) return 'pago';
  if (/organic/.test(s)) return 'organico';
  if (/social/.test(s)) return 'social';
  if (/referr?al/.test(s)) return 'referido';
  if (/direct/.test(s)) return 'directo';
  return 'otros';
}

// --- Identificador de clic (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md «Paso leads», L.3) ------------------------------
// El núcleo NO guarda estos datos: solo los extrae para pasarlos a los sumideros registrados (registerLeadSink), que
// deciden si el cliente está autorizado. Son datos personales seudonimizados (12.2 de la investigación).

export type LeadConsent = 'granted' | 'denied' | 'unknown';
export type LeadClickData = {
  gclid: string | null;
  gbraid: string | null;
  wbraid: string | null;
  msclkid: string | null;
  fbclid: string | null;
  /** utm_* y kj_cid (id de campaña del sufijo de URL final), ya validados. */
  utm: Record<string, string>;
  /** Consentimiento publicitario del visitante (kj_consent = ad_user_data; kj_cp = ad_personalization). */
  consent: LeadConsent;
  personalization: LeadConsent;
  /** Hora del clic que guardó el script (kj_ct, milisegundos); null si no la hay. */
  clickAt: Date | null;
};

const CLICK_ID = /^[A-Za-z0-9_\-.~]{6,300}$/;
/** Un identificador de clic válido (caracteres seguros, longitud razonable) o null. */
export function cleanClickId(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : '';
  return CLICK_ID.test(s) ? s : null;
}

function urlParamsOf(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const u = new URL(raw);
    const out: Record<string, string> = {};
    u.searchParams.forEach((v, k) => {
      out[k.toLowerCase()] = v;
    });
    return out;
  } catch {
    return {};
  }
}

/**
 * Identificadores de clic, UTM y consentimiento de un envío de GoHighLevel. Busca, por este orden, en los parámetros que
 * GoHighLevel guarda de la página (eventData.url_params), en la URL de la página y en los campos ocultos del formulario
 * que rellena el script de captura (others.gclid, others.kj_consent…). Nunca devuelve nombre, correo, teléfono ni el id
 * del contacto (decisión de privacidad del 27 nov).
 */
export function leadClickData(raw: unknown): LeadClickData {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const others = (r.others && typeof r.others === 'object' ? r.others : {}) as Record<string, unknown>;
  const ev = (others.eventData && typeof others.eventData === 'object' ? others.eventData : {}) as Record<string, unknown>;
  const page = (ev.page && typeof ev.page === 'object' ? ev.page : {}) as Record<string, unknown>;
  const params = (ev.url_params && typeof ev.url_params === 'object' ? ev.url_params : {}) as Record<string, unknown>;
  const fromUrl = urlParamsOf(str(page.url, 2000));
  const pick = (k: string): unknown => params[k] ?? fromUrl[k] ?? others[k];
  const utm: Record<string, string> = {};
  for (const k of [...UTM_KEYS, 'kj_cid']) {
    const v = str(pick(k), 120);
    if (v && !/[<>"'`]/.test(v)) utm[k] = v;
  }
  // Consentimiento y hora del clic SOLO de los campos ocultos que rellena el script: un enlace con «?kj_consent=granted»
  // no puede sustituir la decisión del visitante (revisor de código, 29 nov).
  const cons = (k: string): LeadConsent => {
    const c = String(others[k] ?? '').trim().toLowerCase();
    return c === 'granted' ? 'granted' : c === 'denied' ? 'denied' : 'unknown';
  };
  const ct = Number(String(others.kj_ct ?? '').trim());
  // Hora del clic plausible: no futura ni de hace más de 120 días respecto al envío.
  const sub = Date.parse(String(r.createdAt ?? ''));
  const clickAt = Number.isFinite(ct) && ct > 1_600_000_000_000 && (!Number.isFinite(sub) || (ct <= sub + 3_600_000 && ct >= sub - 120 * 86_400_000)) ? new Date(ct) : null;
  return {
    gclid: cleanClickId(pick('gclid')),
    gbraid: cleanClickId(pick('gbraid')),
    wbraid: cleanClickId(pick('wbraid')),
    msclkid: cleanClickId(pick('msclkid')),
    fbclid: cleanClickId(pick('fbclid')),
    utm,
    consent: cons('kj_consent'),
    personalization: cons('kj_cp'),
    clickAt
  };
}

// --- Formularios de la subcuenta y su reparto por consumidor (ADS-17-GHL, 17 dic 2026) -------------------------------
// El núcleo lista TODOS los formularios (paginado) y guarda, por consumidor (p. ej. «ads»), un reparto opaco
// formulario → ruta (`detail.formRouting[consumidor]`). El núcleo no sabe qué significa la ruta: solo comprueba que el
// formulario es de la subcuenta conectada y que los valores son cortos y seguros. Cada módulo valida lo suyo (Ads: que la
// cuenta y la campaña son del cliente). El reparto nunca filtra lo que guarda el núcleo: client_leads recibe todos los envíos.

export type GhlForm = { id: string; name: string };
/** Tamaño de página del listado de formularios (sin verificar el máximo exacto de GoHighLevel; 50 es el que ya se usaba). */
export const GHL_FORMS_PAGE = 50;
/** Tope de formularios que se guardan en la conexión (más allá, `formsTruncated`). */
export const GHL_FORMS_MAX = 500;
export const GHL_FORM_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Una página de GET /forms/ (forms y total). Tolerante: descarta formularios sin id válido. */
export function parseGhlFormsPage(json: unknown): { forms: GhlForm[]; total: number | null } {
  const r = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const list = Array.isArray(r.forms) ? r.forms : [];
  const forms: GhlForm[] = [];
  for (const f of list) {
    if (!f || typeof f !== 'object') continue;
    const id = str((f as Record<string, unknown>).id, 64);
    if (!id || !GHL_FORM_ID.test(id)) continue;
    forms.push({ id, name: str((f as Record<string, unknown>).name, 120) ?? 'Formulario sin nombre' });
  }
  const total = typeof r.total === 'number' && Number.isFinite(r.total) && r.total >= 0 ? Math.trunc(r.total) : null;
  return { forms, total };
}

/**
 * Recorre el listado paginado (skip/limit). `fetchPage` es quien habla con la API (inyectable para las pruebas). Para
 * cuando una página viene corta, cuando se alcanza el total, cuando una página no trae ningún formulario nuevo (una API que
 * ignore `skip` no provoca un bucle) o al llegar al tope.
 */
export async function collectGhlForms(fetchPage: (skip: number, limit: number) => Promise<unknown>, max = GHL_FORMS_MAX): Promise<{ forms: GhlForm[]; truncated: boolean }> {
  const seen = new Map<string, string>();
  let skip = 0;
  for (let guard = 0; guard < Math.ceil(max / GHL_FORMS_PAGE) + 2; guard++) {
    const page = parseGhlFormsPage(await fetchPage(skip, GHL_FORMS_PAGE));
    let fresh = 0;
    for (const f of page.forms) {
      if (seen.has(f.id)) continue;
      if (seen.size >= max) return { forms: [...seen].map(([id, name]) => ({ id, name })), truncated: true };
      seen.set(f.id, f.name);
      fresh++;
    }
    skip += page.forms.length;
    if (page.forms.length < GHL_FORMS_PAGE || fresh === 0 || (page.total !== null && skip >= page.total)) break;
  }
  return { forms: [...seen].map(([id, name]) => ({ id, name })), truncated: false };
}

/** Formularios guardados en `detail.forms` de la conexión. */
export function formsOfDetail(detail: unknown): GhlForm[] {
  return parseGhlFormsPage({ forms: (detail as Record<string, unknown> | null)?.forms }).forms;
}

export const ROUTING_CONSUMER = /^[a-z][a-z0-9_-]{1,30}$/;
const ROUTE_KEY = /^[a-z]{1,12}$/;
const ROUTE_VALUE = /^[A-Za-z0-9_.:-]{1,64}$/;
export const MAX_FORM_ROUTES = 200;
export type FormRoute = Record<string, string | null>;
export type FormRouting = { version: number; updatedAt: string | null; updatedBy: string | null; routes: Record<string, FormRoute> };
export const EMPTY_ROUTING: FormRouting = { version: 0, updatedAt: null, updatedBy: null, routes: {} };

/** Lee el reparto de un consumidor de `detail.formRouting`, descartando lo que no tenga la forma esperada. */
export function readFormRouting(detail: unknown, consumer: string): FormRouting {
  const all = (detail as Record<string, unknown> | null)?.formRouting;
  const raw = all && typeof all === 'object' ? (all as Record<string, unknown>)[consumer] : null;
  if (!raw || typeof raw !== 'object') return { ...EMPTY_ROUTING, routes: {} };
  const r = raw as Record<string, unknown>;
  const routes: Record<string, FormRoute> = {};
  const src = r.routes && typeof r.routes === 'object' ? (r.routes as Record<string, unknown>) : {};
  for (const [formId, route] of Object.entries(src)) {
    if (!GHL_FORM_ID.test(formId) || !route || typeof route !== 'object') continue;
    const clean: FormRoute = {};
    for (const [k, v] of Object.entries(route as Record<string, unknown>)) if (ROUTE_KEY.test(k) && (v === null || (typeof v === 'string' && ROUTE_VALUE.test(v)))) clean[k] = v as string | null;
    routes[formId] = clean;
  }
  const version = Number(r.version);
  return { version: Number.isInteger(version) && version >= 0 ? version : 0, updatedAt: str(r.updatedAt, 40), updatedBy: str(r.updatedBy, 120), routes };
}

/**
 * Valida un reparto antes de guardarlo. Un formulario vale si es de la subcuenta (`allowed`) o si ya estaba en el reparto
 * guardado (`kept`: un formulario borrado en GoHighLevel puede seguir recibiendo envíos antiguos de la ventana solapada).
 */
export function cleanFormRoutes(routes: unknown, allowed: Set<string>, kept: Set<string>): { ok: true; routes: Record<string, FormRoute> } | { ok: false; error: string } {
  if (!routes || typeof routes !== 'object' || Array.isArray(routes)) return { ok: false, error: 'Reparto no válido.' };
  const entries = Object.entries(routes as Record<string, unknown>);
  if (entries.length > MAX_FORM_ROUTES) return { ok: false, error: `Como mucho ${MAX_FORM_ROUTES} formularios.` };
  const out: Record<string, FormRoute> = {};
  for (const [formId, route] of entries) {
    if (!GHL_FORM_ID.test(formId) || (!allowed.has(formId) && !kept.has(formId))) return { ok: false, error: 'Hay un formulario que no es de la subcuenta conectada.' };
    if (!route || typeof route !== 'object' || Array.isArray(route)) return { ok: false, error: 'Reparto no válido.' };
    const kv = Object.entries(route as Record<string, unknown>);
    if (kv.length > 6) return { ok: false, error: 'Reparto no válido.' };
    const clean: FormRoute = {};
    for (const [k, v] of kv) {
      if (!ROUTE_KEY.test(k) || !(v === null || (typeof v === 'string' && ROUTE_VALUE.test(v)))) return { ok: false, error: 'Reparto no válido.' };
      clean[k] = v as string | null;
    }
    out[formId] = clean;
  }
  return { ok: true, routes: out };
}

// --- Descarga de envíos por ventanas con punto de control (ADS-17-GHL, 17 dic 2026) -----------------------------------
// Antes, al llegar a 30 páginas con `nextPage` la descarga daba éxito y avanzaba `lastSyncAt`: los envíos de la página 31
// en adelante no se volvían a pedir nunca. Ahora una ventana [from, to] se FIJA al empezar y se recorre por tandas de
// páginas; al cortar se guarda un punto de control (`detail.leadsCursor`) y la siguiente pasada retoma la MISMA ventana
// (con una página de solape: si la API desplaza envíos, se repiten, nunca se saltan; la inserción es idempotente). Solo al
// terminar la ventana sin fallos de sumidero avanza `lastSyncAt`, y a la hora en que EMPEZÓ la ventana (los envíos llegados
// mientras tanto entran en la siguiente). El cursor va atado a la huella de la subcuenta: con otra subcuenta se descarta.

export const GHL_LEADS_PAGE_LIMIT = 100;
/** Páginas por pasada (lo que ya se pedía; ~3.000 envíos). */
export const GHL_LEADS_PAGES_PER_RUN = 30;
/** Tope de páginas de una misma ventana (60.000 envíos): más allá se marca «atascado» en vez de seguir sin fin. */
export const GHL_LEADS_MAX_PAGES = 600;
const DAY = 86_400_000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const FP = /^[a-f0-9]{8,64}$/;

export type GhlLeadsCursor = { v: 1; loc: string; from: string; to: string; page: number; startedAt: string; sinkFailed: boolean };
export type GhlLeadsSyncState = 'completo' | 'parcial' | 'incompleto' | 'atascado' | 'cancelado';

const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

/** Cursor guardado en `detail.leadsCursor` si es válido y de la misma subcuenta (`loc` = huella); si no, null. */
export function readLeadsCursor(detail: unknown, loc: string): GhlLeadsCursor | null {
  const raw = (detail as Record<string, unknown> | null)?.leadsCursor;
  if (!raw || typeof raw !== 'object' || !FP.test(loc)) return null;
  const r = raw as Record<string, unknown>;
  const page = Number(r.page);
  const started = typeof r.startedAt === 'string' ? Date.parse(r.startedAt) : NaN;
  if (r.v !== 1 || r.loc !== loc || typeof r.from !== 'string' || !YMD.test(r.from) || typeof r.to !== 'string' || !YMD.test(r.to) || r.from > r.to) return null;
  if (!Number.isInteger(page) || page < 2 || page > GHL_LEADS_MAX_PAGES + 1 || !Number.isFinite(started)) return null;
  return { v: 1, loc, from: r.from, to: r.to, page, startedAt: new Date(started).toISOString(), sinkFailed: r.sinkFailed === true };
}

export type GhlLeadsWindow = { from: string; to: string; startPage: number; startedAt: Date; sinkFailed: boolean; resumed: boolean };

/**
 * Ventana a recorrer en esta pasada. Con cursor válido, retoma su ventana (fechas fijas) una página antes de donde se quedó.
 * Sin cursor, una nueva: desde la última descarga completa − 2 días (o 35 días la primera) hasta mañana.
 */
export function planLeadsWindow(cursor: GhlLeadsCursor | null, lastSyncAt: Date | null, now: Date): GhlLeadsWindow {
  if (cursor) return { from: cursor.from, to: cursor.to, startPage: Math.max(1, cursor.page - 1), startedAt: new Date(cursor.startedAt), sinkFailed: cursor.sinkFailed, resumed: true };
  const from = lastSyncAt && lastSyncAt.getTime() <= now.getTime() ? new Date(lastSyncAt.getTime() - 2 * DAY) : new Date(now.getTime() - 35 * DAY);
  return { from: ymdOf(from), to: ymdOf(new Date(now.getTime() + DAY)), startPage: 1, startedAt: now, sinkFailed: false, resumed: false };
}

export type GhlLeadsStep = { kind: 'next'; page: number } | { kind: 'done' } | { kind: 'checkpoint'; page: number } | { kind: 'stuck'; reason: string };

/** `nextPage` que indica que no hay más páginas. */
const noMorePages = (nextPage: unknown) => nextPage === null || nextPage === undefined || nextPage === false || nextPage === 0;

/**
 * Qué hacer tras leer la página `page` (la `pagesThisRun`-ésima de esta pasada). No se fía del número de `nextPage` más
 * allá de comprobar que avanza: siempre pide `page + 1`. Solo termina cuando la API dice que no hay más (ADS-17-CURSOR):
 * una página vacía con `nextPage` que sigue es incoherente y se marca atascada (no se da la ventana por cerrada).
 */
export function nextLeadsStep(page: number, pagesThisRun: number, received: number, nextPage: unknown, perRun = GHL_LEADS_PAGES_PER_RUN, maxPages = GHL_LEADS_MAX_PAGES): GhlLeadsStep {
  if (noMorePages(nextPage)) return { kind: 'done' };
  if (!(received > 0)) return { kind: 'stuck', reason: 'GoHighLevel devolvió una página vacía pero indica que hay más.' };
  const n = Number(nextPage);
  if (Number.isFinite(n) && n <= page) return { kind: 'stuck', reason: 'GoHighLevel devolvió una página siguiente que no avanza.' };
  if (page >= maxPages) return { kind: 'stuck', reason: `La ventana de descarga supera ${maxPages} páginas.` };
  if (pagesThisRun >= perRun) return { kind: 'checkpoint', page: page + 1 };
  return { kind: 'next', page: page + 1 };
}

export type GhlLeadsPage = { ok: true; submissions: unknown[]; nextPage: number | null; total: number | null } | { ok: false; reason: string };

/**
 * Valida una respuesta 200 de /forms/submissions ANTES de guardar nada (ADS-17-CURSOR). Una respuesta inesperada no se
 * trata como «vacía»: devuelve `ok: false` y la descarga falla cerrada (sin cerrar la ventana ni avanzar `lastSyncAt`).
 * - Debe ser un objeto con la lista `submissions` (array) y, como mucho, `limit` envíos.
 * - `meta`, si llega, debe ser un objeto. Una página llena sin `meta`, o con `meta` sin `nextPage` ni
 *   `total` entero (p. ej. `{}`), es ambigua (puede haber más) y se rechaza.
 * - `meta.nextPage`: nulo/0/false = no hay más; si no, un entero positivo (número o texto numérico). Que avance y que la
 *   página no venga vacía lo comprueba nextLeadsStep (atascada, con el cursor guardado).
 * - `meta.total` mayor que lo leído cuando la respuesta dice que no hay más: incoherente, se rechaza.
 * Sin verificar con una cuenta real: que `meta.total` cuente los envíos de la ventana pedida (se valida solo si es entero).
 * Los motivos no llevan datos de la respuesta (ni ids, ni contactos, ni el token).
 */
export function readLeadsPage(raw: unknown, page: number, limit = GHL_LEADS_PAGE_LIMIT): GhlLeadsPage {
  const bad = (reason: string): GhlLeadsPage => ({ ok: false, reason });
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1) return bad('Página o tamaño de página no válidos.');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('La respuesta no es un objeto.');
  const body = raw as Record<string, unknown>;
  if (!Array.isArray(body.submissions)) return bad('La respuesta no trae la lista de envíos.');
  const submissions = body.submissions;
  if (submissions.length > limit) return bad('La página trae más envíos de los pedidos.');
  const hasMeta = body.meta !== undefined && body.meta !== null;
  if (hasMeta && (typeof body.meta !== 'object' || Array.isArray(body.meta))) return bad('La paginación de la respuesta no es válida.');
  const meta = (hasMeta ? body.meta : {}) as Record<string, unknown>;
  const t = meta.total;
  const total = typeof t === 'number' && Number.isInteger(t) && t >= 0 ? t : null;
  // Página llena sin `nextPage` explícito (falta la clave) ni `total` válido: igual que sin meta, no se sabe si hay más
  // (ADS-17-CURSOR). Con `meta: {}` o un total no entero no se da la ventana por terminada ni avanza el cursor.
  if (submissions.length >= limit && meta.nextPage === undefined && total === null) return bad('Página llena sin datos de paginación: no se sabe si hay más.');
  let nextPage: number | null = null;
  if (!noMorePages(meta.nextPage)) {
    const np = meta.nextPage;
    const n = typeof np === 'number' ? np : typeof np === 'string' && /^\d{1,6}$/.test(np.trim()) ? Number(np.trim()) : NaN;
    if (!Number.isInteger(n) || n < 1) return bad('La página siguiente no es un número válido.');
    // Una página siguiente que no avanza, o una página vacía que dice que hay más, las marca nextLeadsStep como atascadas.
    nextPage = n;
  }
  if (nextPage === null && total !== null && (page - 1) * limit + submissions.length < total) return bad('La respuesta termina antes de llegar al total que indica.');
  return { ok: true, submissions, nextPage, total };
}

export function makeLeadsCursor(loc: string, w: GhlLeadsWindow, page: number, sinkFailed: boolean): GhlLeadsCursor {
  return { v: 1, loc, from: w.from, to: w.to, page, startedAt: w.startedAt.toISOString(), sinkFailed };
}

/** Mensaje para la ficha según el resultado (sin datos del cliente ni de la subcuenta). null = sin aviso. */
export function leadsSyncMessage(state: GhlLeadsSyncState, reason?: string): string | null {
  if (state === 'parcial') return 'Descarga de leads a medias: la siguiente pasada retoma donde se quedó.';
  if (state === 'incompleto') return 'Un consumidor de leads falló: la siguiente descarga vuelve a pasar los mismos envíos.';
  if (state === 'atascado') return `La descarga de leads no avanza: ${reason ?? 'revisa la conexión.'}`.slice(0, 300);
  return null;
}

/** Lee un envío de /forms/submissions. Devuelve null si no tiene id o fecha. */
export function parseGhlSubmission(raw: unknown): ParsedLead | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id, 100);
  const at = str(r.createdAt, 40);
  const when = at ? new Date(at) : null;
  if (!id || !when || Number.isNaN(when.getTime())) return null;
  const others = (r.others && typeof r.others === 'object' ? r.others : {}) as Record<string, unknown>;
  const ev = (others.eventData && typeof others.eventData === 'object' ? others.eventData : {}) as Record<string, unknown>;
  const page = (ev.page && typeof ev.page === 'object' ? ev.page : {}) as Record<string, unknown>;
  const params = (ev.url_params && typeof ev.url_params === 'object' ? ev.url_params : {}) as Record<string, unknown>;
  const utm: Record<string, string> = {};
  for (const k of UTM_KEYS) {
    const v = str(params[k], 120);
    if (v) utm[k] = v;
  }
  let paidClick = ['gclid', 'gbraid', 'wbraid', 'msclkid', 'fbclid'].some((k) => str(params[k]));
  const rawUrl = str(page.url, 2000);
  if (rawUrl && /[?&](gclid|gbraid|wbraid|msclkid)=/i.test(rawUrl)) paidClick = true;
  // 29 nov 2026: también los campos ocultos que rellena el script de captura de Ads (others.gclid…).
  const click = leadClickData(raw);
  if (click.gclid || click.gbraid || click.wbraid || click.msclkid) paidClick = true;
  const hasGclid = Boolean(str(params.gclid) || (rawUrl && /[?&](gclid|gbraid|wbraid)=/i.test(rawUrl)) || click.gclid || click.gbraid || click.wbraid);
  return {
    externalId: id,
    contactRef: str(r.contactId, 100),
    formId: str(r.formId, 100) ?? str(others.formId, 100),
    submittedAt: when,
    pageUrl: cleanUrl(rawUrl),
    referrer: cleanUrl(ev.referrer) ?? null,
    channel: leadChannel(str(ev.source, 60), utm, paidClick),
    utm,
    hasGclid
  };
}
