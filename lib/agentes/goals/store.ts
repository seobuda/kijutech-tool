import 'server-only';

// Agencia autónoma, fase 4 (11 dic 2026): objetivos y órdenes permanentes (datos). Todo nace «propuesto»/«borrador»;
// activar lo decide el dueño (lo comprueba la acción). Los objetivos con efecto en webs SOLO aceptan proyectos propios
// (projects.is_own), comprobado aquí al crear y al activar, y otra vez en cada turno y en cada paso (runner).
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { agtBoardCards, agtGoalMetrics, agtGoals, agtGoalTurns, agtPrograms, clients, projects, type AgtGoal, type AgtProgram } from '@/lib/db/schema';
import { goalMetric, readSwitch } from '@/lib/core/capabilities';
import { isProjectOwn } from '@/lib/projects/own';
import { GOAL_SWITCH, GOAL_TEMPLATES, goalConfig, madridDate, OPEN_GOAL, parseSuccess, periodStartDate, type GoalConfig, type Period } from '@/lib/agentes/goals/rules';
import { cancelCard } from '@/lib/agentes/goals/board';

export class GoalError extends Error {}

export async function goalSwitch(tenantId: string): Promise<{ on: boolean } & GoalConfig> {
  const sw = await readSwitch(tenantId, GOAL_SWITCH);
  return { on: sw.on, ...goalConfig(sw.cfg) };
}

export type GoalInput = {
  title: string;
  objective: string;
  template: string | null;
  projectId: string | null;
  metric: { key: string; op: '>=' | '<='; target: number } | null;
  deadline: string | null;
  period: Period;
  periodMaxTurns: number | null;
  periodMaxUsd: number | null;
  maxTurns: number | null;
  maxUsd: number | null;
  programId?: string | null;
  periodKey?: string | null;
};

/** Valida el proyecto: existe en la cuenta y, si el objetivo toca webs, es PROPIO. Devuelve su cliente. */
export async function assertGoalProject(tenantId: string, projectId: string | null, needsOwn: boolean): Promise<{ clientId: string | null }> {
  if (!projectId) {
    if (needsOwn) throw new GoalError('Este tipo de objetivo necesita un proyecto propio.');
    return { clientId: null };
  }
  const [p] = await db.select({ id: projects.id, clientId: projects.clientId, isOwn: projects.isOwn }).from(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.id, projectId))).limit(1);
  if (!p) throw new GoalError('Proyecto no encontrado.');
  if (!p.isOwn) throw new GoalError('Solo se pueden dirigir objetivos sobre proyectos PROPIOS de la agencia. Márcalo como propio (solo quien lleva las operaciones) antes.');
  return { clientId: p.clientId };
}

/** Todo objetivo con proyecto exige proyecto propio (los de webs de clientes no van por aquí). */
const needsOwnFor = (template: string | null, projectId: string | null) => Boolean(projectId) || Boolean(template && GOAL_TEMPLATES[template]?.needsOwnProject);

export async function createGoal(tenantId: string, input: GoalInput, by: { id: number | null }): Promise<AgtGoal> {
  const title = input.title.trim().slice(0, 200);
  if (title.length < 3) throw new GoalError('Escribe un título para el objetivo.');
  if (input.template && !GOAL_TEMPLATES[input.template]) throw new GoalError('Esa plantilla no existe.');
  if (input.metric) {
    if (!goalMetric(input.metric.key)) throw new GoalError('Esa métrica no está disponible.');
    if (!Number.isFinite(input.metric.target)) throw new GoalError('El objetivo de la métrica tiene que ser un número.');
  }
  if (!input.template && !input.metric) throw new GoalError('Elige una plantilla o una métrica: sin ninguna de las dos no hay nada que hacer ni que medir.');
  if (input.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(input.deadline)) throw new GoalError('Fecha límite no válida.');
  const { clientId } = await assertGoalProject(tenantId, input.projectId, needsOwnFor(input.template, input.projectId));
  const cfg = (await goalSwitch(tenantId));
  const success = { ...(input.metric ? { metric: { ...input.metric, spec: {} } } : {}), ...(input.deadline ? { deadline: input.deadline } : {}) };
  const [row] = await db
    .insert(agtGoals)
    .values({
      tenantId,
      programId: input.programId ?? null,
      periodKey: input.periodKey ?? null,
      title,
      objective: input.objective.trim().slice(0, 4000),
      success,
      template: input.template,
      projectId: input.projectId,
      clientId,
      period: input.period,
      periodMaxTurns: Math.max(1, Math.round(input.periodMaxTurns ?? cfg.maxTurns)),
      periodMaxUsd: String(Math.max(0.1, input.periodMaxUsd ?? cfg.goalUsd)),
      maxTurns: Math.max(1, Math.round(input.maxTurns ?? 200)),
      maxUsd: String(Math.max(0.1, input.maxUsd ?? 50)),
      createdBy: by.id
    })
    .returning();
  return row;
}

export async function getGoal(tenantId: string, id: string): Promise<AgtGoal | null> {
  const [g] = await db.select().from(agtGoals).where(and(eq(agtGoals.tenantId, tenantId), eq(agtGoals.id, id))).limit(1);
  return g ?? null;
}

/** Activar (o reanudar): solo el dueño (lo comprueba la acción). Vuelve a comprobar que el proyecto es propio. */
export async function activateGoal(tenantId: string, id: string, by: { id: number | null }): Promise<AgtGoal> {
  const g = await getGoal(tenantId, id);
  if (!g) throw new GoalError('Objetivo no encontrado.');
  if (!['propuesto', 'pausado', 'bloqueado'].includes(g.status)) throw new GoalError('Este objetivo no se puede activar en su estado actual.');
  await assertGoalProject(tenantId, g.projectId, needsOwnFor(g.template, g.projectId));
  const [row] = await db
    .update(agtGoals)
    .set({ status: 'activo', nextRunAt: new Date(), wakeAt: null, wakeReason: null, approvedBy: g.approvedBy ?? by.id, approvedAt: g.approvedAt ?? new Date(), lastReason: g.status === 'propuesto' ? 'Activado.' : 'Reanudado.', updatedAt: new Date() })
    .where(and(eq(agtGoals.tenantId, tenantId), eq(agtGoals.id, id), inArray(agtGoals.status, ['propuesto', 'pausado', 'bloqueado'])))
    .returning();
  if (!row) throw new GoalError('El objetivo cambió mientras tanto. Recarga la página.');
  return row;
}

export async function pauseGoal(tenantId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(agtGoals)
    .set({ status: 'pausado', lastReason: 'En pausa (a mano).', updatedAt: new Date() })
    .where(and(eq(agtGoals.tenantId, tenantId), eq(agtGoals.id, id), inArray(agtGoals.status, ['activo', 'esperando', 'bloqueado'])))
    .returning({ id: agtGoals.id });
  return rows.length > 0;
}

/** Cancelar: cierra el objetivo y cancela sus tarjetas abiertas (las tareas de ClickUp ya creadas siguen allí). */
export async function cancelGoal(tenantId: string, id: string, byName: string): Promise<boolean> {
  const rows = await db
    .update(agtGoals)
    .set({ status: 'cancelado', finishedAt: new Date(), lastReason: `Cancelado por ${byName}.`, updatedAt: new Date() })
    .where(and(eq(agtGoals.tenantId, tenantId), eq(agtGoals.id, id), inArray(agtGoals.status, [...OPEN_GOAL])))
    .returning({ id: agtGoals.id });
  if (!rows.length) return false;
  const open = await db.select({ id: agtBoardCards.id }).from(agtBoardCards).where(and(eq(agtBoardCards.tenantId, tenantId), eq(agtBoardCards.goalId, id), inArray(agtBoardCards.status, ['pendiente', 'en_curso', 'bloqueada', 'revision', 'triaje'])));
  for (const c of open) await cancelCard(tenantId, c.id, byName, 'Objetivo cancelado');
  return true;
}

/** Editar textos y topes (no el proyecto ni la plantilla): solo mientras no corre (propuesto, pausado, bloqueado, sin presupuesto). */
export async function editGoal(tenantId: string, id: string, input: { title: string; objective: string; periodMaxTurns: number; periodMaxUsd: number; maxTurns: number; maxUsd: number }): Promise<boolean> {
  const title = input.title.trim().slice(0, 200);
  if (title.length < 3) throw new GoalError('Escribe un título para el objetivo.');
  const rows = await db
    .update(agtGoals)
    .set({
      title,
      objective: input.objective.trim().slice(0, 4000),
      periodMaxTurns: Math.max(1, Math.round(input.periodMaxTurns)),
      periodMaxUsd: String(Math.max(0.1, input.periodMaxUsd)),
      maxTurns: Math.max(1, Math.round(input.maxTurns)),
      maxUsd: String(Math.max(0.1, input.maxUsd)),
      // Con topes nuevos, un objetivo «sin presupuesto» vuelve a poder activarse (lo activa el dueño).
      status: sql`CASE WHEN ${agtGoals.status} = 'sin_presupuesto' THEN 'pausado' ELSE ${agtGoals.status} END`,
      updatedAt: new Date()
    })
    .where(and(eq(agtGoals.tenantId, tenantId), eq(agtGoals.id, id), inArray(agtGoals.status, ['propuesto', 'pausado', 'bloqueado', 'sin_presupuesto'])))
    .returning({ id: agtGoals.id });
  return rows.length > 0;
}

// --- Lecturas para la pantalla ---------------------------------------------------------------------------------------

export type GoalRow = AgtGoal & { projectName: string | null; clientName: string | null };

export async function listGoals(tenantId: string, limit = 100): Promise<GoalRow[]> {
  const rows = await db
    .select({ g: agtGoals, projectName: projects.name, clientName: clients.name })
    .from(agtGoals)
    .leftJoin(projects, eq(projects.id, agtGoals.projectId))
    .leftJoin(clients, eq(clients.id, agtGoals.clientId))
    .where(eq(agtGoals.tenantId, tenantId))
    .orderBy(desc(agtGoals.updatedAt))
    .limit(limit);
  return rows.map((r) => ({ ...r.g, projectName: r.projectName, clientName: r.clientName }));
}

export async function goalTurns(tenantId: string, goalId: string, limit = 50) {
  return db.select().from(agtGoalTurns).where(and(eq(agtGoalTurns.tenantId, tenantId), eq(agtGoalTurns.goalId, goalId))).orderBy(desc(agtGoalTurns.n)).limit(limit);
}

export async function goalSeries(tenantId: string, goalId: string, limit = 60) {
  const rows = await db.select().from(agtGoalMetrics).where(and(eq(agtGoalMetrics.tenantId, tenantId), eq(agtGoalMetrics.goalId, goalId))).orderBy(desc(agtGoalMetrics.createdAt)).limit(limit);
  return rows.reverse();
}

/** Gasto de un objetivo desde una fecha local (turnos: pasos + juez). */
export async function goalSpendSince(goalId: string, sinceYmd: string): Promise<{ turns: number; usd: number }> {
  const [r] = await db
    .select({ turns: sql<number>`count(*)::int`, usd: sql<number>`coalesce(sum(${agtGoalTurns.costUsd} + ${agtGoalTurns.judgeCostUsd}), 0)::float` })
    .from(agtGoalTurns)
    .where(and(eq(agtGoalTurns.goalId, goalId), sql`(${agtGoalTurns.createdAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid')::date >= ${sinceYmd}::date`));
  return { turns: Number(r?.turns ?? 0), usd: Number(r?.usd ?? 0) };
}

/** Gasto de TODOS los objetivos de la cuenta hoy y este mes (hora de Madrid). */
export async function globalGoalSpend(tenantId: string, now: Date): Promise<{ dayUsd: number; monthUsd: number }> {
  const today = madridDate(now);
  const month = periodStartDate(now, 'mes');
  const [r] = await db
    .select({
      day: sql<number>`coalesce(sum(${agtGoalTurns.costUsd} + ${agtGoalTurns.judgeCostUsd}) FILTER (WHERE (${agtGoalTurns.createdAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid')::date = ${today}::date), 0)::float`,
      month: sql<number>`coalesce(sum(${agtGoalTurns.costUsd} + ${agtGoalTurns.judgeCostUsd}), 0)::float`
    })
    .from(agtGoalTurns)
    .where(and(eq(agtGoalTurns.tenantId, tenantId), sql`(${agtGoalTurns.createdAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid')::date >= ${month}::date`));
  return { dayUsd: Number(r?.day ?? 0), monthUsd: Number(r?.month ?? 0) };
}

/** Coste por cliente del mes (objetivos con cliente; lo demás «sin cliente») y coste por resultado (logrados). */
export async function goalCosts(tenantId: string, now: Date): Promise<{ byClient: { clientName: string; usd: number }[]; perResult: { achieved: number; usd: number; perResultUsd: number | null } }> {
  const month = periodStartDate(now, 'mes');
  const rows = await db
    .select({ clientName: clients.name, usd: sql<number>`coalesce(sum(${agtGoalTurns.costUsd} + ${agtGoalTurns.judgeCostUsd}), 0)::float` })
    .from(agtGoalTurns)
    .innerJoin(agtGoals, eq(agtGoals.id, agtGoalTurns.goalId))
    .leftJoin(clients, eq(clients.id, agtGoals.clientId))
    .where(and(eq(agtGoalTurns.tenantId, tenantId), sql`(${agtGoalTurns.createdAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid')::date >= ${month}::date`))
    .groupBy(clients.name);
  const [res] = await db
    .select({ n: sql<number>`count(*)::int`, usd: sql<number>`coalesce(sum(${agtGoals.spentUsd}), 0)::float` })
    .from(agtGoals)
    .where(and(eq(agtGoals.tenantId, tenantId), eq(agtGoals.status, 'logrado')));
  const achieved = Number(res?.n ?? 0);
  const usd = Number(res?.usd ?? 0);
  return {
    byClient: rows.map((r) => ({ clientName: r.clientName ?? 'Sin cliente', usd: Number(r.usd) })).sort((a, b) => b.usd - a.usd),
    perResult: { achieved, usd, perResultUsd: achieved ? usd / achieved : null }
  };
}

export function successOf(g: Pick<AgtGoal, 'success'>) {
  return parseSuccess(g.success);
}

// --- Órdenes permanentes ---------------------------------------------------------------------------------------------

export type ProgramInput = {
  title: string;
  instructions: string;
  projectId: string | null;
  period: 'semana' | 'mes';
  template: string | null;
  objective: string;
  metric: { key: string; op: '>=' | '<='; target: number } | null;
  periodMaxTurns: number | null;
  periodMaxUsd: number | null;
};

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'orden';

export async function createProgram(tenantId: string, input: ProgramInput, by: { id: number | null }): Promise<AgtProgram> {
  const title = input.title.trim().slice(0, 200);
  if (title.length < 3) throw new GoalError('Escribe un título para la orden.');
  if (input.template && !GOAL_TEMPLATES[input.template]) throw new GoalError('Esa plantilla no existe.');
  if (input.metric && !goalMetric(input.metric.key)) throw new GoalError('Esa métrica no está disponible.');
  const { clientId } = await assertGoalProject(tenantId, input.projectId, needsOwnFor(input.template, input.projectId));
  const key = `${slug(title)}_${Date.now().toString(36)}`.slice(0, 60);
  const [row] = await db
    .insert(agtPrograms)
    .values({
      tenantId,
      key,
      title,
      instructions: input.instructions.trim().slice(0, 4000),
      projectId: input.projectId,
      clientId,
      period: input.period,
      goalTemplate: { objective: input.objective.trim().slice(0, 4000), template: input.template, metric: input.metric, periodMaxTurns: input.periodMaxTurns, periodMaxUsd: input.periodMaxUsd },
      createdBy: by.id
    })
    .returning();
  return row;
}

export async function listPrograms(tenantId: string) {
  const rows = await db
    .select({ p: agtPrograms, projectName: projects.name })
    .from(agtPrograms)
    .leftJoin(projects, eq(projects.id, agtPrograms.projectId))
    .where(eq(agtPrograms.tenantId, tenantId))
    .orderBy(asc(agtPrograms.status), desc(agtPrograms.updatedAt));
  return rows.map((r) => ({ ...r.p, projectName: r.projectName }));
}

/** Estado de una orden. Activar la decide el dueño (acción); pausar y retirar, admin. */
export async function setProgramStatus(tenantId: string, id: string, to: 'activo' | 'pausado' | 'retirado', by: { id: number | null }): Promise<boolean> {
  const from = to === 'activo' ? ['borrador', 'pausado'] : to === 'pausado' ? ['activo'] : ['borrador', 'activo', 'pausado'];
  if (to === 'activo') {
    const [p] = await db.select().from(agtPrograms).where(and(eq(agtPrograms.tenantId, tenantId), eq(agtPrograms.id, id))).limit(1);
    if (!p) throw new GoalError('Orden no encontrada.');
    const tpl = (p.goalTemplate ?? {}) as { template?: string | null };
    await assertGoalProject(tenantId, p.projectId, needsOwnFor(tpl.template ?? null, p.projectId));
  }
  const rows = await db
    .update(agtPrograms)
    .set({ status: to, ...(to === 'activo' ? { approvedBy: by.id, approvedAt: new Date() } : {}), updatedAt: new Date() })
    .where(and(eq(agtPrograms.tenantId, tenantId), eq(agtPrograms.id, id), inArray(agtPrograms.status, from)))
    .returning({ id: agtPrograms.id });
  return rows.length > 0;
}

/** ¿El proyecto es propio? (re-exportado para el runner y las pruebas, sin que lean el núcleo por su cuenta). */
export async function projectIsOwn(tenantId: string, projectId: string): Promise<boolean> {
  return isProjectOwn(tenantId, projectId);
}

/** Objetivos abiertos de un proyecto (para avisar al desmarcar un proyecto como propio). */
export async function openGoalsForProject(tenantId: string, projectId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(agtGoals)
    .where(and(eq(agtGoals.tenantId, tenantId), eq(agtGoals.projectId, projectId), inArray(agtGoals.status, [...OPEN_GOAL]), gte(agtGoals.createdAt, new Date(0))));
  return Number(r?.n ?? 0);
}
