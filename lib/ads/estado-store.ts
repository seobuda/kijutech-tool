import 'server-only';
// Módulo Google Ads · lo que guarda la pasada ligera de estado (cada 3 horas, 24 dic 2026). Solo toca las columnas de estado: la
// foto completa (presupuestos, pujas, fechas, versiones) es de `syncStructure`, y su marca de descarga tampoco se mueve aquí.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAdGroupPolicyDaily, adsCampaigns } from '@/lib/db/schema';
import type { StatusRow } from '@/lib/ads/queries';

/** Pone al día el estado de las campañas ya guardadas. Un estado que Google no manda no borra el que hay. */
export async function updateCampaignStates(accountId: string, rows: StatusRow[]): Promise<number> {
  const saved = new Map((await db.select().from(adsCampaigns).where(eq(adsCampaigns.accountId, accountId))).map((c) => [c.nativeId, c]));
  let changed = 0;
  for (const r of rows) {
    const c = saved.get(r.nativeId);
    if (!c) continue;
    const next = { status: r.status ?? c.status, servingStatus: r.servingStatus ?? c.servingStatus, primaryStatus: r.primaryStatus ?? c.primaryStatus };
    if (next.status === c.status && next.servingStatus === c.servingStatus && next.primaryStatus === c.primaryStatus) continue;
    await db.update(adsCampaigns).set(next).where(eq(adsCampaigns.id, c.id));
    changed++;
  }
  return changed;
}

/** ¿Hay ya foto de anuncios y palabras rechazadas de ese día? */
export async function hasPolicyDay(accountId: string, day: string): Promise<boolean> {
  const [r] = await db.select({ id: adsAdGroupPolicyDaily.id }).from(adsAdGroupPolicyDaily).where(and(eq(adsAdGroupPolicyDaily.accountId, accountId), eq(adsAdGroupPolicyDaily.day, day))).limit(1);
  return Boolean(r);
}
