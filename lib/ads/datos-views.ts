import 'server-only';

// Módulo Google Ads · lecturas de la pestaña «Datos» de una cuenta (29 nov 2026). Función interna: quien la llama ya
// comprobó el permiso (la página, con `requirePagePermission('view')`). Sin llamadas a Google y sin escribir nada: lee lo
// guardado, por tenant y cuenta, con el periodo acotado a 400 días (lib/ads/datos.ts). Las sumas se hacen en SQL (por día,
// por campaña, por día y acción, por hora); la cuota se lee a nivel campaña-día solo de las campañas de Búsqueda porque se
// pondera por las impresiones elegibles de cada fila (lib/ads/share.ts) y sumar cuotas en SQL la falsearía.
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCampaignStatusDaily, adsCampaigns, adsChangeEvents, adsConversionActions, adsDailyCampaign, adsDailyConversion, adsDailyCoverage, adsHourlyCampaign } from '@/lib/db/schema';
import { getAccount, getSyncState } from '@/lib/ads/store';
import { lecturaDe, type Lectura } from '@/lib/ads/dias-frescos';
import { calendarFor } from '@/lib/ads/diagnosis-store';
import { addDays, formatCustomerId, zonedParts } from '@/lib/ads/rules';
import type { ShareDayRow } from '@/lib/ads/share';
import { HOURLY_LAG_HOURS } from '@/lib/ads/findings';
import { maturePeriod, type MaturePeriod } from '@/lib/ads/periodo';
import {
  actionPivot,
  buildDays,
  campaignRows,
  compareTotals,
  DATOS_VIEWS,
  HOURLY_KEEP_DAYS,
  isYmd,
  hourlyDay,
  totalsOf,
  type ActionPivot,
  type CampaignRow,
  type DatosQuery,
  type DatosVista,
  type DayChange,
  type DayRow,
  type Delta,
  type HourlyState,
  type MetricKey,
  type Period,
  type Sums,
  type Totals
} from '@/lib/ads/datos';

/** Lo que se sabe siempre, haya o no días maduros en el periodo pedido. */
export type DatosBase = {
  accountId: string;
  accountName: string;
  customerIdLabel: string;
  currency: string | null;
  simulated: boolean;
  today: string;
  /** Regla de fechas (R2): lo pedido, lo que cuenta y los días que se dejan fuera por no estar maduros. */
  maturity: MaturePeriod;
  vista: DatosVista;
  campaigns: { nativeId: string; name: string; channel: string | null; removed: boolean }[];
  /** Campaña elegida (nativeId) o null = todas. */
  campaign: string | null;
  campaignName: string | null;
  /** La campaña pedida no existe en esta cuenta (se enseñan todas). */
  campaignUnknown: boolean;
  /** Observación operativa de un día: no sigue la regla de días maduros, también se lee con el periodo pendiente. */
  hourly: { day: string; minDay: string; state: HourlyState; daily: { cost: number; clicks: number; impressions: number } | null; /** Solo si el día es hoy: cuándo se leyó (la misma hora que «Aún no cuentan» en el Resumen). */ lectura: Lectura | null } | null;
};

export type DatosReady = DatosBase & {
  status: 'ready';
  /** El periodo maduro (`maturity.effective`): el de todas las cifras de abajo. */
  period: Period;
  days: DayRow[];
  totals: Totals;
  prevDays: DayRow[] | null;
  prevTotals: Totals | null;
  deltas: Record<MetricKey, Delta> | null;
  /** Si el calendario (festivos) y el historial de cambios se pudieron leer: si no, sus marcas «no se saben». */
  eventsKnown: boolean;
  changesKnown: boolean;
  byCampaign: CampaignRow[] | null;
  byAction: ActionPivot | null;
};

/** Aún no hay ningún día maduro en lo pedido (ver `maturity.readyOn`): sin intervalo y sin cifras, no ceros. */
export type DatosPending = DatosBase & {
  status: 'pending';
  period: null;
  days: DayRow[];
  totals: null;
  prevDays: null;
  prevTotals: null;
  deltas: null;
  /** No se han consultado. */
  eventsKnown: false;
  changesKnown: false;
  byCampaign: null;
  byAction: null;
};

export type DatosView = DatosReady | DatosPending;

const num = (v: unknown) => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
  return Number.isFinite(x) ? x : 0;
};
const share = (v: unknown) => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
  return Number.isFinite(x) ? x : null;
};

const SUMS = {
  cost: sql<string>`coalesce(sum(${adsDailyCampaign.cost}), 0)`,
  impressions: sql<string>`coalesce(sum(${adsDailyCampaign.impressions}), 0)`,
  clicks: sql<string>`coalesce(sum(${adsDailyCampaign.clicks}), 0)`,
  conversions: sql<string>`coalesce(sum(${adsDailyCampaign.conversions}), 0)`,
  convByConvDate: sql<string>`coalesce(sum(${adsDailyCampaign.conversionsByConvDate}), 0)`,
  allConversions: sql<string>`coalesce(sum(${adsDailyCampaign.allConversions}), 0)`,
  value: sql<string>`coalesce(sum(${adsDailyCampaign.conversionsValue}), 0)`
};
const toSums = (r: Record<keyof Sums, unknown>): Sums => ({ cost: num(r.cost), impressions: num(r.impressions), clicks: num(r.clicks), conversions: num(r.conversions), convByConvDate: num(r.convByConvDate), allConversions: num(r.allConversions), value: num(r.value) });

export async function datosView(tenantId: string, accountId: string, q: DatosQuery, now: Date = new Date()): Promise<DatosView | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const tz = acc.timeZone || 'Europe/Madrid';
  const today = zonedParts(now, tz).date;
  const maturity = maturePeriod(q, today, 14);
  const vista: DatosVista = (DATOS_VIEWS as readonly string[]).includes(q.vista ?? '') ? (q.vista as DatosVista) : 'dias';

  const camps = await db
    .select({ id: adsCampaigns.id, nativeId: adsCampaigns.nativeId, name: adsCampaigns.name, channelType: adsCampaigns.channelType, status: adsCampaigns.status })
    .from(adsCampaigns)
    .where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId)))
    .orderBy(asc(adsCampaigns.name));
  const wanted = typeof q.campana === 'string' && q.campana ? q.campana : null;
  const chosen = wanted ? (camps.find((c) => c.nativeId === wanted) ?? null) : null;
  const campFilter = chosen ? eq(adsDailyCampaign.campaignId, chosen.id) : undefined;
  const searchIds = camps.filter((c) => c.channelType === 'SEARCH' && (!chosen || c.id === chosen.id)).map((c) => c.id);
  const nativeOf = new Map(camps.map((c) => [c.id, c.nativeId]));
  const base = (from: string, to: string) => and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from), lte(adsDailyCampaign.day, to), campFilter);

  // Observación operativa de un día concreto: por defecto, el final de lo pedido (no el del periodo maduro).
  const loadHourly = async (): Promise<DatosBase['hourly']> => {
    const requestedTo = maturity.requested.to;
    const minDay = addDays(today, -HOURLY_KEEP_DAYS);
    const day = isYmd(q.dia) && q.dia >= minDay && q.dia <= today ? q.dia : requestedTo >= minDay ? requestedTo : addDays(today, -1);
    const hFilter = chosen ? eq(adsHourlyCampaign.campaignId, chosen.id) : undefined;
    const [rows, [first], [last], [daily], latido] = await Promise.all([
      db
        .select({
          hour: adsHourlyCampaign.hour,
          impressions: sql<string>`coalesce(sum(${adsHourlyCampaign.impressions}), 0)`,
          clicks: sql<string>`coalesce(sum(${adsHourlyCampaign.clicks}), 0)`,
          cost: sql<string>`coalesce(sum(${adsHourlyCampaign.cost}), 0)`,
          conversions: sql<string>`coalesce(sum(${adsHourlyCampaign.conversions}), 0)`
        })
        .from(adsHourlyCampaign)
        .where(and(eq(adsHourlyCampaign.tenantId, tenantId), eq(adsHourlyCampaign.accountId, accountId), eq(adsHourlyCampaign.day, day), hFilter))
        .groupBy(adsHourlyCampaign.hour),
      db
        .select({ day: sql<string | null>`min(${adsHourlyCampaign.day})::text` })
        .from(adsHourlyCampaign)
        .where(and(eq(adsHourlyCampaign.tenantId, tenantId), eq(adsHourlyCampaign.accountId, accountId))),
      db
        .select({ at: sql<string | null>`extract(epoch from max(${adsHourlyCampaign.syncedAt}) AT TIME ZONE 'UTC')::text` })
        .from(adsHourlyCampaign)
        .where(and(eq(adsHourlyCampaign.tenantId, tenantId), eq(adsHourlyCampaign.accountId, accountId), eq(adsHourlyCampaign.day, day))),
      db.select(SUMS).from(adsDailyCampaign).where(base(day, day)),
      day === today ? getSyncState(tenantId, accountId, 'latido') : null
    ]);
    // synced_at es «timestamp» sin zona guardado en UTC: se lee como segundos para no depender de la zona del proceso (revisor).
    const lastAt = last?.at ? new Date(Number(last.at) * 1000) : null;
    // La última descarga de ese día, en la hora de la cuenta. Si se hizo ya al día siguiente (no pasa: el latido solo pide
    // hoy), el día se da por completo.
    const lastSyncHour = lastAt ? (zonedParts(lastAt, tz).date > day ? 24 + HOURLY_LAG_HOURS : zonedParts(lastAt, tz).hour) : null;
    const state = hourlyDay(
      rows.map((r) => ({ hour: Number(r.hour), impressions: num(r.impressions), clicks: num(r.clicks), cost: num(r.cost), conversions: num(r.conversions) })),
      { day, today, lastSyncHour, lagHours: HOURLY_LAG_HOURS, firstHourlyDay: first?.day ?? null }
    );
    const ds = daily ? toSums(daily) : null;
    return { day, minDay, state, lectura: day === today ? lecturaDe(latido, now, tz, lastAt) : null, daily: ds && (ds.impressions > 0 || ds.cost > 0) ? { cost: ds.cost, clicks: ds.clicks, impressions: ds.impressions } : null };
  };

  const common: DatosBase = {
    accountId: acc.id,
    accountName: acc.name ?? formatCustomerId(acc.customerId),
    customerIdLabel: formatCustomerId(acc.customerId),
    currency: acc.currency,
    simulated: acc.simulated,
    today,
    maturity,
    vista,
    campaigns: camps.map((c) => ({ nativeId: c.nativeId, name: c.name ?? c.nativeId, channel: c.channelType, removed: c.status === 'REMOVED' })),
    campaign: chosen?.nativeId ?? null,
    campaignName: chosen ? (chosen.name ?? chosen.nativeId) : null,
    campaignUnknown: Boolean(wanted && !chosen),
    hourly: vista === 'horas' ? await loadHourly() : null
  };

  const period = maturity.effective;
  if (maturity.status === 'pending' || !period) {
    return {
      ...common,
      status: 'pending',
      period: null,
      days: [],
      totals: null,
      prevDays: null,
      prevTotals: null,
      deltas: null,
      eventsKnown: false,
      changesKnown: false,
      byCampaign: null,
      byAction: null
    };
  }
  const loadFrom = period.compare ? period.prevFrom : period.from;

  const [byDay, shareRaw, cov, events, changes, offDays] = await Promise.all([
    db.select({ day: adsDailyCampaign.day, ...SUMS }).from(adsDailyCampaign).where(base(loadFrom, period.to)).groupBy(adsDailyCampaign.day),
    searchIds.length
      ? db
          .select({
            campaignId: adsDailyCampaign.campaignId,
            day: adsDailyCampaign.day,
            impressions: adsDailyCampaign.impressions,
            is: sql<string | null>`${adsDailyCampaign.ext} ->> 'searchImpressionShare'`,
            budgetLost: sql<string | null>`${adsDailyCampaign.ext} ->> 'searchBudgetLostImpressionShare'`,
            rankLost: sql<string | null>`${adsDailyCampaign.ext} ->> 'searchRankLostImpressionShare'`
          })
          .from(adsDailyCampaign)
          .where(and(base(loadFrom, period.to), inArray(adsDailyCampaign.campaignId, searchIds)))
      : Promise.resolve([]),
    db
      .select({ day: adsDailyCoverage.day, complete: adsDailyCoverage.complete })
      .from(adsDailyCoverage)
      .where(and(eq(adsDailyCoverage.tenantId, tenantId), eq(adsDailyCoverage.accountId, accountId), gte(adsDailyCoverage.day, loadFrom), lte(adsDailyCoverage.day, period.to))),
    calendarFor(tenantId, acc, loadFrom, period.to).catch((e) => {
      console.error('[ads] datos · calendario:', e instanceof Error ? e.message : e);
      return null;
    }),
    db
      .select({ day: sql<string>`left(${adsChangeEvents.changeAtLocal}, 10)`, actor: adsChangeEvents.actorClass, n: sql<string>`count(*)` })
      .from(adsChangeEvents)
      .where(
        and(
          eq(adsChangeEvents.tenantId, tenantId),
          eq(adsChangeEvents.accountId, accountId),
          sql`left(${adsChangeEvents.changeAtLocal}, 10) >= ${loadFrom}`,
          sql`left(${adsChangeEvents.changeAtLocal}, 10) <= ${period.to}`,
          chosen ? or(eq(adsChangeEvents.campaignNativeId, chosen.nativeId), isNull(adsChangeEvents.campaignNativeId)) : undefined
        )
      )
      .groupBy(sql`left(${adsChangeEvents.changeAtLocal}, 10)`, adsChangeEvents.actorClass)
      .then((rows) => rows as { day: string; actor: string; n: string }[])
      .catch((e) => {
        console.error('[ads] datos · historial de cambios:', e instanceof Error ? e.message : e);
        return null;
      }),
    chosen
      ? db
          .select({ day: adsCampaignStatusDaily.day, status: adsCampaignStatusDaily.status })
          .from(adsCampaignStatusDaily)
          .where(and(eq(adsCampaignStatusDaily.tenantId, tenantId), eq(adsCampaignStatusDaily.campaignId, chosen.id), gte(adsCampaignStatusDaily.day, loadFrom), lte(adsCampaignStatusDaily.day, period.to)))
      : Promise.resolve([])
  ]);

  const sums = new Map(byDay.map((r) => [r.day, toSums(r)]));
  const shareRows: ShareDayRow[] = shareRaw.map((r) => ({ campaignNativeId: nativeOf.get(r.campaignId) ?? r.campaignId, day: r.day, impressions: num(r.impressions), is: share(r.is), budgetLost: share(r.budgetLost), rankLost: share(r.rankLost) }));
  const coverage = new Map(cov.map((c) => [c.day, c.complete]));
  const dayEvents = (events ?? []).map((e) => ({ day: e.day, endDay: e.endDay, kind: e.kind, title: e.title }));
  const dayChanges: DayChange[] = (changes ?? []).map((c) => ({ day: c.day, actor: c.actor, n: num(c.n) }));
  const OFF: Record<string, string> = { PAUSED: 'pausada', REMOVED: 'quitada' };
  const campaignOff = new Map(offDays.filter((s) => s.status && s.status !== 'ENABLED').map((s) => [s.day, OFF[s.status!] ?? 'no activa']));
  const build = (from: string, to: string) => buildDays({ from, to, today, sums, shareRows, coverage, events: dayEvents, changes: dayChanges, campaignOff });
  const days = build(period.from, period.to);
  const totals = totalsOf(days, shareRows, period.from, period.to);
  const prevDays = period.compare ? build(period.prevFrom, period.prevTo) : null;
  const prevTotals = prevDays ? totalsOf(prevDays, shareRows, period.prevFrom, period.prevTo) : null;

  let byCampaign: CampaignRow[] | null = null;
  if (vista === 'campanas') {
    const rows = await db
      .select({ campaignId: adsDailyCampaign.campaignId, ...SUMS })
      .from(adsDailyCampaign)
      .where(and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, period.from), lte(adsDailyCampaign.day, period.to)))
      .groupBy(adsDailyCampaign.campaignId);
    const campSums = new Map(rows.map((r) => [nativeOf.get(r.campaignId) ?? r.campaignId, toSums(r)]));
    // Sin filtro de campaña aquí: la tabla es justamente el reparto entre campañas. La cuota, de todas las de Búsqueda.
    const allSearch = camps.filter((c) => c.channelType === 'SEARCH').map((c) => c.id);
    const allShare = chosen
      ? allSearch.length
        ? (
            await db
              .select({ campaignId: adsDailyCampaign.campaignId, day: adsDailyCampaign.day, impressions: adsDailyCampaign.impressions, is: sql<string | null>`${adsDailyCampaign.ext} ->> 'searchImpressionShare'`, budgetLost: sql<string | null>`${adsDailyCampaign.ext} ->> 'searchBudgetLostImpressionShare'`, rankLost: sql<string | null>`${adsDailyCampaign.ext} ->> 'searchRankLostImpressionShare'` })
              .from(adsDailyCampaign)
              .where(and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, period.from), lte(adsDailyCampaign.day, period.to), inArray(adsDailyCampaign.campaignId, allSearch)))
          ).map((r) => ({ campaignNativeId: nativeOf.get(r.campaignId) ?? r.campaignId, day: r.day, impressions: num(r.impressions), is: share(r.is), budgetLost: share(r.budgetLost), rankLost: share(r.rankLost) }))
        : []
      : shareRows;
    const anyComplete = days.some((d) => d.status === 'completo');
    byCampaign = campaignRows(camps, campSums, allShare, period.from, period.to, anyComplete);
  }

  let byAction: ActionPivot | null = null;
  if (vista === 'conversiones') {
    const convFilter = chosen ? eq(adsDailyConversion.campaignId, chosen.id) : undefined;
    const [rows, acts] = await Promise.all([
      db
        .select({
          day: adsDailyConversion.day,
          action: adsDailyConversion.conversionAction,
          conversions: sql<string>`coalesce(sum(${adsDailyConversion.conversions}), 0)`,
          allConversions: sql<string>`coalesce(sum(${adsDailyConversion.allConversions}), 0)`,
          byConvDate: sql<string>`coalesce(sum(${adsDailyConversion.conversionsByConvDate}), 0)`
        })
        .from(adsDailyConversion)
        .where(and(eq(adsDailyConversion.tenantId, tenantId), eq(adsDailyConversion.accountId, accountId), gte(adsDailyConversion.day, period.from), lte(adsDailyConversion.day, period.to), convFilter))
        .groupBy(adsDailyConversion.day, adsDailyConversion.conversionAction),
      db
        .select({ resourceName: adsConversionActions.resourceName, name: adsConversionActions.name, type: adsConversionActions.type, category: adsConversionActions.category, primary: adsConversionActions.primaryForGoal, include: adsConversionActions.includeInConversions, status: adsConversionActions.status })
        .from(adsConversionActions)
        .where(and(eq(adsConversionActions.tenantId, tenantId), eq(adsConversionActions.accountId, accountId)))
    ]);
    byAction = actionPivot(
      days,
      rows.map((r) => ({ day: r.day, action: r.action, conversions: num(r.conversions), allConversions: num(r.allConversions), byConvDate: num(r.byConvDate) })),
      acts,
      today
    );
  }

  return {
    ...common,
    status: 'ready',
    period,
    days,
    totals,
    prevDays,
    prevTotals,
    deltas: prevTotals ? compareTotals(totals, prevTotals) : null,
    eventsKnown: events !== null,
    changesKnown: changes !== null,
    byCampaign,
    byAction
  };
}
