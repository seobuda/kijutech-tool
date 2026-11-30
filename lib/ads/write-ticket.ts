import 'server-only';

// Módulo Google Ads · gastar un billete de confirmación (30 nov 2026; G2 de la auditoría). Separado de write-confirm.ts (que
// es quien CREA los planes y solo importa write-actions.ts) para que la barrera de importaciones pueda comprobar que nada
// del planificador, la IA, el bot ni los avisos llega, ni de lejos, al creador de planes.
//  - `consumeConfirmation`: el billete se gasta UNA vez con un UPDATE atómico (cuenta, huella, sin caducar, sin gastar).
//    SOLO lo llama lib/ads/client.ts, que es quien fabrica la «prueba» sin la que `googleAds:mutate` no sale.
//  - `expireOldPlans`: limpieza (pendientes caducados → «caducada»). No escribe en Google Ads.
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsWriteConfirmations } from '@/lib/db/schema';

/**
 * Gasta el billete: UN solo UPDATE atómico. Solo vale para esa cuenta, esas operaciones exactas (huella), sin caducar y
 * sin haberse gastado. Devuelve quién confirmó, o null si no vale.
 */
export async function consumeConfirmation(tenantId: string, ticketId: string, customerId: string, hash: string, now = new Date()): Promise<{ userId: number } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(ticketId)) return null;
  const rows = await db
    .update(adsWriteConfirmations)
    .set({ status: 'consumida', consumedAt: now })
    .where(
      and(
        eq(adsWriteConfirmations.id, ticketId),
        eq(adsWriteConfirmations.tenantId, tenantId),
        eq(adsWriteConfirmations.customerId, customerId),
        eq(adsWriteConfirmations.opsHash, hash),
        eq(adsWriteConfirmations.status, 'pendiente'),
        isNull(adsWriteConfirmations.consumedAt),
        gt(adsWriteConfirmations.expiresAt, now),
        sql`${adsWriteConfirmations.userId} IS NOT NULL`
      )
    )
    .returning({ userId: adsWriteConfirmations.userId });
  return rows[0] ? { userId: rows[0].userId } : null;
}

/** Pendientes caducados → «caducada» (limpieza de la tarea de propuestas). */
export async function expireOldPlans(tenantId: string, now = new Date()): Promise<number> {
  const rows = await db
    .update(adsWriteConfirmations)
    .set({ status: 'caducada' })
    .where(and(eq(adsWriteConfirmations.tenantId, tenantId), eq(adsWriteConfirmations.status, 'pendiente'), lt(adsWriteConfirmations.expiresAt, now)))
    .returning({ id: adsWriteConfirmations.id });
  return rows.length;
}
