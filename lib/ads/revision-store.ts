import 'server-only';
import { createHash } from 'node:crypto';

// Google Ads · paso 7: lectura y escritura de las tablas de la revisión (sin lógica de negocio). Cierre de mes,
// previsiones, informes al cliente, pendientes del cliente, minutos por cuenta y versiones del acuerdo de objetivos.
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import {
  adsAccounts,
  adsCampaigns,
  adsCampaignStatusDaily,
  adsChangeEvents,
  adsClientPendings,
  adsClientReports,
  adsDailyCampaign,
  adsFindings,
  adsForecasts,
  adsGoals,
  adsMonthCloses,
  adsTimeLog,
  clientMessages,
  clientContacts,
  clients,
  users,
  type AdsClientPendingRow,
  type AdsClientReportRow,
  type AdsForecastRow,
  type AdsMonthCloseRow
} from '@/lib/db/schema';

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

// --- Acuerdo de objetivos (versiones) ---------------------------------------------------------------------------------

export type GoalVersion = typeof adsGoals.$inferSelect & { creator: string | null };
export async function goalVersions(tenantId: string, clientId: string): Promise<GoalVersion[]> {
  const rows = await db
    .select({ g: adsGoals, creator: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(adsGoals)
    .leftJoin(users, eq(users.id, adsGoals.createdBy))
    .where(and(eq(adsGoals.tenantId, tenantId), eq(adsGoals.clientId, clientId)))
    .orderBy(desc(adsGoals.version));
  return rows.map((r) => ({ ...r.g, creator: r.creator }));
}

/** Nueva versión con el siguiente número (con bloqueo para no repetirlo). Con `base`, `null` si esa ya no es la última. */
export async function insertGoalVersion(values: Omit<typeof adsGoals.$inferInsert, 'version'>, base?: number | null): Promise<number | null> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`ads_goals:${values.clientId}`}))`);
    const [last] = await tx.select({ v: sql<number>`coalesce(max(${adsGoals.version}), 0)` }).from(adsGoals).where(eq(adsGoals.clientId, values.clientId));
    if (base !== undefined && (base ?? 0) !== Number(last?.v ?? 0)) return null;
    const version = Number(last?.v ?? 0) + 1;
    await tx.insert(adsGoals).values({ ...values, version });
    return version;
  });
}

// --- Cierre de mes ----------------------------------------------------------------------------------------------------

export async function getClose(tenantId: string, accountId: string, month: string): Promise<AdsMonthCloseRow | null> {
  const [r] = await db.select().from(adsMonthCloses).where(and(eq(adsMonthCloses.tenantId, tenantId), eq(adsMonthCloses.accountId, accountId), eq(adsMonthCloses.month, month))).limit(1);
  return r ?? null;
}
export async function listCloses(tenantId: string, accountId: string, limit = 12): Promise<AdsMonthCloseRow[]> {
  return db.select().from(adsMonthCloses).where(and(eq(adsMonthCloses.tenantId, tenantId), eq(adsMonthCloses.accountId, accountId))).orderBy(desc(adsMonthCloses.month)).limit(limit);
}
export async function closesByAccounts(tenantId: string, accountIds: string[], from: string): Promise<AdsMonthCloseRow[]> {
  if (!accountIds.length) return [];
  return db.select().from(adsMonthCloses).where(and(eq(adsMonthCloses.tenantId, tenantId), inArray(adsMonthCloses.accountId, accountIds), gte(adsMonthCloses.month, from)));
}
/** Guarda el cálculo del cierre. Un cierre «cerrado» por una persona no se recalcula. */
export async function upsertClose(values: typeof adsMonthCloses.$inferInsert): Promise<void> {
  const { tenantId: _t, accountId: _a, month: _m, id: _i, createdAt: _c, closedBy: _cb, closedAt: _ca, invoiceAmount: _inv, notes: _no, status: _s, ...patch } = values;
  await db
    .insert(adsMonthCloses)
    .values(values)
    .onConflictDoUpdate({ target: [adsMonthCloses.accountId, adsMonthCloses.month], set: { ...patch, updatedAt: new Date() }, setWhere: sql`${adsMonthCloses.status} = 'borrador'` });
}
/** Cierra solo si sigue en borrador; `false` si otra persona lo cerró antes. */
export async function closeIfDraft(tenantId: string, id: string, patch: Partial<typeof adsMonthCloses.$inferInsert>): Promise<boolean> {
  const r = await db.update(adsMonthCloses).set({ ...patch, updatedAt: new Date() }).where(and(eq(adsMonthCloses.id, id), eq(adsMonthCloses.tenantId, tenantId), eq(adsMonthCloses.status, 'borrador'))).returning({ id: adsMonthCloses.id });
  return r.length > 0;
}
export async function getCloseById(tenantId: string, id: string): Promise<AdsMonthCloseRow | null> {
  const [r] = await db.select().from(adsMonthCloses).where(and(eq(adsMonthCloses.id, id), eq(adsMonthCloses.tenantId, tenantId))).limit(1);
  return r ?? null;
}

// --- Previsiones ------------------------------------------------------------------------------------------------------

export async function getForecast(tenantId: string, accountId: string, month: string): Promise<AdsForecastRow | null> {
  const [r] = await db.select().from(adsForecasts).where(and(eq(adsForecasts.tenantId, tenantId), eq(adsForecasts.accountId, accountId), eq(adsForecasts.month, month))).limit(1);
  return r ?? null;
}
export async function listForecasts(tenantId: string, accountId: string, limit = 12): Promise<AdsForecastRow[]> {
  return db.select().from(adsForecasts).where(and(eq(adsForecasts.tenantId, tenantId), eq(adsForecasts.accountId, accountId))).orderBy(desc(adsForecasts.month)).limit(limit);
}
/** La previsión se fija una vez (antes de empezar el mes) y no se rehace: así el error publicado es honesto. */
export async function insertForecast(values: typeof adsForecasts.$inferInsert): Promise<boolean> {
  const r = await db.insert(adsForecasts).values(values).onConflictDoNothing({ target: [adsForecasts.accountId, adsForecasts.month] }).returning({ id: adsForecasts.id });
  return r.length > 0;
}
export async function scoreForecastRow(tenantId: string, id: string, patch: Pick<typeof adsForecasts.$inferInsert, 'actual' | 'actualSpend' | 'errorPct' | 'inRange'>): Promise<void> {
  await db.update(adsForecasts).set({ ...patch, scoredAt: new Date() }).where(and(eq(adsForecasts.id, id), eq(adsForecasts.tenantId, tenantId)));
}

// --- Informes al cliente ----------------------------------------------------------------------------------------------

export async function getReport(tenantId: string, accountId: string, month: string): Promise<AdsClientReportRow | null> {
  const [r] = await db.select().from(adsClientReports).where(and(eq(adsClientReports.tenantId, tenantId), eq(adsClientReports.accountId, accountId), eq(adsClientReports.month, month))).limit(1);
  return r ?? null;
}
export async function getReportById(tenantId: string, id: string): Promise<AdsClientReportRow | null> {
  const [r] = await db.select().from(adsClientReports).where(and(eq(adsClientReports.id, id), eq(adsClientReports.tenantId, tenantId))).limit(1);
  return r ?? null;
}
/** Borrador generado. No pisa lo que ya editó una persona ni lo que ya pasó a aprobación. */
export async function upsertReportDraft(values: typeof adsClientReports.$inferInsert): Promise<void> {
  await db
    .insert(adsClientReports)
    .values(values)
    .onConflictDoUpdate({
      target: [adsClientReports.accountId, adsClientReports.month],
      set: { subject: values.subject, body: values.body, data: values.data, clientId: values.clientId, generatedAt: new Date() },
      setWhere: sql`${adsClientReports.status} = 'borrador' AND ${adsClientReports.edited} = false`
    });
}
export async function updateReport(tenantId: string, id: string, patch: Partial<typeof adsClientReports.$inferInsert>): Promise<void> {
  await db.update(adsClientReports).set(patch).where(and(eq(adsClientReports.id, id), eq(adsClientReports.tenantId, tenantId)));
}
/** Guarda solo si el informe sigue tal como se leyó. Devuelve false si otra persona u otro clic lo cambió antes. */
export async function updateReportIfUnchanged(
  tenantId: string,
  original: AdsClientReportRow,
  patch: Partial<typeof adsClientReports.$inferInsert>
): Promise<boolean> {
  const rows = await db
    .update(adsClientReports)
    .set(patch)
    .where(
      and(
        eq(adsClientReports.tenantId, tenantId),
        eq(adsClientReports.id, original.id),
        eq(adsClientReports.status, original.status),
        original.subject === null ? isNull(adsClientReports.subject) : eq(adsClientReports.subject, original.subject),
        original.body === null ? isNull(adsClientReports.body) : eq(adsClientReports.body, original.body),
        original.clientId === null ? isNull(adsClientReports.clientId) : eq(adsClientReports.clientId, original.clientId),
        original.messageId === null ? isNull(adsClientReports.messageId) : eq(adsClientReports.messageId, original.messageId),
        original.editedAt === null ? isNull(adsClientReports.editedAt) : eq(adsClientReports.editedAt, original.editedAt),
        // El paso por text evita que el driver vuelva a serializar como JSON un parámetro que ya lo es.
        original.data === null
          ? isNull(adsClientReports.data)
          : sql`${adsClientReports.data} = ${JSON.stringify(original.data)}::text::jsonb`
      )
    )
    .returning({ id: adsClientReports.id });
  return rows.length > 0;
}
/** Mensaje ya creado antes de una caída. Solo vale si sigue pendiente y su contenido es idéntico. */
export async function matchingPendingReportMessage(
  tenantId: string,
  key: string,
  clientId: string,
  subject: string,
  body: string
): Promise<string | null> {
  const [r] = await db
    .select({ id: clientMessages.id })
    .from(clientMessages)
    .where(
      and(
        eq(clientMessages.tenantId, tenantId),
        eq(clientMessages.dedupeKey, key),
        eq(clientMessages.clientId, clientId),
        eq(clientMessages.kind, 'informes'),
        eq(clientMessages.status, 'pendiente_aprobacion'),
        eq(clientMessages.subject, subject),
        eq(clientMessages.bodyText, body)
      )
    )
    .limit(1);
  return r?.id ?? null;
}
export async function reportsByAccounts(tenantId: string, accountIds: string[], month: string): Promise<AdsClientReportRow[]> {
  if (!accountIds.length) return [];
  return db.select().from(adsClientReports).where(and(eq(adsClientReports.tenantId, tenantId), inArray(adsClientReports.accountId, accountIds), eq(adsClientReports.month, month)));
}

/** Solo para la vista de administración. La vinculación puede haber cambiado desde el borrador. */
export async function pendingReportDecision(tenantId:string,accountId:string,month:string){
  const m=clientMessages, r=adsClientReports, a=adsAccounts;
  const [row]=await db.select({id:m.id,clientId:m.clientId,clientName:clients.name,subject:m.subject,body:m.bodyText,
    author:m.authorName,created:m.createdAt,ids:m.toContactIds,cc:m.ccContactIds,key:m.dedupeKey})
    .from(r).innerJoin(a,eq(a.id,r.accountId)).innerJoin(m,eq(r.messageId,m.id)).innerJoin(clients,eq(clients.id,m.clientId))
    .where(and(eq(r.tenantId,tenantId),eq(a.tenantId,tenantId),eq(m.tenantId,tenantId),eq(clients.tenantId,tenantId),
      eq(a.id,accountId),eq(a.simulated,false),eq(a.clientId,m.clientId),eq(r.clientId,m.clientId),eq(r.month,month),
      eq(r.status,'en_aprobacion'),eq(m.status,'pendiente_aprobacion'),eq(m.kind,'informes'))).limit(1);
  if(!row || !row.key.startsWith(`ads-informe:${accountId}:${month}:`) || !row.ids.length || row.cc.length)return null;
  const contacts=await db.select({id:clientContacts.id,name:clientContacts.name,email:clientContacts.email})
    .from(clientContacts).where(and(eq(clientContacts.tenantId,tenantId),eq(clientContacts.clientId,row.clientId),
      eq(clientContacts.active,true),inArray(clientContacts.id,row.ids)));
  if(contacts.length!==row.ids.length || contacts.some(c=>!c.email))return null;
  contacts.sort((x,y)=>x.id.localeCompare(y.id));
  const fingerprint=createHash('sha256').update(JSON.stringify([row.id,row.clientId,row.subject,row.body,contacts])).digest('hex');
  return {fingerprint,id:row.id,clientName:row.clientName,subject:row.subject,body:row.body,author:row.author,kind:'Informe de Ads',
    wait:Math.max(0,Math.floor((Date.now()-row.created.getTime())/60000))+' min',to:contacts.map(c=>c.name+' <'+c.email+'>')};
}

/** Estado del mensaje del núcleo al que pasó un informe (para volver a borrador si lo rechazan). */
export async function reportMessage(tenantId: string, messageId: string, clientId:string | null, accountId:string, month:string) {
  const [r] = await db.select({ status: clientMessages.status, subject:clientMessages.subject, body:clientMessages.bodyText, key:clientMessages.dedupeKey, clientId:clientMessages.clientId, kind:clientMessages.kind }).from(clientMessages).where(and(eq(clientMessages.id, messageId), eq(clientMessages.tenantId, tenantId))).limit(1);
  if (!r) return null;
  const matches=clientId && r.clientId===clientId && r.kind==='informes' && r.key.startsWith(`ads-informe:${accountId}:${month}:`);
  return {status:r.status,content:matches?{body:r.body,subject:r.subject}:{}};
}

// --- Pendientes del cliente -------------------------------------------------------------------------------------------

export type PendingRow = AdsClientPendingRow & { creator: string | null };
export async function listPendings(tenantId: string, accountId: string, includeClosed = false): Promise<PendingRow[]> {
  const rows = await db
    .select({ p: adsClientPendings, creator: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(adsClientPendings)
    .leftJoin(users, eq(users.id, adsClientPendings.createdBy))
    .where(and(eq(adsClientPendings.tenantId, tenantId), eq(adsClientPendings.accountId, accountId), includeClosed ? sql`true` : eq(adsClientPendings.status, 'abierto')))
    .orderBy(asc(adsClientPendings.askedOn))
    .limit(60);
  return rows.map((r) => ({ ...r.p, creator: r.creator }));
}
export async function openPendingsByAccounts(tenantId: string, accountIds: string[]): Promise<AdsClientPendingRow[]> {
  if (!accountIds.length) return [];
  return db.select().from(adsClientPendings).where(and(eq(adsClientPendings.tenantId, tenantId), inArray(adsClientPendings.accountId, accountIds), eq(adsClientPendings.status, 'abierto')));
}
export async function insertPending(values: typeof adsClientPendings.$inferInsert): Promise<void> {
  await db.insert(adsClientPendings).values(values);
}
export async function getPending(tenantId: string, id: string): Promise<AdsClientPendingRow | null> {
  const [r] = await db.select().from(adsClientPendings).where(and(eq(adsClientPendings.id, id), eq(adsClientPendings.tenantId, tenantId))).limit(1);
  return r ?? null;
}
export async function updatePending(tenantId: string, id: string, patch: Partial<typeof adsClientPendings.$inferInsert>): Promise<void> {
  await db.update(adsClientPendings).set(patch).where(and(eq(adsClientPendings.id, id), eq(adsClientPendings.tenantId, tenantId)));
}

// --- Minutos por cuenta -----------------------------------------------------------------------------------------------

export async function insertTime(values: typeof adsTimeLog.$inferInsert): Promise<void> {
  await db.insert(adsTimeLog).values(values);
}
export async function minutesByAccount(tenantId: string, accountIds: string[], from: string, to: string): Promise<Map<string, number>> {
  if (!accountIds.length) return new Map();
  const rows = await db
    .select({ a: adsTimeLog.accountId, m: sql<string>`sum(${adsTimeLog.minutes})` })
    .from(adsTimeLog)
    .where(and(eq(adsTimeLog.tenantId, tenantId), inArray(adsTimeLog.accountId, accountIds), gte(adsTimeLog.day, from), lte(adsTimeLog.day, to)))
    .groupBy(adsTimeLog.accountId);
  return new Map(rows.map((r) => [r.a, n(r.m)]));
}
export async function recentTime(tenantId: string, accountId: string, limit = 10): Promise<{ day: string; minutes: number; kind: string; note: string | null; who: string | null }[]> {
  return db
    .select({ day: adsTimeLog.day, minutes: adsTimeLog.minutes, kind: adsTimeLog.kind, note: adsTimeLog.note, who: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(adsTimeLog)
    .leftJoin(users, eq(users.id, adsTimeLog.userId))
    .where(and(eq(adsTimeLog.tenantId, tenantId), eq(adsTimeLog.accountId, accountId)))
    .orderBy(desc(adsTimeLog.createdAt))
    .limit(limit);
}

// --- Datos de la cuenta para el mes ------------------------------------------------------------------------------------

/** Por campaña y día: coste, clics, conversiones, tipo y la parte de impresiones perdida por presupuesto. */
export async function campaignDays(tenantId: string, accountId: string, from: string, to: string): Promise<{ campaignNativeId: string; name: string | null; channelType: string | null; day: string; cost: number; clicks: number; conversions: number; budgetLost: number | null }[]> {
  const rows = await db
    .select({ id: adsCampaigns.nativeId, name: adsCampaigns.name, ch: adsCampaigns.channelType, day: adsDailyCampaign.day, cost: adsDailyCampaign.cost, clicks: adsDailyCampaign.clicks, conv: adsDailyCampaign.conversions, ext: adsDailyCampaign.ext })
    .from(adsDailyCampaign)
    .innerJoin(adsCampaigns, eq(adsCampaigns.id, adsDailyCampaign.campaignId))
    .where(and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from), lte(adsDailyCampaign.day, to)));
  return rows.map((r) => {
    const lost = (r.ext as Record<string, unknown> | null)?.searchBudgetLostImpressionShare;
    return { campaignNativeId: r.id, name: r.name, channelType: r.ch, day: r.day, cost: n(r.cost), clicks: n(r.clicks), conversions: n(r.conv), budgetLost: typeof lost === 'number' ? lost : null };
  });
}

/** Última foto de estado de cada campaña (para «limitada por presupuesto»). */
export async function latestStatus(tenantId: string, accountId: string): Promise<Map<string, { reasons: string[]; primaryStatus: string | null }>> {
  const rows = await db.execute<{ native_id: string; reasons: string[] | null; primary_status: string | null }>(sql`
    SELECT DISTINCT ON (s.campaign_id) c.native_id, s.primary_status_reasons AS reasons, s.primary_status
    FROM ${adsCampaignStatusDaily} s JOIN ${adsCampaigns} c ON c.id = s.campaign_id
    WHERE s.tenant_id = ${tenantId} AND s.account_id = ${accountId}
    ORDER BY s.campaign_id, s.day DESC`);
  return new Map([...rows].map((r) => [r.native_id, { reasons: Array.isArray(r.reasons) ? r.reasons : [], primaryStatus: r.primary_status }]));
}

/** Cambios de un periodo (para «qué cambió desde la última revisión», el riesgo de baja y el registro de valor). */
export async function changesBetween(tenantId: string, accountId: string, from: Date, to: Date): Promise<{ changeAt: Date; userEmail: string | null; actorClass: string; resourceType: string | null; operation: string | null; campaignNativeId: string | null; changedFields: string[] }[]> {
  const rows = await db
    .select({ changeAt: adsChangeEvents.changeAt, userEmail: adsChangeEvents.userEmail, actorClass: adsChangeEvents.actorClass, resourceType: adsChangeEvents.resourceType, operation: adsChangeEvents.operation, campaignNativeId: adsChangeEvents.campaignNativeId, changedFields: adsChangeEvents.changedFields })
    .from(adsChangeEvents)
    .where(and(eq(adsChangeEvents.tenantId, tenantId), eq(adsChangeEvents.accountId, accountId), gte(adsChangeEvents.changeAt, from), lte(adsChangeEvents.changeAt, to)))
    .orderBy(desc(adsChangeEvents.changeAt))
    .limit(2000);
  return rows.map((r) => ({ ...r, changedFields: r.changedFields ?? [] }));
}

/** Hallazgos de la cuenta que estuvieron vivos en un periodo (para el registro de valor y el informe). */
export async function findingsTouching(tenantId: string, accountId: string, from: Date, to: Date): Promise<(typeof adsFindings.$inferSelect)[]> {
  return db
    .select()
    .from(adsFindings)
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.accountId, accountId), lte(adsFindings.firstSeenAt, to), or(isNull(adsFindings.resolvedAt), gte(adsFindings.resolvedAt, from))))
    .orderBy(asc(adsFindings.firstSeenAt))
    .limit(200);
}

/** Cuentas seguidas de la cuenta de la herramienta (modo simulado o real, nunca mezclados). */
export async function trackedAccounts(tenantId: string, simulated: boolean): Promise<(typeof adsAccounts.$inferSelect)[]> {
  return db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.tracked, true), eq(adsAccounts.simulated, simulated)));
}
