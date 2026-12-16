'use server';

// «Completar fichas desde internet» en bloque (pantalla Clientes, 16 dic 2026). Todo es de administración: lanzar gasta
// IA y búsquedas, y lo que entra en las fichas lo leen después los agentes. Leer el estado no gasta (solo la base).
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { BATCH_MAX_CLIENTS, BATCH_MAX_USD, BATCH_MIN_USD } from '@/lib/operaciones/client-batch-rules';
import { cancelBatch, getBatchCandidates, getBatchView, retryBatch, startBatch, type BatchCandidate, type BatchView } from '@/lib/operaciones/client-batch';
import { applyBatchServices, clickupEvidence, type ClickupEvidence } from '@/lib/operaciones/client-batch-services';

type Res<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** El último lote y, si se pide, las fichas candidatas. Solo lee la base. */
export async function getFichasBatchAction(withCandidates = false): Promise<Res<{ batch: BatchView | null; candidates: BatchCandidate[] | null }>> {
  try {
    const user = await requirePermission('admin');
    const [batch, candidates] = await Promise.all([getBatchView(user.tenantId), withCandidates === true ? getBatchCandidates(user.tenantId) : Promise.resolve(null)]);
    return { ok: true, batch, candidates };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo leer el lote de fichas') };
  }
}

/** Servicios internos propuestos por el historial de ClickUp (al preparar el lote; opcional: si falla, el lote sigue). */
export async function getFichasClickupAction(): Promise<Res<{ byClient: Record<string, ClickupEvidence> }>> {
  try {
    const user = await requirePermission('admin');
    return await clickupEvidence(user.tenantId);
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo consultar ClickUp') };
  }
}

const startSchema = z.object({
  clientIds: z.array(z.string().uuid()).min(1).max(BATCH_MAX_CLIENTS),
  maxUsd: z.number().finite().min(BATCH_MIN_USD).max(BATCH_MAX_USD)
});

export async function startFichasBatchAction(input: z.infer<typeof startSchema>): Promise<Res<{ count: number }>> {
  try {
    const user = await requirePermission('admin');
    const parsed = startSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: `Elige entre 1 y ${BATCH_MAX_CLIENTS} fichas y un presupuesto de ${BATCH_MIN_USD} a ${BATCH_MAX_USD} $.` };
    const r = await startBatch(user.tenantId, { id: user.id, name: user.name || user.email }, parsed.data.clientIds, parsed.data.maxUsd);
    if (!r.ok) return r;
    revalidatePath('/dashboard/clientes');
    return { ok: true, count: r.count };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo lanzar el lote') };
  }
}

export async function cancelFichasBatchAction(): Promise<Res> {
  try {
    const user = await requirePermission('admin');
    const r = await cancelBatch(user.tenantId, user.name || user.email);
    if (!r.ok) return r;
    revalidatePath('/dashboard/clientes');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo cancelar el lote') };
  }
}

const retrySchema = z.object({ count: z.number().int().min(1).max(BATCH_MAX_CLIENTS) });

/** Reintentar: `count` es el número que el administrador confirmó en pantalla (si cambió, no se lanza). */
export async function retryFichasBatchAction(input: z.infer<typeof retrySchema>): Promise<Res<{ count: number }>> {
  try {
    const user = await requirePermission('admin');
    const parsed = retrySchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Confirma cuántas fichas reintentar.' };
    const r = await retryBatch(user.tenantId, { id: user.id, name: user.name || user.email }, parsed.data.count);
    if (!r.ok) return r;
    revalidatePath('/dashboard/clientes');
    return { ok: true, count: r.count };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo reintentar el lote') };
  }
}

const servicesSchema = z.object({
  confirm: z.literal(true),
  picks: z
    .array(z.object({ clientId: z.string().uuid(), keys: z.array(z.string().trim().min(1).max(40)).min(1).max(10) }))
    .min(1)
    .max(60)
});

/** Completar en bloque los servicios internos elegidos (confirmación explícita; el servidor lo revalida todo). */
export async function applyFichasServicesAction(input: z.infer<typeof servicesSchema>): Promise<Res<{ added: number; skipped: number }>> {
  try {
    const user = await requirePermission('admin');
    const parsed = servicesSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: 'Elige los servicios y confírmalo.' };
    const r = await applyBatchServices(user.tenantId, user.name || user.email, parsed.data.picks);
    if (!r.ok) return r;
    revalidatePath('/dashboard/clientes');
    return { ok: true, added: r.added, skipped: r.skipped };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudieron añadir los servicios') };
  }
}
