import 'server-only';

// Módulo Google Ads · cohortes del CRM: lectura (ADS-17-CRM). Solo lee, siempre por tenant Y cliente, y nunca llama a
// Google ni al CRM. Al navegador solo salen agregados (`CohortView`): ni ids de lead, ni identificadores de clic, ni
// formularios ni datos de personas. La importación de llamadas y WhatsApp se recibe como texto, se valida y NO se guarda.
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsConversionActions, adsDailyConversion, adsLeadClients, adsLeadLinks, clientLeads, clients } from '@/lib/db/schema';
import { clientAccounts, SUPPRESSED } from '@/lib/ads/lead-store';
import { isInvalidReason, isStage } from '@/lib/ads/lead-rules';
import { buildCohortView, closedMonths, parseAggregateImport, type BusinessMonthInput, type CohortLead, type CohortView } from '@/lib/ads/cohorts/rules';

export class CohortError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
    this.name = 'CohortError';
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Meses de leads que se leen (la conservación por defecto es de 13). */
export const COHORT_READ_MONTHS = 15;

/** El cliente existe en ESTE tenant y tiene autorizado el tratamiento de leads; si no, error sin pistas. */
async function assertLeadClient(tenantId: string, clientId: string): Promise<void> {
  if (!UUID_RE.test(tenantId) || !UUID_RE.test(clientId)) throw new CohortError('Cliente no encontrado.');
  const [own] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  if (!own) throw new CohortError('Cliente no encontrado.');
  const [sw] = await db
    .select({ authorized: adsLeadClients.authorized })
    .from(adsLeadClients)
    .where(and(eq(adsLeadClients.tenantId, tenantId), eq(adsLeadClients.clientId, clientId)))
    .limit(1);
  if (!sw?.authorized) throw new CohortError('El cliente no ha autorizado el tratamiento de leads.');
}

/** Leads del cliente reducidos a lo que necesita la curva (la clave es el id del lead del núcleo y no sale de aquí). */
async function cohortLeads(tenantId: string, clientId: string, since: Date): Promise<CohortLead[]> {
  const rows = await db
    .select({ leadId: adsLeadLinks.leadId, submittedAt: adsLeadLinks.submittedAt, stage: adsLeadLinks.stage, stageAt: adsLeadLinks.stageAt, invalidReason: adsLeadLinks.invalidReason, isTest: adsLeadLinks.isTest })
    .from(adsLeadLinks)
    .where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.clientId, clientId), gte(adsLeadLinks.submittedAt, since), sql`${adsLeadLinks.stageSource} IS DISTINCT FROM ${SUPPRESSED}`));
  return rows
    .filter((r) => isStage(r.stage))
    .map((r) => ({ dedupKey: r.leadId, submittedAt: r.submittedAt, stage: r.stage as CohortLead['stage'], stageAt: r.stageAt, invalidReason: isInvalidReason(r.invalidReason) ? r.invalidReason : null, isTest: r.isTest }));
}

const CATEGORY_GROUP: Record<string, 'googleForms' | 'googleCalls' | 'googleContacts'> = { SUBMIT_LEAD_FORM: 'googleForms', PHONE_CALL_LEAD: 'googleCalls', CONTACT: 'googleContacts' };

/** Formularios del negocio (todas las fuentes) y conversiones de contacto de Google por mes cerrado. */
async function businessMonths(tenantId: string, clientId: string, now: Date): Promise<BusinessMonthInput[]> {
  const months = closedMonths(now, 6);
  const start = new Date(`${months[0]}-01T00:00:00Z`);
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const forms = await db
    .select({ m: sql<string>`to_char(${clientLeads.submittedAt}, 'YYYY-MM')`, n: sql<number>`count(*)::int` }) // único por (tenant, proveedor, id externo)
    .from(clientLeads)
    .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, clientId), gte(clientLeads.submittedAt, start), lt(clientLeads.submittedAt, end)))
    .groupBy(sql`1`);
  const accountIds = (await clientAccounts(tenantId, clientId)).map((a) => a.id);
  const actions = accountIds.length
    ? await db
        .select({ r: adsConversionActions.resourceName, c: adsConversionActions.category })
        .from(adsConversionActions)
        .where(and(eq(adsConversionActions.tenantId, tenantId), inArray(adsConversionActions.accountId, accountIds), inArray(adsConversionActions.category, Object.keys(CATEGORY_GROUP))))
    : [];
  const groupOf = new Map(actions.map((a) => [a.r, CATEGORY_GROUP[a.c ?? '']]));
  const conv = actions.length
    ? await db
        .select({ m: sql<string>`to_char(${adsDailyConversion.day}::date, 'YYYY-MM')`, a: adsDailyConversion.conversionAction, n: sql<string>`sum(coalesce(${adsDailyConversion.conversionsByConvDate}, ${adsDailyConversion.conversions}, 0))` })
        .from(adsDailyConversion)
        .where(and(eq(adsDailyConversion.tenantId, tenantId), inArray(adsDailyConversion.accountId, accountIds), inArray(adsDailyConversion.conversionAction, actions.map((a) => a.r)), gte(adsDailyConversion.day, months[0] + '-01'), sql`${adsDailyConversion.day} < ${end.toISOString().slice(0, 10)}`))
        .groupBy(sql`1`, adsDailyConversion.conversionAction)
    : [];
  const has = (g: 'googleForms' | 'googleCalls' | 'googleContacts') => actions.some((a) => CATEGORY_GROUP[a.c ?? ''] === g);
  return months.map((month) => {
    const sum = (g: 'googleForms' | 'googleCalls' | 'googleContacts') => (has(g) ? conv.filter((c) => c.m === month && groupOf.get(c.a) === g).reduce((s, c) => s + Number(c.n ?? 0), 0) : null);
    return { month, forms: Number(forms.find((f) => f.m === month)?.n ?? 0), googleForms: sum('googleForms'), googleCalls: sum('googleCalls'), googleContacts: sum('googleContacts') };
  });
}

/** Vista de cohortes de un cliente. `importText`: llamadas y WhatsApp agregados pegados por la persona (no se guarda). */
export async function cohortView(tenantId: string, clientId: string, importText: string | null = null, now: Date = new Date()): Promise<CohortView> {
  await assertLeadClient(tenantId, clientId);
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - COHORT_READ_MONTHS, 1));
  const [leads, business] = await Promise.all([cohortLeads(tenantId, clientId, since), businessMonths(tenantId, clientId, now)]);
  const imp = importText === null ? null : parseAggregateImport(importText, now);
  return buildCohortView(leads, business, imp, now);
}
