import 'server-only';

// Agencia autónoma, fase 4 (11 dic 2026): órdenes permanentes → «objetivo del periodo» (definición en rules.ts).
// Una orden ACTIVA (la activó el dueño) crea su objetivo de cada periodo ya activo; al empezar un periodo nuevo, el del
// anterior que siga abierto se cierra como «fallido» (terminó el periodo sin cumplirse). Idempotente: el índice único
// (orden, clave del periodo) impide duplicados aunque dos pasadas coincidan.
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { agtBoardCards, agtGoals, agtPrograms, projects } from '@/lib/db/schema';
import { GOAL_TEMPLATES, OPEN_GOAL, periodKey, type Period } from '@/lib/agentes/goals/rules';
import { goalSwitch } from '@/lib/agentes/goals/store';
import { cancelCard } from '@/lib/agentes/goals/board';

type Tpl = { objective?: string; template?: string | null; metric?: { key: string; op: '>=' | '<='; target: number } | null; periodMaxTurns?: number | null; periodMaxUsd?: number | null };

export async function runProgramsTick(tenantId: string, now: Date): Promise<{ created: number; closed: number }> {
  const progs = await db.select().from(agtPrograms).where(and(eq(agtPrograms.tenantId, tenantId), eq(agtPrograms.status, 'activo')));
  if (!progs.length) return { created: 0, closed: 0 };
  const cfg = await goalSwitch(tenantId);
  let created = 0;
  let closed = 0;
  for (const p of progs) {
    const key = periodKey(now, p.period as Period);
    // El proyecto tiene que seguir siendo propio; si no, la orden no crea nada (lo verá el dueño en la pantalla).
    if (p.projectId) {
      const [pr] = await db.select({ isOwn: projects.isOwn }).from(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.id, p.projectId))).limit(1);
      if (!pr?.isOwn) continue;
    }
    const tpl = (p.goalTemplate ?? {}) as Tpl;
    if (tpl.template && !GOAL_TEMPLATES[tpl.template]) continue;
    // Cierra los de periodos anteriores que sigan abiertos.
    const old = await db
      .update(agtGoals)
      .set({ status: 'fallido', finishedAt: now, lastReason: 'Terminó el periodo sin cumplirse.', updatedAt: now })
      .where(and(eq(agtGoals.tenantId, tenantId), eq(agtGoals.programId, p.id), ne(agtGoals.periodKey, key), inArray(agtGoals.status, [...OPEN_GOAL])))
      .returning({ id: agtGoals.id });
    closed += old.length;
    // Sus tarjetas abiertas también se cierran (las tareas ya creadas en ClickUp siguen allí).
    if (old.length) {
      const open = await db.select({ id: agtBoardCards.id }).from(agtBoardCards).where(and(inArray(agtBoardCards.goalId, old.map((o) => o.id)), inArray(agtBoardCards.status, ['pendiente', 'en_curso', 'bloqueada', 'revision', 'triaje'])));
      for (const c of open) await cancelCard(tenantId, c.id, 'Jefe de objetivos', 'Terminó el periodo');
    }
    const rows = await db
      .insert(agtGoals)
      .values({
        tenantId,
        programId: p.id,
        periodKey: key,
        title: `${p.title} · ${key}`.slice(0, 200),
        objective: tpl.objective ?? p.instructions ?? '',
        success: tpl.metric ? { metric: { ...tpl.metric, spec: {} } } : {},
        template: tpl.template ?? null,
        projectId: p.projectId,
        clientId: p.clientId,
        ownerAgentKey: p.ownerAgentKey,
        period: p.period === 'semana' ? 'semana' : 'mes',
        periodMaxTurns: Math.max(1, Math.round(tpl.periodMaxTurns ?? cfg.maxTurns)),
        periodMaxUsd: String(Math.max(0.1, tpl.periodMaxUsd ?? cfg.goalUsd)),
        status: 'activo',
        nextRunAt: now,
        approvedBy: p.approvedBy,
        approvedAt: now,
        lastReason: 'Objetivo del periodo creado por su orden permanente.'
      })
      .onConflictDoNothing()
      .returning({ id: agtGoals.id });
    created += rows.length;
    await db.update(agtPrograms).set({ lastRunAt: now, updatedAt: sql`${agtPrograms.updatedAt}` }).where(eq(agtPrograms.id, p.id));
  }
  return { created, closed };
}
