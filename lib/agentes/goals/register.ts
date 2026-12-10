import 'server-only';

// Agencia autónoma, fase 4 (11 dic 2026): alta de los objetivos en el núcleo (lo llama registerAgentesCapabilities).
//   - Trabajo «agt.objetivo_turno» (M10): uno a la vez, un intento, tiempo máximo explícito. Lo encola SOLO el proceso
//     «agt.objetivos» (cada 15 min) para los objetivos cuya fecha (next_run_at / wake_at) ya llegó, con clave única
//     goal:<id>; el turno nunca encola el siguiente.
//   - Proceso «agt.objetivos»: alta PEREZOSA (solo con el interruptor encendido no se crea su fila en job_schedules).
//   - Ejecutor «paso_objetivo» del motor del núcleo: corre un paso de clase enviar/gastar/publicar/borrar SOLO después de
//     que el dueño lo apruebe (propuesta por proposeChange).
import { readSwitch, registerChangeExecutor, registerScheduled } from '@/lib/core/capabilities';
import { enqueueJob, ensureScheduleIfMissing, registerJobKind, registerProcess } from '@/lib/core/jobs';
import { GOAL_SWITCH, TURN_TIMEOUT_S } from '@/lib/agentes/goals/rules';
import { dueGoals, runApprovedStep, runGoalTurn } from '@/lib/agentes/goals/runner';
import { runProgramsTick } from '@/lib/agentes/goals/programs';

export const GOAL_JOBS = { turno: 'agt.objetivo_turno', tick: 'agt.objetivos' } as const;

/** Pasada del proceso: crea los objetivos del periodo de las órdenes activas y encola los turnos que tocan. */
export async function goalsTick(tenantId: string, now = new Date()): Promise<Record<string, unknown>> {
  if (!(await readSwitch(tenantId, GOAL_SWITCH)).on) return { apagado: true };
  const prog = await runProgramsTick(tenantId, now);
  const due = await dueGoals(tenantId, now);
  let queued = 0;
  for (const id of due) {
    const r = await enqueueJob({ tenantId, kind: GOAL_JOBS.turno, payload: { goalId: id }, priority: 6, dedupeKey: `goal:${id}` });
    if (r.created) queued++;
  }
  return { ...prog, due: due.length, queued };
}

const ensured = new Set<string>();
const lastLook = new Map<string, number>();
/** Alta perezosa del proceso periódico: solo con el interruptor encendido. Idempotente. */
export async function ensureGoalSchedules(tenantId: string, throttleMs = 0): Promise<boolean> {
  if (ensured.has(tenantId)) return true;
  if (throttleMs && Date.now() - (lastLook.get(tenantId) ?? 0) < throttleMs) return false;
  lastLook.set(tenantId, Date.now());
  if (!(await readSwitch(tenantId, GOAL_SWITCH)).on) return false;
  await ensureScheduleIfMissing(tenantId, GOAL_JOBS.tick, tenantId);
  ensured.add(tenantId);
  return true;
}

let done = false;
export function registerGoals(): void {
  if (done) return;
  done = true;
  registerJobKind({
    kind: GOAL_JOBS.turno,
    timeoutS: TURN_TIMEOUT_S,
    maxConcurrent: 1,
    maxAttempts: 1,
    run: async ({ tenantId }, payload) => {
      const r = await runGoalTurn(tenantId, String(payload.goalId ?? ''));
      return r.ran ? { n: r.n, verdict: r.verdict, status: r.status, costUsd: Number(r.costUsd.toFixed(4)) } : { omitido: r.reason };
    }
  });
  registerJobKind({ kind: GOAL_JOBS.tick, timeoutS: 120, maxConcurrent: 1, maxAttempts: 1, run: async ({ tenantId }) => goalsTick(tenantId) });
  registerProcess({ key: GOAL_JOBS.tick, scopeType: 'cuenta', label: 'Agentes: objetivos (órdenes del periodo y turnos que tocan)', defaultEveryMinutes: 15, enqueue: () => ({ kind: GOAL_JOBS.tick, priority: 6 }) });
  registerScheduled('objetivos de agentes', async (tenantId) => {
    await ensureGoalSchedules(tenantId, 5 * 60_000);
  });
  registerChangeExecutor('paso_objetivo', async (tenantId, data, by) => runApprovedStep(tenantId, data, by));
}
