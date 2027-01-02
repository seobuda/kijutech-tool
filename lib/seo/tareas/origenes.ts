import 'server-only';

// SEO · desde qué páginas se enlaza. Muchos hallazgos dicen a dónde lleva un enlace; para arreglarlo hay que saber dónde está.
// Sale del último rastreo, sin volver a mirar la web.
import { and, desc, eq, gte, ilike, inArray, lte, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { crawlLinks, crawlPages, interventions, seoChangeLog, seoContentPages, type CrawlRun, type SeoPlanItem } from '@/lib/db/schema';
import { isGenericAnchor } from '@/lib/core/anclas';
import { sha1 } from '@/lib/core/crawl-extract';
import { lastCrawl } from '@/lib/core/crawler';
import { cleanTitle, urlKey } from '@/lib/seo/inventario/rules';
import { paginasQueSobran } from '@/lib/seo/paginas/datos';
import { noDebePosicionar } from '@/lib/seo/salud/audit-rules';
import { elegirVecinas, type PaginaRed, type Refuerzo } from '@/lib/seo/tareas/reforzar';

export type Hallado = { kind: string; severity: string; url: string | null; evidence: unknown };
/** El motor no admite más de una vez; lo que falte vuelve a salir en el siguiente repaso de la web. */
export const MAX_ORIGENES = 200;
const e = (h: Hallado) => (h.evidence ?? {}) as Record<string, unknown>;
const texto = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

type Enlazada = { url: string; to: string; anchor: string | null; /** Está en la cabecera, el menú o el pie: sale en casi toda la web. */ fijo: boolean };
/** Un enlace repetido en más de media web es del menú o del pie: no está en el contenido de ninguna página. */
const delMenu = (veces: number, paginas: number) => veces > Math.max(5, paginas / 2);
async function todosHacia(run: CrawlRun, hacia: string[], soloNofollow = false): Promise<Enlazada[]> {
  const de = new Map(hacia.map((u) => [sha1(u), u]));
  if (!de.size) return [];
  const rows = await db
    .selectDistinct({ url: crawlPages.url, to: crawlLinks.toHash, anchor: crawlLinks.anchor })
    .from(crawlLinks)
    .innerJoin(crawlPages, and(eq(crawlPages.runId, crawlLinks.runId), eq(crawlPages.urlHash, crawlLinks.fromHash)))
    .where(and(eq(crawlLinks.runId, run.id), soloNofollow ? eq(crawlLinks.nofollow, true) : undefined, inArray(crawlLinks.toHash, [...de.keys()]), ne(crawlLinks.fromHash, crawlLinks.toHash)))
    .orderBy(crawlPages.url);
  const clave = (r: { to: string; anchor: string | null }) => `${r.to}|${r.anchor ?? ''}`;
  const veces = new Map<string, number>();
  for (const r of rows) veces.set(clave(r), (veces.get(clave(r)) ?? 0) + 1);
  return rows.map((r) => ({ url: r.url, to: de.get(r.to)!, anchor: r.anchor, fijo: delMenu(veces.get(clave(r))!, run.pagesDone) }));
}
const enlacesHacia = async (...a: Parameters<typeof todosHacia>) => (await todosHacia(...a)).filter((r) => !r.fijo);
function porPagina(rows: { url: string; to: string }[]): { url: string; to: string[] }[] {
  const out = new Map<string, Set<string>>();
  for (const r of rows) out.set(r.url, (out.get(r.url) ?? new Set()).add(r.to));
  return [...out].slice(0, MAX_ORIGENES).map(([url, to]) => ({ url, to: [...to] }));
}
const rastreo = (item: Pick<SeoPlanItem, 'projectId'>) => lastCrawl(item.projectId);
/** Las páginas del último rastreo que contestan bien, las menos profundas primero. */
export async function paginasVivas(item: SeoPlanItem): Promise<string[]> {
  const run = await rastreo(item);
  if (!run) return [];
  return (await db.select({ url: crawlPages.url }).from(crawlPages).where(and(eq(crawlPages.runId, run.id), eq(crawlPages.statusCode, 200), ilike(crawlPages.contentType, '%html%'))).orderBy(sql`${crawlPages.depth} asc nulls last`, crawlPages.url).limit(MAX_ORIGENES)).map((r) => r.url);
}

export async function paginasConNofollow(item: SeoPlanItem, hs: Hallado[]): Promise<{ url: string; to: string[] }[]> {
  const hacia = hs.flatMap((h) => (e(h).top as { url?: unknown }[] | undefined) ?? []).flatMap((x) => texto(x.url) ?? []);
  const run = hacia.length ? await rastreo(item) : null;
  return run ? porPagina(await enlacesHacia(run, hacia, true)) : [];
}

/** Desde dónde se enlaza a direcciones que no existen. De un enlace fijo de toda la web basta una página de ejemplo, y va la primera. */
export async function desdeDonde(item: Pick<SeoPlanItem, 'projectId'>, rotas: string[]): Promise<Map<string, string[]>> {
  const run = rotas.length ? await rastreo(item) : null;
  const out = new Map<string, Set<string>>();
  const todos = run ? await todosHacia(run, rotas) : [];
  for (const r of todos.filter((x) => x.fijo)) if (!out.has(r.to)) out.set(r.to, new Set([r.url]));
  for (const r of todos.filter((x) => !x.fijo)) out.set(r.to, (out.get(r.to) ?? new Set()).add(r.url));
  return new Map([...out].map(([rota, urls]) => [rota, [...urls]]));
}

const TEMPORAL = new Set([302, 303, 307]);
/** Enlaces que dan un rodeo. Una redirección temporal no se toca: la dirección antigua volverá a valer. */
export async function paginasConRodeo(item: SeoPlanItem, hs: Hallado[]): Promise<{ url: string; from: string[]; fijo?: true }[]> {
  const suyos = hs.filter((h) => h.kind === 'seo.redirect_chain' || h.kind === 'seo.link_to_redirect').flatMap((h) => (h.url ? [{ vieja: h.url, saltos: [h.url, texto(e(h).to), texto(e(h).then)].flatMap((x) => x ?? []) }] : []));
  const run = suyos.length ? await rastreo(item) : null;
  if (!run) return [];
  const estados = await db.select({ hash: crawlPages.urlHash, status: crawlPages.statusCode }).from(crawlPages).where(and(eq(crawlPages.runId, run.id), inArray(crawlPages.urlHash, [...new Set(suyos.flatMap((x) => x.saltos.map(sha1)))])));
  const temporal = new Set(estados.filter((x) => TEMPORAL.has(x.status ?? 0)).map((x) => x.hash));
  const viejas = [...new Set(suyos.filter((x) => !x.saltos.some((s) => temporal.has(sha1(s)))).map((x) => x.vieja))];
  const todos = await todosHacia(run, viejas);
  const sueltos = porPagina(todos.filter((r) => !r.fijo)).map((p) => ({ url: p.url, from: p.to }));
  // Lo de la cabecera y el pie se cambia una vez: se mira en la página que más enseña.
  const fijos = porPagina(todos.filter((r) => r.fijo)).sort((a, b) => b.to.length - a.to.length)[0];
  return [...(fijos ? [{ url: fijos.url, from: fijos.to, fijo: true as const }] : []), ...sueltos].slice(0, MAX_ORIGENES);
}

/** Enlaces rotos a otras webs. `dns`: el dominio no existía en dos repasos seguidos. */
export async function paginasConSalientes(item: SeoPlanItem, hs: Hallado[]): Promise<{ url: string; rotos: { url: string; dns: boolean }[] }[]> {
  const rotos = hs.filter((h) => h.kind === 'seo.external_broken').flatMap((h) => { const url = texto(e(h).target); return url ? [{ url, dns: e(h).dns === true && h.severity !== 'info' }] : []; });
  const run = rotos.length ? await rastreo(item) : null;
  if (!run) return [];
  const out = new Map<string, { url: string; dns: boolean }[]>();
  for (const r of rotos) {
    const en = await db.select({ url: crawlPages.url }).from(crawlPages).where(and(eq(crawlPages.runId, run.id), eq(crawlPages.statusCode, 200), sql`${crawlPages.facts}->'ext' @> ${JSON.stringify([r.url])}::jsonb`)).orderBy(crawlPages.url);
    if (!delMenu(en.length, run.pagesDone)) for (const p of en) out.set(p.url, [...(out.get(p.url) ?? []), r]);
  }
  return [...out].slice(0, MAX_ORIGENES).map(([url, r]) => ({ url, rotos: r }));
}

/** Enlaces que dicen «aquí» o «leer más». Los que no llevan texto son imágenes: van por otro camino. */
export async function paginasConAnclasVacias(item: SeoPlanItem, hs: Hallado[]): Promise<{ url: string; to: string[] }[]> {
  const hacia = [...new Set(hs.filter((h) => h.kind === 'seo.anchor_generic').flatMap((h) => h.url ?? []))];
  const run = hacia.length ? await rastreo(item) : null;
  return run ? porPagina((await enlacesHacia(run, hacia)).filter((r) => r.anchor?.trim() && isGenericAnchor(r.anchor))) : [];
}

/** De esas páginas, las que están ocultas a Google o que el último repaso no pudo ver. A las demás les faltan enlaces. */
export async function ocultas(item: SeoPlanItem, urls: string[]): Promise<{ ocultas: string[]; visibles: string[] }> {
  const buenas = urls.filter((u) => !noDebePosicionar(u));
  const run = buenas.length ? await rastreo(item) : null;
  if (!run) return { ocultas: buenas, visibles: [] };
  const rows = await db.select({ hash: crawlPages.urlHash, status: crawlPages.statusCode, robots: crawlPages.robotsMeta, x: crawlPages.xRobots }).from(crawlPages).where(and(eq(crawlPages.runId, run.id), inArray(crawlPages.urlHash, buenas.map(sha1))));
  const ve = new Set(rows.filter((r) => r.status === 200 && !/noindex|none/i.test(`${r.robots ?? ''} ${r.x ?? ''}`)).map((r) => r.hash));
  return { ocultas: buenas.filter((u) => !ve.has(sha1(u))), visibles: buenas.filter((u) => ve.has(sha1(u))) };
}

/** Desde qué páginas enlazar a cada destino y con qué texto. */
export async function enlacesParaReforzar(item: SeoPlanItem, destinos: string[]): Promise<Refuerzo[]> {
  const [run, sobran, filas] = await Promise.all([
    rastreo(item),
    paginasQueSobran(item.tenantId, item.projectId),
    db.select().from(seoContentPages).where(and(eq(seoContentPages.tenantId, item.tenantId), eq(seoContentPages.projectId, item.projectId), eq(seoContentPages.active, true), eq(seoContentPages.indexable, true)))
  ]);
  if (!run) return [];
  const red: PaginaRed[] = filas.filter((p) => !sobran.has(urlKey(p.url)) && !noDebePosicionar(p.url)).map((p) => ({ url: p.url, titulo: cleanTitle(p), h1: p.h1 ?? '', busqueda: p.mainQuery }));
  const claves = new Set(destinos.map(urlKey));
  const suyas = red.filter((p) => claves.has(urlKey(p.url)));
  if (!suyas.length) return [];
  // Aquí cuenta también el menú: si ya enlaza desde ahí, enlazar desde el texto sigue sumando, pero no urge.
  const ya = await db.select({ de: crawlPages.url, a: crawlLinks.toHash }).from(crawlLinks).innerJoin(crawlPages, and(eq(crawlPages.runId, crawlLinks.runId), eq(crawlPages.urlHash, crawlLinks.fromHash))).where(and(eq(crawlLinks.runId, run.id), inArray(crawlLinks.toHash, suyas.map((p) => sha1(p.url)))));
  const porHash = new Map(suyas.map((p) => [sha1(p.url), p.url]));
  return elegirVecinas(suyas, red, new Set(ya.map((x) => `${urlKey(x.de)}|${urlKey(porHash.get(x.a)!)}`)));
}

const DIA = 86_400_000;
export type Tenia = { url: string; antes: { titulo?: string; descripcion?: string }; ahora: { titulo?: string; descripcion?: string } };
/**
 * El título y la descripción que tenían esas páginas antes de su último cambio, si fue poco antes de abrirse el trabajo. Lo que
 * cambió el equipo en un trabajo suyo no cuenta: fue a propósito. De los textos solo se guarda cuántas palabras había.
 */
export async function loQueTenian(item: SeoPlanItem, urls: string[]): Promise<Tenia[]> {
  if (!urls.length) return [];
  const [cambios, suyos] = await Promise.all([
    db.select().from(seoChangeLog).where(and(eq(seoChangeLog.tenantId, item.tenantId), eq(seoChangeLog.projectId, item.projectId), inArray(seoChangeLog.urlHash, urls.map(sha1)), inArray(seoChangeLog.field, ['title', 'meta_description']), gte(seoChangeLog.detectedAt, new Date(item.createdAt.getTime() - 120 * DIA)), lte(seoChangeLog.detectedAt, item.createdAt))).orderBy(desc(seoChangeLog.detectedAt), desc(seoChangeLog.id)),
    db.select({ urls: interventions.urls, at: interventions.doneAt }).from(interventions).where(and(eq(interventions.tenantId, item.tenantId), eq(interventions.projectId, item.projectId), eq(interventions.status, 'hecha')))
  ]);
  const aProposito = (c: (typeof cambios)[number]) => suyos.some((i) => i.at && i.at.getTime() > (c.prevObservedAt ?? c.detectedAt).getTime() - 14 * DIA && i.at.getTime() < c.detectedAt.getTime() + 14 * DIA && i.urls.some((u) => urlKey(u) === urlKey(c.url)));
  const out = new Map<string, Tenia>();
  const vistos = new Set<string>();
  for (const c of cambios) {
    const clave = `${c.urlHash}|${c.field}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    if (!c.before?.trim() || aProposito(c)) continue;
    const campo = c.field === 'title' ? 'titulo' : 'descripcion';
    const p = out.get(c.urlHash) ?? { url: c.url, antes: {}, ahora: {} };
    p.antes[campo] = c.before;
    p.ahora[campo] = c.after ?? '';
    out.set(c.urlHash, p);
  }
  return [...out.values()].slice(0, MAX_ORIGENES);
}
