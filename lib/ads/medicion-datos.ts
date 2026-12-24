import 'server-only';
// Google Ads v2 · carga de Medición: las cuentas y tareas del tablero, qué acción cuenta cada una y si las tiendas traen el
// importe de sus ventas. Dos consultas agrupadas para toda la cartera. Quien llama ya comprobó el permiso.
import { and, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsConversionActions, adsDailyCampaign } from '@/lib/db/schema';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { maturePeriod } from '@/lib/ads/periodo';
import type { DataFreshness } from '@/lib/ads/hoy-cartera';
import { medicionV2, queSeCuenta, type AccionIn, type MedicionV2 } from '@/lib/ads/medicion-v2';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';

export type MedicionDatos = MedicionV2 & { cuenta: Map<string, string | null>; /** De cuándo son los datos; null con la descarga apagada. */ frescura: DataFreshness | null };

/** `null` si la cartera no se pudo leer: la pantalla lo dice, no pinta ceros. */
export async function medicionDatos(tenantId: string, now = new Date()): Promise<MedicionDatos | null> {
  const { tablero, full, portfolio } = await cargaTablero(tenantId);
  if (!portfolio) return null;
  const ids = portfolio.rows.map((r) => r.accountId);
  const tipos = new Map<string, TipoCuenta>(full.accounts.map((a) => [a.id, a.accountType ?? null]));
  const tiendas = ids.filter((id) => tipos.get(id) === 'tienda');
  const rango = maturePeriod(null, now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }), 30).effective;
  const [acciones, valores] = await Promise.all([
    ids.length
      ? db
          .select({ accountId: adsConversionActions.accountId, category: adsConversionActions.category, status: adsConversionActions.status, primary: adsConversionActions.primaryForGoal, include: adsConversionActions.includeInConversions })
          .from(adsConversionActions)
          .where(and(eq(adsConversionActions.tenantId, tenantId), inArray(adsConversionActions.accountId, ids), ne(adsConversionActions.status, 'REMOVED')))
      : [],
    tiendas.length && rango
      ? db
          .select({ accountId: adsDailyCampaign.accountId, v: sql<string>`sum(coalesce(${adsDailyCampaign.conversionsValue}, 0))` })
          .from(adsDailyCampaign)
          .where(and(eq(adsDailyCampaign.tenantId, tenantId), inArray(adsDailyCampaign.accountId, tiendas), gte(adsDailyCampaign.day, rango.from), lte(adsDailyCampaign.day, rango.to)))
          .groupBy(adsDailyCampaign.accountId)
      : []
  ]);
  const porCuenta = new Map<string, AccionIn[]>();
  for (const a of acciones) porCuenta.set(a.accountId, [...(porCuenta.get(a.accountId) ?? []), a]);
  const vista = medicionV2(portfolio.rows, tablero, tipos, new Map(valores.map((v) => [v.accountId, Number(v.v ?? 0)])));
  return { ...vista, cuenta: new Map(ids.map((id) => [id, queSeCuenta(porCuenta.get(id))])), frescura: full.coverage.syncEnabled ? full.freshness : null };
}
