import 'server-only';

// ADS-17-LAB · almacén del laboratorio sin migración: reutiliza `ads_plan_data` (una fila por cuenta y tipo, `data` jsonb)
// con tipos propios «lab_*» que la descarga de planificación no conoce ni pisa (solo escribe sus tipos y lee los demás sin
// usarlos). Todo filtrado por tenant y cuenta; dentro, los datos van separados por cliente (`byClient`): si la cuenta se
// vuelve a enlazar a otro cliente, lo apuntado para el anterior no se enseña ni se pierde.
// Escritura con bloqueo de fila (SELECT … FOR UPDATE) para que dos personas a la vez no se pisen.

import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCampaigns, adsPlanData } from '@/lib/db/schema';
import { AdsLabError } from '@/lib/ads/lab/errors';

export const LAB_KINDS = { auctions: 'lab_subastas', experiments: 'lab_experimentos', services: 'lab_rentabilidad' } as const;
export type LabKind = (typeof LAB_KINDS)[keyof typeof LAB_KINDS];

type Envelope = { v: 1; byClient: Record<string, unknown> };

/** Clave del cliente dentro de la fila: el id del cliente enlazado o «sin_cliente». */
export const labClientKey = (clientId: string | null | undefined) => (clientId ? `c:${clientId}` : 'sin_cliente');

function asEnvelope(data: unknown): Envelope {
  if (data && typeof data === 'object' && !Array.isArray(data) && (data as Envelope).v === 1 && (data as Envelope).byClient && typeof (data as Envelope).byClient === 'object') {
    return { v: 1, byClient: { ...(data as Envelope).byClient } };
  }
  return { v: 1, byClient: {} };
}

export async function readLabSlot<T>(tenantId: string, accountId: string, kind: LabKind, clientKey: string): Promise<T | null> {
  const [row] = await db
    .select({ data: adsPlanData.data })
    .from(adsPlanData)
    .where(and(eq(adsPlanData.tenantId, tenantId), eq(adsPlanData.accountId, accountId), eq(adsPlanData.kind, kind)))
    .limit(1);
  if (!row) return null;
  return (asEnvelope(row.data).byClient[clientKey] as T | undefined) ?? null;
}

/** Lee y cambia la parte de un cliente dentro de una transacción con la fila bloqueada. `fn` puede lanzar para no guardar. */
export async function mutateLabSlot<T, R>(tenantId: string, accountId: string, kind: LabKind, clientKey: string, fn: (current: T | null) => { next: T; result: R }): Promise<R> {
  return db.transaction(async (tx) => {
    await tx
      .insert(adsPlanData)
      .values({ tenantId, accountId, kind, ok: true, data: { v: 1, byClient: {} } })
      .onConflictDoNothing({ target: [adsPlanData.accountId, adsPlanData.kind] });
    const [row] = await tx
      .select()
      .from(adsPlanData)
      .where(and(eq(adsPlanData.tenantId, tenantId), eq(adsPlanData.accountId, accountId), eq(adsPlanData.kind, kind)))
      .for('update')
      .limit(1);
    if (!row) throw new AdsLabError('No se pudo guardar en esta cuenta.');
    const env = asEnvelope(row.data);
    const { next, result } = fn((env.byClient[clientKey] as T | undefined) ?? null);
    env.byClient[clientKey] = next;
    await tx.update(adsPlanData).set({ data: env, ok: true, error: null, syncedAt: new Date() }).where(and(eq(adsPlanData.id, row.id), eq(adsPlanData.tenantId, tenantId)));
    return result;
  });
}

/** Campañas de la cuenta (id nativo y nombre) para validar lo que llega del formulario. */
export async function labCampaigns(tenantId: string, accountId: string): Promise<Map<string, { nativeId: string; name: string | null }>> {
  const rows = await db
    .select({ nativeId: adsCampaigns.nativeId, name: adsCampaigns.name })
    .from(adsCampaigns)
    .where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId)));
  return new Map(rows.map((r) => [r.nativeId, { nativeId: r.nativeId, name: r.name }]));
}
