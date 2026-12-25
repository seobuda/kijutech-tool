import 'server-only';

// Módulo Google Ads · lectura y escritura de lo del paso 2 (sin lógica de negocio): la foto de una cuenta para evaluar sus
// reglas, hallazgos (ads_findings), respuestas del gestor, resultado de cada regla (ads_rule_runs), revisiones de cuenta,
// objetivos (ads_goals) y la parte del estado de ajustes que usan los avisos. Todo filtrado por tenant_id.
import { and, asc, desc, eq, gte, inArray, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import {
  adsAccountReviews,
  adsAccounts,
  adsAdGroupPolicyDaily,
  adsBudgets,
  adsCampaigns,
  adsCampaignStatusDaily,
  adsChangeEvents,
  adsConversionActions,
  adsDailyCampaign,
  adsDailyConversion,
  adsDailyCoverage,
  adsFindingResponses,
  adsFindings,
  adsGoals,
  adsHourlyCampaign,
  adsLandingUrls,
  adsRuleRuns,
  users
} from '@/lib/db/schema';
import type { ActionIn, BudgetIn, CampaignIn, ChangeIn, ConversionIn, DailyIn, HourlyIn, LandingIn, PolicyIn } from '@/lib/ads/finding-rules';
import { isFormOnlyFinding, storeFindingPresentation, withNotApplicableEvidence } from '@/lib/ads/form-finding-applicability';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';
import type { BiddingDay } from '@/lib/ads/bidding-status';

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const nOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

// --- Foto de una cuenta ------------------------------------------------------------------------------------------------

export type AccountRaw = {
  campaigns: CampaignIn[];
  budgets: BudgetIn[];
  daily: DailyIn[];
  covered: Set<string>;
  hourly: HourlyIn[];
  policies: PolicyIn[];
  landing: LandingIn[];
  changes: ChangeIn[];
  conversions: ConversionIn[];
  actions: ActionIn[];
  /** Mejora G3: estado de Smart Bidding por campaña y día (id nativo). */
  bidding: BiddingDay[];
};

/** Todo lo que necesitan las reglas de una cuenta, desde `from` (días) y desde `hourlyFrom` (horas). */
/** Mejora D6: una cuota de la columna `ext` (número entre 0 y 1) o null si Google no la dio. */
function shareOf(ext: unknown, key: string): number | null {
  const v = (ext as Record<string, unknown> | null)?.[key];
  const x = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(x) ? x : null;
}

/**
 * Lote 5A (Fable, tanda 2-3): ¿se sabe si la campaña tiene objetivo de CPA o ROAS? No, si su consulta aislada de objetivos
 * falló sin valor anterior (`attrs.targetsUnknown`) o si la campaña solo existe por las métricas (la estructura nunca la
 * leyó). Entonces `hasTarget` queda sin definir y «limitada por diseño» (que exige `=== false`) no se afirma.
 */
function targetKnown(c: { attrs: unknown; lastSeenAt: Date | null }): boolean {
  return (c.attrs as Record<string, unknown> | null)?.targetsUnknown !== true && c.lastSeenAt !== null;
}

export async function loadAccountRaw(accountId: string, from: string, hourlyFrom: string, changesSince: Date): Promise<AccountRaw> {
  const camps = await db.select().from(adsCampaigns).where(eq(adsCampaigns.accountId, accountId));
  const nativeOf = new Map(camps.map((c) => [c.id, c.nativeId]));
  const budgets = await db.select().from(adsBudgets).where(eq(adsBudgets.accountId, accountId));
  const daily = await db
    .select({ campaignId: adsDailyCampaign.campaignId, day: adsDailyCampaign.day, cost: adsDailyCampaign.cost, impressions: adsDailyCampaign.impressions, clicks: adsDailyCampaign.clicks, conversions: adsDailyCampaign.conversions, ext: adsDailyCampaign.ext })
    .from(adsDailyCampaign)
    .where(and(eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from)));
  const cov = await db.select({ day: adsDailyCoverage.day }).from(adsDailyCoverage).where(and(eq(adsDailyCoverage.accountId, accountId), gte(adsDailyCoverage.day, from), eq(adsDailyCoverage.complete, true)));
  const hourly = await db.select().from(adsHourlyCampaign).where(and(eq(adsHourlyCampaign.accountId, accountId), gte(adsHourlyCampaign.day, hourlyFrom)));
  // Políticas: la foto del último día guardado (la peor del día).
  const [lastPol] = await db.select({ day: sql<string>`max(${adsAdGroupPolicyDaily.day})::text` }).from(adsAdGroupPolicyDaily).where(eq(adsAdGroupPolicyDaily.accountId, accountId));
  const policies = lastPol?.day ? await db.select().from(adsAdGroupPolicyDaily).where(and(eq(adsAdGroupPolicyDaily.accountId, accountId), eq(adsAdGroupPolicyDaily.day, lastPol.day))) : [];
  const landing = await db.select().from(adsLandingUrls).where(eq(adsLandingUrls.accountId, accountId));
  const changes = await db.select().from(adsChangeEvents).where(and(eq(adsChangeEvents.accountId, accountId), gte(adsChangeEvents.changeAt, changesSince)));
  const conv = await db
    .select({ action: adsDailyConversion.conversionAction, day: adsDailyConversion.day, v: sql<string>`sum(${adsDailyConversion.conversionsByConvDate})` })
    .from(adsDailyConversion)
    .where(and(eq(adsDailyConversion.accountId, accountId), gte(adsDailyConversion.day, from)))
    .groupBy(adsDailyConversion.conversionAction, adsDailyConversion.day);
  const actions = await db.select().from(adsConversionActions).where(eq(adsConversionActions.accountId, accountId));
  const bidding = await db
    .select({ campaignId: adsCampaignStatusDaily.campaignId, day: adsCampaignStatusDaily.day, biddingStatus: adsCampaignStatusDaily.biddingStatus })
    .from(adsCampaignStatusDaily)
    .where(and(eq(adsCampaignStatusDaily.accountId, accountId), gte(adsCampaignStatusDaily.day, from)));
  return {
    campaigns: camps.map((c) => ({ nativeId: c.nativeId, name: c.name, status: c.status, servingStatus: c.servingStatus, channelType: c.channelType, budgetNativeId: c.budgetNativeId, startDate: c.startDate, endDate: c.endDate, adSchedule: c.adSchedule ?? null, datesError: typeof c.attrs?.datesError === 'string' ? c.attrs.datesError : null, biddingStrategyType: c.biddingStrategyType, hasTarget: targetKnown(c) ? c.targetCpa !== null || c.targetRoas !== null : undefined })),
    budgets: budgets.map((b) => ({ nativeId: b.nativeId, amount: nOrNull(b.amount), period: b.period, status: b.status })),
    // Tanda 6 (Fable R5): la cuota llega cruda, también «menos del 10 %» (0,0999): `budgetLostShare7` pesa ese día con sus
    // elegibles mínimas en vez de excluirlo (antes llegaba como null y la pérdida salía baja en la campaña más limitada).
    daily: daily.map((d) => ({ campaignNativeId: nativeOf.get(d.campaignId) ?? d.campaignId, day: d.day, cost: n(d.cost), impressions: n(d.impressions), clicks: n(d.clicks), conversions: n(d.conversions), is: shareOf(d.ext, 'searchImpressionShare'), budgetLost: shareOf(d.ext, 'searchBudgetLostImpressionShare') })),
    covered: new Set(cov.map((c) => c.day)),
    hourly: hourly.map((h) => ({ campaignNativeId: nativeOf.get(h.campaignId) ?? h.campaignId, day: h.day, hour: h.hour, impressions: n(h.impressions), clicks: n(h.clicks), cost: n(h.cost), conversions: n(h.conversions) })),
    policies: policies.map((p) => ({ campaignNativeId: p.campaignId ? (nativeOf.get(p.campaignId) ?? null) : null, adGroupNativeId: p.adGroupNativeId, name: p.name, status: p.adGroupStatus, entityKind: p.entityKind, adsTotal: p.adsTotal, adsApproved: p.adsApproved, adsDisapproved: p.adsDisapproved, keywordsDisapproved: p.keywordsDisapproved })),
    landing: landing.map((l) => ({ url: l.url, urlNormalized: l.urlNormalized, cost7d: n(l.cost7d), clicks7d: n(l.clicks7d), lastCheckAt: l.lastCheckAt, lastCheckStatus: l.lastCheckStatus, lastCheckOk: l.lastCheckOk, consecutiveFailures: l.consecutiveFailures, campaignNativeIds: l.campaignNativeIds ?? [], formStatus: l.formStatus, formSeenAt: l.formSeenAt, formChangedAt: l.formChangedAt, formFailures: l.formFailures, formSummary: l.formSummary ?? {} })),
    changes: changes.map((c) => ({ changeAt: c.changeAt, userEmail: c.userEmail, actorClass: c.actorClass, clientType: c.clientType, resourceType: c.resourceType, campaignNativeId: c.campaignNativeId, operation: c.operation, changedFields: c.changedFields ?? [], oldValue: c.oldValue ?? null, newValue: c.newValue ?? null, changedResource: c.changedResource })),
    conversions: conv.map((c) => ({ conversionAction: c.action, day: c.day, conversionsByConvDate: n(c.v) })),
    actions: actions.map((a) => ({ resourceName: a.resourceName, name: a.name, primaryForGoal: a.primaryForGoal, includeInConversions: a.includeInConversions, status: a.status, category: a.category, type: a.type, countingType: a.countingType })),
    bidding: bidding.map((b) => ({ campaign: nativeOf.get(b.campaignId) ?? b.campaignId, day: b.day, biddingStatus: b.biddingStatus }))
  };
}

/** Id interno de una campaña por su id nativo. */
export async function campaignInternalIds(accountId: string): Promise<Map<string, string>> {
  const rows = await db.select({ id: adsCampaigns.id, nativeId: adsCampaigns.nativeId }).from(adsCampaigns).where(eq(adsCampaigns.accountId, accountId));
  return new Map(rows.map((r) => [r.nativeId, r.id]));
}

// --- Resultado de cada regla -------------------------------------------------------------------------------------------

export async function upsertRuleRun(tenantId: string, accountId: string | null, rule: string, outcome: string, reason: string | null, dataThrough: string | null, at: Date): Promise<void> {
  const scopeKey = accountId ?? '';
  const values = { tenantId, scopeKey, accountId, rule, outcome, reason: reason?.slice(0, 1000) ?? null, dataThrough, evaluatedAt: at };
  await db.insert(adsRuleRuns).values(values).onConflictDoUpdate({ target: [adsRuleRuns.tenantId, adsRuleRuns.scopeKey, adsRuleRuns.rule], set: { outcome, reason: values.reason, dataThrough, evaluatedAt: at, accountId } });
}

export type RuleRunRow = typeof adsRuleRuns.$inferSelect;
export async function listRuleRuns(tenantId: string, accountId?: string): Promise<RuleRunRow[]> {
  return db
    .select()
    .from(adsRuleRuns)
    .where(and(eq(adsRuleRuns.tenantId, tenantId), accountId ? eq(adsRuleRuns.scopeKey, accountId) : sql`true`));
}

// --- Hallazgos ---------------------------------------------------------------------------------------------------------

export type FindingRow = typeof adsFindings.$inferSelect;

/** Hallazgos vivos (abiertos o silenciados) de una cuenta; con `accountId` null, los de agencia. */
export async function liveFindings(tenantId: string, accountId: string | null): Promise<FindingRow[]> {
  return db
    .select()
    .from(adsFindings)
    .where(and(eq(adsFindings.tenantId, tenantId), accountId ? eq(adsFindings.accountId, accountId) : isNull(adsFindings.accountId), inArray(adsFindings.status, ['abierto', 'silenciado'])));
}

/** ¿Hay un descarte vigente de esa causa? («el cliente lo quiere así» o «no es un problema» con su caducidad). */
export async function activeDiscard(tenantId: string, causeKey: string, now: Date): Promise<boolean> {
  const [r] = await db
    .select({ id: adsFindings.id })
    .from(adsFindings)
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.causeKey, causeKey), eq(adsFindings.status, 'descartado'), gte(adsFindings.silencedUntil, now)))
    .limit(1);
  return Boolean(r);
}

/** ¿Tienen TODAS esas causas un descarte vigente hecho el día `since` o después? */
export async function allDiscardedSince(tenantId: string, causeKeys: string[], now: Date, since: string): Promise<boolean> {
  if (!causeKeys.length) return false;
  const rows = await db
    .selectDistinct({ causeKey: adsFindings.causeKey })
    .from(adsFindings)
    .where(and(eq(adsFindings.tenantId, tenantId), inArray(adsFindings.causeKey, causeKeys), eq(adsFindings.status, 'descartado'), gte(adsFindings.silencedUntil, now), gte(adsFindings.resolvedAt, new Date(`${since}T00:00:00Z`))));
  return rows.length === new Set(causeKeys).size;
}

export async function insertFinding(values: typeof adsFindings.$inferInsert): Promise<string | null> {
  // El índice único parcial (tenant, causa) entre los vivos evita duplicados si dos evaluaciones coinciden.
  const rows = await db.insert(adsFindings).values(values).onConflictDoNothing().returning({ id: adsFindings.id });
  return rows[0]?.id ?? null;
}

export async function updateFinding(tenantId: string, id: string, patch: Partial<typeof adsFindings.$inferInsert>): Promise<void> {
  await db.update(adsFindings).set(patch).where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.id, id)));
}

/**
 * D1 · R9: resolver por tipo de cuenta («no_aplica_por_tipo») una fila viva SOLO si sigue exactamente como se leyó (mismo
 * tenant, cuenta, causa, estado y evidencia): una evaluación simultánea que la haya tocado no se pisa. Conserva la
 * evidencia original y añade `notApplicable`. No borra el episodio. Devuelve si se resolvió.
 */
const tsParam = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** D1 · R9: la fila sigue viva y como se leyó (estado, evidencia, lastSeenAt, lastCheckedAt) y la cuenta es tienda AHORA. */
function unchangedStoreRow(tenantId: string, accountId: string, f: FindingRow) {
  return and(
    eq(adsFindings.tenantId, tenantId),
    eq(adsFindings.accountId, accountId),
    eq(adsFindings.id, f.id),
    eq(adsFindings.causeKey, f.causeKey),
    eq(adsFindings.status, f.status),
    inArray(adsFindings.status, ['abierto', 'silenciado']),
    sql`${adsFindings.evidence} = ${JSON.stringify(f.evidence)}::jsonb`,
    // Precisión de milisegundos (la de Date): una evaluación con la misma evidencia pero otra fecha no se pisa.
    sql`date_trunc('milliseconds', ${adsFindings.lastSeenAt}) IS NOT DISTINCT FROM ${tsParam(f.lastSeenAt)}::timestamp`,
    sql`date_trunc('milliseconds', ${adsFindings.lastCheckedAt}) IS NOT DISTINCT FROM ${tsParam(f.lastCheckedAt)}::timestamp`,
    sql`EXISTS (SELECT 1 FROM ${adsAccounts} WHERE ${adsAccounts.tenantId} = ${tenantId} AND ${adsAccounts.id} = ${accountId} AND ${adsAccounts.accountType} = 'tienda')`
  );
}

export async function resolveFindingIfUnchanged(tenantId: string, accountId: string, f: FindingRow, now: Date): Promise<boolean> {
  const rows = await db
    .update(adsFindings)
    .set({ status: 'resuelto', resolvedAt: now, lastCheckedAt: now, evidence: withNotApplicableEvidence(f.evidence, now) as (typeof adsFindings.$inferInsert)['evidence'] })
    .where(unchangedStoreRow(tenantId, accountId, f))
    .returning({ id: adsFindings.id });
  return rows.length > 0;
}

/**
 * D1 · R9: adapta la presentación de un aviso vivo a una tienda (storeFindingPresentation) sin cerrarlo: solo título y
 * evidencia, con los mismos guardas que el cierre. Devuelve si se escribió.
 */
export async function adaptFindingForStoreIfUnchanged(tenantId: string, accountId: string, f: FindingRow, now: Date): Promise<boolean> {
  const p = storeFindingPresentation(f, accountId, now);
  if (!p) return false;
  const rows = await db
    .update(adsFindings)
    .set({ title: p.title, evidence: p.evidence as (typeof adsFindings.$inferInsert)['evidence'] })
    .where(unchangedStoreRow(tenantId, accountId, f))
    .returning({ id: adsFindings.id });
  return rows.length > 0;
}

/**
 * D1 · R9: al marcar una cuenta como tienda, resuelve sus hallazgos vivos que tratan SOLO del formulario (predicado puro
 * de form-finding-applicability) y adapta la presentación de los demás que hablan del formulario (CRM, medición mixta).
 * Sin reevaluar nada ni salir a la red. `pending`: los que siguen vivos y aún por cerrar o adaptar (p. ej. porque una
 * evaluación los tocó a la vez); quien llama no debe dar el cambio por completo si hay alguno.
 */
export async function resolveNotApplicableFormFindings(tenantId: string, accountId: string, now: Date): Promise<{ resolved: number; adapted: number; pending: number }> {
  let resolved = 0;
  let adapted = 0;
  for (const f of await liveFindings(tenantId, accountId)) {
    if (isFormOnlyFinding(f, accountId)) {
      if (await resolveFindingIfUnchanged(tenantId, accountId, f, now)) resolved++;
    } else if (await adaptFindingForStoreIfUnchanged(tenantId, accountId, f, now)) adapted++;
  }
  const pending = (await liveFindings(tenantId, accountId)).filter((f) => isFormOnlyFinding(f, accountId) || storeFindingPresentation(f, accountId, now) !== null).length;
  return { resolved, adapted, pending };
}

/** U3: ¿hay otro hallazgo vivo con la misma causa? (el índice único solo deja uno vivo por causa). */
export async function liveByCause(tenantId: string, causeKey: string, exceptId: string): Promise<boolean> {
  const [r] = await db
    .select({ id: adsFindings.id })
    .from(adsFindings)
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.causeKey, causeKey), inArray(adsFindings.status, ['abierto', 'silenciado']), sql`${adsFindings.id} <> ${exceptId}`))
    .limit(1);
  return Boolean(r);
}

/** U3: reabrir solo si sigue en el estado que se leyó (dos clics a la vez no pisan una evaluación). */
export async function reopenFindingRow(tenantId: string, id: string, fromStatus: string, evidence: Record<string, unknown>): Promise<boolean> {
  const r = await db
    .update(adsFindings)
    .set({ status: 'abierto', silencedUntil: null, resolvedAt: null, evidence })
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.id, id), eq(adsFindings.status, fromStatus)))
    .returning({ id: adsFindings.id });
  return r.length > 0;
}

export async function getFinding(tenantId: string, id: string): Promise<FindingRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.id, id))).limit(1);
  return r ?? null;
}

export type FindingListRow = FindingRow & { accountName: string | null; accountType: TipoCuenta; customerId: string | null; simulated: boolean | null; clientId: string | null; campaignName: string | null };

/** Hallazgos para las pantallas: vivos (y los resueltos o descartados de los últimos `recentDays` si se piden). */
export async function listFindings(tenantId: string, opts: { accountId?: string; includeClosedDays?: number; id?: string } = {}): Promise<FindingListRow[]> {
  const live = inArray(adsFindings.status, ['abierto', 'silenciado']);
  const status = opts.includeClosedDays ? or(live, gte(adsFindings.lastSeenAt, new Date(Date.now() - opts.includeClosedDays * 86_400_000))) : live;
  const rows = await db
    .select({ f: adsFindings, accountName: adsAccounts.name, accountType: adsAccounts.accountType, customerId: adsAccounts.customerId, simulated: adsAccounts.simulated, clientId: adsAccounts.clientId, campaignName: adsCampaigns.name })
    .from(adsFindings)
    .leftJoin(adsAccounts, eq(adsAccounts.id, adsFindings.accountId))
    .leftJoin(adsCampaigns, eq(adsCampaigns.id, adsFindings.campaignId))
    .where(and(eq(adsFindings.tenantId, tenantId), opts.accountId ? eq(adsFindings.accountId, opts.accountId) : sql`true`, opts.id ? eq(adsFindings.id, opts.id) : status))
    .orderBy(desc(adsFindings.firstSeenAt))
    .limit(500);
  return rows.map((r) => ({ ...r.f, accountName: r.accountName, accountType: r.accountType, customerId: r.customerId, simulated: r.simulated, clientId: r.clientId, campaignName: r.campaignName }));
}

/** Interrupciones abiertas aún sin avisar (para la tarea de avisos). */
export async function pendingInterruptions(tenantId: string): Promise<(FindingRow & { simulated: boolean | null; accountName: string | null })[]> {
  const rows = await db
    .select({ f: adsFindings, simulated: adsAccounts.simulated, accountName: adsAccounts.name })
    .from(adsFindings)
    .leftJoin(adsAccounts, eq(adsAccounts.id, adsFindings.accountId))
    // De agencia (sin cuenta) o de cuentas seguidas; las de una cuenta que se dejó de seguir no avisan.
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.status, 'abierto'), eq(adsFindings.channel, 'interrupcion'), isNull(adsFindings.notifyState), or(isNull(adsFindings.accountId), eq(adsAccounts.tracked, true), eq(adsFindings.kind, 'cuenta_no_sirve'))))
    .orderBy(asc(adsFindings.firstSeenAt));
  return rows.map((r) => ({ ...r.f, simulated: r.simulated, accountName: r.accountName }));
}

/** Cierra (resuelto) los hallazgos vivos de una cuenta que deja de seguirse, salvo los de `exceptKind`. */
export async function closeAccountFindings(tenantId: string, accountId: string, now: Date, exceptKind?: string): Promise<number> {
  const rows = await db
    .update(adsFindings)
    .set({ status: 'resuelto', resolvedAt: now, lastCheckedAt: now })
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.accountId, accountId), inArray(adsFindings.status, ['abierto', 'silenciado']), exceptKind ? sql`${adsFindings.kind} <> ${exceptKind}` : sql`true`))
    .returning({ id: adsFindings.id });
  return rows.length;
}

// --- Respuestas del gestor ---------------------------------------------------------------------------------------------

export async function insertResponse(values: typeof adsFindingResponses.$inferInsert): Promise<void> {
  await db.insert(adsFindingResponses).values(values);
}

export async function countResponses(findingId: string, response: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(adsFindingResponses).where(and(eq(adsFindingResponses.findingId, findingId), eq(adsFindingResponses.response, response)));
  return Number(r?.n ?? 0);
}

export type ResponseRow = { findingId: string; response: string; reason: string | null; until: string | null; createdAt: Date; userName: string | null };
export async function responsesFor(tenantId: string, findingIds: string[]): Promise<ResponseRow[]> {
  if (!findingIds.length) return [];
  return db
    .select({ findingId: adsFindingResponses.findingId, response: adsFindingResponses.response, reason: adsFindingResponses.reason, until: adsFindingResponses.until, createdAt: adsFindingResponses.createdAt, userName: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(adsFindingResponses)
    .leftJoin(users, eq(users.id, adsFindingResponses.userId))
    .where(and(eq(adsFindingResponses.tenantId, tenantId), inArray(adsFindingResponses.findingId, findingIds)))
    .orderBy(asc(adsFindingResponses.createdAt));
}

/**
 * Rediseño Ads · E5 (bandeja de Hoy): hallazgos distintos con alguna respuesta hoy (día de Madrid), de cualquier persona del
 * equipo: «revisados hoy», no «resueltos».
 */
export async function respondedToday(tenantId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(distinct ${adsFindingResponses.findingId})::int` })
    .from(adsFindingResponses)
    .where(and(eq(adsFindingResponses.tenantId, tenantId), // Rango sobre la columna (no envuelta en funciones): desde la medianoche de Madrid, pasada a UTC (la columna es UTC).
        sql`${adsFindingResponses.createdAt} >= ((date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') at time zone 'UTC')`));
  return Number(r?.n ?? 0);
}

// --- Revisiones de cuenta ----------------------------------------------------------------------------------------------

export async function insertReview(values: typeof adsAccountReviews.$inferInsert): Promise<void> {
  await db.insert(adsAccountReviews).values(values);
}

export type ReviewRow = { accountId: string; note: string | null; reviewedAt: Date; nextReviewOn: string | null; reviewer: string | null };
export async function listReviews(tenantId: string, accountId?: string, limit = 50): Promise<ReviewRow[]> {
  return db
    .select({ accountId: adsAccountReviews.accountId, note: adsAccountReviews.note, reviewedAt: adsAccountReviews.reviewedAt, nextReviewOn: adsAccountReviews.nextReviewOn, reviewer: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(adsAccountReviews)
    .leftJoin(users, eq(users.id, adsAccountReviews.reviewedBy))
    .where(and(eq(adsAccountReviews.tenantId, tenantId), accountId ? eq(adsAccountReviews.accountId, accountId) : sql`true`))
    .orderBy(desc(adsAccountReviews.reviewedAt))
    .limit(limit);
}

/** Última revisión de cada cuenta. */
export async function lastReviews(tenantId: string): Promise<Map<string, ReviewRow>> {
  const rows = await db.execute<{ account_id: string; note: string | null; reviewed_at: Date; next_review_on: string | null; reviewer: string | null }>(sql`
    SELECT DISTINCT ON (r.account_id) r.account_id, r.note, r.reviewed_at, r.next_review_on::text AS next_review_on, coalesce(u.name, u.email) AS reviewer
    FROM ads_account_reviews r LEFT JOIN users u ON u.id = r.reviewed_by
    WHERE r.tenant_id = ${tenantId}
    ORDER BY r.account_id, r.reviewed_at DESC`);
  return new Map([...rows].map((r) => [r.account_id, { accountId: r.account_id, note: r.note, reviewedAt: new Date(r.reviewed_at), nextReviewOn: r.next_review_on, reviewer: r.reviewer }]));
}

// --- Objetivos (ads_goals) ---------------------------------------------------------------------------------------------

export type GoalRow = typeof adsGoals.$inferSelect;
export async function latestGoal(tenantId: string, clientId: string): Promise<GoalRow | null> {
  const [r] = await db.select().from(adsGoals).where(and(eq(adsGoals.tenantId, tenantId), eq(adsGoals.clientId, clientId))).orderBy(desc(adsGoals.version)).limit(1);
  return r ?? null;
}

export async function latestGoals(tenantId: string): Promise<Map<string, GoalRow>> {
  const rows = await db.select().from(adsGoals).where(eq(adsGoals.tenantId, tenantId)).orderBy(asc(adsGoals.version));
  return new Map(rows.map((r) => [r.clientId, r]));
}

export async function insertGoal(values: typeof adsGoals.$inferInsert): Promise<void> {
  await db.insert(adsGoals).values(values);
}

// --- Datos diarios de las cuentas de un cliente (objetivo provisional) ------------------------------------------------

/** Filtra por `tenantId` además de por cuenta: una fila de otro tenant con el mismo id de cuenta no entra en las cifras. */
export async function dailyTotalsByAccount(accountIds: string[], from: string, to: string, tenantId: string): Promise<{ accountId: string; day: string; cost: number; conversions: number; clicks: number }[]> {
  if (!accountIds.length) return [];
  const rows = await db
    .select({ accountId: adsDailyCampaign.accountId, day: adsDailyCampaign.day, cost: sql<string>`sum(${adsDailyCampaign.cost})`, conversions: sql<string>`sum(coalesce(${adsDailyCampaign.conversions}, 0))`, clicks: sql<string>`sum(${adsDailyCampaign.clicks})` })
    .from(adsDailyCampaign)
    .where(and(eq(adsDailyCampaign.tenantId, tenantId), inArray(adsDailyCampaign.accountId, accountIds), gte(adsDailyCampaign.day, from), lte(adsDailyCampaign.day, to)))
    .groupBy(adsDailyCampaign.accountId, adsDailyCampaign.day);
  return rows.map((r) => ({ accountId: r.accountId, day: r.day, cost: n(r.cost), conversions: n(r.conversions), clicks: n(r.clicks) }));
}

/** Cuentas vinculadas a un cliente. */
export async function accountsOfClient(tenantId: string, clientId: string): Promise<(typeof adsAccounts.$inferSelect)[]> {
  return db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.clientId, clientId)));
}

/** Coberturas de una lista de cuentas del tenant en un tramo (días completos). */
export async function coveredDaysByAccount(accountIds: string[], from: string, to: string, tenantId: string): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (!accountIds.length) return out;
  const rows = await db
    .select({ accountId: adsDailyCoverage.accountId, day: adsDailyCoverage.day })
    .from(adsDailyCoverage)
    .where(and(eq(adsDailyCoverage.tenantId, tenantId), inArray(adsDailyCoverage.accountId, accountIds), gte(adsDailyCoverage.day, from), lte(adsDailyCoverage.day, to), eq(adsDailyCoverage.complete, true)));
  for (const r of rows) (out.get(r.accountId) ?? out.set(r.accountId, new Set()).get(r.accountId)!).add(r.day);
  return out;
}

/** Último cambio de cada cuenta con su autor. */
export async function lastChangeByAccount(tenantId: string): Promise<Map<string, { changeAt: Date; userEmail: string | null; actorClass: string; resourceType: string | null }>> {
  const rows = await db.execute<{ account_id: string; change_at: Date; user_email: string | null; actor_class: string; resource_type: string | null }>(sql`
    SELECT DISTINCT ON (account_id) account_id, change_at, user_email, actor_class, resource_type
    FROM ads_change_events WHERE tenant_id = ${tenantId}
    ORDER BY account_id, change_at DESC`);
  return new Map([...rows].map((r) => [r.account_id, { changeAt: new Date(r.change_at), userEmail: r.user_email, actorClass: r.actor_class, resourceType: r.resource_type }]));
}

/** B1: cambios de presupuesto (recurso CAMPAIGN_BUDGET) por cuenta desde `since`, con la forma que leen las reglas. */
export async function budgetChangesByAccount(tenantId: string, accountIds: string[], since: Date): Promise<Map<string, ChangeIn[]>> {
  const out = new Map<string, ChangeIn[]>();
  if (!accountIds.length) return out;
  const rows = await db
    .select()
    .from(adsChangeEvents)
    .where(and(eq(adsChangeEvents.tenantId, tenantId), inArray(adsChangeEvents.accountId, accountIds), gte(adsChangeEvents.changeAt, since), sql`upper(${adsChangeEvents.resourceType}) = 'CAMPAIGN_BUDGET'`));
  for (const c of rows) {
    const list = out.get(c.accountId) ?? [];
    list.push({ changeAt: c.changeAt, userEmail: c.userEmail, actorClass: c.actorClass, clientType: c.clientType, resourceType: c.resourceType, campaignNativeId: c.campaignNativeId, operation: c.operation, changedFields: c.changedFields ?? [], newValue: c.newValue ?? null, changedResource: c.changedResource });
    out.set(c.accountId, list);
  }
  return out;
}

/** Cambios de una cuenta (línea de tiempo del expediente). */
export async function changesOf(accountId: string, limit = 60): Promise<{ changeAt: Date; userEmail: string | null; actorClass: string; resourceType: string | null; operation: string | null; campaignNativeId: string | null; changedFields: string[] }[]> {
  const rows = await db
    .select({ changeAt: adsChangeEvents.changeAt, userEmail: adsChangeEvents.userEmail, actorClass: adsChangeEvents.actorClass, resourceType: adsChangeEvents.resourceType, operation: adsChangeEvents.operation, campaignNativeId: adsChangeEvents.campaignNativeId, changedFields: adsChangeEvents.changedFields })
    .from(adsChangeEvents)
    .where(eq(adsChangeEvents.accountId, accountId))
    .orderBy(desc(adsChangeEvents.changeAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, changedFields: r.changedFields ?? [] }));
}

// --- Páginas de destino (comprobación) --------------------------------------------------------------------------------

export async function landingToCheck(accountId: string, limit = 20): Promise<(typeof adsLandingUrls.$inferSelect)[]> {
  return db
    .select()
    .from(adsLandingUrls)
    .where(and(eq(adsLandingUrls.accountId, accountId), sql`${adsLandingUrls.cost7d} > 0`))
    .orderBy(desc(adsLandingUrls.cost7d))
    .limit(limit);
}

/** Tope de páginas caídas que se vuelven a pedir en cada pasada, además de las de más gasto. */
export const LANDING_RECHECK_MAX = 5;

/**
 * Páginas caídas, que dejaron de poder comprobarse o con un aviso de formulario, con su aviso vivo y que ya no entran entre las de más gasto (`exclude`): sin volver a pedirlas, el
 * aviso no se cerraría nunca. Primero la que lleva más sin comprobarse, para que con más de `limit` roten. Sin gasto en 7
 * días no hace falta: la regla ya cierra el aviso. Las claves son las de `ruleLandingDown` (cortadas a 300).
 */
export async function downLandingsToRecheck(tenantId: string, accountId: string, exclude: string[], limit = LANDING_RECHECK_MAX): Promise<(typeof adsLandingUrls.$inferSelect)[]> {
  const clave = (tipo: 'landing' | 'formulario') => sql`left(${`${tipo}:`}::text || ${adsLandingUrls.accountId}::text || ':' || ${adsLandingUrls.urlNormalized}, 300)`;
  return db
    .select()
    .from(adsLandingUrls)
    .where(
      and(
        eq(adsLandingUrls.tenantId, tenantId),
        eq(adsLandingUrls.accountId, accountId),
        sql`${adsLandingUrls.cost7d} > 0`,
        exclude.length ? notInArray(adsLandingUrls.id, exclude) : undefined,
        sql`exists (select 1 from ${adsFindings} where ${adsFindings.tenantId} = ${tenantId} and ${adsFindings.accountId} = ${accountId} and ${adsFindings.kind} = 'landing_caida'
          and ${adsFindings.status} in ('abierto', 'silenciado') and ((${adsLandingUrls.lastCheckOk} is not true and ${adsFindings.causeKey} = ${clave('landing')}) or ${adsFindings.causeKey} = ${clave('formulario')}))`
      )
    )
    .orderBy(sql`${adsLandingUrls.lastCheckAt} asc nulls first`)
    .limit(limit);
}

export async function updateLanding(id: string, patch: Partial<typeof adsLandingUrls.$inferInsert>): Promise<void> {
  await db.update(adsLandingUrls).set(patch).where(eq(adsLandingUrls.id, id));
}

// --- Estado de los avisos (en ads_settings.state, fusionado para no pisar otras claves) --------------------------------

export async function patchSettingsState(tenantId: string, patch: Record<string, unknown>): Promise<void> {
  await db.execute(sql`UPDATE ads_settings SET state = coalesce(state, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb, updated_at = now() WHERE tenant_id = ${tenantId}`);
}
