import 'server-only';
import { clientDirectives, directiveHours, type ClientDirectives } from '@/lib/core/capabilities';

// SEO · Estrategias por ciclos (docs/PLAN-SEO-CICLOS.md, fases A+C; aprobado por Enric el 27 nov 2026, con la auditoría
// Opus §11). Un ciclo es un periodo (trimestral por defecto) con 1-3 líneas del catálogo (playbooks.ts) repartidas en
// huecos semanales. Reglas clave:
// - Desde el 26 dic 2026 los crea aprobar.ts a partir de una propuesta: sus huecos nacen aprobados y con su tema. Los
//   creados a mano (createCycle) conservan la aprobación por meses en los dos primeros. Solo se encarga lo aprobado.
// - Se encarga lo de las próximas 2 semanas (nunca el trimestre entero a ClickUp), como mucho 10 por pasada.
// - Un solo camino por tipo: el contenido va por el brief (requestBrief → briefToTask, intervención «seo.brief»); lo demás
//   por una propuesta del plan con origen «ia» (approvePlanItem, intervención «seo.plan»).
// - El tema puesto en el hueco manda; si no lleva, se elige al encargar sin repetir lo que ya tiene su camino.
// - Un hueco sin aprobar 3 semanas después de su semana se salta con su motivo; cancelar el ciclo salta lo pendiente.
import { and, asc, desc, eq, gte, inArray, lt, lte, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientCompetitors, findings, projects, seoArticles, seoBriefs, seoContentPages, seoCycleLines, seoCycleSlots, seoCycles, seoLinkSnapshots, seoLinkSuggestions, seoLocalPlaces, seoPlanItems, seoStrategyProposals, seoTopics, type SeoCycle, type SeoCycleSlot, type StrategyDoc } from '@/lib/db/schema';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { projectWebUrl } from '@/lib/seo/salud/audit';
import { confirmedFacts } from '@/lib/seo/posiciones/posiciones';
import { approvePlanItem } from '@/lib/seo/plan/plan';
import { techniqueRecipe } from '@/lib/seo/plan/rules';
import { briefToTask, requestBrief } from '@/lib/seo/contenido/briefs';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { FOUNDATIONS } from '@/lib/seo/estrategia/caso-rules';
import { contacts28 } from '@/lib/seo/estrategia/cifras';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { weekWithin } from '@/lib/seo/estrategia/propuesta-rules';
import { contentPages, linkTargetsOf, servicePages, servicesMissing } from '@/lib/seo/estrategia/temas';
import { addVersion, currentDoc, docOfCycle } from '@/lib/seo/estrategia/versiones';
import { CONTENT_PLAYBOOKS as CONTENT, eligibility, expandSlots, mondayOf, PLAYBOOKS, validateStrategy, weeksOf, type EligibilityContext, type LineInput, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';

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

/** Lo que el código sabe del proyecto para el catálogo (sin IA). */
export async function eligibilityContext(tenantId: string, projectId: string, now = new Date()): Promise<EligibilityContext & { services: string[]; zone: string | null; monthlyHours: number | null; projectHours: number | null; directives: ClientDirectives | null }> {
  const [p] = await db.select({ clientId: projects.clientId, monthlyHours: projects.monthlyHours }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new CycleError('Proyecto no encontrado.');
  const directives = p.clientId ? await clientDirectives(tenantId, p.clientId) : null;
  const [web, props, facts, comps, places, topics, f, link, pages, targets, contacts] = await Promise.all([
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
  const count = (k: string) => f.filter((x) => x.kind === k).length;
  return {
    hasWeb: Boolean(web),
    hasSearchConsole: props.length > 0,
    servicesConfirmed: facts.services.length,
    zoneConfirmed: Boolean(facts.zona),
    hasGoogleProfile: Number(places[0]?.n ?? 0) > 0,
    competitorsConfirmed: Number(comps[0]?.n ?? 0),
    topicsWithDemand: Number(topics[0]?.n ?? 0),
    strikingDistance: count('seo.striking_distance'),
    decliningPages: count('seo.content_decay'),
    linkGapDomains: link[0]?.gap?.length ?? 0,
    schemaMissing: count('seo.schema_org_missing') + count('seo.schema_fields_missing') > 0,
    zonesWithoutPage: count('seo.zone_page_missing'),
    servicesWithoutPage: servicesMissing(facts.services, pages).length,
    linkTargets: targets.length,
    contactsMeasured: contacts != null,
    servicePagesWithVisits: servicePages(pages).length,
    services: facts.services,
    zone: facts.zona,
    // Director de cuenta (M3): las horas SEO son el mínimo entre las del proyecto y las de la directriz vigente.
    monthlyHours: directiveHours(p.monthlyHours != null ? Number(p.monthlyHours) : null, directives, 'seo'),
    projectHours: p.monthlyHours != null ? Number(p.monthlyHours) : null,
    directives
  };
}

/** Crea y activa un ciclo de estrategia a mano desde el catálogo (fase C, sin IA). Solo para administradores (lo comprueba la acción). */
export async function createCycle(
  tenantId: string,
  projectId: string,
  input: {
    name: string;
    months: number;
    startsOn: string;
    reservePct?: number;
    thesis?: string | null;
    lines: LineInput[];
    /** Jefe SEO D4: plan de servicio del que sale el ciclo y frente de cada línea (mismo orden que `lines`). */
    masterPlanId?: string | null;
    masterItemIds?: (string | null)[];
  },
  by: string
): Promise<string> {
  const ctx = await eligibilityContext(tenantId, projectId);
  const monthlyHours = ctx.monthlyHours;
  if (monthlyHours == null) throw new CycleError('Pon antes las horas al mes del proyecto (Editar proyecto): sin ellas no se puede repartir la estrategia.');
  const months = [1, 3, 6, 12].includes(input.months) ? input.months : 3;
  const reservePct = Math.min(80, Math.max(0, Math.round(input.reservePct ?? 30)));
  const { eligible } = eligibility(ctx);
  const v = validateStrategy(input.lines, { eligible, months, monthlyHours: ctx.monthlyHours, reservePct, services: ctx.services });
  if (!v.ok) throw new CycleError(v.errors.join(' '));
  const start = mondayOf(/^\d{4}-\d{2}-\d{2}$/.test(input.startsOn) ? new Date(`${input.startsOn}T00:00:00Z`) : new Date());
  const end = addDays(start, weeksOf(months) * 7 - 1);
  return db.transaction(async (tx) => {
    const [active] = await tx.select({ id: seoCycles.id }).from(seoCycles).where(and(eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).limit(1);
    if (active) throw new CycleError('Ya hay una estrategia activa en este proyecto: ciérrala o cancélala antes.');
    const [{ seq, previous }] = (await tx.execute(sql`SELECT coalesce(max(seq), 0)::int + 1 AS seq, count(*) FILTER (WHERE kind = 'estrategia' AND status IN ('activo', 'cerrado', 'leido'))::int AS previous FROM seo_cycles WHERE project_id = ${projectId}`)) as unknown as { seq: number; previous: number }[];
    const [cycle] = await tx
      .insert(seoCycles)
      .values({
        tenantId,
        projectId,
        seq: Number(seq),
        kind: 'estrategia',
        name: input.name.trim().slice(0, 160) || `Estrategia ${seq}`,
        periodMonths: months,
        startsOn: ymd(start),
        endsOn: ymd(end),
        status: 'activo',
        monthlyHours: monthlyHours.toFixed(1),
        reservePct,
        // Decisión de Enric: en los dos primeros ciclos de estrategia, un administrador aprueba el lote de cada mes.
        approvalMode: Number(previous) < 2 ? 'lote_admin' : 'automatico',
        thesis: input.thesis?.trim().slice(0, 2000) || null,
        masterPlanId: input.masterPlanId ?? null,
        readDueOn: ymd(addDays(end, 90)),
        createdBy: by.slice(0, 120),
        approvedBy: by.slice(0, 120),
        approvedAt: new Date()
      })
      .returning({ id: seoCycles.id });
    for (const [i, l] of v.lines.entries()) {
      const pb = PLAYBOOKS[l.playbook];
      const [line] = await tx
        .insert(seoCycleLines)
        .values({ tenantId, cycleId: cycle.id, projectId, playbook: l.playbook, playbookVersion: pb.version, params: l.params, technique: pb.technique, hoursBudget: l.hours.toFixed(1), sort: i, masterItemId: input.masterItemIds?.[i] ?? null })
        .returning({ id: seoCycleLines.id });
      const slots = expandSlots(l.playbook, l.params, start, months);
      if (slots.length)
        await tx
          .insert(seoCycleSlots)
          .values(slots.map((s) => ({ tenantId, cycleId: cycle.id, lineId: line.id, projectId, dueWeek: s.week, n: s.n, title: `${pb.label} · ${pb.unitLabel} ${s.n}`, role: pb.role, estHours: pb.hoursPerUnit.toFixed(1) })))
          .onConflictDoNothing();
    }
    return cycle.id;
  });
}

/** Aprobar el lote de un mes (YYYY-MM) del ciclo activo. Solo administradores (lo comprueba la acción). */
export async function approveMonth(tenantId: string, projectId: string, month: string, by: string): Promise<number> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new CycleError('Mes no válido.');
  const from = `${month}-01`;
  const to = ymd(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)));
  const rows = await db
    .update(seoCycleSlots)
    .set({ status: 'aprobado', approvedBy: by.slice(0, 120), approvedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(seoCycleSlots.projectId, projectId), eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.status, 'previsto'), gte(seoCycleSlots.dueWeek, from), lte(seoCycleSlots.dueWeek, to), sql`${seoCycleSlots.cycleId} IN (SELECT id FROM seo_cycles WHERE project_id = ${projectId} AND status = 'activo')`))
    .returning({ id: seoCycleSlots.id });
  return rows.length;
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
  if (playbook === 'paginas_servicio_zona' || playbook === 'recuperacion_contenido') {
    const kind = playbook === 'paginas_servicio_zona' ? 'seo.zone_page_missing' : 'seo.content_decay';
    for (const f of await openKinds(projectId, [kind])) {
      if (reactive.has(f.id)) continue;
      const kw = String(f.query ?? f.evidence?.query ?? f.evidence?.busqueda ?? '').trim();
      if (kw.length < 3 || taken.has(kw.toLowerCase()) || articles.has(keywordKey(kw))) continue;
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
    if (taken.has(t.name.toLowerCase()) || articles.has(keywordKey(t.name))) continue;
    return { keyword: t.name, topicKey: t.topicKey, targetUrl: null, findingIds: [] };
  }
  return null;
}

const KIND_BY_PLAYBOOK: Partial<Record<PlaybookKey, string[]>> = {
  refuerzo_al_alcance: ['seo.striking_distance'],
  datos_estructurados: ['seo.schema_org_missing', 'seo.schema_fields_missing'],
  autoridad_enlaces: ['seo.link_gap']
};

type OwnWork = { technique: string; description: string; findingIds: string[]; planItemId: string | null } | { skip: string };
/** Trabajo que no es contenido con su tema ya puesto. Nulo: hueco antiguo sin tema. */
async function ownWork(tenantId: string, projectId: string, pb: (typeof PLAYBOOKS)[PlaybookKey], s: SeoCycleSlot): Promise<OwnWork | null> {
  if (s.topicKey?.startsWith('plan:')) {
    const [item] = s.planItemId ? await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.id, s.planItemId), eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId))).limit(1) : [];
    // Si se arregló antes o alguien lo decidió por su cuenta, no se encarga dos veces.
    if (!item || ['caducada', 'hecha', 'descartada'].includes(item.status) || (item.status === 'aprobada' && item.cycleId !== s.cycleId)) return { skip: 'Ya no hace falta: se arregló o se decidió aparte' };
    return { technique: item.technique, description: item.description, findingIds: item.findingIds, planItemId: item.id };
  }
  const base = s.topicKey ? FOUNDATIONS[s.topicKey] : undefined;
  if (base) return { technique: base.technique, description: `${base.why}\n\n${base.how}`, findingIds: [], planItemId: null };
  if (!s.topicKey && !s.keyword && !s.targetUrl && !s.findingIds.length) return null;
  let findingIds = s.findingIds;
  // Con el encargo ya creado se sigue adelante; si no, lo que se arregló mientras tanto no se encarga.
  if (findingIds.length && !s.planItemId) {
    findingIds = (await db.select({ id: findings.id }).from(findings).where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, projectId), inArray(findings.id, findingIds), eq(findings.status, 'abierto')))).map((x) => x.id);
    if (!findingIds.length) return { skip: 'Ya no hace falta: el problema se ha cerrado' };
  }
  const lines = [pb.description, techniqueRecipe(pb.technique) ?? '', s.keyword ? `Búsqueda: «${s.keyword}»` : '', s.targetUrl ? `Página: ${s.targetUrl}` : ''];
  if (pb.key === 'enlazado_interno' && s.targetUrl) {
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

/**
 * Pasada diaria (y al aprobar): salta lo que no se aprobó a tiempo, aprueba solo en modo automático, encarga lo aprobado
 * de las próximas 2 semanas y marca hecho lo terminado. Idempotente.
 */
export async function materialize(tenantId: string, projectId: string, by = 'estrategia'): Promise<{ encargados: number; saltados: number; hechos: number; errores: string[] }> {
  const [cycle] = await db.select().from(seoCycles).where(and(eq(seoCycles.projectId, projectId), eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, 'activo'))).limit(1);
  const out = { encargados: 0, saltados: 0, hechos: 0, errores: [] as string[] };
  if (!cycle) return out;
  const today = new Date();
  const horizon = ymd(addDays(today, 14));
  // 1) Sin aprobar 3 semanas después de su semana → saltado.
  const skipped = await db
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
  const due = await db
    .select()
    .from(seoCycleSlots)
    .where(and(eq(seoCycleSlots.cycleId, cycle.id), eq(seoCycleSlots.status, 'aprobado'), lte(seoCycleSlots.dueWeek, horizon)))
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
  const settle = async (s: SeoCycleSlot, source: 'seo.brief' | 'seo.plan', ref: string) => {
    const r = await db.update(seoCycleSlots).set({ interventionSource: source, interventionRef: ref, updatedAt: new Date() }).where(mineStill(s)).returning({ id: seoCycleSlots.id });
    if (!r.length) throw new Error('se retiró mientras se encargaba. Revisa si hay que cerrar su encargo');
    out.encargados++;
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
          if (twin && (twin.status === 'usado' || (twin.line && twin.line !== line.id))) {
            await skip(s.id, 'Este tema ya se ha trabajado por otro lado');
            continue;
          }
          // Sin página de destino, el tema aprobado es una página nueva: no hereda ninguna del mapa.
          const briefId = twin?.id ?? (await requestBrief(tenantId, projectId, { keyword: pick.keyword, topicKey: pick.topicKey, targetUrl: pick.targetUrl, ...(own && !own.targetUrl ? { newPage: true } : {}) }, by));
          await db.update(seoBriefs).set({ cycleLineId: line.id }).where(eq(seoBriefs.id, briefId));
          const kept = await db.update(seoCycleSlots).set({ briefId, interventionSource: null, keyword: pick.keyword.slice(0, 200), topicKey: pick.topicKey, targetUrl: pick.targetUrl, findingIds: pick.findingIds, title: own ? s.title : `${pb.label}: ${pick.keyword}`.slice(0, 300), updatedAt: new Date() }).where(and(eq(seoCycleSlots.id, s.id), eq(seoCycleSlots.status, 'aprobado'))).returning({ id: seoCycleSlots.id });
          // Retirado mientras se pedía: el brief recién creado no se queda suelto.
          if (!kept.length && !twin) await db.update(seoBriefs).set({ status: 'archivado', updatedAt: new Date() }).where(eq(seoBriefs.id, briefId));
          continue;
        }
        const [b] = await db.select({ status: seoBriefs.status, data: seoBriefs.data, updatedAt: seoBriefs.updatedAt }).from(seoBriefs).where(eq(seoBriefs.id, s.briefId)).limit(1);
        // Brief fallido o atascado más de 24 h: el hueco se salta con su motivo (no se queda esperando para siempre).
        if (!b || b.status === 'fallido' || b.status === 'archivado' || (b.status === 'preparando' && Date.now() - b.updatedAt.getTime() > 86_400_000)) {
          await skip(s.id, 'No se pudo preparar el brief');
          continue;
        }
        if (!['borrador', 'listo'].includes(b.status)) continue; // aún preparándose
        if (!(held = await claim(s))) continue;
        const already = (b.data as { request?: { ref?: string | null } }).request?.ref;
        if (!already) {
          actions++;
          const r = await briefToTask(tenantId, projectId, s.briefId, by);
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
      if (!(held = await claim(s))) continue;
      const kinds = own ? [] : (KIND_BY_PLAYBOOK[pb.key] ?? []);
      const reactive = new Set((await db.select({ f: seoPlanItems.findingIds }).from(seoPlanItems).where(and(eq(seoPlanItems.projectId, projectId), inArray(seoPlanItems.status, ['pendiente', 'aprobada'])))).flatMap((r) => r.f));
      const used = new Set((await db.select({ f: seoCycleSlots.findingIds }).from(seoCycleSlots).where(and(eq(seoCycleSlots.cycleId, cycle.id), ne(seoCycleSlots.id, s.id)))).flatMap((r) => r.f));
      const f = kinds.length ? (await openKinds(projectId, kinds)).find((x) => !reactive.has(x.id) && !used.has(x.id)) : undefined;
      const title = own ? s.title : `${pb.label}${f?.url ? `: ${f.url.replace(/^https?:\/\/[^/]+/, '') || '/'}` : f?.query ? `: ${f.query}` : ` · ${pb.unitLabel} ${s.n}`}`.slice(0, 300);
      if (own?.planItemId) await db.update(seoPlanItems).set({ cycleId: cycle.id, cycleLineId: line.id, updatedAt: new Date() }).where(and(eq(seoPlanItems.id, own.planItemId), eq(seoPlanItems.tenantId, tenantId)));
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
      const [cur] = await db.select({ status: seoPlanItems.status, ref: seoPlanItems.requestRef }).from(seoPlanItems).where(eq(seoPlanItems.id, itemId)).limit(1);
      if (!(cur?.status === 'aprobada' && cur.ref)) {
        actions++;
        const r = await approvePlanItem(tenantId, projectId, itemId, by, { dueDate, note: `Estrategia «${cycle.name}» · ${pb.label}` });
        if (!r.ok) throw new Error(r.message);
      }
      await settle(s, 'seo.plan', itemId);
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

export type CycleView = {
  eligibility: Awaited<ReturnType<typeof eligibilityContext>>;
  blocked: { key: PlaybookKey; why: string }[];
  eligible: PlaybookKey[];
  active: (typeof seoCycles.$inferSelect & {
    lines: (typeof seoCycleLines.$inferSelect & { label: string; planned: number; done: number; encargados: number; overdue: number; saltados: number; hoursUsed: number })[];
    months: { month: string; slots: (typeof seoCycleSlots.$inferSelect & { line: string })[]; pendingApproval: number }[];
    cohort: { published: number; clicks: number; impressions: number };
  }) | null;
  history: { id: string; name: string; status: string; startsOn: string; endsOn: string; kind: string }[];
};

/** Vista de la sección «Estrategia» (solo tablas propias). */
export async function getCycleView(tenantId: string, projectId: string): Promise<CycleView> {
  const ctx = await eligibilityContext(tenantId, projectId);
  const el = eligibility(ctx);
  const cycles = await db.select().from(seoCycles).where(and(eq(seoCycles.projectId, projectId), eq(seoCycles.tenantId, tenantId))).orderBy(desc(seoCycles.seq));
  const active = cycles.find((c) => c.status === 'activo') ?? null;
  const history = cycles.filter((c) => c !== active).map((c) => ({ id: c.id, name: c.name, status: c.status, startsOn: c.startsOn, endsOn: c.endsOn, kind: c.kind }));
  if (!active) return { eligibility: ctx, blocked: el.blocked, eligible: el.eligible, active: null, history };
  const [lines, slots] = await Promise.all([
    db.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, active.id)).orderBy(asc(seoCycleLines.sort)),
    db.select().from(seoCycleSlots).where(eq(seoCycleSlots.cycleId, active.id)).orderBy(asc(seoCycleSlots.dueWeek), asc(seoCycleSlots.n))
  ]);
  const today = ymd(new Date());
  const weekAgo = ymd(addDays(new Date(), -7));
  const label = new Map(lines.map((l) => [l.id, PLAYBOOKS[l.playbook as PlaybookKey]?.label ?? l.playbook]));
  const linesOut = lines.map((l) => {
    const mine = slots.filter((s) => s.lineId === l.id);
    return {
      ...l,
      label: label.get(l.id)!,
      planned: mine.filter((s) => s.status !== 'saltado').length,
      done: mine.filter((s) => s.status === 'hecho').length,
      encargados: mine.filter((s) => s.status === 'encargado').length,
      saltados: mine.filter((s) => s.status === 'saltado').length,
      overdue: mine.filter((s) => ['aprobado', 'encargado'].includes(s.status) && s.dueWeek < weekAgo).length,
      hoursUsed: Math.round(mine.filter((s) => s.status === 'encargado' || s.status === 'hecho').reduce((a, s) => a + Number(s.estHours), 0) * 10) / 10
    };
  });
  const byMonth = new Map<string, (typeof seoCycleSlots.$inferSelect & { line: string })[]>();
  for (const s of slots) byMonth.set(s.dueWeek.slice(0, 7), [...(byMonth.get(s.dueWeek.slice(0, 7)) ?? []), { ...s, line: label.get(s.lineId) ?? '' }]);
  // Marcador mínimo de la cohorte de contenido: URL publicadas desde briefs del ciclo y sus clics e impresiones en Search
  // Console desde que se publicaron (sin las búsquedas anónimas, que gsc_daily no guarda por página).
  const published = await db
    .select({ url: seoBriefs.publishedUrl })
    .from(seoBriefs)
    .where(and(eq(seoBriefs.projectId, projectId), inArray(seoBriefs.cycleLineId, lines.map((l) => l.id).length ? lines.map((l) => l.id) : ['00000000-0000-0000-0000-000000000000']), eq(seoBriefs.status, 'usado')));
  let cohort = { published: published.length, clicks: 0, impressions: 0 };
  const urls = published.map((p) => p.url).filter((u): u is string => Boolean(u));
  const props = urls.length ? await gscPropertiesForProject(tenantId, projectId).catch(() => []) : [];
  if (urls.length && props.length) {
    const [r] = (await db.execute(sql`
      SELECT coalesce(sum(d.clicks), 0)::int AS clicks, coalesce(sum(d.impressions), 0)::int AS impressions
      FROM gsc_daily d JOIN gsc_pages pg ON pg.id = d.page_id
      WHERE d.property_id IN (${sql.join(props.map((p) => sql`${p.id}`), sql`, `)}) AND d.search_type = 1 AND d.date >= ${active.startsOn}
        AND pg.url IN (${sql.join(urls.map((u) => sql`${u}`), sql`, `)})`)) as unknown as { clicks: number; impressions: number }[];
    cohort = { published: published.length, clicks: Number(r?.clicks ?? 0), impressions: Number(r?.impressions ?? 0) };
  }
  return {
    eligibility: ctx,
    blocked: el.blocked,
    eligible: el.eligible,
    active: {
      ...active,
      lines: linesOut,
      months: [...byMonth.entries()].map(([month, ss]) => ({ month, slots: ss, pendingApproval: ss.filter((s) => s.status === 'previsto').length })),
      cohort
    },
    history
  };
}

/** Pasada diaria de todos los proyectos con ciclo activo de la cuenta. */
export async function materializeAll(tenantId: string): Promise<void> {
  const rows = await db.select({ projectId: seoCycles.projectId }).from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, 'activo')));
  for (const r of rows) {
    const res = await materialize(tenantId, r.projectId).catch((e) => ({ errores: [e instanceof Error ? e.message : 'error'] }));
    if (res.errores?.length) console.error('[seo] estrategia: materializar', r.projectId, res.errores.slice(0, 3).join(' | '));
  }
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
      const key = keywordKey(keyword!);
      const [briefs, slots, articles] = await Promise.all([
        tx.select({ k: seoBriefs.keyword }).from(seoBriefs).where(and(eq(seoBriefs.tenantId, tenantId), eq(seoBriefs.projectId, projectId), ne(seoBriefs.status, 'archivado'))),
        tx.select({ k: seoCycleSlots.keyword }).from(seoCycleSlots).where(and(eq(seoCycleSlots.cycleId, m.cycle.id), ne(seoCycleSlots.id, slotId), ne(seoCycleSlots.status, 'saltado'))),
        tx.select({ k: seoArticles.dedupeKey }).from(seoArticles).where(and(eq(seoArticles.tenantId, tenantId), eq(seoArticles.projectId, projectId), eq(seoArticles.decision, 'aprobada')))
      ]);
      if ([...briefs, ...slots].some((r) => r.k && keywordKey(r.k) === key) || articles.some((a) => a.k === key)) throw new StrategyError(`«${keyword}» ya se está trabajando. Elige otro tema.`);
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
