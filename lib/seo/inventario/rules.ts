// SEO v2 · mapa de contenidos: reglas PURAS (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md §3 D1 y D9, §5). Sin base de datos ni IA.
//   1. Cada página: tipo (transaccional, artículo, otra) con sus motivos, intención, servicio y fecha de publicación.
//   2. Papel: servicio, pilar (el artículo más amplio de su tema), satélite (apunta a su pilar o a su servicio) o suelta.
//   3. Páginas que se pisan: solo se comparan pares con búsquedas o palabras de tema en común.
//   4. Enlaces que faltan entre pilar, satélites y servicios, sin repetir el mismo texto hacia destinos distintos.
//   5. Propuestas de artículos (nuevo, actualizar, fusionar), nunca de algo ya cubierto, con brief o ya propuesto.
// Las páginas se identifican por su `urlHash`; lo que corrigió una persona llega en `fixed` y no se recalcula.
import type { SeoEvidence, SeoOverlapSignals } from '@/lib/db/schema';
import { hamming } from '@/lib/core/crawl-extract';
import { contentDecay, type DecayRow } from '@/lib/seo/contenido/rules';
import { keywordKey, urlType } from '@/lib/seo/demanda/rules';
import { esDeTramite } from '@/lib/seo/inventario/tramite';
import { isBrandQuery, normText } from '@/lib/seo/expediente/rules';
import { cannibalization, lexicalGroups, nombraServicio, tokens, topicValue, type QueryStat, type ValueContext, type WeekRow } from '@/lib/seo/mapa/rules';
import { jsonldNodes } from '@/lib/seo/salud/audit-rules';
import { isGenericAnchor } from '@/lib/seo/salud/audit-rules-tecnico';

export type PageType = 'transaccional' | 'articulo' | 'otra';
export type Intent = 'local' | 'transaccional' | 'informacional' | 'mixta';
export type Role = 'servicio' | 'pilar' | 'satelite' | 'suelta';
export const PAGE_TYPES: PageType[] = ['transaccional', 'articulo', 'otra'];
export const INTENTS: Intent[] = ['transaccional', 'informacional', 'local', 'mixta'];
export const ROLES: Role[] = ['servicio', 'pilar', 'satelite', 'suelta'];

/** `recent`: impresiones de los últimos 28 días (para saber si dos páginas siguen compartiendo la búsqueda). */
export type PageQuery = { query: string; clicks: number; impressions: number; position: number | null; recent?: number };
export type Fixed = { pageType?: PageType; intent?: Intent | null; role?: Role; parentHash?: string | null };
export type RawPage = {
  url: string;
  urlHash: string;
  title: string | null;
  h1: string | null;
  headings: string[];
  words: number | null;
  simhash: string | null;
  schemaTypes: string[];
  jsonld: unknown;
  isHome: boolean;
  indexable: boolean;
  /** Páginas que la enlazan desde el contenido (sin contar menús); null si no hay rastreo. */
  inlinks: number | null;
  clicks: number | null;
  queries: PageQuery[];
  fixed?: Fixed;
};
export type Page = RawPage & {
  pageType: PageType;
  intent: Intent | null;
  service: string | null;
  mainQuery: string | null;
  reasons: string[];
  /** Aviso legal, contacto, listados…: ni se comparan ni se enlazan. */
  utility: boolean;
  role: Role;
  parentHash: string | null;
  /** Es una de varias páginas iguales que solo cambian de población («… en Gavà», «… en Sitges»). */
  lugar?: string | null;
  /** De esa serie, la de la zona principal del cliente. */
  principal?: boolean;
};

// --- Direcciones y textos ----------------------------------------------------------------------------------------------

/** Clave de una dirección: sin protocolo, «www.», ancla, parámetros de campaña ni «/» final. */
export function urlKey(u: string): string {
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|gclid|fbclid|srsltid)/i.test(k)) x.searchParams.delete(k);
    return `${x.hostname.toLowerCase().replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '') || '/'}${x.searchParams.size ? `?${x.searchParams}` : ''}`;
  } catch {
    return u.trim().replace(/[#].*$/, '').replace(/\/+$/, '');
  }
}

/** Título sin el nombre de la web («Implantes dentales | Clínica Norte» → «Implantes dentales»). */
export function cleanTitle(p: { title: string | null; h1: string | null }): string {
  const t = (p.title ?? '').split(/\s+[|·–—-]\s+/)[0].trim();
  return t.length >= 4 ? t : (p.h1?.trim() || t);
}
const subjectOf = (p: { title: string | null; h1: string | null }) => [cleanTitle(p), p.h1 ?? ''].join(' ').trim();
/** De las propiedades del alcance, una sola (sumar varias contaría dos veces): la de la web, mejor si es de dominio. */
export function pickProperty<T extends { siteUrl: string; kind: string; status: string; lastDate: string | null }>(props: T[], web: string | null): T | null {
  const hostOf = (u: string) => urlKey(u).split('/')[0];
  const site = web ? hostOf(web) : null;
  const fits = (p: T) => {
    const h = p.kind === 'dominio' ? p.siteUrl.replace(/^sc-domain:/, '').toLowerCase() : hostOf(p.siteUrl);
    return !site || h === site || (p.kind === 'dominio' && site.endsWith(`.${h}`));
  };
  return props.filter((p) => p.lastDate && p.status !== 'inactiva' && fits(p)).sort((a, b) => Number(b.kind === 'dominio') - Number(a.kind === 'dominio') || b.lastDate!.localeCompare(a.lastDate!))[0] ?? null;
}
const jaccard = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n / (a.size + b.size - n);
};
const pct = (x: number) => Math.round(x * 100);

const UTILITY =
  /\/(aviso-legal|avis-legal|legal|privacidad|privacy|politica[\w-]*|cookies?|galetes|terminos[\w-]*|condiciones[\w-]*|contacto|contacta[\w-]*|contact|gracias|thank-you|carrito|cart|checkout|mi-cuenta|my-account|login|acceso|wp-[\w-]+|search|buscar|mapa-web|sitemap|trabaja-con-nosotros|sobre-nosotros|quienes-somos|equipo)(\/|$|\.)/i;
const LISTING = /\/(tag|etiqueta|category|categoria|author|autor|page)\/|^\/(19|20)\d\d(\/\d\d?){0,2}\/?$|\/(blog|noticias|news|articulos|actualidad)\/?$/i;
/** Legal, carrito, contacto, etiquetas o paginación: no pasa nada si Google no la guarda. */
export const esDeApoyo = (url: string): boolean => {
  const path = urlKey(url).replace(/^[^/]*/, '');
  return UTILITY.test(path) || LISTING.test(path) || esDeTramite(url);
};
const COMMERCIAL_PATH = /\/(servicios?|serveis|productos?|producto|tienda|shop|tratamientos?|soluciones)\//i;
const TIENDA = /\/(product-category|categoria-producto|categoria-producte|producte-categoria|categorie-produit|product-cat|productos?|productes?|tienda|shop|store|botiga|coleccion(es)?|collections?)\//i;
const ARTICLE_SCHEMA = /^(Article|BlogPosting|NewsArticle|TechArticle|HowTo)$/;
const SALE_SCHEMA = /^(Service|Product|Offer|ProductGroup|MedicalProcedure|Course)$/;

// --- Intención y tipo ----------------------------------------------------------------------------------------------------

const INFO = /^(que|como|cuando|cuanto|cuanta|cuantos|cuantas|por que|porque|donde|cual|cuales|quien|com|quant)\b|\b(guia|consejos|ideas|tipos|diferencias?|significado|ejemplos|ventajas|inconvenientes|sintomas|causas|dura|vs|versus)\b/;
const SALE = /\b(comprar|contratar|presupuestos?|empresas?|tienda|ofertas?|barat[oa]s?|cita|servicios?|profesional(es)?|precios?|tarifas?|clinicas?|reparacion|instalacion|urgente)\b/;
/** Intención de una búsqueda por sus palabras; null si no dicen nada. */
export function queryIntent(query: string): Intent | null {
  const q = normText(query);
  if (/\bcerca( de mi)?$|\bcerca de\b/.test(q)) return 'local';
  if (INFO.test(q)) return 'informacional';
  return SALE.test(q) ? 'transaccional' : null;
}

/** Intención dominante de las búsquedas de una página (60 % de las impresiones que dicen algo). */
export function pageIntent(queries: PageQuery[], known: (query: string) => string | null | undefined = () => null): Intent | null {
  const by = new Map<Intent, number>();
  let total = 0;
  for (const q of queries) {
    const k = known(q.query);
    const i = (k && (INTENTS as string[]).includes(k) ? (k as Intent) : null) ?? queryIntent(q.query);
    if (!i || i === 'mixta') continue;
    by.set(i, (by.get(i) ?? 0) + q.impressions);
    total += q.impressions;
  }
  if (!total) return null;
  const [top, n] = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
  return n / total >= 0.6 ? top : 'mixta';
}

const typesOf = (jsonld: unknown, types: string[]) => {
  const own = jsonldNodes(jsonld).flatMap((n) => (Array.isArray(n['@type']) ? (n['@type'] as unknown[]).map(String) : [String(n['@type'])]));
  return [...new Set([...own, ...types])];
};
const lastSlug = (u: string) => urlKey(u).split('?')[0].split('/').pop() ?? '';

export type ClassifyContext = { value: ValueContext; brand: string[]; /** La web vende: sus listados pueden ser categorías de la tienda sin «categoria-producto» en la dirección. */ tienda?: boolean; intentOf?: (query: string) => string | null | undefined };

/** Tipo, intención, servicio y búsqueda principal de una página, con motivos que se pueden leer. */
export function classifyPage(p: RawPage, ctx: ClassifyContext): Omit<Page, 'role' | 'parentHash'> {
  const own = p.queries.filter((q) => !(ctx.brand.length && isBrandQuery(q.query, ctx.brand))).sort((a, b) => b.impressions - a.impressions);
  const mainQuery = own[0]?.query ?? null;
  const subject = subjectOf(p) || decodeSlug(p.url);
  // Mismo criterio que el mapa de palabras: el servicio que mejor encaja con el título y las búsquedas.
  const service = p.isHome ? null : topicValue({ name: subject, queries: own.slice(0, 10) as unknown as QueryStat[], metrics: {} as never }, { services: ctx.value.services, avoid: [], prefer: [] }).servicio;
  const queries = pageIntent(own, ctx.intentOf);
  const base = { ...p, mainQuery, service };
  const done = (pageType: PageType, reasons: string[], utility = false) => {
    const type = p.fixed?.pageType ?? pageType;
    const natural: Intent | null = queries ?? (type === 'articulo' ? 'informacional' : type === 'transaccional' ? 'transaccional' : null);
    return {
      ...base,
      pageType: type,
      intent: p.fixed && 'intent' in p.fixed ? (p.fixed.intent ?? null) : utility ? null : natural,
      reasons: p.fixed?.pageType && p.fixed.pageType !== pageType ? ['Tipo elegido por una persona', ...reasons] : reasons,
      utility: utility && !p.fixed?.pageType
    };
  };
  if (p.isHome) return done('otra', ['Es la portada']);
  const path = urlKey(p.url).replace(/^[^/]*/, '');
  if (UTILITY.test(path)) return done('otra', ['Página de apoyo: legal, contacto o empresa'], true);
  if (LISTING.test(path)) return done('otra', ['Es un listado de páginas'], true);

  const types = typesOf(p.jsonld, p.schemaTypes);
  // La categoría de una revista («/nutricion/») no es un artículo: no tiene texto donde poner un enlace. Las de una tienda sí son páginas de venta.
  if (!ctx.tienda && types.includes('CollectionPage') && !service && !types.some((t) => ARTICLE_SCHEMA.test(t) || SALE_SCHEMA.test(t)) && !TIENDA.test(path) && queries !== 'transaccional' && queries !== 'local') return done('otra', ['Es un listado de artículos'], true);
  const art: [number, string][] = [];
  const sale: [number, string][] = [];
  if (types.some((t) => ARTICLE_SCHEMA.test(t))) art.push([3, 'Sus datos estructurados dicen que es un artículo']);
  if (types.some((t) => SALE_SCHEMA.test(t))) sale.push([3, 'Sus datos estructurados dicen que es un servicio o producto']);
  // Una dirección larga por sí sola dice poco: muchas páginas de servicio también la tienen.
  // Estar en el blog es una elección de la web: «Precio de los implantes» allí es un artículo aunque lo busque quien va a contratar.
  if (/\/(blog|noticias|news|guias?|consejos)\//.test(path)) art.push([5, 'Su dirección es de blog o guía']);
  else if (urlType(p.url) === 'articulo') art.push(lastSlug(p.url).length < 40 ? [3, 'Su dirección es de blog o guía'] : [1, 'Dirección larga, como la de un artículo']);
  if (COMMERCIAL_PATH.test(path)) sale.push([3, 'Está en una sección comercial']);
  if (queryIntent(cleanTitle(p)) === 'informacional') art.push([2, 'El título responde a una duda']);
  if (publishedOn(p.jsonld)) art.push([1, 'Tiene fecha de publicación']);
  if (service) sale.push([2, `Trata de un servicio confirmado: ${service}`]);
  if (queries === 'informacional') art.push([2, 'La buscan para informarse']);
  if (queries === 'transaccional' || queries === 'local') sale.push([2, 'La buscan para contratar']);
  const sum = (x: [number, string][]) => x.reduce((s, [n]) => s + n, 0);
  const [a, s] = [sum(art), sum(sale)];
  if (Math.max(a, s) < 2) return done('otra', ['Sin señales claras de artículo ni de servicio']);
  const isArticle = a > s || (a === s && art.some(([n]) => n >= 3));
  return done(isArticle ? 'articulo' : 'transaccional', (isArticle ? art : sale).sort((x, y) => y[0] - x[0]).map(([, r]) => r));
}
const decodeSlug = (u: string) => lastSlug(u).replace(/[-_]+/g, ' ').replace(/\.\w+$/, '');

/** Fecha de publicación de los datos estructurados (AAAA-MM-DD), si es creíble. */
export function publishedOn(jsonld: unknown, today = new Date().toISOString().slice(0, 10)): string | null {
  const dates: { d: string; article: boolean }[] = [];
  for (const n of jsonldNodes(jsonld)) {
    const m = typeof n.datePublished === 'string' ? /^(\d{4}-\d{2}-\d{2})(?!\d)/.exec(n.datePublished.trim()) : null;
    if (!m || m[1] < '1995-01-01' || m[1] > today) continue;
    const t = new Date(`${m[1]}T00:00:00Z`);
    if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== m[1]) continue; // 2026-02-31
    const type = Array.isArray(n['@type']) ? n['@type'].map(String) : [String(n['@type'])];
    dates.push({ d: m[1], article: type.some((x) => ARTICLE_SCHEMA.test(x)) });
  }
  return (dates.find((x) => x.article) ?? dates[0])?.d ?? null;
}

// --- Papel y padre --------------------------------------------------------------------------------------------------------

const GUIDE = /\b(guia|todo sobre|todo lo que|completa|manual|tota|que es)\b/;
/** Amplitud de un artículo dentro de su tema: guía, título sin matices, más texto, más búsquedas y más enlaces. */
function breadth(p: Page, group: Page[], topic: Set<string>): number {
  const subject = normText(cleanTitle(p));
  const extra = [...tokens(cleanTitle(p))].filter((t) => !topic.has(t) && !/^(guia|todo|sobre|completa|manual|que)$/.test(t)).length;
  const others = group.filter((x) => x !== p);
  const max = (f: (x: Page) => number) => Math.max(0, ...others.map(f));
  return (
    (GUIDE.test(subject) ? 3 : 0) +
    (topic.size && extra === 0 ? 2 : topic.size && extra === 1 ? 1 : 0) +
    ((p.words ?? 0) > 1.3 * max((x) => x.words ?? 0) && (p.words ?? 0) >= 600 ? 1 : 0) +
    (p.queries.length > max((x) => x.queries.length) ? 1 : 0) +
    ((p.inlinks ?? 0) >= 2 && (p.inlinks ?? 0) > max((x) => x.inlinks ?? 0) ? 1 : 0)
  );
}
const MIN_BREADTH = 3;
/** Palabras del titular que no estrechan el tema: «Reforma integral de oficina: guía práctica» habla de todo él. */
const NEUTRAS = tokens('guia manual completa completo practica practico integral todo sobre tipos modelos catalogo empresa que es son');
/**
 * ¿El titular (el primer trozo que lo nombra, cortando por «:») habla del servicio y de nada más? «Permisos para reformar una oficina: guía» o «Escalera de
 * caracol: guía» hablan de una parte: si fueran el pilar, todos los artículos enlazarían con ella.
 */
function titularDe(service: string, titulo: string, zonas: string[]): boolean {
  // «Guía completa: permisos para reformar una oficina»: manda el trozo que nombra el servicio.
  const head = titulo.split(/[:?]/).find((x) => nombraServicio(service, x) > 0) ?? titulo;
  const lugar = lugarDe(head, [service]);
  const deMas = [...tokens(head)].filter((t) => nombraServicio(t, service) === 0 && !NEUTRAS.has(t) && !(lugar && tokens(lugar).has(t)) && !zonas.some((z) => tokens(z).has(t)));
  return deMas.length === 0;
}

const MIN_SERIE = 3;
/** «Escaleras en Madera» o «Cursos en Inglés» acaban en mayúscula y no son una población. */
const NO_LUGAR = new Set(tokens('madera hierro cristal vidrio acero inox inoxidable aluminio metal forja piedra marmol granito cuarzo silestone dekton porcelanico ceramica gres microcemento cemento hormigon ladrillo corcho pladur yeso resina epoxi vinilo parquet tarima laminado roble pino haya nogal bambu pvc mdf dm cuero piel tela seda lana algodon oro plata cobre laton blanco negro gris rojo azul verde ingles frances aleman italiano chino catalan casa linea online internet wordpress shopify prestashop google'));
/** «Reformas de oficinas en Castelldefels» → «Castelldefels». Nulo si no acaba en un nombre propio o si es de lo que se vende. */
export function lugarDe(titulo: string, servicios: string[]): string | null {
  const m = /^.{3,}\s(?:en|a)\s+((?:l['’]|(?:el|la|les|los|las)\s)?\p{Lu}[\p{L}'’·-]*(?:\s(?:de|del|dels|la|les|los|i|y|d['’])?\s?\p{Lu}[\p{L}'’·-]*){0,4})(?=$|[\s,.:;(])/u.exec(titulo);
  if (!m) return null;
  const venta = new Set(servicios.flatMap((s) => [...tokens(s)]));
  return [...tokens(m[1])].some((t) => venta.has(t) || NO_LUGAR.has(t)) ? null : m[1].trim();
}
/** Páginas de una serie por poblaciones: tres o más del mismo servicio con un lugar distinto cada una. */
function marcaSeries(pages: Page[], servicios: string[], zonas: string[]): void {
  const by = new Map<string, { p: Page; lugar: string }[]>();
  for (const p of pages) {
    if (p.pageType !== 'transaccional' || !p.indexable || !p.service) continue;
    const lugar = lugarDe(cleanTitle(p), servicios) ?? lugarDe(p.h1 ?? '', servicios);
    if (lugar) by.set(p.service, [...(by.get(p.service) ?? []), { p, lugar }]);
  }
  for (const serie of by.values()) {
    if (new Set(serie.map((x) => normText(x.lugar))).size < MIN_SERIE) continue;
    for (const x of serie) x.p.lugar = x.lugar;
    // La zona se escribe por orden de importancia: manda la primera que tenga página.
    const main = zonas.map((z) => serie.filter((x) => normText(z).includes(normText(x.lugar))).sort((a, b) => (b.p.clicks ?? 0) - (a.p.clicks ?? 0))[0]).find(Boolean);
    if (main) main.p.principal = true;
  }
}
/** Fichas de obras hechas, también en «/casos-de-exito-de-oficinas/». Lo demás, el segmento entero: «/proyectos-de-actividad» es un servicio. */
export const CASO = /\/(casos?-(de-)?exito[^/]*|proyectos?|portfolio|portafolio|trabajos-realizados|obras-realizadas)(\/|$)/i;

/**
 * La página que representa un servicio: la que mejor lo nombra y, a igualdad, la de más clics. Una de una serie por poblaciones
 * no representa al servicio entero: antes va la general, luego la portada si lo nombra y, si no, la de la zona principal.
 */
export function servicePageOf(service: string, pages: Page[]): Page | null {
  const s = tokens(service);
  const best = (l: Page[]) => l.sort((a, b) => jaccard(tokens(cleanTitle(b)), s) - jaccard(tokens(cleanTitle(a)), s) || (b.clicks ?? 0) - (a.clicks ?? 0) || a.urlHash.localeCompare(b.urlHash))[0] ?? null;
  const mine = pages.filter((p) => p.pageType === 'transaccional' && p.service === service && p.indexable);
  const general = mine.filter((p) => !p.lugar && !CASO.test(p.url));
  return (
    best(general.filter((p) => nombraServicio(service, subjectOf(p)) === 1)) ??
    pages.find((p) => p.isHome && p.indexable && p.role === 'servicio' && p.service === service) ??
    best(general) ??
    mine.find((p) => p.principal) ??
    null
  );
}

export type RoleContext = { servicios?: string[]; zonas?: string[]; /** Páginas que sobran: ni pilar, ni satélite. */ fuera?: ReadonlySet<string> };
/** Reparte papeles. El pilar tiene que ganárselo: si ningún artículo es amplio, los satélites apuntan al servicio. */
export function assignRoles(list: Omit<Page, 'role' | 'parentHash'>[], ctx: RoleContext = {}): Page[] {
  const pages: Page[] = list.map((p) => ({ ...p, role: p.pageType === 'transaccional' ? 'servicio' : 'suelta', parentHash: null }));
  const byHash = new Map(pages.map((p) => [p.urlHash, p]));
  for (const p of pages) if (p.fixed?.role) p.role = p.fixed.role;
  marcaSeries(pages, ctx.servicios ?? [], ctx.zonas ?? []);
  // Con una serie por poblaciones y sin página general, la portada puede ser la del servicio, si su título lo nombra entero.
  const home = pages.find((p) => p.isHome && p.indexable && p.pageType === 'otra' && !p.fixed?.role);
  const sinGeneral = home && [...new Set([...(ctx.servicios ?? []), ...pages.flatMap((p) => (p.lugar && p.service ? [p.service] : []))])].find((s) => pages.some((p) => p.lugar && p.service === s) && nombraServicio(s, cleanTitle(home)) === 1 && !pages.some((p) => p.pageType === 'transaccional' && p.service === s && p.indexable && !p.lugar && !CASO.test(p.url) && nombraServicio(s, subjectOf(p)) === 1));
  if (home && sinGeneral) {
    home.role = 'servicio';
    home.service = sinGeneral;
    home.reasons = [...home.reasons, `Hace de página de «${sinGeneral}»: las demás son una por población`];
  }
  const articles = pages.filter((p) => p.pageType === 'articulo' && p.indexable && !ctx.fuera?.has(p.urlHash));
  // Palabras que solo tiene un servicio: «implantes» lo nombra sola; «reformas», que está en varios, no.
  const veces = new Map<string, number>();
  for (const s of new Set([...(ctx.servicios ?? []), ...articles.flatMap((p) => p.service ?? [])])) for (const t of tokens(s)) veces.set(t, (veces.get(t) ?? 0) + 1);
  const loNombra = (service: string, titulo: string) => {
    const parte = nombraServicio(service, titulo);
    const hay = tokens(titulo);
    return parte > 0.5 || (parte === 0.5 && [...tokens(service)].some((t) => hay.has(t) && veces.get(t) === 1 && !TRADE.includes(t)));
  };
  // «Seguridad en naves» no nombra «reformas de oficinas»: si la web tiene una página de naves, es de esa.
  const deZona = new Set((ctx.zonas ?? []).flatMap((z) => [...tokens(z)]));
  // «Reforma», «integral» o una población no dicen de qué trata.
  const propia = (t: string) => !TRADE.includes(t) && !NEUTRAS.has(t) && !t.startsWith('reform');
  const comerciales = pages.filter((p) => p.pageType === 'transaccional' && p.indexable && !CASO.test(p.url)).map((q) => {
    const titulo = cleanTitle(q);
    const lugar = tokens(lugarDe(titulo, ctx.servicios ?? []) ?? '');
    const todas = tokens(titulo);
    return { q, todas, suyas: [...todas].filter((t) => !deZona.has(t) && !lugar.has(t)) };
  }).filter((x) => x.suyas.some(propia));
  // La de la ciudad principal habla del servicio entero; las demás de la serie dicen de qué va, pero no reciben los enlaces.
  const inicio = pages.find((p) => p.isHome);
  const sedes = [inicio && lugarDe(cleanTitle(inicio), ctx.servicios ?? []), ctx.zonas?.[0]].flatMap((x) => (x ? [normText(x)] : []));
  const generales = comerciales.filter((x) => !x.q.lugar || sedes.includes(normText(x.q.lugar)));
  /** `n`: las palabras de esa página que nombra el artículo. */
  const general = (x: (typeof comerciales)[number] & { n: string[] }) =>
    generales.some((g) => g.q === x.q)
      ? x
      : generales
          .map((g) => ({ g, n: x.n.filter((t) => propia(t) && g.suyas.includes(t)).length }))
          .filter((y) => y.n > 0)
          .sort((a, b) => b.n - a.n || (b.g.q.clicks ?? 0) - (a.g.q.clicks ?? 0) || a.g.q.urlHash.localeCompare(b.g.q.urlHash))[0]?.g;
  const deOtra = new Map<string, Page>();
  for (const p of articles) {
    if (p.fixed?.role || (p.fixed && 'parentHash' in p.fixed)) continue;
    const titulo = cleanTitle(p);
    // Le basta con nombrar algo propio del servicio para quedarse en él.
    if (p.service && [...tokens(p.service)].some((t) => propia(t) && nombraServicio(t, titulo) === 1)) continue;
    const mias = tokens(titulo);
    const mejor = comerciales
      .map((x) => ({ ...x, n: x.suyas.filter((t) => nombraServicio(t, titulo) === 1) }))
      .filter((x) => x.n.length >= 2 && x.n.some(propia))
      .sort((a, b) => b.n.length - a.n.length || jaccard(b.todas, mias) - jaccard(a.todas, mias) || (b.q.clicks ?? 0) - (a.q.clicks ?? 0) || a.q.urlHash.localeCompare(b.q.urlHash))[0];
    const destino = mejor && general(mejor);
    if (destino) deOtra.set(p.urlHash, destino.q);
  }
  const groups: { service: string | null; members: Page[] }[] = [];
  for (const service of [...new Set(articles.map((p) => p.service).filter((x): x is string => Boolean(x)))]) groups.push({ service, members: articles.filter((p) => p.service === service && !deOtra.has(p.urlHash)) });
  // Sin servicio: temas por palabras en común.
  const loose = articles.filter((p) => !p.service && !deOtra.has(p.urlHash));
  const bySubject = new Map<string, Page[]>();
  for (const p of loose) bySubject.set(cleanTitle(p) || p.url, [...(bySubject.get(cleanTitle(p) || p.url) ?? []), p]);
  for (const g of lexicalGroups([...bySubject.keys()], 0.34)) groups.push({ service: null, members: g.flatMap((s) => bySubject.get(s) ?? []) });

  for (const g of groups) {
    const servicePage = g.service ? servicePageOf(g.service, pages) : null;
    const count = new Map<string, number>();
    for (const p of g.members) for (const t of tokens(cleanTitle(p))) count.set(t, (count.get(t) ?? 0) + 1);
    const topic = g.service ? tokens(g.service) : new Set([...count].filter(([, n]) => n >= 2 && n >= g.members.length / 2).map(([t]) => t));
    const chosen = g.members.filter((p) => p.fixed?.role === 'pilar');
    const best = g.members
      // Compartir una palabra no basta: una guía de naves no es el pilar de «reformas de oficinas».
      .filter((p) => !p.fixed?.role && (!g.service || (loNombra(g.service, cleanTitle(p)) && titularDe(g.service, cleanTitle(p), ctx.zonas ?? []))))
      // Con un servicio, llegar aquí ya es hablar de todo él.
      .map((p) => ({ p, b: breadth(p, g.members, topic) + (g.service ? MIN_BREADTH : 0) }))
      .sort((a, b) => b.b - a.b || (b.p.clicks ?? 0) - (a.p.clicks ?? 0) || a.p.urlHash.localeCompare(b.p.urlHash))[0];
    const pillar = chosen[0] ?? (best && best.b >= MIN_BREADTH && (g.members.length > 1 || servicePage) ? best.p : null);
    if (pillar && !pillar.fixed?.role) pillar.role = 'pilar';
    for (const p of g.members) {
      if (p.role === 'pilar') p.parentHash = servicePage?.urlHash ?? null;
      else if (p.role === 'satelite' || (!p.fixed?.role && (pillar || servicePage))) {
        p.role = 'satelite';
        p.parentHash = pillar?.urlHash ?? servicePage?.urlHash ?? null;
      }
    }
  }
  for (const [h, q] of deOtra) Object.assign(byHash.get(h)!, { role: 'satelite', parentHash: q.urlHash });
  // Lo que eligió una persona manda; un padre que ya no existe o que no puede serlo se ignora.
  for (const p of pages) {
    const f = p.fixed;
    if (f && 'parentHash' in f) p.parentHash = f.parentHash ?? null;
  }
  for (const p of pages) {
    const parent = p.parentHash ? byHash.get(p.parentHash) : null;
    if (p.role === 'servicio' || p.role === 'suelta' || !parent || parent === p || !(parent.role === 'servicio' || (parent.role === 'pilar' && p.role === 'satelite'))) p.parentHash = null;
  }
  return pages;
}

/** Marca sin las palabras del oficio: en «Clínica Dental X», «dental» es el servicio, no la marca, y no puede tapar búsquedas. */
export function ownBrand(brand: string[], services: string[]): string[] {
  const trade = new Set([...services.flatMap((s) => [...tokens(s)]), ...TRADE]);
  return brand.filter((b) => ![...tokens(b)].some((t) => trade.has(t)));
}
const TRADE = [...tokens('clinica centro academia reformas fisioterapia dental abogados asesoria gestoria hotel restaurante taller tienda inmobiliaria instituto estudio despacho servicios soluciones consultoria veterinaria peluqueria estetica farmacia optica')];

// --- Páginas que se pisan ---------------------------------------------------------------------------------------------------

const MIN_QUERY_IMPRESSIONS = 10;
const MIN_RECENT = 1;
export const OVERLAP_MIN = 40;
export type Suggestion = 'unir' | 'diferenciar' | 'dejar';
export type Overlap = { a: string; b: string; score: number; signals: SeoOverlapSignals; suggestion: Suggestion };

/** Pares que merece la pena comparar: comparten una búsqueda real o alguna palabra de tema que no esté en toda la web. */
export function candidatePairs(pages: Page[], brand: string[] = []): Map<string, { a: Page; b: Page; queries: string[] }> {
  const list = pages.filter((p) => p.indexable && !p.utility);
  const byQuery = new Map<string, Page[]>();
  const byToken = new Map<string, Page[]>();
  const push = (m: Map<string, Page[]>, k: string, p: Page) => {
    const l = m.get(k);
    if (l) l.push(p);
    else m.set(k, [p]);
  };
  for (const p of list) {
    for (const q of p.queries) {
      if (q.impressions < MIN_QUERY_IMPRESSIONS || (q.recent ?? MIN_RECENT) < MIN_RECENT || (q.position ?? 99) > 50 || (brand.length && isBrandQuery(q.query, brand))) continue;
      push(byQuery, q.query, p);
    }
    for (const t of tokens(subjectOf(p))) push(byToken, t, p);
  }
  const out = new Map<string, { a: Page; b: Page; queries: string[] }>();
  const visit = (group: Page[], query: string | null) => {
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++) {
        const [a, b] = group[i].urlHash < group[j].urlHash ? [group[i], group[j]] : [group[j], group[i]];
        const k = `${a.urlHash}|${b.urlHash}`;
        const cur = out.get(k) ?? { a, b, queries: [] };
        if (query) cur.queries.push(query);
        out.set(k, cur);
      }
  };
  for (const [q, g] of byQuery) if (g.length > 1 && g.length <= 40) visit(g, q);
  const common = Math.max(8, Math.ceil(list.length * 0.15));
  for (const g of byToken.values()) if (g.length > 1 && g.length <= common) visit(g, null);
  return out;
}

export type OverlapContext = { brand?: string[]; zones?: string[]; weeks?: WeekRow[]; hasSearchConsole: boolean };

export function findOverlaps(pages: Page[], ctx: OverlapContext): Overlap[] {
  const switches = new Map(cannibalization(ctx.weeks ?? []).map((c) => [c.query, c]));
  const zone = new Set((ctx.zones ?? []).flatMap((z) => [...tokens(z)]));
  const out: Overlap[] = [];
  for (const { a, b, queries } of candidatePairs(pages, ctx.brand).values()) {
    const qa = new Map(a.queries.map((q) => [q.query, q.impressions]));
    const qb = new Map(b.queries.map((q) => [q.query, q.impressions]));
    // Una búsqueda solo cuenta si las dos páginas se llevan una parte apreciable (10 %).
    const shared = queries.filter((q) => Math.min(qa.get(q)!, qb.get(q)!) >= 0.1 * (qa.get(q)! + qb.get(q)!)).sort((x, y) => qa.get(y)! + qb.get(y)! - qa.get(x)! - qb.get(x)!);
    const sum = (m: Map<string, number>, keys: Iterable<string>) => [...keys].reduce((s, k) => s + (m.get(k) ?? 0), 0);
    const sharedImpressions = sum(qa, shared) + sum(qb, shared);
    const [ta, tb] = [sum(qa, qa.keys()), sum(qb, qb.keys())];
    const smaller = shared.length ? (ta <= tb ? sum(qa, shared) / ta : sum(qb, shared) / tb) : 0;
    const title = jaccard(tokens(subjectOf(a)), tokens(subjectOf(b)));
    const heads = a.headings.length && b.headings.length ? jaccard(tokens(a.headings.join(' ')), tokens(b.headings.join(' '))) : null;
    const titleSim = heads === null ? title : 0.7 * title + 0.3 * heads;
    const long = (a.words ?? 0) >= 150 && (b.words ?? 0) >= 150;
    const bodySim = long && a.simhash && b.simhash ? 1 - hamming(a.simhash, b.simhash) / 32 : null;
    const body = Math.max(0, ((bodySim ?? 0) - 0.6) / 0.4);
    const turns = shared.reduce((n, q) => {
      const s = switches.get(q);
      const keys = s?.pages.map(urlKey) ?? [];
      return s && keys.includes(urlKey(a.url)) && keys.includes(urlKey(b.url)) ? n + s.switches : n;
    }, 0);
    const score = Math.min(
      100,
      Math.round(
        shared.length
          ? // Si no hay texto que comparar, su peso pasa al título: que falte el dato no es prueba de que sean distintas.
            15 + Math.min(20, (shared.length - 1) * 5) + 15 * smaller + (bodySim === null ? 40 * titleSim : 25 * titleSim + 15 * body) + Math.min(10, turns * 3)
          : // Sin búsquedas en común solo cuenta el parecido; con Search Console delante, menos: Google no las confunde.
            (50 * titleSim + 45 * body) * (ctx.hasSearchConsole ? 0.7 : 1)
      )
    );
    if (score < OVERLAP_MIN) continue;
    out.push({
      a: a.urlHash,
      b: b.urlHash,
      score,
      signals: { queries: shared.slice(0, 20), sharedImpressions, titleSim: pct(titleSim), bodySim: bodySim === null ? null : Math.max(0, pct(bodySim)), switches: turns },
      suggestion: suggest(a, b, score, titleSim, bodySim, shared.length, zone)
    });
  }
  return out.sort((x, y) => y.score - x.score || x.a.localeCompare(y.a)).slice(0, 200);
}

/** «Unir» solo entre páginas del mismo tipo, del mismo servicio y de la misma zona. */
export const canMerge = (a: Pick<Page, 'pageType'>, b: Pick<Page, 'pageType'>) => a.pageType === b.pageType && a.pageType !== 'otra';
function suggest(a: Page, b: Page, score: number, titleSim: number, bodySim: number | null, shared: number, zone: Set<string>): Suggestion {
  const zoneOf = (p: Page) => [...tokens(`${subjectOf(p)} ${decodeSlug(p.url)}`)].filter((t) => zone.has(t)).sort().join(' ');
  const sameThing = canMerge(a, b) && a.service === b.service && zoneOf(a) === zoneOf(b);
  if (sameThing && score >= 55 && (titleSim >= 0.4 || (bodySim ?? 0) >= 0.8)) return 'unir';
  return score >= 55 || shared >= 2 ? 'diferenciar' : 'dejar';
}

/** De dos páginas, la que conviene conservar: más clics, más enlaces y, a igualdad, más texto. */
export function keepFirst<T extends { clicks: number | null; inlinks: number | null; words: number | null; url: string }>(a: T, b: T): [T, T] {
  const d = (b.clicks ?? 0) - (a.clicks ?? 0) || (b.inlinks ?? 0) - (a.inlinks ?? 0) || (b.words ?? 0) - (a.words ?? 0) || a.url.length - b.url.length;
  return d > 0 ? [b, a] : [a, b];
}

// --- Enlaces ----------------------------------------------------------------------------------------------------------------

export type LinkRow = { from: string; to: string; anchor: string | null };
/**
 * Enlaces del contenido: quita los de menú y pie, que son el mismo texto hacia el mismo destino en más de la mitad de las
 * páginas (y en 5 o más). Así se sabe si una página enlaza de verdad con otra, aunque las dos estén en el menú.
 */
export function contentLinks(rows: LinkRow[], pageCount: number): LinkRow[] {
  const from = new Map<string, Set<string>>();
  const key = (r: LinkRow) => `${r.to}|${normText(r.anchor)}`;
  for (const r of rows) {
    const s = from.get(key(r));
    if (s) s.add(r.from);
    else from.set(key(r), new Set([r.from]));
  }
  const limit = Math.max(5, pageCount / 2 + 0.5);
  return rows.filter((r) => r.from !== r.to && from.get(key(r))!.size < limit);
}

export type LinkSuggestion = { from: string; to: string; anchor: string; kind: 'a_pilar' | 'a_satelite' | 'a_servicio'; reason: string; priority: number };
export type KnownSuggestion = { from: string; to: string; anchor: string };
const MAX_PER_PILLAR = 10;
/** Artículos que enlazan a una página de servicio, contando los que ya lo hacen: más no la empujan y sí ocupan a quien los pone. */
export const MAX_TO_SERVICE = 15;

/** Enlaces que faltan. `known`: sugerencias ya guardadas, que conservan su texto. */
export function missingLinks(pages: Page[], links: LinkRow[], known: KnownSuggestion[] = [], brand: string[] = [], fuera: ReadonlySet<string> = new Set(), /** Pares «origen|destino» que alguien descartó: ni salen ni ocupan sitio. */ descartados: Iterable<string> = []): LinkSuggestion[] {
  const by = new Map(pages.map((p) => [p.urlHash, p]));
  const has = new Set([...links.map((l) => `${l.from}|${l.to}`), ...descartados]);
  // Texto → destino que ya lo usa: el mismo texto no puede llevar a dos páginas.
  const used = new Map<string, string>();
  for (const l of links) if (!isGenericAnchor(l.anchor)) used.set(keywordKey(l.anchor!), used.get(keywordKey(l.anchor!)) ?? l.to);
  const kept = new Map(known.map((k) => [`${k.from}|${k.to}`, k.anchor]));
  const turn = new Map<string, number>();
  const anchorFor = (from: string, to: Page): string | null => {
    const free = (t: string) => (used.get(keywordKey(t)) ?? to.urlHash) === to.urlHash;
    const old = kept.get(`${from}|${to.urlHash}`);
    if (old && free(old)) {
      used.set(keywordKey(old), to.urlHash);
      return old;
    }
    const title = cleanTitle(to);
    const all = [...to.queries.filter((q) => !(brand.length && isBrandQuery(q.query, brand))).sort((a, b) => b.impressions - a.impressions).slice(0, 4).map((q) => q.query), title, to.h1 ?? '', decodeSlug(to.url)]
      .map((t) => t.replace(/\s+/g, ' ').trim())
      .filter((t) => t.length >= 4 && t.length <= 90 && !isGenericAnchor(t));
    const options = [...new Map(all.map((t) => [keywordKey(t), t])).values()].filter(free);
    if (!options.length && title && free(`más sobre ${title}`)) options.push(`más sobre ${title}`.slice(0, 200));
    if (!options.length) return null;
    const n = turn.get(to.urlHash) ?? 0;
    turn.set(to.urlHash, n + 1);
    const pick = options[n % options.length];
    used.set(keywordKey(pick), to.urlHash);
    return pick;
  };
  const out: LinkSuggestion[] = [];
  const add = (from: Page, to: Page | null | undefined, kind: LinkSuggestion['kind'], reason: string, priority: number) => {
    if (!to || from === to || fuera.has(from.urlHash) || fuera.has(to.urlHash) || !from.indexable || !to.indexable || has.has(`${from.urlHash}|${to.urlHash}`) || out.some((o) => o.from === from.urlHash && o.to === to.urlHash)) return;
    const anchor = anchorFor(from.urlHash, to);
    if (anchor) out.push({ from: from.urlHash, to: to.urlHash, anchor, kind, reason, priority });
  };
  const ordered = [...pages].sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0) || a.urlHash.localeCompare(b.urlHash));
  const lonely = (p: Page | null | undefined) => p?.inlinks === 0;
  for (const p of ordered) {
    const parent = p.parentHash ? by.get(p.parentHash) : null;
    if (p.role === 'satelite' && parent?.role === 'pilar') add(p, parent, 'a_pilar', 'No enlaza con su página pilar', 1);
  }
  const articulo = new Set(pages.filter((p) => p.pageType === 'articulo').map((p) => p.urlHash));
  const llegan = new Map<string, Set<string>>();
  for (const l of links) if (articulo.has(l.from)) llegan.set(l.to, (llegan.get(l.to) ?? new Set<string>()).add(l.from));
  for (const p of ordered) {
    if (p.pageType !== 'articulo' || p.utility) continue;
    const parent = p.parentHash ? by.get(p.parentHash) : null;
    const target = parent?.role === 'servicio' ? parent : parent?.parentHash ? by.get(parent.parentHash) : p.service ? servicePageOf(p.service, pages) : null;
    if (!target || !(target.pageType === 'transaccional' || (target.isHome && target.role === 'servicio'))) continue;
    if ((llegan.get(target.urlHash)?.size ?? 0) + out.filter((o) => o.to === target.urlHash && o.kind === 'a_servicio').length >= MAX_TO_SERVICE) continue;
    add(p, target, 'a_servicio', lonely(target) ? 'Ningún texto de la web enlaza con esta página de servicio' : 'Trata del servicio y no lleva a su página', lonely(target) ? 1 : 2);
  }
  for (const pillar of ordered.filter((p) => p.role === 'pilar'))
    for (const s of ordered.filter((x) => x.role === 'satelite' && x.parentHash === pillar.urlHash).slice(0, MAX_PER_PILLAR)) add(pillar, s, 'a_satelite', lonely(s) ? 'Este satélite no recibe ningún enlace' : 'El pilar no lleva a este satélite', lonely(s) ? 1 : 3);
  return out;
}

export type AnchorConflict = { anchor: string; targets: { to: string; from: number }[] };
/** El mismo texto apuntando a páginas distintas: Google no sabe cuál es la buena. */
export function anchorConflicts(links: LinkRow[], valid: (hash: string) => boolean = () => true, max = 30): AnchorConflict[] {
  const by = new Map<string, { anchor: string; to: Map<string, Set<string>> }>();
  for (const l of links) {
    if (isGenericAnchor(l.anchor) || !valid(l.to) || normText(l.anchor).length < 4) continue;
    const k = normText(l.anchor);
    const cur = by.get(k) ?? { anchor: l.anchor!.trim(), to: new Map<string, Set<string>>() };
    cur.to.set(l.to, (cur.to.get(l.to) ?? new Set()).add(l.from));
    by.set(k, cur);
  }
  return [...by.values()]
    .filter((x) => x.to.size > 1)
    .map((x) => ({ anchor: x.anchor, targets: [...x.to].map(([to, from]) => ({ to, from: from.size })).sort((a, b) => b.from - a.from) }))
    .sort((a, b) => b.targets.reduce((s, t) => s + t.from, 0) - a.targets.reduce((s, t) => s + t.from, 0))
    .slice(0, max);
}

// --- Propuestas de artículos ------------------------------------------------------------------------------------------------

export type TopicInput = { topicKey: string; name: string; url: string | null; metrics: Record<string, unknown> };
export type IdeaInput = { keyword: string; volume: number | null; intent: string | null; pageType: string | null; topicKey: string | null };
export type Proposal = {
  kind: 'nuevo' | 'actualizar' | 'fusionar';
  title: string;
  keyword: string;
  dedupeKey: string;
  topicKey: string | null;
  intent: string | null;
  role: 'pilar' | 'satelite';
  pillar: string | null;
  service: string | null;
  target: string | null;
  merge: string | null;
  why: string;
  evidence: SeoEvidence[];
  value: number;
};
export type ProposalInput = {
  pages: Page[];
  overlaps: Overlap[];
  topics: TopicInput[];
  ideas: IdeaInput[];
  decay: DecayRow[];
  value: ValueContext;
  brand: string[];
  zones: string[];
  /** Claves (keywordKey) con brief o con un artículo ya decidido, y direcciones (urlKey) con brief abierto. */
  taken: Set<string>;
  takenUrls: Set<string>;
  /** Cada artículo nuevo aprobado. */
  enMarcha?: EnMarcha[];
  /** Artículos que conviene reescribir (qué hacer con cada página), con su motivo. */
  reescribir?: Map<string, string>;
  /** Páginas que sobran: no cuentan como artículos del tema. */
  fuera?: ReadonlySet<string>;
};
const nf = (n: number) => Math.round(n).toLocaleString('es-ES', { useGrouping: 'always' } as Intl.NumberFormatOptions);
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const logScale = (n: number) => Math.min(1, Math.log10(Math.max(0, n) + 1) / 3.3);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Quien busca «ideas habitación bebé» quiere la página de la habitación del bebé. Con una sola palabra detrás, el tema es muy ancho. */
const RELLENO = new Set(['ideas', 'idea', 'consejos', 'consejo', 'fotos', 'foto', 'imagenes', 'imagen', 'inspiracion']);
function palabrasDe(keyword: string, zones: string[]): string[] {
  const zone = new Set(zones.flatMap((z) => [...tokens(z)]));
  const todas = [...tokens(keyword)].filter((t) => !zone.has(t));
  const tema = todas.filter((t) => !RELLENO.has(t));
  return (tema.length >= 2 ? tema : todas).map((w) => w.slice(0, 5));
}
const loNombra = (words: string[], texto: string): boolean => {
  const have = new Set([...tokens(texto)].map((w) => w.slice(0, 5)));
  return words.length > 0 && words.filter((w) => have.has(w)).length / words.length >= 0.85;
};
export type EnMarcha = { keyword: string; title: string };
/** Un artículo aprobado o recién publicado ya lleva ese tema, aunque el rastreo no lo haya leído. Uno muy concreto no tapa el tema amplio. */
export const yaEnMarcha = (keyword: string, enMarcha: EnMarcha[], zones: string[] = []): boolean => {
  const w = palabrasDe(keyword, zones);
  return enMarcha.some((a) => loNombra(w, `${a.keyword} ${a.title}`) && w.length * 2 > palabrasDe(a.keyword, zones).length);
};

const TRATAMIENTO = /^tratamientos?$/;
/** Una página de las causas o los síntomas no es la del tratamiento. */
const OTRA_COSA = /(?<!\p{L})(causas?|s[ií]ntomas?|por qu[eé]|tipos de|qu[eé] es|preven\p{L}+|evitar|en casa|caser[oa]s?|precios?|cu[aá]nto cuesta)(?!\p{L})/iu;
/**
 * ¿Su título o su dirección nombran el tema entero? «Tratamiento diatermia facial» es la página «Diatermia facial: la técnica…»:
 * con dos palabras más, «tratamiento» no hace falta.
 */
export function nombraElTema(keyword: string, p: { url: string; title: string | null; h1: string | null }, zones: string[] = [], estricto = false): boolean {
  const texto = `${subjectOf(p)} ${decodeSlug(p.url)}`;
  if (loNombra(palabrasDe(keyword, zones), texto)) return true;
  if (estricto) return false;
  const sin = keyword.split(/\s+/).filter((w) => !TRATAMIENTO.test(w.toLowerCase())).join(' ');
  if (sin === keyword.trim().replace(/\s+/g, ' ') || OTRA_COSA.test(subjectOf(p))) return false;
  const w = palabrasDe(sin, zones);
  return w.length >= 2 && loNombra(w, texto);
}
const FICHA = /\/(producto|product|producte|produit|tienda|shop|store|botiga)\//i;
/** Ficha de producto: lo dice su dirección, o vende un producto sin decir que es un servicio. Si una persona la puso de servicio, no lo es. */
const esFicha = (p: Page): boolean => {
  if (p.pageType !== 'transaccional' || p.fixed?.role === 'servicio') return false;
  const types = typesOf(p.jsonld, p.schemaTypes);
  return FICHA.test(urlKey(p.url)) || (types.some((t) => /^Product(Group)?$/.test(t)) && !types.some((t) => /^(Service|MedicalProcedure)$/.test(t)));
};
/** ¿Alguna página publicada responde ya a esta búsqueda? Por sus búsquedas reales o porque su título la nombra entera. */
export function coveredBy(keyword: string, pages: Page[], zones: string[] = [], estricto = false): Page | null {
  const key = keywordKey(keyword);
  for (const p of pages) {
    if (p.utility || !p.indexable) continue;
    if (p.queries.some((q) => q.impressions >= MIN_QUERY_IMPRESSIONS && (q.position ?? 99) <= 20 && keywordKey(q.query) === key)) return p;
    if (!p.isHome && nombraElTema(keyword, p, zones, estricto || esFicha(p))) return p;
  }
  return null;
}

export function proposeArticles(i: ProposalInput): Proposal[] {
  const by = new Map(i.pages.map((p) => [p.urlHash, p]));
  const out: Proposal[] = [];
  const seen: Set<string>[] = [];
  const push = (p: Omit<Proposal, 'dedupeKey'>): boolean => {
    const dedupeKey = keywordKey(p.keyword);
    const toks = tokens(p.keyword);
    if (!dedupeKey || i.taken.has(dedupeKey) || out.some((o) => o.dedupeKey === dedupeKey)) return false;
    if (p.kind === 'nuevo' && seen.some((s) => jaccard(s, toks) >= 0.75)) return false;
    seen.push(toks);
    out.push({ ...p, title: p.title.slice(0, 300), keyword: p.keyword.slice(0, 200), dedupeKey, value: clamp(p.value) });
    return true;
  };
  const support = (service: string | null) => {
    const page = service ? servicePageOf(service, i.pages) : null;
    const pillar = service ? (i.pages.find((p) => p.role === 'pilar' && p.service === service && p.indexable) ?? null) : null;
    return { servicePage: page, pillar };
  };
  const business = (v: number | null) => (v === null ? 0.5 : v >= 3 ? 1 : v >= 2.5 ? 0.85 : v >= 2 ? 0.7 : 0.3);

  // 1) Fusionar: dos artículos que se pisan y nadie ha decidido todavía.
  const merges = i.overlaps.filter((o) => o.suggestion === 'unir').slice(0, 10);
  const merging = new Set<string>();
  for (const o of merges) {
    const [a, b] = [by.get(o.a), by.get(o.b)];
    if (!a || !b || a.pageType !== 'articulo' || b.pageType !== 'articulo' || merging.has(a.urlHash) || merging.has(b.urlHash)) continue;
    if (i.takenUrls.has(urlKey(a.url)) || i.takenUrls.has(urlKey(b.url))) continue;
    const [keep, drop] = keepFirst(a, b);
    const n = o.signals.queries?.length ?? 0;
    const ok = push({
      kind: 'fusionar',
      title: cleanTitle(keep) || capital(decodeSlug(keep.url)),
      keyword: keep.mainQuery ?? o.signals.queries?.[0] ?? (cleanTitle(keep) || decodeSlug(keep.url)),
      topicKey: null,
      intent: keep.intent,
      role: keep.role === 'pilar' ? 'pilar' : 'satelite',
      pillar: keep.parentHash && by.get(keep.parentHash)?.role === 'pilar' ? keep.parentHash : null,
      service: support(keep.service).servicePage?.urlHash ?? null,
      target: keep.urlHash,
      merge: drop.urlHash,
      why: n ? `Dos artículos compiten por ${n === 1 ? 'la misma búsqueda' : `${n} búsquedas`}.` : 'Dos artículos cuentan casi lo mismo.',
      evidence: [
        ...(n ? [{ text: `Comparten «${o.signals.queries!.slice(0, 3).join('», «')}»`, confirmed: true }] : [{ text: 'Sin búsquedas compartidas en Search Console', confirmed: false }]),
        ...(o.signals.bodySim != null ? [{ text: `Texto parecido al ${o.signals.bodySim} %`, confirmed: true }] : []),
        { text: `Se conserva ${keep.url}`, confirmed: true },
        { text: `Se redirige ${drop.url}`, confirmed: true }
      ],
      value: 35 + o.score * 0.4 + 15 * logScale(o.signals.sharedImpressions ?? 0)
    });
    if (ok) for (const h of [keep.urlHash, drop.urlHash]) merging.add(h);
  }

  // 2) Actualizar: artículos que pierden visitas (la misma regla que el aviso de contenido que cae).
  const byUrl = new Map(i.pages.map((p) => [urlKey(p.url), p]));
  const CAUSE: Record<string, string> = { posicion: 'Ha bajado en Google.', ctr: 'Sale igual, pero le hacen menos clic.', demanda: 'También se busca menos.' };
  for (const f of contentDecay(i.decay, 40)) {
    const p = f.url ? byUrl.get(urlKey(f.url)) : null;
    if (!p || p.pageType !== 'articulo' || !p.indexable || merging.has(p.urlHash) || i.takenUrls.has(urlKey(p.url))) continue;
    if (out.filter((o) => o.kind === 'actualizar').length >= 10) break;
    const e = f.evidence as { antes: number; ahora: number; interanualPct: number | null; causa: string };
    const s = support(p.service);
    push({
      kind: 'actualizar',
      title: cleanTitle(p) || capital(decodeSlug(p.url)),
      keyword: p.mainQuery ?? (cleanTitle(p) || decodeSlug(p.url)),
      topicKey: null,
      intent: p.intent,
      role: p.role === 'pilar' ? 'pilar' : 'satelite',
      pillar: p.role === 'pilar' ? null : (s.pillar?.urlHash ?? null),
      service: s.servicePage?.urlHash ?? null,
      target: p.urlHash,
      merge: null,
      why: `Ha perdido ${nf(e.antes - e.ahora)} clics en tres meses. ${CAUSE[e.causa] ?? ''}`.trim(),
      evidence: [
        { text: `De ${nf(e.antes)} a ${nf(e.ahora)} clics en 90 días`, confirmed: true },
        e.interanualPct === null ? { text: 'Sin datos del año pasado: puede ser la temporada', confirmed: false } : { text: `${e.interanualPct} % frente al año pasado`, confirmed: true },
        { text: p.url, confirmed: true }
      ],
      value: (e.causa === 'demanda' ? 20 : 35) + 45 * logScale(e.antes - e.ahora) + (p.service ? 15 : 0)
    });
  }

  // 2b) Reescribir: salen en Google para algo que se vende, pero demasiado abajo.
  for (const p of i.pages.filter((x) => i.reescribir?.has(x.urlHash)).sort((a, b) => (b.queries[0]?.impressions ?? 0) - (a.queries[0]?.impressions ?? 0)).slice(0, 10)) {
    if (merging.has(p.urlHash) || i.takenUrls.has(urlKey(p.url)) || out.some((o) => o.target === p.urlHash)) continue;
    const s = support(p.service);
    push({ kind: 'actualizar', title: cleanTitle(p) || capital(decodeSlug(p.url)), keyword: p.mainQuery ?? (cleanTitle(p) || decodeSlug(p.url)), topicKey: null, intent: p.intent, role: p.role === 'pilar' ? 'pilar' : 'satelite', pillar: p.role === 'pilar' ? null : (s.pillar?.urlHash ?? null), service: s.servicePage?.urlHash ?? null, target: p.urlHash, merge: null, why: i.reescribir!.get(p.urlHash)!, evidence: [{ text: p.url, confirmed: true }], value: 45 + (p.service ? 15 : 0) });
  }

  // 3) Nuevo: el pilar que falta en un servicio con varios artículos sueltos.
  let fresh = 0;
  for (const service of i.value.services) {
    const arts = i.pages.filter((p) => p.pageType === 'articulo' && p.service === service && p.indexable && !i.fuera?.has(p.urlHash));
    const s = support(service);
    const keyword = `guía de ${service.toLowerCase()}`;
    if (arts.length < 3 || s.pillar || coveredBy(keyword, i.pages, i.zones)) continue;
    if (
      push({
        kind: 'nuevo',
        title: capital(keyword),
        keyword,
        topicKey: null,
        intent: 'informacional',
        role: 'pilar',
        pillar: null,
        service: s.servicePage?.urlHash ?? null,
        target: null,
        merge: null,
        why: `Hay ${arts.length} artículos sobre ${service.toLowerCase()} y ninguno los reúne.`,
        evidence: [{ text: `${arts.length} artículos publicados sin página pilar`, confirmed: true }, { text: 'Búsquedas de la guía sin comprobar', confirmed: false }],
        value: 60 + 5 * Math.min(4, arts.length - 3)
      })
    )
      fresh++;
  }

  // 4) Nuevo: temas con demanda que nada publicado cubre. Los que piden una página de venta no son artículos.
  type Cand = { keyword: string; topicKey: string | null; intent: string | null; pageType: string | null; volume: number | null; impressions: number; valor: number | null; service: string | null };
  const cands: Cand[] = [];
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const str = (x: unknown) => (typeof x === 'string' && x ? x : null);
  for (const t of i.topics) {
    const m = t.metrics;
    if (t.url || m.esMarca || m.candidata || num(m.valor) === 0.5) continue;
    cands.push({ keyword: t.name, topicKey: t.topicKey, intent: str(m.intencion), pageType: str(m.tipoPagina), volume: num(m.volumen), impressions: num(m.impresiones) ?? 0, valor: num(m.valor), service: str(m.servicio) });
  }
  for (const d of i.ideas) {
    const v = topicValue({ name: d.keyword, queries: [], metrics: {} as never }, i.value);
    if (v.valor === 0.5) continue;
    cands.push({ keyword: d.keyword, topicKey: d.topicKey, intent: d.intent, pageType: d.pageType, volume: d.volume, impressions: 0, valor: v.valor, service: v.servicio });
  }
  const scored = cands
    .filter((c) => !(i.brand.length && isBrandQuery(c.keyword, i.brand)))
    .map((c) => {
      const byWords = queryIntent(c.keyword);
      const article = c.pageType ? c.pageType === 'articulo' : c.intent ? c.intent === 'informacional' : byWords === null ? null : byWords === 'informacional';
      const demand = Math.max(c.volume ?? 0, c.impressions / 3);
      return { ...c, article, confirmed: Boolean(c.pageType ?? c.intent), demand };
    })
    .filter((c) => c.article !== false && c.demand >= 20 && (c.article || c.topicKey !== null))
    .map((c) => ({ ...c, score: 30 * business(c.valor) + 40 * logScale(c.demand) + (c.service ? 15 : 0) + (c.article && c.confirmed ? 15 : 0) }))
    .sort((a, b) => b.score - a.score || a.keyword.localeCompare(b.keyword));
  for (const c of scored) {
    if (fresh >= 20) break;
    if (coveredBy(c.keyword, i.pages, i.zones) || yaEnMarcha(c.keyword, i.enMarcha ?? [], i.zones)) continue;
    const s = support(c.service);
    if (
      push({
        kind: 'nuevo',
        title: capital(c.keyword.trim()),
        keyword: c.keyword.trim(),
        topicKey: c.topicKey,
        intent: c.intent ?? (c.article ? 'informacional' : null),
        role: 'satelite',
        pillar: s.pillar?.urlHash ?? null,
        service: s.servicePage?.urlHash ?? null,
        target: null,
        merge: null,
        why: c.volume ? `${nf(c.volume)} búsquedas al mes y nada publicado que lo responda.` : `${nf(c.impressions)} impresiones en 90 días sin una página propia.`,
        evidence: [
          ...(c.volume ? [{ text: `${nf(c.volume)} búsquedas al mes en Google`, confirmed: true }] : []),
          ...(c.impressions ? [{ text: `${nf(c.impressions)} impresiones en Search Console`, confirmed: true }] : []),
          c.service ? { text: `Apoya un servicio del cliente: ${c.service}`, confirmed: true } : { text: 'No se relaciona con un servicio confirmado', confirmed: false },
          c.article && c.confirmed ? { text: 'En Google salen sobre todo artículos', confirmed: true } : { text: 'Sin comprobar qué tipo de página sale en Google', confirmed: false }
        ],
        value: c.score
      })
    )
      fresh++;
  }
  return out.sort((a, b) => b.value - a.value || a.dedupeKey.localeCompare(b.dedupeKey));
}

/** Retirar una ya hecha pide más que no proponerla: solo si una página la nombra entera. */
/** Una propuesta sin decidir que ya no tiene sentido: algo la cubre, tiene brief o su página ya no está. */
export function staleProposal(p: { kind: string; keyword: string; dedupeKey: string; target: string | null; merge: string | null }, ctx: { pages: Page[]; zones: string[]; taken: Set<string>; enMarcha?: EnMarcha[]; mergeable: Set<string> }): boolean {
  if (ctx.taken.has(p.dedupeKey)) return true;
  if (p.kind === 'nuevo') return Boolean(coveredBy(p.keyword, ctx.pages, ctx.zones, true)) || yaEnMarcha(p.keyword, ctx.enMarcha ?? [], ctx.zones);
  const alive = (h: string | null) => Boolean(h && ctx.pages.some((x) => x.urlHash === h && x.indexable));
  if (p.kind === 'actualizar') return !alive(p.target);
  return !alive(p.target) || !alive(p.merge) || !ctx.mergeable.has([p.target, p.merge].sort().join('|'));
}
