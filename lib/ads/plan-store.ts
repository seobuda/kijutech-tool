import 'server-only';

// Módulo Google Ads · lectura y escritura de planificación y aprendizaje (paso 10 y paso final). Sin lógica de negocio.
// Todo filtrado por tenant_id (y la cuenta, que quien llama ya leyó con su tenant). Solo lee tablas del núcleo (users) y
// del propio módulo Ads.
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import {
  adsAccounts,
  adsAuditData,
  adsAuditItems,
  adsAudits,
  adsCampaignStatusDaily,
  adsCampaigns,
  adsChangeEvents,
  adsDailyCampaign,
  adsDailyCoverage,
  adsExperiments,
  adsFindings,
  adsOutcomes,
  adsPlanAccounts,
  adsPlanData,
  adsPlanItems,
  adsPlanReviews,
  adsQualityDaily,
  adsRuleRuns,
  adsSectorReference,
  adsSimulationDaily,
  adsTermBatches,
  adsTermDaily,
  adsTermProposals,
  adsTerms,
  type AdsExperimentRow,
  type AdsOutcomeRow,
  type AdsPlanAccountRow,
  type AdsPlanDataRow,
  type AdsPlanItemRow,
  type AdsPlanReviewRow,
  type AdsSectorReferenceRow,
  // Lote 5A: presupuesto diario de cada campaña (para la acción del profesor de subasta).
  adsBudgets
} from '@/lib/db/schema';
import { latestShareSnapshots } from '@/lib/ads/store';
import type { ShareSnapshot } from '@/lib/ads/share';

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

/** Lote 5A: lo que la planificación sabe de más de cada campaña (objetivo no sabido, presupuesto y foto de cuota de 30 días). */
type CampaignExtras5A = { targetsUnknown: boolean; budgetAmount: number | null; share30: ShareSnapshot | null };
/** Extremos exactos (inclusive) de la foto de cuota. Sin rango se conserva la lectura heredada: la última foto de 30 días, sea cual sea su fecha. */
type ShareRange = { from: string; to: string };
async function campaignExtras5A(tenantId: string, accountId: string, camps: { nativeId: string; budgetNativeId: string | null; attrs: unknown; lastSeenAt: Date | null }[], range?: ShareRange): Promise<Map<string, CampaignExtras5A>> {
  const buds = await db.select({ nativeId: adsBudgets.nativeId, amount: adsBudgets.amount, period: adsBudgets.period }).from(adsBudgets).where(and(eq(adsBudgets.tenantId, tenantId), eq(adsBudgets.accountId, accountId)));
  const daily = new Map(buds.filter((b) => b.period !== 'CUSTOM_PERIOD').map((b) => [b.nativeId, numOrNull(b.amount)]));
  const share = await latestShareSnapshots(tenantId, accountId, 30, range);
  return new Map(camps.map((c) => [c.nativeId, { targetsUnknown: (c.attrs as Record<string, unknown> | null)?.targetsUnknown === true || c.lastSeenAt === null, budgetAmount: c.budgetNativeId ? (daily.get(c.budgetNativeId) ?? null) : null, share30: share.get(c.nativeId) ?? null }]));
}

// --- Datos de planificación (grupos) -----------------------------------------------------------------------------------

export async function planDataRows(tenantId: string, accountId: string): Promise<AdsPlanDataRow[]> {
  return db.select().from(adsPlanData).where(and(eq(adsPlanData.tenantId, tenantId), eq(adsPlanData.accountId, accountId)));
}

/** Guarda un grupo. Si falló, se conserva el dato anterior pero queda marcado «no ok». */
export async function savePlanData(tenantId: string, accountId: string, kind: string, r: { ok: boolean; error?: string | null; from?: string | null; to?: string | null; data?: unknown }, at: Date): Promise<void> {
  const base = { ok: r.ok, error: r.error?.slice(0, 1000) ?? null, syncedAt: at };
  const set = r.ok ? { ...base, dataFrom: r.from ?? null, dataTo: r.to ?? null, data: r.data ?? [] } : base;
  await db
    .insert(adsPlanData)
    .values({ tenantId, accountId, kind, ...set, ...(r.ok ? {} : { data: [] }) })
    .onConflictDoUpdate({ target: [adsPlanData.accountId, adsPlanData.kind], set });
}

// --- Estado por cuenta --------------------------------------------------------------------------------------------------

export async function getPlanAccount(tenantId: string, accountId: string): Promise<AdsPlanAccountRow | null> {
  const [r] = await db.select().from(adsPlanAccounts).where(and(eq(adsPlanAccounts.tenantId, tenantId), eq(adsPlanAccounts.accountId, accountId))).limit(1);
  return r ?? null;
}

export async function patchPlanAccount(tenantId: string, accountId: string, patch: Partial<typeof adsPlanAccounts.$inferInsert>): Promise<void> {
  await db
    .insert(adsPlanAccounts)
    .values({ tenantId, accountId, ...patch, updatedAt: new Date() })
    .onConflictDoUpdate({ target: adsPlanAccounts.accountId, set: { ...patch, updatedAt: new Date() } });
}

// --- Nivel de calidad y simulaciones guardados cada día ----------------------------------------------------------------

export async function saveQualityDaily(rows: (typeof adsQualityDaily.$inferInsert)[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 500) {
    await db
      .insert(adsQualityDaily)
      .values(rows.slice(i, i + 500))
      .onConflictDoUpdate({
        target: [adsQualityDaily.accountId, adsQualityDaily.adGroupNativeId, adsQualityDaily.criterionId, adsQualityDaily.day],
        set: { qualityScore: sql`excluded.quality_score`, creative: sql`excluded.creative`, postClick: sql`excluded.post_click`, predictedCtr: sql`excluded.predicted_ctr`, impressions30d: sql`excluded.impressions_30d`, cost30d: sql`excluded.cost_30d`, keywordText: sql`excluded.keyword_text` }
      });
  }
}

/** Nota media ponderada por impresiones de un día (o del día guardado más cercano antes). */
export async function qualityAvgOn(accountId: string, day: string): Promise<number | null> {
  const [d] = await db.select({ day: sql<string>`max(${adsQualityDaily.day})` }).from(adsQualityDaily).where(and(eq(adsQualityDaily.accountId, accountId), lte(adsQualityDaily.day, day)));
  if (!d?.day) return null;
  const [r] = await db
    .select({ avg: sql<string | null>`sum(${adsQualityDaily.qualityScore} * ${adsQualityDaily.impressions30d})::float / nullif(sum(${adsQualityDaily.impressions30d}) filter (where ${adsQualityDaily.qualityScore} is not null), 0)` })
    .from(adsQualityDaily)
    .where(and(eq(adsQualityDaily.accountId, accountId), eq(adsQualityDaily.day, d.day)));
  return numOrNull(r?.avg);
}

/** Lote 5A (G1): nivel de calidad medio de cada campaña (ponderado por impresiones) en el último día guardado hasta `day`. */
export async function qualityByCampaignOn(accountId: string, day: string): Promise<Map<string, number>> {
  const [d] = await db.select({ day: sql<string>`max(${adsQualityDaily.day})` }).from(adsQualityDaily).where(and(eq(adsQualityDaily.accountId, accountId), lte(adsQualityDaily.day, day)));
  if (!d?.day) return new Map();
  const rows = await db
    .select({ campaign: adsQualityDaily.campaignNativeId, avg: sql<string | null>`sum(${adsQualityDaily.qualityScore} * ${adsQualityDaily.impressions30d})::float / nullif(sum(${adsQualityDaily.impressions30d}) filter (where ${adsQualityDaily.qualityScore} is not null), 0)` })
    .from(adsQualityDaily)
    .where(and(eq(adsQualityDaily.accountId, accountId), eq(adsQualityDaily.day, d.day)))
    .groupBy(adsQualityDaily.campaignNativeId);
  return new Map(rows.flatMap((r) => (numOrNull(r.avg) === null ? [] : [[r.campaign, numOrNull(r.avg)!] as [string, number]])));
}

export async function purgeQuality(accountId: string, before: string): Promise<void> {
  await db.delete(adsQualityDaily).where(and(eq(adsQualityDaily.accountId, accountId), sql`${adsQualityDaily.day} < ${before}`));
  await db.delete(adsSimulationDaily).where(and(eq(adsSimulationDaily.accountId, accountId), sql`${adsSimulationDaily.day} < ${before}`));
}

export async function saveSimulationDaily(rows: (typeof adsSimulationDaily.$inferInsert)[]): Promise<void> {
  if (!rows.length) return;
  await db
    .insert(adsSimulationDaily)
    .values(rows)
    .onConflictDoUpdate({ target: [adsSimulationDaily.accountId, adsSimulationDaily.campaignNativeId, adsSimulationDaily.simType, adsSimulationDaily.day], set: { points: sql`excluded.points`, startDate: sql`excluded.start_date`, endDate: sql`excluded.end_date` } });
}

// --- Foto de la cuenta para las reglas ---------------------------------------------------------------------------------

export type PlanBase = {
  campaigns: ({ nativeId: string; name: string | null; status: string | null; channelType: string | null; biddingStrategyType: string | null; biddingStrategyNativeId: string | null; targetCpa: number | null } & CampaignExtras5A)[];
  daily: { campaignNativeId: string; day: string; cost: number; impressions: number; clicks: number; conversions: number; is: number | null; budgetLost: number | null; rankLost: number | null; top: number | null }[];
  covered: Set<string>;
  history: { day: string; clicks: number; conversions: number }[];
  changes: { changeAt: Date; userEmail: string | null; actorClass: string; resourceType: string | null; campaignNativeId: string | null; changedFields: string[]; oldValue: Record<string, unknown> | null; newValue: Record<string, unknown> | null }[];
  learning: { campaignNativeId: string; day: string; biddingStatus: string | null }[];
};

const extNum = (e: Record<string, unknown> | null, k: string) => {
  const v = e?.[k];
  return typeof v === 'number' ? v : typeof v === 'string' && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : null;
};

/**
 * `shareRange` solo acota la foto de cuota; `from` y `changesSince` siguen mandando en el histórico y en los cambios.
 * R2/D2 pendiente: las llamadas que no pasan `shareRange` aún no están migradas a la regla de fechas maduras.
 */
export async function loadPlanBase(tenantId: string, accountId: string, from: string, changesSince: Date, shareRange?: ShareRange): Promise<PlanBase> {
  const camps = await db.select().from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId)));
  const nativeOf = new Map(camps.map((c) => [c.id, c.nativeId]));
  const daily = await db
    .select({ campaignId: adsDailyCampaign.campaignId, day: adsDailyCampaign.day, cost: adsDailyCampaign.cost, impressions: adsDailyCampaign.impressions, clicks: adsDailyCampaign.clicks, conversions: adsDailyCampaign.conversions, ext: adsDailyCampaign.ext })
    .from(adsDailyCampaign)
    .where(and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from)));
  const cov = await db.select({ day: adsDailyCoverage.day }).from(adsDailyCoverage).where(and(eq(adsDailyCoverage.tenantId, tenantId), eq(adsDailyCoverage.accountId, accountId), gte(adsDailyCoverage.day, from), eq(adsDailyCoverage.complete, true)));
  const history = await db
    .select({ day: adsDailyCampaign.day, clicks: sql<string>`sum(${adsDailyCampaign.clicks})`, conversions: sql<string>`sum(${adsDailyCampaign.conversions})` })
    .from(adsDailyCampaign)
    .where(and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId)))
    .groupBy(adsDailyCampaign.day);
  const changes = await db.select().from(adsChangeEvents).where(and(eq(adsChangeEvents.tenantId, tenantId), eq(adsChangeEvents.accountId, accountId), gte(adsChangeEvents.changeAt, changesSince)));
  const learning = await db
    .select({ campaignId: adsCampaignStatusDaily.campaignId, day: adsCampaignStatusDaily.day, biddingStatus: adsCampaignStatusDaily.biddingStatus })
    .from(adsCampaignStatusDaily)
    .where(and(eq(adsCampaignStatusDaily.tenantId, tenantId), eq(adsCampaignStatusDaily.accountId, accountId), gte(adsCampaignStatusDaily.day, from)));
  const extras = await campaignExtras5A(tenantId, accountId, camps, shareRange);
  return {
    campaigns: camps.map((c) => ({ nativeId: c.nativeId, name: c.name, status: c.status, channelType: c.channelType, biddingStrategyType: c.biddingStrategyType, biddingStrategyNativeId: c.biddingStrategyNativeId, targetCpa: numOrNull(c.targetCpa), ...extras.get(c.nativeId)! })),
    daily: daily.map((d) => {
      const e = (d.ext ?? {}) as Record<string, unknown>;
      return { campaignNativeId: nativeOf.get(d.campaignId) ?? d.campaignId, day: d.day, cost: n(d.cost), impressions: n(d.impressions), clicks: n(d.clicks), conversions: n(d.conversions), is: extNum(e, 'searchImpressionShare'), budgetLost: extNum(e, 'searchBudgetLostImpressionShare'), rankLost: extNum(e, 'searchRankLostImpressionShare'), top: extNum(e, 'searchTopImpressionShare') };
    }),
    covered: new Set(cov.map((c) => c.day)),
    history: history.map((h) => ({ day: h.day, clicks: n(h.clicks), conversions: n(h.conversions) })).sort((x, y) => x.day.localeCompare(y.day)),
    changes: changes.map((c) => ({ changeAt: c.changeAt, userEmail: c.userEmail, actorClass: c.actorClass, resourceType: c.resourceType, campaignNativeId: c.campaignNativeId, changedFields: c.changedFields ?? [], oldValue: c.oldValue ?? null, newValue: c.newValue ?? null })),
    learning: learning.map((l) => ({ campaignNativeId: nativeOf.get(l.campaignId) ?? l.campaignId, day: l.day, biddingStatus: l.biddingStatus }))
  };
}

/** R2/D2 pendiente: las llamadas sin `shareRange` conservan la última foto disponible y aún no están migradas a fechas maduras. */
export async function campaignsOf(tenantId: string, accountId: string, shareRange?: ShareRange): Promise<PlanBase['campaigns']> {
  const camps = await db.select().from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId)));
  const extras = await campaignExtras5A(tenantId, accountId, camps, shareRange);
  return camps.map((c) => ({ nativeId: c.nativeId, name: c.name, status: c.status, channelType: c.channelType, biddingStrategyType: c.biddingStrategyType, biddingStrategyNativeId: c.biddingStrategyNativeId, targetCpa: numOrNull(c.targetCpa), ...extras.get(c.nativeId)! }));
}

/** Última modificación por campaña sin traer correos ni valores de los cambios al panel. */
export async function changedCampaigns(tenantId:string,accountId:string,since:Date){
  const c=adsChangeEvents;
  const rows=await db.select({id:c.campaignNativeId,at:sql<Date>`max(${c.changeAt})`.mapWith(c.changeAt)})
    .from(c).where(and(eq(c.tenantId,tenantId),eq(c.accountId,accountId),gte(c.changeAt,since))).groupBy(c.campaignNativeId);
  return new Map(rows.map(r=>[r.id,r.at]));
}

export async function changesSince(accountId: string, since: Date): Promise<PlanBase['changes']> {
  const rows = await db.select().from(adsChangeEvents).where(and(eq(adsChangeEvents.accountId, accountId), gte(adsChangeEvents.changeAt, since)));
  return rows.map((c) => ({ changeAt: c.changeAt, userEmail: c.userEmail, actorClass: c.actorClass, resourceType: c.resourceType, campaignNativeId: c.campaignNativeId, changedFields: c.changedFields ?? [], oldValue: c.oldValue ?? null, newValue: c.newValue ?? null }));
}

/** Medición: hallazgo 12 abierto o resuelto, la regla y el control «conversiones» de la auditoría vigente. */
export async function measurementState(tenantId: string, accountId: string): Promise<{ open: { startedAt: Date } | null; resolved: { startedAt: Date; resolvedAt: Date }[]; auditBad: boolean; ruleOutcome: string | null }> {
  const f = await db
    .select({ status: adsFindings.status, startedAt: adsFindings.episodeStartedAt, resolvedAt: adsFindings.resolvedAt })
    .from(adsFindings)
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.accountId, accountId), eq(adsFindings.kind, 'medicion_rota')));
  const open = f.find((x) => x.status === 'abierto' || x.status === 'silenciado');
  const [rule] = await db.select({ outcome: adsRuleRuns.outcome }).from(adsRuleRuns).where(and(eq(adsRuleRuns.tenantId, tenantId), eq(adsRuleRuns.accountId, accountId), eq(adsRuleRuns.rule, 'medicion_rota'))).limit(1);
  const [audit] = await db
    .select({ status: adsAuditItems.status })
    .from(adsAuditItems)
    .innerJoin(adsAudits, eq(adsAudits.id, adsAuditItems.auditId))
    .where(and(eq(adsAuditItems.tenantId, tenantId), eq(adsAuditItems.accountId, accountId), eq(adsAuditItems.control, 'conversiones'), isNull(adsAudits.supersededAt)))
    .limit(1);
  return {
    open: open ? { startedAt: open.startedAt } : null,
    resolved: f.filter((x) => x.status === 'resuelto' && x.resolvedAt).map((x) => ({ startedAt: x.startedAt, resolvedAt: x.resolvedAt! })),
    auditBad: audit?.status === 'mal',
    ruleOutcome: rule?.outcome ?? null
  };
}

/** Términos de 90 días por término y campaña (con su origen y su primer día), semanas recientes y gasto oculto. */
export async function termsFor(tenantId: string, accountId: string, from: string, to: string): Promise<{ terms: { termNorm: string; term: string; source: string; campaignNativeId: string; adGroupNativeId: string; cost: number; clicks: number; conversions: number; firstSeenDay: string | null; matchSources: string[] }[]; weeks: { termNorm: string; week: number; impressions: number; clicks: number }[]; hiddenShare: number | null }> {
  const rows = await db
    .select({ termNorm: adsTermDaily.termNorm, term: sql<string>`max(${adsTermDaily.term})`, source: adsTermDaily.source, campaignNativeId: adsTermDaily.campaignNativeId, adGroupNativeId: sql<string>`max(${adsTermDaily.adGroupNativeId})`, cost: sql<string>`sum(${adsTermDaily.cost})`, clicks: sql<string>`sum(${adsTermDaily.clicks})`, conversions: sql<string>`sum(${adsTermDaily.conversions})` })
    .from(adsTermDaily)
    .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), gte(adsTermDaily.day, from), lte(adsTermDaily.day, to)))
    .groupBy(adsTermDaily.termNorm, adsTermDaily.source, adsTermDaily.campaignNativeId);
  const meta = new Map((await db.select({ termNorm: adsTerms.termNorm, first: adsTerms.firstSeenDay, sources: adsTerms.matchSources }).from(adsTerms).where(and(eq(adsTerms.tenantId, tenantId), eq(adsTerms.accountId, accountId)))).map((t) => [t.termNorm, t]));
  const weekRows = await db
    .select({ termNorm: adsTermDaily.termNorm, week: sql<string>`floor((${to}::date - ${adsTermDaily.day}) / 7)`, impressions: sql<string>`sum(${adsTermDaily.impressions})`, clicks: sql<string>`sum(${adsTermDaily.clicks})` })
    .from(adsTermDaily)
    .where(and(eq(adsTermDaily.accountId, accountId), gte(adsTermDaily.day, sql`${to}::date - 20`), lte(adsTermDaily.day, to)))
    .groupBy(adsTermDaily.termNorm, sql`2`);
  const [batch] = await db.select({ summary: adsTermBatches.summary }).from(adsTermBatches).where(and(eq(adsTermBatches.tenantId, tenantId), eq(adsTermBatches.accountId, accountId))).orderBy(desc(adsTermBatches.createdAt)).limit(1);
  const hidden = (batch?.summary as { hidden?: { share?: number | null } } | undefined)?.hidden?.share;
  return {
    terms: rows.map((r) => ({ termNorm: r.termNorm, term: r.term, source: r.source, campaignNativeId: r.campaignNativeId, adGroupNativeId: r.adGroupNativeId, cost: n(r.cost), clicks: n(r.clicks), conversions: n(r.conversions), firstSeenDay: meta.get(r.termNorm)?.first ?? null, matchSources: (meta.get(r.termNorm)?.sources as string[] | undefined) ?? [] })),
    weeks: weekRows.map((w) => ({ termNorm: w.termNorm, week: n(w.week), impressions: n(w.impressions), clicks: n(w.clicks) })),
    hiddenShare: typeof hidden === 'number' ? hidden : null
  };
}

/** Lo que ya descargaron los pasos 3 y 4: palabras clave activas y reparto por redes. */
export async function auditExtras(tenantId: string, accountId: string): Promise<{ keywords: { campaignNativeId: string; text: string; match: string }[] | null; networks: { campaignNativeId: string; channelType: string | null; network: string; cost: number; conversions: number }[] | null }> {
  const rows = await db.select().from(adsAuditData).where(and(eq(adsAuditData.tenantId, tenantId), eq(adsAuditData.accountId, accountId), inArray(adsAuditData.kind, ['palabras_clave', 'redes'])));
  const kw = rows.find((r) => r.kind === 'palabras_clave');
  const nw = rows.find((r) => r.kind === 'redes');
  return { keywords: kw?.ok ? (kw.data as { campaignNativeId: string; text: string; match: string }[]) : null, networks: nw?.ok ? (nw.data as { campaignNativeId: string; channelType: string | null; network: string; cost: number; conversions: number }[]) : null };
}

/** Totales de búsqueda por campaña de un periodo (para la referencia del sector). */
export async function campaignTotals(accountId: string, from: string, to: string): Promise<{ nativeId: string; name: string | null; channelType: string | null; impressions: number; clicks: number; cost: number; conversions: number }[]> {
  const rows = await db
    .select({ nativeId: adsCampaigns.nativeId, name: adsCampaigns.name, channelType: adsCampaigns.channelType, impressions: sql<string>`sum(${adsDailyCampaign.impressions})`, clicks: sql<string>`sum(${adsDailyCampaign.clicks})`, cost: sql<string>`sum(${adsDailyCampaign.cost})`, conversions: sql<string>`sum(${adsDailyCampaign.conversions})` })
    .from(adsDailyCampaign)
    .innerJoin(adsCampaigns, eq(adsCampaigns.id, adsDailyCampaign.campaignId))
    .where(and(eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from), lte(adsDailyCampaign.day, to)))
    .groupBy(adsCampaigns.nativeId, adsCampaigns.name, adsCampaigns.channelType);
  return rows.map((r) => ({ nativeId: r.nativeId, name: r.name, channelType: r.channelType, impressions: n(r.impressions), clicks: n(r.clicks), cost: n(r.cost), conversions: n(r.conversions) }));
}

/** Coste y conversiones de unas campañas en un periodo (evaluación de propuestas y experimentos). */
export async function windowTotals(accountId: string, campaignNativeIds: string[] | null, from: string, to: string, exclude = false): Promise<{ cost: number; clicks: number; conversions: number; days: number }> {
  const conds = [eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from), lte(adsDailyCampaign.day, to)];
  if (campaignNativeIds && campaignNativeIds.length) conds.push(exclude ? sql`${adsCampaigns.nativeId} NOT IN (${sql.join(campaignNativeIds.map((c) => sql`${c}`), sql`, `)})` : inArray(adsCampaigns.nativeId, campaignNativeIds));
  const [r] = await db
    .select({ cost: sql<string>`coalesce(sum(${adsDailyCampaign.cost}), 0)`, clicks: sql<string>`coalesce(sum(${adsDailyCampaign.clicks}), 0)`, conversions: sql<string>`coalesce(sum(${adsDailyCampaign.conversions}), 0)`, days: sql<string>`count(distinct ${adsDailyCampaign.day})` })
    .from(adsDailyCampaign)
    .innerJoin(adsCampaigns, eq(adsCampaigns.id, adsDailyCampaign.campaignId))
    .where(and(...conds));
  const [cov] = await db.select({ days: sql<string>`count(*)` }).from(adsDailyCoverage).where(and(eq(adsDailyCoverage.accountId, accountId), gte(adsDailyCoverage.day, from), lte(adsDailyCoverage.day, to), eq(adsDailyCoverage.complete, true)));
  return { cost: n(r?.cost), clicks: n(r?.clicks), conversions: n(r?.conversions), days: n(cov?.days) };
}

// --- Revisiones de planificación ---------------------------------------------------------------------------------------

export async function currentReview(tenantId: string, accountId: string): Promise<AdsPlanReviewRow | null> {
  const [r] = await db.select().from(adsPlanReviews).where(and(eq(adsPlanReviews.tenantId, tenantId), eq(adsPlanReviews.accountId, accountId), eq(adsPlanReviews.status, 'abierta'))).limit(1);
  return r ?? null;
}

export async function getReview(tenantId: string, id: string): Promise<AdsPlanReviewRow | null> {
  const [r] = await db.select().from(adsPlanReviews).where(and(eq(adsPlanReviews.tenantId, tenantId), eq(adsPlanReviews.id, id))).limit(1);
  return r ?? null;
}

export async function updateReview(tenantId: string, id: string, patch: Partial<typeof adsPlanReviews.$inferInsert>): Promise<void> {
  await db.update(adsPlanReviews).set(patch).where(and(eq(adsPlanReviews.tenantId, tenantId), eq(adsPlanReviews.id, id)));
}

/**
 * Crea la revisión con sus elementos y deja la anterior como sustituida, en una transacción. Las respuestas del gestor a un
 * elemento con la misma capacidad y entidad se conservan (no se vuelve a preguntar lo decidido).
 */
export async function createReview(review: typeof adsPlanReviews.$inferInsert, items: Omit<typeof adsPlanItems.$inferInsert, 'reviewId'>[]): Promise<string> {
  return db.transaction(async (tx) => {
    const prev = await tx.select().from(adsPlanReviews).where(and(eq(adsPlanReviews.accountId, review.accountId), eq(adsPlanReviews.status, 'abierta'))).for('update');
    // Clave de copia: capacidad + entidad (si la hay; si no, también el título). Así una cifra que cambia en el título no
    // vuelve a preguntar lo ya decidido (revisor, 9).
    const keyOf = (it: { capability: string; entityKey?: string | null; title: string }) => (it.entityKey ? `${it.capability}|${it.entityKey}` : `${it.capability}||${it.title}`);
    const carry = new Map<string, AdsPlanItemRow>();
    const drafts: AdsPlanItemRow[] = [];
    for (const p of prev) {
      for (const it of await tx.select().from(adsPlanItems).where(eq(adsPlanItems.reviewId, p.id))) {
        if (it.kind === 'borrador') drafts.push(it);
        else if (it.response || it.appliedAt) carry.set(keyOf(it), it);
      }
      await tx.update(adsPlanReviews).set({ status: 'sustituida' }).where(eq(adsPlanReviews.id, p.id));
    }
    const [r] = await tx.insert(adsPlanReviews).values(review).returning({ id: adsPlanReviews.id });
    // Los borradores de anuncio se piden a mano y las reglas no los regeneran: pasan a la revisión nueva (revisor, 3).
    for (const d of drafts) await tx.update(adsPlanItems).set({ reviewId: r.id }).where(eq(adsPlanItems.id, d.id));
    if (items.length) {
      const rows = items.map((it) => {
        const old = carry.get(keyOf(it));
        return { ...it, reviewId: r.id, ...(old ? { response: old.response, responseReason: old.responseReason, respondedBy: old.respondedBy, respondedAt: old.respondedAt, appliedAt: old.appliedAt, appliedEvent: old.appliedEvent, history: old.history } : {}) };
      });
      for (let i = 0; i < rows.length; i += 200) await tx.insert(adsPlanItems).values(rows.slice(i, i + 200));
    }
    return r.id;
  });
}

export async function listItems(tenantId: string, reviewId: string): Promise<AdsPlanItemRow[]> {
  return db.select().from(adsPlanItems).where(and(eq(adsPlanItems.tenantId, tenantId), eq(adsPlanItems.reviewId, reviewId))).orderBy(desc(adsPlanItems.priority), asc(adsPlanItems.capability));
}

export async function getItem(tenantId: string, id: string): Promise<AdsPlanItemRow | null> {
  const [r] = await db.select().from(adsPlanItems).where(and(eq(adsPlanItems.tenantId, tenantId), eq(adsPlanItems.id, id))).limit(1);
  return r ?? null;
}

export async function updateItem(tenantId: string, id: string, patch: Partial<typeof adsPlanItems.$inferInsert>): Promise<void> {
  await db.update(adsPlanItems).set(patch).where(and(eq(adsPlanItems.tenantId, tenantId), eq(adsPlanItems.id, id)));
}

export async function insertItem(values: typeof adsPlanItems.$inferInsert): Promise<string> {
  const [r] = await db.insert(adsPlanItems).values(values).returning({ id: adsPlanItems.id });
  return r.id;
}

// --- Resultados medidos (APR-02) y experimentos (APR-03) -------------------------------------------------------------

export async function insertOutcome(values: typeof adsOutcomes.$inferInsert): Promise<boolean> {
  const r = await db.insert(adsOutcomes).values(values).onConflictDoNothing({ target: [adsOutcomes.sourceKind, adsOutcomes.sourceId] }).returning({ id: adsOutcomes.id });
  return r.length > 0;
}

/** ¿Ya hay un resultado de esta acción aplicada ese día en la cuenta? (una propuesta copiada a otra revisión no cuenta dos veces) */
export async function outcomeExists(tenantId: string, accountId: string, actionKey: string, appliedOn: string, capability: string): Promise<boolean> {
  const [r] = await db
    .select({ id: adsOutcomes.id })
    .from(adsOutcomes)
    .where(and(eq(adsOutcomes.tenantId, tenantId), eq(adsOutcomes.accountId, accountId), eq(adsOutcomes.actionKey, actionKey), eq(adsOutcomes.appliedOn, appliedOn), eq(adsOutcomes.capability, capability)))
    .limit(1);
  return Boolean(r);
}

export async function dueOutcomes(tenantId: string, today: string): Promise<AdsOutcomeRow[]> {
  return db.select().from(adsOutcomes).where(and(eq(adsOutcomes.tenantId, tenantId), eq(adsOutcomes.status, 'esperando'), lte(adsOutcomes.evalOn, today)));
}

export async function updateOutcome(tenantId: string, id: string, patch: Partial<typeof adsOutcomes.$inferInsert>): Promise<void> {
  await db.update(adsOutcomes).set(patch).where(and(eq(adsOutcomes.tenantId, tenantId), eq(adsOutcomes.id, id)));
}

// No mezclar prácticas con cuentas reales ni recortar la memoria al límite de la tabla de pantalla.
export async function measuredHistory(tenantId:string, simulated:boolean, now:Date){
  const o=adsOutcomes,a=adsAccounts;
  return db.select({actionKey:o.actionKey,verdict:o.verdict,evaluatedAt:o.evaluatedAt}).from(o)
    .innerJoin(a,and(eq(a.tenantId,o.tenantId),eq(a.id,o.accountId)))
    .where(and(eq(o.tenantId,tenantId),eq(a.simulated,simulated),eq(a.tracked,true),eq(o.status,'evaluado'),
      gte(o.evaluatedAt,new Date(now.getTime()-365*86400000)),lte(o.evaluatedAt,now)));
}

export async function listOutcomes(tenantId: string, accountId?: string, selected?:string): Promise<AdsOutcomeRow[]> {
  return db
    .select()
    .from(adsOutcomes)
    .where(accountId ? and(eq(adsOutcomes.tenantId, tenantId), eq(adsOutcomes.accountId, accountId)) : eq(adsOutcomes.tenantId, tenantId))
    .orderBy(...(accountId && selected && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(selected)
      ? [desc(eq(adsOutcomes.id,selected))] : []),desc(adsOutcomes.appliedOn),desc(adsOutcomes.id))
    .limit(500);
}

/** Propuestas de la auditoría (paso 3) y de términos (paso 4) que ya tienen predicción aprobada o están aplicadas. */
export async function applicableFromOtherSteps(tenantId: string): Promise<{ audit: { id: string; accountId: string; control: string; risk: string; title: string; prediction: Record<string, unknown> | null; respondedAt: Date | null; campaignNativeIds: string[] }[]; terms: { id: string; accountId: string; motive: string; risk: string; text: string; campaignNativeId: string | null; appliedAt: Date | null; appliedEvent: string | null; cost: number }[] }> {
  const audit = await db
    .select({ id: adsAuditItems.id, accountId: adsAuditItems.accountId, control: adsAuditItems.control, risk: adsAuditItems.risk, title: adsAuditItems.title, prediction: adsAuditItems.prediction, respondedAt: adsAuditItems.respondedAt, evidence: adsAuditItems.evidence })
    .from(adsAuditItems)
    .where(and(eq(adsAuditItems.tenantId, tenantId), eq(adsAuditItems.response, 'hecho'), inArray(adsAuditItems.risk, ['R2', 'R3'])));
  const terms = await db
    .select({ id: adsTermProposals.id, accountId: adsTermProposals.accountId, motive: adsTermProposals.motive, risk: adsTermProposals.risk, text: adsTermProposals.text, campaignNativeId: adsTermProposals.campaignNativeId, appliedAt: adsTermProposals.appliedAt, appliedEvent: adsTermProposals.appliedEvent, cost: adsTermProposals.cost })
    .from(adsTermProposals)
    .where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.risk, 'R2'), sql`${adsTermProposals.appliedAt} IS NOT NULL`));
  return {
    audit: audit.map((a) => ({ ...a, prediction: (a.prediction as Record<string, unknown> | null) ?? null, campaignNativeIds: ((a.evidence as { campaignNativeIds?: string[] } | null)?.campaignNativeIds ?? []).map(String) })),
    terms: terms.map((t) => ({ ...t, cost: n(t.cost) }))
  };
}

export async function insertExperiment(values: typeof adsExperiments.$inferInsert): Promise<string> {
  const [r] = await db.insert(adsExperiments).values(values).returning({ id: adsExperiments.id });
  return r.id;
}
export async function listExperiments(tenantId: string, accountId?: string): Promise<AdsExperimentRow[]> {
  return db
    .select()
    .from(adsExperiments)
    .where(accountId ? and(eq(adsExperiments.tenantId, tenantId), eq(adsExperiments.accountId, accountId)) : eq(adsExperiments.tenantId, tenantId))
    .orderBy(desc(adsExperiments.createdAt))
    .limit(200);
}
export async function updateExperiment(tenantId: string, id: string, patch: Partial<typeof adsExperiments.$inferInsert>): Promise<void> {
  await db.update(adsExperiments).set(patch).where(and(eq(adsExperiments.tenantId, tenantId), eq(adsExperiments.id, id)));
}

// --- Referencia del sector ------------------------------------------------------------------------------------------

export async function replaceSectorReference(tenantId: string, simulated: boolean, rows: Omit<typeof adsSectorReference.$inferInsert, 'tenantId' | 'simulated'>[]): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(adsSectorReference).where(and(eq(adsSectorReference.tenantId, tenantId), eq(adsSectorReference.simulated, simulated)));
    if (rows.length) await tx.insert(adsSectorReference).values(rows.map((r) => ({ ...r, tenantId, simulated })));
  });
}
export async function listSectorReference(tenantId: string, simulated: boolean): Promise<AdsSectorReferenceRow[]> {
  return db.select().from(adsSectorReference).where(and(eq(adsSectorReference.tenantId, tenantId), eq(adsSectorReference.simulated, simulated)));
}
