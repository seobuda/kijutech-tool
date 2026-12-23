import 'server-only';
// Google Ads v2 · Equipo: qué se ha respondido hoy (hora de Madrid), por quién. Una consulta. Quien llama ya comprobó que es
// administración. Solo el nombre de la persona: nunca su fila completa.
import { and, desc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindingResponses, adsFindings, users } from '@/lib/db/schema';

export type HechoHoy = { id: string; findingId: string; titulo: string; cuenta: string | null; quien: string | null; respuesta: string; hora: Date };

export async function hechoHoy(tenantId: string, simulated: boolean): Promise<HechoHoy[]> {
  const filas = await db
    .select({ id: adsFindingResponses.id, findingId: adsFindings.id, titulo: adsFindings.title, cuenta: adsAccounts.name, quien: users.name, respuesta: adsFindingResponses.response, hora: adsFindingResponses.createdAt })
    .from(adsFindingResponses)
    .innerJoin(adsFindings, and(eq(adsFindings.id, adsFindingResponses.findingId), eq(adsFindings.tenantId, tenantId)))
    .leftJoin(adsAccounts, and(eq(adsAccounts.id, adsFindings.accountId), eq(adsAccounts.tenantId, tenantId)))
    .leftJoin(users, and(eq(users.id, adsFindingResponses.userId), eq(users.tenantId, tenantId)))
    // El mismo corte de «hoy» que `respondedToday`: desde la medianoche de Madrid. Lo deshecho sigue abierto: no está hecho.
    .where(and(eq(adsFindingResponses.tenantId, tenantId), ne(adsFindings.status, 'abierto'), sql`${adsFindingResponses.createdAt} >= ((date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') at time zone 'UTC')`, or(isNull(adsFindings.accountId), eq(adsAccounts.simulated, simulated))))
    .orderBy(desc(adsFindingResponses.createdAt))
    .limit(200);
  // La última respuesta de cada aviso: cambiar de opinión no son dos tareas hechas.
  const vistos = new Set<string>();
  return filas.filter((f) => !vistos.has(f.findingId) && Boolean(vistos.add(f.findingId)));
}
