import 'server-only';

// SEO · Demanda (parte 7, 27 nov 2026; docs/DISENO-SEO-DEMANDA.md con la auditoría Opus). Proceso «seo.demanda» (mensual):
// volumen (Google Ads) de las búsquedas principales de los temas, SERP en directo de los temas con más valor (intención y
// tipo de página por la SERP real, URLs del top 10) y hallazgos «misma intención» y «demanda sin página». Las ideas de
// palabras se piden a mano (botón, con su coste). Todo con el tope de gasto del proyecto.
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientCompetitors, clients, jobs, findings, projects, seoContentPages, seoDemand, seoDossierFacts, seoRankKeywords, seoTopicQueries, seoTopics } from '@/lib/db/schema';
import { serpSource } from '@/lib/core/capabilities';
import { syncFindings } from '@/lib/core/findings';
import { leerGuardado } from '@/lib/seo/paginas/datos';
import { semillas, vaPorTemas } from '@/lib/seo/expediente/semillas';
import { brandTokens, host, normText } from '@/lib/seo/expediente/rules';
import { canSpend, recordDataSpend } from '@/lib/seo/gasto';
import { projectWebUrl } from '@/lib/seo/salud/audit';
import { projectLocation } from '@/lib/seo/posiciones/posiciones';
import { kwKey, MAX_KEYWORDS } from '@/lib/seo/posiciones/rules';
import { enqueueKeywordMap, valueContext } from '@/lib/seo/mapa/mapa';
import { ordenarIdeas, temasGuardados } from '@/lib/seo/demanda/agrupar';
import { TEMAS_JOB } from '@/lib/seo/demanda/agrupar-rules';
import { envuelta, buscaPagina, closestTopic, DEMANDA_KINDS, DEMANDA_SOURCE, demandWithoutPage, filterIdeas, keywordKey, sameIntentPairs, serpIntent } from '@/lib/seo/demanda/rules';
import { isProviderUnavailable } from '@/lib/core/provider-errors';

type Outcome = { status: 'ok' | 'aviso' | 'omitido'; summary: string };
const VOLUME_COST = 0.09;
const SERP_COST = 0.002;
const IDEAS_COST = 0.09;
const MAX_VOLUME_TOPICS = 300;
const MAX_SERP_TOPICS = 40;
const DAYS30 = 30 * 86_400_000;

async function zona(projectId: string): Promise<string | null> {
  const [z] = await db.select({ value: seoDossierFacts.value }).from(seoDossierFacts).where(and(eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.field, 'zona'), eq(seoDossierFacts.status, 'confirmado'))).limit(1);
  return typeof z?.value === 'string' ? z.value : null;
}

type TopicRow = { id: string; topicKey: string; name: string; url: string | null; metrics: Record<string, unknown>; queries: string[] };
async function activeTopics(projectId: string): Promise<TopicRow[]> {
  const ts = await db.select({ id: seoTopics.id, topicKey: seoTopics.topicKey, name: seoTopics.name, url: seoTopics.url, metrics: seoTopics.metrics }).from(seoTopics).where(and(eq(seoTopics.projectId, projectId), eq(seoTopics.status, 'activo')));
  if (!ts.length) return [];
  const qs = await db.select({ topicId: seoTopicQueries.topicId, query: seoTopicQueries.query, impressions: seoTopicQueries.impressions }).from(seoTopicQueries).where(inArray(seoTopicQueries.topicId, ts.map((t) => t.id)));
  const byTopic = new Map<string, { query: string; impressions: number }[]>();
  for (const q of qs) byTopic.set(q.topicId, [...(byTopic.get(q.topicId) ?? []), q]);
  const score = (t: (typeof ts)[number]) => (Number((t.metrics as Record<string, unknown>).valor) || 1) * (Number((t.metrics as Record<string, unknown>).impresiones) || 0);
  return ts
    .filter((t) => !(t.metrics as Record<string, unknown>).esMarca)
    .sort((a, b) => score(b) - score(a))
    .map((t) => ({ id: t.id, topicKey: t.topicKey, name: t.name, url: t.url, metrics: t.metrics as Record<string, unknown>, queries: (byTopic.get(t.id) ?? []).sort((a, b) => b.impressions - a.impressions).map((q) => q.query) }));
}

async function upsertDemand(tenantId: string, projectId: string, keyword: string, set: Partial<typeof seoDemand.$inferInsert>, insertExtra: Partial<typeof seoDemand.$inferInsert> = {}): Promise<void> {
  const key = keywordKey(keyword);
  await db
    .insert(seoDemand)
    .values({ tenantId, projectId, keyword: keyword.slice(0, 200), keywordKey: key, language: 'es', origin: 'mapa', status: 'auto', ...insertExtra, ...set })
    .onConflictDoUpdate({ target: [seoDemand.projectId, seoDemand.keywordKey, seoDemand.language], set: { ...set, updatedAt: new Date() } });
}

export async function runDemanda(tenantId: string, projectId: string, heartbeat: () => Promise<void> = async () => undefined): Promise<Outcome> {
  const src = serpSource();
  if (!src || !(await src.isConnected(tenantId).catch(() => false))) return { status: 'omitido', summary: 'DataForSEO no está conectado (Agentes → Integraciones).' };
  const home = await projectWebUrl(tenantId, projectId);
  const clientHost = (host(home) ?? '').replace(/^www\./, '');
  const topics = await activeTopics(projectId);
  // Sin Search Console no hay mapa: la demanda sale de sus servicios o de sus temas, una vez al mes.
  let ideasNuevas = 0;
  if (!topics.length) {
    if (!(await semillas(projectId)).length) return { status: 'omitido', summary: 'Faltan Search Console o confirmar sus servicios o temas.' };
    const [reciente] = await db.select({ id: seoDemand.id }).from(seoDemand).where(and(eq(seoDemand.projectId, projectId), eq(seoDemand.origin, 'idea'), gte(seoDemand.updatedAt, new Date(Date.now() - DAYS30)))).limit(1);
    try {
      if (!reciente) ideasNuevas = await generateIdeas(tenantId, projectId);
    } catch (e) {
      if (e instanceof DemandaError) return { status: 'omitido', summary: e.message };
      throw e;
    }
  }
  const loc = await projectLocation(tenantId, await zona(projectId));
  const parts: string[] = ideasNuevas ? [`${ideasNuevas} ideas de búsquedas`] : [];
  // Proveedor en pausa (sin saldo o sin acceso): se para la pasada y se dice en el resumen (2 dic 2026).
  let paused: string | null = null;
  const existing = await db.select().from(seoDemand).where(eq(seoDemand.projectId, projectId));
  const byKey = new Map(existing.map((e) => [e.keywordKey, e]));
  const fresh = (d: Date | null | undefined) => d && Date.now() - d.getTime() < DAYS30;

  // 1. Volumen de las búsquedas principales (3 por tema) de los temas con más valor.
  if (src.volumes) {
    const want = [...new Map(topics.slice(0, MAX_VOLUME_TOPICS).flatMap((t) => t.queries.slice(0, 3)).filter((q) => q.length <= 80 && q.trim().split(/\s+/).length <= 10).map((q) => [keywordKey(q), q])).values()].filter((q) => !fresh(byKey.get(keywordKey(q))?.volumeAt));
    if (want.length && (await canSpend(projectId, VOLUME_COST)).ok) {
      // Un fallo del proveedor no tumba la pasada (la SERP y los hallazgos siguen); un fallo de la base, sí (se ve).
      let r: Awaited<ReturnType<NonNullable<typeof src.volumes>>> | null = null;
      try {
        r = await src.volumes(tenantId, want.slice(0, 1000), loc.name, 'es');
      } catch (e) {
        if (isProviderUnavailable(e)) {
          paused = e.message;
        } else {
          console.error('[seo] demanda: volumen:', e instanceof Error ? e.message : e);
          parts.push('volumen: el proveedor falló');
        }
      }
      if (r) {
        await recordDataSpend(tenantId, projectId, 'serp', 'demanda: volumen de los temas', r.costUsd || VOLUME_COST);
        // Sin dato (búsqueda que Google Ads no admite o que no devolvió) = null, no 0 («sin búsquedas»), 2 dic 2026.
        for (const q of want.slice(0, 1000)) await upsertDemand(tenantId, projectId, q, { volume: r.volumes.has(q.toLowerCase()) ? (r.volumes.get(q.toLowerCase()) ?? 0) : null, volumeAt: new Date() });
        parts.push(`volumen de ${Math.min(want.length, 1000)} búsquedas`);
      }
    }
  }
  await heartbeat();

  // 2. SERP de la búsqueda principal de los temas con más valor y de las ideas seguidas.
  const followed = existing.filter((e) => e.origin === 'idea' && e.status === 'seguida').map((e) => ({ q: e.keyword, topicKey: e.topicKey }));
  const serpList = [...topics.slice(0, MAX_SERP_TOPICS).filter((t) => t.queries[0]).map((t) => ({ q: t.queries[0], topicKey: t.topicKey })), ...followed.slice(0, 10)].filter((x) => { const d = byKey.get(keywordKey(x.q)); return !fresh(d?.serpAt) || d?.top10Urls?.some(envuelta); });
  let serps = 0;
  const A_LA_VEZ = 5;
  const leer = async (x: (typeof serpList)[number]) => {
    try {
      const r = await src.search(tenantId, { keyword: x.q, location: loc.name, language: 'es', depth: 10 });
      await recordDataSpend(tenantId, projectId, 'serp', 'demanda: intención por la SERP', r.costUsd ?? SERP_COST);
      const urls = r.organic.filter((o) => o.rank <= 10).sort((a, b) => a.rank - b.rank).map((o) => o.url).filter(Boolean);
      const it = serpIntent(urls, r.localPack.length ? ['local_pack'] : [], x.q);
      await upsertDemand(tenantId, projectId, x.q, { top10Urls: urls, intent: it.intent, pageType: it.pageType, serpAt: new Date(), topicKey: x.topicKey }, { topicKey: x.topicKey });
      serps++;
    } catch (e) {
      // Sin saldo o sin acceso: parar la pasada (antes seguía con las 40 búsquedas y anotaba 40 errores, 28 nov 2026).
      if (isProviderUnavailable(e)) {
        paused = e.message;
        return;
      }
      console.error('[seo] demanda: SERP:', e instanceof Error ? e.message : e);
    }
  };
  // De cinco en cinco: cada una tarda de 5 a 40 segundos y de una en una no cabían en el tiempo del trabajo.
  for (let i = 0; i < serpList.length && !paused; i += A_LA_VEZ) {
    const lote = serpList.slice(i, i + A_LA_VEZ);
    if (!(await canSpend(projectId, SERP_COST * lote.length)).ok) break;
    await Promise.all(lote.map(leer));
    await heartbeat();
  }
  if (serps) parts.push(`${serps} SERP leídas`);
  if (paused) parts.push(`DataForSEO en pausa (${paused.replace(/^.*?·\s*/, '')}); cuando esté resuelto, «Rehacer» o la próxima pasada programada lo completan`);

  // 3. Hallazgos: misma intención (temas con página) y demanda sin página (ideas).
  const all = await db.select().from(seoDemand).where(eq(seoDemand.projectId, projectId));
  const serpByKey = new Map(all.filter((d) => d.top10Urls?.length).map((d) => [d.keywordKey, d]));
  const blockedRows = await db.select({ url: findings.url, evidence: findings.evidence }).from(findings).where(and(eq(findings.projectId, projectId), eq(findings.status, 'abierto'), inArray(findings.kind, ['seo.cannibalization', 'seo.topic_unclear_page'])));
  const blocked = new Set(blockedRows.flatMap((b) => [b.url ?? '', ...(((b.evidence as { paginas?: string[] } | null)?.paginas ?? []) as string[])]).filter(Boolean));
  const topicSerps = topics
    .filter((t) => t.queries[0] && serpByKey.has(keywordKey(t.queries[0])))
    .map((t) => ({ topicKey: t.topicKey, name: t.name, url: t.url, position: typeof t.metrics.posicion === 'number' ? (t.metrics.posicion as number) : null, top10: serpByKey.get(keywordKey(t.queries[0]))!.top10Urls ?? [] }));
  const topicByKey = new Map(topics.map((t) => [t.topicKey, t]));
  const ideas = all.filter((d) => d.origin === 'idea' && (d.status === 'nueva' || d.status === 'seguida'));
  const { urls, tiene } = await paginasDelMapa(projectId);
  // Ni lo que ya tiene página ni lo que no es para esta web es un hallazgo.
  const temas = new Set((await temasGuardados(tenantId, projectId))?.temas.filter((t) => !t.encaja || (t.url && urls.has(t.url))).flatMap((t) => t.claves) ?? []);
  const found = [
    ...sameIntentPairs(topicSerps, clientHost, blocked),
    ...demandWithoutPage(ideas.map((i) => ({ keyword: i.keyword, volume: i.volume, topicHasPage: Boolean(i.topicKey && topicByKey.get(i.topicKey)?.url) || Boolean(tiene(i.keyword)) || temas.has(i.keywordKey), intent: i.intent })))
  ];
  await syncFindings(tenantId, projectId, DEMANDA_SOURCE, found, DEMANDA_KINDS);
  // El mapa toma el volumen y la intención en su próxima pasada: se rehace ahora (usa la caché de embeddings).
  if (parts.length && topics.length) await enqueueKeywordMap(tenantId, projectId);
  // Puede haber páginas nuevas que ya respondan a un tema.
  if (ideas.length) await ordenarIdeas(tenantId, projectId);
  return { status: found.length ? 'aviso' : 'ok', summary: [...parts, `${found.length} hallazgo${found.length === 1 ? '' : 's'}`].join(' · ') };
}

// --- Ideas (bajo demanda) --------------------------------------------------------------------------------------------

export class DemandaError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

export async function generateIdeas(tenantId: string, projectId: string): Promise<number> {
  const src = serpSource();
  if (!src?.keywordIdeas || !(await src.isConnected(tenantId).catch(() => false))) throw new DemandaError('DataForSEO no está conectado (Agentes → Integraciones).');
  const [p] = await db.select({ clientId: projects.clientId, offerings: clients.offerings, business: clients.business }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new DemandaError('Proyecto no encontrado');
  const { contexto } = await leerGuardado(tenantId, projectId);
  const facts = await db.select({ field: seoDossierFacts.field, value: seoDossierFacts.value, status: seoDossierFacts.status }).from(seoDossierFacts).where(eq(seoDossierFacts.projectId, projectId));
  const seeds = await semillas(projectId);
  if (!seeds.length) throw new DemandaError('Confirma antes sus servicios o sus temas en el Expediente: son las semillas de las ideas.');
  const check = await canSpend(projectId, IDEAS_COST);
  if (!check.ok) throw new DemandaError('Se ha llegado al tope de gasto de datos de este mes.');
  const loc = await projectLocation(tenantId, typeof facts.find((f) => f.field === 'zona' && f.status === 'confirmado')?.value === 'string' ? (facts.find((f) => f.field === 'zona' && f.status === 'confirmado')!.value as string) : null);
  const r = await src.keywordIdeas(tenantId, seeds, loc.name, 'es');
  await recordDataSpend(tenantId, projectId, 'serp', 'demanda: ideas de palabras', r.costUsd || IDEAS_COST);
  const comps = p.clientId ? await db.select({ name: clientCompetitors.name, domain: clientCompetitors.domain }).from(clientCompetitors).where(and(eq(clientCompetitors.clientId, p.clientId), eq(clientCompetitors.status, 'confirmado'))) : [];
  const competitorTokens = comps.flatMap((c) => [brandTokens([c.name]), c.domain ? [normText(c.domain.replace(/^www\./, '').split('.')[0])] : []]).filter((t) => t.length);
  const existing = await db.select({ key: seoDemand.keywordKey, origin: seoDemand.origin }).from(seoDemand).where(eq(seoDemand.projectId, projectId));
  // Lo que el cliente no quiere (memoria del cliente, «restricción»), como en el mapa.
  const ctx = await valueContext(tenantId, projectId, p.clientId, null);
  const kept = filterIdeas(r.ideas, { competitorTokens, avoid: ctx.avoid, known: new Set(existing.map((e) => e.key)), suyo: [...seeds, p.offerings, p.business, ...(contexto?.vigente?.vende.map((x) => x.texto) ?? [])].filter(Boolean).join(' ') });
  const topics = await activeTopics(projectId);
  const monthlyOf = new Map(r.ideas.map((i) => [i.keyword, i.monthly]));
  for (const i of kept) {
    await upsertDemand(
      tenantId,
      projectId,
      i.keyword,
      { volume: i.volume, cpc: i.cpc, competition: i.competition, monthly: monthlyOf.get(i.keyword) ?? null, volumeAt: new Date(), seed: seeds.join(', ').slice(0, 200) },
      { origin: 'idea', status: 'nueva', topicKey: closestTopic(i.keyword, topics) }
    );
  }
  if (kept.length) await ordenarIdeas(tenantId, projectId);
  return kept.length;
}

export async function setIdeaStatus(tenantId: string, projectId: string, id: string, status: 'seguida' | 'descartada' | 'nueva'): Promise<{ ok: true; message?: string } | { ok: false; error: string }> {
  const [d] = await db.select().from(seoDemand).where(and(eq(seoDemand.id, id), eq(seoDemand.projectId, projectId), eq(seoDemand.tenantId, tenantId))).limit(1);
  if (!d || d.origin !== 'idea') return { ok: false, error: 'Idea no encontrada' };
  if (status === 'seguida' && !d.rankKeywordId) {
    const active = await db.select({ n: sql<number>`count(*)::int` }).from(seoRankKeywords).where(and(eq(seoRankKeywords.projectId, projectId), eq(seoRankKeywords.status, 'activa')));
    if (Number(active[0]?.n ?? 0) >= MAX_KEYWORDS) return { ok: false, error: `Ya se siguen ${MAX_KEYWORDS} búsquedas en Posiciones: quita una antes.` };
    let [rk] = await db
      .insert(seoRankKeywords)
      .values({ tenantId, projectId, keyword: d.keyword.slice(0, 150), keywordKey: kwKey(d.keyword).slice(0, 150), origin: 'manual', language: d.language, volume: d.volume, volumeAt: d.volumeAt })
      .onConflictDoNothing()
      .returning({ id: seoRankKeywords.id });
    if (!rk) {
      // Ya existía (quizá quitada o en pausa): se reactiva y se enlaza.
      [rk] = await db
        .update(seoRankKeywords)
        .set({ status: 'activa', updatedAt: new Date() })
        .where(and(eq(seoRankKeywords.projectId, projectId), eq(seoRankKeywords.keywordKey, kwKey(d.keyword).slice(0, 150))))
        .returning({ id: seoRankKeywords.id });
    }
    await db.update(seoDemand).set({ status, rankKeywordId: rk?.id ?? null, updatedAt: new Date() }).where(eq(seoDemand.id, d.id));
    return { ok: true, message: 'Se seguirá en Posiciones desde la próxima comprobación.' };
  }
  await db.update(seoDemand).set({ status, updatedAt: new Date() }).where(eq(seoDemand.id, d.id));
  return { ok: true };
}

export type IdeaView = { id: string; keyword: string; volume: number | null; cpc: number | null; competition: string | null; status: string; intent: string | null; /** Por qué no es para esta web. */ noEncaja: string | null; topicName: string | null; topicUrl: string | null; monthly: { month: string; volume: number }[] | null };
/** Las direcciones de la web y la página que ya responde a cada búsqueda. */
async function paginasDelMapa(projectId: string) {
  const [todas, porTemas] = await Promise.all([
    db.select({ url: seoContentPages.url, title: seoContentPages.title, h1: seoContentPages.h1, mainQuery: seoContentPages.mainQuery, pageType: seoContentPages.pageType }).from(seoContentPages).where(and(eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true))),
    vaPorTemas(projectId)
  ]);
  return { urls: new Set(todas.map((x) => x.url)), tiene: buscaPagina(todas, porTemas) };
}

export type DemandView = { /** Falso: aún no se sabe qué páginas tiene la web. */ conMapa: boolean; /** Brain está juntando las búsquedas en temas. */ ordenando: boolean; ideas: IdeaView[]; lastIdeasAt: string | null; volumes: number; serps: number; intents: Record<string, number> };
export async function getDemandView(tenantId: string, projectId: string): Promise<DemandView> {
  const rows = await db.select().from(seoDemand).where(and(eq(seoDemand.tenantId, tenantId), eq(seoDemand.projectId, projectId))).orderBy(desc(seoDemand.volume));
  const topics = await db.select({ topicKey: seoTopics.topicKey, name: seoTopics.name, url: seoTopics.url }).from(seoTopics).where(eq(seoTopics.projectId, projectId));
  const tk = new Map(topics.map((t) => [t.topicKey, t]));
  const { urls, tiene } = await paginasDelMapa(projectId);
  const [ordenando] = await db.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.tenantId, tenantId), eq(jobs.kind, TEMAS_JOB), eq(jobs.scopeId, projectId), inArray(jobs.status, ['pendiente', 'en_curso']))).limit(1);
  const ideas = rows.filter((r) => r.origin === 'idea');
  // Un tema entero tiene página o no la tiene: la que puso Brain, si sigue viva, o la que responde a su búsqueda principal.
  const porClave = new Map(ideas.map((r) => [r.keywordKey, r]));
  const temas = new Map((await temasGuardados(tenantId, projectId))?.temas.flatMap((t) => {
    const principal = t.claves.flatMap((k) => porClave.get(k) ?? []).filter((r) => r.status !== 'descartada').sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))[0];
    const url = t.url && urls.has(t.url) ? t.url : ((principal && tiene(principal.keyword)?.url) ?? t.claves.map((k) => tk.get(porClave.get(k)?.topicKey ?? '')?.url).find(Boolean) ?? null);
    return t.claves.map((k) => [k, { ...t, url }] as const);
  }) ?? []);
  const delTema = (r: (typeof ideas)[number], t?: { titulo: string; url: string | null; encaja: boolean; motivo: string }) => {
    const delMapa = r.topicKey ? tk.get(r.topicKey) : undefined;
    if (t) return { noEncaja: t.encaja ? null : t.motivo || 'no encaja con sus temas', topicName: t.titulo, topicUrl: t.url };
    return { noEncaja: null, topicName: delMapa?.name ?? null, topicUrl: delMapa?.url ?? tiene(r.keyword)?.url ?? null };
  };
  const intents: Record<string, number> = {};
  for (const r of rows) if (r.intent) intents[r.intent] = (intents[r.intent] ?? 0) + 1;
  return {
    conMapa: urls.size > 0,
    ordenando: Boolean(ordenando),
    ideas: ideas.filter((r) => r.status !== 'descartada').slice(0, 200).map((r) => ({ id: r.id, keyword: r.keyword, volume: r.volume, cpc: r.cpc, competition: r.competition, status: r.status, intent: r.intent, ...delTema(r, temas.get(r.keywordKey)), monthly: r.monthly ?? null })),
    lastIdeasAt: ideas.map((i) => i.createdAt).sort((a, b) => b.getTime() - a.getTime())[0]?.toISOString() ?? null,
    volumes: rows.filter((r) => r.volume != null).length,
    serps: rows.filter((r) => r.serpAt).length,
    intents
  };
}
