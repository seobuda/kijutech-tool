import 'server-only';

// Módulo Google Ads · saneamiento de la medición por tandas (paso 8: MED-04, MED-07, MED-09, MED-11; decisión 13; diseño
// «Paso leads», L.7 con la auditoría Opus). Planifica, redacta el aviso al cliente y compara las series en paralelo. NO
// cambia ninguna cuenta: los cambios de acciones los hace una persona en Google Ads. Sin datos personales.
import { and, desc, eq, gte, inArray, notInArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsClients, adsConversionActions, adsDailyCampaign, adsDailyConversion, adsMeasurementPlan, adsSettings, clientMessages, clients } from '@/lib/db/schema';
import { createClientMessage } from '@/lib/core/comms';
import { buildPlan, campaignGroup, clientNoticeDraft, measurementIssues, parallelSeries, standingTasks, type MeasAction, type MeasCampaign, type MeasIssue } from '@/lib/ads/lead-rules';
import { AdsLeadError, getLeadSettings } from '@/lib/ads/lead-store';

const OPEN = ['propuesta', 'aviso_borrador', 'aviso_enviado', 'en_paralelo'];
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Lo que hay que sanear en una cuenta, con lo descargado de 28 días. */
export async function accountIssues(accountId: string, now = new Date(), tienda = false): Promise<MeasIssue[]> {
  const since = ymd(new Date(now.getTime() - 28 * 86_400_000));
  const days = Array.from({ length: 28 }, (_, i) => ymd(new Date(now.getTime() - (28 - i) * 86_400_000)));
  const actions = await db.select({ resourceName: adsConversionActions.resourceName, name: adsConversionActions.name, category: adsConversionActions.category, type: adsConversionActions.type, primary: adsConversionActions.primaryForGoal, status: adsConversionActions.status, include: adsConversionActions.includeInConversions }).from(adsConversionActions).where(eq(adsConversionActions.accountId, accountId));
  const daily = await db
    .select({ action: adsDailyConversion.conversionAction, day: adsDailyConversion.day, n: sql<string>`sum(coalesce(${adsDailyConversion.conversions}, 0))` })
    .from(adsDailyConversion)
    .where(and(eq(adsDailyConversion.accountId, accountId), gte(adsDailyConversion.day, since)))
    .groupBy(adsDailyConversion.conversionAction, adsDailyConversion.day);
  const series = new Map<string, Map<string, number>>();
  for (const r of daily) (series.get(r.action) ?? series.set(r.action, new Map()).get(r.action)!).set(r.day, Number(r.n));
  const measActions: MeasAction[] = actions
    .filter((a) => a.status !== 'REMOVED')
    .map((a) => ({ resourceName: a.resourceName, name: a.name, category: a.category, type: a.type, primary: Boolean(a.primary && a.include !== false && a.status === 'ENABLED'), daily: days.map((d) => series.get(a.resourceName)?.get(d) ?? 0) }));
  const camps = await db
    .select({ nativeId: adsCampaigns.nativeId, name: adsCampaigns.name, channelType: adsCampaigns.channelType, clicks: sql<string>`sum(${adsDailyCampaign.clicks})`, conversions: sql<string>`sum(coalesce(${adsDailyCampaign.conversions}, 0))` })
    .from(adsDailyCampaign)
    .innerJoin(adsCampaigns, eq(adsCampaigns.id, adsDailyCampaign.campaignId))
    .where(and(eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, since)))
    .groupBy(adsCampaigns.nativeId, adsCampaigns.name, adsCampaigns.channelType);
  const measCamps: MeasCampaign[] = camps.map((c) => ({ nativeId: c.nativeId, name: c.name, channelType: c.channelType, clicks: Number(c.clicks ?? 0), conversions: Number(c.conversions ?? 0), brand: campaignGroup(c) === 'marca', callOnly: /llamad|call/i.test(c.name ?? '') }));
  return measurementIssues(measActions, measCamps, tienda);
}

/** Recalcula el plan: programa las cuentas nuevas con algo que arreglar, sin tocar lo que una persona ya movió. */
export async function refreshPlan(tenantId: string, now = new Date()): Promise<{ added: number }> {
  const [st] = await db.select({ authMode: adsSettings.authMode }).from(adsSettings).where(eq(adsSettings.tenantId, tenantId)).limit(1);
  if (!st || st.authMode === 'none') return { added: 0 };
  const sim = st.authMode === 'sim';
  const accounts = await db.select({ id: adsAccounts.id, clientId: adsAccounts.clientId, accountType: adsAccounts.accountType }).from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.tracked, true), eq(adsAccounts.simulated, sim)));
  if (!accounts.length) return { added: 0 };
  const levels = new Map((await db.select({ clientId: adsClients.clientId, level: adsClients.level }).from(adsClients).where(eq(adsClients.tenantId, tenantId))).map((r) => [r.clientId, r.level]));
  const cost = new Map(
    (
      await db
        .select({ accountId: adsDailyCampaign.accountId, c: sql<string>`sum(${adsDailyCampaign.cost})` })
        .from(adsDailyCampaign)
        .where(and(eq(adsDailyCampaign.tenantId, tenantId), gte(adsDailyCampaign.day, ymd(new Date(now.getTime() - 30 * 86_400_000)))))
        .groupBy(adsDailyCampaign.accountId)
    ).map((r) => [r.accountId, Number(r.c ?? 0)])
  );
  const open = await db.select({ accountId: adsMeasurementPlan.accountId, week: adsMeasurementPlan.week }).from(adsMeasurementPlan).where(and(eq(adsMeasurementPlan.tenantId, tenantId), inArray(adsMeasurementPlan.status, OPEN)));
  const openIds = new Set(open.map((o) => o.accountId));
  // Lo descartado hace menos de 90 días no se vuelve a proponer.
  const recent = await db.select({ accountId: adsMeasurementPlan.accountId, kind: adsMeasurementPlan.kind }).from(adsMeasurementPlan).where(and(eq(adsMeasurementPlan.tenantId, tenantId), notInArray(adsMeasurementPlan.status, OPEN), gte(adsMeasurementPlan.updatedAt, new Date(now.getTime() - 90 * 86_400_000))));
  const planAccounts = [];
  for (const a of accounts) {
    if (openIds.has(a.id)) continue;
    const skip = new Set(recent.filter((r) => r.accountId === a.id).map((r) => r.kind));
    const issues = (await accountIssues(a.id, now, a.accountType === 'tienda')).filter((i) => !skip.has(i.kind));
    if (issues.length) planAccounts.push({ accountId: a.id, level: a.clientId ? (levels.get(a.clientId) ?? null) : null, cost30: cost.get(a.id) ?? 0, issues });
  }
  const s = await getLeadSettings(tenantId);
  const plan = buildPlan(planAccounts, open, s?.planPerWeek ?? 2, now);
  if (!plan.length) return { added: 0 };
  await db.insert(adsMeasurementPlan).values(plan.map((p) => ({ tenantId, accountId: p.accountId, kind: p.issue.kind, recipe: p.issue.recipe, week: p.week, position: p.position, title: p.issue.title.slice(0, 300), detail: p.issue.detail, oneAction: p.issue.oneAction, changesReport: p.issue.changesReport })));
  return { added: plan.length };
}

async function planRow(tenantId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await db.select().from(adsMeasurementPlan).where(and(eq(adsMeasurementPlan.tenantId, tenantId), eq(adsMeasurementPlan.id, id))).limit(1);
  return r ?? null;
}

/** Texto del aviso al cliente para una fila del plan (borrador; lo envía una persona). */
export async function noticeDraftFor(tenantId: string, id: string): Promise<{ subject: string; body: string; clientId: string | null; clientName: string | null }> {
  const r = await planRow(tenantId, id);
  if (!r) throw new AdsLeadError('Paso del plan no encontrado.');
  const [a] = await db.select({ clientId: adsAccounts.clientId, clientName: clients.name }).from(adsAccounts).leftJoin(clients, eq(clients.id, adsAccounts.clientId)).where(eq(adsAccounts.id, r.accountId)).limit(1);
  const change = ymd(new Date(Math.max(Date.now() + 7 * 86_400_000, new Date(`${r.week}T12:00:00Z`).getTime())));
  const d = clientNoticeDraft(a?.clientName ?? 'el cliente', { kind: r.kind as MeasIssue['kind'], title: r.title, detail: r.detail, oneAction: r.oneAction, risk: 'R3', changesReport: r.changesReport, recipe: r.recipe as MeasIssue['recipe'] }, change);
  return { ...d, clientId: a?.clientId ?? null, clientName: a?.clientName ?? null };
}

/** Una persona envía el aviso: se entrega al núcleo. Pasa a «aviso_enviado» solo cuando el núcleo lo ENVÍA de verdad. */
export async function sendNotice(tenantId: string, id: string, text: { subject: string; body: string }, user: { id: number; name: string }): Promise<{ status: string }> {
  const r = await planRow(tenantId, id);
  if (!r || r.status !== 'propuesta') throw new AdsLeadError('Este paso ya tiene aviso o está cerrado.');
  const d = await noticeDraftFor(tenantId, id);
  if (!d.clientId) throw new AdsLeadError('La cuenta no está vinculada a ningún cliente: no hay a quién avisar.');
  const res = await createClientMessage({ tenantId, clientId: d.clientId, kind: 'avisos', subject: (text.subject || d.subject).slice(0, 300), body: (text.body || d.body).slice(0, 20000), author: { kind: 'persona', name: user.name, userId: user.id }, dedupeKey: `ads-medicion:aviso:${r.id}`, forceApproval: true }); // M4 (auditoría 11 dic)
  if (!res.ok) throw new AdsLeadError(res.detail);
  await db.update(adsMeasurementPlan).set({ status: 'aviso_borrador', noticeMessageId: res.id, decidedBy: user.name.slice(0, 120), updatedAt: new Date() }).where(eq(adsMeasurementPlan.id, r.id));
  return { status: res.status };
}

/** Sube a «aviso_enviado» los pasos cuyo mensaje ya salió de verdad (estado real del núcleo; auditoría Opus, punto 15). */
export async function syncNoticeStatus(tenantId: string): Promise<number> {
  const rows = await db.select({ id: adsMeasurementPlan.id, messageId: adsMeasurementPlan.noticeMessageId }).from(adsMeasurementPlan).where(and(eq(adsMeasurementPlan.tenantId, tenantId), eq(adsMeasurementPlan.status, 'aviso_borrador')));
  const ids = rows.map((r) => r.messageId).filter((x): x is string => Boolean(x));
  if (!ids.length) return 0;
  const sent = new Set((await db.select({ id: clientMessages.id }).from(clientMessages).where(and(inArray(clientMessages.id, ids), eq(clientMessages.status, 'enviado')))).map((m) => m.id));
  let n = 0;
  for (const r of rows) {
    if (r.messageId && sent.has(r.messageId)) {
      await db.update(adsMeasurementPlan).set({ status: 'aviso_enviado', updatedAt: new Date() }).where(eq(adsMeasurementPlan.id, r.id));
      n++;
    }
  }
  return n;
}

/**
 * «Cambio hecho» en Google Ads (lo hizo una persona). Receta «degradar»: oldAction = la que pasó a secundaria. Receta
 * «sustituir»: newAction = la nueva, que entra como SECUNDARIA; solo al cerrar se cambia cuál es principal. Abre la ventana
 * de series en paralelo (4-6 semanas). Si el cambio hace caer el informe del cliente, exige el aviso ya enviado.
 */
export async function markChangeDone(tenantId: string, id: string, v: { oldAction?: string | null; newAction?: string | null; weeks?: number }, by: string): Promise<void> {
  const r = await planRow(tenantId, id);
  if (!r || !['propuesta', 'aviso_enviado'].includes(r.status)) throw new AdsLeadError('Este paso no está listo para marcar el cambio.');
  if (r.changesReport && r.status !== 'aviso_enviado') throw new AdsLeadError('Este cambio hará caer las conversiones del informe: antes hay que enviar el aviso al cliente.');
  const weeks = Math.max(4, Math.min(6, Math.round(Number(v.weeks ?? 6))));
  const clean = (x: string | null | undefined) => (x ? String(x).trim().slice(0, 200) || null : null);
  const oldAction = clean(v.oldAction);
  const newAction = clean(v.newAction);
  if (r.recipe === 'degradar' && !oldAction) throw new AdsLeadError('Elige la acción que pasó a secundaria.');
  if (r.recipe === 'sustituir' && !newAction) throw new AdsLeadError('Elige la acción nueva (en secundaria).');
  const from = new Date();
  await db.update(adsMeasurementPlan).set({ status: 'en_paralelo', oldAction, newAction, parallelFrom: ymd(from), parallelUntil: ymd(new Date(from.getTime() + weeks * 7 * 86_400_000)), decidedBy: by.slice(0, 120), updatedAt: new Date() }).where(eq(adsMeasurementPlan.id, r.id));
}

export async function closePlanStep(tenantId: string, id: string, outcome: 'hecho' | 'descartado', note: string, by: string): Promise<void> {
  const r = await planRow(tenantId, id);
  if (!r || ['hecho', 'descartado'].includes(r.status)) throw new AdsLeadError('Este paso ya está cerrado.');
  const n = note.trim().slice(0, 1000);
  if (outcome === 'descartado' && n.length < 3) throw new AdsLeadError('Escribe por qué se descarta.');
  await db.update(adsMeasurementPlan).set({ status: outcome, note: n || null, decidedBy: by.slice(0, 120), updatedAt: new Date() }).where(eq(adsMeasurementPlan.id, r.id));
}

export type PlanView = {
  id: string;
  accountId: string;
  accountName: string;
  clientName: string | null;
  week: string;
  kind: string;
  recipe: string;
  title: string;
  detail: string;
  oneAction: string;
  changesReport: boolean;
  status: string;
  parallelUntil: string | null;
  series: { week: string; old: number; neu: number }[];
  actions: { resourceName: string; name: string }[];
};

/** Plan para la pantalla: lo abierto por semana y lo cerrado de las últimas 8 semanas; tareas fijas aparte. */
export async function planView(tenantId: string): Promise<{ rows: PlanView[]; standing: MeasIssue[] }> {
  const rows = await db
    .select({ p: adsMeasurementPlan, accountName: adsAccounts.name, customerId: adsAccounts.customerId, clientName: clients.name })
    .from(adsMeasurementPlan)
    .innerJoin(adsAccounts, eq(adsAccounts.id, adsMeasurementPlan.accountId))
    .leftJoin(clients, eq(clients.id, adsAccounts.clientId))
    .where(and(eq(adsMeasurementPlan.tenantId, tenantId), sql`(${adsMeasurementPlan.status} IN ('propuesta', 'aviso_borrador', 'aviso_enviado', 'en_paralelo') OR ${adsMeasurementPlan.updatedAt} > now() - interval '56 days')`))
    .orderBy(adsMeasurementPlan.week, adsMeasurementPlan.position, desc(adsMeasurementPlan.updatedAt))
    .limit(80);
  const out: PlanView[] = [];
  for (const { p, accountName, customerId, clientName } of rows) {
    let series: PlanView['series'] = [];
    if (p.status === 'en_paralelo' && (p.oldAction || p.newAction) && p.parallelFrom) {
      const since = ymd(new Date(new Date(`${p.parallelFrom}T00:00:00Z`).getTime() - 28 * 86_400_000));
      const get = async (res: string | null) =>
        res
          ? (
              await db
                .select({ day: adsDailyConversion.day, n: sql<string>`sum(coalesce(${adsDailyConversion.allConversions}, 0))` })
                .from(adsDailyConversion)
                .where(and(eq(adsDailyConversion.accountId, p.accountId), eq(adsDailyConversion.conversionAction, res), gte(adsDailyConversion.day, since)))
                .groupBy(adsDailyConversion.day)
            ).map((r) => ({ day: r.day, n: Number(r.n) }))
          : [];
      series = parallelSeries(await get(p.oldAction), await get(p.newAction));
    }
    const actions = (await db.select({ resourceName: adsConversionActions.resourceName, name: adsConversionActions.name }).from(adsConversionActions).where(eq(adsConversionActions.accountId, p.accountId)).limit(40)).map((a) => ({ resourceName: a.resourceName, name: a.name ?? a.resourceName }));
    out.push({ id: p.id, accountId: p.accountId, accountName: accountName ?? customerId, clientName, week: p.week, kind: p.kind, recipe: p.recipe, title: p.title, detail: p.detail, oneAction: p.oneAction, changesReport: p.changesReport, status: p.status, parallelUntil: p.parallelUntil, series, actions });
  }
  return { rows: out, standing: standingTasks() };
}
