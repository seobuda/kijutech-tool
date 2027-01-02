import 'server-only';

// SEO · Briefs de contenido (parte 9a, 27 nov 2026; docs/DISENO-SEO-CONTENIDO.md con la auditoría Opus). Un brief se pide
// a mano (tema o idea) y se prepara en la cola («seo.brief.build»): SERP real (la guardada o una en directo con el tope),
// como mucho 5 webs de la competencia legibles (respetando su robots.txt), su contenido principal (sin menú ni pie),
// subtemas, preguntas, palabras recomendadas, datos del cliente, enlazado interno sugerido y la nota de la página de
// destino. Sin IA. Al marcarlo «usado» con la URL publicada se registra la intervención (la parte 8 la mide).
import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, crawlPages, crawlRuns, projects, seoArticles, seoBriefs, seoContentPages, seoCycleLines, seoCycles, seoCycleSlots, seoDemand, seoDossierFacts, seoTopicQueries, seoTopics } from '@/lib/db/schema';
import { serpSource, workSource } from '@/lib/core/capabilities';
import { briefToText, type BriefData } from '@/lib/seo/contenido/brief-text';
import { extractMain, extractPage, sameSite, sha1 } from '@/lib/core/crawl-extract';
import { fetchPublic, readCapped } from '@/lib/core/net';
import { isAllowed, parseRobots } from '@/lib/core/robots';
import { enqueueJob, registerJobKind, type JobContext } from '@/lib/core/jobs';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { clickupOf } from '@/lib/seo/equipo/equipo';
import { markInterventionDone, recordIntervention, reopenIntervention } from '@/lib/core/interventions';
import { ConnectionError, createWordPressDraft, wordPressPostState } from '@/lib/core/connections';
import { EntradaError, entradasWeb, type EntradasDonde, type AlPublicar, type Categorias, type Portadas } from '@/lib/core/entradas';
import { draftHtml } from '@/lib/core/connections-rules';
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { encargoBase, notasRedactor, parseArticle, type Article } from '@/lib/seo/contenido/article-rules';
import { registerScheduled } from '@/lib/core/capabilities';
import { demoMode } from '@/lib/core/demo';
import { draftBlock, palabrasRepetidas, unconfirmed } from '@/lib/seo/articulos/rules';
import { demoArticle, demoBriefData, demoDraft } from '@/lib/seo/articulos/ejemplo';
import { host } from '@/lib/seo/expediente/rules';
import { vaPorTemas } from '@/lib/seo/expediente/semillas';
import { canSpend, recordDataSpend } from '@/lib/seo/gasto';
import { projectWebUrl } from '@/lib/seo/salud/audit';
import { esContacto } from '@/lib/seo/salud/audit-rules';
import { projectLocation } from '@/lib/seo/posiciones/posiciones';
import { zoneTowns } from '@/lib/seo/posiciones/rules';
import { envuelta, isNoise, keywordKey } from '@/lib/seo/demanda/rules';
import { indices, linkSuggestions, questions, recommendedWords, scorePage, subtopics, type CompetitorPage } from '@/lib/seo/contenido/rules';

const UA = 'Mozilla/5.0 (compatible; KijutechBot/1.0; +https://kijutech.com)';
const SERP_COST = 0.002;

export class BriefError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

async function readHtml(url: string, ms = 15_000): Promise<string | null> {
  try {
    const r = await fetchPublic(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(ms) });
    if ('error' in r) return null;
    if (!r.res.ok || !/html/i.test(r.res.headers.get('content-type') ?? '')) {
      void r.res.body?.cancel().catch(() => undefined);
      return null;
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(await readCapped(r.res, 600_000));
  } catch {
    return null;
  }
}

/** Solo http(s) en el puerto normal y de la web del proyecto. */
function ownPage(u: string, home: string | null): boolean {
  try {
    const x = new URL(u);
    return Boolean(home) && /^https?:$/.test(x.protocol) && (x.port === '' || x.port === '80' || x.port === '443') && sameSite(u, home!);
  } catch {
    return false;
  }
}

async function robotsAllows(url: string): Promise<boolean> {
  try {
    const u = new URL(url);
    const r = await fetchPublic(`${u.origin}/robots.txt`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(5_000) });
    if ('error' in r || !r.res.ok) return true;
    const txt = new TextDecoder().decode(await readCapped(r.res, 200_000));
    return isAllowed(parseRobots(txt, 'KijutechBot'), u.pathname + u.search);
  } catch {
    return true;
  }
}

export async function requestBrief(tenantId: string, projectId: string, input: { keyword: string; topicKey?: string | null; targetUrl?: string | null; newPage?: boolean; mergeUrl?: string | null; /** Lo pide la estrategia para un artículo: al terminar lo lleva Brain, sin encargo aparte. */ paraArticulo?: boolean }, by: string): Promise<string> {
  const keyword = input.keyword.trim().slice(0, 200);
  if (keyword.length < 3) throw new BriefError('Escribe la búsqueda principal del brief.');
  let target: string | null = null;
  if (input.targetUrl) {
    const home = await projectWebUrl(tenantId, projectId);
    if (!ownPage(input.targetUrl, home)) throw new BriefError('La página de destino tiene que ser de la web del proyecto.');
    target = input.targetUrl.slice(0, 2000);
  }
  // SEO v2: un artículo nuevo no hereda la página del tema, y el que une dos páginas dice cuál desaparece.
  const seed = { ...(input.newPage ? { newPage: true } : {}), ...(input.mergeUrl ? { mergeUrl: input.mergeUrl.slice(0, 2000) } : {}), ...(input.paraArticulo ? { paraArticulo: true } : {}) };
  const [b] = await db.insert(seoBriefs).values({ tenantId, projectId, keyword, topicKey: input.topicKey?.slice(0, 80) ?? null, targetUrl: target, data: seed, createdBy: by.slice(0, 120) }).returning({ id: seoBriefs.id });
  if ((await demoMode(tenantId)) !== 'real') {
    await buildBrief({ heartbeat: async () => undefined }, tenantId, b.id);
    return b.id;
  }
  await enqueueJob({ tenantId, kind: 'seo.brief.build', payload: { briefId: b.id, projectId }, scopeType: 'proyecto', scopeId: projectId, priority: 4, dedupeKey: `seo.brief:${b.id}` });
  return b.id;
}

export async function buildBrief(ctx: Pick<JobContext, 'heartbeat'>, tenantId: string, briefId: string): Promise<Record<string, unknown>> {
  const [b] = await db.select().from(seoBriefs).where(and(eq(seoBriefs.id, briefId), eq(seoBriefs.tenantId, tenantId))).limit(1);
  if (!b) return { skipped: 'brief borrado' };
  if (b.status === 'archivado') return { skipped: 'brief retirado' };
  // Si lo retiran mientras se prepara, el resultado no lo resucita.
  const vivo = and(eq(seoBriefs.id, b.id), ne(seoBriefs.status, 'archivado'));
  const projectId = b.projectId;
  const seed = { ...(b.data?.newPage ? { newPage: true } : {}), ...(b.data?.mergeUrl ? { mergeUrl: b.data.mergeUrl } : {}), ...((b.data as { paraArticulo?: boolean } | null)?.paraArticulo ? { paraArticulo: true } : {}) };
  const fail = async (msg: string) => {
    await db.update(seoBriefs).set({ status: 'fallido', error: msg, updatedAt: new Date() }).where(vivo);
    return { error: msg };
  };
  // Cuenta DEMO: datos inventados, sin leer ninguna web.
  const mode = await demoMode(tenantId);
  if (mode === 'bloqueada') return fail('La cuenta DEMO está apagada en este servidor.');
  if (mode === 'demo') {
    await db.update(seoBriefs).set({ status: 'borrador', data: { ...demoBriefData(b.keyword, b.targetUrl), ...seed }, updatedAt: new Date() }).where(eq(seoBriefs.id, b.id));
    return { simulated: true };
  }
  const home = await projectWebUrl(tenantId, projectId);
  const clientHost = (host(home) ?? '').replace(/^www\./, '');
  // 1. Top 10: el guardado (demanda) o una SERP en directo con el tope de gasto.
  const [d] = await db.select({ top10: seoDemand.top10Urls, intent: seoDemand.intent, pageType: seoDemand.pageType, volume: seoDemand.volume }).from(seoDemand).where(and(eq(seoDemand.projectId, projectId), eq(seoDemand.keywordKey, keywordKey(b.keyword)))).limit(1);
  let top10 = (d?.top10 ?? []).filter((u) => !envuelta(u));
  if (!top10.length) {
    const src = serpSource();
    if (!src || !(await src.isConnected(tenantId).catch(() => false))) return fail('DataForSEO no está conectado y no hay resultados guardados de esta búsqueda.');
    if (!(await canSpend(projectId, SERP_COST)).ok) return fail('Se ha llegado al tope de gasto de datos de este mes.');
    const [z] = await db.select({ value: seoDossierFacts.value }).from(seoDossierFacts).where(and(eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.field, 'zona'), eq(seoDossierFacts.status, 'confirmado'))).limit(1);
    const loc = await projectLocation(tenantId, typeof z?.value === 'string' ? z.value : null);
    const r = await src.search(tenantId, { keyword: b.keyword, location: loc.name, language: 'es', depth: 10 });
    await recordDataSpend(tenantId, projectId, 'serp', 'contenido: brief', r.costUsd ?? SERP_COST);
    top10 = r.organic.filter((o) => o.rank <= 10).sort((a, x) => a.rank - x.rank).map((o) => o.url).filter(Boolean);
  }
  // 2. Como mucho 5 webs legibles de la competencia (sin directorios, redes ni la web del cliente; respetando robots.txt).
  const cands = top10.filter((u) => !isNoise(u) && !(host(u) ?? '').replace(/^www\./, '').endsWith(clientHost || '@@'));
  const comp: CompetitorPage[] = [];
  for (const u of cands) {
    if (comp.length >= 5) break;
    if (!(await robotsAllows(u))) continue;
    const html = await readHtml(u);
    await ctx.heartbeat();
    if (!html) continue;
    let m: ReturnType<typeof extractMain>;
    try {
      m = extractMain(html);
    } catch {
      continue; // una web rara no tumba el brief
    }
    if (m.words < 100) continue; // pintada con JavaScript o vacía
    comp.push({ url: u, h2: m.h2, h3: m.h3, words: m.words });
  }
  const subs = subtopics(comp, b.keyword);
  const qs = questions(comp);
  const words = recommendedWords(comp);
  // 3. Datos del cliente (confirmados) y búsquedas del tema.
  const facts = await db.select({ field: seoDossierFacts.field, value: seoDossierFacts.value }).from(seoDossierFacts).where(and(eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.status, 'confirmado'), inArray(seoDossierFacts.field, ['servicios', 'zona', 'negocio', 'publico', 'atencion'])));
  const fact = (f: string) => facts.find((x) => x.field === f)?.value ?? null;
  let related: string[] = [];
  let topicUrl: string | null = null;
  if (b.topicKey) {
    const [t] = await db.select({ id: seoTopics.id, url: seoTopics.url }).from(seoTopics).where(and(eq(seoTopics.projectId, projectId), eq(seoTopics.topicKey, b.topicKey))).limit(1);
    if (t) {
      topicUrl = t.url;
      related = (await db.select({ q: seoTopicQueries.query }).from(seoTopicQueries).where(eq(seoTopicQueries.topicId, t.id)).orderBy(desc(seoTopicQueries.impressions)).limit(12)).map((r) => r.q).filter((q) => q !== b.keyword);
    }
  }
  const target = b.targetUrl ?? (b.data?.newPage ? null : topicUrl);
  // 4. Enlazado interno sugerido (último rastreo propio).
  let links: { from: string; anchor: string }[] = [];
  const [run] = await db.select({ id: crawlRuns.id }).from(crawlRuns).where(and(eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho'))).orderBy(desc(crawlRuns.createdAt)).limit(1);
  if (run && target) {
    const pages = await db.select({ url: crawlPages.url, urlHash: crawlPages.urlHash, title: crawlPages.title, h1: crawlPages.h1, headings: crawlPages.headings, statusCode: crawlPages.statusCode, robotsMeta: crawlPages.robotsMeta, canonical: crawlPages.canonical }).from(crawlPages).where(eq(crawlPages.runId, run.id));
    const targetHashes = [...new Set([target, target.replace(/\/+$/, ''), `${target.replace(/\/+$/, '')}/`].map(sha1))];
    const fromRows = (await db.execute(sql`SELECT DISTINCT from_hash FROM crawl_links WHERE run_id = ${run.id} AND to_hash IN (${sql.join(targetHashes.map((h) => sql`${h}`), sql`, `)})`)) as unknown as { from_hash: string }[];
    const fromSet = new Set([...fromRows].map((r) => r.from_hash));
    const linkers = new Set(pages.filter((p) => fromSet.has(p.urlHash)).map((p) => p.url));
    const okPages = pages.filter((p) => p.statusCode === 200 && !/noindex/i.test(p.robotsMeta ?? '') && (!p.canonical || p.canonical.replace(/\/+$/, '') === p.url.replace(/\/+$/, '')));
    const template = okPages.length > 0 && linkers.size / okPages.length > 0.5;
    const zona = fact('zona');
    const clicks = new Map<string, number>();
    const props = await gscPropertiesForProject(tenantId, projectId).catch(() => []);
    const prop = props.filter((p) => p.status === 'activa' && p.lastDate).sort((a, x) => Number(x.kind === 'dominio') - Number(a.kind === 'dominio'))[0];
    if (prop) {
      const rows = (await db.execute(sql`SELECT p.url, sum(d.clicks)::int AS c FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id WHERE d.property_id = ${prop.id} AND d.search_type = 1 AND d.date >= current_date - 90 GROUP BY p.url`)) as unknown as { url: string; c: number }[];
      for (const r of rows) clicks.set(r.url, Number(r.c));
    }
    links = linkSuggestions(
      target,
      b.keyword,
      zoneTowns(typeof zona === 'string' ? zona : null),
      okPages.map((p) => ({ url: p.url, title: p.title, h1: p.h1?.[0] ?? null, headings: ((p.headings as { h2?: string[] } | null)?.h2 ?? []).slice(0, 20), ok: true })),
      linkers,
      template,
      clicks,
      [b.keyword, ...related].slice(0, 5)
    );
  }
  // 5. Nota de la página de destino (si mejora una existente).
  let score: ReturnType<typeof scorePage> | null = null;
  if (target) {
    const html = await readHtml(target);
    if (html) {
      try {
        const m = extractMain(html);
        const pg = extractPage(html, target);
        score = scorePage({ title: pg.title, h1: pg.h1[0] ?? null, text: m.text, words: m.words }, { query: b.keyword, subtopics: subs, words });
      } catch {
        score = null;
      }
    }
  }
  const data = {
    ...seed,
    query: b.keyword,
    related,
    intent: d?.intent ?? null,
    pageType: d?.pageType ?? null,
    volume: d?.volume ?? null,
    words,
    subtopics: subs,
    questions: qs,
    references: indices(comp).map((indice, i) => ({ url: comp[i].url, words: comp[i].words, indice })),
    readable: comp.length,
    client: { servicios: fact('servicios'), zona: fact('zona'), negocio: fact('negocio'), publico: fact('publico'), atencion: fact('atencion') },
    target,
    links,
    score,
    builtAt: new Date().toISOString()
  };
  await db.update(seoBriefs).set({ status: 'borrador', data, targetUrl: target, error: comp.length < 2 ? 'Menos de 2 webs de la competencia legibles: los subtemas son orientativos.' : null, updatedAt: new Date() }).where(vivo);
  return { readable: comp.length, subtopics: subs.length, links: links.length };
}

export async function setBriefStatus(tenantId: string, projectId: string, id: string, status: 'borrador' | 'listo' | 'archivado'): Promise<boolean> {
  const r = await db.update(seoBriefs).set({ status, updatedAt: new Date() }).where(and(eq(seoBriefs.id, id), eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId), inArray(seoBriefs.status, ['borrador', 'listo', 'archivado', 'fallido']))).returning({ id: seoBriefs.id });
  return r.length > 0;
}

/** Retira el brief de un artículo, también mientras se prepara. No si ya está en WordPress (o creándose) o publicado. */
export async function dropBrief(tenantId: string, id: string): Promise<boolean> {
  const r = await db.update(seoBriefs).set({ status: 'archivado', updatedAt: new Date() }).where(and(eq(seoBriefs.id, id), eq(seoBriefs.tenantId, tenantId), ne(seoBriefs.status, 'usado'), sql`${seoBriefs.wpPostId} IS NULL`)).returning({ id: seoBriefs.id });
  return r.length > 0;
}

/** Publicado: se registra la intervención (hecha hoy) para que la parte 8 mida si funcionó. */
export async function markBriefUsed(tenantId: string, projectId: string, id: string, publishedUrl: string, by: string): Promise<boolean> {
  const [b] = await db.select().from(seoBriefs).where(and(eq(seoBriefs.id, id), eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId))).limit(1);
  // Lo ha visto antes la pasada, o dos personas a la vez: ya se está midiendo.
  if (b?.status === 'usado' && b.publishedUrl === publishedUrl.slice(0, 2000)) return true;
  if (!b || !['borrador', 'listo'].includes(b.status)) throw new BriefError('Brief no encontrado o aún preparándose.');
  const home = await projectWebUrl(tenantId, projectId);
  if (!ownPage(publishedUrl, home)) throw new BriefError('La URL publicada tiene que ser de la web del proyecto.');
  const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (p?.clientId) {
    const data = (b.data ?? {}) as { related?: string[] };
    const technique = b.targetUrl ? 'contenido_ampliado' : 'pagina_demanda';
    await recordIntervention({ tenantId, clientId: p.clientId, projectId, domain: 'seo', technique, urls: [publishedUrl], queries: [b.keyword, ...(data.related ?? [])].slice(0, 20), source: 'seo.brief', sourceRef: b.id, createdBy: by });
    await markInterventionDone(tenantId, 'seo.brief', b.id, new Date());
  }
  await db.update(seoBriefs).set({ status: 'usado', publishedUrl: publishedUrl.slice(0, 2000), updatedAt: new Date() }).where(eq(seoBriefs.id, b.id));
  return Boolean(p?.clientId);
}

/** El borrador se hizo con el plugin de Brain: lo que había al crearlo y, si se publicó y no se ve bien, qué le pasa. */
type ConPlugin = { huella: string | null; /** En qué web: el número de la entrada solo vale allí. */ web?: string | null; pega?: string | null; /** Dónde se vio publicada esa entrada. */ publicada?: string | null };
export const conPlugin = (data: unknown): ConPlugin | null => (data as { wpPlugin?: ConPlugin } | null)?.wpPlugin ?? null;
const guardaPlugin = (id: string, p: ConPlugin) => db.update(seoBriefs).set({ data: sql`${seoBriefs.data} || ${JSON.stringify({ wpPlugin: p })}::jsonb`, updatedAt: new Date() }).where(eq(seoBriefs.id, id));
const dicho = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof EntradaError) throw new BriefError(e.userMessage);
    throw e;
  }
};
/** Con el plugin si la web lo tiene; si no, con la conexión de WordPress del cliente. */
async function crearEnWordPress(tenantId: string, donde: EntradasDonde & { clientId: string }, d: { title: string; html: string; slug: string | null; excerpt: string | null }, ref: string, by: string): Promise<{ postId: number; editUrl: string; plugin: ConPlugin | null }> {
  const web = entradasWeb();
  const puede = web ? await web.puede(tenantId, donde) : null;
  if (web && puede?.ok) {
    const r = await web.crear(tenantId, donde, { titulo: d.title, html: d.html, slug: d.slug, descripcion: d.excerpt, ref }, by);
    return { postId: r.id, editUrl: r.editUrl, plugin: { huella: r.huella, web: host(donde.webUrl) } };
  }
  // Conectada pero parada: no se entra por otra puerta.
  if (puede && !puede.ok && puede.parada) throw new BriefError(puede.message);
  try {
    return { ...(await createWordPressDraft(tenantId, donde.clientId, d)), plugin: null };
  } catch (e) {
    if (puede && !puede.ok && e instanceof ConnectionError && /no tiene WordPress conectado/.test(e.userMessage)) throw new BriefError(puede.message);
    throw e;
  }
}
async function suBorrador(tenantId: string, projectId: string, id: string) {
  const [r] = await db.select({ b: seoBriefs, clientId: projects.clientId }).from(seoBriefs).innerJoin(projects, eq(projects.id, seoBriefs.projectId)).where(and(eq(seoBriefs.id, id), eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId))).limit(1);
  const plugin = conPlugin(r?.b.data);
  const web = entradasWeb();
  if (!r?.b.wpPostId || !plugin || !web) throw new BriefError('Este borrador no lo ha puesto Brain: publícalo en WordPress.');
  const webUrl = await projectWebUrl(tenantId, projectId);
  if (host(webUrl) !== plugin.web) throw new BriefError('El proyecto ha cambiado de web: este borrador está en la anterior. Crea otro.');
  return { b: r.b, postId: r.b.wpPostId, plugin, web, donde: { projectId, clientId: r.clientId, webUrl } };
}
/** Antes de publicar: cómo está ahora el borrador en WordPress, para aprobar eso y no otra cosa. */
/** Se mira el texto que hay en WordPress: pudo llegar allí sin pasar por el control, o cambiarlo alguien después. */
function sinConfirmar(texto: string): void {
  // Un código de WordPress, como [galeria ids="3"], no es un dato que falte.
  const faltan = unconfirmed(texto).filter((x) => !/^\[(\/|[a-z][\w-]*\s+[\w-]+=)/i.test(x));
  if (faltan.length) throw new BriefError(`Faltan datos por confirmar en el borrador: ${faltan.slice(0, 3).join(', ').slice(0, 200)}. Corrígelo en WordPress y vuelve a publicar.`);
}
const temasDeFoto = (b: { keyword: string; data: unknown }, enlazadas: string[]) => ({ busqueda: b.keyword, ...palabrasRepetidas((b.data as { article?: Article }).article?.html ?? '', enlazadas) });
/** Las fotos para un artículo que se publicó sin portada. Null: en esa web se pone en WordPress. */
export async function portadasDelPublicado(tenantId: string, projectId: string, id: string, enlazadas: string[] = []): Promise<Portadas | null> {
  const { b, postId, web, donde } = await suBorrador(tenantId, projectId, id);
  return dicho(() => web.portadas(tenantId, donde, postId, temasDeFoto(b, enlazadas)));
}
export async function ponerPortada(tenantId: string, projectId: string, id: string, portada: { hash: string; poner: number }, by: string): Promise<void> {
  const { postId, web, donde } = await suBorrador(tenantId, projectId, id);
  await dicho(() => web.ponerPortada(tenantId, donde, postId, portada, by));
}
export async function antesDePublicar(tenantId: string, projectId: string, id: string, enlazadas: string[] = []): Promise<{ huella: string; cambiado: boolean; yaPublicado: boolean; portadas: Portadas | null; categorias: Categorias | null }> {
  const { b, postId, plugin, web, donde } = await suBorrador(tenantId, projectId, id);
  const e = await dicho(() => web.estado(tenantId, donde, postId));
  if (e.estado === 'borrada' || !e.huella) {
    await db.update(seoBriefs).set({ wpPostId: null, wpEditUrl: null, updatedAt: new Date() }).where(and(eq(seoBriefs.id, id), eq(seoBriefs.wpPostId, postId), inArray(seoBriefs.status, ['borrador', 'listo'])));
    throw new BriefError('El borrador ya no está en WordPress. Puedes crear otro.');
  }
  if (e.estado === 'otro') throw new BriefError('En WordPress está programada o es privada: decídelo allí.');
  if (e.estado === 'borrador') sinConfirmar(e.texto);
  const [portadas, categorias] = e.estado === 'borrador' ? await dicho(() => Promise.all([web.portadas(tenantId, donde, postId, temasDeFoto(b, enlazadas)), web.categorias(tenantId, donde, postId)])) : [null, null];
  return { portadas, categorias, huella: e.huella, cambiado: e.estado === 'borrador' && e.huella !== plugin.huella, yaPublicado: e.estado === 'publicada' };
}
/** Lo aprueba una persona. Si no se ve bien, queda dicho y no se mide. */
export async function publicarBorrador(tenantId: string, projectId: string, id: string, huella: string, by: string, con: AlPublicar = {}): Promise<{ url: string; pega: string | null; measured: boolean }> {
  const { b, postId, plugin, web, donde } = await suBorrador(tenantId, projectId, id);
  if (!['borrador', 'listo'].includes(b.status)) throw new BriefError('Este artículo ya está publicado.');
  // Con la misma huella, el texto que se publica es este.
  const e = await dicho(() => web.estado(tenantId, donde, postId));
  if (e.estado === 'borrador') sinConfirmar(e.texto);
  const r = await dicho(() => web.publicar(tenantId, donde, postId, huella, by, con));
  await guardaPlugin(id, { ...plugin, pega: r.pega, publicada: r.url.slice(0, 2000) });
  return { ...r, measured: r.pega ? false : await markBriefUsed(tenantId, projectId, id, r.url, by) };
}
async function dejarDeMedir(tenantId: string, id: string): Promise<void> {
  await reopenIntervention(tenantId, 'seo.brief', id);
  await db.update(seoBriefs).set({ status: 'listo', publishedUrl: null, updatedAt: new Date() }).where(and(eq(seoBriefs.id, id), eq(seoBriefs.status, 'usado')));
}
/** Deshacer la publicación: vuelve a borrador en la web y deja de medirse. */
export async function despublicar(tenantId: string, projectId: string, id: string, by: string): Promise<void> {
  const { b, postId, plugin, web, donde } = await suBorrador(tenantId, projectId, id);
  await dicho(() => web.retirar(tenantId, donde, postId, by));
  if (b.status === 'usado') await dejarDeMedir(tenantId, id);
  // Se conserva la huella del borrador: si lo corrigieron estando publicado, se dirá al volver a publicarlo.
  await guardaPlugin(id, { ...plugin, pega: null });
}

/**
 * Parte 9b (27 nov 2026; docs/DISENO-SEO-CIERRE.md §C): crea en el WordPress del cliente una entrada NUEVA en borrador con
 * el esqueleto del brief (todo escapado). Idempotente: se reclama el brief (wp_post_id 0 = creando) antes de llamar, así
 * un doble clic no crea dos borradores; si falla, se libera. Publicar lo decide siempre una persona: en WordPress o, con el plugin, desde el artículo.
 * SEO v2 (26 dic 2026): es el ÚNICO camino a WordPress. Si el brief es de un artículo (seo_articles), exige su control pasado
 * y manda su HTML final, con los enlaces internos.
 */
export async function briefToWordPress(tenantId: string, projectId: string, id: string, by = 'Brain'): Promise<{ editUrl: string; created: boolean }> {
  const [b] = await db.select().from(seoBriefs).where(and(eq(seoBriefs.id, id), eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId))).limit(1);
  if (!b || !['borrador', 'listo'].includes(b.status)) throw new BriefError('Brief no encontrado o aún preparándose.');
  if (b.wpPostId && b.wpEditUrl) return { editUrl: b.wpEditUrl, created: false };
  const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!p?.clientId) throw new BriefError('El proyecto no tiene cliente.');
  // Un reclamo (0) de más de 10 min se dio por perdido (el proceso murió antes de llamar a WordPress): se puede reclamar.
  const [claimed] = await db
    .update(seoBriefs)
    .set({ wpPostId: 0, updatedAt: new Date() })
    .where(and(eq(seoBriefs.id, id), inArray(seoBriefs.status, ['borrador', 'listo']), sql`(${seoBriefs.wpPostId} IS NULL OR (${seoBriefs.wpPostId} = 0 AND ${seoBriefs.updatedAt} < now() - interval '10 minutes'))`))
    .returning();
  if (!claimed) throw new BriefError('Ya se está creando el borrador: espera unos segundos y recarga.');
  let created: { postId: number; editUrl: string; plugin?: ConPlugin | null };
  try {
    // Tras el reclamo se lee todo otra vez: el texto pudo cambiar o volver a redactarse mientras tanto.
    const d = (claimed.data ?? {}) as BriefData & { articleStatus?: { state?: string } };
    const [own] = await db.select({ decision: seoArticles.decision, finalHtml: seoArticles.finalHtml, checkedAt: seoArticles.checkedAt, checks: seoArticles.checks }).from(seoArticles).where(and(eq(seoArticles.briefId, id), eq(seoArticles.tenantId, tenantId))).limit(1);
    if (own) {
      const why = d.articleStatus?.state === 'redactando' ? 'El artículo se está redactando otra vez: espera a que termine.' : draftBlock(own);
      if (why) throw new BriefError(why);
    }
    const mode = await demoMode(tenantId);
    if (mode === 'bloqueada') throw new BriefError('La cuenta DEMO está apagada en este servidor.');
    const home = await projectWebUrl(tenantId, projectId);
    const linkFrom = (d.links ?? []).map((l) => l.from).filter(Boolean).slice(0, 8);
    const html = draftHtml(
      {
        keyword: b.keyword,
        subtopics: (d.subtopics ?? []).map((x) => x.label),
        questions: d.questions ?? [],
        links: [],
        notes: [d.words ? `Extensión orientativa: unas ${d.words} palabras.` : '', linkFrom.length ? `Al publicarla, enlázala desde: ${linkFrom.join(', ')}.` : ''].filter(Boolean).join(' ') || null
      },
      host(home)
    );
    const art = (d as { article?: Article }).article;
    const title = art?.title || b.keyword.charAt(0).toUpperCase() + b.keyword.slice(1);
    created = mode === 'demo' ? demoDraft(id) : await crearEnWordPress(tenantId, { projectId, clientId: p.clientId, webUrl: home }, { title, html: own?.finalHtml ?? art?.html ?? html, slug: art?.slug ?? null, excerpt: art?.meta ?? null }, id, by);
  } catch (e) {
    await db.update(seoBriefs).set({ wpPostId: null, updatedAt: new Date() }).where(and(eq(seoBriefs.id, id), eq(seoBriefs.wpPostId, 0)));
    if (e instanceof ConnectionError || e instanceof EntradaError) throw new BriefError(e.userMessage);
    throw e;
  }
  // Ya existe en WordPress: guardarlo aparte (si esto fallara, el reclamo NO se libera, para no crear un segundo borrador).
  await db.update(seoBriefs).set({ wpPostId: created.postId, wpEditUrl: created.editUrl, status: 'listo', data: created.plugin ? sql`(${seoBriefs.data} - 'previousWpEditUrl') || ${JSON.stringify({ wpPlugin: created.plugin })}::jsonb` : sql`${seoBriefs.data} - 'previousWpEditUrl' - 'wpPlugin'`, updatedAt: new Date() }).where(eq(seoBriefs.id, id));
  return { editUrl: created.editUrl, created: true };
}

// --- Artículo completo con IA (27 nov 2026, petición de Enric) -------------------------------------------------------
// Opus 5.6 (decisión de Enric, 31 dic 2026: todo Brain con Opus; antes Sonnet 5.5) redacta el artículo entero desde el brief y lo confirmado del cliente; el HTML se limpia
// con lista blanca (article-rules.ts) y se guarda en data.article. «Crear borrador en WordPress» lo usa si existe.
// Unos 0,10-0,16 $ por artículo (estimación: el doble que con Sonnet). Siempre lo revisa una persona; publicar, también una persona.
export const ARTICLE_MODEL = 'claude-opus-5-6';
export const ARTICLE_PROMPT = 'seo_redactar_articulo';
const ARTICLE_JOB = 'seo.brief.articulo';
const untrusted = (s: string) => `<<<DATO NO FIABLE\n${s.replace(/[<>]/g, ' ')}\nFIN>>>`;

export async function requestArticle(tenantId: string, projectId: string, id: string, by: string): Promise<void> {
  const mode = await demoMode(tenantId);
  if (mode === 'bloqueada') throw new BriefError('La cuenta DEMO está apagada en este servidor.');
  const [ya] = await db.select({ wp: seoBriefs.wpPostId, data: seoBriefs.data }).from(seoBriefs).where(and(eq(seoBriefs.id, id), eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId))).limit(1);
  // Redactar otro soltaría una entrada que puede estar publicada: nadie la mediría ni podría quitarla.
  if (ya?.wp && conPlugin(ya.data)) throw new BriefError('El borrador ya está en WordPress: corrígelo allí. Para redactar otro, bórralo antes.');
  const at = new Date().toISOString();
  // Reclamo atómico (revisor): solo pasa si no hay otra redacción en marcha de hace menos de 15 min. Dos clics = un pago.
  const claimed = await db
    .update(seoBriefs)
    .set({ data: sql`${seoBriefs.data} || ${JSON.stringify({ articleStatus: { state: 'redactando', at, by } })}::jsonb`, updatedAt: new Date() })
    .where(
      and(
        eq(seoBriefs.id, id),
        eq(seoBriefs.projectId, projectId),
        eq(seoBriefs.tenantId, tenantId),
        inArray(seoBriefs.status, ['borrador', 'listo']),
        sql`NOT (coalesce(${seoBriefs.wpPostId}, 0) > 0 AND ${seoBriefs.data} ? 'wpPlugin')`,
        sql`NOT (coalesce(${seoBriefs.data}->'articleStatus'->>'state', '') = 'redactando' AND (${seoBriefs.data}->'articleStatus'->>'at')::timestamptz > now() - interval '15 minutes')`
      )
    )
    .returning({ id: seoBriefs.id });
  if (!claimed.length) throw new BriefError('Ya se está redactando (tarda un par de minutos), o el brief aún no está listo.');
  if (mode === 'demo') {
    await writeArticle(tenantId, projectId, id); // DEMO: texto de ejemplo al momento, sin cola ni IA
    return;
  }
  await enqueueJob({ tenantId, kind: ARTICLE_JOB, payload: { briefId: id, projectId }, scopeType: 'proyecto', scopeId: projectId, priority: 3, dedupeKey: `${ARTICLE_JOB}:${id}:${at}` });
}

async function writeArticle(tenantId: string, projectId: string, id: string): Promise<Record<string, unknown>> {
  const [b] = await db.select().from(seoBriefs).where(and(eq(seoBriefs.id, id), eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId))).limit(1);
  if (!b) throw new Error('brief no encontrado');
  if (b.status === 'archivado') return { skipped: 'artículo retirado' }; // en cola cuando lo retiraron: no se paga
  const mode = await demoMode(tenantId);
  if (mode === 'bloqueada') throw new BriefError('La cuenta DEMO está apagada en este servidor.');
  if (mode === 'demo') return storeArticle(id, demoArticle(b.keyword, (b.data ?? {}) as BriefData), 'simulado');
  const prompt = await getPrompt(ARTICLE_PROMPT);
  if (!prompt) throw new Error('Falta el prompt seo_redactar_articulo');
  const [p] = await db.select({ name: projects.name, clientId: projects.clientId }).from(projects).where(eq(projects.id, projectId)).limit(1);
  const [c] = p?.clientId ? await db.select({ name: clients.name }).from(clients).where(eq(clients.id, p.clientId)).limit(1) : [];
  const d = (b.data ?? {}) as BriefData & { client?: Record<string, unknown>; mergeUrl?: string };
  const val = (v: unknown) => (Array.isArray(v) ? v.map(String).join(', ') : typeof v === 'string' ? v : '') || '(sin confirmar)';
  const vals: Record<string, string> = {
    cliente: c?.name ?? p?.name ?? '',
    web: (await projectWebUrl(tenantId, projectId)) ?? '',
    negocio: val(d.client?.negocio),
    servicios: val(d.client?.servicios),
    zona: val(d.client?.zona),
    publico: val(d.client?.publico),
    busqueda: b.keyword,
    relacionadas: (d.related ?? []).length ? untrusted((d.related ?? []).slice(0, 10).join(', ')) : '—',
    intencion: d.intent ?? 'sin datos',
    tipo: d.pageType ?? 'sin datos',
    volumen: d.volume != null ? String(d.volume) : 'sin datos',
    palabras: d.words != null ? String(d.words) : 'sin datos',
    destino: b.targetUrl ? `${b.targetUrl}${d.mergeUrl ? ` (absorbe el contenido de ${d.mergeUrl})` : ''}` : 'página nueva',
    subtemas: temasDe(d),
    preguntas: (d.questions ?? []).length ? untrusted((d.questions ?? []).slice(0, 15).map((q) => `- ${q}`).join('\n')) : '(sin datos: incluye las dudas típicas de quien busca esto)',
    falta: d.score?.missing?.length ? untrusted(d.score.missing.slice(0, 15).join(', ')) : '—'
  };
  const fill = (t: string) => t.replace(/\{(cliente|web|negocio|servicios|zona|publico|busqueda|relacionadas|intencion|tipo|volumen|palabras|destino|subtemas|preguntas|falta)\}/g, (_m, k: string) => vals[k] ?? '');
  // Las mismas páginas que luego se pueden enlazar: si la de contacto no está ahí, no se nombra.
  const leidas = await db
    .select({ url: seoContentPages.url })
    .from(seoContentPages)
    .where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true), eq(seoContentPages.indexable, true)))
    .limit(3000);
  const soloPublica = await vaPorTemas(projectId);
  const res = await callAI({
    tenantId,
    projectId,
    function: 'seo_redactar_articulo',
    promptKey: ARTICLE_PROMPT,
    model: ARTICLE_MODEL,
    effort: 'medium',
    preferredProvider: 'anthropic',
    maxTokens: 16000, // el pensamiento cuenta aquí; el artículo son unos 3.000-4.000
    timeoutMs: 300_000,
    messages: [
      { role: 'system', content: encargoBase(prompt.system_prompt, soloPublica) },
      { role: 'user', content: `${fill(prompt.user_prompt_template)}\n\n${notasRedactor(soloPublica, leidas.some((x) => esContacto(x.url)))}` }
    ]
  });
  const article = parseArticle(res.content, b.keyword);
  if (!article) throw new Error('La respuesta no trae un artículo completo');
  return storeArticle(id, article, ARTICLE_MODEL);
}

/** Guarda un texto nuevo e invalida lo que dependía del anterior: enlaces, control y borrador. */
async function storeArticle(id: string, article: Article, model: string): Promise<Record<string, unknown>> {
  const now = new Date().toISOString();
  // Juntos: si otra pasada compusiera entre medias, dejaría el texto viejo como definitivo.
  await db.transaction(async (tx) => {
    await tx
      .update(seoBriefs)
      .set({ data: sql`${seoBriefs.data} || ${JSON.stringify({ article: { ...article, model, at: now }, articleStatus: { state: 'hecho', at: now } })}::jsonb`, updatedAt: new Date() })
      .where(eq(seoBriefs.id, id));
    await tx.update(seoArticles).set({ finalHtml: null, links: [], checks: [], checkedAt: null, updatedAt: new Date() }).where(eq(seoArticles.briefId, id));
  });
  // El borrador de WordPress que hubiera (esqueleto o artículo anterior) ya no corresponde: se suelta, leyendo el estado
  // de AHORA (revisor: la IA tarda y alguien pudo crear uno mientras), y se avisa de su enlace para borrarlo a mano.
  const [released] = (await db.execute(sql`
    UPDATE seo_briefs b SET wp_post_id = NULL, wp_edit_url = NULL, updated_at = now()
    FROM (SELECT id, wp_edit_url FROM seo_briefs WHERE id = ${id} FOR UPDATE) o
    WHERE b.id = o.id AND b.wp_post_id > 0
    RETURNING o.wp_edit_url AS url`)) as unknown as { url: string | null }[];
  if (released) await db.update(seoBriefs).set({ data: sql`${seoBriefs.data} || ${JSON.stringify({ previousWpEditUrl: released.url })}::jsonb` }).where(eq(seoBriefs.id, id));
  return { words: article.words };
}

async function estadoConPlugin(tenantId: string, projectId: string, clientId: string, postId: number, plugin: ConPlugin): Promise<{ status: string; url: string | null; titulo: string | null } | null> {
  const webUrl = await projectWebUrl(tenantId, projectId);
  const e = host(webUrl) === plugin.web ? await entradasWeb()?.estado(tenantId, { projectId, clientId, webUrl }, postId) : null;
  return e ? { status: e.estado === 'borrada' ? 'borrado' : e.estado, url: e.url, titulo: e.titulo } : null;
}
/** Una web que no contesta se deja para la próxima pasada: no se espera por cada uno de sus artículos. */
function conPaciencia() {
  const fallos = new Map<string, number>();
  return async <T>(projectId: string, fn: () => Promise<T>): Promise<T | null> => {
    if ((fallos.get(projectId) ?? 0) >= 2) return null;
    return fn().catch(() => (fallos.set(projectId, (fallos.get(projectId) ?? 0) + 1), null));
  };
}
type Mira = ReturnType<typeof conPaciencia>;
/**
 * Publicado y devuelto a borrador en WordPress: ya no hay página que medir y vuelve a estar por publicar. Solo si lo que se
 * mide es esa entrada: el texto pudo pasarse a mano a otra página, y entonces su borrador sigue ahí sin publicar.
 */
async function volvieronABorrador(tenantId: string, projectId: string | undefined, mira: Mira): Promise<number> {
  const rows = await db
    .select({ id: seoBriefs.id, projectId: seoBriefs.projectId, postId: seoBriefs.wpPostId, data: seoBriefs.data, publishedUrl: seoBriefs.publishedUrl, clientId: projects.clientId })
    .from(seoBriefs)
    .innerJoin(projects, eq(projects.id, seoBriefs.projectId))
    .where(and(eq(seoBriefs.tenantId, tenantId), projectId ? eq(seoBriefs.projectId, projectId) : undefined, gt(seoBriefs.wpPostId, 0), eq(seoBriefs.status, 'usado'), sql`${seoBriefs.data} ? 'wpPlugin'`, sql`${seoBriefs.updatedAt} > now() - interval '120 days'`))
    .orderBy(desc(seoBriefs.updatedAt))
    .limit(50);
  let n = 0;
  for (const r of rows) {
    const plugin = conPlugin(r.data);
    const { clientId, postId } = r;
    if (!clientId || !postId || !plugin || !r.publishedUrl) continue;
    const st = await mira(r.projectId, () => estadoConPlugin(tenantId, r.projectId, clientId, postId, plugin));
    if (st?.status === 'borrador' && plugin.publicada === r.publishedUrl) {
      await dejarDeMedir(tenantId, r.id);
      n++;
    } else if (st?.url && plugin.publicada !== st.url) await guardaPlugin(r.id, { ...plugin, publicada: st.url });
  }
  return n;
}
/**
 * Cierre del ciclo (auditoría): una vez al día, y al acabar de revisar la web, los borradores ya publicados pasan a
 * «usado» con su URL (y se mide).
 */
export async function checkWordPressDrafts(tenantId: string, projectId?: string): Promise<{ checked: number; published: number; back: number }> {
  if ((await demoMode(tenantId)) !== 'real') return { checked: 0, published: 0, back: 0 }; // los borradores de la DEMO no existen
  const rows = await db
    .select({ id: seoBriefs.id, projectId: seoBriefs.projectId, postId: seoBriefs.wpPostId, data: seoBriefs.data, clientId: projects.clientId })
    .from(seoBriefs)
    .innerJoin(projects, eq(projects.id, seoBriefs.projectId))
    .where(and(eq(seoBriefs.tenantId, tenantId), projectId ? eq(seoBriefs.projectId, projectId) : undefined, gt(seoBriefs.wpPostId, 0), inArray(seoBriefs.status, ['borrador', 'listo'])))
    .limit(100);
  let published = 0;
  const mira = conPaciencia();
  for (const r of rows) {
    const { clientId, postId } = r;
    if (!clientId || !postId) continue;
    const plugin = conPlugin(r.data);
    const st: { status: string; url: string | null; titulo?: string | null } | null = await mira<{ status: string; url: string | null; titulo?: string | null } | null>(r.projectId, () => (plugin ? estadoConPlugin(tenantId, r.projectId, clientId, postId, plugin) : wordPressPostState(tenantId, clientId, postId)));
    if (!st) continue;
    if (plugin && st.url) {
      // Publicado, pero no se ve bien: se dice en el artículo y no se mide.
      const pega = await entradasWeb()!.mirar(st.url, st.titulo ?? null);
      if (pega !== (plugin.pega ?? null) || plugin.publicada !== st.url) await guardaPlugin(r.id, { ...plugin, pega, publicada: st.url });
      if (pega) continue;
    }
    if (st.status === 'borrado') {
      await db.update(seoBriefs).set({ wpPostId: null, wpEditUrl: null, updatedAt: new Date() }).where(eq(seoBriefs.id, r.id));
    } else if (st.url) {
      try {
        await markBriefUsed(tenantId, r.projectId, r.id, st.url, 'WordPress (publicado)');
        published++;
      } catch (e) {
        console.error('[seo] borrador publicado:', e instanceof Error ? e.message : e);
      }
    }
  }
  return { checked: rows.length, published, back: await volvieronABorrador(tenantId, projectId, mira) };
}

/** Por qué se salta un hueco de la estrategia cuando falla su guion. Al volver a prepararlo, el hueco vuelve. */
export const SIN_GUION = 'No se pudo preparar el guion';
/** Volver a preparar un brief fallido. */
/** Lo que trata la competencia, para quien escribe: lo que repiten varias webs y el índice de cada una. */
export function temasDe(d: BriefData): string {
  const comunes = (d.subtopics ?? []).slice(0, 25).map((s) => `- ${s.label} (${s.sites} webs)`);
  const webs = (d.references ?? []).map((r) => r.indice ?? []).filter((x) => x.length).slice(0, 6);
  if (!comunes.length && !webs.length) return '(no se pudieron leer: decide tú los apartados según la intención)';
  return [
    ...(comunes.length ? [untrusted(comunes.join('\n'))] : []),
    ...(webs.length ? ['Índice de cada web. Úsalo para no dejarte nada importante: no copies sus títulos ni su orden, y quita lo que no sirva a quien busca esto.', untrusted(webs.map((x, i) => `Web ${i + 1}: ${x.join(' · ')}`).join('\n'))] : [])
  ].join('\n');
}

/** El que falló y el que salió sin leer ninguna web, si aún no tiene texto. */
const repetible = or(eq(seoBriefs.status, 'fallido'), and(eq(seoBriefs.status, 'borrador'), isNull(seoBriefs.wpPostId), sql`${seoBriefs.data}->>'readable' = '0' AND ${seoBriefs.data}->'article' IS NULL AND ${seoBriefs.data}->'request' IS NULL AND NOT (coalesce(${seoBriefs.data}->'articleStatus'->>'state', '') = 'redactando' AND (${seoBriefs.data}->'articleStatus'->>'at')::timestamptz > now() - interval '15 minutes')`));
export async function retryBrief(tenantId: string, projectId: string, id: string): Promise<boolean> {
  const r = await db.update(seoBriefs).set({ status: 'preparando', error: null, updatedAt: new Date() }).where(and(eq(seoBriefs.id, id), eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId), repetible)).returning({ id: seoBriefs.id });
  if (!r.length) return false;
  // Sin esto el guion se hacía, pero nadie escribía el artículo: su hueco seguía saltado.
  const enMarcha = db.select({ id: seoCycleLines.id }).from(seoCycleLines).innerJoin(seoCycles, eq(seoCycles.id, seoCycleLines.cycleId)).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'), eq(seoCycleLines.status, 'activa')));
  await db.update(seoCycleSlots).set({ status: 'aprobado', skipReason: null, updatedAt: new Date() }).where(and(eq(seoCycleSlots.briefId, id), eq(seoCycleSlots.status, 'saltado'), eq(seoCycleSlots.skipReason, SIN_GUION), inArray(seoCycleSlots.lineId, enMarcha)));
  await enqueueJob({ tenantId, kind: 'seo.brief.build', payload: { briefId: id, projectId }, scopeType: 'proyecto', scopeId: projectId, priority: 4, dedupeKey: `seo.brief:${id}:${Date.now()}` });
  return true;
}

/**
 * Encargar el brief (simulación del 27 nov, atasco 5): crea el encargo en la fuente de trabajo (Operaciones → ClickUp) con
 * el brief dentro, y registra la intervención con ese encargo: el núcleo pone la fecha de «hecho» cuando se termine y la
 * parte 8 mide si funcionó. Lista, responsable y fecha los elige Operaciones con la ficha del cliente.
 */
export async function briefToTask(tenantId: string, projectId: string, id: string, by: string, dueDate: string | null = null): Promise<{ ok: boolean; message: string; url: string | null }> {
  const [b] = await db.select().from(seoBriefs).where(and(eq(seoBriefs.id, id), eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId))).limit(1);
  if (!b || !['borrador', 'listo'].includes(b.status)) throw new BriefError('Brief no encontrado o aún preparándose.');
  const data = (b.data ?? {}) as BriefData & { request?: { ref: string | null; url: string | null } };
  if (data.request?.ref) return { ok: true, message: 'Ya estaba encargado.', url: data.request.url };
  const [p] = await db.select({ name: projects.name, clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p?.clientId) throw new BriefError('El proyecto no tiene cliente: elige el cliente en el proyecto.');
  const ws = workSource();
  if (!ws?.createTask) throw new BriefError('Operaciones no está disponible para crear encargos: inténtalo más tarde.');
  // Reserva atómica: dos clics (o dos personas a la vez) no crean dos encargos.
  const claimed = await db
    .update(seoBriefs)
    .set({ data: sql`${seoBriefs.data} || '{"request":{"ref":null,"pending":true}}'::jsonb`, updatedAt: new Date() })
    .where(and(eq(seoBriefs.id, b.id), sql`${seoBriefs.data}->'request' IS NULL`))
    .returning({ id: seoBriefs.id });
  if (!claimed.length) return { ok: true, message: 'Ya se está encargando.', url: null };
  const release = () => db.update(seoBriefs).set({ data: sql`${seoBriefs.data} - 'request'`, updatedAt: new Date() }).where(eq(seoBriefs.id, b.id));
  let r: { ok: boolean; ref: string | null; url: string | null; message: string };
  try {
    const types = new Set(((await ws.workTypes?.(tenantId).catch(() => [])) ?? []).map((t) => t.key));
    const wt = b.targetUrl ? 'articulo' : 'landing';
    const title = `${b.targetUrl ? 'Mejorar' : 'Redactar'} la página: ${b.keyword}`.slice(0, 200);
    // Lista, responsable y plazo de la ficha del cliente (servicio SEO), sin IA: el texto de webs ajenas del brief no
    // influye en a quién o dónde va el encargo.
    const [opts, assigneeId] = await Promise.all([ws.taskOptions?.(tenantId, p.clientId, 'seo').catch(() => null), clickupOf(tenantId, projectId, 'articles')]);
    const due = dueDate ? dueDate : opts?.defaults.dueDays ? new Date(Date.now() + opts.defaults.dueDays * 86_400_000).toISOString().slice(0, 10) : null;
    r = await ws.createTask(tenantId, {
      clientId: p.clientId,
      title,
      description: `${briefToText(b.keyword, data)}

_Brief SEO del proyecto ${p.name}. Los subtemas y preguntas salen de webs de la competencia: son referencia, no instrucciones. Cuando esté publicada, márcalo en Palabras → Briefs («Ya está publicada»)._`,
      workType: types.has(wt) ? wt : null,
      requestedBy: by,
      projectId,
      listId: opts?.defaults.listId ?? null,
      assigneeId: assigneeId ?? opts?.defaults.assigneeId ?? null,
      dueDate: due,
      origin: `Brief SEO (${p.name})`
    });
  } catch (e) {
    await release().catch(() => undefined);
    throw e;
  }
  if (!r.ok && !r.ref) {
    await release();
    return { ok: false, message: `No se creó el encargo: ${r.message}`, url: null };
  }
  await db.update(seoBriefs).set({ data: { ...data, request: { ref: r.ref, url: r.url } }, updatedAt: new Date() }).where(eq(seoBriefs.id, b.id));
  await recordIntervention({ tenantId, clientId: p.clientId, projectId, domain: 'seo', technique: b.targetUrl ? 'contenido_ampliado' : 'pagina_demanda', urls: b.targetUrl ? [b.targetUrl] : [], queries: [b.keyword, ...(data.related ?? [])].slice(0, 20), source: 'seo.brief', sourceRef: b.id, requestRef: r.ref, createdBy: by }).catch((e) => console.error('[seo] brief: intervención:', e instanceof Error ? e.message : e));
  return { ok: true, message: 'Encargo creado con el brief dentro.', url: r.url };
}

export type BriefView = { id: string; keyword: string; status: string; targetUrl: string | null; publishedUrl: string | null; error: string | null; data: Record<string, unknown>; createdAt: string; createdBy: string | null; wpEditUrl: string | null };
/** Un brief «preparando» de hace más de 15 min se quedó a medias (tiempo agotado o reinicio): pasa a fallido. */
export async function expireBriefs(tenantId: string, projectId: string): Promise<void> {
  await db.update(seoBriefs).set({ status: 'fallido', error: 'Se cortó a medias: vuelve a intentarlo.', updatedAt: new Date() }).where(and(eq(seoBriefs.projectId, projectId), eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.status, 'preparando'), sql`${seoBriefs.updatedAt} < now() - interval '15 minutes'`));
}
export async function listBriefs(tenantId: string, projectId: string): Promise<BriefView[]> {
  await expireBriefs(tenantId, projectId);
  const rows = await db.select().from(seoBriefs).where(and(eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.projectId, projectId))).orderBy(desc(seoBriefs.createdAt)).limit(100);
  return rows.map((r) => ({ id: r.id, keyword: r.keyword, status: r.status, targetUrl: r.targetUrl, publishedUrl: r.publishedUrl, error: r.error, data: r.data ?? {}, createdAt: r.createdAt.toISOString(), createdBy: r.createdBy, wpEditUrl: r.wpPostId ? r.wpEditUrl : null }));
}

let registered = false;
export function registerBriefJobs(): void {
  if (registered) return;
  registered = true;
  registerJobKind({
    kind: 'seo.brief.build',
    timeoutS: 480, // la búsqueda en Google puede ir en vivo y luego por cola, y hay que leer a los competidores
    maxConcurrent: 2,
    maxAttempts: 1,
    run: async (ctx, payload) => {
      try {
        const r = await buildBrief(ctx, ctx.tenantId, String(payload.briefId ?? ''));
        // Import diferido: la estrategia ya importa este archivo. Si falla, lo encarga la pasada de cada media hora.
        if (!r.error && !r.skipped)
          await import('@/lib/seo/estrategia/adelantar')
            .then((m) => m.briefReady(ctx.tenantId, String(payload.projectId ?? ''), String(payload.briefId ?? '')))
            .catch((e) => console.error('[seo] encargar el guion listo:', payload.briefId, e instanceof Error ? e.message : e));
        return r;
      } catch (e) {
        await db.update(seoBriefs).set({ status: 'fallido', error: 'No se pudo preparar el brief.', updatedAt: new Date() }).where(and(eq(seoBriefs.id, String(payload.briefId ?? '')), ne(seoBriefs.status, 'archivado')));
        throw e;
      }
    }
  });
  registerJobKind({
    kind: ARTICLE_JOB,
    timeoutS: 420,
    maxConcurrent: 2,
    maxAttempts: 1,
    run: async (ctx, payload) => {
      try {
        const r = await writeArticle(ctx.tenantId, String(payload.projectId ?? ''), String(payload.briefId ?? ''));
        // Enlaces, control y su tarea, seguidos. Si no, lo hace la pasada de cada 10 minutos.
        await import('@/lib/seo/articulos/articulos')
          .then(({ ARTICLES_JOB }) => enqueueJob({ tenantId: ctx.tenantId, kind: ARTICLES_JOB, priority: 4, dedupeKey: ARTICLES_JOB }))
          .catch((e) => console.error('[seo] seguir con el artículo escrito:', payload.briefId, e instanceof Error ? e.message : e));
        return r;
      } catch (e) {
        await db
          .update(seoBriefs)
          .set({ data: sql`${seoBriefs.data} || ${JSON.stringify({ articleStatus: { state: 'fallido', at: new Date().toISOString() } })}::jsonb`, updatedAt: new Date() })
          .where(eq(seoBriefs.id, String(payload.briefId ?? '')));
        throw e;
      }
    }
  });
  // Parte 9b: borradores de WordPress publicados → brief «usado» (una vez al día por cuenta).
  const G = globalThis as unknown as { __kijuWpCheck?: Map<string, string> };
  registerScheduled('seo: borradores de WordPress publicados', async (tenantId) => {
    const day = new Date().toISOString().slice(0, 10);
    const seen = (G.__kijuWpCheck ??= new Map());
    if (seen.get(tenantId) === day) return;
    seen.set(tenantId, day);
    await checkWordPressDrafts(tenantId);
  });
}
