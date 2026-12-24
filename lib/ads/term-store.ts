import 'server-only';

// Módulo Google Ads · lote de términos: lectura y escritura de las tablas ads_term* (paso 4; sin lógica de negocio).
// Todas las consultas filtran por tenant (defensa en profundidad, como el resto del módulo).
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsChangeEvents, adsDailyCampaign, adsTermAccounts, adsTermBatches, adsTermDaily, adsTermProposals, adsTermRules, adsTerms, users, type AdsTermAccountRow, type AdsTermBatchRow, type AdsTermProposalRow } from '@/lib/db/schema';
import type { TermDayRow } from '@/lib/ads/term-rules';

const n = (v: unknown) => Number(v ?? 0);

// --- Estado por cuenta ------------------------------------------------------------------------------------------------

export async function termAccount(tenantId: string, accountId: string): Promise<AdsTermAccountRow | null> {
  const [r] = await db.select().from(adsTermAccounts).where(and(eq(adsTermAccounts.tenantId, tenantId), eq(adsTermAccounts.accountId, accountId))).limit(1);
  return r ?? null;
}

export async function patchTermAccount(tenantId: string, accountId: string, patch: Partial<typeof adsTermAccounts.$inferInsert>): Promise<void> {
  await db
    .insert(adsTermAccounts)
    .values({ tenantId, accountId, ...patch, updatedAt: new Date() })
    .onConflictDoUpdate({ target: adsTermAccounts.accountId, set: { ...patch, updatedAt: new Date() } });
}

// --- Filas diarias ----------------------------------------------------------------------------------------------------

/** Sustituye las filas de un origen en un rango de días (Google corrige días recientes: lo que ya no está, se va). */
export async function replaceTermDays(tenantId: string, accountId: string, source: 'busqueda' | 'pmax', from: string, to: string, rows: TermDayRow[]): Promise<number> {
  return db.transaction(async (tx) => {
  // En una transacción con candado por cuenta (revisor, importante 4): nadie lee días a medio sustituir.
  await lockAccount(tx, accountId);
  await tx.delete(adsTermDaily).where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), eq(adsTermDaily.source, source), gte(adsTermDaily.day, from), lte(adsTermDaily.day, to)));
  // Una fila por clave única (la API puede repetir término × grupo × día si cambia el estado): se suman.
  const byKey = new Map<string, TermDayRow>();
  for (const r of rows) {
    const k = `${r.campaignNativeId}|${r.adGroupNativeId}|${r.term}|${r.day}`;
    const e = byKey.get(k);
    if (e) {
      e.impressions += r.impressions;
      e.clicks += r.clicks;
      e.cost += r.cost;
      e.conversions += r.conversions;
    } else byKey.set(k, { ...r });
  }
  const list = [...byKey.values()];
  for (let i = 0; i < list.length; i += 500) {
    await tx.insert(adsTermDaily).values(
      list.slice(i, i + 500).map((r) => ({ tenantId, accountId, source, campaignNativeId: r.campaignNativeId.slice(0, 24), adGroupNativeId: r.adGroupNativeId.slice(0, 24), term: r.term.slice(0, 300), termNorm: r.termNorm.slice(0, 300), day: r.day, status: r.status?.slice(0, 20) ?? null, impressions: Math.round(r.impressions), clicks: Math.round(r.clicks), cost: r.cost.toFixed(2), conversions: r.conversions.toFixed(4) }))
    ).onConflictDoNothing();
  }
  return list.length;
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Candado de transacción por cuenta para los términos (descarga y lote no se pisan). */
async function lockAccount(tx: Tx, accountId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'ads_terminos:' + accountId}))`);
}

export async function termRows(tenantId: string, accountId: string, from?: string, termNorms?: string[]): Promise<TermDayRow[]> {
  if (termNorms && !termNorms.length) return [];
  const rows = await db
    .select()
    .from(adsTermDaily)
    .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), from ? gte(adsTermDaily.day, from) : undefined, termNorms ? inArray(adsTermDaily.termNorm, termNorms.slice(0, 5000)) : undefined));
  return rows.map((r) => ({ source: r.source as 'busqueda' | 'pmax', campaignNativeId: r.campaignNativeId, adGroupNativeId: r.adGroupNativeId, term: r.term, termNorm: r.termNorm, day: r.day, status: r.status, impressions: r.impressions, clicks: r.clicks, cost: n(r.cost), conversions: n(r.conversions) }));
}

/**
 * Conversiones de cada término ANTES de un día (relleno de meses antiguos, 24 dic 2026), ya sumadas en la base. El lote las usa solo
 * para proteger: lo que convirtió hace meses no se propone como negativa. No lee filas sueltas (una cuenta grande tiene cientos de miles).
 */
export async function termConversionsBefore(tenantId: string, accountId: string, before: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ t: adsTermDaily.termNorm, conv: sql<string>`sum(${adsTermDaily.conversions})` })
    .from(adsTermDaily)
    .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), sql`${adsTermDaily.day} < ${before}`))
    .groupBy(adsTermDaily.termNorm)
    .having(sql`sum(${adsTermDaily.conversions}) > 0`);
  return new Map(rows.map((r) => [r.t, n(r.conv)]));
}

/**
 * Lote 6A (vista de fragmentos, G6): gasto, clics y conversiones por término en un periodo, ya sumados en la base (una fila
 * por término, no por día ni por grupo). Solo Búsqueda y PMax guardados; nada de Google.
 */
export async function termTotals(tenantId: string, accountId: string, from: string, to: string): Promise<{ termNorm: string; cost: number; clicks: number; conversions: number }[]> {
  const rows = await db
    .select({ t: adsTermDaily.termNorm, cost: sql<string>`sum(${adsTermDaily.cost})`, clicks: sql<number>`sum(${adsTermDaily.clicks})::int`, conv: sql<string>`sum(${adsTermDaily.conversions})` })
    .from(adsTermDaily)
    .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), gte(adsTermDaily.day, from), lte(adsTermDaily.day, to)))
    .groupBy(adsTermDaily.termNorm);
  return rows.map((r) => ({ termNorm: r.t, cost: n(r.cost), clicks: n(r.clicks), conversions: n(r.conv) }));
}

/**
 * Lote 6C (auditoría «negativas que bloquean», G6): términos que convirtieron en el periodo, por campaña (lo guardado del
 * lote de términos; sin Google). Sirve para ver si una negativa YA PUESTA bloquea algo que vendía.
 */
export async function convertingTerms(tenantId: string, accountId: string, from: string): Promise<{ campaignNativeId: string; termNorm: string; term: string; conversions: number; cost: number }[]> {
  const rows = await db
    .select({ c: adsTermDaily.campaignNativeId, t: adsTermDaily.termNorm, term: sql<string>`max(${adsTermDaily.term})`, conv: sql<string>`sum(${adsTermDaily.conversions})`, cost: sql<string>`sum(${adsTermDaily.cost})` })
    .from(adsTermDaily)
    .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), gte(adsTermDaily.day, from)))
    .groupBy(adsTermDaily.campaignNativeId, adsTermDaily.termNorm)
    .having(sql`sum(${adsTermDaily.conversions}) > 0`);
  return rows.map((r) => ({ campaignNativeId: r.c, termNorm: r.t, term: r.term, conversions: n(r.conv), cost: n(r.cost) }));
}

export async function purgeTermDays(tenantId: string, accountId: string, before: string): Promise<void> {
  await db.delete(adsTermDaily).where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), sql`${adsTermDaily.day} < ${before}`));
}

/** Primer día en que se vio cada término (lo guardado). */
export async function firstSeenMap(tenantId: string, accountId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ t: adsTermDaily.termNorm, d: sql<string>`min(${adsTermDaily.day})::text` })
    .from(adsTermDaily)
    .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId)))
    .groupBy(adsTermDaily.termNorm);
  return new Map(rows.map((r) => [r.t, r.d]));
}

// --- Campañas y gasto de la cuenta --------------------------------------------------------------------------------------

export async function campaignInfo(tenantId: string, accountId: string): Promise<Map<string, { name: string | null; channelType: string | null }>> {
  const rows = await db.select({ id: adsCampaigns.nativeId, name: adsCampaigns.name, ch: adsCampaigns.channelType }).from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId)));
  return new Map(rows.map((r) => [r.id, { name: r.name, channelType: r.ch }]));
}

export async function campaignDaily(tenantId: string, accountId: string, from: string): Promise<{ campaignNativeId: string; day: string; cost: number; conversions: number; clicks: number; channelType: string | null }[]> {
  const rows = await db
    .select({ id: adsCampaigns.nativeId, ch: adsCampaigns.channelType, day: adsDailyCampaign.day, cost: adsDailyCampaign.cost, conv: adsDailyCampaign.conversions, clicks: adsDailyCampaign.clicks })
    .from(adsDailyCampaign)
    .innerJoin(adsCampaigns, eq(adsCampaigns.id, adsDailyCampaign.campaignId))
    .where(and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from)));
  return rows.map((r) => ({ campaignNativeId: r.id, day: r.day, cost: n(r.cost), conversions: n(r.conv), clicks: n(r.clicks), channelType: r.ch }));
}

// --- Términos (clasificación) -------------------------------------------------------------------------------------------

export async function termStates(tenantId: string, accountId: string): Promise<Map<string, { similarity: number | null; similarityRef: string | null }>> {
  const rows = await db.select({ t: adsTerms.termNorm, s: adsTerms.similarity, r: adsTerms.similarityRef }).from(adsTerms).where(and(eq(adsTerms.tenantId, tenantId), eq(adsTerms.accountId, accountId)));
  return new Map(rows.map((r) => [r.t, { similarity: r.s === null ? null : n(r.s), similarityRef: r.r }]));
}

export async function upsertTerms(rows: (typeof adsTerms.$inferInsert)[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 300) {
    await db
      .insert(adsTerms)
      .values(rows.slice(i, i + 300))
      .onConflictDoUpdate({
        target: [adsTerms.accountId, adsTerms.termNorm],
        set: {
          firstSeenDay: sql`excluded.first_seen_day`,
          lastSeenDay: sql`excluded.last_seen_day`,
          matchSources: sql`CASE WHEN jsonb_array_length(excluded.match_sources) > 0 THEN excluded.match_sources ELSE ${adsTerms.matchSources} END`,
          excluded: sql`excluded.excluded`,
          motive: sql`excluded.motive`,
          motiveMethod: sql`excluded.motive_method`,
          protected: sql`excluded.protected`,
          protectedReason: sql`excluded.protected_reason`,
          similarity: sql`coalesce(excluded.similarity, ${adsTerms.similarity})`,
          similarityRef: sql`coalesce(excluded.similarity_ref, ${adsTerms.similarityRef})`,
          judge: sql`coalesce(excluded.judge, ${adsTerms.judge})`,
          stats: sql`excluded.stats`,
          updatedAt: sql`now()`
        }
      });
  }
}

export async function setMatchSources(tenantId: string, accountId: string, map: Map<string, string[]>): Promise<void> {
  for (const [t, s] of map) await db.update(adsTerms).set({ matchSources: s.slice(0, 5) }).where(and(eq(adsTerms.tenantId, tenantId), eq(adsTerms.accountId, accountId), eq(adsTerms.termNorm, t)));
}

export async function matchSourcesOf(tenantId: string, accountId: string): Promise<Map<string, string[]>> {
  const rows = await db.select({ t: adsTerms.termNorm, s: adsTerms.matchSources }).from(adsTerms).where(and(eq(adsTerms.tenantId, tenantId), eq(adsTerms.accountId, accountId)));
  return new Map(rows.map((r) => [r.t, r.s ?? []]));
}

// --- Listas de la cuenta ----------------------------------------------------------------------------------------------

export async function termRules(tenantId: string, accountId: string): Promise<{ id: string; kind: string; value: string; valueNorm: string }[]> {
  return db.select({ id: adsTermRules.id, kind: adsTermRules.kind, value: adsTermRules.value, valueNorm: adsTermRules.valueNorm }).from(adsTermRules).where(and(eq(adsTermRules.tenantId, tenantId), eq(adsTermRules.accountId, accountId))).orderBy(asc(adsTermRules.value));
}

export async function addTermRule(values: typeof adsTermRules.$inferInsert): Promise<void> {
  await db.insert(adsTermRules).values(values).onConflictDoNothing();
}

export async function deleteTermRule(tenantId: string, id: string): Promise<boolean> {
  const r = await db.delete(adsTermRules).where(and(eq(adsTermRules.tenantId, tenantId), eq(adsTermRules.id, id))).returning({ id: adsTermRules.id });
  return r.length > 0;
}

// --- Lotes y propuestas -------------------------------------------------------------------------------------------------

// Resumen: solo el recuento del lote abierto de esta cuenta, sin textos ni datos de otras cuentas.
export async function pendingTermBatch(tenantId:string, accountId:string) {
  const b=adsTermBatches, t=adsTermProposals;
  const [row]=await db.select({periodFrom:b.periodFrom,periodTo:b.periodTo,
    pending:sql<number>`count(${t.id})::int`}).from(b)
    .leftJoin(t,and(eq(t.batchId,b.id),eq(t.tenantId,tenantId),eq(t.accountId,accountId),
      eq(t.decision,'pendiente'),isNull(t.appliedAt)))
    .where(and(eq(b.tenantId,tenantId),eq(b.accountId,accountId),eq(b.status,'abierto')))
    .groupBy(b.id).orderBy(desc(b.createdAt)).limit(1);
  return row??null;
}

export async function openBatch(tenantId: string, accountId: string): Promise<AdsTermBatchRow | null> {
  const [r] = await db.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.accountId, accountId), eq(adsTermBatches.status, 'abierto'))).orderBy(desc(adsTermBatches.createdAt)).limit(1);
  return r ?? null;
}

export async function lastBatch(tenantId: string, accountId: string): Promise<AdsTermBatchRow | null> {
  const [r] = await db.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.accountId, accountId))).orderBy(desc(adsTermBatches.createdAt)).limit(1);
  return r ?? null;
}

export async function getBatch(tenantId: string, id: string): Promise<AdsTermBatchRow | null> {
  const [r] = await db.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.id, id))).limit(1);
  return r ?? null;
}

export async function insertBatch(values: typeof adsTermBatches.$inferInsert): Promise<string> {
  const [r] = await db.insert(adsTermBatches).values(values).returning({ id: adsTermBatches.id });
  return r.id;
}

export async function updateBatch(tenantId: string, id: string, patch: Partial<typeof adsTermBatches.$inferInsert>): Promise<void> {
  await db.update(adsTermBatches).set(patch).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.id, id)));
}

export async function insertProposals(rows: (typeof adsTermProposals.$inferInsert)[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 300) await db.insert(adsTermProposals).values(rows.slice(i, i + 300));
}

export type ProposalRow = AdsTermProposalRow & { decidedByName?: string | null };
export async function batchProposals(tenantId: string, batchId: string): Promise<ProposalRow[]> {
  const rows = await db
    .select({ p: adsTermProposals, who: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(adsTermProposals)
    .leftJoin(users, eq(users.id, adsTermProposals.decidedBy))
    .where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.batchId, batchId)))
    .orderBy(desc(adsTermProposals.cost));
  return rows.map((r) => ({ ...r.p, decidedByName: r.who }));
}

export async function proposalsByIds(tenantId: string, ids: string[]): Promise<AdsTermProposalRow[]> {
  if (!ids.length) return [];
  return db.select().from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, tenantId), inArray(adsTermProposals.id, ids)));
}

export async function updateProposals(tenantId: string, ids: string[], patch: Partial<typeof adsTermProposals.$inferInsert>): Promise<void> {
  if (!ids.length) return;
  await db.update(adsTermProposals).set(patch).where(and(eq(adsTermProposals.tenantId, tenantId), inArray(adsTermProposals.id, ids)));
}

/** Propuestas de la cuenta de los últimos `days` días (sacadas, aplicadas y decididas: memoria del lote y del juez). */
export async function recentProposals(tenantId: string, accountId: string, since: Date): Promise<AdsTermProposalRow[]> {
  return db.select().from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.accountId, accountId), gte(adsTermProposals.createdAt, since))).orderBy(desc(adsTermProposals.createdAt));
}

/** Negativas aplicadas de la cuenta (cualquier fecha): no se vuelven a proponer y las de revisión a 6 meses vuelven. */
export async function appliedProposals(tenantId: string, accountId: string): Promise<AdsTermProposalRow[]> {
  return db.select().from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.accountId, accountId), isNotNull(adsTermProposals.appliedAt)));
}

/** Pendientes o aprobadas sin aplicar (para el cierre por historial). */
export async function unappliedProposals(tenantId: string, accountId: string): Promise<AdsTermProposalRow[]> {
  return db
    .select()
    .from(adsTermProposals)
    .innerJoin(adsTermBatches, eq(adsTermBatches.id, adsTermProposals.batchId))
    .where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.accountId, accountId), isNull(adsTermProposals.appliedAt), inArray(adsTermProposals.decision, ['pendiente', 'aprobada']), eq(adsTermProposals.kind, 'negativa'), inArray(adsTermBatches.status, ['abierto', 'cerrado'])))
    .then((rows) => rows.map((r) => r.ads_term_proposals));
}

export async function countPending(tenantId: string, batchId: string): Promise<number> {
  const [r] = await db.select({ c: sql<number>`count(*)::int` }).from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.batchId, batchId), eq(adsTermProposals.decision, 'pendiente'), isNull(adsTermProposals.appliedAt)));
  return r?.c ?? 0;
}

/** Cambios del historial de una cuenta desde una fecha que crean criterios (para el cierre automático). */
export async function criterionEventsSince(tenantId: string, accountId: string, since: Date): Promise<{ eventResourceName: string; changeAt: Date; userEmail: string | null; resourceType: string | null; operation: string | null; campaignNativeId: string | null; newValue: Record<string, unknown> | null; changedResource: string | null }[]> {
  return db
    .select({ eventResourceName: adsChangeEvents.eventResourceName, changeAt: adsChangeEvents.changeAt, userEmail: adsChangeEvents.userEmail, resourceType: adsChangeEvents.resourceType, operation: adsChangeEvents.operation, campaignNativeId: adsChangeEvents.campaignNativeId, newValue: adsChangeEvents.newValue, changedResource: adsChangeEvents.changedResource })
    .from(adsChangeEvents)
    .where(and(eq(adsChangeEvents.tenantId, tenantId), eq(adsChangeEvents.accountId, accountId), gte(adsChangeEvents.changeAt, since), inArray(adsChangeEvents.resourceType, ['CAMPAIGN_CRITERION', 'AD_GROUP_CRITERION']), eq(adsChangeEvents.operation, 'CREATE')));
}

/** Lotes abiertos de todas las cuentas (para Hoy y Cartera). */
export async function openBatchesSummary(tenantId: string): Promise<Map<string, { batchId: string; pending: number; createdAt: Date }>> {
  const rows = await db
    .select({ accountId: adsTermBatches.accountId, batchId: adsTermBatches.id, createdAt: adsTermBatches.createdAt, pending: sql<number>`(SELECT count(*)::int FROM ads_term_proposals p WHERE p.batch_id = ${adsTermBatches.id} AND p.decision = 'pendiente' AND p.applied_at IS NULL)` })
    .from(adsTermBatches)
    .where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.status, 'abierto')));
  return new Map(rows.map((r) => [r.accountId, { batchId: r.batchId, pending: r.pending, createdAt: r.createdAt }]));
}

/**
 * Crea el lote nuevo, deja el abierto como sustituido e inserta las propuestas, todo o nada y con candado por cuenta
 * (revisor, importante 3). «build» recibe lo aprobado sin aplicar del lote abierto, leído DENTRO de la transacción.
 */
export async function commitBatch(tenantId: string, accountId: string, values: typeof adsTermBatches.$inferInsert, now: Date, build: (batchId: string, carried: AdsTermProposalRow[]) => (typeof adsTermProposals.$inferInsert)[]): Promise<{ batchId: string; rows: (typeof adsTermProposals.$inferInsert)[] }> {
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    const [old] = await tx.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.accountId, accountId), eq(adsTermBatches.status, 'abierto')));
    const carried = old ? await tx.select().from(adsTermProposals).where(and(eq(adsTermProposals.batchId, old.id), eq(adsTermProposals.decision, 'aprobada'), isNull(adsTermProposals.appliedAt))) : [];
    if (old) await tx.update(adsTermBatches).set({ status: 'sustituido', closedAt: now }).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.status, 'abierto'), eq(adsTermBatches.accountId, accountId)));
    const [b] = await tx.insert(adsTermBatches).values(values).returning({ id: adsTermBatches.id });
    const rows = build(b.id, carried);
    for (let i = 0; i < rows.length; i += 300) await tx.insert(adsTermProposals).values(rows.slice(i, i + 300));
    return { batchId: b.id, rows };
  });
}

/**
 * Lote final (revisor): «Quitar la marca» de lo pegado a mano, todo o nada y con el mismo candado por cuenta que
 * `commitBatch`. Dentro de la transacción relee el último lote de la cuenta: si ya no es este (o está sustituido), no hace
 * nada y lo dice; si estaba cerrado, lo reabre. Devuelve los ids desmarcados, o el motivo para no hacerlo.
 */
export async function unmarkByHandInBatch(tenantId: string, accountId: string, batchId: string, prefix: string): Promise<{ ids: string[]; reason: 'no_vigente' | 'sustituido' | 'nada' | null }> {
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    const [last] = await tx.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.accountId, accountId))).orderBy(desc(adsTermBatches.createdAt)).limit(1);
    if (!last || last.id !== batchId) return { ids: [], reason: 'no_vigente' as const };
    if (last.status !== 'abierto' && last.status !== 'cerrado') return { ids: [], reason: 'sustituido' as const };
    const rows = await tx
      .select({ id: adsTermProposals.id })
      .from(adsTermProposals)
      .where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.batchId, batchId), eq(adsTermProposals.kind, 'negativa'), isNotNull(adsTermProposals.appliedAt), sql`left(${adsTermProposals.appliedEvent}, ${prefix.length}) = ${prefix}`));
    if (!rows.length) return { ids: [], reason: 'nada' as const };
    const ids = rows.map((r) => r.id);
    await tx.update(adsTermProposals).set({ appliedAt: null, appliedEvent: null, appliedByEmail: null }).where(and(eq(adsTermProposals.tenantId, tenantId), inArray(adsTermProposals.id, ids)));
    if (last.status === 'cerrado') await tx.update(adsTermBatches).set({ status: 'abierto', closedAt: null }).where(eq(adsTermBatches.id, batchId));
    return { ids, reason: null };
  });
}

/**
 * Deshacer una decisión recién tomada, todo o nada y con el candado de la cuenta (como `unmarkByHandInBatch`): lo decidido y
 * sin aplicar vuelve a «pendiente» y, si el lote se había cerrado solo al decidirlo, se reabre. Solo en el último lote.
 */
export async function undoDecisionInBatch(tenantId: string, accountId: string, batchId: string, ids: string[]): Promise<{ ids: string[]; reason: 'no_vigente' | 'nada' | null }> {
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    const [last] = await tx.select().from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.accountId, accountId))).orderBy(desc(adsTermBatches.createdAt)).limit(1);
    if (!last || last.id !== batchId || (last.status !== 'abierto' && last.status !== 'cerrado')) return { ids: [], reason: 'no_vigente' as const };
    const rows = await tx
      .update(adsTermProposals)
      .set({ decision: 'pendiente', decidedBy: null, decidedAt: null, decisionReason: null })
      .where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.batchId, batchId), inArray(adsTermProposals.id, ids), isNull(adsTermProposals.appliedAt)))
      .returning({ id: adsTermProposals.id });
    if (!rows.length) return { ids: [], reason: 'nada' as const };
    if (last.status === 'cerrado') await tx.update(adsTermBatches).set({ status: 'abierto', closedAt: null }).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.id, batchId)));
    return { ids: rows.map((r) => r.id), reason: null };
  });
}

/**
 * Modelo operativo M1, tanda 2 (13 dic 2026): las negativas seguras (riesgo R1, de campaña y sin aplicar) aún pendientes
 * de cada lote abierto, con su cuenta, para la tarjeta del piloto de Ads. Las cuentas simuladas no salen.
 */
export async function pendingSafeNegatives(tenantId: string, batchId?: string) {
  const rows = await db
    .select({
      batchId: adsTermBatches.id,
      accountId: adsTermBatches.accountId,
      periodFrom: adsTermBatches.periodFrom,
      periodTo: adsTermBatches.periodTo,
      createdAt: adsTermBatches.createdAt,
      accountName: adsAccounts.name,
      currency: adsAccounts.currency,
      clientId: adsAccounts.clientId,
      p: adsTermProposals
    })
    .from(adsTermProposals)
    .innerJoin(adsTermBatches, eq(adsTermBatches.id, adsTermProposals.batchId))
    .innerJoin(adsAccounts, eq(adsAccounts.id, adsTermBatches.accountId))
    .where(
      and(
        eq(adsTermProposals.tenantId, tenantId),
        eq(adsTermBatches.status, 'abierto'),
        eq(adsAccounts.simulated, false),
        eq(adsAccounts.tracked, true),
        eq(adsTermProposals.kind, 'negativa'),
        eq(adsTermProposals.risk, 'R1'),
        eq(adsTermProposals.level, 'campana'),
        eq(adsTermProposals.decision, 'pendiente'),
        isNull(adsTermProposals.appliedAt),
        ...(batchId ? [eq(adsTermBatches.id, batchId)] : [])
      )
    )
    .orderBy(desc(adsTermProposals.cost), asc(adsTermProposals.text));
  const out = new Map<string, { batchId: string; accountId: string; accountName: string | null; currency: string | null; clientId: string | null; periodFrom: string; periodTo: string; createdAt: Date; proposals: AdsTermProposalRow[] }>();
  for (const r of rows) {
    const b = out.get(r.batchId) ?? out.set(r.batchId, { batchId: r.batchId, accountId: r.accountId, accountName: r.accountName, currency: r.currency, clientId: r.clientId, periodFrom: String(r.periodFrom), periodTo: String(r.periodTo), createdAt: r.createdAt, proposals: [] }).get(r.batchId)!;
    b.proposals.push(r.p);
  }
  return [...out.values()];
}
