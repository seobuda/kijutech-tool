'use server';

// Cabina del piloto (M1 del modelo operativo, 13 dic 2026): verificar lo ejecutado (piloto de esa familia o
// administración) y, solo administración, quién pilota cada familia y cada cuánto sale una tarjeta trampa.
import { and, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { opsCardVerifications } from '@/lib/db/schema';
import { getTenantRoleNames, requirePermission, roleAllows } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { PILOT_FAMILIES, type PilotFamily } from '@/lib/core/capabilities';
import { canDecideFamily, getPilots, savePilots, saveTrapEvery, submitVerification, VERIFY_CATEGORIES } from '@/lib/operaciones/cabina';

type Res = { ok: true; message?: string } | { ok: false; error: string };

const verifySchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['todo_bien', 'algo_mal', 'deshecha', 'no_puedo']),
  fixMode: z.enum(['ia', 'yo']).nullable().optional(),
  category: z.enum(Object.keys(VERIFY_CATEGORIES) as [keyof typeof VERIFY_CATEGORIES, ...(keyof typeof VERIFY_CATEGORIES)[]]).nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
  minutes: z.number().int().min(0).max(600).nullable().optional()
});

export async function submitVerificationAction(input: unknown): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    const p = verifySchema.safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    const [row] = await db.select({ family: opsCardVerifications.family }).from(opsCardVerifications).where(and(eq(opsCardVerifications.id, p.data.id), eq(opsCardVerifications.tenantId, user.tenantId))).limit(1);
    if (!row) return { ok: false, error: 'Esa verificación no existe.' };
    const isAdmin = roleAllows(await getTenantRoleNames(user.id), 'admin');
    if (!canDecideFamily({ userId: user.id, isAdmin }, await getPilots(user.tenantId), row.family as PilotFamily)) return { ok: false, error: 'Esta verificación es de otra familia de trabajo.' };
    const r = await submitVerification(user.tenantId, { userId: user.id, name: user.name || user.email }, p.data.id, p.data);
    revalidatePath('/dashboard/cabina');
    revalidatePath('/dashboard/para-ti');
    return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar la verificación') };
  }
}

const slot = z.object({ titular: z.number().int().positive().nullable(), suplente: z.number().int().positive().nullable() });
const pilotsSchema = z.object(Object.fromEntries(PILOT_FAMILIES.map((f) => [f, slot])) as Record<PilotFamily, typeof slot>);

export async function savePilotsAction(input: unknown): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const p = pilotsSchema.safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    // El piloto de I+D IA aplica cambios de prompts que valen para todas las cuentas: lo nombra solo un super_admin.
    const before = await getPilots(user.tenantId);
    const iaChanged = before.ia.titular !== p.data.ia.titular || before.ia.suplente !== p.data.ia.suplente;
    if (iaChanged && !roleAllows(await getTenantRoleNames(user.id), 'users')) return { ok: false, error: 'El piloto de I+D IA lo nombra un super_admin.' };
    await savePilots(user.tenantId, p.data);
    revalidatePath('/dashboard/cabina');
    return { ok: true, message: 'Pilotos guardados.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudieron guardar los pilotos') };
  }
}

export async function saveTrapEveryAction(every: unknown): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const p = z.number().int().min(0).max(500).safeParse(every);
    if (!p.success) return { ok: false, error: 'Pon un número entre 0 y 500.' };
    await saveTrapEvery(user.tenantId, p.data);
    revalidatePath('/dashboard/cabina');
    return { ok: true, message: p.data === 0 ? 'Tarjetas trampa apagadas.' : `Una tarjeta trampa cada ~${p.data} decisiones.` };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar') };
  }
}
