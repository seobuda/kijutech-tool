import 'server-only';

// Módulo Google Ads · lo que ven las pantallas de leads (diseño «Paso leads»). Nada sensible al navegador: los
// identificadores de clic NUNCA salen de aquí (solo «tiene identificador» y la plataforma); la cuota del cliente solo para
// administradores; la credencial, enmascarada. Sin llamadas a Google ni a GoHighLevel para pintarse.
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsConversionActions, adsDailyCampaign, adsDailyConversion, adsLeadClients, adsLeadReconciliations, adsLeadUploads, adsSettings, clientConnections, clientLeads, clients } from '@/lib/db/schema';
import {
  closeRateTrend,
  combinedAcquisitionCost,
  groupTotals,
  leadGate,
  optimizationLadder,
  outOfZone,
  qualityByCampaign,
  qualityByService,
  qualityByVia,
  spamByBand,
  stageValues,
  suggestSensitive,
  testClickCode,
  totalLeadsArbiter,
  actionNameWarning,
  type QCampaign,
  type QLead,
  type LeadStage,
  type InvalidReason
} from '@/lib/ads/lead-rules';
import { clickLeakFor, dmKeyOf, getLeadClient, getLeadSettings, legalOf, linksFor, listsFor, switchesOf, clientAccounts } from '@/lib/ads/lead-store';
import { uploadReadiness } from '@/lib/ads/lead-upload';
import { simLeadDataset, SIM_LEAD_CLIENT } from '@/lib/ads/lead-sim';
import { crmFreshness, type CrmFreshness } from '@/lib/ads/lead-freshness';

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export type Quality = {
  campaigns: ReturnType<typeof qualityByCampaign>;
  groups: ReturnType<typeof groupTotals>;
  services: ReturnType<typeof qualityByService>;
  spam: ReturnType<typeof spamByBand>;
  stageValues: ReturnType<typeof stageValues>;
  ladder: ReturnType<typeof optimizationLadder>;
  outOfZone: ReturnType<typeof outOfZone>;
  vias: ReturnType<typeof qualityByVia>;
  closeRate: ReturnType<typeof closeRateTrend>;
  arbiter: ReturnType<typeof totalLeadsArbiter> & { months: { month: string; totalLeads: number; googleConversions: number | null }[] };
  combinedCost: number | null;
};

export function computeQuality(leads: QLead[], campaigns: QCampaign[], months: { month: string; totalLeads: number; googleConversions: number | null }[], now: Date, fee: { monthly: number | null; spend90: number } | null): Quality {
  const salesReported = leads.some((l) => l.stage === 'venta');
  const campaignsQ = qualityByCampaign(leads, campaigns, { salesReported });
  const d30 = now.getTime() - 30 * 86_400_000;
  const recent = leads.filter((l) => !l.isTest && l.submittedAt.getTime() >= d30);
  const sales90 = leads.filter((l) => !l.isTest && l.stage === 'venta').length;
  return {
    campaigns: campaignsQ,
    groups: groupTotals(campaignsQ.rows),
    services: qualityByService(leads),
    spam: spamByBand(leads),
    stageValues: stageValues(leads),
    ladder: optimizationLadder(recent.filter((l) => l.stage === 'cualificado' || l.stage === 'venta').length, recent.filter((l) => l.stage === 'venta').length, recent.some((l) => l.stage === 'venta' && l.value !== null)),
    outOfZone: outOfZone(leads),
    vias: qualityByVia(leads),
    closeRate: closeRateTrend(leads, now),
    arbiter: { ...totalLeadsArbiter(months), months },
    combinedCost: fee ? combinedAcquisitionCost(fee.spend90, fee.monthly === null ? null : fee.monthly * 3, sales90) : null
  };
}

export type LeadClientSummary = {
  clientId: string;
  name: string;
  hasGhl: boolean;
  accounts: number;
  authorized: boolean;
  revokedAt: string | null;
  sensitive: boolean | null;
  sensitiveSuggested: boolean;
  sensitiveWhy: string | null;
  sensitiveCaptureAllowed: boolean;
  weeklyList: boolean;
  uploadEnabled: boolean;
  gate: ReturnType<typeof leadGate>;
  leak: Awaited<ReturnType<typeof clickLeakFor>>;
  captureVerifiedAt: string | null;
  /** Lote 6A (U32): ¿están al día los leads del CRM? null = sin GoHighLevel conectado. */
  crm: CrmFreshness | null;
};

export type LeadsOverview = {
  legal: { done: boolean; by: string | null; at: string | null; note: string | null };
  dmKeyHint: string | null;
  values: { retentionMonths: number; planPerWeek: number; qualifiedValue: number; currency: string };
  clients: LeadClientSummary[];
  simulated: boolean;
  simDemo: { client: string; quality: Quality } | null;
};

/** Pantalla principal de leads: interruptores, clientes con su estado y, en simulado, una demostración. */
export async function leadsOverview(tenantId: string, now = new Date()): Promise<LeadsOverview> {
  const [s, adsRow] = await Promise.all([getLeadSettings(tenantId), db.select({ authMode: adsSettings.authMode }).from(adsSettings).where(eq(adsSettings.tenantId, tenantId)).limit(1)]);
  const legal = legalOf(s);
  const accountClients = await db.select({ clientId: adsAccounts.clientId, n: sql<number>`count(*)::int` }).from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.simulated, false), sql`${adsAccounts.clientId} IS NOT NULL`)).groupBy(adsAccounts.clientId);
  const ghl = await db.select({ clientId: clientConnections.clientId, status: clientConnections.status, lastOkAt: clientConnections.lastOkAt, lastSyncAt: clientConnections.lastSyncAt }).from(clientConnections).where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.kind, 'gohighlevel')));
  const ids = [...new Set([...accountClients.map((a) => a.clientId as string), ...ghl.map((g) => g.clientId)])];
  const rows = ids.length ? await db.select({ id: clients.id, name: clients.name, businessType: clients.businessType, sector: clients.sector }).from(clients).where(and(eq(clients.tenantId, tenantId), inArray(clients.id, ids))) : [];
  const switches = ids.length ? await db.select().from(adsLeadClients).where(and(eq(adsLeadClients.tenantId, tenantId), inArray(adsLeadClients.clientId, ids))) : [];
  const out: LeadClientSummary[] = [];
  for (const c of rows.sort((a, b) => a.name.localeCompare(b.name, 'es'))) {
    const sw = switches.find((x) => x.clientId === c.id) ?? null;
    const sug = suggestSensitive(c.businessType, c.sector);
    out.push({
      clientId: c.id,
      name: c.name,
      hasGhl: ghl.some((g) => g.clientId === c.id),
      accounts: Number(accountClients.find((a) => a.clientId === c.id)?.n ?? 0),
      authorized: Boolean(sw?.authorized),
      revokedAt: sw?.revokedAt?.toISOString() ?? null,
      sensitive: sw?.sensitive ?? null,
      sensitiveSuggested: sug.suggested,
      sensitiveWhy: sug.why,
      sensitiveCaptureAllowed: Boolean(sw?.sensitiveCaptureAllowed),
      weeklyList: Boolean(sw?.weeklyList),
      uploadEnabled: Boolean(sw?.uploadEnabled),
      gate: leadGate(legal, switchesOf(sw)),
      leak: await clickLeakFor(tenantId, c.id, now),
      captureVerifiedAt: sw?.captureVerifiedAt?.toISOString() ?? null,
      crm: crmFreshness(ghl.find((g) => g.clientId === c.id) ?? null, now)
    });
  }
  const simulated = adsRow[0]?.authMode === 'sim';
  let simDemo: LeadsOverview['simDemo'] = null;
  if (simulated) {
    const d = simLeadDataset(now);
    simDemo = { client: SIM_LEAD_CLIENT, quality: computeQuality(d.leads, d.campaigns, d.months, now, null) };
  }
  return {
    legal: { done: legal.done, by: legal.by ?? null, at: legal.at ?? null, note: legal.note ?? null },
    dmKeyHint: s?.dmKeyHint ?? null,
    values: { retentionMonths: s?.retentionMonths ?? 13, planPerWeek: s?.planPerWeek ?? 2, qualifiedValue: Number(s?.qualifiedValue ?? 1), currency: s?.currency ?? 'EUR' },
    clients: out,
    simulated,
    simDemo
  };
}

export type LinkView = { id: string; submittedAt: string; campaign: string | null; platform: string; hasClickId: boolean; storedClickId: boolean; consent: string; stage: LeadStage; invalidReason: InvalidReason | null; stageSource: string | null; value: number | null; service: string | null; isTest: boolean; formName: string | null };
// Lote 6A (U22): `saved` = la marca ya guardada de ese contacto (para «Guardar marcas» sin cerrar la lista).
export type ListView = { id: string; week: string; status: string; subject: string; body: string; items: { n: number; at: string; formName: string | null; page: string | null; channel: string; saved: { stage: LeadStage; invalidReason: InvalidReason | null; fromList: boolean } | null }[]; omitted: number; replyText: string | null; repliedAt: string | null; suggestion: Record<string, number[]>; sentBy: string | null };

export type ClientLeadsView = {
  client: { id: string; name: string };
  isAdmin: boolean;
  /** Lote 6A: la herramienta está en modo simulado (aviso «SIMULADO» en la pantalla). */
  simulated: boolean;
  /** Lote 6A (U32): ¿están al día los leads del CRM? null = sin GoHighLevel conectado. */
  crm: CrmFreshness | null;
  gate: ReturnType<typeof leadGate>;
  switches: ReturnType<typeof switchesOf> & { authorizationNote: string | null; sensitiveNote: string | null; testConsentAt: string | null; primaryConfirmedAt: string | null; uploadAccountId: string | null; actionQualified: string | null; actionSale: string | null; purgeHoldNote: string | null; revokedAt: string | null };
  sensitiveSuggestion: { suggested: boolean; why: string | null };
  leak: Awaited<ReturnType<typeof clickLeakFor>>;
  testCode: string;
  captureVerifiedAt: string | null;
  captureCheck: { at?: string; results?: { url: string; carries: boolean | null; script: string | null; note: string }[] };
  lists: ListView[];
  links: LinkView[];
  quality: Quality | null;
  uploads: { counts: Record<string, number>; reconciliations: { account: string; action: string; day: string; sent: number; noConsent: number; counted: number | null; ratio: number | null; alert: string | null }[]; accounts: { id: string; label: string; actions: { resourceName: string; name: string; type: string | null; primary: boolean | null; warning: string | null }[] }[]; readiness: { reason: string | null; actions: Record<string, { resource: string; problem: string | null }> } } | null;
};

export async function clientLeadsView(tenantId: string, clientId: string, isAdmin: boolean, now = new Date()): Promise<ClientLeadsView | null> {
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return null;
  const [c] = await db.select({ id: clients.id, name: clients.name, businessType: clients.businessType, sector: clients.sector, monthlyFee: clients.monthlyFee }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  if (!c) return null;
  const [s, sw, adsRow, conn] = await Promise.all([
    getLeadSettings(tenantId),
    getLeadClient(tenantId, clientId),
    db.select({ authMode: adsSettings.authMode }).from(adsSettings).where(eq(adsSettings.tenantId, tenantId)).limit(1),
    db.select({ status: clientConnections.status, lastOkAt: clientConnections.lastOkAt, lastSyncAt: clientConnections.lastSyncAt }).from(clientConnections).where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, 'gohighlevel'))).limit(1)
  ]);
  const legal = legalOf(s);
  const gate = leadGate(legal, switchesOf(sw));
  const since90 = new Date(now.getTime() - 90 * 86_400_000);
  const links = gate.quality ? await linksFor(tenantId, clientId, new Date(now.getTime() - 400 * 86_400_000)) : [];
  const leadIds = links.map((l) => l.leadId);
  const forms = leadIds.length ? new Map((await db.select({ id: clientLeads.id, formName: clientLeads.formName }).from(clientLeads).where(inArray(clientLeads.id, leadIds.slice(0, 5000)))).map((r) => [r.id, r.formName])) : new Map<string, string | null>();
  const accounts = await clientAccounts(tenantId, clientId);
  const camps = accounts.length ? await db.select({ id: adsCampaigns.id, nativeId: adsCampaigns.nativeId, name: adsCampaigns.name, channelType: adsCampaigns.channelType }).from(adsCampaigns).where(inArray(adsCampaigns.accountId, accounts.map((a) => a.id))) : [];
  const costs = camps.length
    ? new Map(
        (
          await db
            .select({ campaignId: adsDailyCampaign.campaignId, c: sql<string>`sum(${adsDailyCampaign.cost})` })
            .from(adsDailyCampaign)
            .where(and(inArray(adsDailyCampaign.campaignId, camps.map((x) => x.id)), gte(adsDailyCampaign.day, ymd(since90))))
            .groupBy(adsDailyCampaign.campaignId)
        ).map((r) => [r.campaignId, Number(r.c ?? 0)])
      )
    : new Map<string, number>();
  const qCamps: QCampaign[] = camps.map((x) => ({ nativeId: x.nativeId, name: x.name, channelType: x.channelType, cost: costs.get(x.id) ?? 0, brand: false }));
  const campName = new Map(camps.map((x) => [x.nativeId, x.name ?? x.nativeId]));

  let quality: Quality | null = null;
  if (gate.quality) {
    const qLeads: QLead[] = links
      .filter((l) => l.submittedAt >= since90 || l.stage === 'venta')
      .map((l) => ({ id: l.id, submittedAt: l.submittedAt, stage: l.stage as LeadStage, invalidReason: l.invalidReason as InvalidReason | null, campaignNativeId: l.campaignNativeId, formName: forms.get(l.leadId) ?? null, service: l.service, value: l.value === null ? null : Number(l.value), isTest: l.isTest }));
    const months = await monthlyArbiter(tenantId, clientId, accounts.map((a) => a.id), now);
    const spend90 = [...costs.values()].reduce((a, b) => a + b, 0);
    quality = computeQuality(qLeads, qCamps, months, now, isAdmin ? { monthly: c.monthlyFee === null ? null : Number(c.monthlyFee), spend90 } : null);
  }

  const lists = gate.quality ? await listsFor(tenantId, clientId) : [];
  // Lote 6A (U22): la marca guardada de cada contacto de las listas (el identificador del lead no sale de aquí).
  // Lote final: `fromList` = la puso una lista (se puede quitar desde la lista); una marca a mano en el lead, no.
  const savedMark = new Map(links.filter((l) => l.stage !== 'nuevo').map((l) => [l.leadId, { stage: l.stage as LeadStage, invalidReason: (l.invalidReason ?? null) as InvalidReason | null, fromList: l.stageSource === 'lista' }]));
  let uploads: ClientLeadsView['uploads'] = null;
  if (isAdmin && sw) {
    const counts = Object.fromEntries((await db.select({ st: adsLeadUploads.status, n: sql<number>`count(*)::int` }).from(adsLeadUploads).where(and(eq(adsLeadUploads.tenantId, tenantId), eq(adsLeadUploads.clientId, clientId))).groupBy(adsLeadUploads.status)).map((r) => [r.st, Number(r.n)]));
    const rec = accounts.length ? await db.select().from(adsLeadReconciliations).where(inArray(adsLeadReconciliations.accountId, accounts.map((a) => a.id))).orderBy(desc(adsLeadReconciliations.day)).limit(10) : [];
    const allActions = await db.select({ accountId: adsConversionActions.accountId, resourceName: adsConversionActions.resourceName, name: adsConversionActions.name, type: adsConversionActions.type, primary: adsConversionActions.primaryForGoal, status: adsConversionActions.status }).from(adsConversionActions).where(eq(adsConversionActions.tenantId, tenantId));
    const readiness = await uploadReadiness(tenantId, sw, Boolean(dmKeyOf(s)), legal);
    uploads = {
      counts,
      reconciliations: rec.map((r) => ({ account: accounts.find((a) => a.id === r.accountId)?.name ?? r.accountId, action: r.actionResource, day: r.day, sent: r.sent, noConsent: r.noConsent, counted: r.counted === null ? null : Number(r.counted), ratio: r.ratio === null ? null : Number(r.ratio), alert: r.alert })),
      accounts: accounts.map((a) => ({
        id: a.id,
        label: `${a.name ?? a.customerId} (${a.customerId})`,
        actions: allActions
          .filter((x) => x.accountId === a.id && x.status !== 'REMOVED')
          .map((x) => ({ resourceName: x.resourceName, name: x.name ?? x.resourceName, type: x.type, primary: x.primary, warning: actionNameWarning(x.name, allActions.filter((y) => y.accountId !== a.id).map((y) => y.name ?? '')) }))
      })),
      readiness: { reason: readiness.gate.reasons.upload, actions: readiness.actions as Record<string, { resource: string; problem: string | null }> }
    };
  }

  return {
    client: { id: c.id, name: c.name },
    isAdmin,
    simulated: adsRow[0]?.authMode === 'sim',
    crm: crmFreshness(conn[0] ?? null, now),
    gate,
    switches: {
      ...switchesOf(sw),
      authorizationNote: sw?.authorizationNote ?? null,
      sensitiveNote: sw?.sensitiveNote ?? null,
      testConsentAt: sw?.testConsentAt?.toISOString() ?? null,
      primaryConfirmedAt: sw?.primaryConfirmedAt?.toISOString() ?? null,
      uploadAccountId: sw?.uploadAccountId ?? null,
      actionQualified: sw?.actionQualified ?? null,
      actionSale: sw?.actionSale ?? null,
      purgeHoldNote: sw?.purgeHoldNote ?? null,
      revokedAt: sw?.revokedAt?.toISOString() ?? null
    },
    sensitiveSuggestion: suggestSensitive(c.businessType, c.sector),
    leak: await clickLeakFor(tenantId, clientId, now),
    testCode: testClickCode(clientId),
    captureVerifiedAt: sw?.captureVerifiedAt?.toISOString() ?? null,
    captureCheck: (sw?.captureCheck ?? {}) as ClientLeadsView['captureCheck'],
    lists: lists.map((l) => ({ id: l.id, week: l.week, status: l.status, subject: l.subject, body: l.body, items: l.items.map(({ leadId, ...rest }) => ({ ...rest, saved: savedMark.get(leadId) ?? null })), omitted: l.omitted, replyText: l.replyText, repliedAt: l.repliedAt?.toISOString() ?? null, suggestion: l.suggestion, sentBy: l.sentBy })),
    links: links
      .filter((l) => l.submittedAt >= since90)
      .slice(0, 200)
      .map((l) => ({ id: l.id, submittedAt: l.submittedAt.toISOString(), campaign: l.campaignNativeId ? (campName.get(l.campaignNativeId) ?? l.campaignNativeId) : null, platform: l.platform, hasClickId: l.hasClickId, storedClickId: Boolean(l.gclid || l.gbraid || l.wbraid), consent: l.consent, stage: l.stage as LeadStage, invalidReason: l.invalidReason as InvalidReason | null, stageSource: l.stageSource, value: l.value === null ? null : Number(l.value), service: l.service, isTest: l.isTest, formName: forms.get(l.leadId) ?? null })),
    quality,
    uploads
  };
}

/**
 * NEG-06: formularios recibidos por mes (todas las fuentes) y conversiones de formulario de Google, 6 meses cerrados.
 * Lote 6A: la fecha de corte va con `lt` (con columna): un Date suelto dentro de sql`` rompe con postgres 3.4.9 y tumbaba
 * la página de leads del cliente en cuanto tenía los leads activados.
 */
async function monthlyArbiter(tenantId: string, clientId: string, accountIds: string[], now: Date) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 6, 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const leads = await db
    .select({ m: sql<string>`to_char(${clientLeads.submittedAt}, 'YYYY-MM')`, n: sql<number>`count(*)::int` })
    .from(clientLeads)
    .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), gte(clientLeads.submittedAt, start), lt(clientLeads.submittedAt, end)))
    .groupBy(sql`1`);
  const formActions = accountIds.length ? await db.select({ r: adsConversionActions.resourceName }).from(adsConversionActions).where(and(inArray(adsConversionActions.accountId, accountIds), eq(adsConversionActions.category, 'SUBMIT_LEAD_FORM'))) : [];
  const conv = formActions.length
    ? await db
        .select({ m: sql<string>`to_char(${adsDailyConversion.day}::date, 'YYYY-MM')`, n: sql<string>`sum(coalesce(${adsDailyConversion.conversionsByConvDate}, ${adsDailyConversion.conversions}, 0))` })
        .from(adsDailyConversion)
        .where(and(inArray(adsDailyConversion.accountId, accountIds), inArray(adsDailyConversion.conversionAction, formActions.map((f) => f.r)), gte(adsDailyConversion.day, ymd(start)), sql`${adsDailyConversion.day} < ${ymd(end)}`))
        .groupBy(sql`1`)
    : [];
  const out: { month: string; totalLeads: number; googleConversions: number | null }[] = [];
  for (let i = 0; i < 6; i++) {
    const m = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1)).toISOString().slice(0, 7);
    const g = conv.find((x) => x.m === m);
    out.push({ month: m, totalLeads: Number(leads.find((x) => x.m === m)?.n ?? 0), googleConversions: formActions.length ? Number(g?.n ?? 0) : null });
  }
  return out;
}
