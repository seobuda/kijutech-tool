import 'server-only';

// SEO v2 · novedades con clientes afectados y ensayos (26 dic 2026; especificación §7). Lee lo que ya vigila Brain (núcleo:
// kb_feed_items) y cruza con cada cliente por reglas. Sin IA. Un ensayo no toca ninguna web: mide lo que cambia una persona.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, findings, kbFeedItems, projects, seoAiQuestions, seoContentPages, seoExperiments, seoLocalPlaces, seoMasterPlanItems, seoMasterPlans, seoNewsImpacts, seoNewsReviews, seoTasks, type SeoExperiment } from '@/lib/db/schema';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { urlVariants } from '@/lib/core/measure';
import { compareExperiment, impactsOf, newsTopics, type ExperimentResult, type NewsTopic, type Period, type ProjectProfile } from '@/lib/seo/novedades/rules';
import { addDays, type TaskDraft } from '@/lib/seo/tareas/rules';
import { createManualTask, madridToday } from '@/lib/seo/tareas/tareas';

const active = (tenantId: string) => and(eq(projects.tenantId, tenantId), eq(projects.service, 'seo'), eq(projects.status, 'active'));

async function profiles(tenantId: string): Promise<(ProjectProfile & { name: string })[]> {
  const ps = await db.select({ id: projects.id, name: projects.name, clientId: projects.clientId, client: clients.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(active(tenantId));
  if (!ps.length) return [];
  const ids = ps.map((p) => p.id);
  const [local, arts, tech, links, ai] = await Promise.all([
    db.selectDistinct({ clientId: seoLocalPlaces.clientId }).from(seoLocalPlaces).where(and(eq(seoLocalPlaces.tenantId, tenantId), eq(seoLocalPlaces.role, 'cliente'), eq(seoLocalPlaces.status, 'confirmada'))),
    db.select({ id: seoContentPages.projectId, n: sql<number>`count(*)::int` }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), inArray(seoContentPages.projectId, ids), eq(seoContentPages.active, true), eq(seoContentPages.pageType, 'articulo'))).groupBy(seoContentPages.projectId),
    db.select({ id: findings.projectId, n: sql<number>`count(*)::int` }).from(findings).where(and(eq(findings.tenantId, tenantId), inArray(findings.projectId, ids), eq(findings.status, 'abierto'), inArray(findings.severity, ['critico', 'importante']))).groupBy(findings.projectId),
    db.selectDistinct({ id: seoMasterPlanItems.projectId }).from(seoMasterPlanItems).innerJoin(seoMasterPlans, eq(seoMasterPlans.id, seoMasterPlanItems.planId)).where(and(eq(seoMasterPlans.tenantId, tenantId), eq(seoMasterPlans.status, 'aprobado'), eq(seoMasterPlanItems.kind, 'autoridad'))),
    db.selectDistinct({ id: seoAiQuestions.projectId }).from(seoAiQuestions).where(eq(seoAiQuestions.tenantId, tenantId))
  ]);
  return ps.map((p) => ({ id: p.id, name: p.client ?? p.name, isLocal: local.some((l) => l.clientId === p.clientId), articles: Number(arts.find((a) => a.id === p.id)?.n ?? 0), technical: Number(tech.find((a) => a.id === p.id)?.n ?? 0), hasLinksLine: links.some((l) => l.id === p.id), hasAiPanel: ai.some((l) => l.id === p.id) }));
}

const FEEDS = ['seo', 'seo_ext'];
/** Cruza lo publicado en los últimos 45 días con los clientes. Lo ya decidido no se toca. */
export async function matchNews(tenantId: string): Promise<{ items: number; impacts: number }> {
  const items = await db
    .select({ id: kbFeedItems.id, title: kbFeedItems.title, summary: kbFeedItems.summary, kind: kbFeedItems.kind })
    .from(kbFeedItems)
    .leftJoin(seoNewsReviews, eq(seoNewsReviews.feedItemId, kbFeedItems.id))
    .where(and(eq(kbFeedItems.tenantId, tenantId), inArray(kbFeedItems.domain, FEEDS), sql`coalesce(${kbFeedItems.publishedAt}, ${kbFeedItems.createdAt}) > now() - interval '45 days'`, sql`coalesce(${seoNewsReviews.status}, 'nueva') = 'nueva'`))
    .limit(300);
  if (!items.length) return { items: 0, impacts: 0 };
  const ps = await profiles(tenantId);
  const rows = items.flatMap((i) => impactsOf(newsTopics(i), ps).map((x) => ({ tenantId, feedItemId: i.id, projectId: x.projectId, reason: x.reason })));
  for (let i = 0; i < rows.length; i += 500) await db.insert(seoNewsImpacts).values(rows.slice(i, i + 500)).onConflictDoUpdate({ target: [seoNewsImpacts.feedItemId, seoNewsImpacts.projectId], set: { reason: sql`excluded.reason` } });
  return { items: items.length, impacts: rows.length };
}

export type NewsView = { id: string; title: string; summary: string | null; url: string | null; publishedAt: string | null; kind: string; official: boolean; topics: NewsTopic[]; status: string; decidedBy: string | null; impacts: { projectId: string; name: string; reason: string; taskId: string | null }[] };
export async function listNews(tenantId: string, filter: 'nuevas' | 'tratadas' | 'todas' = 'nuevas', limit = 40): Promise<NewsView[]> {
  const st = sql<string>`coalesce(${seoNewsReviews.status}, 'nueva')`;
  const rows = await db
    .select({ i: kbFeedItems, status: st, decidedBy: seoNewsReviews.decidedBy })
    .from(kbFeedItems)
    .leftJoin(seoNewsReviews, eq(seoNewsReviews.feedItemId, kbFeedItems.id))
    .where(and(eq(kbFeedItems.tenantId, tenantId), inArray(kbFeedItems.domain, FEEDS), filter === 'todas' ? undefined : filter === 'nuevas' ? sql`${st} = 'nueva'` : sql`${st} <> 'nueva'`))
    .orderBy(sql`(${kbFeedItems.kind} IN ('core_update', 'incidencia')) DESC`, sql`(${kbFeedItems.domain} = 'seo') DESC`, sql`${kbFeedItems.publishedAt} DESC NULLS LAST`)
    .limit(limit);
  const ids = rows.map((r) => r.i.id);
  const imp = ids.length
    ? await db.select({ x: seoNewsImpacts, name: projects.name, client: clients.name }).from(seoNewsImpacts).innerJoin(projects, eq(projects.id, seoNewsImpacts.projectId)).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(seoNewsImpacts.tenantId, tenantId), inArray(seoNewsImpacts.feedItemId, ids), eq(projects.status, 'active')))
    : [];
  return rows.map(({ i, status, decidedBy }) => ({
    id: i.id,
    title: i.title,
    summary: i.summary,
    url: i.url && /^https?:\/\//i.test(i.url) ? i.url : null,
    publishedAt: i.publishedAt?.toISOString() ?? null,
    kind: i.kind,
    official: i.domain === 'seo',
    topics: newsTopics(i),
    status,
    decidedBy,
    impacts: imp.filter((x) => x.x.feedItemId === i.id).map((x) => ({ projectId: x.x.projectId, name: x.client ?? x.name, reason: x.x.reason, taskId: x.x.taskId })).sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }));
}

async function ownItem(tenantId: string, id: string) {
  const [i] = await db.select().from(kbFeedItems).where(and(eq(kbFeedItems.id, id), eq(kbFeedItems.tenantId, tenantId), inArray(kbFeedItems.domain, FEEDS))).limit(1);
  return i ?? null;
}
export async function reviewNews(tenantId: string, id: string, status: 'nueva' | 'tratada' | 'no_aplica', by: string, note: string | null = null): Promise<boolean> {
  if (!(await ownItem(tenantId, id))) return false;
  const v = { status, note: note?.slice(0, 1000) ?? null, decidedBy: by.slice(0, 120), decidedAt: new Date() };
  await db.insert(seoNewsReviews).values({ feedItemId: id, tenantId, ...v }).onConflictDoUpdate({ target: seoNewsReviews.feedItemId, set: v });
  return true;
}

/** Una tarea de comprobación por cliente afectado. Repetirlo no duplica. Marca la novedad como tratada. */
export async function newsToTasks(tenantId: string, id: string, projectIds: string[], by: string): Promise<{ created: number } | null> {
  const i = await ownItem(tenantId, id);
  if (!i) return null;
  const imp = await db.select().from(seoNewsImpacts).where(and(eq(seoNewsImpacts.tenantId, tenantId), eq(seoNewsImpacts.feedItemId, id)));
  const chosen = imp.filter((x) => projectIds.includes(x.projectId) && !x.taskId);
  for (const x of chosen) {
    const d: TaskDraft = {
      dedupeKey: `novedad:${id}`,
      origin: 'novedad',
      originRef: id,
      title: `Comprueba si le afecta: ${i.title}`.slice(0, 300),
      why: `${x.reason}.`,
      gain: 'Adelantarse al cambio, o descartar que le afecte.',
      steps: i.kind === 'core_update' || i.kind === 'incidencia' ? ['Lee la nota oficial', 'Compara los clics de antes y después de la fecha', 'Apunta qué páginas han cambiado de posición', 'Si hay caída, abre la tarea de cada página'] : ['Lee la novedad', 'Busca en la web del cliente lo que menciona', 'Apunta qué habría que cambiar', 'Si no aplica, marca «No es un problema» y di por qué'],
      doneWhen: 'Queda escrito si le afecta y qué se hace.',
      evidence: [{ text: i.url ?? i.title, confirmed: i.domain === 'seo' }],
      prepared: [{ label: 'Ver la novedad', href: '/dashboard/seo/novedades' }],
      confidence: 'por_comprobar',
      level: 'tu',
      priority: i.kind === 'core_update' ? 1 : 2,
      minutes: 20
    };
    const taskId = await createManualTask(tenantId, x.projectId, d, by);
    await db.update(seoNewsImpacts).set({ taskId }).where(eq(seoNewsImpacts.id, x.id));
  }
  if (chosen.length) await reviewNews(tenantId, id, 'tratada', by);
  return { created: chosen.length };
}

// --- Ensayos ----------------------------------------------------------------------------------------------------------
export type ExperimentInput = { projectId: string; feedItemId?: string | null; title: string; hypothesis: string; change: string; metric: string; testUrls: string[]; controlUrls: string[]; days: number };
export type ExperimentView = Omit<SeoExperiment, 'createdAt' | 'updatedAt' | 'result'> & { name: string; result: (ExperimentResult & { to: string }) | null };

export async function createExperiment(tenantId: string, i: ExperimentInput, by: string): Promise<{ ok: boolean; error?: string; id?: string }> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(active(tenantId), eq(projects.id, i.projectId))).limit(1);
  if (!p) return { ok: false, error: 'Proyecto no encontrado' };
  if (i.feedItemId && !(await ownItem(tenantId, i.feedItemId))) return { ok: false, error: 'Novedad no encontrada' };
  const title = i.title.trim();
  if (title.length < 5 || i.hypothesis.trim().length < 10 || i.change.trim().length < 5) return { ok: false, error: 'Faltan el título, la hipótesis o el cambio' };
  if (!['clics', 'impresiones', 'posicion'].includes(i.metric)) return { ok: false, error: 'Métrica no válida' };
  if (!(i.days >= 14 && i.days <= 120)) return { ok: false, error: 'Un ensayo dura entre 14 y 120 días' };
  const clean = (l: string[]) => [...new Set(l.map((u) => u.trim()).filter(Boolean))].slice(0, 30);
  const test = clean(i.testUrls);
  const control = clean(i.controlUrls);
  if (!test.length) return { ok: false, error: 'Indica al menos una página de prueba' };
  if ([...test, ...control].some((u) => !/^https?:\/\/[^\s]+$/i.test(u))) return { ok: false, error: 'Las páginas van con su dirección completa (https://…)' };
  if (test.some((u) => control.includes(u))) return { ok: false, error: 'Una página no puede ser de prueba y de control' };
  const [row] = await db.insert(seoExperiments).values({ tenantId, projectId: i.projectId, feedItemId: i.feedItemId ?? null, title: title.slice(0, 200), hypothesis: i.hypothesis.trim().slice(0, 1000), change: i.change.trim().slice(0, 1000), metric: i.metric, testUrls: test, controlUrls: control, endsOn: addDays(madridToday(), i.days), createdBy: by.slice(0, 120) }).returning({ id: seoExperiments.id });
  return { ok: true, id: row.id };
}

/** Empezar abre la tarea del cambio: lo hace una persona. La duración pedida se cuenta desde hoy. */
export async function startExperiment(tenantId: string, id: string, by: string): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const today = madridToday();
  const [e] = await db.update(seoExperiments).set({ status: 'en_marcha', startsOn: today, endsOn: sql`${seoExperiments.endsOn} + (${today}::date - (${seoExperiments.createdAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid')::date)`, updatedAt: new Date() }).where(and(eq(seoExperiments.id, id), eq(seoExperiments.tenantId, tenantId), eq(seoExperiments.status, 'propuesto'))).returning();
  if (!e) return { ok: false, error: 'El ensayo ya no está propuesto' };
  await createManualTask(
    tenantId,
    e.projectId,
    { dedupeKey: `ensayo:${id}`, origin: 'ensayo', originRef: id, title: `Ensayo: ${e.title}`.slice(0, 300), why: e.hypothesis, gain: 'Saber si funciona antes de hacerlo en más páginas.', steps: [e.change, 'Aplícalo solo en las páginas de prueba', 'No toques las de control hasta que termine'], doneWhen: 'El cambio está en todas las páginas de prueba.', evidence: e.testUrls.map((u) => ({ text: u, confirmed: true })), prepared: [], confidence: 'por_comprobar', level: 'revision', priority: 2, minutes: Math.max(20, e.testUrls.length * 15) },
    by
  );
  return { ok: true, projectId: e.projectId };
}

async function period(propertyId: number, urls: string[], from: string, to: string): Promise<Period> {
  const v = [...new Set(urls.flatMap(urlVariants))];
  if (!v.length) return { clicks: 0, impressions: 0, position: null };
  const [r] = (await db.execute(sql`
    SELECT coalesce(sum(d.clicks), 0)::int AS c, coalesce(sum(d.impressions), 0)::int AS i, CASE WHEN sum(d.impressions) > 0 THEN sum(d.pos_sum) / sum(d.impressions) END AS p
    FROM gsc_daily d JOIN gsc_pages pg ON pg.id = d.page_id
    WHERE d.property_id = ${propertyId} AND d.search_type = 1 AND d.date BETWEEN ${from}::date AND ${to}::date AND pg.url IN (${sql.join(v.map((u) => sql`${u}`), sql`, `)})`)) as unknown as { c: number; i: number; p: number | null }[];
  return { clicks: Number(r?.c ?? 0), impressions: Number(r?.i ?? 0), position: r?.p == null ? null : Number(r.p) };
}

/** Resultado hasta hoy: mismo número de días antes y después del comienzo. Null si todavía no hay 7 días de datos. */
export async function measureExperiment(e: Pick<SeoExperiment, 'tenantId' | 'projectId' | 'startsOn' | 'endsOn' | 'metric' | 'testUrls' | 'controlUrls'>): Promise<(ExperimentResult & { to: string }) | null> {
  if (!e.startsOn) return null;
  const prop = (await gscPropertiesForProject(e.tenantId, e.projectId)).sort((a, b) => Number(b.kind === 'dominio') - Number(a.kind === 'dominio'))[0];
  if (!prop?.lastDate) return null;
  const last = String(prop.lastDate).slice(0, 10);
  const to = e.endsOn && e.endsOn < last ? e.endsOn : last;
  const days = Math.round((Date.parse(to) - Date.parse(e.startsOn)) / 86_400_000) + 1;
  if (days < 7) return null;
  const pre: [string, string] = [addDays(e.startsOn, -days), addDays(e.startsOn, -1)];
  // Sin historial completo de antes no hay comparación honrada.
  if (prop.firstDate && String(prop.firstDate).slice(0, 10) > pre[0]) return { testPct: null, controlPct: null, diff: null, verdict: 'sin_datos', to };
  const both = async (urls: string[]) => ({ before: await period(prop.id, urls, ...pre), after: await period(prop.id, urls, e.startsOn!, to) });
  return { ...compareExperiment(e.metric, await both(e.testUrls), e.controlUrls.length ? await both(e.controlUrls) : null), to };
}

export async function finishExperiment(tenantId: string, id: string, conclusion: string, discard: boolean): Promise<{ ok: boolean; error?: string; projectId?: string }> {
  const text = conclusion.trim();
  if (text.length < 5) return { ok: false, error: discard ? 'Di por qué se descarta' : 'Escribe la conclusión' };
  const [e] = await db.select().from(seoExperiments).where(and(eq(seoExperiments.id, id), eq(seoExperiments.tenantId, tenantId))).limit(1);
  if (!e || !(discard ? ['propuesto', 'en_marcha'] : ['en_marcha']).includes(e.status)) return { ok: false, error: 'El ensayo ya no está en ese estado' };
  const result = discard ? null : await measureExperiment(e);
  await db.update(seoExperiments).set({ status: discard ? 'descartado' : 'terminado', conclusion: text.slice(0, 1000), result, updatedAt: new Date() }).where(and(eq(seoExperiments.id, id), eq(seoExperiments.status, e.status)));
  if (discard) await db.update(seoTasks).set({ status: 'cerrada', updatedAt: new Date() }).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, e.projectId), eq(seoTasks.dedupeKey, `ensayo:${id}`), inArray(seoTasks.status, ['pendiente', 'esperando'])));
  return { ok: true, projectId: e.projectId };
}

export async function listExperiments(tenantId: string, projectId?: string): Promise<ExperimentView[]> {
  const rows = await db.select({ e: seoExperiments, name: projects.name, client: clients.name }).from(seoExperiments).innerJoin(projects, eq(projects.id, seoExperiments.projectId)).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(seoExperiments.tenantId, tenantId), projectId ? eq(seoExperiments.projectId, projectId) : undefined)).orderBy(desc(seoExperiments.createdAt)).limit(60);
  return Promise.all(
    rows.map(async ({ e, name, client }) => {
      const { createdAt: _c, updatedAt: _u, result, ...rest } = e;
      return { ...rest, name: client ?? name, result: e.status === 'en_marcha' ? await measureExperiment(e).catch(() => null) : ((result as ExperimentView['result']) ?? null) };
    })
  );
}
