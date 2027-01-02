import 'server-only';
import { clientDirectives, directiveHours, workSource, type ClientDirectives } from '@/lib/core/capabilities';

// SEO · Estrategias por ciclos (docs/PLAN-SEO-CICLOS.md, fases A+C; aprobado por Enric el 27 nov 2026, con la auditoría
// Opus §11). Un ciclo es un periodo (trimestral por defecto) con 1-3 líneas del catálogo (playbooks.ts) repartidas en
// huecos semanales. Reglas clave:
// - Desde el 26 dic 2026 los crea aprobar.ts a partir de una propuesta: sus huecos nacen aprobados y con su tema. Es el
//   único camino: no hay altas a mano ni aprobación por meses. Solo se encarga lo aprobado.
// - Se encarga lo de las próximas 2 semanas (nunca el trimestre entero a ClickUp), como mucho 10 por pasada.
// - Un solo camino por tipo: el contenido va por el brief (requestBrief → briefToTask, intervención «seo.brief»); lo demás
//   por una propuesta del plan con origen «ia» (approvePlanItem, intervención «seo.plan»).
// - El tema puesto en el hueco manda; si no lleva, se elige al encargar sin repetir lo que ya tiene su camino.
// - Un hueco sin aprobar 3 semanas después de su semana se salta con su motivo; cancelar el ciclo salta lo pendiente.
import { and, asc, desc, eq, inArray, isNotNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientCompetitors, findings, projects, seoArticles, seoBriefs, seoContentPages, seoCycleLines, seoCycleSlots, seoCycles, seoLinkSnapshots, seoLinkSuggestions, seoLocalPlaces, seoPlanItems, seoStrategyProposals, seoTasks, seoTopics, type SeoCycle, type SeoCycleSlot, type SeoPlanItem, type StrategyDoc } from '@/lib/db/schema';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { projectWebUrl } from '@/lib/seo/salud/audit';
import { confirmedFacts } from '@/lib/seo/posiciones/posiciones';
import { approvePlanItem } from '@/lib/seo/plan/plan';
import { techniqueRecipe } from '@/lib/seo/plan/rules';
import { WRITING_MS } from '@/lib/seo/articulos/rules';
import { adoptBrief, esParaArticulo } from '@/lib/seo/articulos/articulos';
import { briefToTask, requestBrief, SIN_GUION } from '@/lib/seo/contenido/briefs';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { vaPorTemas } from '@/lib/seo/expediente/semillas';
import { temasGuardados } from '@/lib/seo/demanda/agrupar';
import { temasSinPagina } from '@/lib/seo/demanda/agrupar-rules';
import { FOUNDATIONS } from '@/lib/seo/estrategia/caso-rules';
import { contacts28 } from '@/lib/seo/estrategia/cifras';
import type { AlertInput } from '@/lib/seo/estrategia/avisos';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { weekWithin } from '@/lib/seo/estrategia/propuesta-rules';
import { urlKey } from '@/lib/seo/inventario/rules';
import { leerGuardado, paginasQueSobran } from '@/lib/seo/paginas/datos';
import { nombraAlguna } from '@/lib/seo/paginas/rules';
import { contentPages, ideasConDemanda, linkTargetsOf, servicePages, servicesMissing } from '@/lib/seo/estrategia/temas';
import { closeForStrategy, looseLinkTask } from '@/lib/seo/tareas/tareas';
import { addVersion, currentDoc, docOfCycle } from '@/lib/seo/estrategia/versiones';
import { CONTENT_PLAYBOOKS as CONTENT, mondayOf, PLAYBOOKS, type EligibilityContext, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';

export class CycleError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const MAX_PER_RUN = 10;

async function openKinds(projectId: string, kinds: string[]): Promise<{ id: string; kind: string; url: string | null; query: string | null; evidence: Record<string, unknown> }[]> {
  return db
    .select({ id: findings.id, kind: findings.kind, url: findings.url, query: findings.query, evidence: findings.evidence })
    .from(findings)
    .where(and(eq(findings.projectId, projectId), eq(findings.status, 'abierto'), inArray(findings.kind, kinds))) as Promise<{ id: string; kind: string; url: string | null; query: string | null; evidence: Record<string, unknown> }[]>;
}

/** Cliente y horas al mes que mandan hoy en el proyecto: el mínimo entre las suyas y las de la directriz vigente. */
export async function contractOf(tenantId: string, projectId: string): Promise<{ clientId: string | null; monthlyHours: number | null }> {
  const [p] = await db.select({ clientId: projects.clientId, monthlyHours: projects.monthlyHours }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new StrategyError('Proyecto no encontrado.');
  return { clientId: p.clientId, monthlyHours: directiveHours(p.monthlyHours != null ? Number(p.monthlyHours) : null, p.clientId ? await clientDirectives(tenantId, p.clientId) : null, 'seo') };
}

/** Lo que el código sabe del proyecto para el catálogo (sin IA). */
export async function eligibilityContext(tenantId: string, projectId: string, now = new Date()): Promise<EligibilityContext & { services: string[]; zone: string | null; monthlyHours: number | null; projectHours: number | null; demanda: number; directives: ClientDirectives | null }> {
  const [p] = await db.select({ clientId: projects.clientId, monthlyHours: projects.monthlyHours }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new CycleError('Proyecto no encontrado.');
  const directives = p.clientId ? await clientDirectives(tenantId, p.clientId) : null;
  const [guardado, web, props, facts, comps, places, topics, f, link, pages, targets, contacts] = await Promise.all([
    leerGuardado(tenantId, projectId),
    projectWebUrl(tenantId, projectId),
    gscPropertiesForProject(tenantId, projectId).catch(() => []),
    confirmedFacts(projectId),
    p.clientId ? db.select({ n: sql<number>`count(*)::int` }).from(clientCompetitors).where(and(eq(clientCompetitors.clientId, p.clientId), eq(clientCompetitors.status, 'confirmado'))) : Promise.resolve([{ n: 0 }]),
    p.clientId ? db.select({ n: sql<number>`count(*)::int` }).from(seoLocalPlaces).where(and(eq(seoLocalPlaces.clientId, p.clientId), eq(seoLocalPlaces.role, 'cliente'), eq(seoLocalPlaces.status, 'confirmada'))) : Promise.resolve([{ n: 0 }]),
    db.select({ n: sql<number>`count(*)::int` }).from(seoTopics).where(and(eq(seoTopics.projectId, projectId), eq(seoTopics.status, 'activo'), sql`coalesce((${seoTopics.metrics}->>'impresiones')::float, 0) > 0`)),
    openKinds(projectId, ['seo.striking_distance', 'seo.content_decay', 'seo.zone_page_missing', 'seo.schema_org_missing', 'seo.schema_fields_missing']),
    db.select({ gap: seoLinkSnapshots.gap }).from(seoLinkSnapshots).where(and(eq(seoLinkSnapshots.projectId, projectId), eq(seoLinkSnapshots.isClient, true))).orderBy(desc(seoLinkSnapshots.month)).limit(1),
    contentPages(tenantId, projectId),
    linkTargetsOf(tenantId, projectId),
    contacts28(tenantId, p.clientId, now)
  ]);
  const demanda = temasSinPagina(await ideasConDemanda(tenantId, projectId), pages, await temasGuardados(tenantId, projectId), await vaPorTemas(projectId)).length;
  const count = (k: string) => f.filter((x) => x.kind === k).length;
  // Lo que ya no se vende no necesita página, aunque siga escrito en la ficha.
  const noVende = guardado.contexto?.vigente?.noVende.map((x) => x.texto) ?? [];
  const services = facts.services.filter((s) => !nombraAlguna(noVende, s));
  return {
    hasWeb: Boolean(web),
    hasSearchConsole: props.length > 0,
    servicesConfirmed: facts.services.length,
    temasConfirmed: facts.services.length ? 0 : facts.temas.length,
    zoneConfirmed: Boolean(facts.zona),
    hasGoogleProfile: Number(places[0]?.n ?? 0) > 0,
    competitorsConfirmed: Number(comps[0]?.n ?? 0),
    topicsWithDemand: Number(topics[0]?.n ?? 0) || demanda,
    demanda,
    strikingDistance: count('seo.striking_distance'),
    decliningPages: count('seo.content_decay'),
    linkGapDomains: link[0]?.gap?.length ?? 0,
    schemaMissing: count('seo.schema_org_missing') + count('seo.schema_fields_missing') > 0,
    zonesWithoutPage: count('seo.zone_page_missing'),
    servicesWithoutPage: servicesMissing(services, pages).length,
    linkTargets: targets.length,
    contactsMeasured: contacts != null,
    servicePagesWithVisits: servicePages(pages).length,
    services,
    zone: facts.zona,
    // Director de cuenta (M3): las horas SEO son el mínimo entre las del proyecto y las de la directriz vigente.
    monthlyHours: directiveHours(p.monthlyHours != null ? Number(p.monthlyHours) : null, directives, 'seo'),
    projectHours: p.monthlyHours != null ? Number(p.monthlyHours) : null,
    directives
  };
}

/** Cancelar el ciclo activo: lo pendiente se salta y las propuestas sin encargar caducan. Lo ya encargado sigue su curso. */
export async function cancelCycle(tenantId: string, projectId: string, cycleId: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.update(seoCycles).set({ status: 'cancelado', closedAt: new Date(), updatedAt: new Date() }).where(and(eq(seoCycles.id, cycleId), eq(seoCycles.projectId, projectId), eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, 'activo'))).returning({ id: seoCycles.id });
    if (!r.length) throw new CycleError('La estrategia no está activa.');
    await tx.update(seoCycleSlots).set({ status: 'saltado', skipReason: `Estrategia cancelada: ${reason}`.slice(0, 300), updatedAt: new Date() }).where(and(eq(seoCycleSlots.cycleId, cycleId), inArray(seoCycleSlots.status, ['previsto', 'aprobado'])));
    await tx.update(seoPlanItems).set({ status: 'caducada', updatedAt: new Date() }).where(and(eq(seoPlanItems.cycleId, cycleId), eq(seoPlanItems.status, 'pendiente')));
    await tx.update(seoStrategyProposals).set({ status: 'caducada', decisionReason: 'La estrategia se canceló.', decidedAt: new Date(), updatedAt: new Date() }).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.baseCycleId, cycleId), eq(seoStrategyProposals.kind, 'cambio'), inArray(seoStrategyProposals.status, ['pendiente', 'cambios'])));
  });
}

/** Tema para un hueco de contenido: el de más valor sin brief del ciclo ni propuesta reactiva abierta. */
export async function pickContent(tenantId: string, projectId: string, playbook: PlaybookKey): Promise<{ keyword: string; topicKey: string | null; targetUrl: string | null; findingIds: string[] } | null> {
  const taken = new Set(
    (await db.select({ k: seoBriefs.keyword }).from(seoBriefs).where(and(eq(seoBriefs.projectId, projectId), ne(seoBriefs.status, 'archivado')))).map((r) => r.k.toLowerCase())
  );
  // Lo que otro hueco de la estrategia ya tiene puesto no se repite.
  for (const r of await db.select({ k: seoCycleSlots.keyword }).from(seoCycleSlots).where(and(eq(seoCycleSlots.projectId, projectId), inArray(seoCycleSlots.status, ['previsto', 'aprobado']), sql`${seoCycleSlots.keyword} IS NOT NULL`))) taken.add(r.k!.toLowerCase());
  // SEO v2 (D3): un artículo aprobado ya tiene su camino. Una propuesta sin decidir NO reserva el tema: si lo hiciera, el
  // ciclo se quedaría sin temas en cuanto el mapa propusiera; al crear el brief, la propuesta se retira sola.
  const articles = new Set((await db.select({ k: seoArticles.dedupeKey }).from(seoArticles).where(and(eq(seoArticles.projectId, projectId), eq(seoArticles.decision, 'aprobada')))).map((r) => r.k));
  const reactive = new Set((await db.select({ f: seoPlanItems.findingIds }).from(seoPlanItems).where(and(eq(seoPlanItems.projectId, projectId), inArray(seoPlanItems.status, ['pendiente', 'aprobada'])))).flatMap((r) => r.f));
  // Ni lo que ya no se vende ni las páginas que conviene quitar.
  const [guardado, sobran] = await Promise.all([leerGuardado(tenantId, projectId), paginasQueSobran(tenantId, projectId)]);
  const noVende = guardado.contexto?.vigente?.noVende.map((x) => x.texto) ?? [];
  if (playbook === 'paginas_servicio_zona' || playbook === 'recuperacion_contenido') {
    const kind = playbook === 'paginas_servicio_zona' ? 'seo.zone_page_missing' : 'seo.content_decay';
    for (const f of await openKinds(projectId, [kind])) {
      if (reactive.has(f.id)) continue;
      const kw = String(f.query ?? f.evidence?.query ?? f.evidence?.busqueda ?? '').trim();
      if (kw.length < 3 || taken.has(kw.toLowerCase()) || articles.has(keywordKey(kw)) || (f.url && sobran.has(urlKey(f.url))) || nombraAlguna(noVende, kw)) continue;
      return { keyword: kw, topicKey: null, targetUrl: playbook === 'recuperacion_contenido' ? f.url : null, findingIds: [f.id] };
    }
    return null;
  }
  const topics = await db
    .select({ topicKey: seoTopics.topicKey, name: seoTopics.name, url: seoTopics.url, metrics: seoTopics.metrics })
    .from(seoTopics)
    .where(and(eq(seoTopics.projectId, projectId), eq(seoTopics.tenantId, tenantId), eq(seoTopics.status, 'activo')))
    .orderBy(desc(sql`coalesce((${seoTopics.metrics}->>'valor')::float, 1) * coalesce((${seoTopics.metrics}->>'impresiones')::float, 0)`))
    .limit(60);
  for (const t of topics) {
    if ((t.metrics as Record<string, unknown>).esMarca) continue;
    if (taken.has(t.name.toLowerCase()) || articles.has(keywordKey(t.name)) || nombraAlguna(noVende, t.name)) continue;
    return { keyword: t.name, topicKey: t.topicKey, targetUrl: null, findingIds: [] };
  }
  return null;
}

const KIND_BY_PLAYBOOK: Partial<Record<PlaybookKey, string[]>> = {
  refuerzo_al_alcance: ['seo.striking_distance'],
  datos_estructurados: ['seo.schema_org_missing', 'seo.schema_fields_missing'],
  autoridad_enlaces: ['seo.link_gap']
};

type OwnWork = { technique: string; description: string; findingIds: string[]; planItemId: string | null; /** El de la propuesta viva, si no es la que se aprobó. */ title?: string } | { skip: string } | { /** Una tarea suelta del mismo sitio está en marcha o por comprobar: se decide después. */ wait: true };
/** Trabajo que no es contenido con su tema ya puesto. Nulo: hueco antiguo sin tema. */
/** El mismo trabajo de base, encargado por una estrategia anterior y sin comprobar: se sigue con ese, no se encarga otro (1 ene 2027). */
async function openFoundation(tenantId: string, projectId: string, s: SeoCycleSlot): Promise<string | null> {
  const [item] = await db
    .select({ id: seoPlanItems.id })
    .from(seoCycleSlots)
    .innerJoin(seoPlanItems, eq(seoPlanItems.id, seoCycleSlots.planItemId))
    .innerJoin(seoTasks, and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.origin, 'plan'), eq(seoTasks.originRef, sql`${seoPlanItems.id}::text`), inArray(seoTasks.status, ['pendiente', 'esperando', 'hecha'])))
    .where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.projectId, projectId), eq(seoCycleSlots.topicKey, s.topicKey!), ne(seoCycleSlots.cycleId, s.cycleId), eq(seoPlanItems.status, 'aprobada'), isNotNull(seoPlanItems.requestRef)))
    .orderBy(desc(seoPlanItems.createdAt))
    .limit(1);
  return item?.id ?? null;
}

/** El plan reparte por tandas y se rehace: decidida o caducada una propuesta, puede quedar otra viva del mismo trabajo (2 ene 2027). */
async function loQueQueda(tenantId: string, projectId: string, technique: string, slotId: string): Promise<SeoPlanItem | null> {
  const [r] = await db
    .select()
    .from(seoPlanItems)
    .where(
      and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.technique, technique), eq(seoPlanItems.origin, 'reglas'), eq(seoPlanItems.status, 'pendiente'),
        sql`NOT EXISTS (SELECT 1 FROM seo_cycle_slots x WHERE x.plan_item_id = ${seoPlanItems.id} AND x.id <> ${slotId} AND x.status IN ('previsto', 'aprobado', 'encargado'))`)
    )
    .orderBy(asc(seoPlanItems.priority), desc(seoPlanItems.score))
    .limit(1);
  return r ?? null;
}

async function ownWork(tenantId: string, projectId: string, pb: (typeof PLAYBOOKS)[PlaybookKey], s: SeoCycleSlot): Promise<OwnWork | null> {
  if (s.topicKey?.startsWith('plan:')) {
    const [item] = s.planItemId ? await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.id, s.planItemId), eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId))).limit(1) : [];
    // Si se arregló antes o alguien lo decidió por su cuenta, no se encarga dos veces.
    if (!item || ['caducada', 'hecha', 'descartada'].includes(item.status) || (item.status === 'aprobada' && item.cycleId !== s.cycleId)) {
      const resto = item && item.status !== 'descartada' ? await loQueQueda(tenantId, projectId, item.technique, s.id) : null;
      return resto ? { technique: resto.technique, description: resto.description, findingIds: resto.findingIds, planItemId: resto.id, title: resto.title } : { skip: 'Ya no hace falta: se arregló o se decidió aparte' };
    }
    return { technique: item.technique, description: item.description, findingIds: item.findingIds, planItemId: item.id };
  }
  const base = s.topicKey ? FOUNDATIONS[s.topicKey] : undefined;
  if (base) return { technique: base.technique, description: `${base.why}\n\n${base.how}`, findingIds: [], planItemId: s.planItemId ?? (await openFoundation(tenantId, projectId, s)) };
  if (!s.topicKey && !s.keyword && !s.targetUrl && !s.findingIds.length) return null;
  let findingIds = s.findingIds;
  // Con el encargo ya creado se sigue adelante; si no, lo que se arregló mientras tanto no se encarga.
  if (findingIds.length && !s.planItemId) {
    findingIds = (await db.select({ id: findings.id }).from(findings).where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, projectId), inArray(findings.id, findingIds), eq(findings.status, 'abierto')))).map((x) => x.id);
    if (!findingIds.length) return { skip: 'Ya no hace falta: el problema se ha cerrado' };
  }
  const lines = [pb.description, techniqueRecipe(pb.technique) ?? '', s.keyword ? `Búsqueda: «${s.keyword}»` : '', s.targetUrl ? `Página: ${s.targetUrl}` : ''];
  if (pb.key === 'enlazado_interno' && s.targetUrl) {
    if (!s.planItemId && (await looseLinkTask(tenantId, projectId, s.targetUrl))?.busy) return { wait: true };
    const from = await db
      .select({ url: sql<string>`(SELECT p.url FROM seo_content_pages p WHERE p.id = ${seoLinkSuggestions.fromPage})`, anchor: seoLinkSuggestions.anchor })
      .from(seoLinkSuggestions)
      .innerJoin(seoContentPages, eq(seoContentPages.id, seoLinkSuggestions.toPage))
      .where(and(eq(seoLinkSuggestions.tenantId, tenantId), eq(seoLinkSuggestions.projectId, projectId), eq(seoLinkSuggestions.status, 'propuesto'), eq(seoContentPages.url, s.targetUrl)))
      .orderBy(asc(seoLinkSuggestions.priority))
      .limit(15);
    if (!from.length && !s.planItemId) return { skip: 'Ya no hace falta: esos enlaces están puestos o descartados' };
    lines.push('**Enlaces que hay que poner:**', ...from.map((x) => `- Desde ${x.url}, con el texto «${x.anchor}»`));
  }
  return { technique: pb.technique, description: lines.filter(Boolean).join('\n\n'), findingIds, planItemId: null };
}

/** Un encargo que lleva este tiempo a medias se da por cortado. */
const CUT_MS = 30 * 60_000;
/** Estrategia anterior a las propuestas: sus trabajos se aprobaban por meses y ninguno se encarga sin que alguien lo apruebe. */
const needsApproval = (c: SeoCycle) => !c.proposalId && c.approvalMode !== 'automatico';
const unapproved = (c: SeoCycle) => and(eq(seoCycleSlots.tenantId, c.tenantId), eq(seoCycleSlots.cycleId, c.id), eq(seoCycleSlots.status, 'previsto'), sql`EXISTS (SELECT 1 FROM seo_cycle_lines l WHERE l.id = ${seoCycleSlots.lineId} AND l.status = 'activa')`);

/** Cuántos trabajos esperan que alguien los apruebe (solo en estrategias antiguas). */
export async function pendingApproval(c: SeoCycle): Promise<number> {
  if (!needsApproval(c)) return 0;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(seoCycleSlots).where(unapproved(c));
  return Number(r?.n ?? 0);
}

/** Aprueba de una vez lo que queda sin aprobar de una estrategia antigua. */
export async function approvePending(tenantId: string, projectId: string, cycleId: string, by: string): Promise<number> {
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(seoCycles).where(and(eq(seoCycles.id, cycleId), eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).for('update');
    if (!c) throw new StrategyError('Esa estrategia ya no está en marcha. Recarga la página.');
    const r = needsApproval(c) ? await tx.update(seoCycleSlots).set({ status: 'aprobado', approvedBy: by.slice(0, 120), approvedAt: new Date(), updatedAt: new Date() }).where(unapproved(c)).returning({ id: seoCycleSlots.id }) : [];
    if (!r.length) throw new StrategyError('No queda nada por aprobar.');
    return r.length;
  });
}

/** Lo que está parado y solo puede mover una persona: trabajos sin aprobar, encargos cortados a medias y artículos que Brain no pudo escribir. */
export async function cycleAlerts(c: SeoCycle): Promise<AlertInput[]> {
  const cut = sql`now() - interval '30 minutes'`;
  const [n, sinTexto, stuck] = await Promise.all([
    pendingApproval(c),
    db
      .select({ id: seoCycleSlots.id, title: seoCycleSlots.title, lineId: seoCycleSlots.lineId })
      .from(seoCycleSlots)
      .innerJoin(seoBriefs, eq(seoBriefs.id, seoCycleSlots.briefId))
      .innerJoin(seoArticles, and(eq(seoArticles.briefId, seoBriefs.id), eq(seoArticles.decision, 'aprobada')))
      .where(and(eq(seoCycleSlots.tenantId, c.tenantId), eq(seoCycleSlots.cycleId, c.id), eq(seoCycleSlots.status, 'encargado'), inArray(seoBriefs.status, ['borrador', 'listo']), sql`(${seoBriefs.data}->'articleStatus'->>'state' = 'fallido' OR (${seoBriefs.data}->'articleStatus'->>'state' = 'redactando' AND (${seoBriefs.data}->'articleStatus'->>'at')::timestamptz < now() - ${WRITING_MS / 1000} * interval '1 second')) AND ${seoBriefs.data}->'article' IS NULL`)),
    db
      .select({ id: seoCycleSlots.id, title: seoCycleSlots.title, lineId: seoCycleSlots.lineId })
      .from(seoCycleSlots)
      .leftJoin(seoPlanItems, eq(seoPlanItems.id, seoCycleSlots.planItemId))
      .leftJoin(seoBriefs, eq(seoBriefs.id, seoCycleSlots.briefId))
      .where(and(eq(seoCycleSlots.tenantId, c.tenantId), eq(seoCycleSlots.cycleId, c.id), eq(seoCycleSlots.status, 'encargado'), sql`((${seoPlanItems.status} = 'aprobada' AND ${seoPlanItems.requestRef} IS NULL AND ${seoPlanItems.decidedAt} < ${cut}) OR (${seoBriefs.status} IN ('borrador', 'listo') AND ${seoBriefs.data}->'request' IS NOT NULL AND ${seoBriefs.data}->'request'->>'ref' IS NULL AND ${seoBriefs.updatedAt} < ${cut}))`))
  ]);
  return [
    ...(n ? [{ kind: 'ejecucion' as const, key: `sin_aprobar:${c.id}`, severity: 'grave' as const, title: `${n === 1 ? 'Un trabajo espera' : `${n} trabajos esperan`} aprobación`, detail: 'Es una estrategia antigua, sin propuesta aprobada. Hasta que un administrador los apruebe no se encarga ninguno.', cycleId: c.id }] : []),
    ...sinTexto.map((s) => ({ kind: 'ejecucion' as const, key: `texto_fallido:${s.id}`, title: `Brain no pudo escribir: ${s.title}`, detail: 'Ábrelo en Artículos y pulsa «Volver a intentarlo».', cycleId: c.id, lineId: s.lineId })),
    ...stuck.map((s) => ({ kind: 'ejecucion' as const, key: `encargo_cortado:${s.id}`, title: `Revisa en ClickUp: ${s.title}`, detail: 'El encargo se cortó mientras se creaba y no se sabe si llegó. Si no está en ClickUp, créalo a mano. Brain no lo repite.', cycleId: c.id, lineId: s.lineId }))
  ];
}

/** ¿Se está trabajando ya esa búsqueda? Briefs, artículos aprobados y trabajos de la estrategia en marcha. */
export async function searchTaken(q: Pick<Tx, 'select'>, tenantId: string, projectId: string, keyword: string, exceptSlot?: string): Promise<boolean> {
  const key = keywordKey(keyword);
  const briefs = await q.select({ k: seoBriefs.keyword }).from(seoBriefs).where(and(eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.projectId, projectId), ne(seoBriefs.status, 'archivado')));
  const slots = await q
    .select({ k: seoCycleSlots.keyword })
    .from(seoCycleSlots)
    .innerJoin(seoCycles, eq(seoCycles.id, seoCycleSlots.cycleId))
    .where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'), ne(seoCycleSlots.status, 'saltado'), exceptSlot ? ne(seoCycleSlots.id, exceptSlot) : undefined));
  const articles = await q.select({ k: seoArticles.dedupeKey }).from(seoArticles).where(and(eq(seoArticles.tenantId, tenantId), eq(seoArticles.projectId, projectId), eq(seoArticles.decision, 'aprobada')));
  return [...briefs, ...slots].some((r) => r.k && keywordKey(r.k) === key) || articles.some((a) => a.k === key);
}

/**
 * Pasada diaria (y al aprobar): salta lo que no se aprobó a tiempo, aprueba solo en modo automático, encarga lo aprobado
 * de las próximas 2 semanas y marca hecho lo terminado. Idempotente.
 */
export async function materialize(tenantId: string, projectId: string, by = 'estrategia', /** Solo estos trabajos, aunque su semana esté lejos (adelantar). */ only?: string[]): Promise<{ encargados: number; saltados: number; hechos: number; errores: string[] }> {
  const [cycle] = await db.select().from(seoCycles).where(and(eq(seoCycles.projectId, projectId), eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, 'activo'))).limit(1);
  const out = { encargados: 0, saltados: 0, hechos: 0, errores: [] as string[] };
  if (!cycle) return out;
  const today = new Date();
  const horizon = ymd(addDays(today, 14));
  // 1) Sin aprobar 3 semanas después de su semana → saltado. En una estrategia antigua espera a que alguien lo apruebe, con su aviso.
  const skipped = needsApproval(cycle) ? [] : await db
    .update(seoCycleSlots)
    .set({ status: 'saltado', skipReason: 'No se aprobó a tiempo', updatedAt: new Date() })
    .where(and(eq(seoCycleSlots.cycleId, cycle.id), eq(seoCycleSlots.status, 'previsto'), lt(seoCycleSlots.dueWeek, ymd(addDays(today, -21)))))
    .returning({ id: seoCycleSlots.id });
  out.saltados = skipped.length;
  // 2) Automático: se aprueba solo lo de las próximas 2 semanas.
  if (cycle.approvalMode === 'automatico')
    await db.update(seoCycleSlots).set({ status: 'aprobado', approvedBy: 'automático', approvedAt: new Date(), updatedAt: new Date() }).where(and(eq(seoCycleSlots.cycleId, cycle.id), eq(seoCycleSlots.status, 'previsto'), lte(seoCycleSlots.dueWeek, horizon)));
  // 3) Hecho: propuestas hechas o briefs publicados.
  const done = (await db.execute(sql`
    UPDATE seo_cycle_slots s SET status = 'hecho', updated_at = now()
    WHERE s.cycle_id = ${cycle.id} AND s.status = 'encargado' AND (
      EXISTS (SELECT 1 FROM seo_plan_items p WHERE p.id = s.plan_item_id AND p.status = 'hecha') OR
      EXISTS (SELECT 1 FROM seo_briefs b WHERE b.id = s.brief_id AND b.status = 'usado'))
    RETURNING s.id`)) as unknown as { id: string }[];
  out.hechos = done.length;
  // Reservado y sin terminar (se cortó la pasada): vuelve a la cola. Si el encargo llegó a crearse, se reconoce y no se repite.
  await db.update(seoCycleSlots).set({ status: 'aprobado', interventionSource: null, updatedAt: new Date() }).where(and(eq(seoCycleSlots.cycleId, cycle.id), eq(seoCycleSlots.status, 'encargado'), eq(seoCycleSlots.interventionSource, 'reservando'), sql`${seoCycleSlots.updatedAt} < now() - interval '30 minutes'`));
  // 4) Encargar lo aprobado hasta 2 semanas vista y los briefs que ya están listos. El cupo (MAX_PER_RUN) cuenta acciones
  // con efecto (briefs pedidos y encargos), no los huecos que solo esperan su brief.
  const lines = new Map((await db.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, cycle.id))).map((l) => [l.id, l]));
  // Lista y persona de los encargos: las de Ajustes y la ficha del cliente, no las que elija la IA.
  const [owner] = await db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  let list: Promise<string | null> | null = null;
  const listId = () => (list ??= owner?.clientId ? Promise.resolve(workSource()?.taskOptions?.(tenantId, owner.clientId, 'seo')).then((o) => o?.defaults.listId ?? null).catch(() => null) : Promise.resolve(null));
  const due = await db
    .select()
    .from(seoCycleSlots)
    .where(and(eq(seoCycleSlots.cycleId, cycle.id), eq(seoCycleSlots.status, 'aprobado'), only ? inArray(seoCycleSlots.id, only) : or(lte(seoCycleSlots.dueWeek, horizon), isNotNull(seoCycleSlots.briefId))))
    .orderBy(asc(seoCycleSlots.dueWeek), asc(seoCycleSlots.n))
    .limit(200);
  const skip = async (id: string, reason: string) => {
    const r = await db.update(seoCycleSlots).set({ status: 'saltado', skipReason: reason, interventionSource: null, updatedAt: new Date() }).where(and(eq(seoCycleSlots.id, id), eq(seoCycleSlots.status, 'aprobado'))).returning({ id: seoCycleSlots.id });
    out.saltados += r.length;
  };
  // El hueco sigue como se leyó: aprobado, sin retirar y con el mismo tema. Solo entonces se gasta o se encarga algo.
  const untouched = (s: SeoCycleSlot) => and(eq(seoCycleSlots.id, s.id), eq(seoCycleSlots.status, 'aprobado'), eq(seoCycleSlots.title, s.title), sql`${seoCycleSlots.keyword} IS NOT DISTINCT FROM ${s.keyword}::text`);
  // Se marca «encargado» ANTES de crear el encargo: quien retira la apuesta a la vez ya lo ve así, y no se crea dos veces.
  const claim = async (s: SeoCycleSlot) => (await db.update(seoCycleSlots).set({ status: 'encargado', interventionSource: 'reservando', updatedAt: new Date() }).where(untouched(s)).returning({ id: seoCycleSlots.id })).length > 0;
  const mineStill = (s: SeoCycleSlot) => and(eq(seoCycleSlots.id, s.id), eq(seoCycleSlots.status, 'encargado'), eq(seoCycleSlots.interventionSource, 'reservando'));
  const release = async (s: SeoCycleSlot) => void (await db.update(seoCycleSlots).set({ status: 'aprobado', interventionSource: null, updatedAt: new Date() }).where(mineStill(s)));
  const settle = async (s: SeoCycleSlot, source: 'seo.brief' | 'seo.plan', ref: string, count = true) => {
    const r = await db.update(seoCycleSlots).set({ interventionSource: source, interventionRef: ref, updatedAt: new Date() }).where(mineStill(s)).returning({ id: seoCycleSlots.id });
    if (!r.length) throw new Error('se retiró mientras se encargaba. Revisa si hay que cerrar su encargo');
    if (count) out.encargados++;
  };
  let actions = 0;
  for (const s of due) {
    if (actions >= MAX_PER_RUN) break;
    const line = lines.get(s.lineId);
    if (!line || line.status !== 'activa') continue;
    const pb = PLAYBOOKS[line.playbook as PlaybookKey];
    if (!pb) continue;
    let held = false;
    const dueDate = ymd(addDays(new Date(`${s.dueWeek}T00:00:00Z`) < today ? today : new Date(`${s.dueWeek}T00:00:00Z`), 4));
    try {
      if (CONTENT.includes(pb.key)) {
        // Contenido: un solo camino, el del brief. Primero se prepara; cuando está listo, se encarga al redactor.
        if (!s.briefId) {
          // Reserva atómica (revisor): dos pasadas a la vez no piden dos briefs (dos SERP de pago) para el mismo hueco.
          const claimed = await db
            .update(seoCycleSlots)
            .set({ interventionSource: 'reservando', updatedAt: new Date() })
            .where(and(untouched(s), sql`${seoCycleSlots.briefId} IS NULL`, sql`(${seoCycleSlots.interventionSource} IS NULL OR ${seoCycleSlots.updatedAt} < now() - interval '30 minutes')`))
            .returning({ id: seoCycleSlots.id });
          if (!claimed.length) continue;
          actions++;
          const own = s.keyword ? { keyword: s.keyword, topicKey: s.topicKey, targetUrl: s.targetUrl, findingIds: s.findingIds } : null;
          const pick = own ?? (await pickContent(tenantId, projectId, pb.key));
          if (!pick) {
            await skip(s.id, 'No quedan temas con demanda sin trabajar');
            continue;
          }
          // El tema aprobado pudo empezarse por otro lado mientras tanto: se aprovecha ese brief, no se paga otro.
          const [twin] = own ? await db.select({ id: seoBriefs.id, status: seoBriefs.status, line: seoBriefs.cycleLineId }).from(seoBriefs).where(and(eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.projectId, projectId), sql`lower(${seoBriefs.keyword}) = ${own.keyword.toLowerCase()}`, sql`${seoBriefs.targetUrl} IS NOT DISTINCT FROM ${own.targetUrl}::text`, inArray(seoBriefs.status, ['preparando', 'borrador', 'listo', 'usado']))).orderBy(desc(seoBriefs.createdAt)).limit(1) : [];
          // El brief sin usar de una estrategia que ya no está en marcha también se aprovecha: saltarlo perdía el tema.
          const [busy] = twin?.line && twin.line !== line.id ? await db.select({ id: seoCycleLines.id }).from(seoCycleLines).innerJoin(seoCycles, eq(seoCycles.id, seoCycleLines.cycleId)).where(and(eq(seoCycleLines.id, twin.line), eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, 'activo'), eq(seoCycleLines.status, 'activa'))).limit(1) : [];
          if (twin && (twin.status === 'usado' || busy)) {
            await skip(s.id, 'Este tema ya se ha trabajado por otro lado');
            continue;
          }
          const paraArticulo = pb.key === 'contenido_cadencia' && !pick.targetUrl;
          // Sin página de destino, el tema aprobado es una página nueva: no hereda ninguna del mapa.
          const briefId = twin?.id ?? (await requestBrief(tenantId, projectId, { keyword: pick.keyword, topicKey: pick.topicKey, targetUrl: pick.targetUrl, ...(own && !own.targetUrl ? { newPage: true } : {}), paraArticulo }, by));
          if (twin && paraArticulo) await db.update(seoBriefs).set({ data: sql`${seoBriefs.data} || '{"paraArticulo":true}'::jsonb` }).where(eq(seoBriefs.id, twin.id));
          await db.update(seoBriefs).set({ cycleLineId: line.id }).where(eq(seoBriefs.id, briefId));
          const kept = await db.update(seoCycleSlots).set({ briefId, interventionSource: null, keyword: pick.keyword.slice(0, 200), topicKey: pick.topicKey, targetUrl: pick.targetUrl, findingIds: pick.findingIds, title: own ? s.title : `${pb.label}: ${pick.keyword}`.slice(0, 300), updatedAt: new Date() }).where(and(eq(seoCycleSlots.id, s.id), eq(seoCycleSlots.status, 'aprobado'))).returning({ id: seoCycleSlots.id });
          // Retirado mientras se pedía: el brief recién creado no se queda suelto.
          if (!kept.length && !twin) await db.update(seoBriefs).set({ status: 'archivado', updatedAt: new Date() }).where(eq(seoBriefs.id, briefId));
          continue;
        }
        const [b] = await db.select({ id: seoBriefs.id, keyword: seoBriefs.keyword, targetUrl: seoBriefs.targetUrl, status: seoBriefs.status, data: seoBriefs.data, updatedAt: seoBriefs.updatedAt }).from(seoBriefs).where(eq(seoBriefs.id, s.briefId)).limit(1);
        // Brief fallido o atascado más de 24 h: el hueco se salta con su motivo (no se queda esperando para siempre).
        if (!b || b.status === 'fallido' || b.status === 'archivado' || (b.status === 'preparando' && Date.now() - b.updatedAt.getTime() > 86_400_000)) {
          await skip(s.id, SIN_GUION);
          continue;
        }
        if (!['borrador', 'listo'].includes(b.status)) continue; // aún preparándose
        if (!(held = await claim(s))) continue;
        // Un artículo lo escribe Brain y su tarea sale cuando está para revisar. Lo demás va como encargo, con su guion dentro.
        if (await esParaArticulo(projectId, b)) {
          actions++;
          const a = await adoptBrief(tenantId, projectId, b, { title: s.title, topicKey: s.topicKey, plannedOn: dueDate, by });
          if (a.ok) await settle(s, 'seo.brief', s.briefId);
          else {
            await release(s);
            await skip(s.id, a.reason);
          }
          continue;
        }
        const req = (b.data as { request?: { ref?: string | null } }).request;
        // Se cortó mientras se creaba: puede estar ya en ClickUp. No se repite; lo avisa `cycleAlerts`.
        if (req && !req.ref && Date.now() - b.updatedAt.getTime() > CUT_MS) {
          await settle(s, 'seo.brief', s.briefId, false);
          continue;
        }
        if (!req?.ref) {
          actions++;
          const r = await briefToTask(tenantId, projectId, s.briefId, by, dueDate);
          if (!r.ok) throw new Error(r.message);
          const [after] = await db.select({ data: seoBriefs.data }).from(seoBriefs).where(eq(seoBriefs.id, s.briefId)).limit(1);
          if (!(after?.data as { request?: { ref?: string | null } } | undefined)?.request?.ref) {
            await release(s); // otro proceso lo está encargando
            continue;
          }
        }
        await settle(s, 'seo.brief', s.briefId);
        continue;
      }
      // Lo demás: una propuesta del plan con origen «ia» y su encargo.
      const own = await ownWork(tenantId, projectId, pb, s);
      if (own && 'skip' in own) {
        await skip(s.id, own.skip);
        continue;
      }
      if (own && 'wait' in own) continue;
      if (!(held = await claim(s))) continue;
      const kinds = own ? [] : (KIND_BY_PLAYBOOK[pb.key] ?? []);
      const reactive = new Set((await db.select({ f: seoPlanItems.findingIds }).from(seoPlanItems).where(and(eq(seoPlanItems.projectId, projectId), inArray(seoPlanItems.status, ['pendiente', 'aprobada'])))).flatMap((r) => r.f));
      const used = new Set((await db.select({ f: seoCycleSlots.findingIds }).from(seoCycleSlots).where(and(eq(seoCycleSlots.cycleId, cycle.id), ne(seoCycleSlots.id, s.id)))).flatMap((r) => r.f));
      const f = kinds.length ? (await openKinds(projectId, kinds)).find((x) => !reactive.has(x.id) && !used.has(x.id)) : undefined;
      const title = own ? (own.title ?? s.title) : `${pb.label}${f?.url ? `: ${f.url.replace(/^https?:\/\/[^/]+/, '') || '/'}` : f?.query ? `: ${f.query}` : ` · ${pb.unitLabel} ${s.n}`}`.slice(0, 300);
      if (own?.planItemId) {
        await db.update(seoPlanItems).set({ cycleId: cycle.id, cycleLineId: line.id, updatedAt: new Date() }).where(and(eq(seoPlanItems.id, own.planItemId), eq(seoPlanItems.tenantId, tenantId)));
        await db.update(seoTasks).set({ cycleLineId: line.id, updatedAt: new Date() }).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), eq(seoTasks.origin, 'plan'), eq(seoTasks.originRef, own.planItemId)));
      }
      const [item] = own?.planItemId ? [{ id: own.planItemId }] : await db
        .insert(seoPlanItems)
        .values({
          tenantId,
          projectId,
          planKey: `ciclo:${s.id}`,
          title,
          description: (own?.description ?? `${pb.description}\n\n${techniqueRecipe(pb.technique) ?? ''}`).trim().slice(0, 8000),
          technique: own?.technique ?? pb.technique,
          findingIds: own?.findingIds ?? (f ? [f.id] : []),
          urls: own ? (s.targetUrl ? [s.targetUrl] : []) : f?.url ? [f.url] : [],
          priority: 2,
          estHours: Number(s.estHours).toFixed(1),
          origin: 'ia',
          cycleId: cycle.id,
          cycleLineId: line.id,
          evidence: { ciclo: cycle.name, linea: pb.label }
        })
        .onConflictDoNothing()
        .returning({ id: seoPlanItems.id });
      const itemId = item?.id ?? (await db.select({ id: seoPlanItems.id }).from(seoPlanItems).where(and(eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.planKey, `ciclo:${s.id}`))).limit(1))[0]?.id;
      if (!itemId) throw new Error('no se pudo guardar el trabajo');
      await db.update(seoCycleSlots).set({ planItemId: itemId, findingIds: own?.findingIds ?? (f ? [f.id] : []), title, updatedAt: new Date() }).where(eq(seoCycleSlots.id, s.id));
      const [cur] = await db.select({ status: seoPlanItems.status, ref: seoPlanItems.requestRef, at: seoPlanItems.decidedAt }).from(seoPlanItems).where(eq(seoPlanItems.id, itemId)).limit(1);
      if (cur?.status === 'aprobada' && !cur.ref) {
        // Aprobado y sin encargo: otra pasada está en ello o se cortó. Si se cortó puede estar ya en ClickUp: no se repite, se avisa.
        if (cur.at && Date.now() - cur.at.getTime() > CUT_MS) await settle(s, 'seo.plan', itemId, false);
        else await release(s);
        continue;
      }
      if (!(cur?.status === 'aprobada' && cur.ref)) {
        actions++;
        const r = await approvePlanItem(tenantId, projectId, itemId, by, { listId: await listId(), dueDate, note: `Estrategia «${cycle.name}» · ${pb.label}` });
        if (!r.ok) throw new Error(r.message);
      }
      await settle(s, 'seo.plan', itemId);
      // La tarea suelta del mismo destino, si nadie la había empezado, deja paso a la de la estrategia.
      if (pb.key === 'enlazado_interno' && s.targetUrl) await closeForStrategy(tenantId, projectId, s.targetUrl);
    } catch (e) {
      if (held) await release(s).catch(() => undefined);
      out.errores.push(`${s.title}: ${e instanceof Error ? e.message.slice(0, 160) : 'error'}`);
    }
  }
  // 5) Cierre automático de las antiguas, pasado el final (con su prórroga) y sin nada por encargar. Las que nacen de una
  // propuesta las cierra el relevo, con su informe.
  if (!cycle.proposalId && ymd(today) > (cycle.extendedUntil ?? cycle.endsOn)) {
    const [left] = await db.select({ n: sql<number>`count(*)::int` }).from(seoCycleSlots).where(and(eq(seoCycleSlots.cycleId, cycle.id), inArray(seoCycleSlots.status, ['previsto', 'aprobado'])));
    if (Number(left?.n ?? 0) === 0) await db.update(seoCycles).set({ status: 'cerrado', closedAt: new Date(), updatedAt: new Date() }).where(and(eq(seoCycles.id, cycle.id), eq(seoCycles.status, 'activo')));
  }
  return out;
}

// --- Retocar los temas de la estrategia en marcha (26 dic 2026) ------------------------------------------------------------

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Moved = { cycle: SeoCycle; slot: SeoCycleSlot; playbook: PlaybookKey };
/** Hueco sin empezar de la estrategia activa, con la estrategia bloqueada para que dos retoques no se pisen. */
async function editableSlot(tx: Tx, tenantId: string, projectId: string, slotId: string): Promise<Moved> {
  const [cycle] = await tx.select().from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).for('update');
  if (!cycle) throw new StrategyError('No hay ninguna estrategia en marcha.');
  const [slot] = await tx.select().from(seoCycleSlots).where(and(eq(seoCycleSlots.id, slotId), eq(seoCycleSlots.cycleId, cycle.id))).for('update');
  if (!slot) throw new StrategyError('Ese trabajo ya no está en la estrategia. Recarga la página.');
  const started = !['previsto', 'aprobado'].includes(slot.status) || slot.briefId || slot.interventionSource || (slot.planItemId && !slot.topicKey?.startsWith('plan:'));
  if (started) throw new StrategyError('Ese trabajo ya se ha encargado o retirado: no se puede tocar.');
  const [line] = await tx.select().from(seoCycleLines).where(eq(seoCycleLines.id, slot.lineId)).limit(1);
  if (line?.status !== 'activa') throw new StrategyError('Esa apuesta ya no está activa.');
  return { cycle, slot, playbook: line.playbook as PlaybookKey };
}
/** Cambia el tema en el documento vigente y guarda la versión. */
async function saveTopicVersion(tx: Tx, m: Moved, patch: Partial<StrategyDoc['bets'][number]['topics'][number]>, v: { kind: 'tema' | 'orden'; summary: string; reason?: string | null; by: string }): Promise<void> {
  const doc = (await currentDoc(m.cycle.tenantId, m.cycle.id, tx))?.doc ?? docOfCycle(m.cycle, await tx.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, m.cycle.id)));
  const { slot } = m;
  const bets = doc.bets.map((b) => {
    if (b.playbook !== m.playbook) return b;
    // Dos temas pueden llamarse igual: manda la búsqueda y, si no lleva, el título con su semana.
    const same = b.topics.filter((t) => (slot.keyword ? t.keyword?.slice(0, 200) === slot.keyword : t.title.slice(0, 300) === slot.title));
    const hit = same.find((t) => t.week === slot.dueWeek) ?? same[0];
    return hit ? { ...b, topics: b.topics.map((t) => (t === hit ? { ...t, ...patch } : t)).sort((x, y) => (x.week ?? '').localeCompare(y.week ?? '')) } : b;
  });
  await addVersion(tx, { tenantId: m.cycle.tenantId, projectId: m.cycle.projectId, cycleId: m.cycle.id, kind: v.kind, doc: { ...doc, bets }, summary: v.summary, reason: v.reason, by: v.by });
}

/** Cambia el tema de un trabajo que aún no ha empezado. */
export async function setTopic(tenantId: string, projectId: string, slotId: string, topic: { title: string; keyword: string | null }, by: string, reason?: string | null): Promise<void> {
  const title = topic.title.trim().slice(0, 280);
  const keyword = topic.keyword?.trim().slice(0, 200) || null;
  if (title.length < 3) throw new StrategyError('Escribe el tema nuevo.');
  await db.transaction(async (tx) => {
    const m = await editableSlot(tx, tenantId, projectId, slotId);
    const content = CONTENT.includes(m.playbook);
    if (m.playbook === 'cimientos') throw new StrategyError('Los trabajos de base no se cambian por otro tema. Se pueden mover de semana.');
    if (content) {
      if ((keyword?.length ?? 0) < 3) throw new StrategyError('Escribe la búsqueda principal del tema.');
      if (await searchTaken(tx, tenantId, projectId, keyword!, slotId)) throw new StrategyError(`«${keyword}» ya se está trabajando. Elige otro tema.`);
    }
    // Al recuperar una página, el tema cambia de enfoque pero la página es la misma. En lo demás, el dato del tema viejo ya no vale.
    const keep = m.playbook === 'recuperacion_contenido' || (keyword != null && keyword === m.slot.keyword);
    const topicKey = keep ? m.slot.topicKey : content ? null : `manual:${slotId}`;
    const targetUrl = keep ? m.slot.targetUrl : null;
    const findingIds = keep ? m.slot.findingIds : [];
    await tx.update(seoCycleSlots).set({ title, keyword, topicKey, targetUrl, findingIds, updatedAt: new Date() }).where(eq(seoCycleSlots.id, slotId));
    await saveTopicVersion(tx, m, { key: `manual:${slotId}`, title, keyword, topicKey: content ? topicKey : null, targetUrl, findingIds, why: `Puesto por ${by}.` }, { kind: 'tema', summary: `«${m.slot.title}» pasa a ser «${title}».`, reason, by });
  });
}

/** Mueve a otra semana, dentro de la estrategia, un trabajo que aún no ha empezado. */
export async function moveTopic(tenantId: string, projectId: string, slotId: string, week: string, by: string): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || Number.isNaN(Date.parse(week))) throw new StrategyError('La semana no es válida.');
  await db.transaction(async (tx) => {
    const m = await editableSlot(tx, tenantId, projectId, slotId);
    const to = ymd(mondayOf(new Date(`${week}T00:00:00Z`)));
    if (to !== weekWithin(week, m.cycle.startsOn, m.cycle.endsOn)) throw new StrategyError('Esa semana queda fuera de la estrategia.');
    if (to < ymd(mondayOf(new Date()))) throw new StrategyError('Esa semana ya ha pasado.');
    if (to === m.slot.dueWeek) return;
    const [{ n }] = await tx.select({ n: sql<number>`coalesce(max(${seoCycleSlots.n}), 0)::int + 1` }).from(seoCycleSlots).where(and(eq(seoCycleSlots.lineId, m.slot.lineId), eq(seoCycleSlots.dueWeek, to)));
    await tx.update(seoCycleSlots).set({ dueWeek: to, n: Number(n), updatedAt: new Date() }).where(eq(seoCycleSlots.id, slotId));
    const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    await saveTopicVersion(tx, m, { week: to }, { kind: 'orden', summary: `«${m.slot.title}» pasa del ${day(m.slot.dueWeek)} al ${day(to)}.`, by });
  });
}
