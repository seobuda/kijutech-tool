import 'server-only';

// Módulo Google Ads · lectura y escritura de las tablas ads_* (sin lógica de negocio). Todo se guarda con su tenant_id y,
// salvo los ajustes y el cupo, colgado de una cuenta de Ads (ads_accounts). Las escrituras son «guardar encima» (claves
// únicas): repetir una descarga no duplica nada.
import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import {
  adsAccounts,
  adsAdGroupPolicyDaily,
  adsApiUsage,
  adsBudgets,
  adsCampaignStatusDaily,
  adsCampaigns,
  adsChangeEvents,
  adsClients,
  adsConfigVersions,
  adsConversionActions,
  adsDailyCampaign,
  adsDailyConversion,
  adsDailyCoverage,
  adsHourlyCampaign,
  adsLandingUrls,
  adsOauthDiscovery,
  adsSettings,
  adsSyncState,
  clientAssets,
  clients,
  type AdsAccount,
  type AdsSettingsRow,
  type AdsSyncStateRow,
  // Lote 5A (D5): cuota de impresiones de la ventana entera.
  adsCampaignShare
} from '@/lib/db/schema';
import { snapshotHash } from '@/lib/ads/snapshot-hash';
import { addDays, EXPECTED_MINUTES, type AdsSource } from '@/lib/ads/rules';
import { readByKind, type QuotaClass, type QuotaKind, type UsageByKind } from '@/lib/ads/quota';
import type { AdGroupPolicy, BudgetInfo, CampaignDates, CampaignInfo, CampaignShareRow, CampaignTargets, CampaignStub, ConversionActionInfo, DailyCampaignRow, DailyConversionRow, HourlyRow, ScheduleSlot, StatusRow } from '@/lib/ads/queries';
import type { ShareSnapshot } from '@/lib/ads/share';

const money = (v: number | null | undefined) => (v === null || v === undefined ? null : v.toFixed(2));
const roasText = (v: number | null) => (v === null ? null : v.toFixed(4));
const dec4 = (v: number | null | undefined) => (v === null || v === undefined ? null : v.toFixed(4));
const chunk = <T,>(list: T[], n = 500): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// --- Ajustes ----------------------------------------------------------------------------------------------------------

export async function getSettingsRow(tenantId: string): Promise<AdsSettingsRow | null> {
  const [row] = await db.select().from(adsSettings).where(eq(adsSettings.tenantId, tenantId)).limit(1);
  return row ?? null;
}

export async function upsertSettings(tenantId: string, patch: Partial<typeof adsSettings.$inferInsert>): Promise<void> {
  const values = { ...patch, tenantId, updatedAt: new Date() };
  await db.insert(adsSettings).values(values).onConflictDoUpdate({ target: adsSettings.tenantId, set: { ...patch, updatedAt: new Date() } });
}

export async function tenantsWithAds(): Promise<string[]> {
  const rows = await db.select({ t: adsSettings.tenantId }).from(adsSettings).where(and(eq(adsSettings.syncEnabled, true), sql`${adsSettings.authMode} <> 'none'`));
  return rows.map((r) => r.t);
}

// --- Cupo de la API ---------------------------------------------------------------------------------------------------

/** Suma una operación al día (del Pacífico) y devuelve cuántas van (sin comprobar tope: la usa quien no tiene clase). */
export async function bumpUsage(tenantId: string, day: string): Promise<number> {
  const rows = await db.execute<{ operations: number }>(sql`
    INSERT INTO ads_api_usage (tenant_id, day, operations, updated_at) VALUES (${tenantId}, ${day}, 1, now())
    ON CONFLICT (tenant_id, day) DO UPDATE SET operations = ads_api_usage.operations + 1, updated_at = now()
    RETURNING operations`);
  return Number([...rows][0]?.operations ?? 0);
}

/**
 * Lote 3A (R1 y R8): admite UNA operación solo si cabe. En una sola sentencia: suma uno al total y a `by_kind[clase][tipo]`
 * únicamente si el total del día está por debajo del techo de la clase (`cap`) y, si lo hay, el tipo por debajo de su tope
 * propio (`kindCap`, el histórico antiguo). Devuelve el total tras sumar, o null si no cabía: un rechazo NO cuenta (antes
 * la pantalla podía decir «3.100 de 2.500»). Dos procesos a la vez no se pasan del techo: la fila queda bloqueada.
 */
export async function admitUsage(tenantId: string, day: string, q: { cls: QuotaClass; kind: QuotaKind; cap: number; kindCap: number | null }): Promise<number | null> {
  if (q.cap < 1 || (q.kindCap !== null && q.kindCap < 1)) return null;
  const kindCap = q.kindCap ?? 2147483647;
  const rows = await db.execute<{ operations: number }>(sql`
    INSERT INTO ads_api_usage (tenant_id, day, operations, by_kind, updated_at)
    VALUES (${tenantId}, ${day}, 1, jsonb_build_object(${q.cls}::text, jsonb_build_object(${q.kind}::text, 1)), now())
    ON CONFLICT (tenant_id, day) DO UPDATE SET
      operations = ads_api_usage.operations + 1,
      by_kind = jsonb_set(
        coalesce(ads_api_usage.by_kind, '{}'::jsonb),
        ARRAY[${q.cls}::text],
        coalesce(ads_api_usage.by_kind -> ${q.cls}::text, '{}'::jsonb)
          || jsonb_build_object(${q.kind}::text, coalesce((ads_api_usage.by_kind -> ${q.cls}::text ->> ${q.kind}::text)::int, 0) + 1)
      ),
      updated_at = now()
    WHERE ads_api_usage.operations < ${q.cap}
      AND coalesce((ads_api_usage.by_kind -> ${q.cls}::text ->> ${q.kind}::text)::int, 0) < ${kindCap}
    RETURNING operations`);
  const r = [...rows][0];
  return r ? Number(r.operations) : null;
}

/** Anota una operación aplazada (rechazada por su techo) en `by_kind.aplazadas[tipo]`: no suma al total. */
export async function recordDeferred(tenantId: string, day: string, kind: QuotaKind): Promise<void> {
  await db.execute(sql`
    INSERT INTO ads_api_usage (tenant_id, day, by_kind, updated_at)
    VALUES (${tenantId}, ${day}, jsonb_build_object('aplazadas', jsonb_build_object(${kind}::text, 1)), now())
    ON CONFLICT (tenant_id, day) DO UPDATE SET
      by_kind = jsonb_set(
        coalesce(ads_api_usage.by_kind, '{}'::jsonb),
        ARRAY['aplazadas'],
        coalesce(ads_api_usage.by_kind -> 'aplazadas', '{}'::jsonb)
          || jsonb_build_object(${kind}::text, coalesce((ads_api_usage.by_kind -> 'aplazadas' ->> ${kind}::text)::int, 0) + 1)
      ),
      updated_at = now()`);
}

export async function recordUsageError(tenantId: string, day: string, message: string): Promise<void> {
  await db.execute(sql`
    INSERT INTO ads_api_usage (tenant_id, day, errors, last_error, updated_at) VALUES (${tenantId}, ${day}, 1, ${message.slice(0, 500)}, now())
    ON CONFLICT (tenant_id, day) DO UPDATE SET errors = ads_api_usage.errors + 1, last_error = ${message.slice(0, 500)}, updated_at = now()`);
}

export async function getUsage(tenantId: string, day: string): Promise<{ operations: number; errors: number; lastError: string | null; byKind: UsageByKind }> {
  const [row] = await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tenantId), eq(adsApiUsage.day, day))).limit(1);
  return { operations: row?.operations ?? 0, errors: row?.errors ?? 0, lastError: row?.lastError ?? null, byKind: readByKind(row?.byKind) };
}

/** Uso de los últimos días (para la tendencia de Ajustes). */
export async function usageHistory(tenantId: string, fromDay: string): Promise<{ day: string; operations: number; byKind: UsageByKind }[]> {
  const rows = await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tenantId), gte(adsApiUsage.day, fromDay))).orderBy(desc(adsApiUsage.day));
  return rows.map((r) => ({ day: r.day, operations: r.operations, byKind: readByKind(r.byKind) }));
}

// --- Cuentas ----------------------------------------------------------------------------------------------------------

export async function listAccounts(tenantId: string, opts: { simulated?: boolean; trackedOnly?: boolean } = {}): Promise<AdsAccount[]> {
  const where = [eq(adsAccounts.tenantId, tenantId)];
  if (opts.simulated !== undefined) where.push(eq(adsAccounts.simulated, opts.simulated));
  if (opts.trackedOnly) where.push(eq(adsAccounts.tracked, true));
  return db.select().from(adsAccounts).where(and(...where)).orderBy(asc(adsAccounts.name));
}

export async function getAccount(tenantId: string, id: string): Promise<AdsAccount | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.id, id))).limit(1);
  return row ?? null;
}

/**
 * Alta o actualización de una cuenta vista en la MCC. Lote 3A (R2): con la credencial REAL una cuenta nueva queda SIN
 * seguir (se activa en Ajustes, que avisa de lo que cuesta en operaciones): 25 cuentas a la vez no caben el primer día en
 * el cupo del nivel Explorer. En modo simulado se siguen las activas, como antes. Una cuenta real que vuelve a estar activa
 * tampoco se reactiva sola.
 */
export async function upsertAccount(
  tenantId: string,
  a: { customerId: string; name: string | null; currency: string | null; timeZone: string | null; status: string | null; isTest: boolean; simulated: boolean }
): Promise<{ account: AdsAccount; created: boolean }> {
  const [existing] = await db
    .select()
    .from(adsAccounts)
    .where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.platform, 'google'), eq(adsAccounts.customerId, a.customerId)))
    .limit(1);
  if (existing) {
    const [row] = await db
      .update(adsAccounts)
      .set({ name: a.name, currency: a.currency, timeZone: a.timeZone, status: a.status, isTest: a.isTest, simulated: a.simulated, lastSeenAt: new Date(), updatedAt: new Date(), ...(a.status !== 'ENABLED' ? { tracked: false } : existing.status !== 'ENABLED' && a.simulated ? { tracked: true } : {}) })
      .where(eq(adsAccounts.id, existing.id))
      .returning();
    return { account: row, created: false };
  }
  const [row] = await db
    .insert(adsAccounts)
    .values({ tenantId, customerId: a.customerId, name: a.name, currency: a.currency, timeZone: a.timeZone, status: a.status, isTest: a.isTest, simulated: a.simulated, tracked: a.status === 'ENABLED' && a.simulated })
    .returning();
  return { account: row, created: true };
}

export async function updateAccount(tenantId: string, id: string, patch: Partial<Pick<AdsAccount, 'clientId' | 'linkedBy' | 'linkNote' | 'tracked' | 'autoTagging' | 'currency' | 'timeZone' | 'status' | 'name' | 'accountType'>>): Promise<void> {
  await db.update(adsAccounts).set({ ...patch, updatedAt: new Date() }).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.id, id)));
}

/** Cuentas simuladas: se ocultan (nunca se borran) al pasar a la credencial real (diseño §3.4). */
export async function hideSimulatedAccounts(tenantId: string): Promise<void> {
  await db.update(adsAccounts).set({ tracked: false, updatedAt: new Date() }).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.simulated, true)));
}

export async function countRealAccounts(tenantId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.simulated, false)));
  return Number(r?.n ?? 0);
}

/** Activos «Google Ads» de las fichas de clientes que no están de baja (todos, no solo el principal). */
export async function googleAdsAssets(tenantId: string): Promise<{ clientId: string; clientName: string; value: string }[]> {
  const rows = await db
    .select({ clientId: clients.id, clientName: clients.name, value: clientAssets.value })
    .from(clientAssets)
    .innerJoin(clients, eq(clients.id, clientAssets.clientId))
    .where(and(eq(clientAssets.tenantId, tenantId), eq(clientAssets.kind, 'google_ads'), sql`${clients.status} <> 'baja'`));
  return rows.filter((r) => r.value?.trim()).map((r) => ({ clientId: r.clientId, clientName: r.clientName, value: r.value!.trim() }));
}

export async function clientNames(tenantId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ id: clients.id, name: clients.name }).from(clients).where(and(eq(clients.tenantId, tenantId), inArray(clients.id, ids)));
  return new Map(rows.map((r) => [r.id, r.name]));
}

export async function listClientsForLink(tenantId: string): Promise<{ id: string; name: string }[]> {
  return db.select({ id: clients.id, name: clients.name }).from(clients).where(and(eq(clients.tenantId, tenantId), sql`${clients.status} <> 'baja'`)).orderBy(asc(clients.name));
}

export async function clientBelongs(tenantId: string, clientId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return false;
  const [r] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId))).limit(1);
  return Boolean(r);
}

// --- Nivel del cliente (A/B/C) ----------------------------------------------------------------------------------------

export async function clientLevels(tenantId: string): Promise<Map<string, string | null>> {
  const rows = await db.select({ clientId: adsClients.clientId, level: adsClients.level }).from(adsClients).where(eq(adsClients.tenantId, tenantId));
  return new Map(rows.map((r) => [r.clientId, r.level]));
}

export async function setClientLevel(tenantId: string, clientId: string, level: 'A' | 'B' | 'C' | null, by: string): Promise<void> {
  await db
    .insert(adsClients)
    .values({ tenantId, clientId, level, updatedBy: by })
    .onConflictDoUpdate({ target: [adsClients.tenantId, adsClients.clientId], set: { level, updatedBy: by, updatedAt: new Date() } });
}

// --- Estado de la descarga (MED-00) -----------------------------------------------------------------------------------

export async function getSyncState(tenantId: string, scopeKey: string, source: AdsSource): Promise<AdsSyncStateRow | null> {
  const [row] = await db
    .select()
    .from(adsSyncState)
    .where(and(eq(adsSyncState.tenantId, tenantId), eq(adsSyncState.scopeKey, scopeKey), eq(adsSyncState.source, source)))
    .limit(1);
  return row ?? null;
}

export async function listSyncStates(tenantId: string): Promise<AdsSyncStateRow[]> {
  return db.select().from(adsSyncState).where(eq(adsSyncState.tenantId, tenantId));
}

async function upsertSync(tenantId: string, accountId: string | null, source: AdsSource, set: Partial<typeof adsSyncState.$inferInsert>): Promise<void> {
  const scopeKey = accountId ?? '';
  await db
    .insert(adsSyncState)
    .values({ tenantId, scopeKey, accountId, source, expectedEveryMinutes: EXPECTED_MINUTES[source] || 360, ...set, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [adsSyncState.tenantId, adsSyncState.scopeKey, adsSyncState.source], set: { ...set, updatedAt: new Date() } });
}

export async function markSyncOk(tenantId: string, accountId: string | null, source: AdsSource, extra: { lastDataDate?: string | null; cursor?: Record<string, unknown>; expectedEveryMinutes?: number } = {}): Promise<void> {
  const now = new Date();
  await upsertSync(tenantId, accountId, source, {
    lastOkAt: now,
    lastAttemptAt: now,
    consecutiveFailures: 0,
    lastError: null,
    ...(extra.lastDataDate !== undefined ? { lastDataDate: extra.lastDataDate } : {}),
    ...(extra.cursor !== undefined ? { cursor: extra.cursor } : {}),
    ...(extra.expectedEveryMinutes !== undefined ? { expectedEveryMinutes: extra.expectedEveryMinutes } : {})
  });
}

export async function markSyncFail(tenantId: string, accountId: string | null, source: AdsSource, error: string): Promise<number> {
  const prev = await getSyncState(tenantId, accountId ?? '', source);
  const failures = (prev?.consecutiveFailures ?? 0) + 1;
  await upsertSync(tenantId, accountId, source, { lastAttemptAt: new Date(), consecutiveFailures: failures, lastError: error.slice(0, 1000) });
  return failures;
}

/** Anota un intento sin contarlo como fallo (cupo agotado). */
export async function markSyncNote(tenantId: string, accountId: string | null, source: AdsSource, note: string): Promise<void> {
  await upsertSync(tenantId, accountId, source, { lastAttemptAt: new Date(), lastError: note.slice(0, 1000) });
}

/** ¿Hay un trabajo de esa clase abierto para esa cuenta? (para no encolar dos cadenas del histórico). */
export async function hasOpenJob(tenantId: string, kind: string, scopeId: string): Promise<boolean> {
  const rows = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM jobs WHERE tenant_id = ${tenantId} AND kind = ${kind} AND scope_id = ${scopeId} AND status IN ('pendiente', 'en_curso')`);
  return Number([...rows][0]?.n ?? 0) > 0;
}

export async function setSyncCursor(tenantId: string, accountId: string, source: AdsSource, cursor: Record<string, unknown>): Promise<void> {
  await upsertSync(tenantId, accountId, source, { cursor });
}

/** Lote 3A (R7): pone o quita, por clave y de forma atómica, la marca «hoy va con la versión mínima» en ads_settings.state. */
export async function setMinimalQueryFlag(tenantId: string, key: string, day: string | null): Promise<void> {
  if (day)
    await db.execute(sql`UPDATE ads_settings SET state = jsonb_set(coalesce(state, '{}'::jsonb), '{minimalQueries}', coalesce(state -> 'minimalQueries', '{}'::jsonb) || jsonb_build_object(${key}::text, ${day}::text)), updated_at = now() WHERE tenant_id = ${tenantId}`);
  else await db.execute(sql`UPDATE ads_settings SET state = jsonb_set(coalesce(state, '{}'::jsonb), '{minimalQueries}', coalesce(state -> 'minimalQueries', '{}'::jsonb) - ${key}::text), updated_at = now() WHERE tenant_id = ${tenantId}`);
}

/** Lote 3A: fusiona claves en el cursor (jsonb ||) sin tocar la salud de la fuente (ni lastOkAt ni fallos). Para notas de
 *  «métricas» y «latido», cuyo cursor no se usa para otra cosa (repaso de conversiones tardías y consulta mínima). */
export async function mergeSyncCursor(tenantId: string, accountId: string, source: AdsSource, patch: Record<string, unknown>): Promise<void> {
  await db
    .insert(adsSyncState)
    .values({ tenantId, scopeKey: accountId, accountId, source, expectedEveryMinutes: EXPECTED_MINUTES[source] || 360, cursor: patch, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [adsSyncState.tenantId, adsSyncState.scopeKey, adsSyncState.source], set: { cursor: sql`coalesce(${adsSyncState.cursor}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`, updatedAt: new Date() } });
}

/** Lote 3A (R5): totales guardados de una cuenta en un tramo (para medir cuánto cambia el repaso). */
export async function sumDaily(accountId: string, from: string, to: string): Promise<{ cost: number; conversions: number; clicks: number }> {
  const rows = await db.execute<{ cost: string | null; conv: string | null; clicks: string | null }>(sql`
    SELECT sum(cost) AS cost, sum(conversions) AS conv, sum(clicks) AS clicks FROM ads_daily_campaign
    WHERE account_id = ${accountId} AND day BETWEEN ${from} AND ${to}`);
  const r = [...rows][0];
  return { cost: Math.round(Number(r?.cost ?? 0) * 100) / 100, conversions: Math.round(Number(r?.conv ?? 0) * 100) / 100, clicks: Number(r?.clicks ?? 0) };
}

/** Lote 3A (N4): gasto de 30 días por cuenta y tipo de campaña (para elegir las dos cuentas de la sonda). */
export async function spendByChannel(tenantId: string, simulated: boolean, fromDay: string): Promise<{ accountId: string; channel: string | null; cost: number }[]> {
  const rows = await db.execute<{ account_id: string; channel_type: string | null; cost: string | null }>(sql`
    SELECT d.account_id, c.channel_type, sum(d.cost) AS cost
    FROM ads_daily_campaign d JOIN ads_campaigns c ON c.id = d.campaign_id JOIN ads_accounts a ON a.id = d.account_id
    WHERE d.tenant_id = ${tenantId} AND a.simulated = ${simulated} AND a.status = 'ENABLED' AND d.day >= ${fromDay}
    GROUP BY d.account_id, c.channel_type`);
  return [...rows].map((r) => ({ accountId: r.account_id, channel: r.channel_type, cost: Number(r.cost ?? 0) }));
}

// --- Estructura -------------------------------------------------------------------------------------------------------

/** Ids internos de las campañas de una cuenta por su id nativo. */
export async function campaignIdMap(accountId: string): Promise<Map<string, string>> {
  const rows = await db.select({ id: adsCampaigns.id, nativeId: adsCampaigns.nativeId }).from(adsCampaigns).where(eq(adsCampaigns.accountId, accountId));
  return new Map(rows.map((r) => [r.nativeId, r.id]));
}

/** Mejora D2: lo último guardado de fechas y objetivos por campaña (si su consulta aislada falla, se mantiene). */
export async function knownCampaignExtras(accountId: string): Promise<Map<string, CampaignDates & CampaignTargets & { targetsUnknown: boolean }>> {
  const rows = await db
    .select({ nativeId: adsCampaigns.nativeId, startDate: adsCampaigns.startDate, endDate: adsCampaigns.endDate, targetCpa: adsCampaigns.targetCpa, targetRoas: adsCampaigns.targetRoas, attrs: adsCampaigns.attrs, lastSeenAt: adsCampaigns.lastSeenAt })
    .from(adsCampaigns)
    .where(eq(adsCampaigns.accountId, accountId));
  const n = (v: string | null) => (v === null || v === undefined ? null : Number(v));
  // Lote 5A: una campaña dada de alta solo desde las métricas (sin estructura leída nunca) tampoco sabe su objetivo.
  return new Map(rows.map((r) => [r.nativeId, { startDate: r.startDate, endDate: r.endDate, targetCpa: n(r.targetCpa), targetRoas: n(r.targetRoas), targetsUnknown: (r.attrs as Record<string, unknown> | null)?.targetsUnknown === true || r.lastSeenAt === null }]));
}

/** Da de alta las campañas que aparecen en las métricas y no conocemos (también las ya eliminadas, R5 I10). */
export async function ensureCampaignStubs(tenantId: string, accountId: string, stubs: CampaignStub[]): Promise<Map<string, string>> {
  const map = await campaignIdMap(accountId);
  const missing = [...new Map(stubs.filter((s) => !map.has(s.nativeId)).map((s) => [s.nativeId, s])).values()];
  for (const part of chunk(missing)) {
    await db
      .insert(adsCampaigns)
      .values(part.map((s) => ({ tenantId, accountId, nativeId: s.nativeId, name: s.name, status: s.status, channelType: s.channelType })))
      .onConflictDoNothing();
  }
  return missing.length ? campaignIdMap(accountId) : map;
}

export async function upsertCampaigns(tenantId: string, accountId: string, list: CampaignInfo[], schedules: Map<string, ScheduleSlot[]>, strategyTargets: Map<string, { cpa: number | null; roas: number | null }>): Promise<Map<string, string>> {
  const now = new Date();
  for (const part of chunk(list)) {
    await db
      .insert(adsCampaigns)
      .values(
        part.map((c) => {
          const portfolio = c.biddingStrategyNativeId ? strategyTargets.get(c.biddingStrategyNativeId) : undefined;
          return {
            tenantId,
            accountId,
            nativeId: c.nativeId,
            name: c.name,
            channelType: c.channelType,
            channelSubtype: c.channelSubtype,
            status: c.status,
            servingStatus: c.servingStatus,
            primaryStatus: c.primaryStatus,
            biddingStrategyType: c.biddingStrategyType,
            biddingStrategyNativeId: c.biddingStrategyNativeId,
            budgetNativeId: c.budgetNativeId,
            targetCpa: money(c.targetCpa ?? portfolio?.cpa ?? null),
            targetRoas: roasText(c.targetRoas ?? portfolio?.roas ?? null),
            startDate: c.startDate,
            endDate: c.endDate,
            adSchedule: schedules.get(c.nativeId) ?? null,
            // Lote 5A: con estrategia de cartera el objetivo sale de `bidding_strategies` (consulta crítica): se sabe.
            attrs: { primaryStatusReasons: c.primaryStatusReasons, ...(c.datesError ? { datesError: c.datesError.slice(0, 500) } : {}), ...(c.targetsUnknown && !portfolio ? { targetsUnknown: true } : {}) },
            lastSeenAt: now
          };
        })
      )
      .onConflictDoUpdate({
        target: [adsCampaigns.accountId, adsCampaigns.nativeId],
        set: {
          name: sql`excluded.name`,
          channelType: sql`excluded.channel_type`,
          channelSubtype: sql`excluded.channel_subtype`,
          status: sql`excluded.status`,
          servingStatus: sql`excluded.serving_status`,
          primaryStatus: sql`excluded.primary_status`,
          biddingStrategyType: sql`excluded.bidding_strategy_type`,
          biddingStrategyNativeId: sql`excluded.bidding_strategy_native_id`,
          budgetNativeId: sql`excluded.budget_native_id`,
          targetCpa: sql`excluded.target_cpa`,
          targetRoas: sql`excluded.target_roas`,
          startDate: sql`excluded.start_date`,
          endDate: sql`excluded.end_date`,
          adSchedule: sql`excluded.ad_schedule`,
          attrs: sql`excluded.attrs`,
          lastSeenAt: sql`excluded.last_seen_at`
        }
      });
  }
  // Las que ya no salen en la lista (eliminadas): se quedan con su histórico, marcadas como eliminadas.
  const seen = list.map((c) => c.nativeId);
  await db
    .update(adsCampaigns)
    .set({ status: 'REMOVED' })
    .where(and(eq(adsCampaigns.accountId, accountId), seen.length ? sql`${adsCampaigns.nativeId} NOT IN (${sql.join(seen.map((s) => sql`${s}`), sql`, `)})` : sql`true`, sql`${adsCampaigns.status} IS DISTINCT FROM 'REMOVED'`));
  return campaignIdMap(accountId);
}

export async function upsertBudgets(tenantId: string, accountId: string, list: BudgetInfo[]): Promise<void> {
  const now = new Date();
  for (const part of chunk(list)) {
    await db
      .insert(adsBudgets)
      .values(part.map((b) => ({ tenantId, accountId, nativeId: b.nativeId, name: b.name, amount: money(b.amount), period: b.period, explicitlyShared: b.explicitlyShared, deliveryMethod: b.deliveryMethod, status: b.status, referenceCount: b.referenceCount, lastSeenAt: now })))
      .onConflictDoUpdate({
        target: [adsBudgets.accountId, adsBudgets.nativeId],
        set: { name: sql`excluded.name`, amount: sql`excluded.amount`, period: sql`excluded.period`, explicitlyShared: sql`excluded.explicitly_shared`, deliveryMethod: sql`excluded.delivery_method`, status: sql`excluded.status`, referenceCount: sql`excluded.reference_count`, lastSeenAt: sql`excluded.last_seen_at` }
      });
  }
}

export async function upsertConversionActions(tenantId: string, accountId: string, list: ConversionActionInfo[]): Promise<void> {
  const now = new Date();
  for (const part of chunk(list)) {
    await db
      .insert(adsConversionActions)
      .values(part.map((a) => ({ tenantId, accountId, resourceName: a.resourceName, nativeId: a.nativeId, ownerCustomerId: a.ownerCustomerId, name: a.name, category: a.category, type: a.type, status: a.status, primaryForGoal: a.primaryForGoal, includeInConversions: a.includeInConversions, countingType: a.countingType, lastSeenAt: now })))
      .onConflictDoUpdate({
        target: [adsConversionActions.accountId, adsConversionActions.resourceName],
        set: { nativeId: sql`excluded.native_id`, ownerCustomerId: sql`excluded.owner_customer_id`, name: sql`excluded.name`, category: sql`excluded.category`, type: sql`excluded.type`, status: sql`excluded.status`, primaryForGoal: sql`excluded.primary_for_goal`, includeInConversions: sql`excluded.include_in_conversions`, countingType: sql`excluded.counting_type`, lastSeenAt: sql`excluded.last_seen_at` }
      });
  }
}

/** Acciones vistas en las métricas que no salen al listar la cuenta (las de la MCC, R5 I5): alta mínima. */
export async function ensureConversionActionStubs(tenantId: string, accountId: string, resourceNames: string[]): Promise<void> {
  const unique = [...new Set(resourceNames)].filter(Boolean);
  for (const part of chunk(unique)) {
    await db
      .insert(adsConversionActions)
      .values(part.map((r) => ({ tenantId, accountId, resourceName: r, nativeId: r.split('/').pop() ?? null, ownerCustomerId: r.split('/')[1] ?? null })))
      .onConflictDoNothing();
  }
}

/** Versión de configuración: si cambió, cierra la vigente y abre otra. Devuelve si hubo cambio. */
export async function saveConfigVersion(tenantId: string, accountId: string, entityType: 'cuenta' | 'campana' | 'presupuesto' | 'estrategia' | 'accion_conversion', entityNativeId: string, snapshot: Record<string, unknown>): Promise<boolean> {
  const hash = snapshotHash(snapshot);
  const [current] = await db
    .select({ id: adsConfigVersions.id, hash: adsConfigVersions.hash })
    .from(adsConfigVersions)
    .where(and(eq(adsConfigVersions.accountId, accountId), eq(adsConfigVersions.entityType, entityType), eq(adsConfigVersions.entityNativeId, entityNativeId), isNull(adsConfigVersions.validTo)))
    .limit(1);
  if (current?.hash === hash) return false;
  const now = new Date();
  await db.transaction(async (tx) => {
    if (current) await tx.update(adsConfigVersions).set({ validTo: now }).where(eq(adsConfigVersions.id, current.id));
    await tx.insert(adsConfigVersions).values({ tenantId, accountId, entityType, entityNativeId, validFrom: now, snapshot, hash });
  });
  return true;
}

// --- Métricas ---------------------------------------------------------------------------------------------------------

/** `partial` (lote 3A, R7): las filas vienen de la variante mínima: lo que no trae (null) NO pisa lo ya guardado y `ext` se
 *  fusiona (un repaso o un tramo del histórico con la mínima no borra el valor de conversión ni las cuotas buenas). */
export async function upsertDailyCampaign(tenantId: string, accountId: string, rows: DailyCampaignRow[], ids: Map<string, string>, partial = false): Promise<number> {
  const now = new Date();
  const values = rows
    .filter((r) => ids.has(r.nativeId))
    .map((r) => ({
      tenantId,
      accountId,
      campaignId: ids.get(r.nativeId)!,
      day: r.day,
      cost: money(r.cost)!,
      impressions: r.impressions,
      clicks: r.clicks,
      conversions: dec4(r.conversions),
      conversionsValue: money(r.conversionsValue),
      allConversions: dec4(r.allConversions),
      conversionsByConvDate: dec4(r.conversionsByConvDate),
      ext: r.ext,
      syncedAt: now
    }));
  for (const part of chunk(values)) {
    await db
      .insert(adsDailyCampaign)
      .values(part)
      .onConflictDoUpdate({
        target: [adsDailyCampaign.campaignId, adsDailyCampaign.day],
        set: partial
          ? {
              cost: sql`excluded.cost`,
              impressions: sql`excluded.impressions`,
              clicks: sql`excluded.clicks`,
              conversions: sql`coalesce(excluded.conversions, ${adsDailyCampaign.conversions})`,
              conversionsValue: sql`coalesce(excluded.conversions_value, ${adsDailyCampaign.conversionsValue})`,
              allConversions: sql`coalesce(excluded.all_conversions, ${adsDailyCampaign.allConversions})`,
              conversionsByConvDate: sql`coalesce(excluded.conversions_by_conv_date, ${adsDailyCampaign.conversionsByConvDate})`,
              ext: sql`coalesce(${adsDailyCampaign.ext}, '{}'::jsonb) || excluded.ext`,
              syncedAt: sql`excluded.synced_at`
            }
          : { cost: sql`excluded.cost`, impressions: sql`excluded.impressions`, clicks: sql`excluded.clicks`, conversions: sql`excluded.conversions`, conversionsValue: sql`excluded.conversions_value`, allConversions: sql`excluded.all_conversions`, conversionsByConvDate: sql`excluded.conversions_by_conv_date`, ext: sql`excluded.ext`, syncedAt: sql`excluded.synced_at` }
      });
  }
  return values.length;
}

/**
 * Para un día con filas resincronizadas, una campaña que tenía fila y ya no sale tiene 0 (Google corrige días recientes):
 * se borra su fila de ese día dentro de la ventana pedida. Solo días con la consulta de control respondida.
 */
export async function clearMissingDaily(accountId: string, days: string[], seenKeys: Set<string>, ids: Map<string, string>): Promise<void> {
  if (!days.length) return;
  const existing = await db
    .select({ id: adsDailyCampaign.id, campaignId: adsDailyCampaign.campaignId, day: adsDailyCampaign.day })
    .from(adsDailyCampaign)
    .where(and(eq(adsDailyCampaign.accountId, accountId), inArray(adsDailyCampaign.day, days)));
  const back = new Map([...ids.entries()].map(([n, id]) => [id, n]));
  const stale = existing.filter((r) => !seenKeys.has(`${back.get(r.campaignId)}|${r.day}`)).map((r) => r.id);
  for (const part of chunk(stale)) await db.delete(adsDailyCampaign).where(inArray(adsDailyCampaign.id, part));
}

/**
 * Lo mismo para las conversiones por acción (paso 2): en un día comprobado, una fila guardada (campaña × acción) que ya no
 * sale es 0 (Google corrigió o la acción dejó de contar). Sin esto, la regla de medición rota vería conversiones viejas.
 */
export async function clearMissingConversions(accountId: string, days: string[], seenKeys: Set<string>, ids: Map<string, string>): Promise<void> {
  if (!days.length) return;
  const existing = await db
    .select({ id: adsDailyConversion.id, campaignId: adsDailyConversion.campaignId, action: adsDailyConversion.conversionAction, day: adsDailyConversion.day })
    .from(adsDailyConversion)
    .where(and(eq(adsDailyConversion.accountId, accountId), inArray(adsDailyConversion.day, days)));
  const back = new Map([...ids.entries()].map(([n, id]) => [id, n]));
  const stale = existing.filter((r) => !seenKeys.has(`${back.get(r.campaignId)}|${r.action}|${r.day}`)).map((r) => r.id);
  for (const part of chunk(stale)) await db.delete(adsDailyConversion).where(inArray(adsDailyConversion.id, part));
}

export async function upsertDailyConversion(tenantId: string, accountId: string, rows: DailyConversionRow[], ids: Map<string, string>, partial = false): Promise<number> {
  const now = new Date();
  const values = rows
    .filter((r) => ids.has(r.campaignNativeId))
    .map((r) => ({
      tenantId,
      accountId,
      campaignId: ids.get(r.campaignNativeId)!,
      conversionAction: r.conversionAction.slice(0, 200),
      day: r.day,
      conversions: dec4(r.conversions),
      allConversions: dec4(r.allConversions),
      conversionsValue: money(r.conversionsValue),
      conversionsByConvDate: dec4(r.conversionsByConvDate),
      allConversionsByConvDate: dec4(r.allConversionsByConvDate),
      syncedAt: now
    }));
  for (const part of chunk(values)) {
    await db
      .insert(adsDailyConversion)
      .values(part)
      .onConflictDoUpdate({
        target: [adsDailyConversion.campaignId, adsDailyConversion.conversionAction, adsDailyConversion.day],
        set: partial
          ? {
              conversions: sql`coalesce(excluded.conversions, ${adsDailyConversion.conversions})`,
              allConversions: sql`coalesce(excluded.all_conversions, ${adsDailyConversion.allConversions})`,
              conversionsValue: sql`coalesce(excluded.conversions_value, ${adsDailyConversion.conversionsValue})`,
              conversionsByConvDate: sql`coalesce(excluded.conversions_by_conv_date, ${adsDailyConversion.conversionsByConvDate})`,
              allConversionsByConvDate: sql`coalesce(excluded.all_conversions_by_conv_date, ${adsDailyConversion.allConversionsByConvDate})`,
              syncedAt: sql`excluded.synced_at`
            }
          : { conversions: sql`excluded.conversions`, allConversions: sql`excluded.all_conversions`, conversionsValue: sql`excluded.conversions_value`, conversionsByConvDate: sql`excluded.conversions_by_conv_date`, allConversionsByConvDate: sql`excluded.all_conversions_by_conv_date`, syncedAt: sql`excluded.synced_at` }
      });
  }
  return values.length;
}

export async function upsertCoverage(tenantId: string, accountId: string, rows: { day: string; complete: boolean; controlCost: number | null; controlImpressions: number | null; rowsCost: number; rowsImpressions: number; note: string | null }[]): Promise<void> {
  const now = new Date();
  for (const part of chunk(rows)) {
    await db
      .insert(adsDailyCoverage)
      .values(part.map((r) => ({ tenantId, accountId, day: r.day, syncedAt: now, complete: r.complete, controlCost: money(r.controlCost), controlImpressions: r.controlImpressions, rowsCost: money(r.rowsCost), rowsImpressions: r.rowsImpressions, note: r.note })))
      .onConflictDoUpdate({
        target: [adsDailyCoverage.accountId, adsDailyCoverage.day],
        set: { syncedAt: sql`excluded.synced_at`, complete: sql`excluded.complete`, controlCost: sql`excluded.control_cost`, controlImpressions: sql`excluded.control_impressions`, rowsCost: sql`excluded.rows_cost`, rowsImpressions: sql`excluded.rows_impressions`, note: sql`excluded.note` }
      });
  }
}

export async function coverageRows(accountId: string, from: string, to: string): Promise<{ day: string; complete: boolean }[]> {
  return db
    .select({ day: adsDailyCoverage.day, complete: adsDailyCoverage.complete })
    .from(adsDailyCoverage)
    .where(and(eq(adsDailyCoverage.accountId, accountId), gte(adsDailyCoverage.day, from), sql`${adsDailyCoverage.day} <= ${to}`));
}

export async function upsertHourly(tenantId: string, accountId: string, day: string, rows: HourlyRow[], ids: Map<string, string>): Promise<number> {
  const now = new Date();
  const values = rows
    .filter((r) => ids.has(r.nativeId))
    .map((r) => ({ tenantId, accountId, campaignId: ids.get(r.nativeId)!, day, hour: r.hour, impressions: r.impressions, clicks: r.clicks, cost: money(r.cost)!, conversions: dec4(r.conversions), syncedAt: now }));
  for (const part of chunk(values)) {
    await db
      .insert(adsHourlyCampaign)
      .values(part)
      .onConflictDoUpdate({
        target: [adsHourlyCampaign.campaignId, adsHourlyCampaign.day, adsHourlyCampaign.hour],
        set: { impressions: sql`excluded.impressions`, clicks: sql`excluded.clicks`, cost: sql`excluded.cost`, conversions: sql`excluded.conversions`, syncedAt: sql`excluded.synced_at` }
      });
  }
  return values.length;
}

/**
 * Lote 6C (R11): las políticas por grupo y día se guardan 180 días (las reglas miran los últimos días; sin purga crecían sin
 * fin). La registra la limpieza semanal del núcleo (registerRetention en register.ts). Devuelve las filas borradas.
 */
export const POLICY_KEEP_DAYS = 180;
export async function purgePolicyDays(tenantId: string, before: string): Promise<number> {
  const r = await db.delete(adsAdGroupPolicyDaily).where(and(eq(adsAdGroupPolicyDaily.tenantId, tenantId), lt(adsAdGroupPolicyDaily.day, before))).returning({ id: adsAdGroupPolicyDaily.id });
  return r.length;
}

/** El dato horario se guarda 60 días. */
export async function purgeHourly(accountId: string, before: string): Promise<void> {
  await db.delete(adsHourlyCampaign).where(and(eq(adsHourlyCampaign.accountId, accountId), lt(adsHourlyCampaign.day, before)));
}

// --- Fotos de estado y políticas (la peor del día, R5 menor 15) ------------------------------------------------------

const RANK: Record<string, number> = { NOT_ELIGIBLE: 4, REMOVED: 4, PAUSED: 3, LIMITED: 2, LEARNING: 1, PENDING: 1, ELIGIBLE: 0 };
export function worseStatus(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return (RANK[b] ?? 0) > (RANK[a] ?? 0) ? b : a;
}

export async function upsertStatusDaily(tenantId: string, accountId: string, day: string, rows: StatusRow[], ids: Map<string, string>): Promise<void> {
  const existing = await db
    .select({ campaignId: adsCampaignStatusDaily.campaignId, worst: adsCampaignStatusDaily.worstPrimaryStatus })
    .from(adsCampaignStatusDaily)
    .where(and(eq(adsCampaignStatusDaily.accountId, accountId), eq(adsCampaignStatusDaily.day, day)));
  const prevWorst = new Map(existing.map((e) => [e.campaignId, e.worst]));
  const now = new Date();
  const values = rows
    .filter((r) => ids.has(r.nativeId))
    .map((r) => {
      const campaignId = ids.get(r.nativeId)!;
      return { tenantId, accountId, campaignId, day, status: r.status, primaryStatus: r.primaryStatus, primaryStatusReasons: r.primaryStatusReasons, servingStatus: r.servingStatus, biddingStatus: r.biddingStatus, budgetAmount: money(r.budgetAmount), observations: 1, worstPrimaryStatus: worseStatus(prevWorst.get(campaignId) ?? null, r.primaryStatus), updatedAt: now };
    });
  for (const part of chunk(values)) {
    await db
      .insert(adsCampaignStatusDaily)
      .values(part)
      .onConflictDoUpdate({
        target: [adsCampaignStatusDaily.campaignId, adsCampaignStatusDaily.day],
        set: {
          status: sql`excluded.status`,
          primaryStatus: sql`excluded.primary_status`,
          primaryStatusReasons: sql`excluded.primary_status_reasons`,
          servingStatus: sql`excluded.serving_status`,
          // Mejora D2: si la consulta aislada de Smart Bidding falló (null), se conserva lo ya visto hoy.
          biddingStatus: sql`coalesce(excluded.bidding_status, ${adsCampaignStatusDaily.biddingStatus})`,
          budgetAmount: sql`excluded.budget_amount`,
          observations: sql`${adsCampaignStatusDaily.observations} + 1`,
          worstPrimaryStatus: sql`excluded.worst_primary_status`,
          updatedAt: sql`excluded.updated_at`
        }
      });
  }
}

export async function upsertPolicyDaily(tenantId: string, accountId: string, day: string, rows: AdGroupPolicy[], ids: Map<string, string>): Promise<void> {
  const now = new Date();
  const values = rows.map((r) => ({
    tenantId,
    accountId,
    campaignId: ids.get(r.campaignNativeId) ?? null,
    entityKind: 'ad_group',
    adGroupNativeId: r.adGroupNativeId,
    name: r.name,
    adGroupStatus: r.status,
    day,
    adsTotal: r.adsTotal,
    adsApproved: r.adsApproved,
    adsLimited: r.adsLimited,
    adsDisapproved: r.adsDisapproved,
    keywordsDisapproved: r.keywordsDisapproved,
    updatedAt: now
  }));
  for (const part of chunk(values)) {
    await db
      .insert(adsAdGroupPolicyDaily)
      .values(part)
      .onConflictDoUpdate({
        target: [adsAdGroupPolicyDaily.accountId, adsAdGroupPolicyDaily.entityKind, adsAdGroupPolicyDaily.adGroupNativeId, adsAdGroupPolicyDaily.day],
        set: {
          name: sql`excluded.name`,
          adGroupStatus: sql`excluded.ad_group_status`,
          adsTotal: sql`GREATEST(${adsAdGroupPolicyDaily.adsTotal}, excluded.ads_total)`,
          adsApproved: sql`LEAST(${adsAdGroupPolicyDaily.adsApproved}, excluded.ads_approved)`,
          adsLimited: sql`GREATEST(${adsAdGroupPolicyDaily.adsLimited}, excluded.ads_limited)`,
          adsDisapproved: sql`GREATEST(${adsAdGroupPolicyDaily.adsDisapproved}, excluded.ads_disapproved)`,
          keywordsDisapproved: sql`GREATEST(${adsAdGroupPolicyDaily.keywordsDisapproved}, excluded.keywords_disapproved)`,
          updatedAt: sql`excluded.updated_at`
        }
      });
  }
}

// --- Historial de cambios ---------------------------------------------------------------------------------------------

export async function insertChangeEvents(rows: (typeof adsChangeEvents.$inferInsert)[]): Promise<number> {
  let n = 0;
  for (const part of chunk(rows)) {
    const r = await db.insert(adsChangeEvents).values(part).onConflictDoNothing().returning({ id: adsChangeEvents.id });
    n += r.length;
  }
  return n;
}

export async function lastChangeEvents(tenantId: string, limit = 20): Promise<{ accountName: string | null; changeAt: Date; userEmail: string | null; actorClass: string; resourceType: string | null; operation: string | null }[]> {
  return db
    .select({ accountName: adsAccounts.name, changeAt: adsChangeEvents.changeAt, userEmail: adsChangeEvents.userEmail, actorClass: adsChangeEvents.actorClass, resourceType: adsChangeEvents.resourceType, operation: adsChangeEvents.operation })
    .from(adsChangeEvents)
    .innerJoin(adsAccounts, eq(adsAccounts.id, adsChangeEvents.accountId))
    .where(eq(adsChangeEvents.tenantId, tenantId))
    .orderBy(desc(adsChangeEvents.changeAt))
    .limit(limit);
}

// --- URL de destino ---------------------------------------------------------------------------------------------------

export async function upsertLandingUrls(tenantId: string, accountId: string, rows: { urlNormalized: string; url: string; origins: string[]; campaignNativeIds: string[]; cost7d: number; clicks7d: number }[]): Promise<void> {
  const now = new Date();
  for (const part of chunk(rows)) {
    await db
      .insert(adsLandingUrls)
      .values(part.map((r) => ({ tenantId, accountId, urlNormalized: r.urlNormalized, url: r.url, origins: r.origins, campaignNativeIds: r.campaignNativeIds, cost7d: money(r.cost7d), clicks7d: r.clicks7d, lastSeenAt: now })))
      .onConflictDoUpdate({
        target: [adsLandingUrls.accountId, adsLandingUrls.urlNormalized],
        set: { url: sql`excluded.url`, origins: sql`excluded.origins`, campaignNativeIds: sql`excluded.campaign_native_ids`, cost7d: sql`excluded.cost_7d`, clicks7d: sql`excluded.clicks_7d`, lastSeenAt: sql`excluded.last_seen_at` }
      });
  }
  // Las que ya no tienen gasto en 7 días se quedan (con su historia), con gasto 0.
  const seen = rows.map((r) => r.urlNormalized);
  await db
    .update(adsLandingUrls)
    .set({ cost7d: '0.00', clicks7d: 0 })
    .where(and(eq(adsLandingUrls.accountId, accountId), seen.length ? sql`${adsLandingUrls.urlNormalized} NOT IN (${sql.join(seen.map((s) => sql`${s}`), sql`, `)})` : sql`true`));
}

// --- Resúmenes para pantallas y salud ---------------------------------------------------------------------------------

export async function accountTotals(tenantId: string): Promise<Map<string, { campaigns: number; days: number; firstDay: string | null; lastDay: string | null; cost30: number; lastCoverage: string | null }>> {
  const rows = await db.execute<{ account_id: string; campaigns: number; days: number; first_day: string | null; last_day: string | null; cost30: string | null; last_cov: string | null }>(sql`
    SELECT a.id AS account_id,
      (SELECT count(*)::int FROM ads_campaigns c WHERE c.account_id = a.id) AS campaigns,
      (SELECT count(DISTINCT d.day)::int FROM ads_daily_campaign d WHERE d.account_id = a.id) AS days,
      (SELECT min(d.day)::text FROM ads_daily_campaign d WHERE d.account_id = a.id) AS first_day,
      (SELECT max(d.day)::text FROM ads_daily_campaign d WHERE d.account_id = a.id) AS last_day,
      (SELECT sum(d.cost)::text FROM ads_daily_campaign d WHERE d.account_id = a.id AND d.day >= (current_date - 30)) AS cost30,
      (SELECT max(v.day)::text FROM ads_daily_coverage v WHERE v.account_id = a.id AND v.complete) AS last_cov
    FROM ads_accounts a WHERE a.tenant_id = ${tenantId}`);
  return new Map([...rows].map((r) => [r.account_id, { campaigns: Number(r.campaigns), days: Number(r.days), firstDay: r.first_day, lastDay: r.last_day, cost30: Number(r.cost30 ?? 0), lastCoverage: r.last_cov }]));
}

// --- Lote 5A (D5): cuota de impresiones de la ventana entera (ads_campaign_share) ----------------------------------------

const shareNum = (v: string | null) => (v === null || v === undefined ? null : Number(v));
/** Días de fotos de cuota que se guardan (la tendencia usa las 8 semanas de días; la foto es la cifra de Google). */
export const SHARE_KEEP_DAYS = 400;

/** Último día con foto de cuota de la cuenta (para hacer la foto una vez al día). */
export async function lastShareSnapshotDay(accountId: string): Promise<string | null> {
  const [r] = await db.select({ day: sql<string | null>`max(${adsCampaignShare.snapshotDay})::text` }).from(adsCampaignShare).where(eq(adsCampaignShare.accountId, accountId));
  return r?.day ?? null;
}

/** Guarda la foto de una ventana (encima si se repite el mismo día) y borra las de más de 400 días de esta cuenta. */
export async function saveCampaignShare(tenantId: string, accountId: string, snapshotDay: string, windowDays: 7 | 30, from: string, to: string, rows: CampaignShareRow[]): Promise<number> {
  const values = rows.map((r) => ({ tenantId, accountId, campaignNativeId: r.nativeId.slice(0, 24), snapshotDay, windowDays, windowFrom: from, windowTo: to, impressions: Math.round(r.impressions), clicks: Math.round(r.clicks), impressionShare: dec4(r.is), budgetLost: dec4(r.budgetLost), rankLost: dec4(r.rankLost), topShare: dec4(r.top), absTopShare: dec4(r.absTop), exactMatchShare: dec4(r.exact), clickShare: dec4(r.clickShare), syncedAt: new Date() }));
  for (const part of chunk(values)) {
    await db
      .insert(adsCampaignShare)
      .values(part)
      .onConflictDoUpdate({
        target: [adsCampaignShare.accountId, adsCampaignShare.campaignNativeId, adsCampaignShare.windowDays, adsCampaignShare.snapshotDay],
        set: { windowFrom: sql`excluded.window_from`, windowTo: sql`excluded.window_to`, impressions: sql`excluded.impressions`, clicks: sql`excluded.clicks`, impressionShare: sql`excluded.impression_share`, budgetLost: sql`excluded.budget_lost`, rankLost: sql`excluded.rank_lost`, topShare: sql`excluded.top_share`, absTopShare: sql`excluded.abs_top_share`, exactMatchShare: sql`excluded.exact_match_share`, clickShare: sql`excluded.click_share`, syncedAt: sql`excluded.synced_at` }
      });
  }
  await db.delete(adsCampaignShare).where(and(eq(adsCampaignShare.accountId, accountId), lt(adsCampaignShare.snapshotDay, addDays(snapshotDay, -SHARE_KEEP_DAYS))));
  return values.length;
}

/**
 * La última foto de cada campaña para una ventana (7 o 30 días). Con `range`, la última de esas fechas exactas: se filtra antes
 * del DISTINCT ON para que una foto posterior de otra ventana no la tape. Sin `range`, la más reciente (consumidores sin migrar).
 */
export async function latestShareSnapshots(tenantId: string, accountId: string, windowDays: 7 | 30, range?: { from: string; to: string }): Promise<Map<string, ShareSnapshot>> {
  const rangeFilter = range ? sql`AND window_from = ${range.from}::date AND window_to = ${range.to}::date` : sql``;
  const rows = await db.execute<{ campaign_native_id: string; snapshot_day: string; window_days: number; window_from: string; window_to: string; impressions: number; clicks: number; impression_share: string | null; budget_lost: string | null; rank_lost: string | null; top_share: string | null; abs_top_share: string | null; exact_match_share: string | null; click_share: string | null }>(sql`
    SELECT DISTINCT ON (campaign_native_id) campaign_native_id, snapshot_day::text, window_days, window_from::text, window_to::text, impressions, clicks,
      impression_share, budget_lost, rank_lost, top_share, abs_top_share, exact_match_share, click_share
    FROM ${adsCampaignShare}
    WHERE tenant_id = ${tenantId} AND account_id = ${accountId} AND window_days = ${windowDays} ${rangeFilter}
    ORDER BY campaign_native_id, snapshot_day DESC`);
  return new Map(
    [...rows].map((r) => [
      r.campaign_native_id,
      { campaignNativeId: r.campaign_native_id, snapshotDay: r.snapshot_day, windowDays: Number(r.window_days), from: r.window_from, to: r.window_to, impressions: Number(r.impressions), clicks: Number(r.clicks), is: shareNum(r.impression_share), budgetLost: shareNum(r.budget_lost), rankLost: shareNum(r.rank_lost), top: shareNum(r.top_share), absTop: shareNum(r.abs_top_share), exact: shareNum(r.exact_match_share), clickShare: shareNum(r.click_share) }
    ])
  );
}

/** Días de cada campaña con sus cuotas (para agregar por elegibles cuando no hay foto, y para la tendencia de 8 semanas). */
export async function shareDays(tenantId: string, accountId: string, from: string, to: string): Promise<{ campaignNativeId: string; day: string; impressions: number; clicks: number; cost: number; conversions: number; is: number | null; budgetLost: number | null; rankLost: number | null; top: number | null }[]> {
  const rows = await db
    .select({ nativeId: adsCampaigns.nativeId, day: adsDailyCampaign.day, impressions: adsDailyCampaign.impressions, clicks: adsDailyCampaign.clicks, cost: adsDailyCampaign.cost, conversions: adsDailyCampaign.conversions, ext: adsDailyCampaign.ext })
    .from(adsDailyCampaign)
    .innerJoin(adsCampaigns, eq(adsCampaigns.id, adsDailyCampaign.campaignId))
    .where(and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from), sql`${adsDailyCampaign.day} <= ${to}`));
  const f = (e: unknown, k: string) => {
    const v = (e as Record<string, unknown> | null)?.[k];
    const x = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
    return Number.isFinite(x) ? x : null;
  };
  return rows.map((r) => ({ campaignNativeId: r.nativeId, day: r.day, impressions: Number(r.impressions ?? 0), clicks: Number(r.clicks ?? 0), cost: Number(r.cost ?? 0), conversions: Number(r.conversions ?? 0), is: f(r.ext, 'searchImpressionShare'), budgetLost: f(r.ext, 'searchBudgetLostImpressionShare'), rankLost: f(r.ext, 'searchRankLostImpressionShare'), top: f(r.ext, 'searchTopImpressionShare') }));
}

// --- Conexión OAuth (30 nov 2026, migración 0098): rutas de acceso por cuenta y estado de la conexión ------------------

/** Rutas de acceso (login-customer-id, por orden de preferencia) de las cuentas que las tienen. */
export async function loginRoutesMap(tenantId: string): Promise<Map<string, string[]>> {
  const rows = await db.select({ c: adsAccounts.customerId, l: adsAccounts.loginCustomerId, r: adsAccounts.loginRoutes }).from(adsAccounts).where(eq(adsAccounts.tenantId, tenantId));
  const out = new Map<string, string[]>();
  for (const x of rows) {
    const list = [...new Set([x.l, ...(x.r ?? [])].filter((v): v is string => Boolean(v && /^\d{10}$/.test(v))))];
    if (list.length) out.set(x.c, list);
  }
  return out;
}

/** I6: la ruta que acaba de funcionar pasa a ser la preferida (las demás quedan de alternativa). */
export async function rememberLoginRoute(tenantId: string, customerId: string, route: string, routes: string[]): Promise<void> {
  const ordered = [route, ...routes.filter((r) => r !== route)];
  await db
    .update(adsAccounts)
    .set({ loginCustomerId: route, loginRoutes: ordered, updatedAt: new Date() })
    .where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.customerId, customerId)));
}

/** Estado de la conexión OAuth: «conectada», «caducada» (Google ya no acepta el permiso) o «error». */
export async function markOAuthStatus(tenantId: string, status: 'conectada' | 'caducada' | 'error', error: string | null): Promise<void> {
  await db
    .update(adsSettings)
    .set({ oauthStatus: status, oauthError: error ? error.slice(0, 300) : null, updatedAt: new Date() })
    .where(and(eq(adsSettings.tenantId, tenantId), eq(adsSettings.connectionKind, 'oauth')));
}

/** Vacía la lista de cuentas que veía el correo desconectado (caché del descubrimiento; no toca ads_accounts). */
export async function clearOAuthDiscovery(tenantId: string): Promise<void> {
  await db.delete(adsOauthDiscovery).where(eq(adsOauthDiscovery.tenantId, tenantId));
}
