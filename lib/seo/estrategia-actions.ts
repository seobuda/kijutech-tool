'use server';

// SEO · acciones de la sección «Estrategia» (docs/seo/ESTRATEGIA-ESPECIFICACION.md). Decisión de Enric: proponer, poner el
// objetivo, aprobar, pedir cambios, rechazar y cancelar es solo de administradores. Edición: cambiar un tema, moverlo de semana
// y «Encargar ahora» (la pasada de cada día, a mano).
import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { approveStrategy, editProposal, rejectStrategy, requestChanges, type ProposalEdit } from '@/lib/seo/estrategia/aprobar';
import { approveMonth, cancelCycle, createCycle, CycleError, materialize, moveTopic, setTopic } from '@/lib/seo/estrategia/ciclos';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { saveGoal, type GoalInput } from '@/lib/seo/estrategia/objetivo';
import { proposeStrategy } from '@/lib/seo/estrategia/propuesta';

type Ok = { ok: true; message?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const path = (id: string) => `/dashboard/projects/${id}/estrategia`;
const fail = (e: unknown): Ok => ({ ok: false, error: e instanceof CycleError || e instanceof StrategyError ? e.userMessage : publicError(e, 'No se pudo completar la acción') });

async function ownProject(tenantId: string, projectId: string): Promise<boolean> {
  if (!UUID.test(projectId)) return false;
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  return Boolean(p);
}

export async function createCycleAction(projectId: string, input: { name: string; months: number; startsOn: string; reservePct: number; thesis: string; lines: { playbook: string; params: Record<string, unknown> }[] }): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    const lines = Array.isArray(input?.lines) ? input.lines.slice(0, 5).map((l) => ({ playbook: String(l?.playbook ?? ''), params: l?.params && typeof l.params === 'object' ? l.params : {} })) : [];
    await createCycle(user.tenantId, projectId, { name: String(input?.name ?? ''), months: Number(input?.months ?? 3), startsOn: String(input?.startsOn ?? ''), reservePct: Number(input?.reservePct ?? 30), thesis: String(input?.thesis ?? ''), lines }, user.name || user.email);
    revalidatePath(path(projectId));
    return { ok: true, message: 'Estrategia activa. Cada trabajo aprobado se encarga solo, dos semanas antes.' };
  } catch (e) {
    return fail(e);
  }
}

export async function approveMonthAction(projectId: string, month: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    const n = await approveMonth(user.tenantId, projectId, String(month), user.name || user.email);
    const r = await materialize(user.tenantId, projectId, user.name || user.email);
    revalidatePath(path(projectId));
    return { ok: true, message: `${n} tarea(s) aprobada(s). ${r.encargados ? `${r.encargados} encargada(s) ya (las de las próximas 2 semanas).` : 'Se encargan solas cuando falten 2 semanas.'}${r.errores.length ? ` ${r.errores.length} con error: ${r.errores[0]}` : ''}` };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelCycleAction(projectId: string, cycleId: string, reason: string): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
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

export async function materializeNowAction(projectId: string): Promise<Ok> {
  try {
    const user = await requirePermission('edit');
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    const r = await materialize(user.tenantId, projectId, user.name || user.email);
    revalidatePath(path(projectId));
    return { ok: true, message: `${r.encargados} encargada(s), ${r.hechos} hecha(s), ${r.saltados} saltada(s).${r.errores.length ? ` Errores: ${r.errores.slice(0, 2).join(' · ')}` : ''}` };
  } catch (e) {
    return fail(e);
  }
}

// --- Propuesta de estrategia (26 dic 2026) ---------------------------------------------------------------------------------

type Res = { ok: true; message: string } | { ok: false; error: string };
const refresh = (id: string) => {
  revalidatePath(path(id), 'layout');
  revalidatePath('/dashboard/seo', 'layout');
};
const badProposal: Res = { ok: false, error: 'Propuesta no encontrada' };
const oops = (e: unknown): Res => fail(e) as Extract<Ok, { ok: false }>;

export async function proposeStrategyAction(projectId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    await proposeStrategy(user.tenantId, projectId, user.name || user.email);
    refresh(projectId);
    return { ok: true, message: 'Propuesta lista. No se encarga nada hasta que la apruebes.' };
  } catch (e) {
    return oops(e);
  }
}

export async function saveGoalAction(projectId: string, input: GoalInput): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!(await ownProject(user.tenantId, projectId))) return { ok: false, error: 'Proyecto no encontrado' };
    if (!input || typeof input !== 'object' || (input.objectiveId && !UUID.test(String(input.objectiveId)))) return { ok: false, error: 'Objetivo no válido' };
    const g = await saveGoal(user.tenantId, projectId, input, user.name || user.email, user.id);
    refresh(projectId);
    return { ok: true, message: g.provisional ? 'Objetivo provisional guardado. Confírmalo con el cliente.' : 'Objetivo guardado.' };
  } catch (e) {
    return oops(e);
  }
}

export async function approveStrategyAction(projectId: string, proposalId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!UUID.test(proposalId) || !(await ownProject(user.tenantId, projectId))) return badProposal;
    const by = user.name || user.email;
    const r = await approveStrategy(user.tenantId, projectId, proposalId, by);
    if (!r.cycleId) {
      refresh(projectId);
      return { ok: true, message: 'Aprobada. Empezará sola cuando acabe la estrategia actual.' };
    }
    // Lo de las dos primeras semanas se encarga ya; si algo falla, la pasada de mañana lo reintenta.
    const m = await materialize(user.tenantId, projectId, by).catch((e) => {
      console.error('[seo] estrategia: encargar al aprobar', projectId, e instanceof Error ? e.message : e);
      return null;
    });
    refresh(projectId);
    const failed = !m || m.errores.length > 0;
    return { ok: true, message: `Estrategia en marcha. ${failed ? 'Algún trabajo no se ha podido encargar todavía: se reintenta mañana.' : m.encargados ? `${m.encargados} ${m.encargados === 1 ? 'trabajo encargado' : 'trabajos encargados'} ya.` : 'Los trabajos se encargan solos dos semanas antes.'}` };
  } catch (e) {
    return oops(e);
  }
}

export async function requestChangesAction(projectId: string, proposalId: string, reason: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!UUID.test(proposalId) || !(await ownProject(user.tenantId, projectId))) return badProposal;
    const r = await requestChanges(user.tenantId, projectId, proposalId, user.name || user.email, String(reason ?? ''));
    refresh(projectId);
    const done = r.applied.length ? `Rehecha sin ${r.applied.join(', ')}.` : '';
    return { ok: true, message: r.pending ? `${done || 'Apuntado, pero la propuesta no ha cambiado.'} Brain solo sabe quitar apuestas y temas: el resto cámbialo a mano.` : done };
  } catch (e) {
    return oops(e);
  }
}

export async function rejectStrategyAction(projectId: string, proposalId: string, reason: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!UUID.test(proposalId) || !(await ownProject(user.tenantId, projectId))) return badProposal;
    await rejectStrategy(user.tenantId, projectId, proposalId, user.name || user.email, String(reason ?? ''));
    refresh(projectId);
    return { ok: true, message: 'Rechazada. El motivo queda en el historial.' };
  } catch (e) {
    return oops(e);
  }
}

/** Quitar una apuesta o un tema, o cambiar un tema, antes de aprobar. */
export async function editProposalAction(projectId: string, proposalId: string, edit: ProposalEdit): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!UUID.test(proposalId) || !(await ownProject(user.tenantId, projectId))) return badProposal;
    if (!edit || !['quitar_apuesta', 'quitar_tema', 'cambiar_tema'].includes(edit.type)) return { ok: false, error: 'Cambio no válido' };
    const clean = edit.type === 'cambiar_tema' ? { ...edit, title: String(edit.title ?? ''), keyword: edit.keyword ? String(edit.keyword) : null } : edit;
    await editProposal(user.tenantId, projectId, proposalId, clean, user.name || user.email);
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
