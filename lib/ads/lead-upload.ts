import 'server-only';

// Módulo Google Ads · subida de leads cualificados y ventas a Google (paso 9, MED-10; diseño «Paso leads», L.8 con la
// auditoría Opus). Apagada por defecto: solo sube con «consulta legal hecha», cliente autorizado, sector NO sensible
// (explícito), subida encendida por un super_admin, credencial aparte de la Data Manager API, cuenta vinculada, acción
// válida y la confirmación de que GoHighLevel no sube a la misma acción. Una cuenta y una acción por lote.
// Lo que no se puede retirar se valida antes fila a fila; un envío con resultado desconocido no se repite solo.
import { and, eq, gte, inArray, lte, notInArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsConversionActions, adsDailyConversion, adsLeadClients, adsLeadLinks, adsLeadReconciliations, adsLeadUploads, adsSettings } from '@/lib/db/schema';
import { ingestEvents, requestStatus, transactionIdFor, type DmConnection, type DmEvent } from '@/lib/ads/datamanager';
import { actionUploadProblem, leadGate, reconcile, UPLOAD_KINDS, validateUpload, type ActionForUpload, type Consent, type InvalidReason, type LeadStage, type UploadKind } from '@/lib/ads/lead-rules';
import { dmKeyOf, getLeadSettings, legalOf, switchesOf } from '@/lib/ads/lead-store';
import type { AdsLeadClientRow } from '@/lib/db/schema';

/** Estados que ya no se vuelven a intentar (para no duplicar una conversión que no se puede retirar). */
const FINAL = ['enviada', 'confirmada', 'desconocido', 'simulada', 'pendiente'];
const DEFAULT_CLICK_WINDOW = 30;

export async function actionByResource(accountId: string, resource: string | null): Promise<(ActionForUpload & { attrs: Record<string, unknown> }) | null> {
  if (!resource) return null;
  const [a] = await db
    .select({ resourceName: adsConversionActions.resourceName, nativeId: adsConversionActions.nativeId, name: adsConversionActions.name, type: adsConversionActions.type, status: adsConversionActions.status, primaryForGoal: adsConversionActions.primaryForGoal, ownerCustomerId: adsConversionActions.ownerCustomerId, attrs: adsConversionActions.attrs })
    .from(adsConversionActions)
    .where(and(eq(adsConversionActions.accountId, accountId), eq(adsConversionActions.resourceName, resource)))
    .limit(1);
  return a ?? null;
}

export type UploadReadiness = { account: { id: string; customerId: string; simulated: boolean } | null; actions: Partial<Record<UploadKind, { resource: string; problem: string | null }>>; gate: ReturnType<typeof leadGate> };

/** ¿Puede subir este cliente? (una sola respuesta para la pantalla y para el trabajo). */
export async function uploadReadiness(tenantId: string, c: AdsLeadClientRow, settingsKeyReady: boolean, legal: ReturnType<typeof legalOf>): Promise<UploadReadiness> {
  let account: UploadReadiness['account'] = null;
  if (c.uploadAccountId) {
    const [a] = await db.select({ id: adsAccounts.id, customerId: adsAccounts.customerId, simulated: adsAccounts.simulated, clientId: adsAccounts.clientId }).from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.id, c.uploadAccountId))).limit(1);
    if (a && a.clientId === c.clientId && !a.simulated) account = { id: a.id, customerId: a.customerId, simulated: a.simulated };
  }
  const actions: UploadReadiness['actions'] = {};
  for (const kind of UPLOAD_KINDS) {
    const resource = kind === 'cualificado' ? c.actionQualified : c.actionSale;
    if (!resource) continue;
    const a = account ? await actionByResource(account.id, resource) : null;
    actions[kind] = { resource, problem: account ? actionUploadProblem(a, account.customerId, Boolean(c.primaryConfirmedAt)) : 'Falta la cuenta.' };
  }
  const actionReady = Object.values(actions).some((a) => a && !a.problem);
  const gate = leadGate(legal, switchesOf(c), { accountLinked: Boolean(account), actionReady, credentialReady: settingsKeyReady });
  return { account, actions, gate };
}

/** Sube lo que toque de todos los clientes con la subida encendida. Devuelve un resumen. */
export async function runUploads(tenantId: string, now = new Date()): Promise<{ clients: number; sent: number; rejected: number; skipped: string[] }> {
  const s = await getLeadSettings(tenantId);
  if (!s?.legalDone) return { clients: 0, sent: 0, rejected: 0, skipped: ['sin consulta legal'] };
  const [adsRow] = await db.select({ authMode: adsSettings.authMode }).from(adsSettings).where(eq(adsSettings.tenantId, tenantId)).limit(1);
  const key = dmKeyOf(s);
  const conn: DmConnection = adsRow?.authMode === 'sim' && !key ? { mode: 'sim', key: null } : { mode: 'service_account', key };
  const rows = await db.select().from(adsLeadClients).where(and(eq(adsLeadClients.tenantId, tenantId), eq(adsLeadClients.uploadEnabled, true)));
  let sent = 0;
  let rejected = 0;
  const skipped: string[] = [];
  for (const c of rows) {
    const ready = await uploadReadiness(tenantId, c, Boolean(key), legalOf(s));
    if (!ready.gate.upload || !ready.account) {
      skipped.push(ready.gate.reasons.upload ?? 'sin cuenta');
      continue;
    }
    for (const kind of UPLOAD_KINDS) {
      const act = ready.actions[kind];
      if (!act || act.problem) continue;
      const action = await actionByResource(ready.account.id, act.resource);
      if (!action?.nativeId) continue;
      const windowDays = Number((action.attrs as Record<string, unknown>)?.clickThroughLookbackWindowDays) || DEFAULT_CLICK_WINDOW;
      const r = await uploadKind(tenantId, c, ready.account, kind, action.resourceName, action.nativeId, windowDays, conn, s, now);
      sent += r.sent;
      rejected += r.rejected;
    }
  }
  return { clients: rows.length, sent, rejected, skipped };
}

async function uploadKind(
  tenantId: string,
  c: AdsLeadClientRow,
  account: { id: string; customerId: string },
  kind: UploadKind,
  actionResource: string,
  actionId: string,
  clickWindowDays: number,
  conn: DmConnection,
  s: NonNullable<Awaited<ReturnType<typeof getLeadSettings>>>,
  now: Date
): Promise<{ sent: number; rejected: number }> {
  const stages: LeadStage[] = kind === 'venta' ? ['venta'] : ['cualificado', 'venta'];
  const done = await db.select({ linkId: adsLeadUploads.linkId }).from(adsLeadUploads).where(and(eq(adsLeadUploads.tenantId, tenantId), eq(adsLeadUploads.kind, kind), inArray(adsLeadUploads.status, FINAL)));
  const doneIds = done.map((d) => d.linkId).filter((x): x is string => Boolean(x));
  const links = await db
    .select()
    .from(adsLeadLinks)
    .where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.clientId, c.clientId), eq(adsLeadLinks.accountId, account.id), inArray(adsLeadLinks.stage, stages), gte(adsLeadLinks.submittedAt, new Date(now.getTime() - 100 * 86_400_000)), ...(doneIds.length ? [notInArray(adsLeadLinks.id, doneIds)] : [])))
    .limit(2000);
  if (!links.length) return { sent: 0, rejected: 0 };
  // Identificadores repetidos entre leads del cliente: ninguno de ellos se sube (filtro de spam).
  const allIds = await db.select({ gclid: adsLeadLinks.gclid, n: sql<number>`count(*)::int` }).from(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId, tenantId), eq(adsLeadLinks.clientId, c.clientId), eq(adsLeadLinks.isTest, false), sql`${adsLeadLinks.gclid} IS NOT NULL`)).groupBy(adsLeadLinks.gclid);
  const dup = new Set(allIds.filter((x) => Number(x.n) > 1).map((x) => x.gclid));
  const events: (DmEvent & { linkId: string })[] = [];
  let rejected = 0;
  for (const l of links) {
    const v = validateUpload(
      { linkId: l.id, stage: l.stage as LeadStage, stageAt: l.stageAt, submittedAt: l.submittedAt, clickAt: l.clickAt, gclid: l.gclid, gbraid: l.gbraid, wbraid: l.wbraid, consent: l.consent as Consent, isTest: l.isTest, suppressed: false, value: l.value === null ? null : Number(l.value), currency: l.currency, invalidReason: l.invalidReason as InvalidReason | null },
      kind,
      now,
      { defaultValue: Number(s.qualifiedValue), currency: s.currency, clickWindowDays, duplicateClick: Boolean(l.gclid && dup.has(l.gclid)) }
    );
    const tx = transactionIdFor(l.id, kind);
    if (!v.ok) {
      if (v.status === 'esperando') continue;
      rejected++;
      await db
        .insert(adsLeadUploads)
        .values({ tenantId, clientId: c.clientId, accountId: account.id, linkId: l.id, kind, actionResource, transactionId: tx, status: v.status, reason: v.reason })
        .onConflictDoUpdate({ target: [adsLeadUploads.linkId, adsLeadUploads.kind], set: { status: v.status, reason: v.reason, updatedAt: new Date() }, setWhere: sql`${adsLeadUploads.status} IN ('rechazada_validacion', 'sin_consentimiento', 'filtrada_spam', 'error')` });
      continue;
    }
    events.push({ linkId: l.id, transactionId: tx, gclid: l.gclid, gbraid: l.gclid ? null : l.gbraid, wbraid: l.gclid || l.gbraid ? null : l.wbraid, eventAt: v.eventAt, value: v.value, currency: v.currency, adUserData: 'granted', adPersonalization: l.personalization as 'granted' | 'denied' | 'unknown' });
  }
  if (!events.length) return { sent: 0, rejected };
  // Reserva cada fila como «pendiente» ANTES de enviar: si el proceso muere a medias, no se reenvía (queda para revisar).
  const batchKey = `${account.id.slice(0, 8)}:${kind}:${now.toISOString().slice(0, 16)}`;
  const reserved = new Set<string>();
  for (const e of events) {
    const ins = await db
      .insert(adsLeadUploads)
      .values({ tenantId, clientId: c.clientId, accountId: account.id, linkId: e.linkId, kind, actionResource, transactionId: e.transactionId, eventAt: e.eventAt, value: e.value.toFixed(2), currency: e.currency, status: 'pendiente', batchKey })
      .onConflictDoUpdate({ target: [adsLeadUploads.linkId, adsLeadUploads.kind], set: { status: 'pendiente', reason: null, eventAt: e.eventAt, value: e.value.toFixed(2), currency: e.currency, batchKey, updatedAt: new Date() }, setWhere: sql`${adsLeadUploads.status} IN ('rechazada_validacion', 'sin_consentimiento', 'filtrada_spam', 'error')` })
      .returning({ id: adsLeadUploads.id });
    if (ins.length) reserved.add(e.linkId);
  }
  const batch = events.filter((e) => reserved.has(e.linkId));
  if (!batch.length) return { sent: 0, rejected };
  // Primera vez de esta acción: antes, la misma petición en validateOnly (no cuenta nada en Google).
  const [prev] = await db.select({ n: sql<number>`count(*)::int` }).from(adsLeadUploads).where(and(eq(adsLeadUploads.accountId, account.id), eq(adsLeadUploads.actionResource, actionResource), inArray(adsLeadUploads.status, ['enviada', 'confirmada'])));
  const base = { customerId: account.customerId, conversionActionId: actionId, events: batch.map(({ linkId: _l, ...e }) => e) };
  // Un fallo ANTES de enviar (p. ej. un id no válido) no debe dejar filas «pendiente» para siempre.
  const safeIngest = async (validateOnly: boolean) => {
    try {
      return await ingestEvents(conn, { ...base, validateOnly });
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message.slice(0, 200) : 'Error al preparar el envío.', unknownOutcome: false };
    }
  };
  if (!Number(prev?.n) && conn.mode !== 'sim') {
    const check = await safeIngest(true);
    if (!check.ok) {
      await db.update(adsLeadUploads).set({ status: 'error', reason: `Validación previa: ${check.error}`.slice(0, 500), updatedAt: new Date() }).where(and(eq(adsLeadUploads.batchKey, batchKey), eq(adsLeadUploads.status, 'pendiente')));
      return { sent: 0, rejected };
    }
  }
  const res = await safeIngest(false);
  const ids = batch.map((e) => e.linkId);
  const where = and(eq(adsLeadUploads.batchKey, batchKey), eq(adsLeadUploads.kind, kind), inArray(adsLeadUploads.linkId, ids));
  if (res.ok) {
    await db.update(adsLeadUploads).set({ status: res.simulated ? 'simulada' : 'enviada', requestId: res.requestId, sentAt: new Date(), updatedAt: new Date() }).where(where);
    return { sent: batch.length, rejected };
  }
  await db.update(adsLeadUploads).set({ status: res.unknownOutcome ? 'desconocido' : 'error', reason: res.error.slice(0, 500), updatedAt: new Date() }).where(where);
  return { sent: 0, rejected };
}

/** Pregunta a Google por las peticiones enviadas y aún sin confirmar. */
export async function checkUploads(tenantId: string): Promise<{ confirmed: number; failed: number }> {
  const s = await getLeadSettings(tenantId);
  const key = dmKeyOf(s);
  const rows = await db.select({ requestId: adsLeadUploads.requestId }).from(adsLeadUploads).where(and(eq(adsLeadUploads.tenantId, tenantId), eq(adsLeadUploads.status, 'enviada'))).groupBy(adsLeadUploads.requestId).limit(50);
  let confirmed = 0;
  let failed = 0;
  for (const r of rows) {
    if (!r.requestId) continue;
    // Sin credencial, una petición real no se puede consultar: se deja como está (nunca se da por confirmada).
    if (!key && !r.requestId.startsWith('sim-')) continue;
    const st = await requestStatus({ mode: key ? 'service_account' : 'sim', key }, r.requestId).catch(() => null);
    if (!st?.done) continue;
    const where = and(eq(adsLeadUploads.tenantId, tenantId), eq(adsLeadUploads.requestId, r.requestId), eq(adsLeadUploads.status, 'enviada'));
    if (st.failed > 0 || st.error) {
      failed++;
      // No se reenvía: el transactionId evitaría el duplicado, pero lo revisa una persona.
      await db.update(adsLeadUploads).set({ reason: `Google rechazó ${st.failed} registro(s) de este lote${st.error ? `: ${st.error}` : ''}.`.slice(0, 500), status: 'desconocido', updatedAt: new Date() }).where(where);
    } else {
      confirmed++;
      await db.update(adsLeadUploads).set({ status: 'confirmada', confirmedAt: new Date(), updatedAt: new Date() }).where(where);
    }
  }
  return { confirmed, failed };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Conciliación diaria: enviadas por fecha del evento frente a contadas por Google (fecha de conversión), 14 días con 3 de retraso. */
export async function reconcileUploads(tenantId: string, now = new Date()): Promise<{ checked: number; alerts: number }> {
  const to = new Date(now.getTime() - 3 * 86_400_000);
  const from = new Date(to.getTime() - 13 * 86_400_000);
  const pairs = await db
    .select({ accountId: adsLeadUploads.accountId, action: adsLeadUploads.actionResource })
    .from(adsLeadUploads)
    .where(and(eq(adsLeadUploads.tenantId, tenantId), gte(adsLeadUploads.createdAt, new Date(now.getTime() - 45 * 86_400_000))))
    .groupBy(adsLeadUploads.accountId, adsLeadUploads.actionResource);
  let checked = 0;
  let alerts = 0;
  for (const p of pairs) {
    if (!p.accountId || !p.action) continue;
    const inWindow = and(eq(adsLeadUploads.accountId, p.accountId), eq(adsLeadUploads.actionResource, p.action), gte(adsLeadUploads.eventAt, from), lte(adsLeadUploads.eventAt, new Date(to.getTime() + 86_400_000)));
    const [cnt] = await db
      .select({ sent: sql<number>`count(*) FILTER (WHERE ${adsLeadUploads.status} IN ('enviada', 'confirmada'))::int`, noConsent: sql<number>`count(*) FILTER (WHERE ${adsLeadUploads.status} = 'sin_consentimiento')::int` })
      .from(adsLeadUploads)
      .where(inWindow);
    const [g] = await db
      .select({ n: sql<string | null>`sum(${adsDailyConversion.allConversionsByConvDate})` })
      .from(adsDailyConversion)
      .where(and(eq(adsDailyConversion.accountId, p.accountId), eq(adsDailyConversion.conversionAction, p.action), gte(adsDailyConversion.day, ymd(from)), lte(adsDailyConversion.day, ymd(to))));
    const counted = g?.n === null || g?.n === undefined ? null : Number(g.n);
    const r = reconcile(Number(cnt?.sent ?? 0), counted);
    if (r.alert) alerts++;
    checked++;
    await db
      .insert(adsLeadReconciliations)
      .values({ tenantId, accountId: p.accountId, actionResource: p.action, day: ymd(now), windowFrom: ymd(from), windowTo: ymd(to), sent: Number(cnt?.sent ?? 0), noConsent: Number(cnt?.noConsent ?? 0), counted: counted === null ? null : counted.toFixed(4), ratio: r.ratio === null ? null : r.ratio.toFixed(4), alert: r.alert })
      .onConflictDoUpdate({ target: [adsLeadReconciliations.accountId, adsLeadReconciliations.actionResource, adsLeadReconciliations.day], set: { sent: Number(cnt?.sent ?? 0), noConsent: Number(cnt?.noConsent ?? 0), counted: counted === null ? null : counted.toFixed(4), ratio: r.ratio === null ? null : r.ratio.toFixed(4), alert: r.alert } });
  }
  return { checked, alerts };
}
