'use server';

// SEO · acciones de la sección «Estrategia» (docs/seo/ESTRATEGIA-ESPECIFICACION.md). Decisión de Enric: proponer, poner el
// objetivo, aprobar, pedir cambios, rechazar y cancelar es solo de administradores. Edición: cambiar un tema y moverlo de
// semana. Lo aprobado lo encarga la pasada de cada día.
import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, seoCycles } from '@/lib/db/schema';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { approveStrategy, CHANGED, editProposal, rejectStrategy, requestChanges, type ChangeRequest, type ProposalEdit } from '@/lib/seo/estrategia/aprobar';
import { resolve } from '@/lib/seo/estrategia/avisos';
import { approvePending, cancelCycle, CycleError, materialize, moveTopic, setTopic } from '@/lib/seo/estrategia/ciclos';
import { StrategyError, type Falta } from '@/lib/seo/estrategia/contrato';
import { saveGoal, type GoalInput } from '@/lib/seo/estrategia/objetivo';
import { proposeStrategy } from '@/lib/seo/estrategia/propuesta';
import { entenderContexto } from '@/lib/seo/paginas/paginas';
import { shortDay } from '@/lib/seo/estrategia/seguimiento-rules';
import { bringForward } from '@/lib/seo/estrategia/adelantar';
import { vuelta } from '@/lib/seo/piloto/piloto';
import { madridToday, syncTasks } from '@/lib/seo/tareas/tareas';

type Ok = { ok: true; message?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const path = (id: string) => `/dashboard/projects/${id}/estrategia`;
const fail = (e: unknown): Ok => ({ ok: false, error: e instanceof CycleError || e instanceof StrategyError ? e.userMessage : publicError(e, 'No se pudo completar la acción') });

async function ownProject(tenantId: string, projectId: string): Promise<boolean> {
  if (!UUID.test(projectId)) return false;
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  return Boolean(p);
}

export async function cancelCycleAction(projectId: string, cycleId: string, reason: string): Promise<Ok> {
  try {
    const user = await requirePermission('seo');
    if (!(await ownProject(user.tenantId, projectId)) || !UUID.test(cycleId)) return { ok: false, error: 'Estrategia no encontrada' };
    const why = String(reason ?? '').trim();
    if (why.length < 3) return { ok: false, error: 'Escribe por qué se cancela (queda en el historial).' };
    await cancelCycle(user.tenantId, projectId, cycleId, why);
    revalidatePath(path(projectId));
    return { ok: true, message: 'Estrategia cancelada: lo pendiente se ha saltado; lo ya encargado sigue su curso.' };
  } catch (e) {
    return fail(e);
  }
}

// --- Propuesta de estrategia (26 dic 2026) ---------------------------------------------------------------------------------

/** `falta`: lo que hay que poner antes, para enlazar a donde se pone. */
type No = { ok: false; error: string; falta?: Falta };
type Res = { ok: true; message: string; /** Lo que no ha salido del todo: se enseña en tono de aviso. */ aviso?: string } | No;
const refresh = (id: string) => {
  revalidatePath(path(id), 'layout');
  revalidatePath('/dashboard/seo', 'layout');
};
/** Quien decide manda la versión que tiene delante (`ProposalView.updatedAt`). Sin ella no se decide nada. */
const stale: No = { ok: false, error: CHANGED };
const badProposal: No = { ok: false, error: 'Propuesta no encontrada' };
const oops = (e: unknown): No => ({ ...(fail(e) as No), ...(e instanceof StrategyError && e.falta ? { falta: e.falta } : {}) });

export async function proposeStrategyAction(projectId: string): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    // Lo que se contó del proyecto se lee antes; si la IA falla, se propone igual y se dice.
    const { fallo } = await entenderContexto(user.tenantId, projectId);
    await proposeStrategy(user.tenantId, projectId, user.name || user.email);
    refresh(projectId);
    return { ok: true, message: 'Propuesta lista. No se encarga nada hasta que la apruebes.', ...(fallo ? { aviso: 'Brain no ha podido leer el contexto del proyecto: esta propuesta no lo tiene en cuenta.' } : {}) };
  } catch (e) {
    return oops(e);
  }
}

export async function saveGoalAction(projectId: string, input: GoalInput): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    if (!input || typeof input !== 'object' || (input.objectiveId && !UUID.test(String(input.objectiveId)))) return { ok: false, error: 'Objetivo no válido' };
    const g = await saveGoal(user.tenantId, projectId, input, user.name || user.email, user.id);
    refresh(projectId);
    return { ok: true, message: `${g.provisional ? 'Objetivo provisional guardado. Confírmalo con el cliente.' : 'Objetivo guardado.'}${g.inCourse ? ' Vale ya para la estrategia en marcha.' : ''}` };
  } catch (e) {
    return oops(e);
  }
}

/** Lo de las dos próximas semanas se encarga ya; si algo falla, la pasada de mañana lo reintenta. */
async function startWork(tenantId: string, projectId: string, by: string): Promise<{ text: string; aviso?: string }> {
  const m = await materialize(tenantId, projectId, by).catch((e) => {
    console.error('[seo] estrategia: encargar al aprobar', projectId, e instanceof Error ? e.message : e);
    return null;
  });
  // Sus tareas salen ya, sin esperar a la pasada de cada media hora.
  await syncTasks(tenantId, projectId).catch((e) => console.error('[seo] estrategia: crear tareas', projectId, e instanceof Error ? e.message : e));
  refresh(projectId);
  if (!m || m.errores.length) return { text: '', aviso: 'Algún trabajo no se ha podido encargar todavía: se reintenta mañana.' };
  return { text: m.encargados ? ` ${m.encargados} ${m.encargados === 1 ? 'trabajo encargado' : 'trabajos encargados'} ya.` : ' Los trabajos se encargan solos dos semanas antes.' };
}

/** Estrategia antigua, sin propuesta: aprueba de una vez los trabajos que esperan (`ActiveStrategy.pendingApproval`). */
export async function approvePendingAction(projectId: string, cycleId: string): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!UUID.test(cycleId) || !(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Estrategia no encontrada' };
    const by = user.name || user.email;
    const n = await approvePending(user.tenantId, projectId, cycleId, by);
    await resolve(user.tenantId, projectId, `sin_aprobar:${cycleId}`);
    const w = await startWork(user.tenantId, projectId, by);
    return { ok: true, message: `${n === 1 ? 'Un trabajo aprobado' : `${n} trabajos aprobados`}.${w.text}`, aviso: w.aviso };
  } catch (e) {
    return oops(e);
  }
}

export async function approveStrategyAction(projectId: string, proposalId: string, seen: string): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!UUID.test(proposalId) || !(await ownProject(user.tenantId, projectId))) return badProposal;
    if (typeof seen !== 'string') return stale;
    const by = user.name || user.email;
    const r = await approveStrategy(user.tenantId, projectId, proposalId, by, new Date(), seen);
    if (!r.cycleId) {
      refresh(projectId);
      return { ok: true, message: 'Aprobada. Empezará sola cuando acabe la estrategia actual.' };
    }
    // Ya hay una en marcha: el aviso de que no la había se quita ahora, sin esperar a la pasada de mañana.
    await resolve(user.tenantId, projectId, 'relevo:parada').catch((e) => console.error('[seo] estrategia: cerrar aviso', projectId, e instanceof Error ? e.message : e));
    const w = await startWork(user.tenantId, projectId, by);
    const [c] = await db.select({ startsOn: seoCycles.startsOn }).from(seoCycles).where(and(eq(seoCycles.id, r.cycleId), eq(seoCycles.tenantId, user.tenantId))).limit(1);
    return { ok: true, message: `${c && c.startsOn > madridToday() ? `Estrategia aprobada. Empieza el ${shortDay(c.startsOn)}.` : 'Estrategia en marcha.'}${w.text}`, aviso: w.aviso };
  } catch (e) {
    return oops(e);
  }
}

/**
 * Pedir cambios antes de aprobar. `bets` y `topics` son las claves (`bet.key`, `topic.key`) de lo que se quita; `note`, opcional.
 * `aplicado: true`: se ha rehecho sin eso y hay una propuesta NUEVA lista para decidir (`proposalId`). `aplicado: false`: solo se ha
 * guardado la nota y la propuesta sigue igual.
 */
export async function requestChangesAction(projectId: string, proposalId: string, input: ChangeRequest, seen: string): Promise<{ ok: true; message: string; aplicado: boolean; proposalId: string } | No> {
  try {
    const user = await requirePermission('seo');
    if (!UUID.test(proposalId) || !(await ownProject(user.tenantId, projectId))) return badProposal;
    if (typeof seen !== 'string') return stale;
    if (!input || !Array.isArray(input.bets) || !Array.isArray(input.topics)) return { ok: false, error: 'Elige qué quitar o escribe una nota.' };
    const r = await requestChanges(user.tenantId, projectId, proposalId, user.name || user.email, { bets: input.bets.slice(0, 10).map(String), topics: input.topics.slice(0, 100).map(String), note: input.note ? String(input.note) : null }, seen);
    refresh(projectId);
    return { ok: true, aplicado: r.removed.length > 0, proposalId: r.id, message: r.removed.length ? `Aplicado. Propuesta rehecha sin ${r.removed.join(', ')}.` : 'Nota guardada. No se ha cambiado nada en la propuesta.' };
  } catch (e) {
    return oops(e);
  }
}

export async function rejectStrategyAction(projectId: string, proposalId: string, reason: string): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!UUID.test(proposalId) || !(await ownProject(user.tenantId, projectId))) return badProposal;
    await rejectStrategy(user.tenantId, projectId, proposalId, user.name || user.email, String(reason ?? ''));
    refresh(projectId);
    return { ok: true, message: 'Rechazada. El motivo queda en el historial.' };
  } catch (e) {
    return oops(e);
  }
}

/** Quitar una apuesta o un tema, o cambiar un tema, antes de aprobar. */
export async function editProposalAction(projectId: string, proposalId: string, edit: ProposalEdit, seen: string): Promise<Res> {
  try {
    const user = await requirePermission('seo');
    if (!UUID.test(proposalId) || !(await ownProject(user.tenantId, projectId))) return badProposal;
    if (typeof seen !== 'string') return stale;
    if (!edit || !['quitar_apuesta', 'quitar_tema', 'cambiar_tema'].includes(edit.type)) return { ok: false, error: 'Cambio no válido' };
    const clean = edit.type === 'cambiar_tema' ? { ...edit, title: String(edit.title ?? ''), keyword: edit.keyword ? String(edit.keyword) : null } : edit;
    await editProposal(user.tenantId, projectId, proposalId, clean, user.name || user.email, seen);
    refresh(projectId);
    return { ok: true, message: edit.type === 'cambiar_tema' ? 'Tema cambiado.' : 'Quitado. Las horas se han repartido otra vez.' };
  } catch (e) {
    return oops(e);
  }
}

export async function setTopicAction(projectId: string, slotId: string, topic: { title: string; keyword: string | null }, reason: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(slotId) || !(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Trabajo no encontrado' };
    await setTopic(user.tenantId, projectId, slotId, { title: String(topic?.title ?? ''), keyword: topic?.keyword ? String(topic.keyword) : null }, user.name || user.email, String(reason ?? ''));
    refresh(projectId);
    return { ok: true, message: 'Tema cambiado. Queda en el historial.' };
  } catch (e) {
    return oops(e);
  }
}

export async function moveTopicAction(projectId: string, slotId: string, week: string): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(slotId) || !(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Trabajo no encontrado' };
    await moveTopic(user.tenantId, projectId, slotId, String(week ?? ''), user.name || user.email);
    refresh(projectId);
    return { ok: true, message: 'Movido de semana.' };
  } catch (e) {
    return oops(e);
  }
}

/** «Hacer ahora»: quien ejecuta coge antes trabajos aprobados de la estrategia. */
export async function bringForwardAction(projectId: string, slotIds: string[]): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    if (!Array.isArray(slotIds) || !slotIds.length || slotIds.length > 50 || !slotIds.every((x) => typeof x === 'string' && UUID.test(x)) || !(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Trabajo no encontrado' };
    const r = await bringForward(user.tenantId, projectId, slotIds, user.name || user.email);
    // Con el piloto encendido, se pone ya con lo recién cogido: si no, su nota seguiría diciendo que no le queda nada.
    const piloto = r.ready ? await vuelta(user.tenantId, projectId).catch((e) => { console.error('[seo] piloto:', e instanceof Error ? e.message : e); return null; }) : null;
    refresh(projectId);
    const parts = [
      r.ready ? `${r.ready === 1 ? 'Una tarea' : `${r.ready} tareas`} más en «Pendiente».` : '',
      piloto && 'pedida' in piloto ? 'El piloto ya prepara una.' : '',
      r.preparing ? `Brain ${r.preparing === 1 ? 'lo prepara: la tarea sale' : `prepara ${r.preparing} trabajos: las tareas salen`} en «Pendiente» en unos minutos.` : '',
      r.waiting ? `${r.waiting === 1 ? 'Un trabajo espera' : `${r.waiting} trabajos esperan`} a que se compruebe otra tarea de la misma página.` : ''
    ].filter(Boolean);
    const aviso = [r.failed ? `${r.failed === 1 ? 'Un trabajo no se ha' : `${r.failed} trabajos no se han`} podido encargar en ClickUp. Prueba otra vez.` : '', ...r.skipped.map((x) => `${x}.`)].filter(Boolean).join(' ');
    return { ok: true, message: parts.join(' ') || 'Nada que añadir.', ...(aviso ? { aviso } : {}) };
  } catch (e) {
    return oops(e);
  }
}
