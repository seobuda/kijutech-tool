import 'server-only';

// SEO · Panel de IA mensual (parte 11, 27 nov 2026; docs/DISENO-SEO-CIERRE.md §A con la auditoría Opus).
// - Preguntas: plantilla servicio × población + temas de más valor, sin IA; el equipo las activa (sin activas no se gasta).
// - Proceso «seo.panel_ia» cada 10 días: tres muestras al mes (días 1-10, 11-20 y 21-fin). Crea las filas pendientes (clave
//   única: pregunta × mes × muestra × asistente) y encola UN TRABAJO POR PREGUNTA (4 peticiones como mucho).
// - Cada trabajo reclama sus filas de forma atómica (pendiente → enviando, RETURNING), comprueba el tope del panel antes de
//   cada petición, apunta el coste estimado ANTES de enviar y corrige al alza con el real. Una fila «enviando» de más de
//   1 h pasa a «fallida» y no se reenvía (un reintento nunca paga dos veces).
// - Detección sin IA (rules.ts). Hallazgo «seo.ai_competitor_only» con margen: dos meses con cuota 0 y competencia > 50 %.
import { and, arrayOverlaps, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientCompetitors, interventions, projects, seoAiChecks, seoAiQuestions, seoBriefs, seoContentPages, seoDemand, seoTopics } from '@/lib/db/schema';
import { serpSource, type AiAnswerAssistant } from '@/lib/core/capabilities';
import { enqueueJob, registerJobKind } from '@/lib/core/jobs';
import { syncFindings } from '@/lib/core/findings';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { urlVariants } from '@/lib/core/measure';
import { buscaPagina } from '@/lib/seo/demanda/rules';
import { vaPorTemas } from '@/lib/seo/expediente/semillas';
import { canSpendOn, numberSetting, recordDataSpend, refundDataSpend } from '@/lib/seo/gasto';
import { confirmedFacts, projectBasics, projectLocation } from '@/lib/seo/posiciones/posiciones';
import { AI_ASSISTANTS, AI_COST, DEFAULT_AI_PANEL_BUDGET_USD, deQueTrata, esInformativa, excerpt, huecoDe, lostToCompetitionMonths, masCitadas, MAX_AI_QUESTIONS, MAX_HUECOS, otherSources, proposeQuestions, questionKey, readAnswer, sampleOfDay } from '@/lib/seo/panel-ia/rules';

export const PANEL_IA_SOURCE = 'seo.panel_ia:respuestas';
export const PANEL_IA_OP = 'panel IA';
const QUESTION_KIND = 'seo.panel_ia.pregunta';

type Outcome = { status: 'ok' | 'aviso' | 'omitido'; summary: string };

function madridParts(now = new Date()): { month: string; day: number } {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).split('-');
  return { month: `${y}-${m}-01`, day: Number(d) };
}

export async function aiPanelBudget(): Promise<number> {
  return numberSetting('ai_panel_budget_usd', DEFAULT_AI_PANEL_BUDGET_USD);
}

/** Lo que la gente pregunta de verdad: en Search Console (su web ya sale) y en la demanda de Google. */
async function preguntasReales(tenantId: string, projectId: string): Promise<string[]> {
  const props = (await gscPropertiesForProject(tenantId, projectId).catch(() => [])).filter((p) => p.lastDate).map((p) => p.id);
  const vistas = props.length ? ((await db.execute(sql`
    SELECT q.query, sum(d.impressions)::int AS n FROM gsc_daily d JOIN gsc_queries q ON q.id = d.query_id
    WHERE d.property_id IN (${sql.join(props.map((x) => sql`${x}`), sql`, `)}) AND d.search_type = 1 AND d.date >= current_date - 93
      AND q.query ~* '^¿?(c[oó]mo?|qu[eéè]|cu[aá]nt|cu[aá]l|quant|quin|p[oe]r qu|para qu) ?'
    GROUP BY q.query HAVING sum(d.impressions) >= 30 ORDER BY 2 DESC LIMIT 40`)) as unknown as { query: string }[]) : [];
  const buscadas = await db.select({ q: seoDemand.keyword }).from(seoDemand).where(and(eq(seoDemand.tenantId, tenantId), eq(seoDemand.projectId, projectId), sql`${seoDemand.status} <> 'descartada'`, sql`${seoDemand.volume} >= 20`)).orderBy(desc(seoDemand.volume)).limit(300);
  // Las dudas que resuelven las primeras páginas de Google sobre lo que se va a publicar: una por artículo.
  const briefs = await db.select({ data: seoBriefs.data }).from(seoBriefs).where(and(eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.projectId, projectId), inArray(seoBriefs.status, ['borrador', 'listo', 'usado']))).orderBy(desc(seoBriefs.updatedAt)).limit(20);
  const dudas = briefs.flatMap((b) => ((b.data as { questions?: unknown }).questions as unknown[] | undefined ?? []).map(String).filter((q) => q.length <= 90 && esInformativa(q)).slice(0, 1));
  return [...vistas.map((r) => r.query), ...dudas, ...buscadas.map((r) => r.q)].filter(esInformativa);
}
/** Las categorías de su tienda, por el nombre que llevan en la web. */
async function categoriasDe(projectId: string): Promise<string[]> {
  const rows = await db.select({ h1: seoContentPages.h1, title: seoContentPages.title }).from(seoContentPages).where(and(eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true), eq(seoContentPages.indexable, true), sql`${seoContentPages.url} ~* '/(categoria-producto|product-category|categoria-de-producto)/' AND ${seoContentPages.url} !~* '/page/'`)).orderBy(sql`${seoContentPages.impressions} desc nulls last`, asc(seoContentPages.url)).limit(20);
  return [...new Set(rows.map((r) => (r.h1 || r.title || '').split(/ [|–-] /)[0].trim()).filter((n) => n && n.length <= 60))];
}

/** Propone preguntas (solo añade; lo quitado no vuelve). Devuelve cuántas añadió. */
export async function proposeAiQuestions(tenantId: string, projectId: string, by: string | null = null): Promise<number> {
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return 0;
  const existing = await db.select({ question: seoAiQuestions.question, status: seoAiQuestions.status }).from(seoAiQuestions).where(eq(seoAiQuestions.projectId, projectId));
  const live = existing.filter((e) => e.status !== 'quitada').length;
  if (live >= MAX_AI_QUESTIONS) return 0;
  const facts = await confirmedFacts(projectId);
  const topics = await db.select({ name: seoTopics.name, metrics: seoTopics.metrics }).from(seoTopics).where(and(eq(seoTopics.projectId, projectId), eq(seoTopics.status, 'activo')));
  const score = (m: Record<string, unknown>) => (Number(m.valor) || 1) * (Number(m.impresiones) || 0);
  const best = topics.filter((t) => !(t.metrics as Record<string, unknown>).esMarca).sort((a, b) => score(b.metrics as Record<string, unknown>) - score(a.metrics as Record<string, unknown>)).map((t) => t.name);
  const [porTemas, reales, categorias, basics] = await Promise.all([vaPorTemas(projectId), preguntasReales(tenantId, projectId), categoriasDe(projectId), projectBasics(tenantId, projectId)]);
  const list = proposeQuestions({ services: facts.services, zona: facts.zona, topics: best, existing: existing.map((e) => e.question), temas: porTemas ? facts.temas : [], categorias, reales, marca: basics?.brand ?? null }, MAX_AI_QUESTIONS - live);
  if (!list.length) return 0;
  const rows = await db
    .insert(seoAiQuestions)
    .values(list.map((q) => ({ tenantId, projectId, question: q.slice(0, 300), questionKey: questionKey(q), origin: 'plantilla', status: 'propuesta', createdBy: by })))
    .onConflictDoNothing()
    .returning({ id: seoAiQuestions.id });
  return rows.length;
}

/** Proceso cada 10 días: filas pendientes de la muestra y un trabajo por pregunta. */
export async function runAiPanel(tenantId: string, projectId: string): Promise<Outcome> {
  const src = serpSource();
  if (!src?.aiAnswer || !(await src.isConnected(tenantId).catch(() => false))) return { status: 'omitido', summary: 'DataForSEO no está conectado (Agentes → Integraciones).' };
  // Filas huérfanas: «enviando» hace más de 1 h → fallida (no se reenvían: pudieron cobrarse).
  await db
    .update(seoAiChecks)
    .set({ status: 'fallida', error: 'se quedó a medio enviar', updatedAt: new Date() })
    .where(and(eq(seoAiChecks.projectId, projectId), eq(seoAiChecks.status, 'enviando'), lt(seoAiChecks.updatedAt, new Date(Date.now() - 3_600_000))));
  let qs = await db.select({ id: seoAiQuestions.id }).from(seoAiQuestions).where(and(eq(seoAiQuestions.projectId, projectId), eq(seoAiQuestions.status, 'activa')));
  if (!qs.length) {
    const added = await proposeAiQuestions(tenantId, projectId).catch(() => 0);
    return { status: 'omitido', summary: added ? `${added} pregunta${added === 1 ? '' : 's'} propuesta${added === 1 ? '' : 's'}: actívalas en la pestaña IA para empezar.` : 'Sin preguntas activas (pestaña IA): no se gasta nada.' };
  }
  qs = qs.slice(0, MAX_AI_QUESTIONS);
  const { month, day } = madridParts();
  const sample = sampleOfDay(day);
  const est = qs.length * AI_ASSISTANTS.reduce((a, k) => a + AI_COST[k], 0);
  const budget = await canSpendOn(projectId, PANEL_IA_OP, est, await aiPanelBudget());
  if (!budget.ok) return { status: 'aviso', summary: `No se preguntó: el panel lleva ${budget.spentOp.toFixed(2)} $ este mes (o el proyecto ${budget.spent.toFixed(2)} $ de ${budget.budget} $).` };
  await db
    .insert(seoAiChecks)
    .values(qs.flatMap((q) => AI_ASSISTANTS.map((a) => ({ tenantId, projectId, questionId: q.id, runMonth: month, sample, assistant: a }))))
    .onConflictDoNothing();
  let jobs = 0;
  for (const q of qs) {
    const r = await enqueueJob({ tenantId, kind: QUESTION_KIND, payload: { projectId, questionId: q.id, month, sample }, scopeType: 'proyecto', scopeId: projectId, priority: 7, dedupeKey: `${QUESTION_KIND}:${q.id}:${month}:${sample}` });
    if (r.created) jobs++;
  }
  return { status: 'ok', summary: `Muestra ${sample} de ${month.slice(0, 7)}: ${qs.length} pregunta${qs.length === 1 ? '' : 's'} × ${AI_ASSISTANTS.length} asistentes en cola (${jobs} trabajo${jobs === 1 ? '' : 's'} nuevo${jobs === 1 ? '' : 's'}); coste estimado ${est.toFixed(2)} $.` };
}

/** Un trabajo: las (hasta 4) respuestas de una pregunta en una muestra. */
export async function runAiQuestion(tenantId: string, payload: Record<string, unknown>, heartbeat: () => Promise<void>): Promise<Outcome> {
  const projectId = String(payload.projectId ?? '');
  const questionId = String(payload.questionId ?? '');
  const month = String(payload.month ?? '');
  const sample = Number(payload.sample ?? 1);
  const src = serpSource();
  if (!src?.aiAnswer) return { status: 'omitido', summary: 'Sin fuente de respuestas de IA.' };
  const [q] = await db.select().from(seoAiQuestions).where(and(eq(seoAiQuestions.id, questionId), eq(seoAiQuestions.projectId, projectId), eq(seoAiQuestions.tenantId, tenantId))).limit(1);
  if (!q) return { status: 'omitido', summary: 'Pregunta no encontrada.' };
  // Reclamo atómico: solo este trabajo envía estas filas.
  const claimed = await db
    .update(seoAiChecks)
    .set({ status: 'enviando', updatedAt: new Date() })
    .where(and(eq(seoAiChecks.questionId, questionId), eq(seoAiChecks.runMonth, month), eq(seoAiChecks.sample, sample), eq(seoAiChecks.status, 'pendiente')))
    .returning({ id: seoAiChecks.id, assistant: seoAiChecks.assistant });
  if (!claimed.length) return { status: 'omitido', summary: 'Nada pendiente en esta pregunta.' };
  const basics = await projectBasics(tenantId, projectId);
  const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(eq(projects.id, projectId)).limit(1);
  const comps = p?.clientId ? await db.select({ name: clientCompetitors.name, domain: clientCompetitors.domain }).from(clientCompetitors).where(and(eq(clientCompetitors.clientId, p.clientId), eq(clientCompetitors.status, 'confirmado'))) : [];
  const facts = await confirmedFacts(projectId);
  const loc = await projectLocation(tenantId, facts.zona).catch(() => ({ name: 'Spain', approx: true }));
  const cap = await aiPanelBudget();
  let done = 0;
  let failed = 0;
  for (const row of claimed) {
    const a = row.assistant as AiAnswerAssistant;
    const estimate = AI_COST[a];
    const ok = await canSpendOn(projectId, PANEL_IA_OP, estimate, cap);
    if (!ok.ok) {
      await db.update(seoAiChecks).set({ status: 'fallida', error: 'tope de gasto del mes', updatedAt: new Date() }).where(eq(seoAiChecks.id, row.id));
      failed++;
      continue;
    }
    await recordDataSpend(tenantId, projectId, 'serp', `${PANEL_IA_OP}: ${a}`, estimate);
    try {
      const ans = await src.aiAnswer(tenantId, { assistant: a, question: q.question, language: facts.langs.includes('ca') && !facts.langs.includes('es') ? 'ca' : 'es', location: loc.approx ? null : loc.name });
      if (ans.costUsd > estimate) await recordDataSpend(tenantId, projectId, 'serp', `${PANEL_IA_OP}: ${a} (ajuste)`, ans.costUsd - estimate);
      const read = readAnswer(ans, { domain: basics?.domain ?? null, names: basics?.names ?? [] }, comps, q.question);
      await db
        .update(seoAiChecks)
        .set({ status: 'hecha', clientCited: read.clientCited, clientNamed: read.clientNamed, competitors: read.competitors, sources: read.sources, excerpt: excerpt(ans.text, basics?.names ?? [], 600) || null, costUsd: ans.costUsd.toFixed(4), error: null, updatedAt: new Date() })
        .where(eq(seoAiChecks.id, row.id));
      done++;
    } catch (e) {
      // Sin «costUsd» = error HTTP (no llegó a procesarse, no se cobra): se devuelve el estimado. Con él, se cobró.
      const charged = (e as { costUsd?: number }).costUsd;
      if (charged === undefined && e instanceof Error && /^DataForSEO( \(4\d\d\)|:)/.test(e.message)) await refundDataSpend(tenantId, projectId, 'serp', `${PANEL_IA_OP}: ${a}`, estimate);
      else if (charged !== undefined && charged > estimate) await recordDataSpend(tenantId, projectId, 'serp', `${PANEL_IA_OP}: ${a} (ajuste)`, charged - estimate);
      await db.update(seoAiChecks).set({ status: 'fallida', error: (e instanceof Error ? e.message : 'error').slice(0, 300), costUsd: (charged ?? 0).toFixed(4), updatedAt: new Date() }).where(eq(seoAiChecks.id, row.id));
      failed++;
    }
    await heartbeat();
  }
  await syncAiFindings(tenantId, projectId).catch((e) => console.error('[seo] panel IA: hallazgos', e instanceof Error ? e.message : e));
  return { status: failed ? 'aviso' : 'ok', summary: `«${q.question.slice(0, 60)}»: ${done} respuesta${done === 1 ? '' : 's'}${failed ? `, ${failed} fallida${failed === 1 ? '' : 's'}` : ''}.` };
}

/** Hallazgos con margen por pregunta activa: dos meses con cuota 0 del cliente y competencia confirmada > 50 %. */
export async function syncAiFindings(tenantId: string, projectId: string): Promise<void> {
  const rows = await db
    .select({ questionId: seoAiChecks.questionId, question: seoAiQuestions.question, month: seoAiChecks.runMonth, status: seoAiChecks.status, cited: seoAiChecks.clientCited, named: seoAiChecks.clientNamed, competitors: seoAiChecks.competitors })
    .from(seoAiChecks)
    .innerJoin(seoAiQuestions, eq(seoAiQuestions.id, seoAiChecks.questionId))
    .where(and(eq(seoAiChecks.projectId, projectId), eq(seoAiQuestions.status, 'activa'), sql`${seoAiChecks.runMonth} >= (date_trunc('month', now()) - interval '2 months')::date`));
  const byQ = new Map<string, { question: string; months: Map<string, { n: number; client: number; comp: number; names: Set<string> }> }>();
  for (const r of rows) {
    if (r.status !== 'hecha') continue;
    const q = byQ.get(r.questionId) ?? { question: r.question, months: new Map() };
    const m = q.months.get(String(r.month)) ?? { n: 0, client: 0, comp: 0, names: new Set<string>() };
    m.n++;
    if (r.cited || r.named) m.client++;
    if (r.competitors.length) m.comp++;
    for (const c of r.competitors) m.names.add(c.name);
    q.months.set(String(r.month), m);
    byQ.set(r.questionId, q);
  }
  const out = [];
  for (const [id, q] of byQ) {
    const months = [...q.months.entries()].map(([month, m]) => ({ month, n: m.n, clientShare: m.client / m.n, competitorShare: m.comp / m.n }));
    if (lostToCompetitionMonths(months)) {
      const names = [...new Set([...q.months.values()].flatMap((m) => [...m.names]))].slice(0, 5);
      out.push({ kind: 'seo.ai_competitor_only', dedupeKey: `seo.ai_competitor_only:${id}`, query: q.question.slice(0, 200), evidence: { competidores: names, meses: months } });
    }
  }
  // Una página que ya lo trata y que nadie cita: Brain puede ponerle la respuesta arriba. Pocas a la vez, las más vistas primero.
  const huecos = (await huecosDe(tenantId, projectId)).flatMap((h) => (h.informativa && h.pagina && !h.hecha ? [{ ...h, pagina: h.pagina }] : [])).sort((a, b) => b.vistas - a.vistas);
  const una = new Set<string>();
  for (const h of huecos) {
    if (una.size >= MAX_HUECOS || una.has(h.pagina)) continue;
    una.add(h.pagina);
    out.push({ kind: 'seo.ai_question_gap', dedupeKey: `seo.ai_question_gap:${h.id}`, url: h.pagina, query: h.question.slice(0, 200), evidence: { citan: h.webs, respuestas: h.n } });
  }
  await syncFindings(tenantId, projectId, PANEL_IA_SOURCE, out, ['seo.ai_competitor_only', 'seo.ai_question_gap']);
}

export type Hueco = { id: string; question: string; /** Respuestas miradas. */ n: number; /** Webs parecidas que sí citan. */ webs: string[]; /** La página de la web que ya lo trata. */ pagina: string | null; vistas: number; /** Se contesta explicando. Si pide que recomienden a alguien, no la arregla la propia web. */ informativa: boolean; /** Ya se le puso la respuesta hace menos de tres meses: toca esperar. */ hecha: boolean };
/** Las preguntas activas en las que el cliente no sale nunca y otras webs sí. */
export async function huecosDe(tenantId: string, projectId: string): Promise<Hueco[]> {
  const hace = new Date(Date.now() - 90 * 86_400_000);
  const rows = await db
    .select({ id: seoAiQuestions.id, question: seoAiQuestions.question, cited: seoAiChecks.clientCited, named: seoAiChecks.clientNamed, sources: seoAiChecks.sources, at: seoAiChecks.updatedAt })
    .from(seoAiChecks)
    .innerJoin(seoAiQuestions, eq(seoAiQuestions.id, seoAiChecks.questionId))
    .where(and(eq(seoAiChecks.tenantId, tenantId), eq(seoAiChecks.projectId, projectId), eq(seoAiQuestions.status, 'activa'), eq(seoAiChecks.status, 'hecha'), gte(seoAiChecks.updatedAt, hace)));
  if (!rows.length) return [];
  const [basics, porTemas, paginas] = await Promise.all([
    projectBasics(tenantId, projectId),
    vaPorTemas(projectId),
    db.select({ url: seoContentPages.url, title: seoContentPages.title, h1: seoContentPages.h1, mainQuery: seoContentPages.mainQuery, pageType: seoContentPages.pageType, impressions: seoContentPages.impressions }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true), eq(seoContentPages.indexable, true))).orderBy(sql`${seoContentPages.impressions} desc nulls last`, asc(seoContentPages.url))
  ]);
  const tiene = buscaPagina(paginas, porTemas);
  const por = new Map<string, typeof rows>();
  for (const r of rows) por.set(r.id, [...(por.get(r.id) ?? []), r]);
  const out: Hueco[] = [];
  for (const [id, rs] of por) {
    const h = huecoDe(rs.map((r) => ({ dia: r.at.toISOString().slice(0, 10), sale: Boolean(r.cited || r.named), webs: otherSources(r.sources, basics?.domain ?? null) })));
    if (!h) continue;
    const informativa = esInformativa(rs[0].question);
    const trata = deQueTrata(rs[0].question);
    // Quien pregunta «qué» o «cómo» se informa: vale un artículo, también en una web que vende.
    const pagina = informativa && trata ? tiene(`como ${trata}`) ?? tiene(trata) : undefined;
    out.push({ id, question: rs[0].question, n: rs.length, webs: h.webs, pagina: pagina?.url ?? null, vistas: pagina?.impressions ?? 0, informativa, hecha: false });
  }
  const urls = out.flatMap((h) => (h.pagina ? urlVariants(h.pagina) : []));
  if (!urls.length) return out;
  const hechas = new Set((await db.select({ urls: interventions.urls }).from(interventions).where(and(eq(interventions.tenantId, tenantId), eq(interventions.projectId, projectId), eq(interventions.technique, 'respuesta_directa'), eq(interventions.status, 'hecha'), gte(interventions.doneAt, hace), arrayOverlaps(interventions.urls, urls)))).flatMap((i) => i.urls));
  return out.map((h) => ({ ...h, hecha: Boolean(h.pagina && urlVariants(h.pagina).some((u) => hechas.has(u))) }));
}

export type AiPanelView = {
  budget: number;
  spentOp: number;
  questions: { id: string; question: string; status: string; origin: string }[];
  months: string[];
  /** Por pregunta y mes: por asistente, cuántas respuestas y en cuántas sale el cliente; y quién sale. */
  grid: Record<string, Record<string, Record<string, { n: number; client: number; competitors: string[] }>>>;
  /** La última respuesta hecha por pregunta y asistente (recorte y fuentes). */
  /** Preguntas en las que no sale nunca y otras webs sí. */
  huecos: Record<string, Hueco>;
  /** Webs que citan en dos preguntas o más, sin directorios ni la suya. */
  citadas: { web: string; n: number }[];
  last: Record<string, Record<string, { excerpt: string | null; sources: string[]; cited: boolean; named: boolean; at: string }>>;
  pending: number;
};

export async function getAiPanelView(tenantId: string, projectId: string): Promise<AiPanelView> {
  const [questions, checks, spent, budget, huecos, basics] = await Promise.all([
    db.select({ id: seoAiQuestions.id, question: seoAiQuestions.question, status: seoAiQuestions.status, origin: seoAiQuestions.origin }).from(seoAiQuestions).where(and(eq(seoAiQuestions.projectId, projectId), eq(seoAiQuestions.tenantId, tenantId), inArray(seoAiQuestions.status, ['propuesta', 'activa']))).orderBy(asc(seoAiQuestions.createdAt)),
    db.select().from(seoAiChecks).where(and(eq(seoAiChecks.projectId, projectId), eq(seoAiChecks.tenantId, tenantId), sql`${seoAiChecks.runMonth} >= (date_trunc('month', now()) - interval '5 months')::date`)).orderBy(asc(seoAiChecks.updatedAt)),
    canSpendOn(projectId, PANEL_IA_OP, 0, Number.MAX_SAFE_INTEGER),
    aiPanelBudget(),
    huecosDe(tenantId, projectId),
    projectBasics(tenantId, projectId)
  ]);
  const grid: AiPanelView['grid'] = {};
  const last: AiPanelView['last'] = {};
  const months = new Set<string>();
  let pending = 0;
  for (const c of checks) {
    if (c.status === 'pendiente' || c.status === 'enviando') pending++;
    if (c.status !== 'hecha') continue;
    const m = String(c.runMonth).slice(0, 7);
    months.add(m);
    const cell = (((grid[c.questionId] ??= {})[m] ??= {})[c.assistant] ??= { n: 0, client: 0, competitors: [] });
    cell.n++;
    if (c.clientCited || c.clientNamed) cell.client++;
    for (const x of c.competitors) if (!cell.competitors.includes(x.name)) cell.competitors.push(x.name);
    (last[c.questionId] ??= {})[c.assistant] = { excerpt: c.excerpt, sources: c.sources, cited: Boolean(c.clientCited), named: Boolean(c.clientNamed), at: c.updatedAt.toISOString() };
  }
  const vivas = new Set(questions.filter((q) => q.status === 'activa').map((q) => q.id));
  const fuentes = new Map<string, string[]>();
  for (const c of checks) if (c.status === 'hecha' && vivas.has(c.questionId)) fuentes.set(c.questionId, [...(fuentes.get(c.questionId) ?? []), ...otherSources(c.sources, basics?.domain ?? null)]);
  const citadas = masCitadas([...fuentes.values()]).filter((x) => x.n >= 2).slice(0, 10);
  return { huecos: Object.fromEntries(huecos.map((h) => [h.id, h])), citadas, budget, spentOp: spent.spentOp, questions, months: [...months].sort().reverse(), grid, last, pending };
}

export function registerAiPanelJobs(): void {
  registerJobKind({ kind: QUESTION_KIND, timeoutS: 600, maxConcurrent: 2, maxAttempts: 2, run: async (ctx, payload) => runAiQuestion(ctx.tenantId, payload, ctx.heartbeat) });
}
