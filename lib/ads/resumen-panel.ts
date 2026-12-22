import 'server-only';
// Google Ads · Resumen de la cuenta · «panel de la cuenta» (4 dic 2026; docs/ads/REFERENCIA-PANEL-2026-12-04.md): la carga
// de datos de las tarjetas del panel. Función interna (no es una acción): la página ya comprobó el permiso «view».
//  - Sin consultas a Google, sin IA y sin escribir nada: solo lee lo que ya se descarga.
//  - Las lecturas van en paralelo y CADA UNA con su `.catch`: si una falla, su tarjeta dice «No se pudo cargar» y las
//    demás se pintan (decisión §3 del documento). El detalle del fallo va al registro, no a la pantalla.
//  - Todas las consultas filtran por `tenantId` y `accountId`.
//  - Ligera a propósito (revisor, 4 dic): la vista Estado se abre muchas veces al día. Palabras clave y dispositivos van con
//    UNA consulta agregada cada una (no con `perfView`, que lee todas las entidades y sus fotos), los nombres solo de las
//    palabras que se enseñan, el cursor de la descarga se lee una vez para las dos, y de la auditoría solo sus controles
//    (no `auditView`, que además lee ficha, ajustes, usuarios e historial). Lo único que se reutiliza entero es `whyData`,
//    porque la tarjeta de campañas y el mini «¿por qué?» deben decir lo mismo que la página «¿por qué?».
// El cálculo (top 5, repartos, cambios, ideas rápidas) vive en lib/ads/resumen-panel-rules.ts, puro y con pruebas.
import { and, desc, eq, gte, inArray, lte, max, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAuditData, adsCampaigns, adsChangeEvents, adsDailyKeyword, adsDailySegment, adsDetailEntity, adsLandingUrls, adsQualityDaily } from '@/lib/db/schema';
import { CONTROL_INFO, type AuditControl, type AuditResponse, type AuditStatus } from '@/lib/ads/audit-labels';
import { guionTop } from '@/lib/ads/audit-rules';
import { currentAudit, listItems } from '@/lib/ads/audit-store';
import { auditCounts } from '@/lib/ads/audit-views';
import { effectiveDetailSince } from '@/lib/ads/perf-rules';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { hasPeriod, maturePeriod, type PeriodQuery } from '@/lib/ads/periodo';
import { getAccount, getSyncState } from '@/lib/ads/store';
import { whyData } from '@/lib/ads/why-data';
import { DEVICE_LABEL, NETWORK_LABEL } from '@/lib/ads/why-dims';
import { topKeywords, type PanelAudit, type PanelCampaign, type PanelChangeGroup, type PanelKeyword, type PanelKeywords, type PanelLanding, type PanelPmax, type PanelQuality, type PanelRecommendations, type PanelSegments, type PanelRange, type PanelWhy, type ResumenPanelBase, type ResumenPanelData } from '@/lib/ads/resumen-panel-rules';

/**
 * Días de cada tarjeta:
 *  - estadísticas (palabras clave, dispositivos y redes, canales de Máximo rendimiento, ideas rápidas, campañas frente al
 *    periodo anterior y mini «¿por qué?»): todas el mismo periodo maduro (`maturePeriod`, sin los 2 últimos días). Sin
 *    selector de fechas, 30 días. Si lo pedido aún no tiene días maduros, no se consultan;
 *  - cambios en la cuenta: observación operativa, sin recortar. Los días pedidos en la hora de la cuenta o, sin selector,
 *    los últimos 30 días hasta ahora;
 *  - auditoría, nivel de calidad, páginas de destino y recomendaciones de Google: la última foto guardada; no dependen del
 *    periodo. Las cifras que llevan dentro esas fotos aún no siguen la regla (provisionales, pendiente de la fase 3).
 */
export const PANEL_DAYS = 30;

type Range = { from: string; to: string };
/** Cursor de la descarga de «métricas» (lo que usa Rendimiento para saber desde cuándo y hasta cuándo hay detalle). */
type DetailCursor = { detail?: { since?: string | null; segmentSince?: string | null; lastOk?: Record<string, string> }; backfillSince?: string | null };

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** Una lectura aislada: si falla, null y el detalle al registro (la tarjeta dirá «No se pudo cargar»). */
function safe<T>(what: string, p: Promise<T>): Promise<T | null> {
  return p.catch((e) => {
    console.error(`[ads] panel de la cuenta: ${what}:`, e instanceof Error ? e.message : e);
    return null;
  });
}

/** Suma por palabra clave en el periodo (una consulta) y el nombre solo de las que se enseñan (otra, pequeña). */
async function keywords(tenantId: string, accountId: string, r: Range, cursor: DetailCursor): Promise<PanelKeywords> {
  const lastOk = cursor.detail?.lastOk?.palabra ?? null;
  if (!cursor.detail?.since || !lastOk) {
    // Sin detalle todavía: ¿es que no ha llegado, o que la cuenta no tiene Búsqueda? (misma regla que Rendimiento).
    const camps = await db.select({ channel: adsCampaigns.channelType, status: adsCampaigns.status }).from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId)));
    const hasSearch = camps.some((c) => c.channel === 'SEARCH' && c.status !== 'REMOVED');
    return { state: hasSearch || !camps.length ? 'sin_descargar' : 'solo_pmax', rows: [], from: r.from, to: r.to, coverageFrom: null, lastDay: null };
  }
  const since = effectiveDetailSince(cursor) ?? cursor.detail.since;
  const agg = await db
    .select({ g: adsDailyKeyword.adGroupNativeId, e: adsDailyKeyword.criterionId, clicks: sql<string>`coalesce(sum(${adsDailyKeyword.clicks}), 0)`, cost: sql<string>`coalesce(sum(${adsDailyKeyword.cost}), 0)`, conversions: sql<string>`coalesce(sum(${adsDailyKeyword.conversions}), 0)` })
    .from(adsDailyKeyword)
    .where(and(eq(adsDailyKeyword.tenantId, tenantId), eq(adsDailyKeyword.accountId, accountId), gte(adsDailyKeyword.day, r.from), lte(adsDailyKeyword.day, r.to)))
    .groupBy(adsDailyKeyword.adGroupNativeId, adsDailyKeyword.criterionId);
  const rows: (PanelKeyword & { g: string; e: string })[] = agg.map((x) => {
    const cost = n(x.cost);
    const conversions = n(x.conversions);
    return { g: x.g, e: x.e, id: `${x.g}|${x.e}`, name: '', cost, clicks: n(x.clicks), conversions, cpl: conversions > 0 ? cost / conversions : null };
  });
  const shown = new Set(topKeywords(rows).items.map((t) => t.id));
  const wanted = rows.filter((x) => shown.has(x.id));
  const names = wanted.length
    ? new Map(
        (
          await db
            .select({ g: adsDetailEntity.adGroupNativeId, e: adsDetailEntity.entityId, name: adsDetailEntity.name })
            .from(adsDetailEntity)
            .where(and(eq(adsDetailEntity.tenantId, tenantId), eq(adsDetailEntity.accountId, accountId), eq(adsDetailEntity.level, 'palabra'), or(...wanted.map((x) => and(eq(adsDetailEntity.adGroupNativeId, x.g), eq(adsDetailEntity.entityId, x.e))))))
        ).map((x) => [`${x.g}|${x.e}`, x.name])
      )
    : new Map<string, string | null>();
  return {
    state: 'ok',
    from: r.from,
    to: r.to,
    coverageFrom: since > r.from ? since : null,
    lastDay: lastOk < r.to ? lastOk : null,
    rows: rows.map(({ g: _g, e, ...k }) => ({ ...k, name: shown.has(k.id) ? (names.get(k.id) ?? `Palabra ${e}`) : '' }))
  };
}

/** Gasto e impresiones por dispositivo y red en el periodo (una consulta), ya rotulados en español. */
async function segments(tenantId: string, accountId: string, r: Range, cursor: DetailCursor): Promise<PanelSegments> {
  const since = cursor.detail?.segmentSince ?? null;
  const last = cursor.detail?.lastOk?.segmento ?? null;
  if (!since || !last) return { state: 'sin_descargar', rows: [], coverageFrom: null, lastDay: null };
  const rows = await db
    .select({ device: adsDailySegment.device, network: adsDailySegment.network, impressions: sql<string>`coalesce(sum(${adsDailySegment.impressions}), 0)`, cost: sql<string>`coalesce(sum(${adsDailySegment.cost}), 0)` })
    .from(adsDailySegment)
    .where(and(eq(adsDailySegment.tenantId, tenantId), eq(adsDailySegment.accountId, accountId), gte(adsDailySegment.day, r.from), lte(adsDailySegment.day, r.to)))
    .groupBy(adsDailySegment.device, adsDailySegment.network);
  return {
    state: 'ok',
    coverageFrom: since > r.from ? since : null,
    lastDay: last < r.to ? last : null,
    // Ningún código de Google en crudo (tanda 2): lo que no tiene rótulo se suma en «Otros dispositivos» / «Otras redes».
    rows: rows.map((x) => ({ device: DEVICE_LABEL[x.device] ?? 'Otros dispositivos', network: NETWORK_LABEL[x.network] ?? 'Otras redes', cost: n(x.cost), impressions: n(x.impressions) }))
  };
}

/**
 * Canales de Máximo rendimiento: gasto, impresiones y conversiones por red de las campañas de ese tipo en el periodo (el
 * mismo detalle día × campaña × dispositivo × red de la tarjeta de arriba). La red viaja con su código de Google y su rótulo
 * (null si la herramienta no lo reconoce): la regla decide qué se afirma (lib/ads/resumen-panel-rules.ts, `pmaxChannels`).
 */
async function pmax(tenantId: string, accountId: string, r: Range, cursor: DetailCursor): Promise<PanelPmax> {
  const camps = await db
    .select({ nativeId: adsCampaigns.nativeId })
    .from(adsCampaigns)
    .where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId), eq(adsCampaigns.channelType, 'PERFORMANCE_MAX')));
  if (!camps.length) return { state: 'sin_pmax', campaigns: 0, rows: [], coverageFrom: null, lastDay: null };
  const since = cursor.detail?.segmentSince ?? null;
  const last = cursor.detail?.lastOk?.segmento ?? null;
  if (!since || !last) return { state: 'sin_descargar', campaigns: camps.length, rows: [], coverageFrom: null, lastDay: null };
  const rows = await db
    .select({ network: adsDailySegment.network, impressions: sql<string>`coalesce(sum(${adsDailySegment.impressions}), 0)`, cost: sql<string>`coalesce(sum(${adsDailySegment.cost}), 0)`, conversions: sql<string>`coalesce(sum(${adsDailySegment.conversions}), 0)` })
    .from(adsDailySegment)
    .where(
      and(
        eq(adsDailySegment.tenantId, tenantId),
        eq(adsDailySegment.accountId, accountId),
        inArray(
          adsDailySegment.campaignNativeId,
          camps.map((c) => c.nativeId)
        ),
        gte(adsDailySegment.day, r.from),
        lte(adsDailySegment.day, r.to)
      )
    )
    .groupBy(adsDailySegment.network);
  return {
    state: 'ok',
    campaigns: camps.length,
    coverageFrom: since > r.from ? since : null,
    lastDay: last < r.to ? last : null,
    rows: rows.map((x) => ({ network: x.network, label: NETWORK_LABEL[x.network] ?? null, cost: n(x.cost), impressions: n(x.impressions), conversions: n(x.conversions) }))
  };
}

async function why(tenantId: string, accountId: string, now: Date, periodQ?: PeriodQuery): Promise<PanelWhy | null> {
  const w = await whyData(tenantId, accountId, 'conversiones', PANEL_DAYS, now, periodQ);
  if (!w) return null;
  // Sin días maduros: sin campañas ni cadena (la tarjeta dice el motivo con su rótulo), nunca cifras de otro día.
  if (w.status === 'pending') return { periodLabel: w.periodLabel, gap: true, hasPrev: false, campaigns: [], chain: null, headline: null };
  const period = (m: { cost: number; conversions: number } | null | undefined) => (m ? { cost: m.cost, conversions: m.conversions } : null);
  const before = new Map((w.prev?.byCampaign ?? []).map((c) => [c.nativeId, c]));
  const after = new Map((w.cur.byCampaign ?? []).map((c) => [c.nativeId, c]));
  const campaigns: PanelCampaign[] = [...new Set([...after.keys(), ...before.keys()])].map((id) => ({ id, name: after.get(id)?.name ?? before.get(id)?.name ?? id, before: period(before.get(id)?.m), after: period(after.get(id)?.m) }));
  return {
    periodLabel: w.periodLabel,
    gap: w.gap,
    hasPrev: Boolean(w.prev),
    campaigns,
    chain: w.view ? w.view.chain.map((l) => ({ key: l.key, label: l.label, kind: l.kind, before: l.before, after: l.after, change: l.change, significant: l.significant, good: l.good })) : null,
    headline: w.view?.headline ?? null
  };
}

async function changes(tenantId: string, accountId: string, now: Date, r?: Range): Promise<PanelChangeGroup[]> {
  const since = new Date(now.getTime() - PANEL_DAYS * 86_400_000);
  // Con periodo elegido: los días del periodo en la hora de la cuenta (como marca los días la pestaña Datos).
  const inRange = r ? and(sql`left(${adsChangeEvents.changeAtLocal}, 10) >= ${r.from}`, sql`left(${adsChangeEvents.changeAtLocal}, 10) <= ${r.to}`) : gte(adsChangeEvents.changeAt, since);
  const rows = await db
    .select({ resourceType: adsChangeEvents.resourceType, operation: adsChangeEvents.operation, n: sql<string>`count(*)` })
    .from(adsChangeEvents)
    .where(and(eq(adsChangeEvents.tenantId, tenantId), eq(adsChangeEvents.accountId, accountId), inRange))
    .groupBy(adsChangeEvents.resourceType, adsChangeEvents.operation);
  return rows.map((r) => ({ resourceType: r.resourceType, operation: r.operation, n: n(r.n) }));
}

/** La auditoría vigente y sus controles (dos consultas). El recuento y «los 3 del guion» son las reglas de siempre. */
async function audit(tenantId: string, accountId: string): Promise<PanelAudit> {
  const current = await currentAudit(tenantId, accountId);
  if (!current) return { date: null, counts: auditCounts([]), top: [] };
  const items = await listItems(tenantId, current.id);
  // «regressedAt» solo cuenta si sigue mal (como en auditView).
  const top = guionTop(
    items.map((i) => ({ id: i.id, title: i.title, control: i.control, status: i.status as AuditStatus, needsConfirmation: i.needsConfirmation, exposure: i.exposure === null ? null : Number(i.exposure), regressedAt: i.regressedAt && i.status === 'mal' ? i.regressedAt : null, response: (i.response as AuditResponse | null) ?? null }))
  );
  return { date: current.createdAt.toISOString(), counts: auditCounts(items), top: top.map((i) => ({ id: i.id, label: CONTROL_INFO[i.control as AuditControl]?.label ?? i.control, title: i.title })) };
}

/**
 * Recomendaciones de Google: lo que la auditoría ya descargó (fuente «recomendaciones» de ads_audit_data, cada 7 días). Una
 * consulta de una fila, solo de esa fuente (no `auditDataRows`, que trae también términos, redes y negativas enteros). Si la
 * última descarga falló no se afirma nada, aunque quede guardado el dato anterior: no se sabe de cuándo es. El texto del
 * error no sale de aquí.
 */
async function recommendations(tenantId: string, accountId: string): Promise<PanelRecommendations> {
  const [row] = await db
    .select({ ok: adsAuditData.ok, syncedAt: adsAuditData.syncedAt, data: adsAuditData.data })
    .from(adsAuditData)
    .where(and(eq(adsAuditData.tenantId, tenantId), eq(adsAuditData.accountId, accountId), eq(adsAuditData.kind, 'recomendaciones')))
    .limit(1);
  if (!row) return { state: 'sin_descargar' };
  const at = row.syncedAt.toISOString();
  const data = (row.data ?? null) as { list?: unknown; score?: unknown } | null;
  if (!row.ok || !data || !Array.isArray(data.list)) return { state: 'no_comprobado', at };
  const byType = new Map<string, number>();
  for (const x of data.list as ({ type?: unknown } | null)[]) {
    const type = typeof x?.type === 'string' ? x.type : '';
    if (type) byType.set(type, (byType.get(type) ?? 0) + 1);
  }
  return { state: 'ok', at, score: typeof data.score === 'number' && Number.isFinite(data.score) ? data.score : null, types: [...byType].map(([type, k]) => ({ type, n: k })) };
}

/** La foto más reciente del nivel de calidad (un día), con sus tres componentes. */
async function quality(tenantId: string, accountId: string): Promise<PanelQuality> {
  const scope = and(eq(adsQualityDaily.tenantId, tenantId), eq(adsQualityDaily.accountId, accountId));
  const [last] = await db.select({ day: max(adsQualityDaily.day) }).from(adsQualityDaily).where(scope);
  if (!last?.day) return { day: null, rows: [] };
  const rows = await db
    .select({ qs: adsQualityDaily.qualityScore, impressions: adsQualityDaily.impressions30d, predictedCtr: adsQualityDaily.predictedCtr, creative: adsQualityDaily.creative, postClick: adsQualityDaily.postClick })
    .from(adsQualityDaily)
    .where(and(scope, eq(adsQualityDaily.day, last.day)));
  return { day: last.day, rows: rows.map((r) => ({ qs: r.qs, impressions: n(r.impressions), predictedCtr: r.predictedCtr, creative: r.creative, postClick: r.postClick })) };
}

/** Las URL con gasto que vigila la comprobación de páginas de destino (lib/ads/landing.ts), con su último resultado.
 *  D1 · R9 (solo vista, la BD no cambia): en tiendas no hay formulario que enseñar (no comprobable, 0 fallos, destino sin
 *  dato). Sin tipo y sin formulario visto antes, la ausencia y los fallos no cuentan como evidencia; un formulario visto
 *  ahora se respeta. Contactos, como siempre. Las páginas (caída, estado, fallos de carga) no cambian. */
async function landings(tenantId: string, accountId: string, accountType: 'contactos' | 'tienda' | null): Promise<PanelLanding[]> {
  const rows = await db
    .select({
      url: adsLandingUrls.url,
      cost7d: adsLandingUrls.cost7d,
      lastCheckAt: adsLandingUrls.lastCheckAt,
      lastCheckOk: adsLandingUrls.lastCheckOk,
      lastCheckStatus: adsLandingUrls.lastCheckStatus,
      consecutiveFailures: adsLandingUrls.consecutiveFailures,
      formStatus: adsLandingUrls.formStatus,
      formFailures: adsLandingUrls.formFailures,
      formSummary: adsLandingUrls.formSummary,
      formSeenAt: adsLandingUrls.formSeenAt
    })
    .from(adsLandingUrls)
    .where(and(eq(adsLandingUrls.tenantId, tenantId), eq(adsLandingUrls.accountId, accountId), sql`${adsLandingUrls.cost7d} > 0`))
    .orderBy(desc(adsLandingUrls.cost7d))
    .limit(200);
  return rows.map((r) => {
    const endpoint = (r.formSummary ?? {}).endpointOk;
    const page = { url: r.url, cost7d: n(r.cost7d), checkedAt: r.lastCheckAt?.toISOString() ?? null, ok: r.lastCheckOk, status: r.lastCheckStatus, failures: r.consecutiveFailures };
    if (accountType === 'tienda') return { ...page, formStatus: 'no_comprobable', formFailures: 0, endpointOk: null };
    if (accountType !== 'contactos' && !r.formSeenAt) {
      return { ...page, formStatus: r.formStatus === 'con_formulario' ? r.formStatus : 'no_comprobable', formFailures: 0, endpointOk: null };
    }
    return { ...page, formStatus: r.formStatus, formFailures: r.formFailures, endpointOk: typeof endpoint === 'boolean' ? endpoint : null };
  });
}

/**
 * Los datos de las tarjetas del panel de la cuenta. Cada pieza es null si su lectura falló. La cuenta ya viene validada por
 * la página (pertenece al tenant); aun así, todas las consultas llevan `tenantId`.
 */
export async function resumenPanel(tenantId: string, accountId: string, now: Date = new Date(), /** Selector de fechas: sin él, los 30 días de siempre. */ periodQ?: PeriodQuery): Promise<ResumenPanelData> {
  // Lo común a varias tarjetas, una sola vez: la cuenta (zona horaria y moneda) y el cursor de la descarga de detalle.
  const [acc, cur] = await Promise.all([
    safe('cuenta', getAccount(tenantId, accountId)),
    safe('cursor de la descarga', getSyncState(tenantId, accountId, 'metricas').then((s) => ({ cursor: (s?.cursor ?? {}) as DetailCursor })))
  ]);
  // Sin la cuenta no se sabe su zona horaria ni, por tanto, qué días están maduros: no se inventa (quien llama lo recoge).
  if (!acc) throw new Error('No se pudo leer la cuenta para cargar el panel.');
  const today = zonedParts(now, acc.timeZone || 'Europe/Madrid').date;
  const maturity = maturePeriod(periodQ, today, PANEL_DAYS);
  const { requested, query } = maturity;
  const effective = maturity.status === 'ready' ? maturity.effective : null;
  const range: Range | null = effective ? { from: effective.from, to: effective.to } : null;
  // Solo un periodo elegido cambia la ventana de los cambios; desactivar la comparación (`comparar=0` suelto) no.
  const changesPeriod: PanelRange | null = hasPeriod(periodQ) ? { key: requested.key, from: requested.from, to: requested.to, days: requested.days, q: query, mature: false } : null;
  // Sin cursor no se sabe qué cubre el detalle: esas tres tarjetas dicen «No se pudo cargar» en vez de afirmar a medias.
  const [kw, seg, px, w, ch, au, qs, lan, rec] = await Promise.all([
    safe('palabras clave', cur && range ? keywords(tenantId, accountId, range, cur.cursor) : Promise.resolve(null)),
    safe('dispositivos y redes', cur && range ? segments(tenantId, accountId, range, cur.cursor) : Promise.resolve(null)),
    safe('canales de Máximo rendimiento', cur && range ? pmax(tenantId, accountId, range, cur.cursor) : Promise.resolve(null)),
    safe('cambio por campaña y «¿por qué?»', why(tenantId, accountId, now, query)),
    safe('cambios en la cuenta', changes(tenantId, accountId, now, changesPeriod ? { from: changesPeriod.from, to: changesPeriod.to } : undefined)),
    safe('auditoría', audit(tenantId, accountId)),
    safe('nivel de calidad', quality(tenantId, accountId)),
    safe('páginas de destino', landings(tenantId, accountId, acc.accountType ?? null)),
    safe('recomendaciones de Google', recommendations(tenantId, accountId))
  ]);
  const base: ResumenPanelBase = { accountId, now: now.toISOString(), currency: acc.currency ?? null, maturity, changesPeriod, why: w, changes: ch, audit: au, quality: qs, landings: lan, recommendations: rec };
  if (!effective) return { ...base, status: 'pending', period: null, keywords: null, segments: null, pmax: null };
  const period: PanelRange = { key: effective.key, from: effective.from, to: effective.to, days: effective.days, q: query, mature: true };
  return { ...base, status: 'ready', period, keywords: kw, segments: seg, pmax: px };
}
