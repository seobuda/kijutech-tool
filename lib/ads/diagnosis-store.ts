import 'server-only';

// Módulo Google Ads · paso 6: lectura y escritura de lo del diagnóstico (sin lógica de negocio). Todo filtrado por
// tenant_id. Tablas: ads_diagnoses (un diagnóstico por cuenta y día), ads_diagnosis_scores (acertado / no acertado / no
// sé), ads_diag_events (calendario del equipo y del cliente) y ads_conversion_lag (curva de madurez).
import { and, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import {
  adsAccounts,
  adsAuditData,
  adsCampaignStatusDaily,
  adsCampaigns,
  adsChangeEvents,
  adsConversionActions,
  adsConversionLag,
  adsDailyCampaign,
  adsDailyConversion,
  adsDailyCoverage,
  adsDiagEvents,
  adsDiagnoses,
  adsDiagnosisScores,
  clientLocations,
  users,
  type AdsDiagnosisRow
} from '@/lib/db/schema';
import type { DiagAction, DiagActionDay, DiagCampaign, DiagCampaignDay, DiagChange, DiagEvent, DiagStatusDay } from '@/lib/ads/diagnosis';
import { externalEvents } from '@/lib/core/capabilities';
import { simDiagEvents } from '@/lib/ads/sim';
import { festivosCargados, festivosFor, guessRegion, type RegionGuess } from '@/lib/ads/festivos-es';

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const share = (v: unknown) => {
  const x = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(x) ? x : null;
};

export type DiagRaw = {
  daily: DiagCampaignDay[];
  covered: Set<string>;
  actions: DiagAction[];
  actionDays: DiagActionDay[];
  campaigns: DiagCampaign[];
  changes: DiagChange[];
  statuses: DiagStatusDay[];
};

/** Todo lo que necesita el árbol de una cuenta desde `from` (días; los cambios con su día en la zona de la cuenta). */
export async function loadDiagRaw(accountId: string, from: string, changeDayOf: (d: Date) => string): Promise<DiagRaw> {
  const camps = await db.select().from(adsCampaigns).where(eq(adsCampaigns.accountId, accountId));
  const nativeOf = new Map(camps.map((c) => [c.id, c.nativeId]));
  const daily = await db
    .select({ campaignId: adsDailyCampaign.campaignId, day: adsDailyCampaign.day, cost: adsDailyCampaign.cost, impressions: adsDailyCampaign.impressions, clicks: adsDailyCampaign.clicks, conversions: adsDailyCampaign.conversions, ext: adsDailyCampaign.ext })
    .from(adsDailyCampaign)
    .where(and(eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from)));
  const cov = await db.select({ day: adsDailyCoverage.day }).from(adsDailyCoverage).where(and(eq(adsDailyCoverage.accountId, accountId), gte(adsDailyCoverage.day, from), eq(adsDailyCoverage.complete, true)));
  const actions = await db.select().from(adsConversionActions).where(eq(adsConversionActions.accountId, accountId));
  const conv = await db
    .select({ action: adsDailyConversion.conversionAction, day: adsDailyConversion.day, v: sql<string>`sum(${adsDailyConversion.conversions})` })
    .from(adsDailyConversion)
    .where(and(eq(adsDailyConversion.accountId, accountId), gte(adsDailyConversion.day, from)))
    .groupBy(adsDailyConversion.conversionAction, adsDailyConversion.day);
  const changes = await db.select().from(adsChangeEvents).where(and(eq(adsChangeEvents.accountId, accountId), gte(adsChangeEvents.changeAt, new Date(`${from}T00:00:00Z`))));
  const statuses = await db.select().from(adsCampaignStatusDaily).where(and(eq(adsCampaignStatusDaily.accountId, accountId), gte(adsCampaignStatusDaily.day, from)));
  return {
    daily: daily.map((d) => {
      const ext = (d.ext ?? {}) as Record<string, unknown>;
      return {
        campaign: nativeOf.get(d.campaignId) ?? d.campaignId,
        day: d.day,
        cost: n(d.cost),
        impressions: n(d.impressions),
        clicks: n(d.clicks),
        conversions: n(d.conversions),
        is: share(ext.searchImpressionShare),
        budgetLost: share(ext.searchBudgetLostImpressionShare),
        rankLost: share(ext.searchRankLostImpressionShare),
        topIs: share(ext.searchTopImpressionShare)
      };
    }),
    covered: new Set(cov.map((c) => c.day)),
    actions: actions.map((a) => ({ resourceName: a.resourceName, name: a.name, primary: Boolean(a.primaryForGoal) && a.includeInConversions !== false && a.status !== 'REMOVED' })),
    actionDays: conv.map((c) => ({ action: c.action, day: c.day, byClick: n(c.v) })),
    campaigns: camps.map((c) => ({ nativeId: c.nativeId, name: c.name, channelType: c.channelType, status: c.status, biddingStrategyType: c.biddingStrategyType, budgetNativeId: c.budgetNativeId, hasTarget: c.targetCpa !== null || c.targetRoas !== null })),
    changes: changes.map((c) => ({ day: changeDayOf(c.changeAt), actorClass: c.actorClass, userEmail: c.userEmail, clientType: c.clientType, resourceType: c.resourceType, campaignNativeId: c.campaignNativeId, operation: c.operation, changedFields: c.changedFields ?? [], oldValue: c.oldValue ?? null, newValue: c.newValue ?? null })),
    statuses: statuses.map((s) => ({ campaign: nativeOf.get(s.campaignId) ?? s.campaignId, day: s.day, biddingStatus: s.biddingStatus, primaryStatus: s.primaryStatus, reasons: s.primaryStatusReasons ?? [] }))
  };
}

// --- Curva de madurez ------------------------------------------------------------------------------------------------

export type LagRow = typeof adsConversionLag.$inferSelect;
export async function lagRows(accountId: string): Promise<LagRow[]> {
  return db.select().from(adsConversionLag).where(eq(adsConversionLag.accountId, accountId));
}
export async function saveLag(tenantId: string, accountId: string, rows: Map<string, Record<string, number>>, at: Date): Promise<void> {
  for (const [action, buckets] of rows) {
    const total = Object.values(buckets).reduce((s, v) => s + v, 0);
    await db
      .insert(adsConversionLag)
      .values({ tenantId, accountId, conversionAction: action.slice(0, 200), buckets, total: total.toFixed(4), computedAt: at })
      .onConflictDoUpdate({ target: [adsConversionLag.accountId, adsConversionLag.conversionAction], set: { buckets, total: total.toFixed(4), computedAt: at } });
  }
}

// --- Calendario (ads_diag_events) ------------------------------------------------------------------------------------

export type DiagEventRow = typeof adsDiagEvents.$inferSelect;
/** Eventos de la cuenta y de toda la agencia que se solapan con un periodo. */
export async function eventsFor(tenantId: string, accountId: string | null, from: string, to: string): Promise<DiagEventRow[]> {
  return db
    .select()
    .from(adsDiagEvents)
    .where(
      and(
        eq(adsDiagEvents.tenantId, tenantId),
        accountId ? or(isNull(adsDiagEvents.accountId), eq(adsDiagEvents.accountId, accountId)) : isNull(adsDiagEvents.accountId),
        lte(adsDiagEvents.day, to),
        or(gte(adsDiagEvents.day, from), gte(adsDiagEvents.endDay, from))
      )
    );
}
/**
 * Tanda 3 (D4-1): comunidad autónoma de la cuenta para los festivos precargados. Primero la ficha del cliente
 * (client_locations, del núcleo: solo se lee) y, si no, las ubicaciones a las que apuntan sus campañas (lo último que
 * descargó la auditoría de higiene, `objetivos_geo`). Si falla la lectura, sin comunidad: solo los nacionales.
 */
export async function holidayRegionFor(tenantId: string, acc: { id: string; clientId?: string | null }): Promise<RegionGuess> {
  try {
    const locs = acc.clientId
      ? await db
          .select({ postalCode: clientLocations.postalCode, region: clientLocations.region, city: clientLocations.city, country: clientLocations.country, isPrimary: clientLocations.isPrimary })
          .from(clientLocations)
          .where(and(eq(clientLocations.tenantId, tenantId), eq(clientLocations.clientId, acc.clientId)))
      : [];
    const [geo] = await db
      .select({ ok: adsAuditData.ok, data: adsAuditData.data })
      .from(adsAuditData)
      .where(and(eq(adsAuditData.tenantId, tenantId), eq(adsAuditData.accountId, acc.id), eq(adsAuditData.kind, 'objetivos_geo')))
      .limit(1);
    const g = (geo?.ok ? geo.data : null) as { targets?: { negative?: boolean; geoId?: string | null; city?: string | null }[]; names?: { id: string; canonicalName?: string | null; name?: string | null }[] } | null;
    const names = new Map((g?.names ?? []).map((x) => [x.id, x.canonicalName ?? x.name ?? '']));
    const geoTexts = (g?.targets ?? [])
      .filter((t) => !t.negative)
      .map((t) => (t.geoId ? (names.get(t.geoId) ?? '') : (t.city ?? '')))
      .filter(Boolean);
    return guessRegion(locs, geoTexts);
  } catch (e) {
    console.error('[ads] comunidad de la cuenta para los festivos', e);
    return { region: null, source: 'no se pudo leer la ficha del cliente' };
  }
}

/**
 * Calendario completo de una cuenta (lo que mira el diagnóstico y, desde la mejora D4, las alarmas de «parada»): lo
 * apuntado en ads_diag_events (de la cuenta y de toda la agencia), el calendario del núcleo (actualizaciones de Google y
 * festivos de la agencia, desde `coreFrom`), los festivos nacionales y autonómicos precargados (tanda 3, D4-1;
 * lib/ads/festivos-es.ts) y, en simulado, el de sim.ts. Un fallo del calendario del núcleo no rompe nada.
 *
 * Lo apuntado a mano manda: un festivo precargado no se añade un día que ya tiene un festivo apuntado (en la cuenta, en la
 * agencia o en el calendario del núcleo). Las cuentas simuladas no llevan los precargados: sus fechas se mueven con hoy y
 * un festivo real que cayera dentro cambiaría sus escenarios según el día en que se mire.
 */
export async function calendarFor(tenantId: string, acc: { id: string; customerId: string; simulated: boolean; clientId?: string | null }, from: string, to: string, coreFrom: string = from): Promise<DiagEvent[]> {
  const events: DiagEvent[] = [];
  const rows = await eventsFor(tenantId, acc.id, from, to);
  // Solo ordenamos los contrastes. Conservamos la prioridad original de festivos y cierres.
  const checks = rows.filter(e => e.accountId === acc.id && e.evidence)
    .sort((a,b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
  for (const e of [...rows.filter(row => !row.evidence), ...checks]) {
    events.push({ day:e.day, endDay:e.endDay, kind:e.kind as DiagEvent['kind'], title:e.title,
      measuredForLeads:e.measuredForLeads, scope:e.accountId ? 'cuenta' : 'agencia',
      ...(e.evidence ? { evidence:e.evidence } : {}) });
  }
  for (const e of await externalEvents(tenantId, coreFrom, to).catch(() => [])) {
    if (e.kind === 'festivo') events.push({ day: e.date, endDay: e.endDate, kind: 'festivo', title: e.title, measuredForLeads: false, scope: 'agencia' });
    else if (e.kind === 'google') events.push({ day: e.date, endDay: e.endDate, kind: 'google', title: e.title, measuredForLeads: false, scope: 'agencia' });
  }
  if (acc.simulated) for (const e of simDiagEvents(acc.customerId, to)) events.push({ ...e, measuredForLeads: false, scope: 'cuenta' });
  else {
    const missing = festivosCargados(from, to);
    if (missing.length) console.warn(`[ads] festivos de España sin cargar para ${missing.join(', ')} (lib/ads/festivos-es.ts)`);
    const guess = await holidayRegionFor(tenantId, acc);
    const marked = events.filter((e) => e.kind === 'festivo');
    const covered = (day: string) => marked.some((e) => day >= e.day && day <= (e.endDay ?? e.day));
    // El título dice si es nacional o de la comunidad y de dónde salió esta; sin comunidad, por qué solo van los nacionales.
    for (const f of festivosFor(guess.region, from, to, guess.source)) {
      if (!covered(f.day)) events.push({ day: f.day, endDay: null, kind: 'festivo', title: f.title, measuredForLeads: false, scope: 'agencia' });
    }
  }
  return events;
}

export type DiagEventListRow = DiagEventRow & { accountName: string | null; userName: string | null };
export async function listEvents(tenantId: string, limit = 200): Promise<DiagEventListRow[]> {
  const rows = await db
    .select({ e: adsDiagEvents, accountName: adsAccounts.name, userName: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(adsDiagEvents)
    .leftJoin(adsAccounts, eq(adsAccounts.id, adsDiagEvents.accountId))
    .leftJoin(users, eq(users.id, adsDiagEvents.createdBy))
    .where(eq(adsDiagEvents.tenantId, tenantId))
    .orderBy(desc(adsDiagEvents.day))
    .limit(limit);
  return rows.map((r) => ({ ...r.e, accountName: r.accountName, userName: r.userName }));
}
export async function insertEvent(values: typeof adsDiagEvents.$inferInsert): Promise<string> {
  const [r] = await db.insert(adsDiagEvents).values(values).returning({ id: adsDiagEvents.id });
  return r.id;
}
export async function deleteEvent(tenantId: string, id: string, allowEvidence = false): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const r = await db.delete(adsDiagEvents).where(and(eq(adsDiagEvents.tenantId, tenantId), eq(adsDiagEvents.id, id), allowEvidence ? undefined : isNull(adsDiagEvents.evidence))).returning({ id: adsDiagEvents.id });
  return r.length > 0;
}

// --- Diagnósticos ----------------------------------------------------------------------------------------------------

export async function upsertDiagnosis(values: Omit<typeof adsDiagnoses.$inferInsert, 'id' | 'createdAt'>): Promise<string> {
  const now = new Date();
  const [r] = await db
    .insert(adsDiagnoses)
    .values({ ...values, updatedAt: now })
    .onConflictDoUpdate({
      target: [adsDiagnoses.accountId, adsDiagnoses.asOf],
      set: { status: values.status, kpi: values.kpi, wouldAlert: values.wouldAlert, fyi: values.fyi, confidence: values.confidence, causeKind: values.causeKind, title: values.title, exposure: values.exposure, currency: values.currency, diagnosis: values.diagnosis, updatedAt: now }
    })
    .returning({ id: adsDiagnoses.id });
  return r.id;
}
export async function setDiagnosisFinding(tenantId: string, id: string, findingId: string | null): Promise<void> {
  await db.update(adsDiagnoses).set({ findingId }).where(and(eq(adsDiagnoses.tenantId, tenantId), eq(adsDiagnoses.id, id)));
}
export async function diagnosisOn(accountId: string, asOf: string): Promise<AdsDiagnosisRow | null> {
  const [r] = await db.select().from(adsDiagnoses).where(and(eq(adsDiagnoses.accountId, accountId), eq(adsDiagnoses.asOf, asOf))).limit(1);
  return r ?? null;
}
export async function getDiagnosis(tenantId: string, id: string): Promise<AdsDiagnosisRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await db.select().from(adsDiagnoses).where(and(eq(adsDiagnoses.tenantId, tenantId), eq(adsDiagnoses.id, id))).limit(1);
  return r ?? null;
}
/** El diagnóstico que dio pie a un hallazgo 13 (el más reciente). */
export async function diagnosisOfFinding(tenantId: string, findingId: string): Promise<AdsDiagnosisRow | null> {
  const [r] = await db.select().from(adsDiagnoses).where(and(eq(adsDiagnoses.tenantId, tenantId), eq(adsDiagnoses.findingId, findingId))).orderBy(desc(adsDiagnoses.asOf)).limit(1);
  return r ?? null;
}
export type DiagnosisListRow = AdsDiagnosisRow & { accountName: string | null; simulated: boolean | null };
export async function listDiagnoses(tenantId: string, opts: { since: string; onlyInteresting?: boolean; onlyAlert?: boolean; accountId?: string; limit?: number }): Promise<DiagnosisListRow[]> {
  const rows = await db
    .select({ d: adsDiagnoses, accountName: adsAccounts.name, simulated: adsAccounts.simulated })
    .from(adsDiagnoses)
    .leftJoin(adsAccounts, eq(adsAccounts.id, adsDiagnoses.accountId))
    .where(
      and(
        eq(adsDiagnoses.tenantId, tenantId),
        gte(adsDiagnoses.asOf, opts.since),
        opts.accountId ? eq(adsDiagnoses.accountId, opts.accountId) : sql`true`,
        opts.onlyInteresting ? inArray(adsDiagnoses.status, ['anotado', 'diagnosticado', 'no_concluyente', 'no_comprobado']) : sql`true`,
        opts.onlyAlert ? eq(adsDiagnoses.wouldAlert, true) : sql`true`
      )
    )
    .orderBy(desc(adsDiagnoses.asOf), desc(adsDiagnoses.wouldAlert))
    .limit(opts.limit ?? 300);
  return rows.map((r) => ({ ...r.d, accountName: r.accountName, simulated: r.simulated }));
}
/** Días de la ventana de los diagnósticos que habrían avisado (no entran en la línea base: 5.5, higiene). */
export async function flaggedWindows(accountId: string, since: string): Promise<{ from: string; to: string }[]> {
  const rows = await db.select({ d: adsDiagnoses.diagnosis }).from(adsDiagnoses).where(and(eq(adsDiagnoses.accountId, accountId), gte(adsDiagnoses.asOf, since), eq(adsDiagnoses.wouldAlert, true)));
  return rows
    .map((r) => (r.d as { startDay?: string; window?: { to?: string } }) ?? {})
    .filter((d) => d.startDay && d.window?.to)
    .map((d) => ({ from: d.startDay!, to: d.window!.to! }));
}

// --- Puntuaciones ----------------------------------------------------------------------------------------------------

export async function upsertScore(tenantId: string, diagnosisId: string, userId: number, score: string, note: string | null): Promise<void> {
  const now = new Date();
  await db
    .insert(adsDiagnosisScores)
    .values({ tenantId, diagnosisId, userId, score, note, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: [adsDiagnosisScores.diagnosisId, adsDiagnosisScores.userId], set: { score, note, updatedAt: now } });
}
export type ScoreRow = { diagnosisId: string; userId: number | null; score: string; note: string | null; userName: string | null; updatedAt: Date };
export async function scoresFor(tenantId: string, ids: string[]): Promise<ScoreRow[]> {
  if (!ids.length) return [];
  return db
    .select({ diagnosisId: adsDiagnosisScores.diagnosisId, userId: adsDiagnosisScores.userId, score: adsDiagnosisScores.score, note: adsDiagnosisScores.note, userName: sql<string | null>`coalesce(${users.name}, ${users.email})`, updatedAt: adsDiagnosisScores.updatedAt })
    .from(adsDiagnosisScores)
    .leftJoin(users, eq(users.id, adsDiagnosisScores.userId))
    .where(and(eq(adsDiagnosisScores.tenantId, tenantId), inArray(adsDiagnosisScores.diagnosisId, ids)));
}
/** Recuento de puntuaciones desde una fecha (APR-07: tasa de alertas útiles). */
export async function scoreTotals(tenantId: string, since: Date): Promise<Record<string, number>> {
  const rows = await db
    .select({ score: adsDiagnosisScores.score, n: sql<number>`count(*)::int` })
    .from(adsDiagnosisScores)
    .where(and(eq(adsDiagnosisScores.tenantId, tenantId), gte(adsDiagnosisScores.updatedAt, since)))
    .groupBy(adsDiagnosisScores.score);
  return Object.fromEntries(rows.map((r) => [r.score, Number(r.n)]));
}
