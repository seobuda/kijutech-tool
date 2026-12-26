import 'server-only';

// SEO v2 · todos los clientes por prioridad y lo que espera a dirección (26 dic 2026). Consultas agrupadas por cuenta: nada
// por cliente ni llamadas externas.
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, findings, projects, seoArticles, seoContentOverlaps, seoCycles, seoMasterPlans, seoPlanItems, seoRankChecks, seoStrategyNotes, seoStrategyProposals, seoTasks } from '@/lib/db/schema';
import { listAlerts } from '@/lib/seo/estrategia/avisos';
import { listOpenProposals } from '@/lib/seo/estrategia/propuesta';
import { projectSettings, teamPeople } from '@/lib/seo/equipo/equipo';
import { madridToday } from '@/lib/seo/tareas/tareas';
import { clientState, strategyState, type ClientFacts, type ClientState, type StrategyState } from '@/lib/seo/cartera/rules';

export type ClientRow = ClientFacts & { strategy: StrategyState; projectId: string; name: string; project: string; state: ClientState; assignee: string | null; articles: string | null; clicks: number | null; prevClicks: number | null; clicksTo: string | null; positionsAt: string | null };
const n = (v: unknown) => Number(v ?? 0);

export async function listClients(tenantId: string): Promise<ClientRow[]> {
  const ps = await db
    .select({ id: projects.id, name: projects.name, client: clients.name })
    .from(projects)
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(projects.tenantId, tenantId), eq(projects.service, 'seo'), eq(projects.status, 'active')))
    .limit(300);
  if (!ps.length) return [];
  const ids = ps.map((p) => p.id);
  const today = madridToday();
  const [tasks, finds, plans, plan, checks, settings, people, gsc, strategies] = await Promise.all([
    db
      .select({ id: seoTasks.projectId, open: sql<number>`count(*) filter (where ${seoTasks.status} = 'pendiente')`, late: sql<number>`count(*) filter (where ${seoTasks.status} = 'pendiente' and (${seoTasks.returns} > 0 or ${seoTasks.dueOn} < ${today}))`, minutes: sql<number>`coalesce(sum(${seoTasks.minutes}) filter (where ${seoTasks.status} = 'pendiente'), 0)` })
      .from(seoTasks)
      .where(and(eq(seoTasks.tenantId, tenantId), inArray(seoTasks.projectId, ids)))
      .groupBy(seoTasks.projectId),
    db.select({ id: findings.projectId, n: sql<number>`count(*)` }).from(findings).where(and(eq(findings.tenantId, tenantId), inArray(findings.projectId, ids), eq(findings.status, 'abierto'), eq(findings.severity, 'critico'))).groupBy(findings.projectId),
    db.select({ id: seoMasterPlans.projectId, status: seoMasterPlans.status }).from(seoMasterPlans).where(and(eq(seoMasterPlans.tenantId, tenantId), inArray(seoMasterPlans.projectId, ids), inArray(seoMasterPlans.status, ['sombra', 'propuesto', 'aprobado']))),
    db.select({ id: seoPlanItems.projectId, n: sql<number>`count(*)` }).from(seoPlanItems).where(and(eq(seoPlanItems.tenantId, tenantId), inArray(seoPlanItems.projectId, ids), eq(seoPlanItems.status, 'pendiente'))).groupBy(seoPlanItems.projectId),
    db.select({ id: seoRankChecks.projectId, at: sql<string | null>`to_char(max(${seoRankChecks.checkedAt}), 'YYYY-MM-DD')` }).from(seoRankChecks).where(and(eq(seoRankChecks.tenantId, tenantId), inArray(seoRankChecks.projectId, ids), eq(seoRankChecks.status, 'hecha'))).groupBy(seoRankChecks.projectId),
    projectSettings(tenantId, ids),
    teamPeople(tenantId),
    clicksByProject(tenantId, ids),
    strategyStates(tenantId, ids, today)
  ]);
  const names = new Map(people.map((p) => [p.id, p.name]));
  return ps
    .map((p) => {
      const t = tasks.find((x) => x.id === p.id);
      const mine = plans.filter((x) => x.id === p.id).map((x) => x.status);
      const g = gsc.get(p.id);
      const s = settings.get(p.id);
      const facts: ClientFacts = {
        open: n(t?.open),
        late: n(t?.late),
        minutes: n(t?.minutes),
        critical: n(finds.find((x) => x.id === p.id)?.n),
        toApprove: n(plan.find((x) => x.id === p.id)?.n),
        plan: mine.includes('aprobado') ? 'aprobado' : mine.length ? 'por_aprobar' : 'sin_plan',
        trendPct: g?.prev ? Math.round(((g.cur - g.prev) / g.prev) * 100) : null,
        noData: !g,
        strategy: strategies.get(p.id)!
      };
      return { ...facts, strategy: strategies.get(p.id)!, projectId: p.id, name: p.client ?? p.name, project: p.name, state: clientState(facts), assignee: s?.seoAssigneeId ? (names.get(s.seoAssigneeId) ?? null) : null, articles: s?.articlesAssigneeId ? (names.get(s.articlesAssigneeId) ?? null) : null, clicks: g?.cur ?? null, prevClicks: g?.prev ?? null, clicksTo: g?.to ?? null, positionsAt: checks.find((x) => x.id === p.id)?.at ?? null };
    })
    .sort((a, b) => b.state.score - a.state.score || a.name.localeCompare(b.name, 'es'));
}

/** Estado de la estrategia de cada proyecto pedido, con cuatro consultas para todos (nunca una por cliente). */
export async function strategyStates(tenantId: string, ids: string[], today = madridToday()): Promise<Map<string, StrategyState>> {
  if (!ids.length) return new Map();
  const [cycles, props, alerts, waiting] = await Promise.all([
    db.select({ id: seoCycles.projectId, startsOn: seoCycles.startsOn, endsOn: seoCycles.endsOn, extendedUntil: seoCycles.extendedUntil }).from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), inArray(seoCycles.projectId, ids), eq(seoCycles.status, 'activo'))),
    listOpenProposals(tenantId),
    listAlerts(tenantId),
    // Aprobadas que esperan a empezar: ya no están por decidir, así que listOpenProposals no las trae.
    db.select({ id: seoStrategyProposals.projectId, startsOn: seoStrategyProposals.startsOn }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), inArray(seoStrategyProposals.projectId, ids), sql`${seoStrategyProposals.kind} <> 'cambio'`, eq(seoStrategyProposals.status, 'aprobada'), isNull(seoStrategyProposals.cycleId)))
  ]);
  return new Map(
    ids.map((id) => {
      const mine = props.filter((p) => p.projectId === id);
      const open = mine.find((p) => p.kind !== 'cambio');
      const a = alerts.filter((x) => x.projectId === id && x.severity !== 'info');
      return [id, strategyState({ cycle: cycles.find((c) => c.id === id) ?? null, proposal: open ? (open.kind === 'siguiente' ? 'siguiente' : 'inicial') : null, change: mine.some((p) => p.kind === 'cambio'), waitingFrom: waiting.find((w) => w.id === id)?.startsOn ?? null, alerts: a.length, grave: a.filter((x) => x.severity === 'grave').length }, today)];
    })
  );
}

/** Clics de 28 días y de los 28 anteriores: una propiedad por proyecto (la de dominio antes), como en el Resumen. */
async function clicksByProject(tenantId: string, ids: string[]): Promise<Map<string, { cur: number; prev: number | null; to: string }>> {
  const rows = (await db.execute(sql`
    WITH props AS (
      SELECT DISTINCT ON (pa.project_id) pa.project_id, g.id, g.last_date, g.first_date FROM gsc_properties g JOIN project_assets pa ON pa.client_asset_id = g.client_asset_id
      WHERE g.tenant_id = ${tenantId} AND g.status <> 'inactiva' AND g.last_date IS NOT NULL AND pa.project_id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})
      ORDER BY pa.project_id, (g.kind = 'dominio') DESC, g.last_date DESC, g.id
    )
    SELECT p.project_id AS id, to_char(max(p.last_date), 'YYYY-MM-DD') AS "to",
      coalesce(sum(t.clicks) FILTER (WHERE t.date > p.last_date - 28), 0)::int AS cur,
      CASE WHEN bool_and(p.first_date IS NULL OR p.first_date <= p.last_date - 55) THEN coalesce(sum(t.clicks) FILTER (WHERE t.date <= p.last_date - 28), 0)::int END AS prev,
      coalesce(sum(t.impressions), 0)::int AS imp
    FROM props p JOIN gsc_daily_totals t ON t.property_id = p.id AND t.search_type = 1 AND t.date > p.last_date - 56
    GROUP BY 1`)) as unknown as { id: string; to: string; cur: number; prev: number | null; imp: number }[];
  return new Map(rows.filter((r) => n(r.imp) > 0).map((r) => [r.id, { cur: n(r.cur), prev: r.prev == null ? null : n(r.prev), to: r.to }]));
}

export type Pending = { kind: 'plan' | 'estrategia' | 'cambio' | 'mejoras' | 'solapes' | 'articulos' | 'atascos' | 'sin_responsable'; projectId: string; name: string; n: number; href: string };
/** Lo que solo decide dirección o quien reparte. */
export async function listPending(tenantId: string): Promise<Pending[]> {
  const [names, plans, proposals, items, overlaps, arts, tasks] = await Promise.all([
    db.select({ id: projects.id, name: projects.name, client: clients.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.tenantId, tenantId), eq(projects.service, 'seo'), eq(projects.status, 'active'))),
    db.select({ id: seoMasterPlans.projectId, n: sql<number>`count(*)` }).from(seoMasterPlans).where(and(eq(seoMasterPlans.tenantId, tenantId), eq(seoMasterPlans.status, 'propuesto'))).groupBy(seoMasterPlans.projectId),
    listOpenProposals(tenantId),
    db.select({ id: seoPlanItems.projectId, n: sql<number>`count(*)` }).from(seoPlanItems).where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.status, 'pendiente'))).groupBy(seoPlanItems.projectId),
    db.select({ id: seoContentOverlaps.projectId, n: sql<number>`count(*)` }).from(seoContentOverlaps).where(and(eq(seoContentOverlaps.tenantId, tenantId), eq(seoContentOverlaps.status, 'abierto'), sql`${seoContentOverlaps.suggestion} <> 'dejar'`)).groupBy(seoContentOverlaps.projectId),
    db.select({ id: seoArticles.projectId, n: sql<number>`count(*)` }).from(seoArticles).where(and(eq(seoArticles.tenantId, tenantId), eq(seoArticles.decision, 'propuesta'))).groupBy(seoArticles.projectId),
    db.select({ id: seoTasks.projectId, stuck: sql<number>`count(*) filter (where ${seoTasks.status} = 'esperando' and ${seoTasks.waitReason} = 'atascado')`, free: sql<number>`count(*) filter (where ${seoTasks.assigneeId} is null and ${seoTasks.status} = 'pendiente')` }).from(seoTasks).where(eq(seoTasks.tenantId, tenantId)).groupBy(seoTasks.projectId)
  ]);
  const name = new Map(names.map((p) => [p.id, p.client ?? p.name]));
  const mk = (kind: Pending['kind'], rows: { id: string; n: unknown }[], tail: string): Pending[] => rows.filter((r) => n(r.n) > 0 && name.has(r.id)).map((r) => ({ kind, projectId: r.id, name: name.get(r.id)!, n: n(r.n), href: `/dashboard/projects/${r.id}/${tail}` }));
  return [
    ...mk('atascos', tasks.map((t) => ({ id: t.id, n: t.stuck })), 'tareas?parte=esperando'),
    ...mk('estrategia', proposals.filter((p) => p.kind !== 'cambio' && !p.waitingStart).map((p) => ({ id: p.projectId, n: 1 })), 'estrategia?ver=propuesta'),
    ...mk('cambio', proposals.filter((p) => p.kind === 'cambio').map((p) => ({ id: p.projectId, n: 1 })), 'estrategia'),
    ...mk('plan', plans, 'servicio'),
    ...mk('solapes', overlaps, 'contenidos?vista=solapes'),
    ...mk('articulos', arts, 'contenidos?vista=propuestas'),
    ...mk('mejoras', items, 'plan'),
    ...mk('sin_responsable', tasks.map((t) => ({ id: t.id, n: t.free })), 'tareas?repartir=1')
  ];
}

export type StrategyQuestion = { id: string; projectId: string; name: string; bet: string | null; body: string; byName: string; createdAt: string };
/** Dudas sobre estrategias que nadie ha contestado, de toda la cuenta y de lo más antiguo a lo más nuevo. */
export async function openQuestions(tenantId: string, limit = 50): Promise<StrategyQuestion[]> {
  const rows = await db
    .select({ id: seoStrategyNotes.id, projectId: seoStrategyNotes.projectId, project: projects.name, client: clients.name, bet: seoStrategyNotes.bet, body: seoStrategyNotes.body, byName: seoStrategyNotes.byName, createdAt: seoStrategyNotes.createdAt })
    .from(seoStrategyNotes)
    .innerJoin(projects, eq(projects.id, seoStrategyNotes.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(seoStrategyNotes.tenantId, tenantId), isNull(seoStrategyNotes.answer), eq(projects.status, 'active')))
    .orderBy(asc(seoStrategyNotes.createdAt))
    .limit(limit);
  return rows.map(({ project, client, createdAt, ...r }) => ({ ...r, name: client ?? project, createdAt: createdAt.toISOString() }));
}
