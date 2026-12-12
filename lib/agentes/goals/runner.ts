import 'server-only';

// Agencia autónoma, fase 4 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.4 y «Auditoría» G4, M10 y bloque H):
// el turno de un objetivo. El jefe es CÓDIGO (no un agente con texto libre): ejecuta en orden los pasos que registran los
// módulos (SEO, Desarrollo web), crea tareas de personas en la herramienta de trabajo, espera por fecha o a que las
// cierren, mide la métrica y deja que un juez barato de otro modelo opine. Motivo (directiva de IA y especialista SEO del
// protocolo): la secuencia del plan es conocida y la IA va dentro de cada paso del módulo, que ya sabe hacerlo; un
// planificador libre gastaría ~15 veces más y deriva.
//
// Garantías:
//   - Interruptor «agencia_objetivos» apagado → no hace nada (ni lee el tablero).
//   - M10: el turno lo ejecuta UN trabajo de la cola (uno a la vez, un intento, tiempo máximo explícito) y además reclama
//     el objetivo en la base (turn_started_at) por si la cola se equivoca. El siguiente turno llega SOLO por next_run_at /
//     wake_at (lo encola el proceso periódico); nunca se encola desde dentro del propio turno.
//   - G4: assertBudget antes del turno y antes de cada paso; cada paso devuelve su costUsd y se suma al objetivo y a la
//     tarjeta; topes de por vida (turnos y gasto) → «sin_presupuesto»; topes por periodo (del objetivo y globales de
//     todos los objetivos, día y mes) → espera al periodo siguiente.
//   - Proyecto propio: un objetivo con proyecto solo corre si el proyecto sigue marcado como propio, y un paso con efecto
//     en webs se niega si no lo es (comprobado aquí, en el servidor).
//   - Clases de acción: «nunca» no se ejecuta; enviar/gastar/publicar/borrar se proponen al dueño por el motor del núcleo
//     (proposeChange) y, sin motor registrado, la tarjeta se bloquea (nunca se ejecuta directamente).
//   - Un paso que no está registrado (p. ej. web.crear_sitio mientras no exista el agente de Desarrollo web) se convierte
//     en tarea de persona con instrucciones.
import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { agtGoalMetrics, agtGoals, agtGoalTurns, aiJobs, projects, type AgtBoardCard, type AgtGoal } from '@/lib/db/schema';
import { goalMetric, goalStepKind, hasChangeProposer, proposeChange, readSwitch, telegramOutbound, workSource, type GoalStepKind } from '@/lib/core/capabilities';
import { CLASS_POLICY } from '@/lib/core/action-classes';
import { assertBudget, estimateJobUsd, isBudgetError } from '@/lib/ai/budget';
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { extractJsonFromLLMResponse } from '@/lib/ai/parsers/json-extractor';
import {
  boardText,
  capVerdict,
  codeVerdict,
  combineVerdicts,
  cycleBatch,
  fenceSafe,
  GOAL_SWITCH,
  GOAL_TEMPLATES,
  goalConfig,
  HUMAN_RECHECK_H,
  madridDate,
  MAX_STEPS_PER_TURN,
  MEASURE_AGAIN_DAYS,
  metricMet,
  morningOf,
  nextPeriodStartDate,
  parseJudge,
  parseSuccess,
  periodStartDate,
  planFromTemplate,
  readyCards,
  summarizeBoard,
  TURN_CLAIM_STALE_MIN,
  type Period,
  type Verdict
} from '@/lib/agentes/goals/rules';
import { addCardCost, blockCard, cancelCard, claimCard, closeHumanCard, createCard, failStart, finishCard, goalCards, markHumanTask, markRunning, reapStaleCards, addEvent } from '@/lib/agentes/goals/board';
import { globalGoalSpend, goalSpendSince } from '@/lib/agentes/goals/store';

export const JUDGE_PROMPT = 'agt_goal_judge';
export const JUDGE_MODEL = 'claude-haiku-5-5';
const BY = 'Jefe de objetivos';
const GATED = new Set(['enviar', 'gastar', 'publicar', 'borrar']);

export type JudgeInput = { objetivo: string; criterio: string; serie: string; tablero: string; turno: string };
export type JudgeResult = { verdict: Verdict; reason: string; model: string | null; costUsd: number } | null;
export type TurnDeps = {
  now?: () => Date;
  /** Juez de turnos (por defecto Haiku con el prompt agt_goal_judge). null = sin juez. */
  judge?: ((tenantId: string, input: JudgeInput) => Promise<JudgeResult>) | null;
};
export type TurnOutcome =
  | { ran: false; reason: string }
  | { ran: true; n: number; verdict: Verdict; status: string; reason: string; costUsd: number; steps: { card: string; step: string | null; status: string; costUsd: number }[] };

const n6 = (x: number) => (Number.isFinite(x) ? x : 0).toFixed(6);

// --- Juez por defecto ------------------------------------------------------------------------------------------------

async function defaultJudge(tenantId: string, input: JudgeInput): Promise<JudgeResult> {
  const prompt = await getPrompt(JUDGE_PROMPT);
  if (!prompt) return null;
  const vals: Record<string, string> = { objetivo: input.objetivo, criterio: input.criterio, serie: input.serie, tablero: fenceSafe(input.tablero), turno: fenceSafe(input.turno) };
  // Una sola pasada: el texto de un hueco no puede colarse en otro.
  const fill = (t: string) => t.replace(/\{(objetivo|criterio|serie|tablero|turno)\}/g, (_m, k: string) => vals[k] ?? '');
  const res = await callAI({
    tenantId,
    function: JUDGE_PROMPT,
    promptKey: JUDGE_PROMPT,
    model: JUDGE_MODEL,
    maxTokens: 300,
    noFallback: true,
    messages: [
      { role: 'system', content: prompt.system_prompt },
      { role: 'user', content: fill(prompt.user_prompt_template) }
    ]
  });
  const parsed = parseJudge(extractJsonFromLLMResponse(res.content));
  const [job] = await db.select({ estimatedCost: aiJobs.estimatedCost, inputTokens: aiJobs.inputTokens, outputTokens: aiJobs.outputTokens, status: aiJobs.status }).from(aiJobs).where(eq(aiJobs.id, res.jobId)).limit(1);
  const costUsd = job ? estimateJobUsd(job) : 0;
  return parsed ? { ...parsed, model: res.model ?? JUDGE_MODEL, costUsd } : { verdict: 'seguir', reason: 'El juez no devolvió un veredicto válido.', model: res.model ?? JUDGE_MODEL, costUsd };
}

// --- Reclamo del turno ---------------------------------------------------------------------------------------------

/** Reclama el objetivo para un turno (atómico). null si no toca: otro turno en marcha, esperando fecha o no activo. */
export async function claimGoal(tenantId: string, goalId: string, now: Date): Promise<AgtGoal | null> {
  const stale = new Date(now.getTime() - TURN_CLAIM_STALE_MIN * 60_000);
  const [g] = await db
    .update(agtGoals)
    .set({ turnStartedAt: now })
    .where(
      and(
        eq(agtGoals.tenantId, tenantId),
        eq(agtGoals.id, goalId),
        inArray(agtGoals.status, ['activo', 'esperando']),
        or(isNull(agtGoals.turnStartedAt), lt(agtGoals.turnStartedAt, stale)),
        or(isNull(agtGoals.wakeAt), sql`${agtGoals.wakeAt} <= ${now.toISOString()}::timestamp`),
        // Un trabajo repetido o atrasado no adelanta el turno: la fecha manda (M10).
        or(isNull(agtGoals.nextRunAt), sql`${agtGoals.nextRunAt} <= ${now.toISOString()}::timestamp`)
      )
    )
    .returning();
  return g ?? null;
}

/**
 * Suelta el objetivo al acabar el turno. Solo cambia algo si sigue activo o esperando: si alguien lo pausó, lo canceló o
 * lo bloqueó mientras corría el turno, gana esa decisión (el turno no lo resucita). Devuelve si escribió.
 */
async function release(goalId: string, set: PgUpdateSetSource<typeof agtGoals>): Promise<boolean> {
  const rows = await db
    .update(agtGoals)
    .set({ ...set, turnStartedAt: null, updatedAt: new Date() })
    .where(and(eq(agtGoals.id, goalId), inArray(agtGoals.status, ['activo', 'esperando'])))
    .returning({ id: agtGoals.id });
  if (!rows.length) await db.update(agtGoals).set({ turnStartedAt: null }).where(eq(agtGoals.id, goalId));
  return rows.length > 0;
}

async function notifyOwner(tenantId: string, key: string, html: string): Promise<void> {
  try {
    await telegramOutbound()?.notifyOwner(tenantId, key, html);
  } catch (e) {
    console.error('[objetivos] aviso al dueño:', e instanceof Error ? e.message : e);
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// --- Pasos ---------------------------------------------------------------------------------------------------------

type ProjectInfo = { id: string; isOwn: boolean; clientId: string | null; name: string } | null;
type StepLog = { card: string; step: string | null; status: string; costUsd: number };

/** Salidas de las dependencias, para que un paso use lo que hicieron los anteriores (p. ej. la estructura). */
function depsOutputs(card: AgtBoardCard, all: AgtBoardCard[]): { step: string | null; title: string; output: string; ref: { kind: string; id: string } | null }[] {
  const ids = new Set(card.dependsOn ?? []);
  return all.filter((c) => ids.has(c.id)).map((c) => ({ step: c.stepKind, title: c.title, output: (c.output ?? '').slice(0, 20_000), ref: c.refKind && c.refId ? { kind: c.refKind, id: c.refId } : null }));
}

/** Crea la tarea de una persona (ClickUp por la fuente de trabajo del núcleo). Sin fuente o sin cliente: bloquea. */
async function humanTask(goal: AgtGoal, card: AgtBoardCard, title: string, instructions: string): Promise<'persona' | 'bloqueada'> {
  const ws = workSource();
  if (!ws?.createTask || !goal.clientId) {
    await blockCard(goal.tenantId, card.id, 'falta_capacidad', `Hace falta una persona y no se pudo crear la tarea (${!goal.clientId ? 'el proyecto no tiene cliente' : 'sin herramienta de trabajo'}). Instrucciones: ${instructions}`.slice(0, 1800), BY);
    return 'bloqueada';
  }
  const r = await ws
    .createTask(goal.tenantId, {
      clientId: goal.clientId,
      title: title.slice(0, 200),
      description: instructions.slice(0, 6000),
      workType: null,
      requestedBy: BY,
      projectId: goal.projectId,
      origin: `Objetivo «${goal.title}»`.slice(0, 200),
      dedupeKey: `agt_goal_card:${card.id}`
    })
    .catch((e: unknown) => ({ ok: false, ref: null, url: null, message: e instanceof Error ? e.message : String(e) }));
  if (!r.ok || !r.ref) {
    await blockCard(goal.tenantId, card.id, 'falta_capacidad', `No se pudo crear la tarea de la persona: ${r.message}`.slice(0, 1800), BY);
    return 'bloqueada';
  }
  await markHumanTask(goal.tenantId, card.id, r.ref, r.url, instructions, BY);
  return 'persona';
}

/** Ejecuta una tarjeta lista. Devuelve el registro del paso (estado y coste). */
async function runCard(goal: AgtGoal, card: AgtBoardCard, all: AgtBoardCard[], project: ProjectInfo): Promise<StepLog> {
  const log = (status: string, costUsd = 0): StepLog => ({ card: card.title, step: card.stepKind, status, costUsd });
  // Tarjeta solo de persona (sin paso): directamente la tarea.
  if (!card.stepKind || card.assigneeType === 'persona') {
    return log(await humanTask(goal, card, card.title, card.detail || card.title));
  }
  const kind: GoalStepKind | null = goalStepKind(card.stepKind);
  if (!kind) {
    // Paso aún no registrado (otro módulo o rama): lo hace una persona con instrucciones.
    const instructions = `${card.detail || card.title}\n\nEste paso («${card.stepKind}») todavía no lo puede hacer un agente: hazlo tú y cierra la tarea cuando esté.${project ? ` Proyecto: ${project.name}.` : ''}`;
    return log(await humanTask(goal, card, card.title, instructions));
  }
  if (CLASS_POLICY[kind.actionClass].maxAutonomy === 'prohibido') {
    await cancelCard(goal.tenantId, card.id, BY, `Paso prohibido (clase «${kind.actionClass}»): no se ejecuta nunca.`);
    return log('prohibido');
  }
  if (kind.effectsWeb && !(project && project.isOwn)) {
    await blockCard(goal.tenantId, card.id, 'falta_info', 'Este paso toca una web y el proyecto no está marcado como propio: no se ejecuta.', BY);
    return log('rechazado_no_propio');
  }
  // Tope duro de IA ANTES de reclamar: si salta, la tarjeta sigue pendiente (no se queda «en curso» huérfana).
  if (!GATED.has(kind.actionClass)) await assertBudget(goal.tenantId);
  const claimed = await claimCard(goal.tenantId, card.id, BY);
  if (!claimed) return log('ya_tomada');
  if (GATED.has(kind.actionClass)) {
    // Enviar, gastar, publicar o borrar: siempre una persona. Por el motor del núcleo; sin motor, nunca directamente.
    if (!hasChangeProposer()) {
      await blockCard(goal.tenantId, card.id, 'falta_capacidad', `El paso «${kind.title}» necesita la aprobación de una persona y no hay motor de propuestas.`, BY);
      return log('sin_motor');
    }
    const res = await proposeChange(
      { tenantId: goal.tenantId, agentKey: goal.ownerAgentKey, channel: 'job', conversationId: null, actor: { name: BY, isOwner: false, clickupUserId: null } },
      'paso_objetivo',
      `🎯 <b>Objetivo «${esc(goal.title)}»</b>\nPaso: <b>${esc(kind.title)}</b> (${kind.actionClass}). ${esc(card.title)}`,
      { goalId: goal.id, cardId: card.id, step: kind.key }
    );
    if (!res.ok) {
      await blockCard(goal.tenantId, card.id, 'transitorio', `No se pudo proponer al dueño: ${res.content}`.slice(0, 1800), BY);
      return log('error_propuesta');
    }
    await finishCard(goal.tenantId, card.id, res.content, null, 0, BY, false);
    await addEvent(goal.tenantId, card.id, 'propuesta', BY, 'Propuesto al dueño para aprobar', 'en_curso', 'revision');
    return log('propuesto');
  }
  try {
    const input = { ...(card.input as Record<string, unknown>), deps: depsOutputs(card, all) };
    const r = await kind.run({ tenantId: goal.tenantId, goalId: goal.id, cardId: card.id, projectId: goal.projectId, clientId: goal.clientId, by: BY }, input);
    const cost = Math.max(0, Number(r.costUsd) || 0);
    if (r.status === 'hecho') {
      await finishCard(goal.tenantId, card.id, r.output, r.ref ?? null, cost, BY, true);
      return log('hecho', cost);
    }
    if (r.status === 'en_curso') {
      await markRunning(goal.tenantId, card.id, r.ref ?? null, r.output, cost, BY);
      return log('en_curso', cost);
    }
    if (r.status === 'necesita_persona') {
      await addCardCost(goal.tenantId, card.id, cost);
      const t = r.humanTask ?? { title: card.title, instructions: r.output };
      return log(await humanTask(goal, card, t.title, t.instructions), cost);
    }
    await addCardCost(goal.tenantId, card.id, cost);
    await failStart(goal.tenantId, card.id, r.output, BY);
    return log('fallo', cost);
  } catch (e) {
    if (isBudgetError(e)) throw e;
    await failStart(goal.tenantId, card.id, e instanceof Error ? e.message.slice(0, 500) : 'Error', BY);
    return log('fallo');
  }
}

/** Comprueba las tarjetas en marcha: las de agentes con su paso (verify) y las de personas con la fuente de trabajo. */
async function refreshRunning(goal: AgtGoal, cards: AgtBoardCard[], now: Date, acc: { usd: number }, project: ProjectInfo): Promise<{ progressed: boolean }> {
  let progressed = false;
  await reapStaleCards(goal.tenantId, cards, now, BY);
  // Personas: UNA consulta agrupada a la fuente de trabajo (sin preguntar a ClickUp tarea por tarea).
  const human = cards.filter((c) => c.status === 'en_curso' && c.assigneeType === 'persona' && c.refId);
  const ws = workSource();
  if (human.length && ws?.requestStatus) {
    const st = await ws.requestStatus(goal.tenantId, human.map((c) => c.refId!)).catch(() => []);
    const byRef = new Map(st.map((s) => [s.ref, s]));
    for (const c of human) {
      const s = byRef.get(c.refId!);
      if (!s) continue;
      if (s.doneAt || s.cancelled) {
        await closeHumanCard(goal.tenantId, c.id, Boolean(s.doneAt) && !s.cancelled, BY);
        progressed = true;
      }
    }
  }
  // Agentes: comprobación del módulo por referencia.
  for (const c of cards.filter((x) => x.status === 'en_curso' && x.assigneeType === 'agente' && x.refKind && x.refId)) {
    const kind = c.stepKind ? goalStepKind(c.stepKind) : null;
    if (!kind?.verify) continue;
    // La comprobación también puede tocar la web (p. ej. el borrador en WordPress): misma guarda que al ejecutar.
    if (kind.effectsWeb && !(project && project.isOwn)) continue;
    try {
      await assertBudget(goal.tenantId);
      const v = await kind.verify(goal.tenantId, { kind: c.refKind!, id: c.refId! });
      const cost = Math.max(0, Number(v.costUsd) || 0);
      acc.usd += cost;
      if (v.status === 'ok') {
        await finishCard(goal.tenantId, c.id, v.output ?? v.detail ?? c.output ?? '', { kind: c.refKind!, id: c.refId!, url: c.refUrl }, cost, BY, true);
        progressed = true;
      } else if (v.status === 'fallo') {
        await addCardCost(goal.tenantId, c.id, cost);
        await blockCard(goal.tenantId, c.id, 'transitorio', v.detail || 'La comprobación falló', BY);
        progressed = true;
      } else {
        await addCardCost(goal.tenantId, c.id, cost);
      }
    } catch (e) {
      if (isBudgetError(e)) throw e;
      console.error('[objetivos] comprobar tarjeta:', e instanceof Error ? e.message : e);
    }
  }
  return { progressed };
}

/** Crea el plan de la plantilla (primer turno) resolviendo las dependencias por clave local. */
async function seedPlan(goal: AgtGoal, now: Date): Promise<number> {
  const t = goal.template ? GOAL_TEMPLATES[goal.template] : null;
  if (!t) return 0;
  const ids = new Map<string, string>();
  for (const c of planFromTemplate(t, now)) {
    const row = await createCard({
      tenantId: goal.tenantId,
      goalId: goal.id,
      programId: goal.programId,
      title: c.title,
      detail: c.detail,
      stepKind: c.step,
      input: c.input,
      assigneeType: c.assignee,
      dependsOn: c.dependsOn.map((k) => ids.get(k)).filter((x): x is string => Boolean(x)),
      scheduledFor: c.scheduledFor,
      position: c.position,
      createdBy: BY
    });
    ids.set(c.key, row.id);
  }
  return ids.size;
}

/** Ciclo de mejora: plan terminado y la métrica no llega → otra tanda de la plantilla (si la tiene). */
async function extendPlan(goal: AgtGoal, cards: AgtBoardCard[], now: Date): Promise<number> {
  const t = goal.template ? GOAL_TEMPLATES[goal.template] : null;
  if (!t?.cycle) return 0;
  const same = cards.filter((c) => c.stepKind === t.cycle!.card.step);
  // Las de la tanda nueva dependen de lo mismo que las anteriores (p. ej. la estructura): así reciben su salida.
  const deps = same.length ? (same[same.length - 1].dependsOn ?? []) : [];
  const maxPos = cards.reduce((m, c) => Math.max(m, c.position), 0);
  let n = 0;
  for (const c of cycleBatch(t, now, same.length, maxPos + 1)) {
    await createCard({ tenantId: goal.tenantId, goalId: goal.id, programId: goal.programId, title: c.title, detail: c.detail, stepKind: c.step, input: c.input, assigneeType: c.assignee, dependsOn: deps, scheduledFor: c.scheduledFor, position: c.position, createdBy: BY });
    n++;
  }
  return n;
}

// --- El turno ------------------------------------------------------------------------------------------------------

export async function runGoalTurn(tenantId: string, goalId: string, deps: TurnDeps = {}): Promise<TurnOutcome> {
  const now = deps.now ? deps.now() : new Date();
  const sw = await readSwitch(tenantId, GOAL_SWITCH);
  if (!sw.on) return { ran: false, reason: 'Interruptor «Agencia: objetivos» apagado' };
  const cfg = goalConfig(sw.cfg);
  const goal = await claimGoal(tenantId, goalId, now);
  if (!goal) return { ran: false, reason: 'No toca (no está activo, espera una fecha u otro turno está en marcha)' };
  const nTurn = goal.turnsUsed + 1;
  // Gasto del turno, fuera del try: si el turno falla a mitad, lo ya gastado se apunta igualmente (G4).
  const acc = { usd: 0 };
  const steps: StepLog[] = [];
  try {
    // 1. Proyecto propio (el objetivo con proyecto solo corre sobre proyectos propios).
    let project: ProjectInfo = null;
    if (goal.projectId) {
      const [p] = await db.select({ id: projects.id, isOwn: projects.isOwn, clientId: projects.clientId, name: projects.name }).from(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.id, goal.projectId))).limit(1);
      project = p ?? null;
      // La web la decide el cliente del proyecto: si cambió desde que se creó el objetivo, se para (M12).
      if (!p || !p.isOwn || p.clientId !== goal.clientId) {
        await release(goal.id, { status: 'bloqueado', lastReason: !p || !p.isOwn ? 'El proyecto ya no está marcado como propio: el objetivo se para.' : 'El proyecto cambió de cliente: el objetivo se para.' });
        await notifyOwner(tenantId, `agt_goal:${goal.id}:no_propio`, `🎯 <b>Objetivo «${esc(goal.title)}» parado</b>\nEl proyecto ya no está marcado como propio.`);
        return { ran: false, reason: 'Proyecto no propio' };
      }
    }
    const success = parseSuccess(goal.success);
    // 2. Fecha límite.
    if (success.deadline && madridDate(now) > success.deadline) {
      await release(goal.id, { status: 'fallido', finishedAt: now, lastReason: `Pasó la fecha límite (${success.deadline}) sin cumplirse.` });
      return { ran: false, reason: 'Fecha límite pasada' };
    }
    // 3. Topes (G4): de por vida, del periodo del objetivo y globales de todos los objetivos.
    const period = goal.period as Period;
    const inPeriod = await goalSpendSince(goal.id, periodStartDate(now, period));
    const global = await globalGoalSpend(tenantId, now);
    const cap = capVerdict({
      turnsUsed: goal.turnsUsed,
      maxTurns: goal.maxTurns,
      spentUsd: Number(goal.spentUsd),
      maxUsd: Number(goal.maxUsd),
      periodTurns: inPeriod.turns,
      periodMaxTurns: goal.periodMaxTurns,
      periodUsd: inPeriod.usd,
      periodMaxUsd: Number(goal.periodMaxUsd),
      globalDayUsd: global.dayUsd,
      globalDailyUsd: cfg.globalDailyUsd,
      globalMonthUsd: global.monthUsd,
      globalMonthlyUsd: cfg.globalMonthlyUsd
    });
    if (!cap.ok) {
      if (cap.scope === 'vida') {
        await release(goal.id, { status: 'sin_presupuesto', lastReason: cap.reason });
        await notifyOwner(tenantId, `agt_goal:${goal.id}:sin_presupuesto`, `🎯 <b>Objetivo «${esc(goal.title)}» sin presupuesto</b>\n${esc(cap.reason)} Sube sus topes en Agentes de IA → Objetivos si quieres seguir.`);
        return { ran: false, reason: cap.reason };
      }
      const nextStart = cap.scope === 'global_dia' ? nextPeriodStartDate(now, 'dia') : cap.scope === 'global_mes' ? nextPeriodStartDate(now, 'mes') : nextPeriodStartDate(now, period);
      const wake = morningOf(nextStart);
      await release(goal.id, { status: 'esperando', wakeAt: wake, wakeReason: cap.reason.slice(0, 200), nextRunAt: wake, lastReason: cap.reason });
      return { ran: false, reason: cap.reason };
    }
    // 4. Tope duro global de IA (núcleo): si está en el tope, espera a mañana sin gastar.
    try {
      await assertBudget(tenantId);
    } catch (e) {
      if (!isBudgetError(e)) throw e;
      const wake = morningOf(nextPeriodStartDate(now, 'dia'));
      await release(goal.id, { status: 'esperando', wakeAt: wake, wakeReason: 'Tope duro de gasto de IA', nextRunAt: wake, lastReason: e.message });
      return { ran: false, reason: e.message };
    }

    // 5. Tablero: plan inicial, comprobaciones y pasos listos.
    let cards = await goalCards(tenantId, goal.id);
    let progressed = false;
    if (!cards.length && (await seedPlan(goal, now)) > 0) {
      cards = await goalCards(tenantId, goal.id);
      progressed = true;
    }
    let budgetStop: string | null = null;
    try {
      const r = await refreshRunning(goal, cards, now, acc, project);
      progressed ||= r.progressed;
      cards = await goalCards(tenantId, goal.id);
      for (const card of readyCards(cards.map((c) => ({ ...c, dependsOn: c.dependsOn ?? [] })), now).slice(0, MAX_STEPS_PER_TURN)) {
        const fresh = cards.find((c) => c.id === card.id)!;
        const s = await runCard(goal, fresh, cards, project);
        steps.push(s);
        acc.usd += s.costUsd;
        if (!['ya_tomada'].includes(s.status)) progressed = true;
        cards = await goalCards(tenantId, goal.id);
      }
    } catch (e) {
      if (!isBudgetError(e)) throw e;
      budgetStop = e.message;
    }

    // 6. Medir (serie de la métrica).
    let value: number | null = null;
    if (success.metric) {
      const reader = goalMetric(success.metric.key);
      if (reader) {
        try {
          const m = await reader(tenantId, { ...(success.metric.spec ?? {}), projectId: goal.projectId, clientId: goal.clientId });
          value = m.value;
          await db.insert(agtGoalMetrics).values({ tenantId, goalId: goal.id, createdAt: now, turnN: nTurn, metricKey: success.metric.key.slice(0, 60), value: m.value, asOf: m.asOf?.slice(0, 20) ?? null, detail: m.detail.slice(0, 300) });
        } catch (e) {
          console.error('[objetivos] métrica:', e instanceof Error ? e.message : e);
        }
      }
    }

    // 7. Veredicto: código + juez (otro modelo, barato). Con la métrica cumplida decide el código sin gastar en juez.
    let board = summarizeBoard(cards.map((c) => ({ ...c, dependsOn: c.dependsOn ?? [] })), now);
    let code = codeVerdict({ metric: success.metric ?? null, value, board, progressed });
    if (code.verdict === 'esperar' && board.open === 0 && success.metric && !metricMet(success.metric, value) && !budgetStop) {
      // Medir-mejorar: plan terminado sin llegar → otra tanda (si la plantilla la tiene).
      const added = await extendPlan(goal, cards, now);
      if (added) {
        cards = await goalCards(tenantId, goal.id);
        board = summarizeBoard(cards.map((c) => ({ ...c, dependsOn: c.dependsOn ?? [] })), now);
        code = { verdict: board.runnable ? 'seguir' : 'esperar', reason: `La métrica no llega: ${added} pasos más (ciclo de mejora).` };
      }
    }
    let judge: JudgeResult = null;
    const judgeFn = deps.judge === undefined ? defaultJudge : deps.judge;
    // El juez solo puede cambiar un «seguir» sin avance (bucle) a «bloqueado»: solo se le llama entonces (directiva de IA).
    if (judgeFn && code.verdict === 'seguir' && !progressed && !budgetStop) {
      const serie = success.metric ? `${success.metric.key}: ${value ?? 'sin dato'} (objetivo ${success.metric.op} ${success.metric.target})` : 'Sin métrica.';
      judge = await judgeFn(tenantId, {
        objetivo: `${goal.title}. ${goal.objective}`.slice(0, 1500),
        criterio: success.metric ? `${success.metric.key} ${success.metric.op} ${success.metric.target}` : 'Todos los pasos hechos.',
        serie,
        tablero: boardText(cards),
        turno: steps.length ? steps.map((s) => `${s.card}: ${s.status}`).join('\n') : 'Ningún paso nuevo en este turno.'
      }).catch((e) => {
        if (!isBudgetError(e)) console.error('[objetivos] juez:', e instanceof Error ? e.message : e);
        return null;
      });
    }
    const final = budgetStop ? { verdict: 'esperar' as Verdict, reason: budgetStop } : combineVerdicts(code, judge ? { verdict: judge.verdict, reason: judge.reason } : null, { progressed });
    const costUsd = acc.usd;
    const judgeCost = judge?.costUsd ?? 0;
    const total = costUsd + judgeCost;

    // 8. Guardar el turno y decidir cuándo es el siguiente (solo por fecha: nunca se encola desde aquí).
    await db.insert(agtGoalTurns).values({
      tenantId,
      goalId: goal.id,
      n: nTurn,
      agentKey: goal.ownerAgentKey,
      summary: `${final.reason}${judge ? ` · Juez: ${judge.verdict} (${judge.reason})` : ''}`.slice(0, 2000),
      steps,
      costUsd: n6(costUsd),
      verdict: final.verdict,
      judgeReason: judge?.reason ?? null,
      judgeModel: judge?.model ?? null,
      judgeCostUsd: n6(judgeCost),
      metricValue: value,
      // Con la fecha del turno (no la del reloj de la base): los topes por periodo cuentan por esta fecha.
      createdAt: now
    });
    const base = { turnsUsed: nTurn, spentUsd: sql`${agtGoals.spentUsd} + ${n6(total)}::numeric`, lastVerdict: final.verdict, lastReason: final.reason.slice(0, 2000) };
    let status = 'activo';
    if (final.verdict === 'hecho') {
      status = 'logrado';
      if (await release(goal.id, { ...base, status, finishedAt: now, nextRunAt: null, wakeAt: null }))
        await notifyOwner(tenantId, `agt_goal:${goal.id}:logrado`, `🎯 <b>Objetivo logrado: «${esc(goal.title)}»</b>\n${esc(final.reason)}`);
    } else if (final.verdict === 'seguir') {
      await release(goal.id, { ...base, status, nextRunAt: new Date(now.getTime() + cfg.turnEveryMin * 60_000), wakeAt: null, wakeReason: null });
    } else if (final.verdict === 'esperar') {
      status = 'esperando';
      const recheck = new Date(now.getTime() + (board.agentRunning || board.review ? cfg.turnEveryMin * 60_000 : HUMAN_RECHECK_H * 3_600_000));
      let wake: Date;
      let why: string;
      if (budgetStop) {
        wake = morningOf(nextPeriodStartDate(now, 'dia'));
        why = 'Tope duro de gasto de IA';
      } else if (board.agentRunning || board.humanOpen || board.review) {
        wake = board.scheduledNext && board.scheduledNext < recheck ? board.scheduledNext : recheck;
        why = board.humanOpen ? 'Esperando tareas de personas' : board.review ? 'Esperando una aprobación' : 'Esperando pasos en marcha';
      } else if (board.scheduledNext) {
        wake = board.scheduledNext;
        why = 'Siguiente paso programado';
      } else {
        wake = new Date(now.getTime() + MEASURE_AGAIN_DAYS * 86_400_000);
        why = 'Volver a medir';
      }
      await release(goal.id, { ...base, status, wakeAt: wake, wakeReason: why.slice(0, 200), nextRunAt: wake });
    } else {
      status = 'bloqueado';
      if (await release(goal.id, { ...base, status, nextRunAt: null }))
        await notifyOwner(tenantId, `agt_goal:${goal.id}:bloqueado:${nTurn}`, `🎯 <b>Objetivo bloqueado: «${esc(goal.title)}»</b>\n${esc(final.reason)}\nMíralo en Agentes de IA → Objetivos.`);
    }
    return { ran: true, n: nTurn, verdict: final.verdict, status, reason: final.reason, costUsd: total, steps };
  } catch (e) {
    // Nunca deja el objetivo reclamado: el siguiente turno llega por su fecha. Lo gastado cuenta (turno y topes, G4).
    const why = `El turno falló: ${e instanceof Error ? e.message.slice(0, 300) : 'error'}`;
    try {
      await db
        .insert(agtGoalTurns)
        .values({ tenantId, goalId: goal.id, n: nTurn, agentKey: goal.ownerAgentKey, summary: why, steps, costUsd: n6(acc.usd), verdict: 'esperar', judgeCostUsd: n6(0), createdAt: now })
        .onConflictDoNothing();
      await db.update(agtGoals).set({ turnsUsed: nTurn, spentUsd: sql`${agtGoals.spentUsd} + ${n6(acc.usd)}::numeric` }).where(eq(agtGoals.id, goal.id));
    } catch (e2) {
      console.error('[objetivos] apuntar el turno fallido:', e2 instanceof Error ? e2.message : e2);
    }
    await release(goal.id, { lastReason: why, nextRunAt: new Date(now.getTime() + cfg.turnEveryMin * 60_000) });
    throw e;
  }
}

// --- Vencidos (lo usa el proceso periódico) -------------------------------------------------------------------------

/** Objetivos a los que les toca turno: activos o esperando, con su fecha cumplida y sin otro turno en marcha. */
export async function dueGoals(tenantId: string, now: Date, limit = 20): Promise<string[]> {
  const stale = new Date(now.getTime() - TURN_CLAIM_STALE_MIN * 60_000);
  const rows = await db
    .select({ id: agtGoals.id })
    .from(agtGoals)
    .where(
      and(
        eq(agtGoals.tenantId, tenantId),
        inArray(agtGoals.status, ['activo', 'esperando']),
        or(isNull(agtGoals.nextRunAt), sql`${agtGoals.nextRunAt} <= ${now.toISOString()}::timestamp`),
        or(isNull(agtGoals.wakeAt), sql`${agtGoals.wakeAt} <= ${now.toISOString()}::timestamp`),
        or(isNull(agtGoals.turnStartedAt), lt(agtGoals.turnStartedAt, stale))
      )
    )
    // Desempate fijo (13 dic 2026): con el mismo «próximo turno», el más antiguo primero. Sin él, Postgres devolvía los
    // empates en cualquier orden y dos objetivos que comparten el tope de gasto se lo repartían distinto cada vez.
    .orderBy(agtGoals.nextRunAt, agtGoals.createdAt, agtGoals.id)
    .limit(limit);
  return rows.map((r) => r.id);
}

/** Ejecuta un paso aprobado por el dueño (ejecutor «paso_objetivo» del motor del núcleo). */
export async function runApprovedStep(tenantId: string, data: Record<string, unknown>, by: string): Promise<{ ok: boolean; content: string }> {
  const cardId = typeof data.cardId === 'string' ? data.cardId : '';
  const goalId = typeof data.goalId === 'string' ? data.goalId : '';
  const step = typeof data.step === 'string' ? data.step : '';
  const [goal] = await db.select().from(agtGoals).where(and(eq(agtGoals.tenantId, tenantId), eq(agtGoals.id, goalId))).limit(1);
  if (!goal || !['activo', 'esperando', 'pausado'].includes(goal.status)) return { ok: false, content: 'El objetivo ya no está abierto.' };
  const cards = await goalCards(tenantId, goalId);
  const card = cards.find((c) => c.id === cardId);
  if (!card || card.status !== 'revision' || card.stepKind !== step) return { ok: false, content: 'Ese paso ya no espera aprobación.' };
  const kind = goalStepKind(step);
  if (!kind || CLASS_POLICY[kind.actionClass].maxAutonomy === 'prohibido') return { ok: false, content: 'Ese paso no está disponible.' };
  if (kind.effectsWeb) {
    const [p] = goal.projectId ? await db.select({ isOwn: projects.isOwn, clientId: projects.clientId }).from(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.id, goal.projectId))).limit(1) : [];
    if (!p?.isOwn || p.clientId !== goal.clientId) return { ok: false, content: 'El proyecto no está marcado como propio (o cambió de cliente): no se ejecuta.' };
  }
  await assertBudget(tenantId);
  // Reclamo atómico (revisión → en curso): dos aprobaciones a la vez no ejecutan el paso dos veces.
  const claimed = await db.execute(sql`UPDATE agt_board_cards SET status = 'en_curso', claimed_at = now(), updated_at = now() WHERE id = ${cardId} AND tenant_id = ${tenantId} AND status = 'revision' RETURNING id`);
  if (!(claimed as unknown as unknown[]).length) return { ok: false, content: 'Ese paso ya se está ejecutando.' };
  let r: Awaited<ReturnType<GoalStepKind['run']>>;
  try {
    r = await kind.run({ tenantId, goalId, cardId, projectId: goal.projectId, clientId: goal.clientId, by }, { ...(card.input as Record<string, unknown>), deps: depsOutputs(card, cards) });
  } catch (e) {
    await blockCard(tenantId, cardId, 'transitorio', e instanceof Error ? e.message.slice(0, 500) : 'Error', by);
    return { ok: false, content: 'El paso falló; la tarjeta queda bloqueada para revisarla.' };
  }
  const cost = Math.max(0, Number(r.costUsd) || 0);
  await db.update(agtGoals).set({ spentUsd: sql`${agtGoals.spentUsd} + ${n6(cost)}::numeric`, updatedAt: new Date() }).where(eq(agtGoals.id, goalId));
  if (r.status === 'hecho') await finishCard(tenantId, cardId, r.output, r.ref ?? null, cost, by, true);
  else if (r.status === 'en_curso') await markRunning(tenantId, cardId, r.ref ?? null, r.output, cost, by);
  else await blockCard(tenantId, cardId, 'transitorio', r.output, by);
  return { ok: r.status !== 'fallo', content: r.output.slice(0, 500) };
}
