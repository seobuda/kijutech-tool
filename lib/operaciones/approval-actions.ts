'use server';

// Agencia autónoma, fase 1: acciones de la pantalla Equipo → Agentes de IA → Aprobaciones. Cada una con su guard.
//  - Reglas: admin; si la fuente puede tener acciones de enviar/gastar/publicar/borrar, solo quien lleva las operaciones (M3).
//  - Decidir: el asignado (por su ficha del equipo enlazada a su usuario) o quien lleva las operaciones; lo comprueba
//    decideAssignment en el servidor.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { db } from '@/lib/db/drizzle';
import { opsTeamProfiles } from '@/lib/db/schema';
import { approvalSource } from '@/lib/core/capabilities';
import { decideAssignment, deletePolicy, getPolicy, parseStages, savePolicy, sourceTouchesHumanClass } from '@/lib/operaciones/approvals';
import { isInboxOwner } from '@/lib/operaciones/inbox-owner';
import { getStructure } from '@/lib/operaciones/structure';
import { logEvent } from '@/lib/operaciones/events';

const PATH = '/dashboard/agentes/aprobaciones';
type Res = { ok: true; message?: string } | { ok: false; error: string };

const policySchema = z.object({
  id: z.string().uuid().nullable().optional(),
  sourceKey: z.string().regex(/^[a-z]+\.[a-z_]+$/),
  scopeKey: z.string().max(120),
  stages: z.array(z.object({ key: z.string().regex(/^\d{1,20}$/), hours: z.number().int().min(1).max(168) })).min(1).max(3),
  defaultAction: z.enum(['escalar', 'descartar', 'hacer', 'esperar']),
  enabled: z.boolean()
});

export async function savePolicyAction(input: unknown): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const p = policySchema.safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    const src = approvalSource(p.data.sourceKey);
    if (!src) return { ok: false, error: 'Esa fuente no existe.' };
    if (sourceTouchesHumanClass(src) && !(await isInboxOwner(user))) return { ok: false, error: 'Las reglas de esta fuente solo las cambia quien lleva las operaciones.' };
    // «Se hace» al vencer es autonomía por plazo: como subir a autónomo, solo quien lleva las operaciones (M3). También
    // para editar una regla que ya lo tenía.
    const prev = p.data.id ? await getPolicy(user.tenantId, p.data.id) : null;
    if ((p.data.defaultAction === 'hacer' || prev?.defaultAction === 'hacer') && !(await isInboxOwner(user))) return { ok: false, error: '«Se hace» al vencer el plazo solo lo puede poner o quitar quien lleva las operaciones.' };
    const members = (await getStructure(user.tenantId)).members;
    const stages = parseStages(
      p.data.stages.map((s) => {
        const m = members.find((x) => x.id === s.key);
        return { type: 'persona', key: s.key, name: m?.username ?? '', hours: s.hours };
      })
    );
    if (stages.length !== p.data.stages.length || stages.some((s) => !members.some((m) => m.id === s.key))) return { ok: false, error: 'Alguna persona ya no está en ClickUp.' };
    const r = await savePolicy(user.tenantId, user.id, { sourceKey: p.data.sourceKey, scopeKey: p.data.scopeKey, stages, defaultAction: p.data.defaultAction, enabled: p.data.enabled }, p.data.id ?? null);
    if (!r.ok) return { ok: false, error: r.error };
    await logEvent(user.tenantId, { actor: { clickupUserId: null, name: user.name || user.email }, type: 'autonomia', payload: { kind: 'aprobacion_regla', what: p.data.id ? 'editada' : 'creada', source: p.data.sourceKey, scope: p.data.scopeKey, via: 'web' } });
    revalidatePath(PATH);
    return { ok: true, message: 'Regla guardada.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar la regla') };
  }
}

export async function deletePolicyAction(id: string): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const v = z.string().uuid().safeParse(id);
    if (!v.success) return { ok: false, error: 'Regla no válida' };
    const pol = await getPolicy(user.tenantId, v.data);
    if (!pol) return { ok: false, error: 'Esa regla ya no existe.' };
    const src = approvalSource(pol.sourceKey);
    if (((src && sourceTouchesHumanClass(src)) || pol.defaultAction === 'hacer') && !(await isInboxOwner(user))) return { ok: false, error: 'Las reglas de esta fuente solo las cambia quien lleva las operaciones.' };
    await deletePolicy(user.tenantId, v.data);
    await logEvent(user.tenantId, { actor: { clickupUserId: null, name: user.name || user.email }, type: 'autonomia', payload: { kind: 'aprobacion_regla', what: 'borrada', source: pol.sourceKey, scope: pol.scopeKey, via: 'web' } });
    revalidatePath(PATH);
    return { ok: true, message: 'Regla borrada. Lo ya asignado sigue su curso.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo borrar la regla') };
  }
}

export async function decideAssignmentAction(id: string, decision: string, note?: string | null): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    const v = z.object({ id: z.string().uuid(), decision: z.enum(['aprobar', 'rechazar', 'escalar']), note: z.string().max(2000).nullable().optional() }).safeParse({ id, decision, note: note ?? null });
    if (!v.success) return { ok: false, error: 'Datos no válidos' };
    const [profile] = await db
      .select({ clickupUserId: opsTeamProfiles.clickupUserId })
      .from(opsTeamProfiles)
      .where(and(eq(opsTeamProfiles.tenantId, user.tenantId), eq(opsTeamProfiles.userId, user.id)))
      .limit(1);
    const r = await decideAssignment(user.tenantId, v.data.id, {
      decision: v.data.decision,
      byName: user.name || user.email,
      via: 'panel',
      note: v.data.note ?? null,
      actor: { clickupUserId: profile?.clickupUserId ?? null, isOwner: await isInboxOwner(user), userId: user.id }
    });
    revalidatePath(PATH);
    return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo decidir') };
  }
}
