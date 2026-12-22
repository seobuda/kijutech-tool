import 'server-only';
// Google Ads v2 · lo que una tarea necesita y no va en el aviso: la dirección que se ha comprobado y cuántas causas ha
// respondido el equipo hoy. Consultas agrupadas; quien llama ya comprobó el permiso. Sin llamadas a Google.
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsFindingResponses, adsFindings } from '@/lib/db/schema';
import { checkableLandingUrl } from '@/lib/ads/landing-url';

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

/** Causas (tipo y cuenta) respondidas hoy en hora de Madrid; con `userId`, solo las de esa persona. */
export async function respondidasHoy(tenantId: string, userId?: number): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(distinct (${adsFindings.kind}, ${adsFindings.accountId}))::int` })
    .from(adsFindingResponses)
    .innerJoin(adsFindings, and(eq(adsFindings.id, adsFindingResponses.findingId), eq(adsFindings.tenantId, tenantId)))
    .where(
      and(
        eq(adsFindingResponses.tenantId, tenantId),
        userId === undefined ? undefined : eq(adsFindingResponses.userId, userId),
        // La columna es UTC: desde la medianoche de Madrid, pasada a UTC (como `respondedToday`).
        sql`${adsFindingResponses.createdAt} >= ((date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') at time zone 'UTC')`
      )
    );
  return Number(r?.n ?? 0);
}
