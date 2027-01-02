import 'server-only';

// Módulo Web · diagnóstico semanal de las webs conectadas (31 dic 2026). Mira hasta 12 páginas y lo que cuenta el plugin, y lo
// deja como fallos del núcleo: de ahí salen las tareas de siempre, sin otra lista. No usa IA ni cambia nada en la web.
import { and, eq, isNotNull, notInArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { crawlLinks, crawlPages, findings, projects, webSites, type WebSite } from '@/lib/db/schema';
import { emitReview } from '@/lib/core/capabilities';
import { registerFindingKind, syncFindings } from '@/lib/core/findings';
import { lastCrawl, safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { sameSite } from '@/lib/core/crawl-extract';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { publicFetch } from '@/lib/core/net';
import { locsFromSitemap, parseRobots } from '@/lib/core/robots';
import { enqueueJob, registerJobKind, registerProcess } from '@/lib/core/jobs';
import type { HttpFn } from '@/lib/web/http';
import { connection, connectorFor, getSite, getWebSettings, logOperation, WebError } from '@/lib/web/store';
import { llamar } from '@/lib/web/runs/protocolo';
import { correoDe } from '@/lib/web/correo/prueba';
import { recibe } from '@/lib/web/correo/dominios';
import { mismaUrl } from '@/lib/web/runs/rules';
import type { FindingInput } from '@/lib/core/findings-rules';
import { aCiegas, CMP_EN_GTM, cuentaContactos, DEL_PLUGIN, diagnosticar, esCartel, dominiosDe, mirados, mirarPagina, SIN_ABRIR, TIPOS, type Ademas, type PaginaWeb, type Salud } from './reglas';
import { DE_MAS, EN_GOOGLE, mirarAgotados } from './agotados';
import { consultarFuente, mirarPlugins, type Consulta } from './seguridad';
import { deEstaSemana, elegirPaginas, fijas } from './paginas';
import { auditarDatos } from './google';
import { leerCatalogo, leerJson, type LeerJson } from './catalogo';
import { auditarCatalogo, DE_CATALOGO, DE_GOOGLE, DE_LOS_DOS, enganya, esEscaparate, MIN_CATEGORIA, MIN_PRODUCTO, SIN_COMPRA } from './tienda';
import { estadoMapa, idiomasSueltos, NOMBRE_IDIOMA, preguntasDe, sinTraducir, type Busqueda, type EnlaceIdioma, type Mapa } from './sitio';

export const DIAGNOSTICO = 'web.diagnostico';
const CADA_MS = 6.5 * 86_400_000;

/** Los plugins anteriores al 2.1 no saben contar cómo está la web. */
export const cuentaSalud = (v: unknown): boolean => { const [a, m] = String(v ?? '').split('.').map(Number); return a > 2 || (a === 2 && m >= 1); };
/** Muchas webs con idiomas mandan la portada a /es/: la portada es esa. Sin salir de la web. */
async function portadaDe(url: string, fetcher: Fetcher): Promise<string> {
  const sitio = (u: string) => new URL(u).hostname.replace(/^www\./, '');
  let va = url;
  for (let salto = 0; salto < 3; salto++) {
    const r = await fetcher(va).catch(() => null);
    if (!r || r.status < 300 || r.status >= 400 || !r.location || !URL.canParse(r.location, va)) return va;
    const a = new URL(r.location, va).href;
    if (sitio(a) !== sitio(url)) return url;
    va = a;
  }
  return url;
}
/** Baja las páginas de una en una y despacio: es la web de un cliente en marcha. */
async function bajar(urls: { url: string; vende: boolean }[], fetcher: Fetcher, pausa: number, signal?: AbortSignal): Promise<{ paginas: PaginaWeb[]; /** También las que ya no existen: su fallo se ha ido con ellas. */ vistas: Set<string>; /** Las que ya no están. */ idas: number }> {
  const out: PaginaWeb[] = [];
  const vistas = new Set<string>();
  let idas = 0;
  for (const { url, vende } of urls) {
    if (signal?.aborted) break;
    const r = await fetcher(url).catch(() => null);
    if (r?.status === 200 && r.body && /html/i.test(r.contentType ?? 'html')) { out.push({ url, vende, html: r.body }); vistas.add(url); }
    else if (r && r.status >= 300 && r.status < 500 && r.status !== 403 && r.status !== 429) { vistas.add(url); idas++; }
    await new Promise((s) => setTimeout(s, pausa));
  }
  return { paginas: out, vistas, idas };
}

/** El contenedor de Tag Manager es público: dice si se cuentan llamadas y formularios. */
async function contenedor(id: string): Promise<string | null> {
  const r = await publicFetch(`https://www.googletagmanager.com/gtm.js?id=${id}`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  return r?.ok ? (await r.text().catch(() => '')).slice(0, 3_000_000) : null;
}
async function medidos(portada: string, leer: (id: string) => Promise<string | null>): Promise<Pick<Ademas, 'contactos' | 'permiso'>> {
  const ids = [...new Set(portada.match(/\bGTM-[A-Z0-9]{4,12}\b/g) ?? [])].slice(0, 3);
  if (!ids.length) return { contactos: null };
  const js: (string | null)[] = [];
  for (const id of ids) js.push(await leer(id));
  const junta = (r: (boolean | null)[]) => (r.includes(true) ? true : r.includes(null) ? null : false);
  return { contactos: /id=["']kijutech-medicion["']/.test(portada) || junta(js.map((x) => (x ? cuentaContactos(x) : null))), permiso: junta(js.map((x) => (x ? CMP_EN_GTM.test(x) : null))) };
}

const MAX_MAPAS = 8;
/** Los mapas que la web anuncia en robots.txt y los que cuelgan de ellos. Null: no se ha podido saber cuáles son. */
async function leerMapas(casa: string, fetcher: Fetcher, pausa: number, signal?: AbortSignal): Promise<Mapa | null> {
  const lee = async (url: string) => {
    let va = url;
    for (let salto = 0; salto < 3; salto++) {
      await new Promise((s) => setTimeout(s, pausa));
      const r = signal?.aborted ? null : await fetcher(va).catch(() => null);
      if (!r || r.status < 300 || r.status >= 400 || !r.location || !URL.canParse(r.location, va)) return r;
      va = new URL(r.location, va).href;
      if (!sameSite(va, casa)) return null;
    }
    return null;
  };
  const robots = await lee(new URL('/robots.txt', casa).href);
  if (!robots || ![200, 404, 410].includes(robots.status)) return null;
  const anunciados = [...new Set(parseRobots(robots.status === 200 ? (robots.body ?? '') : '', 'googlebot').sitemaps)].filter((u) => URL.canParse(u) && sameSite(u, casa));
  const cola = anunciados.length ? anunciados.slice(0, 3) : [new URL('/sitemap.xml', casa).href];
  const m: Mapa = { caidos: [], vale: false, hreflang: false };
  for (let i = 0; i < cola.length && i < MAX_MAPAS; i++) {
    const r = await lee(cola[i]);
    const e = estadoMapa(r);
    // El de costumbre, si nadie lo anuncia, no tiene por qué existir.
    if (e === 'caido' && (anunciados.length || i > 0)) m.caidos.push(cola[i]);
    if (e === 'no_se') { m.hreflang = m.hreflang || null; m.dudoso = true; }
    if (e !== 'bien') continue;
    const { urls, sitemaps } = locsFromSitemap(r!.body!);
    if (urls.length) m.vale = true;
    if (/hreflang=/i.test(r!.body!)) m.hreflang = true;
    for (const s of sitemaps) if (!cola.includes(s) && URL.canParse(s) && sameSite(s, casa)) cola.push(s);
  }
  return m;
}

/** Enlaces del selector de idioma, del último repaso de la web. */
async function enlacesDeIdioma(runId: string): Promise<EnlaceIdioma[]> {
  const nombres = sql.join([...Object.keys(NOMBRE_IDIOMA), 'español', 'castellà', 'català', 'catalán', 'inglés', 'anglès', 'français', 'francés', 'francès', 'alemán', 'português', 'portugués'].map((x) => sql`${x}`), sql`, `);
  return (await db.execute(sql`
    SELECT o.url AS de, d.url AS a, l.anchor AS texto FROM ${crawlLinks} l
    JOIN ${crawlPages} o ON o.run_id = l.run_id AND o.url_hash = l.from_hash
    JOIN ${crawlPages} d ON d.run_id = l.run_id AND d.url_hash = l.to_hash
    WHERE l.run_id = ${runId} AND lower(trim(l.anchor)) IN (${nombres}) LIMIT 20000`)) as unknown as EnlaceIdioma[];
}
/** Preguntas de los últimos 90 días por las que sale cada página. Null: el proyecto no tiene datos de Search Console. */
async function buscadas(tenantId: string, projectId: string): Promise<Busqueda[] | null> {
  const props = (await gscPropertiesForProject(tenantId, projectId)).filter((p) => p.lastDate).map((p) => p.id);
  if (!props.length) return null;
  const rows = (await db.execute(sql`
    SELECT p.url, q.query AS busqueda, sum(d.impressions)::int AS impresiones, sum(d.pos_sum) / nullif(sum(d.impressions), 0) AS posicion
    FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id JOIN gsc_queries q ON q.id = d.query_id
    WHERE d.property_id IN (${sql.join(props.map((x) => sql`${x}`), sql`, `)}) AND d.search_type = 1 AND d.date >= current_date - 93
      AND q.query ~* '^¿?(c[oó]mo?|qu[eéè]|cu[aá]nt|cu[aá]l|quant|quin|p[oe]r qu|para qu) ?'
    GROUP BY d.property_id, p.url, q.query HAVING sum(d.impressions) >= 100 ORDER BY 3 DESC LIMIT 200`)) as unknown as Busqueda[];
  return rows.map((r) => ({ url: r.url, busqueda: r.busqueda, impresiones: Number(r.impresiones), posicion: Math.round(Number(r.posicion) * 10) / 10 }));
}

/** Las páginas que más clics traen desde Google en tres meses. Con menos de diez, no compensa. */
async function masVisitadas(tenantId: string, projectId: string): Promise<{ url: string; clics: number }[]> {
  const props = (await gscPropertiesForProject(tenantId, projectId)).filter((p) => p.lastDate).map((p) => p.id);
  if (!props.length) return [];
  const rows = (await db.execute(sql`
    SELECT p.url, sum(d.clicks)::int AS clics FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id
    WHERE d.property_id IN (${sql.join(props.map((x) => sql`${x}`), sql`, `)}) AND d.search_type = 1 AND d.date >= current_date - 93
    GROUP BY d.property_id, p.url HAVING sum(d.clicks) >= 10 ORDER BY 2 DESC LIMIT 40`)) as unknown as { url: string; clics: number }[];
  return rows.map((r) => ({ url: r.url, clics: Number(r.clics) }));
}

type Bajar = (urls: { url: string; vende: boolean }[]) => Promise<{ paginas: PaginaWeb[] }>;
/** `porPaginas`: avisos en los que no hay que fiarse del catálogo, y vale lo que se vea al abrir cada página. */
type Tienda = { fallos: FindingInput[]; entero: boolean; escaparate: boolean; porPaginas: Set<string>; /** De lo que lee Google, lo que se ha podido comprobar. */ datos: string[] };
/** El catálogo entero en vez de las pocas páginas de la semana. `cerrada`: no lo enseña. `null`: esta vez no ha contestado. */
async function mirarTienda(casa: string, leer: LeerJson, pausa: number, bajarla: Bajar, signal?: AbortSignal): Promise<Tienda | 'cerrada' | null> {
  const c = await leerCatalogo(casa, leer, pausa, signal);
  if (!c || c === 'cerrado') return c && 'cerrada';
  const fallos = auditarCatalogo(c);
  // Hay temas que pintan el texto desde otro sitio: se abren tres de las que salen vacías antes de creerlo.
  const porPaginas = new Set<string>();
  for (const [kind, minimo] of [['web.categoria_sin_texto', MIN_CATEGORIA], ['web.producto_sin_texto', MIN_PRODUCTO]] as const) {
    const suyas = fallos.filter((f) => f.kind === kind && f.url).sort((a, b) => Number(b.evidence?.peso ?? 0) - Number(a.evidence?.peso ?? 0)).slice(0, 3);
    if (suyas.length < 2) continue;
    const { paginas } = await bajarla(suyas.map((f) => ({ url: f.url!, vende: true })));
    if (paginas.length < 2 || enganya(paginas.map((p) => mirarPagina(p.html)), minimo)) porPaginas.add(kind);
  }
  // Tres fichas repartidas por el catálogo: lo que lee Google, ¿es lo que ve el cliente?
  const sencillos = c.productos.filter((p) => p.hay && p.seVende && p.precio);
  const venta = sencillos.length >= 2 ? sencillos : c.productos;
  const tres = [...new Set([0, Math.floor(venta.length / 2), venta.length - 1])].flatMap((i) => venta[i] ?? []);
  const abiertas = tres.length >= 2 ? (await bajarla(tres.map((p) => ({ url: p.url, vende: true })))).paginas : [];
  const google = auditarDatos(abiertas.flatMap((a) => { const p = tres.find((x) => x.url === a.url); return p ? [{ nombre: p.nombre, html: a.html, precio: p.precio }] : []; }));
  return { fallos: [...fallos.filter((f) => !porPaginas.has(f.kind)), ...google.fallos], entero: c.entero, escaparate: esEscaparate(c), porPaginas, datos: google.mirados };
}

export async function diagnosticarWeb(tenantId: string, site: WebSite, dep: { seguridad?: Consulta; recibe?: (dominio: string) => Promise<boolean | null>; contenedor?: (id: string) => Promise<string | null>; fetcher?: Fetcher; json?: LeerJson; http?: HttpFn; hoy?: Date; pausa?: number; signal?: AbortSignal } = {}): Promise<{ paginas: number; salud: boolean; fallos: number } | null> {
  if (!site.projectId) return null;
  const run = await lastCrawl(site.projectId);
  const filas = run ? await db.select({ url: crawlPages.url, statusCode: crawlPages.statusCode, title: crawlPages.title, wordCount: crawlPages.wordCount, depth: crawlPages.depth, robotsMeta: crawlPages.robotsMeta, xRobots: crawlPages.xRobots, canonical: crawlPages.canonical, lang: crawlPages.lang, hreflang: crawlPages.hreflang }).from(crawlPages).where(eq(crawlPages.runId, run.id)) : [];
  const elegidas = elegirPaginas(`https://${site.domain}/`, filas, 12, dep.hoy ?? new Date());
  // Donde ya había un fallo se vuelve siempre: si no, nadie sabría que se ha arreglado.
  // Una tienda puede tener cientos sin texto: van los últimos, para que no dejen fuera a los demás.
  // Y la del cartel, la primera: de ella depende todo lo que tapa.
  const turnoDe = (kind: string) => (kind === 'web.tienda_cerrada' ? 0 : DE_LOS_DOS.includes(kind) ? 2 : 1);
  const suyos = await db.selectDistinct({ url: findings.url, kind: findings.kind }).from(findings).where(and(eq(findings.projectId, site.projectId), eq(findings.source, DIAGNOSTICO), eq(findings.status, 'abierto'), isNotNull(findings.url), notInArray(findings.kind, [...SIN_ABRIR, ...DE_CATALOGO, DE_MAS, EN_GOOGLE]))).limit(2000);
  const con = [...new Set(suyos.sort((a, b) => turnoDe(a.kind) - turnoDe(b.kind)).map((f) => f.url))].slice(0, 12);
  const muestra = fijas(`https://${site.domain}/`, filas);
  const todas = elegirPaginas(`https://${site.domain}/`, filas, 500);
  const vende = new Map(todas.map((p) => [p.url, p.vende]));
  const suyas = await buscadas(tenantId, site.projectId);
  const preguntas = suyas && preguntasDe(suyas.filter((b) => b.url !== elegidas[0].url && vende.has(b.url)), 500);
  for (const url of [...(preguntas ?? []).slice(0, 4).map((p) => p.url), ...con]) if (url && !elegidas.some((p) => p.url === url)) elegidas.push({ url, vende: vende.get(url) ?? true });
  // Los artículos con más visitas: cuatro a la semana. El que ya tenía el aviso se vuelve a mirar aunque baje.
  const visitas = new Map((await masVisitadas(tenantId, site.projectId)).map((x) => [x.url, x.clics]));
  const nuevas = deEstaSemana([...visitas.keys()].filter((u) => vende.has(u) && !elegidas.some((p) => p.url === u)), 4, dep.hoy ?? new Date());
  const visitados = new Map<string, number | null>([...visitas, ...suyos.flatMap((f) => (f.kind === 'web.articulo_sin_llamada' && f.url && !visitas.has(f.url) ? [[f.url, null] as const] : []))]);
  elegidas.push(...nuevas.map((url) => ({ url, vende: vende.get(url)! })));
  const fetcher = dep.fetcher ?? safeFetcher;
  const pausa = dep.pausa ?? 400;
  const raiz = elegidas[0].url;
  const casa = await portadaDe(raiz, fetcher);
  const lista = [{ url: casa, vende: true }, ...elegidas.slice(1).filter((p) => !mismaUrl(p.url, casa))];
  const { paginas, vistas, idas } = await bajar(lista, fetcher, pausa, dep.signal);
  if (dep.signal?.aborted) return null;
  // Con media web sin contestar no se puede decir que algo se haya arreglado.
  // Las borradas sí han contestado: no cuentan como fallo. Sin la portada no se sabe qué se repite en toda la web.
  const fiables = paginas[0]?.url === casa && paginas.length >= (lista.length - idas) * 0.7;
  if (vistas.has(casa)) vistas.add(raiz);
  let salud: Salud | null = null;
  const conn = connectorFor(site);
  if (conn && cuentaSalud(site.env?.version)) salud = await llamar<Salud>(dep.http ?? (await connection(tenantId)).http, conn, '/salud', {}).catch(() => null);
  if (!fiables && !salud) return { paginas: 0, salud: false, fallos: 0 };
  const mapa = fiables ? await leerMapas(casa, fetcher, pausa, dep.signal) : null;
  if (dep.signal?.aborted) return null;
  const enlaces = run && mapa?.hreflang === false && idiomasSueltos(filas, casa).length ? await enlacesDeIdioma(run.id) : [];
  const mas: Ademas = { filas, venden: todas.slice(1).filter((p) => p.vende).map((p) => p.url), mapa, enlaces, preguntas, visitados, muestra, ...(fiables ? await medidos(paginas[0].html, dep.contenedor ?? contenedor) : {}) };
  if (salud?.formularios) {
    const dominios = [...new Set(salud.formularios.flatMap((f) => dominiosDe(f.destino_oculto)))].slice(0, 20);
    mas.destinos = new Map(await Promise.all(dominios.map(async (d) => [d, await (dep.recibe ?? recibe)(d).catch(() => null)] as const)));
  }
  mas.correoLlega = correoDe(site).ultima?.ok === true;
  // El conector dice si hay un plugin de cookies. Si esta vez no ha contestado, no se sabe.
  if (conn && cuentaSalud(site.env?.version) && !salud && mas.permiso !== true) mas.permiso = null;
  const traducir = sinTraducir(filas, casa, mas.venden ?? []);
  // Una página que esta vez no salió en el rastreo no se da por traducida: se abre, y solo se cierra si ya no existe.
  const perdidas = fiables && traducir ? (await db.selectDistinct({ url: findings.url }).from(findings).where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, site.projectId), eq(findings.kind, 'web.sin_traducir'), eq(findings.status, 'abierto'), isNotNull(findings.url))).limit(100)).flatMap((f) => (f.url && !filas.some((x) => mismaUrl(x.url, f.url!)) ? [{ url: f.url, vende: false }] : [])).slice(0, 12) : [];
  const otra = await bajar(perdidas, fetcher, pausa, dep.signal);
  const yaNoEsta = (url: string) => otra.vistas.has(url) && !otra.paginas.some((p) => p.url === url);
  const sinTraducirAun = (url: string | null) => !traducir || url === null || (!filas.some((f) => mismaUrl(f.url, url)) && !yaNoEsta(url)) || traducir.quedan.some((u) => mismaUrl(u, url));
  const deTienda = fiables && /woocommerce/i.test(paginas[0].html) ? await mirarTienda(casa, dep.json ?? leerJson, pausa, (urls) => bajar(urls, fetcher, pausa, dep.signal), dep.signal) : 'cerrada';
  if (dep.signal?.aborted) return null;
  // Con catálogo, los textos de la tienda los dice el catálogo. Si esta semana no ha contestado, se abre lo que se vea, pero no se cierra nada.
  const catalogo = deTienda === 'cerrada' ? null : deTienda;
  const loDice = (kind: string) => DE_GOOGLE.includes(kind) || DE_CATALOGO.includes(kind) || (DE_LOS_DOS.includes(kind) && catalogo !== null && !catalogo.porPaginas.has(kind));
  const fallos = diagnosticar(fiables ? paginas : [], salud, dep.hoy ?? new Date(), mas).filter((f) => !loDice(f.kind));
  fallos.push(...(catalogo?.fallos ?? []));
  // Si ahora parece un escaparate, los que no se podían comprar siguen igual: no se dan por arreglados.
  const sinPrecio = catalogo?.escaparate ? new Set((await db.select({ url: findings.url }).from(findings).where(and(eq(findings.projectId, site.projectId), eq(findings.kind, 'web.producto_incompleto'), eq(findings.status, 'abierto'), sql`${findings.evidence}->>'detalle' ILIKE ${`%${SIN_COMPRA}%`}`))).map((f) => f.url)) : null;
  const cierraCatalogo = (f: { kind: string; url: string | null }) => DE_GOOGLE.includes(f.kind) ? catalogo?.datos.includes(f.kind) === true : catalogo?.entero === true && !(f.kind === 'web.producto_incompleto' && sinPrecio?.has(f.url));
  const agotados = fiables ? await mirarAgotados({ tenantId, projectId: site.projectId, siteId: site.id, casa, runId: run?.id ?? null, hoy: dep.hoy ?? new Date(), bajar: (urls) => bajar(urls, fetcher, pausa, dep.signal) }) : null;
  if (dep.signal?.aborted) return null;
  fallos.push(...(agotados?.fallos ?? []));
  const seguro = salud?.plugins ? await mirarPlugins(salud, dep.seguridad ?? consultarFuente, dep.seguridad ? 0 : 300, dep.signal) : null;
  if (dep.signal?.aborted) return null;
  fallos.push(...(seguro?.fallos ?? []));
  const ciegos = new Set(aCiegas(mas));
  // Detrás del cartel de «Próximamente» no se ve la página: lo que le faltaba le sigue faltando.
  const cerradas = new Set(paginas.filter((p) => esCartel(p.html)).map((p) => p.url));
  const tapada = (f: { kind: string; url: string | null }) => f.kind !== 'web.tienda_cerrada' && (f.url ? cerradas.has(f.url) : cerradas.has(casa) && !DEL_PLUGIN.has(f.kind));
  await syncFindings(tenantId, site.projectId, DIAGNOSTICO, fallos, mirados(fiables, salud), (f) => (tapada(f) || seguro?.dudosos.has(f.dedupeKey) ? false : loDice(f.kind) ? cierraCatalogo(f) : deTienda === null && DE_LOS_DOS.includes(f.kind) ? false : [DE_MAS, EN_GOOGLE].includes(f.kind) ? Boolean(agotados?.resuelto(f.kind, f.url)) : !ciegos.has(f.kind) && !(f.kind === 'web.sin_traducir' && sinTraducirAun(f.url)) && (!f.url || SIN_ABRIR.includes(f.kind) || vistas.has(f.url))));
  if (deTienda === null) await logOperation(tenantId, site.id, { kind: 'catálogo', status: 'aviso', summary: 'El catálogo de la tienda no ha contestado. Brain solo ha mirado unas cuantas páginas.', by: 'Brain' });
  await emitReview({ tenantId, projectId: site.projectId });
  return { paginas: paginas.length, salud: Boolean(salud), fallos: fallos.length };
}

const anotar = (id: string) => db.update(webSites).set({ env: sql`coalesce(${webSites.env}, '{}'::jsonb) || jsonb_build_object('diagnostico', ${new Date().toISOString()}::text)` }).where(eq(webSites.id, id));

export async function diagnosticoSemanal(tenantId: string, latido: () => Promise<unknown>, signal?: AbortSignal): Promise<{ webs: number; fallos: number; sinMirar: number }> {
  const r = { webs: 0, fallos: 0, sinMirar: 0 };
  const s = await getWebSettings(tenantId);
  if (!s.enabled || s.mode !== 'real') return r;
  const rows = await db.select({ site: webSites }).from(webSites).innerJoin(projects, eq(projects.id, webSites.projectId)).where(and(eq(webSites.tenantId, tenantId), eq(projects.tenantId, tenantId), eq(webSites.kind, 'wordpress'), isNotNull(webSites.checkedAt)));
  for (const { site } of rows) {
    if (signal?.aborted) break;
    const ultimo = Date.parse(String((site.env as Record<string, unknown> | null)?.diagnostico ?? ''));
    if (ultimo > Date.now() - CADA_MS) continue;
    await latido();
    const d = await diagnosticarWeb(tenantId, site, { signal }).catch((e) => (console.error('[web.diagnostico]', site.domain, e instanceof Error ? e.message : e), null));
    if (!d || (!d.paginas && !d.salud)) { r.sinMirar++; continue; }
    await anotar(site.id);
    r.webs++;
    r.fallos += d.fallos;
  }
  return r;
}

/** El botón «Revisar la web»: la misma pasada de la semana, ya. */
export async function revisarAhora(tenantId: string, siteId: string, by: string): Promise<string> {
  const site = await getSite(tenantId, siteId);
  if (!site) throw new WebError('Esa web no existe.');
  if (!site.projectId || !site.checkedAt) throw new WebError('Falta ponerla en un proyecto y pulsar «Probar conexión».');
  const s = await getWebSettings(tenantId);
  if (!s.enabled) throw new WebError('El módulo Web está apagado: lo enciende un administrador en Ajustes.');
  if (s.mode !== 'real') throw new WebError('Las webs están en modo simulado: no se abre ninguna.');
  const r = await enqueueJob({ tenantId, kind: DIAGNOSTICO, payload: { siteId, by }, scopeType: 'proyecto', scopeId: site.projectId, priority: 4, dedupeKey: `${DIAGNOSTICO}:${siteId}` });
  return r.created ? 'Brain la está revisando. Recarga en unos minutos: el resultado sale en el historial.' : 'Ya la está revisando.';
}
async function revisarUna(tenantId: string, siteId: string, by: string, signal?: AbortSignal): Promise<{ fallos: number }> {
  const site = await getSite(tenantId, siteId);
  if (!site) return { fallos: 0 };
  const d = await diagnosticarWeb(tenantId, site, { signal });
  const bien = Boolean(d && (d.paginas || d.salud));
  if (bien) await anotar(site.id);
  await logOperation(tenantId, site.id, { kind: 'revisión', status: bien ? 'ok' : 'error', summary: bien ? `Revisada: ${d!.fallos === 0 ? 'nada por mejorar' : d!.fallos === 1 ? 'una cosa por mejorar' : `${d!.fallos} cosas por mejorar`}.${d!.fallos ? ' Están en Salud web, dentro del proyecto.' : ''}` : 'La web no ha contestado bien. Prueba más tarde.', by });
  return { fallos: d?.fallos ?? 0 };
}

let hecho = false;
export function registerWebDiagnostico(): void {
  if (hecho) return;
  hecho = true;
  for (const t of TIPOS) registerFindingKind({ kind: t.kind, title: t.title, explain: t.explain, severityDefault: t.severity });
  registerJobKind({ kind: DIAGNOSTICO, timeoutS: 900, maxConcurrent: 1, maxAttempts: 1, run: async (ctx, p) => typeof p?.siteId === 'string' ? revisarUna(ctx.tenantId, p.siteId, String(p.by ?? 'Brain'), ctx.signal) : diagnosticoSemanal(ctx.tenantId, () => ctx.heartbeat().catch(() => undefined), ctx.signal) });
  // Pasa cada día y mira solo las webs que llevan una semana sin mirarse.
  registerProcess({ key: DIAGNOSTICO, scopeType: 'cuenta', label: 'Diagnóstico de las webs conectadas', defaultEveryMinutes: 1440, enqueue: () => ({ kind: DIAGNOSTICO, priority: 8 }) });
}
