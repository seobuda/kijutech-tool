'use server';

// Tarjeta de Acción (F1, 13 dic 2026) y cabina del piloto (M1 del modelo operativo, 13 dic 2026). Decidir una tarjeta:
// administración desde «Para ti» y cada piloto (permiso de editor, asignado a la familia) desde «Mi cabina». La familia,
// la trampa y la segunda verificación las comprueba el servidor (cabina.ts); la fuente aplica además sus barreras.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getTenantRoleNames, requirePermission, roleAllows } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { CARD_REASONS, taskType } from '@/lib/core/capabilities';
import { answerChallenge, cardFor, decideAsPilot, getPilots, canDecideFamily, startChallenge, type ChallengeView } from '@/lib/operaciones/cabina';
import { isInboxOwner } from '@/lib/operaciones/inbox-owner';

type Res = { ok: true; message?: string; trap?: 'aprobada' | 'detectada' } | { ok: false; error: string; needsCheck?: boolean };

const ref = { sourceKey: z.string().regex(/^[a-z]+\.[a-z_]+$/), itemId: z.string().min(1).max(64) };
const schema = z.object({
  ...ref,
  decision: z.enum(['aplicar', 'hecho', 'descartar', 'confusa']),
  reason: z.enum(Object.keys(CARD_REASONS) as [keyof typeof CARD_REASONS, ...(keyof typeof CARD_REASONS)[]]).nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
  msToDecide: z.number().int().min(0).max(86_400_000).nullable().optional(),
  // Huella de la tarjeta tal como la vio la persona (sha256): lo decidido tiene que ser lo que vio.
  seen: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional()
});

async function decider(user: Awaited<ReturnType<typeof requirePermission>>) {
  const roles = await getTenantRoleNames(user.id);
  return { who: { userId: user.id, name: user.name || user.email, isOwner: await isInboxOwner(user), isAdmin: roleAllows(roles, 'admin'), isSuperAdmin: roleAllows(roles, 'users') } };
}

export async function decideCardAction(input: unknown): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    const { who } = await decider(user);
    const p = schema.safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    const { seen, ...decision } = p.data;
    const r = await decideAsPilot(user.tenantId, who, decision, seen);
    revalidatePath('/dashboard/para-ti');
    revalidatePath('/dashboard/cabina');
    return r.ok ? { ok: true, message: r.message, ...(r.trap ? { trap: r.trap } : {}) } : { ok: false, error: r.message, ...(r.needsCheck ? { needsCheck: true } : {}) };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo decidir') };
  }
}

/** Segunda verificación: la pregunta de esta tarjeta para esta persona (o que no hace falta). */
export async function startChallengeAction(input: unknown): Promise<{ ok: true; challenge: ChallengeView } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('edit');
    const { who } = await decider(user);
    const p = z.object(ref).safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    const { entry, all } = await cardFor(user.tenantId, who, p.data.sourceKey, p.data.itemId);
    if (!entry) return { ok: false, error: 'Esta tarjeta ya no está pendiente.' };
    if (!canDecideFamily(who, await getPilots(user.tenantId), entry.family, Boolean(taskType(entry.card.taskType)?.pilotOnly))) return { ok: false, error: 'Esta tarjeta es de otra familia de trabajo.' };
    return { ok: true, challenge: await startChallenge(user.tenantId, user.id, entry, all) };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo preparar la pregunta') };
  }
}

/** Responde la pregunta (solo cuenta el primer intento). */
export async function answerChallengeAction(input: unknown): Promise<{ ok: true; right: boolean; correct: string | null; message: string } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('edit');
    const { who } = await decider(user);
    const p = z.object({ ...ref, challengeId: z.string().uuid(), choice: z.number().int().min(0).max(2) }).safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    const { entry } = await cardFor(user.tenantId, who, p.data.sourceKey, p.data.itemId);
    const r = await answerChallenge(user.tenantId, user.id, p.data.challengeId, p.data.choice, entry);
    return { ok: true, right: r.ok, correct: r.ok ? null : r.correct, message: r.message };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo comprobar la respuesta') };
  }
}
