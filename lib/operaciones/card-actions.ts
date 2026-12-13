'use server';

// Tarjeta de Acción (F1, 13 dic 2026): decidir una tarjeta desde la bandeja (Para ti). Guard: administrador (la bandeja es
// de administración); la fuente aplica además sus propias barreras (reclamo atómico, «ya decidida», etc.). Lo que hace
// cada botón: Aplicar = aprobar en la fuente; Ya lo hice = cerrar sin ejecutar; Descartar = rechazar con motivo común;
// «La explicación no se entiende» = solo apunta el evento.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { CARD_REASONS } from '@/lib/core/capabilities';
import { decideCard } from '@/lib/operaciones/cards';
import { isInboxOwner } from '@/lib/operaciones/inbox-owner';

type Res = { ok: true; message?: string } | { ok: false; error: string };

const schema = z.object({
  sourceKey: z.string().regex(/^[a-z]+\.[a-z_]+$/),
  itemId: z.string().min(1).max(64),
  decision: z.enum(['aplicar', 'hecho', 'descartar', 'confusa']),
  reason: z.enum(Object.keys(CARD_REASONS) as [keyof typeof CARD_REASONS, ...(keyof typeof CARD_REASONS)[]]).nullable().optional(),
  note: z.string().max(1000).nullable().optional(),
  msToDecide: z.number().int().min(0).max(86_400_000).nullable().optional()
});

export async function decideCardAction(input: unknown): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const p = schema.safeParse(input);
    if (!p.success) return { ok: false, error: 'Datos no válidos' };
    const r = await decideCard(user.tenantId, { userId: user.id, name: user.name || user.email, isOwner: await isInboxOwner(user) }, p.data);
    revalidatePath('/dashboard/para-ti');
    return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo decidir') };
  }
}
