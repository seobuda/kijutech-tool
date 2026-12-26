import 'server-only';

// SEO · Salud técnica: la auditoría de un proyecto (Hito 1, 23 nov 2026). Encadena las piezas de la plataforma:
//   1. startProjectAudit: rastrea la web del alcance del proyecto (núcleo: crawler) y encola «seo.salud.audit»;
//   2. el trabajo espera a que el rastreo termine (se vuelve a encolar cada 2 min, sin tocar el núcleo);
//   3. aplica las reglas puras (audit-rules.ts) con el cruce de Search Console y guarda los hallazgos (núcleo: findings),
//      que se resuelven solos cuando dejan de aparecer.
// No usa IA: la IA llega después, para el juicio (prioridades y plan de mejora).
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clientLocations, crawlPages, crawlRuns, projectAssets, projects, type CrawlRun } from '@/lib/db/schema';
import { randomBytes } from 'node:crypto';
import { publicFetch, resolvesPublic } from '@/lib/core/net';
import { enqueueJob, ensureScheduleIfMissing, registerJobKind } from '@/lib/core/jobs';
import { inlinkCounts, startCrawl } from '@/lib/core/crawler';
import { registerFindingKind, syncFindings } from '@/lib/core/findings';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { auditCrawl, type AuditPage } from '@/lib/seo/salud/audit-rules';
import { aiCrawlerIssues, genericAnchors, hreflangIssues, langMissing, pageRegressions, redirectLoops, robotsGoogleIssues, type PrevPage, type TecnicoPage } from '@/lib/seo/salud/audit-rules-tecnico';
import { SALUD_KINDS, SEO_KINDS } from '@/lib/seo/salud/kinds';
import { isIndexable } from '@/lib/seo/salud/audit-rules';
import { logCrawlChanges } from '@/lib/seo/cambios/registro';
import { detectTech, internalNofollow, schemaPhoneInconsistent, seoPluginsConflict, soft404Pages, soft404Site, stagingLeftovers, type ProbeResult } from '@/lib/seo/salud/audit-rules-2b';

export const SALUD_SOURCE = 'seo.salud:rastreo';
const WAIT_MINUTES = 2;
const MAX_WAIT_HOURS = 8;

export class SaludError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

/** La web del alcance del proyecto (la marcada como principal o la primera). */
export async function projectWebUrl(tenantId: string, projectId: string): Promise<string | null> {
  const rows = await db
    .select({ kind: clientAssets.kind, value: clientAssets.value, isPrimary: clientAssets.isPrimary })
    .from(projectAssets)
    .innerJoin(clientAssets, eq(clientAssets.id, projectAssets.clientAssetId))
    .where(and(eq(projectAssets.projectId, projectId), eq(clientAssets.tenantId, tenantId), inArray(clientAssets.kind, ['web', 'tienda', 'dominio'])));
  const sorted = rows.filter((r) => r.value?.trim()).sort((a, b) => Number(b.kind === 'web') - Number(a.kind === 'web') || Number(b.isPrimary) - Number(a.isPrimary));
  const v = sorted[0]?.value?.trim();
  if (!v) return null;
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

/** Último rastreo propio del proyecto, en cualquier estado (para la pantalla). */
export async function latestProjectCrawl(projectId: string): Promise<CrawlRun | null> {
  const [r] = await db.select().from(crawlRuns).where(and(eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'))).orderBy(desc(crawlRuns.createdAt)).limit(1);
  return r ?? null;
}

/** Lanza rastreo + auditoría. Si ya hay uno en marcha, no lanza otro. */
export async function startProjectAudit(tenantId: string, projectId: string, maxPages = 500): Promise<{ runId: string; already: boolean }> {
  const [project] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!project) throw new SaludError('Proyecto no encontrado');
  const current = await latestProjectCrawl(projectId);
  if (current && (current.status === 'pendiente' || current.status === 'en_curso') && Date.now() - current.createdAt.getTime() < MAX_WAIT_HOURS * 3_600_000) {
    return { runId: current.id, already: true };
  }
  const web = await projectWebUrl(tenantId, projectId);
  if (!web) throw new SaludError('El proyecto no tiene web en su alcance: edita el proyecto y marca la web del cliente.');
  const runId = await startCrawl({ tenantId, projectId, rootUrl: web, target: 'propio', maxPages });
  // La vigilancia de novedades de Google (I+D) se da de alta con el primer uso de SEO en la cuenta.
  await ensureScheduleIfMissing(tenantId, 'seo.id.watch', '', 180);
  await ensureScheduleIfMissing(tenantId, 'seo.id.digest', '', 7 * 24 * 60, new Date(Date.now() + 3_600_000));
  await enqueueAuditWait(tenantId, projectId, runId, 0, 1);
  return { runId, already: false };
}

async function enqueueAuditWait(tenantId: string, projectId: string, runId: string, attempt: number, minutes = WAIT_MINUTES) {
  await enqueueJob({
    tenantId,
    kind: 'seo.salud.audit',
    payload: { projectId, runId, attempt },
    scopeType: 'proyecto',
    scopeId: projectId,
    priority: 6,
    runAt: new Date(Date.now() + minutes * 60_000),
    dedupeKey: `seo.salud.audit:${runId}:${attempt}`
  });
}

/** Páginas de Search Console con impresiones en los últimos 90 días (todas las propiedades del alcance). */
async function gscPagesForProject(tenantId: string, projectId: string): Promise<{ url: string; impressions: number; clicks: number }[]> {
  const props = await gscPropertiesForProject(tenantId, projectId);
  if (!props.length) return [];
  const ids = props.map((p) => p.id);
  const rows = (await db.execute(sql`
    SELECT p.url, sum(d.impressions)::int AS impressions, sum(d.clicks)::int AS clicks
    FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id
    WHERE d.property_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND d.search_type = 1 AND d.date >= current_date - 90
    GROUP BY p.url ORDER BY 2 DESC LIMIT 5000`)) as unknown as { url: string; impressions: number; clicks: number }[];
  return rows.map((r) => ({ url: r.url, impressions: Number(r.impressions), clicks: Number(r.clicks) }));
}

/** Páginas del rastreo terminado anterior a este (misma web), con solo las columnas que hacen falta. */
async function previousCrawlPages(projectId: string, run: CrawlRun): Promise<PrevPage[]> {
  const [prev] = await db
    .select({ id: crawlRuns.id })
    .from(crawlRuns)
    .where(and(eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.rootUrl, run.rootUrl), eq(crawlRuns.status, 'hecho'), lt(crawlRuns.createdAt, run.createdAt)))
    .orderBy(desc(crawlRuns.createdAt))
    .limit(1);
  if (!prev) return [];
  return db
    .select({ url: crawlPages.url, statusCode: crawlPages.statusCode, contentType: crawlPages.contentType, robotsMeta: crawlPages.robotsMeta, xRobots: crawlPages.xRobots, canonical: crawlPages.canonical })
    .from(crawlPages)
    .where(eq(crawlPages.runId, prev.id));
}

/**
 * Parte 6 (técnico 2b): dos URLs que no existen (ruta neutra, sin nuestro nombre). Una sola petición cada una, sin seguir
 * redirecciones; cualquier error queda como «no se sabe».
 */
async function probeMissing(rootUrl: string): Promise<ProbeResult[]> {
  const rnd = () => randomBytes(6).toString('hex');
  const urls = [new URL(`/${rnd()}-${rnd()}`, rootUrl).toString(), new URL(`/${rnd()}/${rnd()}/`, rootUrl).toString()];
  const out: ProbeResult[] = [];
  for (const url of urls) {
    try {
      // publicFetch no sigue redirecciones (queremos ver si manda a la portada) y comprueba la IP al conectar.
      if (!(await resolvesPublic(url))) {
        out.push({ url, status: 0, location: null, error: 'no pública' });
        continue;
      }
      const res = await publicFetch(url, { method: 'GET', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KijutechBot/1.0)', Accept: 'text/html' }, signal: AbortSignal.timeout(10_000) });
      void res.body?.cancel().catch(() => undefined);
      const loc = res.headers.get('location');
      out.push({ url, status: res.status, location: loc ? new URL(loc, url).toString() : null, error: null });
    } catch (e) {
      out.push({ url, status: 0, location: null, error: e instanceof Error ? e.message : 'error' });
    }
  }
  return out;
}

/** Aplica las reglas a un rastreo terminado y pone al día los hallazgos del proyecto. */
export async function auditFinishedCrawl(tenantId: string, projectId: string, run: CrawlRun) {
  const pages = (await db.select().from(crawlPages).where(eq(crawlPages.runId, run.id))) as unknown as AuditPage[];
  const [inlinks, gscPages] = await Promise.all([inlinkCounts(run.id), gscPagesForProject(tenantId, projectId)]);
  const found = auditCrawl({ rootUrl: run.rootUrl, pages, inlinks, truncated: run.pagesDone >= run.maxPages, gscPages });
  // Parte 1 (técnico completo): bucles de redirección, anchors, hreflang y lang, con lo que el rastreo ya guardaba.
  const anchorRows = (await db.execute(sql`
    SELECT to_hash, anchor, count(*)::int AS n FROM crawl_links
    WHERE run_id = ${run.id} AND from_hash <> to_hash AND NOT nofollow
    GROUP BY to_hash, anchor`)) as unknown as { to_hash: string; anchor: string | null; n: number }[];
  const tp = pages as TecnicoPage[];
  found.push(
    ...redirectLoops(tp),
    ...genericAnchors(tp, [...anchorRows].map((r) => ({ toHash: r.to_hash, anchor: r.anchor, n: Number(r.n) }))),
    ...hreflangIssues(tp),
    ...langMissing(run.rootUrl, tp),
    ...pageRegressions(tp, await previousCrawlPages(projectId, run)),
    ...robotsGoogleIssues(run.rootUrl, run.robotsTxt, tp),
    ...aiCrawlerIssues(run.rootUrl, run.robotsTxt)
  );
  // Parte 6 (técnico 2b): soft 404, staging, nofollow interno, teléfonos del schema y plugins de SEO.
  const nofollowRows = (await db.execute(sql`
    SELECT to_hash, count(*)::int AS n FROM crawl_links WHERE run_id = ${run.id} AND nofollow AND from_hash <> to_hash GROUP BY to_hash`)) as unknown as { to_hash: string; n: number }[];
  const [proj] = await db.select({ clientId: projects.clientId }).from(projects).where(eq(projects.id, projectId)).limit(1);
  const locs = proj?.clientId ? await db.select({ id: clientLocations.id }).from(clientLocations).where(eq(clientLocations.clientId, proj.clientId)).limit(2) : [];
  const probe = soft404Site(run.rootUrl, await probeMissing(run.rootUrl).catch(() => []));
  found.push(
    ...soft404Pages(pages),
    ...(probe ?? []),
    ...stagingLeftovers(run.rootUrl, tp),
    ...internalNofollow(pages, new Map([...nofollowRows].map((r) => [r.to_hash, Number(r.n)])), isIndexable),
    ...schemaPhoneInconsistent(pages, locs.length > 1),
    ...seoPluginsConflict(run.rootUrl, detectTech(tp))
  );
  // Todos los tipos de Salud: lo que ya no aparece se resuelve solo. Si la sonda no fue concluyente, su aviso se deja como está.
  const kinds = SALUD_KINDS.map((k) => k.kind).filter((k) => probe !== null || k !== 'seo.soft_404_site');
  const r = await syncFindings(tenantId, projectId, SALUD_SOURCE, found, kinds);
  // Parte 6 (6b): registro de cambios frente al rastreo anterior (un fallo aquí no tumba la auditoría).
  const changes = await logCrawlChanges(tenantId, projectId, run, new Map(gscPages.map((g) => [g.url, g.clicks]))).catch((e) => {
    console.error('[seo] registro de cambios:', e instanceof Error ? e.message : e);
    return 0;
  });
  return { pages: pages.length, gscPages: gscPages.length, changes, ...r };
}

let registered = false;
/** Registra los tipos de hallazgo y el trabajo de la cola (lo llama lib/seo/register.ts desde wireApp). */
export function registerSaludAudit(): void {
  if (registered) return;
  registered = true;
  for (const k of SEO_KINDS) registerFindingKind({ kind: k.kind, title: k.title, explain: k.explain, severityDefault: k.severityDefault, ruleVersion: k.ruleVersion });
  registerJobKind({
    kind: 'seo.salud.audit',
    timeoutS: 300,
    maxConcurrent: 2,
    maxAttempts: 3,
    run: async (ctx, payload) => {
      const projectId = String(payload.projectId ?? '');
      const runId = String(payload.runId ?? '');
      const attempt = Number(payload.attempt ?? 0);
      const [run] = await db.select().from(crawlRuns).where(eq(crawlRuns.id, runId)).limit(1);
      if (!run) return { skipped: 'rastreo borrado' };
      if (run.status === 'error') throw new Error(`El rastreo falló: ${run.error ?? 'sin detalle'}`);
      if (run.status !== 'hecho') {
        if (attempt * WAIT_MINUTES >= MAX_WAIT_HOURS * 60) throw new Error('El rastreo no terminó a tiempo');
        await enqueueAuditWait(ctx.tenantId, projectId, runId, attempt + 1);
        return { waiting: true, pages: run.pagesDone };
      }
      const r = await auditFinishedCrawl(ctx.tenantId, projectId, run);
      // Tras la auditoría: rehacer el plan de mejora y poner al día el expediente (trabajos aparte de la cola).
      const base = { tenantId: ctx.tenantId, payload: { projectId }, scopeType: 'proyecto' as const, scopeId: projectId };
      await enqueueJob({ ...base, kind: 'seo.plan.regenerate', priority: 5, dedupeKey: `seo.plan:${projectId}` });
      await enqueueJob({ ...base, kind: 'seo.expediente.collect', priority: 6, dedupeKey: `seo.expediente:${projectId}` });
      // Hito 2: el mapa de palabras se rehace con cada auditoría (usa Search Console, no el rastreo).
      await enqueueJob({ ...base, kind: 'seo.mapa.build', priority: 6, dedupeKey: `seo.mapa:${projectId}` });
      // SEO v2: el mapa de contenidos, unos minutos después para que el de palabras ya esté hecho.
      await enqueueJob({ ...base, kind: 'seo.inventario', priority: 7, runAt: new Date(Date.now() + 5 * 60_000), dedupeKey: `seo.inventario:${projectId}` });
      // Parte 1 (técnico 2a): enlaces a otras webs, en un trabajo aparte (peticiones a terceros, con su tiempo).
      await enqueueJob({ ...base, payload: { projectId, runId: run.id }, kind: 'seo.salud.externos', priority: 8, dedupeKey: `seo.salud.externos:${projectId}` });
      // Parte 5c: páginas puerta (vuelve a leer como mucho 20 candidatas y compara su texto propio).
      await enqueueJob({ ...base, payload: { projectId, runId: run.id }, kind: 'seo.salud.puertas', priority: 8, dedupeKey: `seo.salud.puertas:${projectId}` });
      return r;
    }
  });
}
