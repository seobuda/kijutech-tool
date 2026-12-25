import 'server-only';
// Módulo Google Ads · rediseño E7 (2 dic 2026; docs/ads/REDISENO-ADS.md §5 y §9): la mesa de trabajo «Rendimiento».
// Una tabla por nivel (campañas, grupos, palabras clave, anuncios) para los últimos 7, 14, 30 o 90 días maduros (R2 / D2:
// sin hoy ni los 2 últimos días cerrados, que aún reciben leads; la regla vive en `maturePeriod`, lib/ads/periodo.ts), con lo
// sumable del periodo y, aparte, lo no sumable (cuota, parte superior, primera posición, perdida por ranking y, en campañas,
// por presupuesto), siempre del mismo periodo efectivo: foto de Google con esos extremos exactos o, solo en campañas,
// agregación diaria. Sin ninguna de las dos, null. Solo lectura y sin llamadas a Google.
import { and, desc, eq, gte, inArray, lte, max, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsCampaigns, adsDailyAd, adsDailyAdGroup, adsDailyCampaign, adsDailyKeyword, adsDailySegment, adsDetailEntity, adsDetailWindow, adsQualityDaily, adsTermDaily, adsTerms } from '@/lib/db/schema';
import { segmentLabel } from '@/lib/ads/why-dims';
import { MOTIVE_INFO, type TermMotive } from '@/lib/ads/term-labels';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { datosHref, type Period } from '@/lib/ads/datos';
import { maturePeriod, withPeriod, type MaturePeriod, type PeriodQuery } from '@/lib/ads/periodo';
import { coveredDaysByAccount, latestGoal } from '@/lib/ads/findings-store';
import { bestShare } from '@/lib/ads/share';
import { getSyncState, latestShareSnapshots, shareDays } from '@/lib/ads/store';
import { effectiveDetailSince } from '@/lib/ads/perf-rules';
import { AD_TYPE_LABEL, addPerf, derivePerf, labelOf, MATCH_LABEL, shareNum, STATUS_LABEL, STRENGTH_LABEL, ZERO_PERF, type PerfLevel, type PerfSums } from '@/lib/ads/perf-rules';

export type PerfViewRow = { id: string } & Record<string, string | number | null>;
export type PerfView = {
  accountId: string;
  currency: string | null;
  target: number | null;
  level: PerfLevel;
  days: number;
  /** El periodo maduro que se mide, si la pantalla lo pidió con el selector de fechas (null: «últimos N días»). */
  period?: Period | null;
  /** R2 / D2: lo pedido y lo que cuenta de verdad. `perfView` lo da siempre; opcional solo por las vistas hechas a mano. */
  maturity?: MaturePeriod;
  /** Hoy en la zona de la cuenta. */
  today?: string;
  from: string;
  to: string;
  /** «ok»; «sin_descargar» (grupos, palabras y anuncios aún no se han descargado); «solo_pmax» (no hay Búsqueda). */
  state: 'ok' | 'sin_descargar' | 'solo_pmax';
  rows: PerfViewRow[];
  totals: PerfViewRow | null;
  /** Día de la foto de cuotas más reciente entre las usadas, todas con los extremos exactos from/to. null: no se ha usado
   *  ninguna foto (en campañas puede haber cuotas igualmente, agregadas de los días del periodo). */
  shareDay: string | null;
  /** Revisor E7: grupos, palabras y anuncios solo existen desde su primera descarga (30 días como mucho). Si el periodo pedido
   *  empieza antes, el primer día con datos; si el nivel se quedó atrás, su último día bueno. null = cubre el periodo. */
  coverageFrom: string | null;
  lastDay: string | null;
  /** Error de la última descarga de este nivel (con «sin_descargar»). */
  levelError: string | null;
  /** Con «sin_descargar»: este nivel bajó bien, pero la primera descarga quedó a medias porque fallaron estos otros. */
  blockedBy?: { level: PerfLevel; error: string }[];
  /** Día de la foto del nivel de calidad más reciente (palabras). */
  qsDay: string | null;
  /** Bloque 3: aviso propio del nivel (p. ej. «se muestran los 500 términos de más gasto de 2.300»). */
  note?: string | null;
  /** R2 / D2: días del periodo efectivo descargados por completo. De momento solo en campañas. Si `complete` es false, las
   *  cifras de las filas y `totals` son null (nunca una suma parcial); las cuotas conservan su propia evidencia. */
  coverage?: { complete: boolean; coveredDays: number; expectedDays: number };
};

/** R2 / D2: la cuenta existe, pero el periodo pedido aún no tiene ningún día maduro. Sin fechas efectivas ni cifras. */
export type PendingPerfView = {
  accountId: string;
  currency: string | null;
  level: PerfLevel;
  /** Hoy en la zona de la cuenta. */
  today: string;
  /** Distingue esta salida de `PerfView`, que nunca vale «pendiente». */
  state: 'pendiente';
  /** Lo pedido (`requested`, `query`) y el primer día en que habrá cifras (`readyOn`); `effective` es null. */
  maturity: MaturePeriod;
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const sums = (r: { impressions: unknown; clicks: unknown; cost: unknown; conversions: unknown; value: unknown }): PerfSums => ({ impressions: n(r.impressions), clicks: n(r.clicks), cost: n(r.cost), conversions: n(r.conversions), value: n(r.value) });
const sumCols = <T extends { impressions: unknown; clicks: unknown; cost: unknown; conversions: unknown; conversionsValue: unknown }>(t: T) => ({
  impressions: sql<string>`coalesce(sum(${t.impressions}), 0)`,
  clicks: sql<string>`coalesce(sum(${t.clicks}), 0)`,
  cost: sql<string>`coalesce(sum(${t.cost}), 0)`,
  conversions: sql<string>`coalesce(sum(${t.conversions}), 0)`,
  value: sql<string>`coalesce(sum(${t.conversionsValue}), 0)`
});
const metricsOf = (s: PerfSums) => {
  const d = derivePerf(s);
  return { impressions: d.impressions, clicks: d.clicks, ctr: d.ctr, cpc: d.cpc, cost: d.cost, conversions: d.conversions, convRate: d.convRate, cpl: d.cpl };
};
/** Las mismas columnas que `metricsOf`, sin dato: el periodo tiene días sin descargar. */
const NO_METRICS: Record<keyof ReturnType<typeof metricsOf>, null> = { impressions: null, clicks: null, ctr: null, cpc: null, cost: null, conversions: null, convRate: null, cpl: null };

/** Cobertura del periodo, comprobada día a día para esta cuenta y este tenant. */
async function periodCoverage(tenantId: string, accountId: string, from: string, to: string): Promise<NonNullable<PerfView['coverage']>> {
  const covered = (await coveredDaysByAccount([accountId], from, to, tenantId)).get(accountId);
  let expectedDays = 0;
  let coveredDays = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    expectedDays += 1;
    if (covered?.has(day)) coveredDays += 1;
  }
  return { complete: expectedDays > 0 && coveredDays === expectedDays, coveredDays, expectedDays };
}

/** Términos de búsqueda: los de más gasto del periodo (una cuenta grande tiene miles). */
export const TERM_ROWS = 500;

/**
 * La tabla de un nivel con cifras maduras (R2 / D2). null: la cuenta no existe en este tenant. `PendingPerfView`: existe,
 * pero el periodo elegido aún no incluye días maduros. Sin `period`, los últimos `days` días siempre tienen días maduros,
 * así que quien llama así no tiene que tratar el caso pendiente.
 */
export function perfView(tenantId: string, accountId: string, q: { level: PerfLevel; days: number; period?: undefined }, now?: Date): Promise<PerfView | null>;
export function perfView(tenantId: string, accountId: string, q: { level: PerfLevel; days: number; period?: PeriodQuery }, now?: Date): Promise<PerfView | PendingPerfView | null>;
export async function perfView(tenantId: string, accountId: string, q: { level: PerfLevel; days: number; /** Selector de fechas (4 dic 2026): manda sobre `days`. */ period?: PeriodQuery }, now: Date = new Date()): Promise<PerfView | PendingPerfView | null> {
  const [acc] = await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.id, accountId)));
  if (!acc) return null;
  const today = zonedParts(now, acc.timeZone ?? 'Europe/Madrid').date;
  const maturity = maturePeriod(q.period, today, q.days);
  // Sin días maduros se sale aquí: ni métricas, ni cuotas, ni detalles, ni fechas inventadas.
  if (!maturity.effective) return { accountId, currency: acc.currency, level: q.level, today, state: 'pendiente', maturity };
  const { from, to, days } = maturity.effective;
  const period: Period | null = q.period ? maturity.effective : null;
  const goal = acc.clientId ? await latestGoal(tenantId, acc.clientId) : null;
  const target = goal?.cplMax ? Number(goal.cplMax) : null;
  const camps = await db.select({ id: adsCampaigns.id, nativeId: adsCampaigns.nativeId, name: adsCampaigns.name, channel: adsCampaigns.channelType, status: adsCampaigns.status }).from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId)));
  const campName = new Map(camps.map((c) => [c.nativeId, c.name ?? c.nativeId]));
  const base = { accountId, currency: acc.currency, target, level: q.level, days, period, maturity, today, from, to, coverageFrom: null, lastDay: null, levelError: null, qsDay: null };
  const totalsOf = (rows: { s: PerfSums }[]) => (rows.length ? ({ id: 'total', ...metricsOf(rows.reduce((t, r) => addPerf(t, r.s), ZERO_PERF)) } as PerfViewRow) : null);

  if (q.level === 'campanas') {
    const coverage = await periodCoverage(tenantId, accountId, from, to);
    const rows = await db
      .select({ campaignId: adsDailyCampaign.campaignId, ...sumCols(adsDailyCampaign) })
      .from(adsDailyCampaign)
      .where(and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, accountId), gte(adsDailyCampaign.day, from), lte(adsDailyCampaign.day, to)))
      .groupBy(adsDailyCampaign.campaignId);
    // Cuotas del periodo efectivo from/to: la foto de Google (solo existe de 7 y 30 días) si sus extremos son exactamente esos;
    // si no, la agregación diaria del periodo, ponderada por impresiones elegibles y con cobertura suficiente (`bestShare`).
    // Sin cuota válida queda null, nunca 0 ni la foto de otras fechas.
    const photoDays: 7 | 30 | null = days === 7 ? 7 : days === 30 ? 30 : null;
    const [snapshots, dailyShares] = await Promise.all([
      photoDays ? latestShareSnapshots(tenantId, accountId, photoDays, { from, to }) : null,
      shareDays(tenantId, accountId, from, to)
    ]);
    const dailyBy = new Map<string, typeof dailyShares>();
    for (const d of dailyShares) {
      const own = dailyBy.get(d.campaignNativeId);
      if (own) own.push(d);
      else dailyBy.set(d.campaignNativeId, [d]);
    }
    const shareBy = new Map(camps.map((c) => [c.nativeId, bestShare(snapshots?.get(c.nativeId) ?? null, dailyBy.get(c.nativeId) ?? [], from, to)]));
    const byId = new Map(camps.map((c) => [c.id, c]));
    // Con cobertura completa, las campañas con actividad. Con huecos no se sabe cuáles la tuvieron: se listan todas las
    // inventariadas, sin cifras.
    const entries: { c: (typeof camps)[number]; s: PerfSums | null }[] = coverage.complete
      ? rows.flatMap((r) => {
          const c = byId.get(r.campaignId);
          const s = sums(r);
          return c && (s.impressions !== 0 || s.cost !== 0) ? [{ c, s }] : [];
        })
      : camps.map((c) => ({ c, s: null }));
    const list = entries.map(({ c, s }) => {
      const sh = shareBy.get(c.nativeId);
      const row: PerfViewRow = {
        id: c.nativeId,
        channel: c.channel,
        name: c.name ?? c.nativeId,
        href: withPeriod(datosHref(accountId, { campaign: c.nativeId }), maturity.query),
        sub: [labelOf(STATUS_LABEL, c.status), c.channel === 'SEARCH' ? 'Búsqueda' : c.channel === 'PERFORMANCE_MAX' ? 'Máximo rendimiento' : c.channel].filter(Boolean).join(' · '),
        ...(s ? metricsOf(s) : NO_METRICS),
        is: shareNum(sh?.is),
        top: shareNum(sh?.top),
        absTop: shareNum(sh?.absTop),
        rankLost: shareNum(sh?.rankLost),
        budgetLost: shareNum(sh?.budgetLost)
      };
      return { row };
    });
    // Periodo cubierto y sin actividad: cero real. Con huecos: null.
    const totals: PerfViewRow | null = coverage.complete
      ? { id: 'total', ...metricsOf(entries.reduce<PerfSums>((t, { s }) => (s ? addPerf(t, s) : t), ZERO_PERF)) }
      : null;
    // Solo se anuncia foto si alguna campaña visible la usa; con todas agregadas por días, shareDay es null.
    const photoDay = list.reduce<string | null>((latest, { row }) => {
      const day = shareBy.get(row.id)?.source === 'google' ? snapshots?.get(row.id)?.snapshotDay : null;
      return day && (!latest || day > latest) ? day : latest;
    }, null);
    return { ...base, state: 'ok', rows: list.map((x) => x.row), totals, shareDay: photoDay, coverage };
  }

  // Bloque 3 (3 dic): términos de búsqueda (lo que descarga Términos, por término normalizado) y dispositivos y redes.
  if (q.level === 'terminos') {
    const rows = await db
      .select({ k: adsTermDaily.termNorm, term: max(adsTermDaily.term), ...sumCols({ impressions: adsTermDaily.impressions, clicks: adsTermDaily.clicks, cost: adsTermDaily.cost, conversions: adsTermDaily.conversions, conversionsValue: sql`0` }) })
      .from(adsTermDaily)
      .where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), gte(adsTermDaily.day, from), lte(adsTermDaily.day, to)))
      .groupBy(adsTermDaily.termNorm)
      .orderBy(desc(sql`sum(${adsTermDaily.cost})`))
      .limit(TERM_ROWS);
    if (!rows.length) {
      const [any] = await db.select({ d: max(adsTermDaily.day) }).from(adsTermDaily).where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId)));
      return { ...base, state: any?.d ? 'ok' : 'sin_descargar', rows: [], totals: null, shareDay: null };
    }
    const info = new Map((await db.select({ k: adsTerms.termNorm, motive: adsTerms.motive, excluded: adsTerms.excluded, protected: adsTerms.protected }).from(adsTerms).where(and(eq(adsTerms.tenantId, tenantId), eq(adsTerms.accountId, accountId), inArray(adsTerms.termNorm, rows.map((r) => r.k))))).map((x) => [x.k, x]));
    // Revisor (bloque 3): los totales, de TODOS los términos del periodo (no solo de los 500 que se enseñan), y la cobertura
    // de lo descargado (Términos se descarga por lotes semanales).
    const termWhere = and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId), gte(adsTermDaily.day, from), lte(adsTermDaily.day, to));
    const [all] = await db.select({ n: sql<string>`count(distinct ${adsTermDaily.termNorm})`, ...sumCols({ impressions: adsTermDaily.impressions, clicks: adsTermDaily.clicks, cost: adsTermDaily.cost, conversions: adsTermDaily.conversions, conversionsValue: sql`0` }) }).from(adsTermDaily).where(termWhere);
    const [span] = await db.select({ first: sql<string | null>`min(${adsTermDaily.day})`, last: sql<string | null>`max(${adsTermDaily.day})` }).from(adsTermDaily).where(and(eq(adsTermDaily.tenantId, tenantId), eq(adsTermDaily.accountId, accountId)));
    const total = Number(all?.n ?? 0);
    const list = rows.map((r) => {
      const t = info.get(r.k);
      const motive = t?.motive && t.motive in MOTIVE_INFO ? MOTIVE_INFO[t.motive as TermMotive].label : null;
      return { s: sums(r), row: { id: r.k, excluded:Number(!!t?.excluded), protected:Number(!!t?.protected), negativeCandidate:Number(!!motive), name: r.term ?? r.k, sub: [t?.excluded ? 'ya negativizado' : null, t?.protected ? 'protegido' : null, motive ? `posible negativa: ${motive}` : null].filter(Boolean).join(' · '), ...metricsOf(sums(r)) } as PerfViewRow };
    });
    return {
      ...base,
      coverageFrom: span?.first && span.first > from ? span.first : null,
      // Términos llega por lotes semanales: sin «faltan días» (el texto de la página habla de la pasada de mediodía).
      note: total > rows.length ? `Se enseñan los ${rows.length} términos de más gasto de ${total}; los totales son de todos.` : null,
      state: 'ok',
      rows: list.map((x) => x.row),
      totals: all ? ({ id: 'total', ...metricsOf(sums(all)) } as PerfViewRow) : totalsOf(list),
      shareDay: null
    };
  }
  if (q.level === 'dispositivos') {
    const rows = await db
      .select({ device: adsDailySegment.device, network: adsDailySegment.network, ...sumCols(adsDailySegment) })
      .from(adsDailySegment)
      .where(and(eq(adsDailySegment.tenantId, tenantId), eq(adsDailySegment.accountId, accountId), gte(adsDailySegment.day, from), lte(adsDailySegment.day, to)))
      .groupBy(adsDailySegment.device, adsDailySegment.network);
    const c = ((await getSyncState(tenantId, accountId, 'metricas'))?.cursor ?? {}) as { detail?: { segmentSince?: string | null; lastOk?: { segmento?: string }; errors?: Record<string, string> } };
    const segSince = c.detail?.segmentSince ?? null;
    const segLast = c.detail?.lastOk?.segmento ?? null;
    if (!segSince || !segLast) return { ...base, state: 'sin_descargar', rows: [], totals: null, shareDay: null, levelError: c.detail?.errors?.segmento ?? null };
    const list = rows.map((r) => ({ s: sums(r), row: { id: `${r.device}|${r.network}`, name: segmentLabel(r.device, r.network), sub: '', ...metricsOf(sums(r)) } as PerfViewRow }));
    return { ...base, coverageFrom: segSince > from ? segSince : null, lastDay: segLast < to ? segLast : null, state: 'ok', rows: list.map((x) => x.row), totals: totalsOf(list), shareDay: null };
  }

  // Grupos, palabras y anuncios: solo existen si la descarga de detalle ya ha corrido (cursor de «métricas»).
  const cursor = ((await getSyncState(tenantId, accountId, 'metricas'))?.cursor ?? {}) as { detail?: { since?: string | null; lastOk?: Record<string, string>; errors?: Record<string, string> }; backfillSince?: string | null; backfill?: { ok?: boolean; errors?: Record<string, string> } };
  const hasSearch = camps.some((c) => c.channel === 'SEARCH' && c.status !== 'REMOVED');
  const level = q.level === 'grupos' ? 'grupo' : q.level === 'palabras' ? 'palabra' : 'anuncio';
  // Revisor E7: cada nivel tiene su último día bueno (si palabras falló y grupos no, palabras dice «sin descargar», no «vacío»).
  const lastOk = cursor.detail?.lastOk?.[level] ?? null;
  if (!cursor.detail?.since || !lastOk) {
    const errors = cursor.detail?.errors ?? {};
    const blockedBy = lastOk ? ([['grupo', 'grupos'], ['palabra', 'palabras'], ['anuncio', 'anuncios']] as const).flatMap(([k, other]) => (k !== level && errors[k] ? [{ level: other, error: errors[k] }] : [])) : [];
    return { ...base, state: hasSearch || !camps.length ? 'sin_descargar' : 'solo_pmax', rows: [], totals: null, shareDay: null, levelError: errors[level] ?? null, ...(blockedBy.length ? { blockedBy } : {}) };
  }
  // Bloque 2 (3 dic): si el nivel se quedó atrás, también el motivo (el error de su última descarga).
  // Bloque 3: desde lo primero de la pasada diaria o del relleno de 90 días.
  const since = effectiveDetailSince(cursor) ?? cursor.detail.since;
  const backfillNote = cursor.backfill && cursor.backfill.ok === false ? `El último intento de descargar los 90 días falló (${Object.entries(cursor.backfill.errors ?? {}).map(([k, v]) => `${k}: ${v}`).join('; ').slice(0, 200)}); puedes volver a pedirlo.` : null;
  const coverage = { note: since > from ? backfillNote : null, coverageFrom: since > from ? since : null, lastDay: lastOk < to ? lastOk : null, levelError: lastOk < to ? (cursor.detail.errors?.[level] ?? null) : null };
  const ents = await db.select().from(adsDetailEntity).where(and(eq(adsDetailEntity.tenantId, tenantId), eq(adsDetailEntity.accountId, accountId), eq(adsDetailEntity.level, level)));
  const ent = new Map(ents.map((e) => [`${e.adGroupNativeId}|${e.entityId}`, e]));
  const groupName = new Map((await db.select({ g: adsDetailEntity.adGroupNativeId, name: adsDetailEntity.name }).from(adsDetailEntity).where(and(eq(adsDetailEntity.tenantId, tenantId), eq(adsDetailEntity.accountId, accountId), eq(adsDetailEntity.level, 'grupo')))).map((x) => [x.g, x.name]));
  let shareDay: string | null = null;
  const windowBy = new Map<string, typeof adsDetailWindow.$inferSelect>();
  if (level !== 'anuncio') {
    // Cuotas del periodo efectivo from/to: solo la foto de Google con esos extremos exactos. Aquí no hay agregación diaria de
    // reserva porque no se guardan denominadores diarios de grupos ni palabras: sin foto exacta, las cuotas quedan null.
    const exactWindow = and(eq(adsDetailWindow.tenantId, tenantId), eq(adsDetailWindow.accountId, accountId), eq(adsDetailWindow.level, level), eq(adsDetailWindow.windowDays, days), eq(adsDetailWindow.windowFrom, from), eq(adsDetailWindow.windowTo, to));
    const [snap] = await db.select({ day: max(adsDetailWindow.snapshotDay) }).from(adsDetailWindow).where(exactWindow);
    if (snap?.day) {
      const photoRows = await db.select().from(adsDetailWindow).where(and(exactWindow, eq(adsDetailWindow.snapshotDay, snap.day)));
      for (const w of photoRows) windowBy.set(`${w.adGroupNativeId}|${w.entityId}`, w);
      // Una foto sin ninguna cuota no se anuncia.
      if (photoRows.some((w) => [w.impressionShare, w.topShare, w.absTopShare, w.rankLost].some((v) => v != null))) shareDay = snap.day;
    }
  }
  const shareCols = (k: string) => {
    const w = windowBy.get(k);
    return { is: shareNum(w?.impressionShare), top: shareNum(w?.topShare), absTop: shareNum(w?.absTopShare), rankLost: shareNum(w?.rankLost) };
  };

  type Agg = { campaignNativeId: string; adGroupNativeId: string; entityId: string; s: PerfSums };
  let agg: Agg[];
  if (level === 'grupo') {
    const rows = await db
      .select({ c: adsDailyAdGroup.campaignNativeId, g: adsDailyAdGroup.adGroupNativeId, ...sumCols(adsDailyAdGroup) })
      .from(adsDailyAdGroup)
      .where(and(eq(adsDailyAdGroup.tenantId, tenantId), eq(adsDailyAdGroup.accountId, accountId), gte(adsDailyAdGroup.day, from), lte(adsDailyAdGroup.day, to)))
      .groupBy(adsDailyAdGroup.campaignNativeId, adsDailyAdGroup.adGroupNativeId);
    agg = rows.map((r) => ({ campaignNativeId: r.c, adGroupNativeId: r.g, entityId: '', s: sums(r) }));
  } else if (level === 'palabra') {
    const rows = await db
      .select({ c: adsDailyKeyword.campaignNativeId, g: adsDailyKeyword.adGroupNativeId, e: adsDailyKeyword.criterionId, ...sumCols(adsDailyKeyword) })
      .from(adsDailyKeyword)
      .where(and(eq(adsDailyKeyword.tenantId, tenantId), eq(adsDailyKeyword.accountId, accountId), gte(adsDailyKeyword.day, from), lte(adsDailyKeyword.day, to)))
      .groupBy(adsDailyKeyword.campaignNativeId, adsDailyKeyword.adGroupNativeId, adsDailyKeyword.criterionId);
    agg = rows.map((r) => ({ campaignNativeId: r.c, adGroupNativeId: r.g, entityId: r.e, s: sums(r) }));
  } else {
    const rows = await db
      .select({ c: adsDailyAd.campaignNativeId, g: adsDailyAd.adGroupNativeId, e: adsDailyAd.adId, ...sumCols(adsDailyAd) })
      .from(adsDailyAd)
      .where(and(eq(adsDailyAd.tenantId, tenantId), eq(adsDailyAd.accountId, accountId), gte(adsDailyAd.day, from), lte(adsDailyAd.day, to)))
      .groupBy(adsDailyAd.campaignNativeId, adsDailyAd.adGroupNativeId, adsDailyAd.adId);
    agg = rows.map((r) => ({ campaignNativeId: r.c, adGroupNativeId: r.g, entityId: r.e, s: sums(r) }));
  }

  // Nivel de calidad: la foto más reciente DE CADA palabra (revisor E7: una palabra sin impresiones el último día conserva la
  // suya), de los últimos 60 días; la pantalla dice de qué día es la más reciente.
  const qs = new Map<string, number | null>();
  let qsDay: string | null = null;
  if (level === 'palabra') {
    const rows = await db
      .selectDistinctOn([adsQualityDaily.adGroupNativeId, adsQualityDaily.criterionId], { g: adsQualityDaily.adGroupNativeId, e: adsQualityDaily.criterionId, qs: adsQualityDaily.qualityScore, day: adsQualityDaily.day })
      .from(adsQualityDaily)
      .where(and(eq(adsQualityDaily.tenantId, tenantId), eq(adsQualityDaily.accountId, accountId), gte(adsQualityDaily.day, addDays(today, -60))))
      .orderBy(adsQualityDaily.adGroupNativeId, adsQualityDaily.criterionId, desc(adsQualityDaily.day));
    for (const r of rows) {
      qs.set(`${r.g}|${r.e}`, r.qs);
      if (!qsDay || r.day > qsDay) qsDay = r.day;
    }
  }

  const list = agg.map((a) => {
    const k = `${a.adGroupNativeId}|${a.entityId}`;
    const e = ent.get(k);
    const where = [campName.get(a.campaignNativeId) ?? a.campaignNativeId, level !== 'grupo' ? (groupName.get(a.adGroupNativeId) ?? a.adGroupNativeId) : null].filter(Boolean).join(' › ');
    const row: PerfViewRow = {
      id: k,
      campaignId: a.campaignNativeId,
      name: (level === 'grupo' ? e?.name : level === 'palabra' ? e?.name : (e?.name ?? `Anuncio ${a.entityId}`)) ?? (level === 'grupo' ? `Grupo ${a.adGroupNativeId}` : a.entityId),
      sub: [where, labelOf(STATUS_LABEL, e?.status)].filter(Boolean).join(' · '),
      ...metricsOf(a.s)
    };
    if (level !== 'anuncio') Object.assign(row, shareCols(k));
    if (level === 'palabra') Object.assign(row, { match: labelOf(MATCH_LABEL, e?.matchType), qs: qs.get(k) ?? null });
    if (level === 'anuncio') Object.assign(row, { strength: labelOf(STRENGTH_LABEL, e?.adStrength), adType: labelOf(AD_TYPE_LABEL, e?.adType), url: e?.finalUrl ?? null });
    return { s: a.s, row };
  });
  return { ...base, ...coverage, qsDay, state: 'ok', rows: list.map((x) => x.row), totals: totalsOf(list), shareDay };
}
