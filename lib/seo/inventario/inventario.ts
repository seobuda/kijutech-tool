import 'server-only';

// SEO v2 · mapa de contenidos contra la base (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md §3 D1 y D9, §5). Junta el último
// rastreo propio, Search Console (90 días y los 90 anteriores), los temas, la demanda y los servicios del cliente, y guarda las
// páginas, las que se pisan, los enlaces que faltan y las propuestas de artículos. Sin IA y sin llamadas externas.
// - Repetirlo no duplica: todo va por clave única, en una transacción y con un candado por proyecto.
// - Lo que corrige una persona (`locked`, campo a campo) y lo que decide no se pisa.
// - Una página que falló al leerse o que un rastreo cortado no alcanzó se queda como estaba.
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, notInArray, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, crawlPages, crawlRuns, jobs, projects, seoArticles, seoBriefs, seoContentOverlaps, seoContentPages, seoCycleLines, seoCycles, seoCycleSlots, seoDemand, seoLinkSuggestions, seoPlanItems, seoTopics, type SeoArticle, type SeoContentOverlap, type SeoContentPage, type SeoOverlapSignals } from '@/lib/db/schema';
import { lastCrawl } from '@/lib/core/crawler';
import { normalizeUrl, sha1 } from '@/lib/core/crawl-extract';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { direccionDeAhora } from '@/lib/core/page-moves';
import { enqueueJob, registerJobKind, type JobTx } from '@/lib/core/jobs';
import type { DecayRow } from '@/lib/seo/contenido/rules';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { responsibles, teamPeople } from '@/lib/seo/equipo/equipo';
import { brandTokens } from '@/lib/seo/expediente/rules';
import { valueContext } from '@/lib/seo/mapa/mapa';
import type { WeekRow } from '@/lib/seo/mapa/rules';
import { confirmedFacts } from '@/lib/seo/posiciones/posiciones';
import { zoneTowns } from '@/lib/seo/posiciones/rules';
import { guardar, leerGuardado } from '@/lib/seo/paginas/datos';
import { CAMPO_VEREDICTOS, equivalenteDe, JUICIOS_JOB, nombraAlguna, QUITAN, traePublico, veredictoDe, type Veredicto } from '@/lib/seo/paginas/rules';
import { projectWebUrl } from '@/lib/seo/salud/audit';
import { isIndexable, type AuditPage } from '@/lib/seo/salud/audit-rules';
import {
  anchorConflicts,
  assignRoles,
  canMerge,
  classifyPage,
  cleanTitle,
  contentLinks,
  findOverlaps,
  INTENTS,
  keepFirst,
  missingLinks,
  PAGE_TYPES,
  pickProperty,
  proposeArticles,
  publishedOn,
  ROLES,
  staleProposal,
  urlKey,
  type AnchorConflict,
  type Fixed,
  type Intent,
  type LinkRow,
  type PageQuery,
  type PageType,
  type RawPage,
  type Role,
  ownBrand
} from '@/lib/seo/inventario/rules';

export const INVENTARIO_JOB = 'seo.inventario';
const SYSTEM = 'Brain';
const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const chunks = <T,>(l: T[], n = 200): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, (i + 1) * n));
const list = (v: (string | number)[]): SQL => sql.join(v.map((x) => sql`${x}`), sql`, `);

export class InventarioError extends Error {}

const lock = (tx: JobTx, projectId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`seo.inventario:${projectId}`}))`);

// --- Lectura ------------------------------------------------------------------------------------------------------------------

type CrawlData = {
  startedAt: Date;
  finishedAt: Date;
  /** El rastreo se cortó por el tope: que falte una página no significa que ya no exista. */
  truncated: boolean;
  pages: Omit<RawPage, 'inlinks' | 'clicks' | 'queries' | 'fixed'>[];
  /** Clave de dirección → qué se vio. `error`: fallo temporal, no se saca ninguna conclusión. */
  state: Map<string, 'ok' | 'fuera' | 'error'>;
  links: LinkRow[];
};

/** Enlaces del contenido del último rastreo, llevados a su página final (redirecciones, canónicas y variantes con «/»). */
async function readLinks(runId: string, pages: { url: string; urlHash: string; redirectTo: string | null; canonical: string | null }[], alive: Set<string>): Promise<LinkRow[]> {
  const byHash = new Map(pages.map((p) => [p.urlHash, p]));
  const aliveByKey = new Map(pages.filter((p) => alive.has(p.urlHash)).map((p) => [urlKey(p.url), p.urlHash]));
  const resolve = (hash: string): string => {
    let h = hash;
    for (let i = 0; i < 5; i++) {
      const p = byHash.get(h);
      if (!p || alive.has(h)) return h;
      const same = aliveByKey.get(urlKey(p.url));
      if (same) return same;
      const next = p.redirectTo ?? p.canonical;
      const url = next ? normalizeUrl(next, p.url) : null;
      if (!url) return h;
      h = aliveByKey.get(urlKey(url)) ?? sha1(url);
    }
    return h;
  };
  const rows = (await db.execute(sql`SELECT DISTINCT from_hash, to_hash, anchor FROM crawl_links WHERE run_id = ${runId} AND NOT nofollow AND from_hash <> to_hash`)) as unknown as { from_hash: string; to_hash: string; anchor: string | null }[];
  return contentLinks([...rows].map((r) => ({ from: resolve(r.from_hash), to: resolve(r.to_hash), anchor: r.anchor })), alive.size);
}

/** `light`: sin los datos estructurados, que pesan y solo sirven para clasificar. */
async function readCrawl(projectId: string, light = false): Promise<CrawlData | null> {
  const run = await lastCrawl(projectId);
  if (!run) return null;
  const rows = await db
    .select({ url: crawlPages.url, urlHash: crawlPages.urlHash, statusCode: crawlPages.statusCode, contentType: crawlPages.contentType, redirectTo: crawlPages.redirectTo, canonical: crawlPages.canonical, robotsMeta: crawlPages.robotsMeta, xRobots: crawlPages.xRobots, title: crawlPages.title, h1: crawlPages.h1, headings: crawlPages.headings, words: crawlPages.wordCount, simhash: crawlPages.simhash, schemaTypes: crawlPages.schemaTypes, jsonld: light ? sql<unknown>`null` : crawlPages.jsonld, inSitemap: crawlPages.inSitemap })
    .from(crawlPages)
    .where(eq(crawlPages.runId, run.id));
  const state: CrawlData['state'] = new Map();
  const byKey = new Map<string, (typeof rows)[number]>();
  for (const p of rows) {
    const key = urlKey(p.url);
    // Página propia: HTML, responde y no dice que la buena sea otra. Con «noindex» entra, marcada.
    if (isIndexable({ ...p, robotsMeta: null, xRobots: null } as unknown as AuditPage)) {
      const cur = byKey.get(key);
      if (!cur || Number(p.inSitemap) > Number(cur.inSitemap) || (p.inSitemap === cur.inSitemap && p.url < cur.url)) byKey.set(key, p);
      state.set(key, 'ok');
    } else if (state.get(key) !== 'ok') state.set(key, !p.statusCode || p.statusCode === 429 || p.statusCode >= 500 ? 'error' : 'fuera');
  }
  const pages = [...byKey.values()].map((p) => {
    const h = p.headings as { h2?: string[]; h3?: string[] } | null;
    return { url: p.url, urlHash: p.urlHash, title: p.title?.trim() || null, h1: p.h1?.find((x) => x.trim())?.trim() ?? null, headings: [...(h?.h2 ?? []), ...(h?.h3 ?? [])].slice(0, 60), words: p.words, simhash: p.simhash, schemaTypes: p.schemaTypes ?? [], jsonld: p.jsonld, isHome: new URL(p.url).pathname === '/' && !new URL(p.url).search, indexable: isIndexable(p as unknown as AuditPage) };
  });
  const links = await readLinks(run.id, rows, new Set(pages.map((p) => p.urlHash)));
  // Las que han cambiado de dirección después de esta lectura entran ya con la de ahora.
  const ahora = await direccionDeAhora(projectId, run.startedAt ?? run.createdAt);
  const nuevo = new Map<string, string>();
  const movidas = pages.flatMap((p) => {
    const url = ahora(p.url);
    if (url === p.url) return [p];
    nuevo.set(p.urlHash, sha1(url));
    state.delete(urlKey(p.url));
    if (state.get(urlKey(url)) === 'ok') return [];
    state.set(urlKey(url), 'ok');
    return [{ ...p, url, urlHash: sha1(url) }];
  });
  const h = (x: string) => nuevo.get(x) ?? x;
  return { startedAt: run.startedAt ?? run.createdAt, finishedAt: run.finishedAt ?? run.createdAt, truncated: run.pagesDone >= run.maxPages, pages: movidas, state, links: nuevo.size ? links.map((l) => ({ ...l, from: h(l.from), to: h(l.to) })) : links };
}

type Metrics = { url: string; clicks: number; impressions: number; pos: number | null; prevClicks: number; prevImpressions: number; prevPos: number | null; yoy: number | null; queries: PageQuery[] };
type GscData = { siteUrl: string; hasYear: boolean; from: string; to: string; pages: Map<string, Metrics>; weeks: WeekRow[] };

async function readSearchConsole(tenantId: string, projectId: string): Promise<GscData | null> {
  const [props, web] = await Promise.all([gscPropertiesForProject(tenantId, projectId), projectWebUrl(tenantId, projectId)]);
  const prop = pickProperty(props, web);
  if (!prop) return null;
  const to = prop.lastDate!;
  const from = addDays(to, -89);
  const prev = addDays(to, -179);
  const [yFrom, yTo] = [addDays(to, -364 - 89), addDays(to, -364)];
  const hasYear = Boolean(prop.firstDate && prop.firstDate <= yFrom);
  const where = sql`d.property_id = ${prop.id} AND d.search_type = 1`;
  const totals = (await db.execute(sql`
    SELECT p.url,
      coalesce(sum(d.clicks) FILTER (WHERE d.date >= ${from}::date), 0)::int AS c, coalesce(sum(d.impressions) FILTER (WHERE d.date >= ${from}::date), 0)::int AS i,
      coalesce(sum(d.pos_sum) FILTER (WHERE d.date >= ${from}::date), 0)::float AS s,
      coalesce(sum(d.clicks) FILTER (WHERE d.date BETWEEN ${prev}::date AND ${from}::date - 1), 0)::int AS pc, coalesce(sum(d.impressions) FILTER (WHERE d.date BETWEEN ${prev}::date AND ${from}::date - 1), 0)::int AS pi,
      coalesce(sum(d.pos_sum) FILTER (WHERE d.date BETWEEN ${prev}::date AND ${from}::date - 1), 0)::float AS ps,
      coalesce(sum(d.clicks) FILTER (WHERE d.date BETWEEN ${yFrom}::date AND ${yTo}::date), 0)::int AS yc
    FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id
    WHERE ${where} AND d.date <= ${to}::date AND (d.date >= ${prev}::date OR d.date BETWEEN ${yFrom}::date AND ${yTo}::date)
    GROUP BY p.url`)) as unknown as { url: string; c: number; i: number; s: number; pc: number; pi: number; ps: number; yc: number }[];
  const queries = (await db.execute(sql`
    SELECT p.url, q.query, sum(d.clicks)::int AS c, sum(d.impressions)::int AS i, sum(d.pos_sum)::float AS s, coalesce(sum(d.impressions) FILTER (WHERE d.date > ${addDays(to, -28)}::date), 0)::int AS r
    FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id JOIN gsc_queries q ON q.id = d.query_id
    WHERE ${where} AND d.date BETWEEN ${from}::date AND ${to}::date
    GROUP BY p.url, q.query HAVING sum(d.impressions) >= 5 ORDER BY 4 DESC LIMIT 60000`)) as unknown as { url: string; query: string; c: number; i: number; s: number; r: number }[];
  // Las variantes de una dirección («http», «www», «/» final) se suman en la misma página.
  type Acc = Metrics & { s: number; ps: number; q: Map<string, { c: number; i: number; s: number; r: number }> };
  const acc = new Map<string, Acc>();
  const ahora = await direccionDeAhora(projectId);
  for (const t of totals) {
    const url = ahora(t.url);
    const k = urlKey(url);
    const a = acc.get(k) ?? { url, clicks: 0, impressions: 0, pos: null, prevClicks: 0, prevImpressions: 0, prevPos: null, yoy: hasYear ? 0 : null, queries: [], s: 0, ps: 0, q: new Map() };
    a.clicks += Number(t.c);
    a.impressions += Number(t.i);
    a.s += Number(t.s);
    a.prevClicks += Number(t.pc);
    a.prevImpressions += Number(t.pi);
    a.ps += Number(t.ps);
    if (a.yoy !== null) a.yoy += Number(t.yc);
    acc.set(k, a);
  }
  const shared = new Map<string, { keys: Set<string>; i: number }>();
  for (const q of queries) {
    const k = urlKey(ahora(q.url));
    const a = acc.get(k);
    if (!a) continue;
    const cur = a.q.get(q.query) ?? { c: 0, i: 0, s: 0, r: 0 };
    a.q.set(q.query, { c: cur.c + Number(q.c), i: cur.i + Number(q.i), s: cur.s + Number(q.s), r: cur.r + Number(q.r) });
    const sh = shared.get(q.query) ?? { keys: new Set<string>(), i: 0 };
    sh.keys.add(k);
    sh.i += Number(q.i);
    shared.set(q.query, sh);
  }
  for (const a of acc.values()) {
    a.pos = a.impressions ? a.s / a.impressions : null;
    a.prevPos = a.prevImpressions ? a.ps / a.prevImpressions : null;
    a.queries = [...a.q].map(([query, x]) => ({ query, clicks: x.c, impressions: x.i, position: x.i ? x.s / x.i : null, recent: x.r })).sort((x, y) => y.impressions - x.impressions).slice(0, 300);
  }
  // Semana a semana, solo para las búsquedas que se reparten varias páginas (¿se turnan el primer puesto?).
  const multi = [...shared].filter(([, x]) => x.keys.size > 1 && x.i >= 50).sort((a, b) => b[1].i - a[1].i).slice(0, 1000).map(([q]) => q);
  const weeks = multi.length
    ? ((await db.execute(sql`
        SELECT q.query, p.url AS page, to_char(date_trunc('week', d.date), 'YYYY-MM-DD') AS week, sum(d.impressions)::int AS i, sum(d.pos_sum)::float AS s
        FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id JOIN gsc_queries q ON q.id = d.query_id
        WHERE ${where} AND d.date BETWEEN ${from}::date AND ${to}::date AND q.property_id = ${prop.id} AND q.query IN (${list(multi)})
        GROUP BY 1, 2, 3`)) as unknown as { query: string; page: string; week: string; i: number; s: number }[])
    : [];
  return { siteUrl: prop.siteUrl, from, to, hasYear, pages: acc, weeks: [...weeks].map((w) => ({ query: w.query, page: ahora(w.page), week: w.week, impressions: Number(w.i), posSum: Number(w.s) })) };
}

// --- Construir ----------------------------------------------------------------------------------------------------------------

export type InventorySources = { crawledAt: string | null; crawlTruncated: boolean; searchConsoleTo: string | null; searchConsoleSite: string | null; topics: number; services: number };
export type InventoryResult = { pages: number; created: number; inactive: number; overlaps: { open: number; resolved: number }; links: { proposed: number; done: number }; proposals: { created: number; retired: number }; sources: InventorySources };

const LOCKS = ['pageType', 'intent', 'role', 'parentId'] as const;
type LockField = (typeof LOCKS)[number];

/** Rehace el mapa de contenidos de un proyecto. Con lo que haya: sin rastreo usa Search Console, y al revés. */
export async function buildInventory(tenantId: string, projectId: string, now = new Date()): Promise<InventoryResult> {
  const [p] = await db.select({ clientId: projects.clientId, clientName: clients.name, aliases: clients.aliases, offerings: clients.offerings }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new InventarioError('Proyecto no encontrado');
  const [crawl, gsc, value, facts, topics, demand] = await Promise.all([
    readCrawl(projectId),
    readSearchConsole(tenantId, projectId),
    valueContext(tenantId, projectId, p.clientId, p.offerings),
    confirmedFacts(projectId),
    db.select({ topicKey: seoTopics.topicKey, name: seoTopics.name, url: seoTopics.url, metrics: seoTopics.metrics }).from(seoTopics).where(and(eq(seoTopics.projectId, projectId), eq(seoTopics.tenantId, tenantId), eq(seoTopics.status, 'activo'))).orderBy(desc(sql`coalesce((${seoTopics.metrics}->>'impresiones')::float, 0)`)).limit(500),
    db.select().from(seoDemand).where(and(eq(seoDemand.projectId, projectId), eq(seoDemand.tenantId, tenantId), ne(seoDemand.status, 'descartada')))
  ]);
  // Solo los servicios: hay temas que se llaman como el cliente (la portada) y se llevarían la marca por delante.
  const brand = ownBrand(brandTokens([p.clientName ?? '', ...((p.aliases as string[] | null) ?? [])]), value.services);
  const zones = zoneTowns(typeof facts.zona === 'string' ? facts.zona : null);
  const intents = new Map(demand.filter((d) => d.intent).map((d) => [d.keywordKey, d.intent]));
  const topicOf = new Map(topics.filter((t) => t.url).map((t) => [urlKey(t.url!), t]));
  const sources: InventorySources = { crawledAt: crawl?.finishedAt.toISOString() ?? null, crawlTruncated: crawl?.truncated ?? false, searchConsoleTo: gsc?.to ?? null, searchConsoleSite: gsc?.siteUrl ?? null, topics: topics.length, services: value.services.length };

  return db.transaction(async (tx) => {
    await lock(tx, projectId);
    const existing = await tx.select().from(seoContentPages).where(and(eq(seoContentPages.projectId, projectId), eq(seoContentPages.tenantId, tenantId)));
    const rowByKey = new Map<string, SeoContentPage>();
    for (const r of [...existing].sort((a, b) => Number(a.active) - Number(b.active))) rowByKey.set(urlKey(r.url), r);

    // 1) Qué páginas hay: las del rastreo; las de Search Console si no hay rastreo o se cortó; y las guardadas que esta vez no
    //    se pudieron comprobar, que se tienen en cuenta pero no se reescriben.
    const base: Omit<RawPage, 'inlinks' | 'clicks' | 'queries' | 'fixed'>[] = [...(crawl?.pages ?? [])];
    const keys = new Set(base.map((x) => urlKey(x.url)));
    const blank = { headings: [], simhash: null, schemaTypes: [], jsonld: null };
    const kept = new Set<string>();
    for (const [key, r] of rowByKey) {
      const st = crawl?.state.get(key);
      if (!r.active || keys.has(key) || st === 'fuera' || (crawl && !crawl.truncated && st === undefined)) continue;
      keys.add(key);
      kept.add(r.urlHash);
      base.push({ ...blank, url: r.url, urlHash: r.urlHash, title: r.title, h1: r.h1, words: r.words, isHome: key.endsWith('/') && !key.slice(0, -1).includes('/'), indexable: r.indexable });
    }
    if (gsc && (!crawl || crawl.truncated)) {
      for (const [key, m] of gsc.pages) {
        const url = normalizeUrl(m.url, m.url);
        if (!url || keys.has(key) || m.impressions < 10 || crawl?.state.has(key)) continue;
        keys.add(key);
        base.push({ ...blank, url, urlHash: sha1(url), title: null, h1: null, words: null, isHome: new URL(url).pathname === '/', indexable: true });
      }
    }
    const hashByKey = new Map(base.map((x) => [urlKey(x.url), x.urlHash]));
    const rowById = new Map(existing.map((r) => [r.id, r]));
    const linkers = new Map<string, Set<string>>();
    for (const l of crawl?.links ?? []) linkers.set(l.to, (linkers.get(l.to) ?? new Set<string>()).add(l.from));

    const raw: RawPage[] = base.map((x) => {
      const key = urlKey(x.url);
      const row = rowByKey.get(key);
      const m = gsc?.pages.get(key);
      const fixed: Fixed = {};
      if (row?.locked.includes('pageType')) fixed.pageType = row.pageType as PageType;
      if (row?.locked.includes('intent')) fixed.intent = row.intent as Intent | null;
      if (row?.locked.includes('role')) fixed.role = row.role as Role;
      if (row?.locked.includes('parentId')) {
        const parent = row.parentId ? rowById.get(row.parentId) : null;
        fixed.parentHash = parent ? (hashByKey.get(urlKey(parent.url)) ?? null) : null;
      }
      return { ...x, inlinks: crawl && !kept.has(x.urlHash) ? (linkers.get(x.urlHash)?.size ?? 0) : (row?.inlinks ?? null), clicks: gsc ? (m?.clicks ?? 0) : null, queries: m?.queries ?? [], fixed };
    });
    const tienda = raw.some((x) => /\/(producto|product|producte|produit)\//i.test(x.url)) || raw.filter((x) => x.schemaTypes.includes('Product')).length >= 3;
    const classified = raw.map((x) => classifyPage(x, { value, brand, tienda, intentOf: (q) => intents.get(keywordKey(q)) }));

    // 1b) Qué hacer con cada artículo: el juicio de Brain (o de una persona) y las cifras. Se decide antes que los papeles y los
    //     enlaces, porque una página que sobra ni es pilar, ni se enlaza, ni se mejora.
    const [briefs, articles, joins, slots, orders, guardado] = await Promise.all([
      tx.select({ keyword: seoBriefs.keyword, targetUrl: seoBriefs.targetUrl, status: seoBriefs.status }).from(seoBriefs).where(and(eq(seoBriefs.projectId, projectId), ne(seoBriefs.status, 'archivado'))),
      tx.select().from(seoArticles).where(and(eq(seoArticles.projectId, projectId), eq(seoArticles.tenantId, tenantId))),
      tx.select({ a: seoContentOverlaps.pageA, b: seoContentOverlaps.pageB }).from(seoContentOverlaps).where(and(eq(seoContentOverlaps.projectId, projectId), eq(seoContentOverlaps.tenantId, tenantId), eq(seoContentOverlaps.status, 'decidido'), ne(seoContentOverlaps.decision, 'dejar'))),
      tx.select({ url: seoCycleSlots.targetUrl }).from(seoCycleSlots).innerJoin(seoCycles, eq(seoCycles.id, seoCycleSlots.cycleId)).innerJoin(seoCycleLines, eq(seoCycleLines.id, seoCycleSlots.lineId)).where(and(eq(seoCycleSlots.projectId, projectId), eq(seoCycleSlots.tenantId, tenantId), eq(seoCycles.status, 'activo'), ne(seoCycleLines.playbook, 'enlazado_interno'), inArray(seoCycleSlots.status, ['previsto', 'aprobado', 'encargado']))),
      tx.select({ urls: seoPlanItems.urls, technique: seoPlanItems.technique, status: seoPlanItems.status, updatedAt: seoPlanItems.updatedAt }).from(seoPlanItems).where(and(eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.tenantId, tenantId), inArray(seoPlanItems.status, ['aprobada', 'hecha']))),
      leerGuardado(tenantId, projectId, tx)
    ]);
    const urlOfId = (id: string | null) => rowById.get(id ?? '')?.url;
    const decided = articles.filter((a) => a.decision === 'aprobada' || (a.decision === 'descartada' && a.decidedAt) || a.briefId);
    const taken = new Set([...briefs.map((b) => keywordKey(b.keyword)), ...decided.map((a) => a.dedupeKey)]);
    const enMarcha = decided.filter((a) => a.decision === 'aprobada' && a.kind === 'nuevo').map((a) => ({ keyword: a.keyword, title: a.title }));
    const takenUrls = new Set([...briefs.filter((b) => b.status !== 'usado').map((b) => b.targetUrl), ...decided.filter((a) => a.decision === 'aprobada').flatMap((a) => [urlOfId(a.targetPageId), urlOfId(a.mergePageId)])].filter((u): u is string => Boolean(u)).map(urlKey));
    // Encargadas para quitar: siguen fuera hasta que un repaso deje de verlas (un mes de margen tras darse por hechas).
    const encargadas = new Set(orders.filter((o) => QUITAN.has(o.technique) && (o.status === 'aprobada' || now.getTime() - o.updatedAt.getTime() < 30 * DAY)).flatMap((o) => o.urls.map(urlKey)));
    // Un trabajo de toda la web (títulos, imágenes…) no protege a cada página; uno pensado para ella, sí. Ponerle enlaces no
    // cuenta: puede ser justo lo que se encargó antes de saber que sobraba.
    const ocupadas = new Set([...takenUrls, ...encargadas, ...joins.flatMap((o) => [urlOfId(o.a), urlOfId(o.b)]), ...slots.map((s) => s.url), ...orders.filter((o) => o.status === 'aprobada' && o.urls.length === 1 && o.technique !== 'enlazado_interno').map((o) => o.urls[0])].filter((u): u is string => Boolean(u)).map(urlKey));
    const conEnlaces = new Set(orders.filter((o) => o.status === 'aprobada' && o.technique === 'enlazado_interno').flatMap((o) => o.urls.map(urlKey)));
    const total = classified.reduce((s, x) => s + (x.clicks ?? 0), 0);
    const juicioDe = (x: { url: string }) => {
      const id = rowByKey.get(urlKey(x.url))?.id ?? '';
      return { id, j: guardado.juicios[id] ?? null, p: guardado.correcciones[id]?.d ?? null };
    };
    const comparable = (x: (typeof classified)[number]) => ({ urlHash: x.urlHash, titulo: cleanTitle(x), clicks: x.clicks, busquedas: new Set(x.queries.filter((q) => q.impressions >= 10).map((q) => q.query)) });
    const destinos = classified.filter((x) => {
      const { j, p } = juicioDe(x);
      const ajena = p === 'no' || (p !== 'si' && j?.q === 'ajeno');
      return x.indexable && !x.utility && !encargadas.has(urlKey(x.url)) && (!ajena || traePublico(x.clicks ?? 0, total));
    }).map(comparable);
    const veredictos: Record<string, Veredicto> = {};
    const fuera = new Set(classified.filter((x) => encargadas.has(urlKey(x.url))).map((x) => x.urlHash));
    const reescribir = new Map<string, string>();
    for (const x of classified) {
      const { id, j, p } = juicioDe(x);
      if (!id || x.pageType !== 'articulo' || !x.indexable || (!j && !p)) continue;
      const key = urlKey(x.url);
      const m = gsc?.pages.get(key);
      const v = veredictoDe(
        { titulo: cleanTitle(x), url: x.url, clicks: x.clicks, impressions: gsc ? (m?.impressions ?? 0) : null, position: m?.pos ?? null, antes: m?.prevImpressions ?? 0, anoPasado: m ? m.yoy : gsc?.hasYear ? 0 : null, publishedOn: publishedOn(x.jsonld) ?? rowByKey.get(key)?.publishedOn ?? null, conocidaDesde: rowByKey.get(key)?.createdAt.toISOString().slice(0, 10) ?? null },
        { juicio: j?.q ?? null, motivo: j?.m ?? '', persona: p, respetar: guardado.contexto?.entendido?.respetar.map((r) => r.texto) ?? [], ocupada: ocupadas.has(key), total, equivalente: equivalenteDe(comparable(x), destinos), hoy: now.toISOString().slice(0, 10) }
      );
      if (!v) continue;
      // Con el contexto cambiado y sin leer no se sabe si pide respetarla: no se propone quitar nada hasta leerlo.
      if ((v.a === 'retirar' || v.a === 'redirigir') && guardado.contexto && !guardado.contexto.entendido) {
        veredictos[id] = { a: 'esperar', m: 'Brain tiene que leer antes el contexto del proyecto' };
        continue;
      }
      const destino = v.to ? classified.find((d) => d.urlHash === v.to) : null;
      const to = destino ? rowByKey.get(urlKey(destino.url))?.id : undefined;
      // Sin fila todavía, la página de destino no se puede enseñar ni encargar: se espera al siguiente repaso.
      if (v.a === 'redirigir' && !to) continue;
      // Si la que responde a lo mismo es una página de servicio, «no se vende» no cuadra: que lo diga una persona.
      if (v.a === 'redirigir' && p !== 'no' && (destino!.pageType === 'transaccional' || destino!.isHome) && !nombraAlguna(guardado.contexto?.vigente?.noVende.map((n) => n.texto) ?? [], cleanTitle(x))) {
        veredictos[id] = { a: 'esperar', m: `Puede que sí se venda: la web tiene página de servicio, «${cleanTitle(destino!).slice(0, 80)}»` };
        continue;
      }
      const quita = v.a === 'retirar' || v.a === 'redirigir';
      veredictos[id] = { a: v.a, m: quita && conEnlaces.has(key) ? `${v.m.replace(/[.\s]+$/, '')}. Su tarea de enlaces ya no hace falta: ciérrala antes` : v.m, ...(to ? { to } : {}) };
      if (v.a === 'retirar' || v.a === 'redirigir') fuera.add(x.urlHash);
      if (v.a === 'reescribir') reescribir.set(x.urlHash, v.m);
    }
    await guardar(tx, { tenantId, projectId, field: CAMPO_VEREDICTOS, source: 'ia', value: veredictos });
    const pages = assignRoles(classified, { servicios: value.services, zonas: zones, fuera });

    // 2) Guardar las páginas.
    const seenAt = crawl?.finishedAt ?? now;
    const write = pages.filter((x) => !kept.has(x.urlHash));
    const takenHash = new Set(existing.map((r) => r.urlHash));
    for (const x of write) {
      // La misma página con otra forma de escribir su dirección conserva su fila (y lo que se decidió sobre ella).
      const row = rowByKey.get(urlKey(x.url));
      if (row && row.urlHash !== x.urlHash && !takenHash.has(x.urlHash)) await tx.update(seoContentPages).set({ url: x.url, urlHash: x.urlHash }).where(eq(seoContentPages.id, row.id));
    }
    const ex = (c: string) => sql.raw(`excluded."${c}"`);
    for (const part of chunks(write)) {
      await tx
        .insert(seoContentPages)
        .values(
          part.map((x) => {
            const key = urlKey(x.url);
            const m = gsc?.pages.get(key);
            const t = topicOf.get(key);
            const row = rowByKey.get(key);
            return {
              tenantId,
              projectId,
              url: x.url,
              urlHash: x.urlHash,
              title: x.title,
              h1: x.h1,
              pageType: x.pageType,
              intent: x.intent,
              role: x.role,
              topic: t?.name.slice(0, 200) ?? null,
              topicKey: t?.topicKey ?? null,
              mainQuery: x.mainQuery?.slice(0, 300) ?? null,
              service: x.service?.slice(0, 200) ?? null,
              clicks: x.clicks,
              impressions: gsc ? (m?.impressions ?? 0) : null,
              position: m?.pos ?? null,
              clicksPrev: gsc ? (m?.prevClicks ?? 0) : null,
              metricsTo: gsc?.to ?? null,
              publishedOn: publishedOn(x.jsonld),
              words: x.words,
              inlinks: x.inlinks,
              indexable: x.indexable,
              reasons: x.reasons,
              classifiedBy: row?.locked.length ? 'persona' : 'reglas',
              active: true,
              seenAt,
              updatedAt: now
            };
          })
        )
        .onConflictDoUpdate({
          target: [seoContentPages.projectId, seoContentPages.urlHash],
          set: { url: ex('url'), title: ex('title'), h1: ex('h1'), pageType: ex('page_type'), intent: ex('intent'), role: ex('role'), topic: ex('topic'), topicKey: ex('topic_key'), mainQuery: ex('main_query'), service: ex('service'), clicks: ex('clicks'), impressions: ex('impressions'), position: ex('position'), clicksPrev: ex('clicks_prev'), metricsTo: ex('metrics_to'), publishedOn: ex('published_on'), words: ex('words'), inlinks: ex('inlinks'), indexable: ex('indexable'), reasons: ex('reasons'), classifiedBy: ex('classified_by'), active: ex('active'), seenAt: ex('seen_at'), updatedAt: ex('updated_at') }
        });
    }
    const current = await tx.select({ id: seoContentPages.id, urlHash: seoContentPages.urlHash, active: seoContentPages.active, parentId: seoContentPages.parentId }).from(seoContentPages).where(eq(seoContentPages.projectId, projectId));
    const idOf = new Map(current.map((r) => [r.urlHash, r.id]));
    const hashOf = new Map(current.map((r) => [r.id, r.urlHash]));
    const inMap = new Set(pages.map((x) => x.urlHash));
    const gone = current.filter((r) => r.active && !inMap.has(r.urlHash)).map((r) => r.id);
    if (gone.length) await tx.update(seoContentPages).set({ active: false, updatedAt: now }).where(inArray(seoContentPages.id, gone));
    const parentNow = new Map(current.map((r) => [r.id, r.parentId]));
    for (const x of write) {
      const id = idOf.get(x.urlHash)!;
      const parentId = x.parentHash ? (idOf.get(x.parentHash) ?? null) : null;
      if (parentNow.get(id) !== parentId) await tx.update(seoContentPages).set({ parentId }).where(eq(seoContentPages.id, id));
    }

    // 3) Páginas que se pisan. `updated_at` lleva la fecha del dato: así una tarea hecha no se da por mal con un rastreo viejo.
    const found = findOverlaps(pages.filter((x) => !fuera.has(x.urlHash)), { brand, zones, weeks: gsc?.weeks, hasSearchConsole: Boolean(gsc) });
    const pair = (a: string, b: string) => (a < b ? [a, b] : [b, a]); // los uuid en minúsculas ordenan igual que en Postgres
    const oldOverlaps = await tx.select().from(seoContentOverlaps).where(and(eq(seoContentOverlaps.projectId, projectId), eq(seoContentOverlaps.tenantId, tenantId)));
    const overlapOf = new Map(oldOverlaps.map((o) => [`${o.pageA}|${o.pageB}`, o]));
    const stillThere = new Set<string>();
    const undecided: typeof found = [];
    const dataAt = sql`greatest(${seoContentOverlaps.updatedAt}, ${seenAt.toISOString()}::timestamp)`;
    for (const o of found) {
      const [pageA, pageB] = pair(idOf.get(o.a)!, idOf.get(o.b)!);
      const cur = overlapOf.get(`${pageA}|${pageB}`);
      stillThere.add(`${pageA}|${pageB}`);
      if (!cur) await tx.insert(seoContentOverlaps).values({ tenantId, projectId, pageA, pageB, score: o.score, signals: o.signals, suggestion: o.suggestion });
      else await tx.update(seoContentOverlaps).set({ score: o.score, signals: o.signals, suggestion: o.suggestion, status: cur.decision ? 'decidido' : 'abierto', updatedAt: dataAt }).where(eq(seoContentOverlaps.id, cur.id));
      if (!cur?.decision) undecided.push(o);
    }
    let resolved = 0;
    for (const o of oldOverlaps) {
      if (o.status === 'resuelto' || stillThere.has(`${o.pageA}|${o.pageB}`)) continue;
      const unsure = [o.pageA, o.pageB].some((id) => kept.has(hashOf.get(id) ?? ''));
      // Sin Search Console no se puede decir que hayan dejado de compartir búsquedas, salvo que falte una de las dos.
      const missing = [o.pageA, o.pageB].some((id) => !inMap.has(hashOf.get(id) ?? ''));
      if (!missing && (unsure || (!gsc && (o.signals.queries?.length ?? 0) > 0))) continue;
      await tx.update(seoContentOverlaps).set({ status: 'resuelto', updatedAt: now }).where(eq(seoContentOverlaps.id, o.id));
      resolved++;
    }

    // 4) Enlaces que faltan (solo con rastreo: sin él no se sabe qué enlaza con qué).
    const linkCount = { proposed: 0, done: 0 };
    if (crawl) {
      const saved = await tx.select().from(seoLinkSuggestions).where(and(eq(seoLinkSuggestions.projectId, projectId), eq(seoLinkSuggestions.tenantId, tenantId)));
      const present = new Set(crawl.links.map((l) => `${l.from}|${l.to}`));
      const k = (r: { fromPage: string; toPage: string }) => `${hashOf.get(r.fromPage)}|${hashOf.get(r.toPage)}`;
      const missing = missingLinks(pages, crawl.links, saved.filter((s) => s.status !== 'descartado').map((s) => ({ from: hashOf.get(s.fromPage) ?? '', to: hashOf.get(s.toPage) ?? '', anchor: s.anchor })), brand, fuera, saved.filter((s) => s.status === 'descartado').map(k)).filter((l) => !kept.has(l.from));
      const wanted = new Map(missing.map((l) => [`${l.from}|${l.to}`, l]));
      const drop: string[] = [];
      for (const s of saved) {
        const key = k(s);
        const w = wanted.get(key);
        wanted.delete(key);
        if (s.status === 'descartado') continue;
        const set = (v: Partial<typeof seoLinkSuggestions.$inferInsert>) => tx.update(seoLinkSuggestions).set({ ...v, updatedAt: now }).where(eq(seoLinkSuggestions.id, s.id));
        if (present.has(key)) {
          linkCount.done++;
          if (s.status !== 'hecho') await set({ status: 'hecho' });
        } else if (s.status === 'hecho') {
          // Lo marcó una persona: solo un rastreo posterior puede decir que sigue faltando.
          // Comparado con su inicio: pudo leer la página antes de que se pusiera el enlace.
          if (w && s.updatedAt < crawl.startedAt) {
            linkCount.proposed++;
            await set({ anchor: w.anchor, kind: w.kind, reason: w.reason, priority: w.priority, status: 'propuesto' });
          } else linkCount.done++;
        } else if (w) {
          linkCount.proposed++;
          if (s.anchor !== w.anchor || s.kind !== w.kind || s.reason !== w.reason || s.priority !== w.priority) await set({ anchor: w.anchor, kind: w.kind, reason: w.reason, priority: w.priority });
        } else if (!kept.has(hashOf.get(s.fromPage) ?? '') && !kept.has(hashOf.get(s.toPage) ?? '')) drop.push(s.id); // sugerencia sin decidir que ya no aplica
        else linkCount.proposed++;
      }
      if (drop.length) await tx.delete(seoLinkSuggestions).where(inArray(seoLinkSuggestions.id, drop));
      for (const part of chunks([...wanted.values()])) await tx.insert(seoLinkSuggestions).values(part.map((l) => ({ tenantId, projectId, fromPage: idOf.get(l.from)!, toPage: idOf.get(l.to)!, anchor: l.anchor.slice(0, 200), kind: l.kind, reason: l.reason, priority: l.priority }))).onConflictDoNothing();
      linkCount.proposed += wanted.size;
    }

    // 5) Propuestas de artículos. Lo decidido no se toca; lo que retiró Brain (sin fecha de decisión) puede volver.
    const decay: DecayRow[] = gsc ? pages.flatMap((x) => {
      const m = gsc.pages.get(urlKey(x.url));
      return m ? [{ url: x.url, cur: m.clicks, prev: m.prevClicks, yoy: m.yoy, posCur: m.pos, posPrev: m.prevPos, impCur: m.impressions, impPrev: m.prevImpressions }] : [];
    }) : [];
    const proposals = proposeArticles({
      pages,
      overlaps: undecided,
      topics: topics.map((t) => ({ ...t, metrics: t.metrics as Record<string, unknown> })),
      ideas: demand.filter((d) => d.origin === 'idea').map((d) => ({ keyword: d.keyword, volume: d.volume, intent: d.intent, pageType: d.pageType, topicKey: d.topicKey })),
      decay,
      value,
      brand,
      zones,
      taken,
      enMarcha,
      takenUrls: new Set([...takenUrls, ...pages.filter((x) => fuera.has(x.urlHash)).map((x) => urlKey(x.url))]),
      reescribir,
      fuera
    });
    const page = (h: string | null) => (h ? (idOf.get(h) ?? null) : null);
    const known = new Set(articles.map((a) => a.dedupeKey));
    const open = and(isNull(seoArticles.briefId), or(eq(seoArticles.decision, 'propuesta'), and(eq(seoArticles.decision, 'descartada'), isNull(seoArticles.decidedAt))));
    for (const x of proposals) {
      const v = { kind: x.kind, title: x.title, keyword: x.keyword, topicKey: x.topicKey, intent: x.intent, role: x.role, pillarPageId: page(x.pillar), servicePageId: page(x.service), targetPageId: page(x.target), mergePageId: page(x.merge), why: x.why, evidence: x.evidence, value: x.value };
      await tx.insert(seoArticles).values({ tenantId, projectId, dedupeKey: x.dedupeKey, ...v }).onConflictDoUpdate({ target: [seoArticles.projectId, seoArticles.dedupeKey], set: { ...v, decision: 'propuesta', decidedBy: null, updatedAt: now }, setWhere: open });
    }
    const produced = new Set(proposals.map((x) => x.dedupeKey));
    const mergeable = new Set(undecided.map((o) => [o.a, o.b].sort().join('|')));
    const retired = articles.filter((a) => a.decision === 'propuesta' && !a.briefId && !produced.has(a.dedupeKey) && staleProposal({ kind: a.kind, keyword: a.keyword, dedupeKey: a.dedupeKey, target: hashOf.get(a.targetPageId ?? '') ?? null, merge: hashOf.get(a.mergePageId ?? '') ?? null }, { pages, zones, taken, enMarcha, mergeable }));
    if (retired.length) await tx.update(seoArticles).set({ decision: 'descartada', decidedBy: SYSTEM, updatedAt: now }).where(inArray(seoArticles.id, retired.map((a) => a.id)));

    return {
      pages: pages.length,
      created: write.filter((x) => !rowByKey.has(urlKey(x.url))).length,
      inactive: gone.length,
      overlaps: { open: undecided.length, resolved },
      links: linkCount,
      proposals: { created: proposals.filter((x) => !known.has(x.dedupeKey)).length, retired: retired.length },
      sources
    };
  });
}

// --- Decisiones de una persona --------------------------------------------------------------------------------------------------

export type Res = { ok: true; id: string } | { ok: false; error: string };
const fail = (error: string): Res => ({ ok: false, error });

export type PagePatch = { pageType?: PageType; intent?: Intent | null; role?: Role; parentId?: string | null; automatic?: true };
/** Corrige una página. Cada campo tocado queda bloqueado; `automatic` devuelve todos al cálculo. */
export async function correctPage(tenantId: string, projectId: string, pageId: string, patch: PagePatch): Promise<Res> {
  if (patch.pageType !== undefined && !PAGE_TYPES.includes(patch.pageType)) return fail('Tipo no válido');
  if (patch.role !== undefined && !ROLES.includes(patch.role)) return fail('Papel no válido');
  if (patch.intent != null && !INTENTS.includes(patch.intent)) return fail('Intención no válida');
  return db.transaction(async (tx) => {
    await lock(tx, projectId);
    const mine = and(eq(seoContentPages.id, pageId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.tenantId, tenantId));
    const [row] = await tx.select().from(seoContentPages).where(mine).limit(1);
    if (!row) return fail('Página no encontrada');
    if (patch.automatic) {
      await tx.update(seoContentPages).set({ locked: [], classifiedBy: 'reglas', updatedAt: new Date() }).where(mine);
      return { ok: true, id: row.id };
    }
    const locked = new Set<LockField>(row.locked.filter((x): x is LockField => (LOCKS as readonly string[]).includes(x)));
    const next = { pageType: row.pageType as PageType, intent: row.intent, role: row.role as Role, parentId: row.parentId };
    if (patch.pageType !== undefined && patch.pageType !== next.pageType) {
      next.pageType = patch.pageType;
      locked.add('pageType');
      // El papel acompaña al tipo mientras no se elija a mano.
      if (patch.role === undefined && !locked.has('role')) next.role = patch.pageType === 'transaccional' ? 'servicio' : 'suelta';
    }
    if (patch.intent !== undefined && patch.intent !== next.intent) {
      next.intent = patch.intent;
      locked.add('intent');
    }
    if (patch.role !== undefined && patch.role !== next.role) {
      next.role = patch.role;
      locked.add('role');
    }
    if (next.pageType === 'transaccional' && (next.role === 'pilar' || next.role === 'satelite')) return fail('Una página de servicio no puede ser pilar ni satélite: cambia antes su tipo');
    // La portada puede hacer de página de servicio (la pone Brain): corregirle otra cosa no lo cambia.
    if (next.pageType !== 'transaccional' && next.role === 'servicio' && row.role !== 'servicio') return fail('Para que sea de servicio, cambia antes su tipo');
    if (patch.parentId !== undefined && patch.parentId !== next.parentId) {
      if (patch.parentId) {
        const [parent] = await tx.select({ id: seoContentPages.id, role: seoContentPages.role }).from(seoContentPages).where(and(eq(seoContentPages.id, patch.parentId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.active, true))).limit(1);
        if (!parent || parent.id === row.id) return fail('Esa página pilar no está en el mapa');
        const fits = next.role === 'satelite' ? ['pilar', 'servicio'].includes(parent.role) : next.role === 'pilar' && parent.role === 'servicio';
        if (!fits) return fail('Esa página no puede ir por encima de esta');
      }
      next.parentId = patch.parentId;
      locked.add('parentId');
    }
    if (next.role === 'servicio' || next.role === 'suelta') {
      next.parentId = null;
      locked.delete('parentId');
    }
    await tx.update(seoContentPages).set({ ...next, locked: [...locked], classifiedBy: locked.size ? 'persona' : 'reglas', updatedAt: new Date() }).where(mine);
    return { ok: true, id: row.id };
  });
}

/** Unir, diferenciar o dejar dos páginas; null deshace la decisión. Solo la apunta: el trabajo sale como tarea. */
export async function decideOverlap(tenantId: string, projectId: string, id: string, decision: 'unir' | 'diferenciar' | 'dejar' | null, by: string, note?: string | null): Promise<Res> {
  return db.transaction(async (tx) => {
    await lock(tx, projectId);
    const [o] = await tx.select().from(seoContentOverlaps).where(and(eq(seoContentOverlaps.id, id), eq(seoContentOverlaps.projectId, projectId), eq(seoContentOverlaps.tenantId, tenantId))).limit(1);
    if (!o) return fail('No se encuentran esas dos páginas');
    if (o.status === 'resuelto') return fail('Estas dos páginas ya no se pisan. Recarga la página.');
    if (decision === 'unir') {
      const two = await tx.select({ pageType: seoContentPages.pageType }).from(seoContentPages).where(and(inArray(seoContentPages.id, [o.pageA, o.pageB]), eq(seoContentPages.tenantId, tenantId)));
      if (two.length !== 2 || !canMerge(two[0] as { pageType: PageType }, two[1] as { pageType: PageType })) return fail('Un artículo y una página de servicio no se unen: diferéncialos');
    }
    const now = new Date();
    await tx.update(seoContentOverlaps).set(decision ? { status: 'decidido', decision, decidedBy: by.slice(0, 120), decidedAt: now, note: note?.trim().slice(0, 1000) || null, updatedAt: now } : { status: 'abierto', decision: null, decidedBy: null, decidedAt: null, note: null, updatedAt: now }).where(eq(seoContentOverlaps.id, o.id));
    return { ok: true, id: o.id };
  });
}

export async function setLinkStatus(tenantId: string, projectId: string, id: string, status: 'propuesto' | 'hecho' | 'descartado'): Promise<Res> {
  return db.transaction(async (tx) => {
    await lock(tx, projectId);
    const [r] = await tx.update(seoLinkSuggestions).set({ status, updatedAt: new Date() }).where(and(eq(seoLinkSuggestions.id, id), eq(seoLinkSuggestions.projectId, projectId), eq(seoLinkSuggestions.tenantId, tenantId))).returning({ id: seoLinkSuggestions.id });
    return r ? { ok: true, id: r.id } : fail('Ese enlace ya no está en la lista. Recarga la página.');
  });
}

/** Aprobar o descartar una propuesta (o recuperar una descartada). Solo decide y asigna: el brief lo prepara el módulo de artículos. */
export async function decideProposal(tenantId: string, projectId: string, id: string, decision: 'aprobada' | 'descartada' | 'propuesta', by: string): Promise<Res> {
  const who = decision === 'aprobada' ? (await responsibles(tenantId, projectId)).articles : null;
  return db.transaction(async (tx) => {
    await lock(tx, projectId);
    if (decision === 'aprobada') {
      // El trimestre pudo preparar ya un brief de lo mismo: aprobar otro pagaría dos veces y sacaría dos páginas iguales.
      const [a] = await tx.select({ keyword: seoArticles.keyword }).from(seoArticles).where(and(eq(seoArticles.id, id), eq(seoArticles.projectId, projectId), eq(seoArticles.tenantId, tenantId))).limit(1);
      const briefs = a ? await tx.select({ k: seoBriefs.keyword }).from(seoBriefs).where(and(eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId), notInArray(seoBriefs.status, ['archivado', 'usado']))) : [];
      if (a && briefs.some((b) => keywordKey(b.k) === keywordKey(a.keyword))) return fail('Ya hay un brief de esta búsqueda: sigue desde Artículos → Briefs.');
    }
    const now = new Date();
    const [r] = await tx
      .update(seoArticles)
      .set({ decision, decidedBy: decision === 'propuesta' ? null : by.slice(0, 120), decidedAt: decision === 'propuesta' ? null : now, updatedAt: now, ...(who ? { assigneeId: sql`coalesce(${seoArticles.assigneeId}, ${who}::uuid)` } : {}) })
      .where(and(eq(seoArticles.id, id), eq(seoArticles.projectId, projectId), eq(seoArticles.tenantId, tenantId), eq(seoArticles.decision, decision === 'propuesta' ? 'descartada' : 'propuesta')))
      .returning({ id: seoArticles.id });
    return r ? { ok: true, id: r.id } : fail('Esa propuesta ya se decidió. Recarga la página.');
  });
}

// --- Pantalla -------------------------------------------------------------------------------------------------------------------

export type PageView = Pick<SeoContentPage, 'id' | 'url' | 'title' | 'h1' | 'parentId' | 'topic' | 'mainQuery' | 'service' | 'clicks' | 'clicksPrev' | 'impressions' | 'position' | 'words' | 'inlinks' | 'indexable' | 'reasons' | 'locked' | 'publishedOn'> & { pageType: PageType; role: Role; intent: Intent | null };
export type OverlapView = { id: string; score: number; suggestion: string; status: string; decision: string | null; decidedBy: string | null; signals: SeoOverlapSignals; keep: PageView; drop: PageView; mergeable: boolean };
export type LinkView = { id: string; from: PageView; to: PageView; anchor: string; kind: string; reason: string; priority: number; status: string };
export type ArticleView = Pick<SeoArticle, 'id' | 'kind' | 'title' | 'keyword' | 'intent' | 'role' | 'why' | 'evidence' | 'value' | 'decision' | 'plannedOn' | 'pillarPageId' | 'servicePageId' | 'targetPageId' | 'mergePageId'> & { assigneeName: string | null };
export type ContentMap = {
  project: { id: string; name: string };
  sources: { crawledAt: string | null; crawlTruncated: boolean; crawlRunning: boolean; crawlFailed: boolean; searchConsoleTo: string | null; builtAt: string | null; building: boolean; buildFailed: boolean };
  pages: PageView[];
  overlaps: OverlapView[];
  links: LinkView[];
  proposals: ArticleView[];
  /** Descartadas por una persona (se pueden recuperar). */
  discarded: ArticleView[];
  approved: ArticleView[];
  /** Quién lleva los artículos si se aprueba una propuesta. */
  articlesOwner: string | null;
};

const pageView = (r: SeoContentPage): PageView => ({ id: r.id, url: r.url, title: r.title, h1: r.h1, parentId: r.parentId, topic: r.topic, mainQuery: r.mainQuery, service: r.service, clicks: r.clicks, clicksPrev: r.clicksPrev, impressions: r.impressions, position: r.position, words: r.words, inlinks: r.inlinks, indexable: r.indexable, reasons: r.reasons, locked: r.locked, publishedOn: r.publishedOn, pageType: r.pageType as PageType, role: r.role as Role, intent: r.intent as Intent | null });

/** Todo lo que pinta la pantalla, de tablas propias. null si el proyecto no es de la cuenta. */
export async function getContentMap(tenantId: string, projectId: string): Promise<ContentMap | null> {
  const [p] = await db.select({ id: projects.id, name: projects.name, clientName: clients.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return null;
  const [pages, overlaps, links, articles, people, who, run, [latest], props, web, [job]] = await Promise.all([
    db.select().from(seoContentPages).where(and(eq(seoContentPages.projectId, projectId), eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.active, true))).orderBy(sql`${seoContentPages.clicks} DESC NULLS LAST`, asc(seoContentPages.url)),
    db.select().from(seoContentOverlaps).where(and(eq(seoContentOverlaps.projectId, projectId), eq(seoContentOverlaps.tenantId, tenantId), ne(seoContentOverlaps.status, 'resuelto'))).orderBy(desc(seoContentOverlaps.score)),
    db.select().from(seoLinkSuggestions).where(and(eq(seoLinkSuggestions.projectId, projectId), eq(seoLinkSuggestions.tenantId, tenantId))).orderBy(asc(seoLinkSuggestions.priority), asc(seoLinkSuggestions.createdAt)),
    db.select().from(seoArticles).where(and(eq(seoArticles.projectId, projectId), eq(seoArticles.tenantId, tenantId), or(ne(seoArticles.decision, 'descartada'), isNotNull(seoArticles.decidedAt)))).orderBy(desc(seoArticles.value), asc(seoArticles.title)),
    teamPeople(tenantId),
    responsibles(tenantId, projectId),
    lastCrawl(projectId),
    db.select({ status: crawlRuns.status }).from(crawlRuns).where(and(eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'))).orderBy(desc(crawlRuns.createdAt)).limit(1),
    gscPropertiesForProject(tenantId, projectId),
    projectWebUrl(tenantId, projectId),
    db.select({ status: jobs.status }).from(jobs).where(and(eq(jobs.tenantId, tenantId), eq(jobs.kind, INVENTARIO_JOB), eq(jobs.scopeId, projectId))).orderBy(desc(jobs.createdAt)).limit(1)
  ]);
  const view = new Map(pages.map((r) => [r.id, pageView(r)]));
  const names = new Map(people.map((x) => [x.id, x.name]));
  const article = (a: SeoArticle): ArticleView => ({ id: a.id, kind: a.kind, title: a.title, keyword: a.keyword, intent: a.intent, role: a.role, why: a.why, evidence: a.evidence, value: a.value, decision: a.decision, plannedOn: a.plannedOn, pillarPageId: a.pillarPageId, servicePageId: a.servicePageId, targetPageId: a.targetPageId, mergePageId: a.mergePageId, assigneeName: a.assigneeId ? (names.get(a.assigneeId) ?? null) : null });
  const built = pages.reduce<Date | null>((m, r) => (!m || r.updatedAt > m ? r.updatedAt : m), null);
  return {
    project: { id: p.id, name: p.clientName ?? p.name },
    sources: {
      crawledAt: (run?.finishedAt ?? run?.createdAt)?.toISOString() ?? null,
      crawlTruncated: Boolean(run && run.pagesDone >= run.maxPages),
      crawlRunning: latest?.status === 'pendiente' || latest?.status === 'en_curso',
      crawlFailed: latest?.status === 'error',
      searchConsoleTo: pickProperty(props, web)?.lastDate ?? null,
      builtAt: built?.toISOString() ?? null,
      building: job?.status === 'pendiente' || job?.status === 'en_curso',
      buildFailed: job?.status === 'fallido'
    },
    pages: [...view.values()],
    overlaps: overlaps.flatMap((o: SeoContentOverlap) => {
      const [a, b] = [view.get(o.pageA), view.get(o.pageB)];
      if (!a || !b) return [];
      const [keep, drop] = keepFirst(a, b);
      return [{ id: o.id, score: o.score, suggestion: o.suggestion, status: o.status, decision: o.decision, decidedBy: o.decidedBy, signals: o.signals, keep, drop, mergeable: canMerge(a, b) }];
    }),
    links: links.flatMap((l) => {
      const [from, to] = [view.get(l.fromPage), view.get(l.toPage)];
      return from && to ? [{ id: l.id, from, to, anchor: l.anchor, kind: l.kind, reason: l.reason, priority: l.priority, status: l.status }] : [];
    }),
    proposals: articles.filter((a) => a.decision === 'propuesta').map(article),
    discarded: articles.filter((a) => a.decision === 'descartada').slice(0, 100).map(article),
    approved: articles.filter((a) => a.decision === 'aprobada').map(article),
    articlesOwner: who.articles ? (names.get(who.articles) ?? null) : null
  };
}

export type ConflictView = { anchor: string; targets: { url: string; from: number }[] };
/** El mismo texto de enlace hacia páginas distintas, leído del último rastreo (solo lo pide la vista de enlaces). */
export async function getAnchorConflicts(tenantId: string, projectId: string): Promise<ConflictView[]> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  const crawl = p ? await readCrawl(projectId, true) : null;
  if (!crawl) return [];
  const url = new Map(crawl.pages.map((x) => [x.urlHash, x.url]));
  return anchorConflicts(crawl.links, (h) => url.has(h)).map((c: AnchorConflict) => ({ anchor: c.anchor, targets: c.targets.map((t) => ({ url: url.get(t.to)!, from: t.from })) }));
}

// --- Cola -----------------------------------------------------------------------------------------------------------------------

/** Pide rehacer el mapa. Si ya hay uno en la cola, no se crea otro. */
export async function enqueueInventory(tenantId: string, projectId: string, por?: 'juicios'): Promise<{ id: string; created: boolean }> {
  return enqueueJob({ tenantId, kind: INVENTARIO_JOB, payload: { projectId, ...(por ? { por } : {}) }, scopeType: 'proyecto', scopeId: projectId, priority: 5, dedupeKey: `${INVENTARIO_JOB}:${projectId}${por ? `:${por}` : ''}` });
}
/** Pide juzgar los artículos nuevos o cambiados (paginas.ts). Si no hay ninguno, no llama a la IA. */
export async function enqueueJuicios(tenantId: string, projectId: string): Promise<void> {
  await enqueueJob({ tenantId, kind: JUICIOS_JOB, payload: { projectId }, scopeType: 'proyecto', scopeId: projectId, priority: 5, dedupeKey: `${JUICIOS_JOB}:${projectId}` });
}

let registered = false;
export function registerInventarioJobs(): void {
  if (registered) return;
  registered = true;
  registerJobKind({ kind: INVENTARIO_JOB, timeoutS: 300, maxConcurrent: 1, maxAttempts: 2, run: async (ctx, payload) => {
    const projectId = String(payload.projectId ?? '');
    const r = await buildInventory(ctx.tenantId, projectId);
    // El que piden los propios juicios no vuelve a pedirlos: se quedarían dando vueltas.
    if (payload.por !== 'juicios') await enqueueJuicios(ctx.tenantId, projectId).catch((e) => console.error('[seo] juzgar páginas:', projectId, e instanceof Error ? e.message : e));
    return r;
  } });
}
