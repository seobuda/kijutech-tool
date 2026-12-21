import 'server-only';

// Módulo Google Ads · paso 5: lo que no se ve desde las métricas de campaña (diseño §15). Lectura y escritura sin reglas:
//  - Leads del CRM de una cuenta, LEÍDOS DEL NÚCLEO (client_connections + client_leads, que llena la conexión con
//    GoHighLevel del núcleo): nunca de lib/seo ni de otro módulo. Cuentas simuladas: lib/ads/sim.ts (nunca el CRM real).
//  - Detalle de llamadas y formularios de Google (consultas aisladas, signal-queries.ts) guardados en ads_audit_data con
//    los kinds «senal_llamadas» y «senal_formularios». Solo lectura de Google Ads.
//  - Cierres del cliente (EST-10) y casos de oro (APR-06), con su validación.
//  - Lo que enseña el expediente de la cuenta (MED-08, MED-13, NEG-03, EST-12).
import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsAuditData, adsClosures, adsFindings, adsGoldenCases, adsLandingUrls, clientConnections, clientLeads, users } from '@/lib/db/schema';
import type { AdsAccount } from '@/lib/db/schema';
import { AdsApiError, runQuery } from '@/lib/ads/client';
import { connectionFor } from '@/lib/ads/settings';
import { saveAuditData } from '@/lib/ads/audit-store';
import { addDays, daysBetween, isYmd, zonedParts } from '@/lib/ads/rules';
import { parseCalls, parseLeadForms, SQ } from '@/lib/ads/signal-queries';
import { callDurationSummary, callStats, isOurCampaign, type CallsIn, type ClosureIn, type ClosurePlan, type CrmIn, type LeadFormsIn } from '@/lib/ads/signal-rules';
import { simClosure, simCrm } from '@/lib/ads/sim';
import { getAccount } from '@/lib/ads/store';
import { reportError } from '@/lib/core/errors';
import { GOLDEN_CASE_TYPES, GOLDEN_CATALOG, type GoldenCaseType } from '@/lib/ads/golden-labels';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';

const DEFAULT_TZ = 'Europe/Madrid';
export const SIGNAL_DATA = { calls: 'senal_llamadas', leadForms: 'senal_formularios' } as const;
/** Frescura esperada del CRM (la conexión del núcleo descarga una vez al día): más de 2 días sin descargar = atrasado. */
export const CRM_EXPECTED_MINUTES = 1440;

export class AdsSignalError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsSignalError';
  }
}

const madridDay = (d: Date) => zonedParts(d, DEFAULT_TZ).date;

// --- Leads del CRM (núcleo) ---------------------------------------------------------------------------------------------

/**
 * Leads del CRM de una cuenta por día (hora de Madrid), para las reglas. null = sin CRM (sin cliente vinculado o el cliente
 * sin GoHighLevel conectado). «Google» = canal de anuncios con utm_source de Google o con identificador de clic de Google.
 */
export async function loadCrm(tenantId: string, acc: AdsAccount, now: Date): Promise<CrmIn | null> {
  if (acc.simulated) {
    const s = simCrm(acc.customerId, now);
    return s ? { provider: 'simulado', health: 'sana', lastOkAt: now, lastError: null, dataFrom: s.dataFrom, completeThrough: s.completeThrough, days: s.days } : null;
  }
  if (!acc.clientId) return null;
  const [conn] = await db
    .select()
    .from(clientConnections)
    .where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, acc.clientId), eq(clientConnections.kind, 'gohighlevel')))
    .limit(1);
  if (!conn) return null;
  const since = new Date(now.getTime() - 130 * 86_400_000);
  const rows = await db
    .select({
      day: sql<string>`to_char(${clientLeads.submittedAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD')`,
      total: sql<number>`count(*)::int`,
      paid: sql<number>`count(*) FILTER (WHERE ${clientLeads.channel} = 'pago')::int`,
      google: sql<number>`count(*) FILTER (WHERE ${clientLeads.channel} = 'pago' AND (${clientLeads.hasGclid} OR coalesce(${clientLeads.utm}->>'utm_source', '') ILIKE '%google%'))::int`
    })
    .from(clientLeads)
    .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, acc.clientId), gte(clientLeads.submittedAt, since)))
    .groupBy(sql`1`);
  const lastOk = conn.lastSyncAt ?? conn.lastOkAt;
  const age = lastOk ? (now.getTime() - lastOk.getTime()) / 60_000 : Infinity;
  const health: CrmIn['health'] = conn.status === 'error' ? 'caida' : age > 2 * CRM_EXPECTED_MINUTES ? 'atrasada' : 'sana';
  // La primera descarga trae 35 días hacia atrás desde que se conectó: antes de eso no hay datos (no es «cero»).
  const dataFrom = madridDay(new Date(conn.createdAt.getTime() - 35 * 86_400_000));
  return {
    provider: 'gohighlevel',
    health,
    lastOkAt: lastOk,
    lastError: conn.lastError,
    dataFrom,
    completeThrough: lastOk ? addDays(madridDay(lastOk), -1) : null,
    days: rows.map((r) => ({ day: r.day, total: Number(r.total), paid: Number(r.paid), google: Number(r.google) }))
  };
}

/** EST-12: leads de anuncios de Google de los últimos 30 días cuyo utm_campaign no es de esta cuenta. */
export async function foreignCampaigns(tenantId: string, acc: AdsAccount, campaigns: { nativeId: string; name: string | null }[], now: Date): Promise<{ name: string; n: number }[]> {
  let list: { name: string; n: number }[] = [];
  if (acc.simulated) list = simCrm(acc.customerId, now)?.utmCampaigns ?? [];
  else if (acc.clientId) {
    const rows = await db
      .select({ name: sql<string>`${clientLeads.utm}->>'utm_campaign'`, n: sql<number>`count(*)::int` })
      .from(clientLeads)
      .where(and(eq(clientLeads.tenantId, tenantId), eq(clientLeads.clientId, acc.clientId), eq(clientLeads.channel, 'pago'), gte(clientLeads.submittedAt, new Date(now.getTime() - 30 * 86_400_000)), sql`coalesce(${clientLeads.utm}->>'utm_source', '') ILIKE '%google%'`, sql`${clientLeads.utm}->>'utm_campaign' IS NOT NULL`))
      .groupBy(sql`1`);
    list = rows.map((r) => ({ name: String(r.name).slice(0, 120), n: Number(r.n) }));
  }
  return list.filter((x) => !isOurCampaign(x.name, campaigns)).sort((a, b) => b.n - a.n).slice(0, 10);
}

// --- Llamadas y formularios de Google (descarga) ---------------------------------------------------------------------

async function dataRow(accountId: string, kind: string) {
  const [r] = await db.select().from(adsAuditData).where(and(eq(adsAuditData.accountId, accountId), eq(adsAuditData.kind, kind))).limit(1);
  return r ?? null;
}

export async function loadCalls(accountId: string): Promise<CallsIn | null> {
  const r = await dataRow(accountId, SIGNAL_DATA.calls);
  return r ? { ok: r.ok, error: r.error, syncedAt: r.syncedAt, from: r.dataFrom, to: r.dataTo, rows: r.ok && Array.isArray(r.data) ? (r.data as CallsIn['rows']) : [] } : null;
}

export async function loadLeadForms(accountId: string): Promise<LeadFormsIn | null> {
  const r = await dataRow(accountId, SIGNAL_DATA.leadForms);
  return r ? { ok: r.ok, error: r.error, syncedAt: r.syncedAt, rows: r.ok && Array.isArray(r.data) ? (r.data as LeadFormsIn['rows']) : [] } : null;
}

/**
 * Descarga diaria del paso 5 (job ads.senales): 70 días de llamadas (14 para la regla + 8 semanas de línea base) y 30 de
 * formularios de Google. Cada consulta con su error aislado. En modo simulado siembra además el cierre de ejemplo.
 */
export async function syncSignals(tenantId: string, accountId: string, ctx: { now?: Date; signal?: AbortSignal } = {}): Promise<{ calls: number | null; leadForms: number | null; errors: string[]; skipped?: string }> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return { calls: null, leadForms: null, errors: [], skipped: 'esa cuenta ya no existe' };
  const { conn, reason } = await connectionFor(tenantId);
  if (!conn) return { calls: null, leadForms: null, errors: [], skipped: reason ?? 'Google Ads no está configurado' };
  if (acc.simulated !== (conn.mode === 'sim')) return { calls: null, leadForms: null, errors: [], skipped: 'cuenta de otro modo (simulado o real)' };
  const now = ctx.now ?? new Date();
  const today = zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
  const to = `${addDays(today, -1)} 23:59:59`;
  const errors: string[] = [];
  const out: { calls: number | null; leadForms: number | null } = { calls: null, leadForms: null };
  const jobs: [keyof typeof out, string, string, (rows: Record<string, unknown>[]) => unknown[], typeof SQ.calls][] = [
    ['calls', SIGNAL_DATA.calls, `${addDays(today, -70)} 00:00:00`, parseCalls, SQ.calls],
    ['leadForms', SIGNAL_DATA.leadForms, `${addDays(today, -30)} 00:00:00`, parseLeadForms, SQ.leadForms]
  ];
  for (const [key, kind, from, parse, query] of jobs) {
    try {
      const rows = await runQuery(conn, acc.customerId, query(from, to), { now, signal: ctx.signal });
      const data = parse(rows);
      await saveAuditData(tenantId, acc.id, kind, { ok: true, from: from.slice(0, 10), to: to.slice(0, 10), data }, now);
      out[key] = data.length;
    } catch (e) {
      if (e instanceof AdsApiError && (e.code === 'cupo_dia' || e.code === 'cupo_propio')) {
        errors.push(e.message);
        break;
      }
      if (!(e instanceof AdsApiError)) reportError({ source: 'ads', area: 'senales', tenantId, message: `Google Ads: error interno al pedir «${kind}»`, error: e, severity: 'error' });
      // Recurso sin probar en v26: el error literal de Google queda guardado y la regla dice «sin comprobar» con él.
      const msg = e instanceof AdsApiError ? e.message : 'Error interno (detalle en el registro de errores).';
      await saveAuditData(tenantId, acc.id, kind, { ok: false, error: msg }, now);
      errors.push(`${kind}: ${msg}`);
    }
  }
  if (acc.simulated) await ensureSimClosure(tenantId, acc, now);
  return { ...out, errors };
}

/** Modo simulado: siembra una sola vez el cierre de ejemplo de la cuenta (EST-10). Nunca en cuentas reales. */
async function ensureSimClosure(tenantId: string, acc: AdsAccount, now: Date): Promise<void> {
  const c = simClosure(acc.customerId);
  if (!c || !acc.simulated) return;
  const [exists] = await db.select({ id: adsClosures.id }).from(adsClosures).where(and(eq(adsClosures.tenantId, tenantId), eq(adsClosures.accountId, acc.id))).limit(1);
  if (exists) return;
  const today = zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
  await db.insert(adsClosures).values({ tenantId, accountId: acc.id, startsOn: addDays(today, c.fromDays), endsOn: addDays(today, c.toDays), reason: c.reason, plan: 'pausar' });
}

// --- Cierres del cliente (EST-10) -----------------------------------------------------------------------------------

export const CLOSURE_PLANS: ClosurePlan[] = ['pausar', 'solo_formulario', 'seguir'];
export const CLOSURE_PLAN_LABEL: Record<ClosurePlan, string> = { pausar: 'Pausar los anuncios', solo_formulario: 'Solo formulario (sin llamadas)', seguir: 'Seguir anunciando' };

/** Cierres vigentes o recientes de una cuenta (terminados hace menos de 8 días), para las reglas. */
export async function loadClosures(tenantId: string, accountId: string, today: string): Promise<ClosureIn[]> {
  const rows = await db
    .select()
    .from(adsClosures)
    .where(and(eq(adsClosures.tenantId, tenantId), eq(adsClosures.accountId, accountId), gte(adsClosures.endsOn, addDays(today, -8))))
    .orderBy(asc(adsClosures.startsOn));
  return rows.map((r) => ({ id: r.id, startsOn: r.startsOn, endsOn: r.endsOn, reason: r.reason, plan: r.plan as ClosurePlan }));
}

export async function addClosure(tenantId: string, userId: number, accountId: string, input: { startsOn: string; endsOn: string; reason: string; plan: string }, today: string): Promise<{ id: string }> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) throw new AdsSignalError('Cuenta no encontrada.');
  const reason = String(input.reason ?? '').trim().slice(0, 200);
  if (!isYmd(input.startsOn) || !isYmd(input.endsOn)) throw new AdsSignalError('Pon las dos fechas del cierre.');
  if (input.endsOn < input.startsOn) throw new AdsSignalError('La vuelta no puede ser antes del cierre.');
  if (input.endsOn < today) throw new AdsSignalError('Ese cierre ya terminó: solo se apuntan cierres de hoy en adelante.');
  if (daysBetween(input.startsOn, input.endsOn) > 92) throw new AdsSignalError('Como mucho 3 meses: si es más, es una baja del cliente.');
  if (reason.length < 3) throw new AdsSignalError('Escribe el motivo (vacaciones, fiestas, baja…).');
  if (!(CLOSURE_PLANS as string[]).includes(input.plan)) throw new AdsSignalError('Elige qué se hace con los anuncios durante el cierre.');
  const [r] = await db.insert(adsClosures).values({ tenantId, accountId: acc.id, startsOn: input.startsOn, endsOn: input.endsOn, reason, plan: input.plan, createdBy: userId || null }).returning({ id: adsClosures.id });
  return { id: r.id };
}

/**
 * U24 (tanda 6): «Editar» un cierre (fechas, motivo o plan) sin quitarlo y volverlo a apuntar: el id no cambia, así que el
 * hallazgo que lo cita sigue siendo el mismo. Las mismas comprobaciones que al apuntarlo; un cierre que ya terminó se puede
 * corregir (motivo o plan) si no se le cambian las fechas.
 */
export async function updateClosure(tenantId: string, id: string, input: { startsOn: string; endsOn: string; reason: string; plan: string }, today: string): Promise<{ accountId: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AdsSignalError('Cierre no encontrado.');
  const [prev] = await db.select().from(adsClosures).where(and(eq(adsClosures.tenantId, tenantId), eq(adsClosures.id, id))).limit(1);
  if (!prev) throw new AdsSignalError('Cierre no encontrado.');
  const reason = String(input.reason ?? '').trim().slice(0, 200);
  if (!isYmd(input.startsOn) || !isYmd(input.endsOn)) throw new AdsSignalError('Pon las dos fechas del cierre.');
  if (input.endsOn < input.startsOn) throw new AdsSignalError('La vuelta no puede ser antes del cierre.');
  const sameDates = input.startsOn === prev.startsOn && input.endsOn === prev.endsOn;
  if (!sameDates && input.endsOn < today) throw new AdsSignalError('Con esas fechas el cierre ya terminó: solo se apuntan cierres de hoy en adelante.');
  if (daysBetween(input.startsOn, input.endsOn) > 92) throw new AdsSignalError('Como mucho 3 meses: si es más, es una baja del cliente.');
  if (reason.length < 3) throw new AdsSignalError('Escribe el motivo (vacaciones, fiestas, baja…).');
  if (!(CLOSURE_PLANS as string[]).includes(input.plan)) throw new AdsSignalError('Elige qué se hace con los anuncios durante el cierre.');
  await db.update(adsClosures).set({ startsOn: input.startsOn, endsOn: input.endsOn, reason, plan: input.plan }).where(and(eq(adsClosures.tenantId, tenantId), eq(adsClosures.id, id)));
  return { accountId: prev.accountId };
}

export async function deleteClosure(tenantId: string, id: string): Promise<{ accountId: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AdsSignalError('Cierre no encontrado.');
  const [r] = await db.delete(adsClosures).where(and(eq(adsClosures.tenantId, tenantId), eq(adsClosures.id, id))).returning({ accountId: adsClosures.accountId });
  if (!r) throw new AdsSignalError('Cierre no encontrado.');
  return r;
}

// --- Casos de oro (APR-06) -------------------------------------------------------------------------------------------

/**
 * Guarda un caso de oro: un incidente con DESENLACE CONOCIDO (no «lo que hizo el gestor»). Desde un hallazgo (acierto o
 * falsa alarma: se guarda la foto del hallazgo) o a mano («se escapó»: lo que el motor no vio y debía ver).
 */
export async function saveGoldenCase(
  tenantId: string,
  userId: number,
  input: { findingId?: string | null; accountId?: string | null; caseType: string; outcome: string; title?: string | null; occurredOn?: string | null; catalogRef?: string | null; expectedKind?: string | null },
  today: string
): Promise<{ id: string }> {
  if (!(GOLDEN_CASE_TYPES as readonly string[]).includes(input.caseType)) throw new AdsSignalError('Elige si fue un acierto, una falsa alarma o algo que se escapó.');
  const outcome = String(input.outcome ?? '').trim().slice(0, 2000);
  if (outcome.length < 10) throw new AdsSignalError('Escribe el desenlace: qué pasó de verdad y cómo se supo (al menos una frase).');
  const catalogRef = input.catalogRef && GOLDEN_CATALOG.some((c) => c.ref === input.catalogRef) ? input.catalogRef : null;
  const expectedKind = input.expectedKind && input.expectedKind in KIND_INFO ? input.expectedKind : null;
  if (input.findingId) {
    if (input.caseType === 'se_escapo') throw new AdsSignalError('«Se escapó» es para lo que el motor no vio: desde un hallazgo, elige acierto o falsa alarma.');
    if (!/^[0-9a-f-]{36}$/i.test(input.findingId)) throw new AdsSignalError('Hallazgo no encontrado.');
    const [f] = await db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.id, input.findingId))).limit(1);
    if (!f) throw new AdsSignalError('Hallazgo no encontrado.');
    const snapshot = { kind: f.kind, title: f.title, evidence: f.evidence, severity: f.severity, channel: f.channel, firstSeenAt: f.firstSeenAt.toISOString(), status: f.status, causeKey: f.causeKey };
    const rows = await db
      .insert(adsGoldenCases)
      .values({ tenantId, accountId: f.accountId, findingId: f.id, catalogRef, expectedKind: f.kind, caseType: input.caseType, title: f.title.slice(0, 300), occurredOn: madridDay(f.firstSeenAt), outcome, snapshot, createdBy: userId || null })
      .onConflictDoUpdate({ target: adsGoldenCases.findingId, targetWhere: sql`${adsGoldenCases.findingId} IS NOT NULL`, set: { caseType: input.caseType, outcome, catalogRef, createdBy: userId || null } })
      .returning({ id: adsGoldenCases.id });
    return { id: rows[0].id };
  }
  const title = String(input.title ?? '').trim().slice(0, 300);
  if (title.length < 5) throw new AdsSignalError('Escribe en una línea qué pasó.');
  if (!isYmd(input.occurredOn) || input.occurredOn > today) throw new AdsSignalError('Pon la fecha en que pasó (hoy o antes).');
  let accountId: string | null = null;
  if (input.accountId) {
    const acc = await getAccount(tenantId, input.accountId);
    if (!acc) throw new AdsSignalError('Cuenta no encontrada.');
    accountId = acc.id;
  }
  const [r] = await db.insert(adsGoldenCases).values({ tenantId, accountId, findingId: null, catalogRef, expectedKind, caseType: input.caseType, title, occurredOn: input.occurredOn, outcome, snapshot: {}, createdBy: userId || null }).returning({ id: adsGoldenCases.id });
  return { id: r.id };
}

export type GoldenCaseView = { id: string; accountId: string | null; accountName: string | null; findingId: string | null; caseType: GoldenCaseType; title: string; occurredOn: string; outcome: string; catalogRef: string | null; catalogLabel: string | null; expectedKind: string | null; expectedLabel: string | null; by: string | null; createdAt: string };

export async function listGoldenCases(tenantId: string, opts: { accountId?: string; limit?: number } = {}): Promise<GoldenCaseView[]> {
  const rows = await db
    .select({ c: adsGoldenCases, accountName: adsAccounts.name, by: users.name, byEmail: users.email })
    .from(adsGoldenCases)
    .leftJoin(adsAccounts, eq(adsAccounts.id, adsGoldenCases.accountId))
    .leftJoin(users, eq(users.id, adsGoldenCases.createdBy))
    .where(and(eq(adsGoldenCases.tenantId, tenantId), opts.accountId ? eq(adsGoldenCases.accountId, opts.accountId) : sql`true`))
    .orderBy(desc(adsGoldenCases.createdAt))
    .limit(opts.limit ?? 100);
  return rows.map(({ c, accountName, by, byEmail }) => ({
    id: c.id,
    accountId: c.accountId,
    accountName,
    findingId: c.findingId,
    caseType: c.caseType as GoldenCaseType,
    title: c.title,
    occurredOn: c.occurredOn,
    outcome: c.outcome,
    catalogRef: c.catalogRef,
    catalogLabel: GOLDEN_CATALOG.find((x) => x.ref === c.catalogRef)?.label ?? null,
    expectedKind: c.expectedKind,
    expectedLabel: c.expectedKind ? (KIND_INFO[c.expectedKind as FindingKind]?.label ?? c.expectedKind) : null,
    by: by || byEmail || null,
    createdAt: c.createdAt.toISOString()
  }));
}

/** Cuántos casos de oro hay por tipo y cuántos del catálogo (los 27 de la investigación 4.8) tienen al menos uno. */
export async function goldenSummary(tenantId: string): Promise<{ total: number; byType: Record<GoldenCaseType, number>; catalogCovered: number; catalogTotal: number }> {
  const rows = await db.select({ t: adsGoldenCases.caseType, ref: adsGoldenCases.catalogRef }).from(adsGoldenCases).where(eq(adsGoldenCases.tenantId, tenantId));
  const byType = { acierto: 0, falsa_alarma: 0, se_escapo: 0 } as Record<GoldenCaseType, number>;
  for (const r of rows) if (r.t in byType) byType[r.t as GoldenCaseType]++;
  return { total: rows.length, byType, catalogCovered: new Set(rows.map((r) => r.ref).filter(Boolean)).size, catalogTotal: GOLDEN_CATALOG.length };
}

// --- Lo que enseña el expediente de la cuenta ----------------------------------------------------------------------

export type AccountSignalsView = {
  crm: { connected: boolean; provider: string | null; health: string | null; lastOkAt: string | null; lastError: string | null; last7: { total: number; google: number }; last28: { total: number; google: number }; adsForms7: number | null } | null;
  foreign: { name: string; n: number }[];
  calls: { ok: boolean; error: string | null; syncedAt: string | null; n14: number; missed14: number; bands: { label: string; n: number; missed: number }[]; answered30: number; long30: number; avgSeconds: number | null } | null;
  leadForms: { ok: boolean; error: string | null; n30: number; n7: number } | null;
  forms: { url: string; status: string | null; checkedAt: string | null; seenAt: string | null; changedAt: string | null; providers: string[]; fields: number; tel: boolean; failures: number }[];
  closures: (ClosureIn & { active: boolean; past: boolean })[];
  golden: GoldenCaseView[];
};

export async function accountSignalsView(tenantId: string, accountId: string, now: Date = new Date()): Promise<AccountSignalsView | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const today = zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
  const yesterday = addDays(today, -1);
  const [crm, calls, leadForms, landing, closures, golden, camps] = await Promise.all([
    loadCrm(tenantId, acc, now),
    loadCalls(acc.id),
    loadLeadForms(acc.id),
    db.select().from(adsLandingUrls).where(and(eq(adsLandingUrls.accountId, acc.id), sql`${adsLandingUrls.cost7d} > 0`)).orderBy(desc(adsLandingUrls.cost7d)).limit(10),
    loadClosures(tenantId, acc.id, today),
    listGoldenCases(tenantId, { accountId: acc.id, limit: 20 }),
    db.execute<{ native_id: string; name: string | null }>(sql`SELECT native_id, name FROM ads_campaigns WHERE account_id = ${acc.id}`)
  ]);
  const sumDays = (from: string) => {
    let total = 0;
    let google = 0;
    for (const d of crm?.days ?? []) if (d.day >= from && d.day <= yesterday) {
      total += d.total;
      google += d.google;
    }
    return { total, google };
  };
  const [formsRow] = crm
    ? await db.execute<{ v: string | null }>(sql`SELECT sum(dc.conversions_by_conv_date)::text AS v FROM ads_daily_conversion dc JOIN ads_conversion_actions ca ON ca.account_id = dc.account_id AND ca.resource_name = dc.conversion_action WHERE dc.account_id = ${acc.id} AND dc.day >= ${addDays(today, -7)} AND dc.day <= ${yesterday} AND ca.category IN ('SUBMIT_LEAD_FORM', 'REQUEST_QUOTE', 'BOOK_APPOINTMENT', 'SIGNUP')`)
    : [];
  const cs = calls?.ok ? callStats(calls.rows, addDays(today, -14), yesterday) : null;
  const dur = calls?.ok ? callDurationSummary(calls.rows, addDays(today, -30), yesterday) : null;
  return {
    crm: crm
      ? { connected: true, provider: crm.provider, health: crm.health, lastOkAt: crm.lastOkAt?.toISOString() ?? null, lastError: crm.lastError, last7: sumDays(addDays(today, -7)), last28: sumDays(addDays(today, -28)), adsForms7: formsRow?.v ? Math.round(Number(formsRow.v)) : 0 }
      : acc.clientId
        ? { connected: false, provider: null, health: null, lastOkAt: null, lastError: null, last7: { total: 0, google: 0 }, last28: { total: 0, google: 0 }, adsForms7: null }
        : null,
    foreign: await foreignCampaigns(tenantId, acc, [...camps].map((c) => ({ nativeId: c.native_id, name: c.name })), now),
    calls: calls ? { ok: calls.ok, error: calls.error, syncedAt: calls.syncedAt?.toISOString() ?? null, n14: cs?.n ?? 0, missed14: cs?.missed ?? 0, bands: cs?.bands ?? [], answered30: dur?.answered ?? 0, long30: dur?.long ?? 0, avgSeconds: dur?.avgSeconds ?? null } : null,
    leadForms: leadForms
      ? { ok: leadForms.ok, error: leadForms.error, n30: leadForms.rows.reduce((s, r) => s + r.n, 0), n7: leadForms.rows.filter((r) => r.day >= addDays(today, -7)).reduce((s, r) => s + r.n, 0) }
      : null,
    // D1 · R9: una tienda no tiene formulario que enseñar (la sección solo se pinta con filas). Sin tipo y sin formulario
    // visto antes, la ausencia, los fallos y los cambios de huella no cuentan como evidencia; un formulario visto ahora se
    // respeta. Contactos (y sin tipo con formulario visto antes) conservan sus observaciones históricas. La BD no cambia.
    forms:
      acc.accountType === 'tienda'
        ? []
        : landing.map((l) => {
            const s = (l.formSummary ?? {}) as { providers?: string[]; fields?: number; tel?: boolean };
            const eligible = acc.accountType === 'contactos' || Boolean(l.formSeenAt);
            return {
              url: l.urlNormalized,
              status: eligible || l.formStatus === 'con_formulario' ? l.formStatus : l.formStatus ? 'no_comprobable' : null,
              checkedAt: l.formCheckedAt?.toISOString() ?? null,
              seenAt: l.formSeenAt?.toISOString() ?? null,
              changedAt: eligible ? (l.formChangedAt?.toISOString() ?? null) : null,
              providers: s.providers ?? [],
              fields: s.fields ?? 0,
              tel: Boolean(s.tel),
              failures: eligible ? l.formFailures : 0
            };
          }),
    closures: closures.map((c) => ({ ...c, active: c.startsOn <= today && today <= c.endsOn, past: c.endsOn < today })),
    golden
  };
}
