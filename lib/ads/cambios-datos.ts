import 'server-only';
// Google Ads v2 · Cambios por revisar: el autor y los cambios sueltos de cada tarea. Dos consultas agrupadas para todas las
// tareas, nunca una por cuenta. Quien llama ya comprobó el permiso. Sin llamadas a Google.
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCampaigns, adsChangeEvents, adsFindings } from '@/lib/db/schema';
import { autorDe, esDelActor, tieneEfecto, type CambioInfo } from '@/lib/ads/cambios-revisar';

/** Los mismos días que mira la regla `cambio_ajeno` de partida. */
const DIAS = 14;

export async function cambiosDe(tenantId: string, avisoIds: string[], now: Date = new Date()): Promise<Record<string, CambioInfo>> {
  if (!avisoIds.length) return {};
  const avisos = await db
    .select({ id: adsFindings.id, accountId: adsFindings.accountId, actor: sql<string | null>`${adsFindings.evidence}->'data'->>'actor'` })
    .from(adsFindings)
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.kind, 'cambio_ajeno'), inArray(adsFindings.id, avisoIds)));
  const cuentas = [...new Set(avisos.map((a) => a.accountId).filter((x): x is string => Boolean(x)))];
  if (!cuentas.length) return {};
  const eventos = await db
    .select({
      accountId: adsChangeEvents.accountId, changeAt: adsChangeEvents.changeAt, actorClass: adsChangeEvents.actorClass, userEmail: adsChangeEvents.userEmail,
      resourceType: adsChangeEvents.resourceType, operation: adsChangeEvents.operation, changedFields: adsChangeEvents.changedFields, campaign: adsCampaigns.name
    })
    .from(adsChangeEvents)
    .leftJoin(adsCampaigns, and(eq(adsCampaigns.accountId, adsChangeEvents.accountId), eq(adsCampaigns.nativeId, adsChangeEvents.campaignNativeId)))
    .where(and(eq(adsChangeEvents.tenantId, tenantId), inArray(adsChangeEvents.accountId, cuentas), inArray(adsChangeEvents.actorClass, ['cliente', 'google', 'desconocido']), gte(adsChangeEvents.changeAt, new Date(now.getTime() - DIAS * 86_400_000))))
    .orderBy(desc(adsChangeEvents.changeAt));
  const out: Record<string, CambioInfo> = {};
  for (const a of avisos) {
    const actor = a.actor ?? 'desconocido';
    const suyos = eventos.filter((e) => e.accountId === a.accountId && esDelActor(e, actor));
    out[a.id] = { autor: autorDe(actor), efecto: suyos.some(tieneEfecto), eventos: suyos };
  }
  return out;
}
