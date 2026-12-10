'use server';

// Agencia autónoma, fase 4 (11 dic 2026): acciones de Equipo → Agentes de IA → Objetivos (diseño §6.1 y «Auditoría» M3).
//   - admin: crear y editar objetivos y órdenes, pausar, cancelar, desbloquear o cancelar tarjetas.
//   - SOLO el dueño (quien lleva las operaciones): activar o reanudar un objetivo, activar una orden y marcar un proyecto
//     como propio (es lo que deja a los agentes trabajar sobre su web).
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { PermissionError, requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { activateGoal, cancelGoal, createGoal, createProgram, editGoal, GoalError, openGoalsForProject, pauseGoal, setProgramStatus } from '@/lib/agentes/goals/store';
import { BoardError, cancelCard, getCard, unblockCard } from '@/lib/agentes/goals/board';
import { OWNER_ONLY_MESSAGE, userIsOwner } from '@/lib/agentes/goals/owner';
import { setProjectOwn } from '@/lib/projects/own';

const PATH = '/dashboard/agentes/objetivos';
type Res = { ok: true; message?: string; id?: string } | { ok: false; error: string };

const uuid = z.string().uuid();
const metric = z.object({ key: z.string().min(3).max(60), op: z.enum(['>=', '<=']), target: z.number().finite() }).nullable();
const goalInput = z.object({
  title: z.string().max(200),
  objective: z.string().max(4000),
  template: z.string().max(40).nullable(),
  projectId: uuid.nullable(),
  metric,
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  period: z.enum(['dia', 'semana', 'mes']),
  periodMaxTurns: z.number().int().min(1).max(500).nullable(),
  periodMaxUsd: z.number().min(0.1).max(1000).nullable(),
  maxTurns: z.number().int().min(1).max(5000).nullable(),
  maxUsd: z.number().min(0.1).max(10000).nullable()
});
const editInput = z.object({
  title: z.string().max(200),
  objective: z.string().max(4000),
  periodMaxTurns: z.number().int().min(1).max(500),
  periodMaxUsd: z.number().min(0.1).max(1000),
  maxTurns: z.number().int().min(1).max(5000),
  maxUsd: z.number().min(0.1).max(10000)
});
const programInput = z.object({
  title: z.string().max(200),
  instructions: z.string().max(4000),
  projectId: uuid.nullable(),
  period: z.enum(['semana', 'mes']),
  template: z.string().max(40).nullable(),
  objective: z.string().max(4000),
  metric,
  periodMaxTurns: z.number().int().min(1).max(500).nullable(),
  periodMaxUsd: z.number().min(0.1).max(1000).nullable()
});

const fail = (e: unknown, fallback: string): Res => ({ ok: false, error: e instanceof GoalError || e instanceof BoardError ? e.message : publicError(e, fallback) });

/** Además de admin, el dueño. Lanza con un mensaje de permisos si no lo es. */
async function ownerOnly<U extends { id: number; tenantId: string }>(user: U): Promise<U> {
  if (!(await userIsOwner(user))) throw new PermissionError(OWNER_ONLY_MESSAGE);
  return user;
}

// --- Objetivos -------------------------------------------------------------------------------------------------------

export async function createGoalAction(input: unknown): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const p = goalInput.safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    const g = await createGoal(user.tenantId, p.data, { id: user.id });
    revalidatePath(PATH);
    return { ok: true, id: g.id, message: 'Objetivo creado como «propuesto». Quien lleva las operaciones lo activa.' };
  } catch (e) {
    return fail(e, 'No se pudo crear el objetivo');
  }
}

export async function activateGoalAction(goalId: string): Promise<Res> {
  try {
    const user = await ownerOnly(await requirePermission('admin'));
    if (!uuid.safeParse(goalId).success) return { ok: false, error: 'Datos no válidos' };
    await activateGoal(user.tenantId, goalId, { id: user.id });
    revalidatePath(PATH);
    return { ok: true, message: 'Activado: el primer turno llega en la siguiente pasada (como mucho 15 min) si el interruptor está encendido.' };
  } catch (e) {
    return fail(e, 'No se pudo activar');
  }
}

export async function pauseGoalAction(goalId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!uuid.safeParse(goalId).success) return { ok: false, error: 'Datos no válidos' };
    if (!(await pauseGoal(user.tenantId, goalId))) return { ok: false, error: 'Este objetivo no se puede pausar en su estado actual.' };
    revalidatePath(PATH);
    return { ok: true, message: 'En pausa: no correrá ningún turno hasta que se reanude.' };
  } catch (e) {
    return fail(e, 'No se pudo pausar');
  }
}

export async function cancelGoalAction(goalId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!uuid.safeParse(goalId).success) return { ok: false, error: 'Datos no válidos' };
    if (!(await cancelGoal(user.tenantId, goalId, user.name || user.email))) return { ok: false, error: 'Este objetivo ya estaba cerrado.' };
    revalidatePath(PATH);
    return { ok: true, message: 'Cancelado. Las tareas ya creadas en ClickUp siguen allí.' };
  } catch (e) {
    return fail(e, 'No se pudo cancelar');
  }
}

export async function editGoalAction(goalId: string, input: unknown): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const p = editInput.safeParse(input);
    if (!uuid.safeParse(goalId).success || !p.success) return { ok: false, error: 'Datos no válidos' };
    if (!(await editGoal(user.tenantId, goalId, p.data))) return { ok: false, error: 'Solo se puede editar un objetivo propuesto, en pausa, bloqueado o sin presupuesto.' };
    revalidatePath(PATH);
    return { ok: true, message: 'Guardado.' };
  } catch (e) {
    return fail(e, 'No se pudo guardar');
  }
}

// --- Órdenes permanentes ---------------------------------------------------------------------------------------------

export async function createProgramAction(input: unknown): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const p = programInput.safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    const row = await createProgram(user.tenantId, p.data, { id: user.id });
    revalidatePath(PATH);
    return { ok: true, id: row.id, message: 'Orden creada en borrador. Quien lleva las operaciones la activa.' };
  } catch (e) {
    return fail(e, 'No se pudo crear la orden');
  }
}

export async function setProgramStatusAction(programId: string, to: 'activo' | 'pausado' | 'retirado'): Promise<Res> {
  try {
    const user = to === 'activo' ? await ownerOnly(await requirePermission('admin')) : await requirePermission('admin');
    if (!uuid.safeParse(programId).success || !['activo', 'pausado', 'retirado'].includes(to)) return { ok: false, error: 'Datos no válidos' };
    if (!(await setProgramStatus(user.tenantId, programId, to, { id: user.id }))) return { ok: false, error: 'La orden no admite ese cambio en su estado actual.' };
    revalidatePath(PATH);
    return { ok: true, message: to === 'activo' ? 'Orden activa: creará el objetivo de cada periodo.' : to === 'pausado' ? 'Orden en pausa.' : 'Orden retirada.' };
  } catch (e) {
    return fail(e, 'No se pudo cambiar la orden');
  }
}

// --- Proyecto propio -------------------------------------------------------------------------------------------------

export async function setProjectOwnAction(projectId: string, own: boolean): Promise<Res> {
  try {
    const user = await ownerOnly(await requirePermission('admin'));
    if (!uuid.safeParse(projectId).success || typeof own !== 'boolean') return { ok: false, error: 'Datos no válidos' };
    if (!(await setProjectOwn(user.tenantId, projectId, own))) return { ok: false, error: 'Proyecto no encontrado' };
    const open = own ? 0 : await openGoalsForProject(user.tenantId, projectId);
    revalidatePath(PATH);
    return { ok: true, message: own ? 'Marcado como proyecto propio.' : `Ya no es propio.${open ? ` Sus ${open} objetivos abiertos se pararán en su próximo turno.` : ''}` };
  } catch (e) {
    return fail(e, 'No se pudo cambiar el proyecto');
  }
}

// --- Tablero ---------------------------------------------------------------------------------------------------------

export async function unblockCardAction(cardId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!uuid.safeParse(cardId).success) return { ok: false, error: 'Datos no válidos' };
    if (!(await getCard(user.tenantId, cardId))) return { ok: false, error: 'Tarjeta no encontrada' };
    if (!(await unblockCard(user.tenantId, cardId, user.name || user.email))) return { ok: false, error: 'La tarjeta no está bloqueada.' };
    revalidatePath(PATH);
    return { ok: true, message: 'Desbloqueada: se reintenta en el siguiente turno.' };
  } catch (e) {
    return fail(e, 'No se pudo desbloquear');
  }
}

export async function cancelCardAction(cardId: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    if (!uuid.safeParse(cardId).success) return { ok: false, error: 'Datos no válidos' };
    if (!(await getCard(user.tenantId, cardId))) return { ok: false, error: 'Tarjeta no encontrada' };
    if (!(await cancelCard(user.tenantId, cardId, user.name || user.email, 'Cancelada a mano'))) return { ok: false, error: 'La tarjeta ya estaba cerrada.' };
    revalidatePath(PATH);
    return { ok: true, message: 'Tarjeta cancelada.' };
  } catch (e) {
    return fail(e, 'No se pudo cancelar la tarjeta');
  }
}
