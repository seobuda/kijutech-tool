import 'server-only';
// Google Ads v2 · lo que una tarea necesita y no va en el aviso: la dirección que se ha comprobado y qué ha
// respondido el equipo hoy. Consultas agrupadas; quien llama ya comprobó el permiso. Sin llamadas a Google.
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCampaigns, adsFindingResponses, adsFindings } from '@/lib/db/schema';
import { checkableLandingUrl } from '@/lib/ads/landing-url';
import type { AvisoGuardado } from '@/lib/ads/tarea-respuesta';
import { landingDe, type AvisoIn } from '@/lib/ads/tareas-v2';

export type Direccion = { url: string; /** La dirección original lleva marcas de Google que se quitan para probarla. */ marcaGoogle: boolean };

/** Dirección web comprobable de cada aviso de página caída. Sin dirección segura, el aviso no sale en el mapa. */
export async function direccionesDe(tenantId: string, avisoIds: string[]): Promise<Record<string, Direccion>> {
  if (!avisoIds.length) return {};
  const rows = await db
    .select({ id: adsFindings.id, url: sql<string | null>`${adsFindings.evidence}->'data'->>'url'` })
    .from(adsFindings)
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.kind, 'landing_caida'), inArray(adsFindings.id, avisoIds)));
  const out: Record<string, Direccion> = {};
  for (const r of rows) {
    const c = r.url ? checkableLandingUrl(r.url) : null;
    if (c?.ok) out[r.id] = { url: c.url, marcaGoogle: c.url !== r.url };
  }
  return out;
}

/** Tipo y causa de los avisos que se van a responder, leídos de la base. */
export async function avisosGuardados(tenantId: string, avisoIds: string[]): Promise<AvisoGuardado[]> {
  if (!avisoIds.length) return [];
  const rows = await db.select({ id: adsFindings.id, kind: adsFindings.kind, causeKey: adsFindings.causeKey }).from(adsFindings).where(and(eq(adsFindings.tenantId, tenantId), inArray(adsFindings.id, avisoIds)));
  return rows.map((r) => ({ id: r.id, kind: r.kind, landing: landingDe(r.kind, r.causeKey) }));
}

/** Avisos respondidos hoy en hora de Madrid; con `userId`, solo los de esa persona. Se cuentan con `hechasDe`. */
export async function respondidosHoy(tenantId: string, userId?: number): Promise<AvisoIn[]> {
  const rows = await db
    .selectDistinct({
      id: adsFindings.id, kind: adsFindings.kind, causeKey: adsFindings.causeKey, title: adsFindings.title, accountId: adsFindings.accountId, campaignName: adsCampaigns.name,
      confidence: adsFindings.confidence, severity: adsFindings.severity, uncheckedSince: adsFindings.uncheckedSince, fyi: sql<string | null>`${adsFindings.evidence}->>'fyi'`
    })
    .from(adsFindingResponses)
    .innerJoin(adsFindings, and(eq(adsFindings.id, adsFindingResponses.findingId), eq(adsFindings.tenantId, tenantId)))
    .leftJoin(adsCampaigns, eq(adsCampaigns.id, adsFindings.campaignId))
    .where(
      and(
        eq(adsFindingResponses.tenantId, tenantId),
        // Deshecho o reabierto: ya no está respondido, aunque quede su respuesta en el historial.
        ne(adsFindings.status, 'abierto'),
        userId === undefined ? undefined : eq(adsFindingResponses.userId, userId),
        // La columna es UTC: desde la medianoche de Madrid, pasada a UTC (como `respondedToday`).
        sql`${adsFindingResponses.createdAt} >= ((date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') at time zone 'UTC')`
      )
    );
  return rows.map(({ causeKey, fyi, uncheckedSince, ...r }) => ({
    ...r, lines: [], accountName: null, exposure: null, currency: null, daysOpen: 0, simulated: false,
    fyi: fyi === 'true', uncheckedSince: uncheckedSince?.toISOString() ?? null, landing: landingDe(r.kind, causeKey)
  }));
}
