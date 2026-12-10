'use server';

// Agencia autónoma, fase 3 (11 dic 2026): acciones de Equipo → Agentes de IA → Aprendizaje. Todas de administración
// (diseño §6.1): decidir, editar, bloquear y volver a versiones de reglas, procedimientos y recuerdos; buscar en
// conversaciones (solo texto). Activar SIEMPRE lo hace una persona con su id (human_approved), nunca el sistema.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { approveSkill, createManualSkill, editSkill, lockSkill, rejectSkill, rollbackSkill, setSkillStatus, SkillError, skillVersions } from '@/lib/agentes/learning/skills';
import { activateMemory, createManualMemory, editMemory, MemoryError, memoryVersions, retireMemory, rollbackMemory, searchConversations, type ConversationHit } from '@/lib/agentes/learning/memory';

const PATH = '/dashboard/agentes/aprendizaje';
type Res = { ok: true; message?: string } | { ok: false; error: string };

const id = z.string().uuid();
const skillInput = z.object({
  kind: z.enum(['regla', 'procedimiento']),
  title: z.string().max(200),
  body: z.string().max(8000),
  scopeType: z.enum(['global', 'agente', 'herramienta', 'entregable']),
  scopeValue: z.string().max(80).nullable().optional()
});
const memoryInput = z.object({ text: z.string().max(2000), scopeType: z.enum(['agencia', 'agente', 'persona']), scopeValue: z.string().max(80).nullable().optional() });

/** Mensajes de validación propios (claros) pasan tal cual; el resto, genérico (detalle a los logs). */
const fail = (e: unknown, fallback: string): Res => ({ ok: false, error: e instanceof SkillError || e instanceof MemoryError ? e.message : publicError(e, fallback) });
const who = (u: { id: number; name: string | null; email: string }) => ({ id: u.id, name: u.name || u.email });

async function run(fn: (person: { id: number; name: string }, tenantId: string) => Promise<string>, fallback: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const message = await fn(who(user), user.tenantId);
    revalidatePath(PATH);
    return { ok: true, message };
  } catch (e) {
    return fail(e, fallback);
  }
}

// --- Reglas y procedimientos -----------------------------------------------------------------------------------------

export async function createSkillAction(input: unknown): Promise<Res> {
  await requirePermission('admin');
  const p = skillInput.safeParse(input);
  if (!p.success) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await createManualSkill(t, p.data, by);
    return p.data.kind === 'regla' ? 'Regla creada y activa.' : 'Procedimiento creado y activo.';
  }, 'No se pudo crear');
}

export async function approveSkillAction(skillId: string): Promise<Res> {
  await requirePermission('admin');
  if (!id.safeParse(skillId).success) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await approveSkill(t, skillId, by);
    return 'Aprobada: los agentes ya la usan.';
  }, 'No se pudo aprobar');
}

export async function rejectSkillAction(skillId: string, reason: string | null): Promise<Res> {
  await requirePermission('admin');
  if (!id.safeParse(skillId).success) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await rejectSkill(t, skillId, by, typeof reason === 'string' ? reason.slice(0, 1000) : null);
    return 'Rechazada.';
  }, 'No se pudo rechazar');
}

export async function setSkillStatusAction(skillId: string, status: 'activa' | 'archivada'): Promise<Res> {
  await requirePermission('admin');
  if (!id.safeParse(skillId).success || !['activa', 'archivada'].includes(status)) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await setSkillStatus(t, skillId, status, by);
    return status === 'activa' ? 'Restaurada: los agentes vuelven a usarla.' : 'Desactivada: los agentes dejan de usarla.';
  }, 'No se pudo cambiar');
}

export async function editSkillAction(skillId: string, input: unknown, reason: string | null): Promise<Res> {
  await requirePermission('admin');
  const p = skillInput.omit({ kind: true }).safeParse(input);
  if (!id.safeParse(skillId).success || !p.success) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await editSkill(t, skillId, p.data, by, typeof reason === 'string' ? reason.slice(0, 1000) : null);
    return 'Guardada (versión nueva).';
  }, 'No se pudo guardar');
}

export async function rollbackSkillAction(skillId: string, version: number): Promise<Res> {
  await requirePermission('admin');
  if (!id.safeParse(skillId).success || !Number.isInteger(version) || version < 1) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await rollbackSkill(t, skillId, version, by);
    return `Vuelta a la versión ${version} (queda como versión nueva).`;
  }, 'No se pudo volver a esa versión');
}

export async function lockSkillAction(skillId: string, locked: boolean): Promise<Res> {
  await requirePermission('admin');
  if (!id.safeParse(skillId).success) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await lockSkill(t, skillId, Boolean(locked), by);
    return locked ? 'Bloqueada: el curador no la tocará.' : 'Desbloqueada.';
  }, 'No se pudo cambiar');
}

// --- Memoria --------------------------------------------------------------------------------------------------------

export async function createMemoryAction(input: unknown): Promise<Res> {
  await requirePermission('admin');
  const p = memoryInput.safeParse(input);
  if (!p.success) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await createManualMemory(t, p.data, by);
    return 'Recuerdo creado y activo.';
  }, 'No se pudo crear');
}

export async function activateMemoryAction(memoryId: string): Promise<Res> {
  await requirePermission('admin');
  if (!id.safeParse(memoryId).success) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await activateMemory(t, memoryId, by);
    return 'Activado: los agentes ya lo tienen en cuenta.';
  }, 'No se pudo activar');
}

export async function retireMemoryAction(memoryId: string, reason: string | null): Promise<Res> {
  await requirePermission('admin');
  if (!id.safeParse(memoryId).success) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await retireMemory(t, memoryId, by, typeof reason === 'string' ? reason.slice(0, 1000) : null);
    return 'Retirado.';
  }, 'No se pudo retirar');
}

export async function editMemoryAction(memoryId: string, input: unknown, reason: string | null): Promise<Res> {
  await requirePermission('admin');
  const p = memoryInput.safeParse(input);
  if (!id.safeParse(memoryId).success || !p.success) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await editMemory(t, memoryId, p.data, by, typeof reason === 'string' ? reason.slice(0, 1000) : null);
    return 'Guardado (versión nueva).';
  }, 'No se pudo guardar');
}

export async function rollbackMemoryAction(memoryId: string, version: number): Promise<Res> {
  await requirePermission('admin');
  if (!id.safeParse(memoryId).success || !Number.isInteger(version) || version < 1) return { ok: false, error: 'Datos no válidos' };
  return run(async (by, t) => {
    await rollbackMemory(t, memoryId, version, by);
    return `Vuelta a la versión ${version} (queda como versión nueva).`;
  }, 'No se pudo volver a esa versión');
}

// --- Búsqueda en conversaciones (admin, solo texto) -------------------------------------------------------------------

export async function searchConversationsAction(query: string): Promise<{ ok: true; hits: (Omit<ConversationHit, 'at'> & { at: string })[] } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('admin');
    const hits = await searchConversations(user.tenantId, String(query ?? '').slice(0, 200), { limit: 20 });
    return { ok: true, hits: hits.map((h) => ({ ...h, at: h.at.toISOString() })) };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo buscar') };
  }
}

// --- Historial de versiones (solo lectura, admin) ---------------------------------------------------------------------

export type VersionRow = { version: number; title: string; body: string; status: string; changedBy: string; reason: string | null; at: string };

export async function versionsAction(kind: 'skill' | 'memory', itemId: string): Promise<{ ok: true; versions: VersionRow[] } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('admin');
    if (!id.safeParse(itemId).success || !['skill', 'memory'].includes(kind)) return { ok: false, error: 'Datos no válidos' };
    if (kind === 'skill') {
      const rows = await skillVersions(user.tenantId, itemId);
      return { ok: true, versions: rows.map((v) => ({ version: v.version, title: v.title, body: v.body, status: v.status, changedBy: v.changedBy, reason: v.reason, at: v.createdAt.toISOString() })) };
    }
    const rows = await memoryVersions(user.tenantId, itemId);
    return { ok: true, versions: rows.map((v) => ({ version: v.version, title: '', body: v.text, status: v.status, changedBy: v.changedBy, reason: v.reason, at: v.createdAt.toISOString() })) };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo cargar el historial') };
  }
}
