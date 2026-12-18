import 'server-only';

// Módulo Google Ads · escritura (paquete C): lectura y escritura de las tablas ads_write_* y ads_emergency_pauses (sin
// lógica de negocio). Todas las consultas filtran por tenant (defensa en profundidad).
import { and, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsChangeEvents, adsDailyCampaign, adsEmergencyPauses, adsHourlyCampaign, adsLandingUrls, adsPauseProposals, adsTermBatches, adsTermDaily, adsTermProposals, adsTerms, adsWriteAccounts, adsWriteConfirmations, adsWriteLists, adsWriteLog, adsWriteSettings, users, type AdsEmergencyPauseRow, type AdsPauseProposalRow, type AdsWriteLogRow, type AdsWriteSettingsRow } from '@/lib/db/schema';

// --- Ajustes e interruptores --------------------------------------------------------------------------------------------

// Consumir el billete no demuestra que Google haya aceptado la validación.
export async function recordTrialResult(tenantId:string,id:string,result:'validada'|'simulada'|'sin_verificar'){
  const c=adsWriteConfirmations;
  const updated=await db.update(c).set({context:sql`${c.context} || jsonb_build_object('validationResult', ${result}::text)`})
    .where(and(eq(c.tenantId,tenantId),eq(c.id,id),eq(c.kind,'laboratorio'),eq(c.status,'consumida'),
      sql`${c.consumedAt} IS NOT NULL AND NOT (${c.context} ? 'validationResult')`))
    .returning({id:c.id});
  return updated.length===1;
}

export async function lastTrialValidation(tenantId:string,accountId:string){
  const c=adsWriteConfirmations;
  const [last]=await db.select({summary:c.summary,at:c.consumedAt,result:sql<string>`${c.context}->>'validationResult'`})
    .from(c).where(and(eq(c.tenantId,tenantId),eq(c.accountId,accountId),eq(c.kind,'laboratorio'),
      eq(c.status,'consumida'))).orderBy(desc(c.consumedAt)).limit(1);
  if(!last?.at||!last.result)return null;
  return {summary:last.summary,at:last.at.toISOString(),result:last.result};
}

export async function getWriteSettings(tenantId: string): Promise<AdsWriteSettingsRow | null> {
  const [r] = await db.select().from(adsWriteSettings).where(eq(adsWriteSettings.tenantId, tenantId)).limit(1);
  return r ?? null;
}

export async function upsertWriteSettings(tenantId: string, patch: Partial<typeof adsWriteSettings.$inferInsert>): Promise<void> {
  await db
    .insert(adsWriteSettings)
    .values({ tenantId, ...patch, updatedAt: new Date() })
    .onConflictDoUpdate({ target: adsWriteSettings.tenantId, set: { ...patch, updatedAt: new Date() } });
}

export async function writeAccounts(tenantId: string): Promise<Map<string, { enabled: boolean; ppcEnabled:boolean; clientNotifiedOn: string | null }>> {
  const rows = await db.select().from(adsWriteAccounts).where(eq(adsWriteAccounts.tenantId, tenantId));
  return new Map(rows.map((r) => [r.accountId, { enabled: r.enabled, ppcEnabled:r.ppcEnabled, clientNotifiedOn: r.clientNotifiedOn }]));
}

export async function setWriteAccount(tenantId: string, accountId: string, patch: { enabled: boolean; clientNotifiedOn: string | null; updatedBy: number }): Promise<void> {
  await db
    .insert(adsWriteAccounts)
    .values({ tenantId, accountId, ...patch, updatedAt: new Date() })
    .onConflictDoUpdate({ target: adsWriteAccounts.accountId, set: { ...patch, ppcEnabled:false, updatedAt: new Date() } });
}

/** Cupo: suma N operaciones del día del Pacífico (las escrituras cuentan por operación). */
export async function bumpUsageBy(tenantId: string, day: string, n: number): Promise<number> {
  const k = Math.max(1, Math.round(n));
  const rows = await db.execute<{ operations: number }>(sql`
    INSERT INTO ads_api_usage (tenant_id, day, operations, updated_at) VALUES (${tenantId}, ${day}, ${k}, now())
    ON CONFLICT (tenant_id, day) DO UPDATE SET operations = ads_api_usage.operations + ${k}, updated_at = now()
    RETURNING operations`);
  return Number([...rows][0]?.operations ?? 0);
}

// Comprueba el margen y carga solo las operaciones que van a enviarse, en la misma sentencia.
// El margen no bloquea a otros procesos. Si consumen mientras Google responde, sigue vigente la conciliación.
export async function admitPpcUsage(tenantId:string, day:string, n:number, limit:number):Promise<number|null>{
  if(!Number.isSafeInteger(n)||n<1||!Number.isSafeInteger(limit)||n>limit)return null;
  const rows=await db.execute<{operations:number}>(sql`
    INSERT INTO ads_api_usage (tenant_id, day, operations, updated_at) VALUES (${tenantId}, ${day}, ${n}, now())
    ON CONFLICT (tenant_id, day) DO UPDATE SET operations = ads_api_usage.operations + EXCLUDED.operations, updated_at = now()
    WHERE ads_api_usage.operations + EXCLUDED.operations <= ${limit}
    RETURNING operations`);
  const row=[...rows][0];
  return row ? Number(row.operations) : null;
}

/** Personas de la cuenta (solo id y nombre: para elegir quién puede escribir). */
export async function tenantPeople(tenantId: string): Promise<{ id: number; name: string }[]> {
  const rows = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.tenantId, tenantId), isNull(users.deletedAt)));
  return rows.map((r) => ({ id: r.id, name: r.name || r.email })).sort((a, b) => a.name.localeCompare(b.name));
}

// --- Registro de escrituras ----------------------------------------------------------------------------------------------

/** Reserva el carril de la cuenta: inserta la escritura en «enviando». null si ya hay otra en marcha en ese carril. */
export async function claimWrite(values: typeof adsWriteLog.$inferInsert): Promise<string | null> {
  const rows = await db.insert(adsWriteLog).values({ ...values, status: 'enviando' }).onConflictDoNothing().returning({ id: adsWriteLog.id });
  return rows[0]?.id ?? null;
}

export async function finishWrite(tenantId: string, id: string, patch: Partial<typeof adsWriteLog.$inferInsert>): Promise<void> {
  await db.update(adsWriteLog).set({ finishedAt: new Date(), ...patch }).where(and(eq(adsWriteLog.tenantId, tenantId), eq(adsWriteLog.id, id)));
}

export async function getWrite(tenantId: string, id: string): Promise<AdsWriteLogRow | null> {
  const [r] = await db.select().from(adsWriteLog).where(and(eq(adsWriteLog.tenantId, tenantId), eq(adsWriteLog.id, id))).limit(1);
  return r ?? null;
}

// El recibo puede ser anterior a la página de historial visible.
export async function trialReceipt(tenantId: string, accountId: string) {
  const w = adsWriteLog;
  const rows = await db.select().from(w).where(and(
    eq(w.tenantId, tenantId), eq(w.accountId, accountId), eq(w.lane, 'lab'),
    eq(w.origin, 'alta_lab'), eq(w.status, 'aplicada'), eq(w.simulated, false)
  )).limit(2);
  return rows.length === 1 ? rows[0] : null;
}

// Lectura del comprobante consumido. No expone planes pendientes al informe.
export async function trialCreationProof(tenantId: string, accountId: string, confirmationId: string) {
  const c = adsWriteConfirmations;
  const [proof] = await db.select({
    customerId:c.customerId, writeId:c.writeId, userId:c.userId,
    operations:c.operations, opsHash:c.opsHash, context:c.context,
  }).from(c).where(and(eq(c.tenantId,tenantId), eq(c.accountId,accountId),
    eq(c.id,confirmationId), eq(c.kind,'alta_lab'), eq(c.status,'consumida'))).limit(1);
  return proof ?? null;
}

export async function fixtureLog(tenantId:string,accountId:string){
  const w=adsWriteLog;
  return db.select().from(w).where(and(eq(w.tenantId,tenantId),eq(w.accountId,accountId),
    eq(w.lane,'ensayo'),inArray(w.status,['enviando','incierta','aplicada']),eq(w.simulated,false)));
}

export type WriteLogView = AdsWriteLogRow & { ppcLines?:string[]; requestedByName: string | null };
export async function listWrites(tenantId: string, opts: { accountId?: string; limit?: number } = {}): Promise<WriteLogView[]> {
  const rows = await db
    .select({ w: adsWriteLog, lines:adsWriteConfirmations.lines, who: sql<string | null>`coalesce(${users.name}, ${users.email})` })
    .from(adsWriteLog)
    .leftJoin(users, eq(users.id, adsWriteLog.requestedBy))
    .leftJoin(adsWriteConfirmations,and(eq(adsWriteConfirmations.id,adsWriteLog.confirmationId),
      eq(adsWriteConfirmations.tenantId,tenantId),eq(adsWriteConfirmations.accountId,adsWriteLog.accountId),
      eq(adsWriteConfirmations.kind,'ppc')))
    .where(and(eq(adsWriteLog.tenantId, tenantId), opts.accountId ? eq(adsWriteLog.accountId, opts.accountId) : undefined))
    .orderBy(desc(sql`case when ${adsWriteLog.lane}='ppc' and ${adsWriteLog.status}='incierta' then 1 else 0 end`),desc(adsWriteLog.createdAt))
    .limit(opts.limit ?? 50);
  return rows.map((r) => ({ ...r.w, ppcLines:r.lines??undefined, requestedByName: r.who }));
}

/** Una escritura que lleva > 10 min «enviando» (el proceso murió a mitad) pasa a «incierta»: no se reintenta sola. */
export async function markStaleInflight(tenantId: string, now: Date): Promise<number> {
  const rows = await db
    .update(adsWriteLog)
    .set({ status: 'incierta', finishedAt: now, error: 'El proceso se cortó a mitad: no se sabe si Google la aplicó. Compruébalo en la cuenta.' })
    .where(and(eq(adsWriteLog.tenantId, tenantId), eq(adsWriteLog.status, 'enviando'), lt(adsWriteLog.createdAt, new Date(now.getTime() - 10 * 60_000))))
    .returning({ id: adsWriteLog.id });
  return rows.length;
}

/** Propuestas que están dentro de una escritura en marcha (no se pueden decidir mientras tanto). */
export async function inflightProposalIds(tenantId: string, accountIds?: string[]): Promise<Set<string>> {
  const rows = await db
    .select({ ids: adsWriteLog.proposalIds })
    .from(adsWriteLog)
    .where(and(eq(adsWriteLog.tenantId, tenantId), eq(adsWriteLog.status, 'enviando'), accountIds?.length ? inArray(adsWriteLog.accountId, accountIds) : undefined));
  return new Set(rows.flatMap((r) => r.ids ?? []));
}

/** Nombres de recurso que creó o tocó la herramienta en una cuenta (para que el cierre por historial reconozca lo nuestro). */
export async function ourResources(tenantId: string, accountId: string): Promise<Set<string>> {
  const rows = await db.select({ r: adsWriteLog.resources }).from(adsWriteLog).where(and(eq(adsWriteLog.tenantId, tenantId), eq(adsWriteLog.accountId, accountId), inArray(adsWriteLog.status, ['aplicada', 'simulada', 'incierta'])));
  return new Set(rows.flatMap((r) => Object.values(r.r ?? {})));
}

// --- Propuestas (con el estado de su lote) ---------------------------------------------------------------------------------

export async function proposalsWithBatch(tenantId: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await db
    .select({ p: adsTermProposals, batchStatus: adsTermBatches.status })
    .from(adsTermProposals)
    .innerJoin(adsTermBatches, eq(adsTermBatches.id, adsTermProposals.batchId))
    .where(and(eq(adsTermProposals.tenantId, tenantId), inArray(adsTermProposals.id, ids.slice(0, 1000))));
  return rows.map((r) => ({ ...r.p, batchStatus: r.batchStatus }));
}

/** Aprobadas sin aplicar de la cuenta con el mismo texto, concordancia y campaña (copias de un lote rehecho a la vez). */
export async function approvedTwins(tenantId: string, accountId: string): Promise<(typeof adsTermProposals.$inferSelect)[]> {
  return db.select().from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.accountId, accountId), eq(adsTermProposals.decision, 'aprobada'), isNull(adsTermProposals.appliedAt), eq(adsTermProposals.kind, 'negativa')));
}

/** Ids de las propuestas marcadas como aplicadas por una escritura concreta de la herramienta. */
export async function proposalsAppliedBy(tenantId: string, accountId: string, event: string): Promise<string[]> {
  const rows = await db.select({ id: adsTermProposals.id }).from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, tenantId), eq(adsTermProposals.accountId, accountId), eq(adsTermProposals.appliedEvent, event)));
  return rows.map((r) => r.id);
}

export async function updateProposalsById(tenantId: string, ids: string[], patch: Partial<typeof adsTermProposals.$inferInsert>): Promise<void> {
  if (!ids.length) return;
  await db.update(adsTermProposals).set(patch).where(and(eq(adsTermProposals.tenantId, tenantId), inArray(adsTermProposals.id, ids)));
}

/** Términos intocables de la cuenta: con cualquier conversión guardada o marcados como protegidos por el último lote. */
export async function untouchableTerms(tenantId: string, accountId: string): Promise<{ value: string; why: string }[]> {
  const conv = await db
    .select({ t: adsTermDaily.termNorm, c: sql<number>`sum(${adsTermDaily.conversions})::float` })
    .from(adsTermDaily)
    .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId)))
    .groupBy(adsTermDaily.termNorm)
    .having(sql`sum(${adsTermDaily.conversions}) > 0`);
  const prot = await db.select({ t: adsTerms.termNorm, why: adsTerms.protectedReason }).from(adsTerms).where(and(eq(adsTerms.tenantId, tenantId), eq(adsTerms.accountId, accountId), eq(adsTerms.protected, true)));
  return [...conv.map((r) => ({ value: r.t, why: `${Math.round(r.c * 10) / 10} conversiones` })), ...prot.map((r) => ({ value: r.t, why: r.why ?? 'protegido' }))];
}

// --- Listas de la herramienta -----------------------------------------------------------------------------------------------

export async function toolLists(tenantId: string, accountId: string) {
  return db.select().from(adsWriteLists).where(and(eq(adsWriteLists.tenantId, tenantId), eq(adsWriteLists.accountId, accountId)));
}

export async function insertToolList(values: typeof adsWriteLists.$inferInsert): Promise<void> {
  await db.insert(adsWriteLists).values(values).onConflictDoNothing();
}

// --- Pausa de emergencia ------------------------------------------------------------------------------------------------------

export async function landingsOf(accountId: string) {
  return db.select().from(adsLandingUrls).where(eq(adsLandingUrls.accountId, accountId));
}

/** Comprobaciones de páginas de toda la cuenta de la herramienta en las últimas horas (¿somos nosotros los caídos?). */
export async function recentLandingChecks(tenantId: string, since: Date): Promise<{ ok: boolean | null }[]> {
  return db.select({ ok: adsLandingUrls.lastCheckOk }).from(adsLandingUrls).where(and(eq(adsLandingUrls.tenantId, tenantId), gte(adsLandingUrls.lastCheckAt, since)));
}

/** Campañas de la cuenta con «gastó ayer u hoy» (métricas diarias o latido de hoy). */
export async function campaignsWithSpend(tenantId: string, accountId: string, yesterday: string, today: string) {
  const camps = await db.select().from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId)));
  const daily = await db
    .select({ id: adsDailyCampaign.campaignId })
    .from(adsDailyCampaign)
    .where(and(eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, yesterday), sql`${adsDailyCampaign.cost} > 0`));
  const hourly = await db
    .select({ id: adsHourlyCampaign.campaignId })
    .from(adsHourlyCampaign)
    .where(and(eq(adsHourlyCampaign.accountId, accountId), eq(adsHourlyCampaign.day, today), sql`${adsHourlyCampaign.cost} > 0`));
  const spent = new Set([...daily, ...hourly].map((r) => r.id));
  return camps.map((c) => ({ nativeId: c.nativeId, name: c.name, status: c.status, channelType: c.channelType, spentRecently: spent.has(c.id) }));
}

export async function pausesOf(tenantId: string, opts: { status?: string[]; since?: Date; accountId?: string } = {}): Promise<AdsEmergencyPauseRow[]> {
  return db
    .select()
    .from(adsEmergencyPauses)
    .where(and(eq(adsEmergencyPauses.tenantId, tenantId), opts.status ? inArray(adsEmergencyPauses.status, opts.status) : undefined, opts.since ? gte(adsEmergencyPauses.pausedAt, opts.since) : undefined, opts.accountId ? eq(adsEmergencyPauses.accountId, opts.accountId) : undefined))
    .orderBy(desc(adsEmergencyPauses.pausedAt));
}

export async function insertPause(values: typeof adsEmergencyPauses.$inferInsert): Promise<string | null> {
  const rows = await db.insert(adsEmergencyPauses).values(values).onConflictDoNothing().returning({ id: adsEmergencyPauses.id });
  return rows[0]?.id ?? null;
}

export async function updatePause(tenantId: string, id: string, patch: Partial<typeof adsEmergencyPauses.$inferInsert>): Promise<void> {
  await db.update(adsEmergencyPauses).set({ ...patch, updatedAt: new Date() }).where(and(eq(adsEmergencyPauses.tenantId, tenantId), eq(adsEmergencyPauses.id, id)));
}

// --- Propuestas de pausa y reanudación (30 nov 2026, migración 0098): la tarea del planificador ya no escribe --------------

export async function openPauseProposals(tenantId: string, opts: { accountId?: string; kind?: 'pausar' | 'reanudar' } = {}): Promise<AdsPauseProposalRow[]> {
  return db
    .select()
    .from(adsPauseProposals)
    .where(and(eq(adsPauseProposals.tenantId, tenantId), eq(adsPauseProposals.status, 'abierta'), opts.accountId ? eq(adsPauseProposals.accountId, opts.accountId) : undefined, opts.kind ? eq(adsPauseProposals.kind, opts.kind) : undefined))
    .orderBy(desc(adsPauseProposals.createdAt));
}

export async function recentPauseProposals(tenantId: string, since: Date): Promise<AdsPauseProposalRow[]> {
  return db
    .select()
    .from(adsPauseProposals)
    .where(and(eq(adsPauseProposals.tenantId, tenantId), gte(adsPauseProposals.createdAt, since)))
    .orderBy(desc(adsPauseProposals.createdAt));
}

export async function getPauseProposal(tenantId: string, id: string): Promise<AdsPauseProposalRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await db.select().from(adsPauseProposals).where(and(eq(adsPauseProposals.tenantId, tenantId), eq(adsPauseProposals.id, id))).limit(1);
  return r ?? null;
}

/** Propuestas (de cualquier estado) ligadas a una pausa de la herramienta. */
export async function proposalsOfPause(tenantId: string, pauseId: string): Promise<AdsPauseProposalRow[]> {
  return db.select().from(adsPauseProposals).where(and(eq(adsPauseProposals.tenantId, tenantId), eq(adsPauseProposals.emergencyPauseId, pauseId)));
}

/** Nueva propuesta abierta. null si ya hay una abierta de ese tipo para esa campaña (índice único). */
export async function insertPauseProposal(values: typeof adsPauseProposals.$inferInsert): Promise<string | null> {
  const rows = await db.insert(adsPauseProposals).values({ ...values, status: 'abierta' }).onConflictDoNothing().returning({ id: adsPauseProposals.id });
  return rows[0]?.id ?? null;
}

export async function closePauseProposal(tenantId: string, id: string, patch: { status: 'confirmada' | 'descartada' | 'caducada'; closedReason?: string | null; decidedBy?: number | null; writeId?: string | null; emergencyPauseId?: string | null }, now = new Date()): Promise<void> {
  await db
    .update(adsPauseProposals)
    .set({ status: patch.status, closedReason: patch.closedReason?.slice(0, 300) ?? null, decidedBy: patch.decidedBy ?? null, decidedAt: now, ...(patch.writeId ? { writeId: patch.writeId } : {}), ...(patch.emergencyPauseId ? { emergencyPauseId: patch.emergencyPauseId } : {}) })
    .where(and(eq(adsPauseProposals.tenantId, tenantId), eq(adsPauseProposals.id, id), eq(adsPauseProposals.status, 'abierta')));
}

// --- Vigilancia a posteriori: cambios por API con el correo conectado que no hizo la herramienta ---------------------------

/** Cambios hechos por la API con ese correo desde `since` (solo cuentas reales). */
export async function apiChangesByEmail(tenantId: string, email: string, since: Date) {
  return db
    .select({ id: adsChangeEvents.id, accountId: adsChangeEvents.accountId, changeAt: adsChangeEvents.changeAt, resourceType: adsChangeEvents.resourceType, operation: adsChangeEvents.operation, campaignNativeId: adsChangeEvents.campaignNativeId, accountName: adsAccounts.name })
    .from(adsChangeEvents)
    .innerJoin(adsAccounts, eq(adsAccounts.id, adsChangeEvents.accountId))
    .where(and(eq(adsChangeEvents.tenantId, tenantId), eq(adsAccounts.simulated, false), gte(adsChangeEvents.changeAt, since), sql`lower(${adsChangeEvents.userEmail}) = ${email.toLowerCase()}`, sql`upper(${adsChangeEvents.clientType}) = 'GOOGLE_ADS_API'`));
}

/** Escrituras de la herramienta en una cuenta (para casar con los cambios del historial). */
export async function toolWritesSince(tenantId: string, since: Date): Promise<{ accountId: string; at: Date; end: Date | null }[]> {
  const rows = await db
    .select({ accountId: adsWriteLog.accountId, at: adsWriteLog.createdAt, end: adsWriteLog.finishedAt })
    .from(adsWriteLog)
    .where(and(eq(adsWriteLog.tenantId, tenantId), gte(adsWriteLog.createdAt, new Date(since.getTime() - 3_600_000)), inArray(adsWriteLog.status, ['aplicada', 'incierta', 'enviando'])));
  return rows;
}

// --- Planes de escritura: limpieza (no crea ni gasta billetes; eso es write-confirm.ts y write-ticket.ts) ---------------

/** Pendientes caducados → «caducada» (limpieza de la tarea de propuestas). */
export async function expireOldPlans(tenantId: string, now = new Date()): Promise<number> {
  const rows = await db
    .update(adsWriteConfirmations)
    .set({ status: 'caducada' })
    .where(and(eq(adsWriteConfirmations.tenantId, tenantId), eq(adsWriteConfirmations.status, 'pendiente'), lt(adsWriteConfirmations.expiresAt, now)))
    .returning({ id: adsWriteConfirmations.id });
  return rows.length;
}

export async function setPpcPermission(tenantId:string,accountId:string,enabled:boolean,updatedBy:number){
  const a=adsWriteAccounts;
  const rows=await db.update(a).set({ppcEnabled:enabled,updatedBy,updatedAt:new Date()})
    .where(and(eq(a.tenantId,tenantId),eq(a.accountId,accountId),enabled?eq(a.enabled,true):undefined))
    .returning({id:a.accountId});
  return rows.length===1;
}
export async function uncertainPpc(tenantId:string,accountId:string){
  const w=adsWriteLog;
  const rows=await db.select({id:w.id}).from(w).where(and(eq(w.tenantId,tenantId),eq(w.accountId,accountId),eq(w.lane,'ppc'),eq(w.status,'incierta'))).limit(1);
  return rows.length>0;
}

/** La conciliación solo registra una comprobación en Google. Nunca reenvía la petición. */
export async function resolvePpcRecord(tenantId:string,id:string,userId:number,applied:boolean,evidence:string){
  const w=adsWriteLog;
  const stamp='Revisión manual por '+userId+' · '+new Date().toISOString()+' · '+(applied?'aplicada':'no aplicada')+' · '+evidence;
  const rows=await db.update(w).set({status:applied?'aplicada':'fallida',
    error:sql`concat_ws(E'\\n', ${w.error}, ${stamp}::text)`,finishedAt:new Date()})
    .where(and(eq(w.tenantId,tenantId),eq(w.id,id),eq(w.status,'incierta'),eq(w.origin,'ppc'),eq(w.lane,'ppc'),eq(w.simulated,false)))
    .returning({accountId:w.accountId});
  return rows[0]?.accountId;
}
