import 'server-only';
// Módulo Google Ads · rediseño E6 (2 dic 2026, migración 0099): guardar y leer el rendimiento por grupo, palabra y anuncio.
// Los hechos diarios solo traen filas con impresiones: al volver a descargar un tramo se sustituye ENTERO (borrar e insertar
// en una transacción), para que una pieza que dejó de tener impresiones no se quede con la cifra vieja.
import { randomUUID } from 'node:crypto';
import { and, eq, gte, lt, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsDailyAd, adsDailyAdGroup, adsDailyKeyword, adsDailySegment, adsDetailEntity, adsDetailWindow, adsSyncState } from '@/lib/db/schema';
import { addDays } from '@/lib/ads/rules';
import type { DetailEntity, DetailFact, DetailWindowRow, SegmentFact } from '@/lib/ads/detail-queries';

/** Días que se guardan (como la cuota por campaña). */
export const DETAIL_KEEP_DAYS = 400;
/** Fotos de la ventana que se guardan (revisor E6: una foto diaria de todas las palabras durante 400 días es demasiado). */
export const DETAIL_WINDOW_KEEP_DAYS = 90;

const dec2 = (v: number) => (Math.round(v * 100) / 100).toString();
const dec4 = (v: number | null) => (v === null ? null : (Math.round(v * 10000) / 10000).toString());
const chunk = <T,>(list: T[], n = 500): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const TABLE = { grupo: adsDailyAdGroup, palabra: adsDailyKeyword, anuncio: adsDailyAd } as const;

/** Sustituye los hechos de un nivel en [from, to] por los descargados y borra los de más de 400 días. Devuelve las filas. */
export async function replaceDetailFacts(tenantId: string, accountId: string, level: DetailFact['level'], from: string, to: string, facts: DetailFact[]): Promise<number> {
  const base = (f: DetailFact) => ({
    tenantId,
    accountId,
    day: f.day,
    campaignNativeId: f.campaignNativeId.slice(0, 24),
    adGroupNativeId: f.adGroupNativeId.slice(0, 24),
    impressions: Math.round(f.m.impressions),
    clicks: Math.round(f.m.clicks),
    cost: dec2(f.m.cost),
    conversions: dec2(f.m.conversions),
    conversionsValue: dec2(f.m.value),
    syncedAt: new Date()
  });
  const inRange = facts.filter((f) => f.day >= from && f.day <= to);
  await db.transaction(async (tx) => {
    await lockDetail(tx, accountId);
    if (level === 'grupo') {
      await tx.delete(adsDailyAdGroup).where(and(eq(adsDailyAdGroup.tenantId, tenantId), eq(adsDailyAdGroup.accountId, accountId), gte(adsDailyAdGroup.day, from), lte(adsDailyAdGroup.day, to)));
      for (const part of chunk(inRange.map(base))) await tx.insert(adsDailyAdGroup).values(part);
    } else if (level === 'palabra') {
      await tx.delete(adsDailyKeyword).where(and(eq(adsDailyKeyword.tenantId, tenantId), eq(adsDailyKeyword.accountId, accountId), gte(adsDailyKeyword.day, from), lte(adsDailyKeyword.day, to)));
      for (const part of chunk(inRange.map((f) => ({ ...base(f), criterionId: f.entityId.slice(0, 24) })))) await tx.insert(adsDailyKeyword).values(part);
    } else {
      await tx.delete(adsDailyAd).where(and(eq(adsDailyAd.tenantId, tenantId), eq(adsDailyAd.accountId, accountId), gte(adsDailyAd.day, from), lte(adsDailyAd.day, to)));
      for (const part of chunk(inRange.map((f) => ({ ...base(f), adId: f.entityId.slice(0, 24) })))) await tx.insert(adsDailyAd).values(part);
    }
    const t = TABLE[level];
    await tx.delete(t).where(and(eq(t.tenantId, tenantId), eq(t.accountId, accountId), lt(t.day, addDays(to, -DETAIL_KEEP_DAYS))));
  });
  return inRange.length;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Candado de transacción por cuenta: dos sustituciones que se solapan van una detrás de otra (si no, chocan en la clave única). */
async function lockDetail(tx: Tx, accountId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'ads_detalle:' + accountId}))`);
}

/** Lo que dura el turno si el proceso cae sin soltarlo (más que el tiempo máximo del trabajo de métricas). */
const DETAIL_TURN_MS = 20 * 60_000;

/** Pide el turno de la descarga de detalle de una cuenta (atómico). Devuelve su marca, o null si lo tiene otro. */
export async function claimDetailTurn(tenantId: string, accountId: string, now = new Date()): Promise<string | null> {
  const mark = `${new Date(now.getTime() + DETAIL_TURN_MS).toISOString()}|${randomUUID()}`;
  // Aún sin fila de estado no hay turno que pedir: se crea vacía, como hace cualquier marca del cursor.
  await db.insert(adsSyncState).values({ tenantId, scopeKey: accountId, accountId, source: 'metricas', cursor: {} }).onConflictDoNothing();
  const rows = await db.execute<{ ok: number }>(sql`
    UPDATE ads_sync_state SET cursor = coalesce(cursor, '{}'::jsonb) || jsonb_build_object('detalleTurno', ${mark}::text)
    WHERE tenant_id = ${tenantId} AND scope_key = ${accountId} AND source = 'metricas'
      AND coalesce(split_part(cursor ->> 'detalleTurno', '|', 1), '') < ${now.toISOString()}
    RETURNING 1 AS ok`);
  return [...rows].length ? mark : null;
}

export async function releaseDetailTurn(tenantId: string, accountId: string, mark: string): Promise<void> {
  await db.execute(sql`UPDATE ads_sync_state SET cursor = cursor - 'detalleTurno' WHERE tenant_id = ${tenantId} AND scope_key = ${accountId} AND source = 'metricas' AND cursor ->> 'detalleTurno' = ${mark}`);
}

/** La última versión de cada pieza (nombre, texto, concordancia, estado). */
export async function upsertDetailEntities(tenantId: string, accountId: string, entities: DetailEntity[], opts: { onlyMissing?: boolean } = {}): Promise<number> {
  const values = entities.map((e) => ({
    tenantId,
    accountId,
    level: e.level,
    campaignNativeId: e.campaignNativeId.slice(0, 24),
    adGroupNativeId: e.adGroupNativeId.slice(0, 24),
    entityId: e.entityId.slice(0, 24),
    name: e.name?.slice(0, 300) ?? null,
    matchType: e.matchType?.slice(0, 12) ?? null,
    status: e.status?.slice(0, 16) ?? null,
    adType: e.adType?.slice(0, 40) ?? null,
    adStrength: e.adStrength?.slice(0, 16) ?? null,
    finalUrl: e.finalUrl,
    updatedAt: new Date()
  }));
  for (const part of chunk(values)) {
    // Bloque 3 (3 dic): los datos viejos (relleno de 90 días) no pisan el nombre ni el estado de hoy.
    if (opts.onlyMissing) {
      await db.insert(adsDetailEntity).values(part).onConflictDoNothing();
      continue;
    }
    await db
      .insert(adsDetailEntity)
      .values(part)
      .onConflictDoUpdate({
        target: [adsDetailEntity.accountId, adsDetailEntity.level, adsDetailEntity.adGroupNativeId, adsDetailEntity.entityId],
        set: { campaignNativeId: sql`excluded.campaign_native_id`, name: sql`excluded.name`, matchType: sql`excluded.match_type`, status: sql`excluded.status`, adType: sql`excluded.ad_type`, adStrength: sql`excluded.ad_strength`, finalUrl: sql`excluded.final_url`, updatedAt: sql`excluded.updated_at` }
      });
  }
  return values.length;
}

/** Foto de la ventana (encima si se repite el mismo día) y borra las de más de 90 días. */
export async function saveDetailWindow(tenantId: string, accountId: string, snapshotDay: string, windowDays: 7 | 30, from: string, to: string, rows: DetailWindowRow[]): Promise<number> {
  const values = rows.map((r) => ({ tenantId, accountId, level: r.level, adGroupNativeId: r.adGroupNativeId.slice(0, 24), entityId: r.entityId.slice(0, 24), snapshotDay, windowDays, windowFrom: from, windowTo: to, impressions: Math.round(r.impressions), clicks: Math.round(r.clicks), impressionShare: dec4(r.is), topShare: dec4(r.top), absTopShare: dec4(r.absTop), rankLost: dec4(r.rankLost), syncedAt: new Date() }));
  for (const part of chunk(values)) {
    await db
      .insert(adsDetailWindow)
      .values(part)
      .onConflictDoUpdate({
        target: [adsDetailWindow.accountId, adsDetailWindow.level, adsDetailWindow.adGroupNativeId, adsDetailWindow.entityId, adsDetailWindow.windowDays, adsDetailWindow.snapshotDay],
        set: { windowFrom: sql`excluded.window_from`, windowTo: sql`excluded.window_to`, impressions: sql`excluded.impressions`, clicks: sql`excluded.clicks`, impressionShare: sql`excluded.impression_share`, topShare: sql`excluded.top_share`, absTopShare: sql`excluded.abs_top_share`, rankLost: sql`excluded.rank_lost`, syncedAt: sql`excluded.synced_at` }
      });
  }
  await db.delete(adsDetailWindow).where(and(eq(adsDetailWindow.accountId, accountId), lt(adsDetailWindow.snapshotDay, addDays(snapshotDay, -DETAIL_WINDOW_KEEP_DAYS))));
  return values.length;
}

/** Primer día con hechos de grupo de la cuenta (null: nunca se descargó). */
export async function firstDetailDay(accountId: string): Promise<string | null> {
  const [r] = await db.select({ day: sql<string | null>`min(${adsDailyAdGroup.day})::text` }).from(adsDailyAdGroup).where(eq(adsDailyAdGroup.accountId, accountId));
  return r?.day ?? null;
}

/** Bloque 3 (3 dic): sustituye campaña × dispositivo × red en [from, to] y borra lo de más de 400 días. */
export async function replaceSegmentFacts(tenantId: string, accountId: string, from: string, to: string, facts: SegmentFact[]): Promise<number> {
  const inRange = facts.filter((f) => f.day >= from && f.day <= to);
  await db.transaction(async (tx) => {
    await tx.delete(adsDailySegment).where(and(eq(adsDailySegment.tenantId, tenantId), eq(adsDailySegment.accountId, accountId), gte(adsDailySegment.day, from), lte(adsDailySegment.day, to)));
    const rows = inRange.map((f) => ({
      tenantId,
      accountId,
      day: f.day,
      campaignNativeId: f.campaignNativeId.slice(0, 24),
      device: f.device,
      network: f.network,
      impressions: Math.round(f.m.impressions),
      clicks: Math.round(f.m.clicks),
      cost: dec2(f.m.cost),
      conversions: dec2(f.m.conversions),
      conversionsValue: dec2(f.m.value),
      syncedAt: new Date()
    }));
    for (const part of chunk(rows)) await tx.insert(adsDailySegment).values(part);
    await tx.delete(adsDailySegment).where(and(eq(adsDailySegment.tenantId, tenantId), eq(adsDailySegment.accountId, accountId), lt(adsDailySegment.day, addDays(to, -DETAIL_KEEP_DAYS))));
  });
  return inRange.length;
}
