// Módulo Google Ads · rediseño E6 (2 dic 2026; docs/ads/REDISENO-ADS.md §9 «Datos nuevos»): consultas GAQL del rendimiento
// por grupo de anuncios, palabra clave y anuncio, y su traducción (puro).
//
// - Una consulta por nivel y día, solo filas con impresiones (lo que no sale es 0).
// - Lo no sumable (cuota, parte superior, primera posición, perdida por ranking) se pide para la ventana entera, sin
//   segmentar por día, como la cuota por campaña (`campaign_share_window`): Google agrega y da la misma cifra que su interfaz.
//   La perdida por presupuesto solo existe por campaña.
// - Aisladas: escritas desde la documentación de la v26 [verificar con la sonda]. Si Google rechaza una, solo falta ese nivel
//   y se anota; nunca tumba la descarga diaria. Solo lectura.
import { fromMicros, num } from '@/lib/ads/rules';
import { detailq, type AdsQuery, type ApiRow } from '@/lib/ads/queries';

const assertYmd = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`Fecha no válida para GAQL: ${v}`);
  return v;
};
const between = (from: string, to: string) => `segments.date BETWEEN '${assertYmd(from)}' AND '${assertYmd(to)}'`;
const METRICS = 'metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value';
const WINDOW_SHARES = 'metrics.impressions, metrics.clicks, metrics.search_impression_share, metrics.search_top_impression_share, metrics.search_absolute_top_impression_share, metrics.search_rank_lost_impression_share';

export const DQX = {
  /** Grupos de anuncios por día, con su nombre y estado. */
  adGroupDaily: (from: string, to: string): AdsQuery =>
    detailq(
      'detail_ad_group_daily',
      `SELECT campaign.id, ad_group.id, ad_group.name, ad_group.status, segments.date, ${METRICS}
       FROM ad_group WHERE ${between(from, to)} AND metrics.impressions > 0`,
      { from, to }
    ),
  /** Palabras clave por día, con su texto, concordancia y estado. */
  keywordDaily: (from: string, to: string): AdsQuery =>
    detailq(
      'detail_keyword_daily',
      `SELECT campaign.id, ad_group.id, ad_group_criterion.criterion_id, ad_group_criterion.keyword.text,
       ad_group_criterion.keyword.match_type, ad_group_criterion.status, segments.date, ${METRICS}
       FROM keyword_view WHERE ${between(from, to)} AND metrics.impressions > 0`,
      { from, to }
    ),
  /** Anuncios por día, con tipo, estado, eficacia, URL final y el primer título (para reconocerlo). */
  adDaily: (from: string, to: string): AdsQuery =>
    detailq(
      'detail_ad_daily',
      `SELECT campaign.id, ad_group.id, ad_group_ad.ad.id, ad_group_ad.ad.type, ad_group_ad.status, ad_group_ad.ad_strength,
       ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, segments.date, ${METRICS}
       FROM ad_group_ad WHERE ${between(from, to)} AND metrics.impressions > 0`,
      { from, to }
    ),
  /** Bloque 3 (3 dic): campaña × dispositivo × red por día (todas las campañas), para el «¿por qué?» por dispositivo y red. */
  segmentDaily: (from: string, to: string): AdsQuery =>
    detailq(
      'detail_segment_daily',
      `SELECT campaign.id, segments.device, segments.ad_network_type, segments.date, ${METRICS}
       FROM campaign WHERE ${between(from, to)} AND metrics.impressions > 0`,
      { from, to }
    ),
  /**
   * Competidores (informe de subastas), 4 dic 2026: SOLO PARA LA SONDA. La investigación de noviembre
   * (docs/ads/INVESTIGACION-GOOGLE-ADS.md §9.2) concluyó que estos campos existen en la v26 pero «no están disponibles
   * públicamente». Enric pidió los competidores: antes de descartarlo o de construir nada, que lo diga Google con la
   * cuenta real. Nada la usa en la descarga diaria; si la sonda la acepta, se diseña su tabla y su tarjeta.
   */
  auctionInsights: (from: string, to: string): AdsQuery =>
    detailq(
      'detail_auction_insights',
      `SELECT campaign.id, segments.auction_insight_domain, metrics.auction_insight_search_impression_share,
              metrics.auction_insight_search_overlap_rate, metrics.auction_insight_search_position_above_rate,
              metrics.auction_insight_search_top_impression_percentage,
              metrics.auction_insight_search_absolute_top_impression_percentage, metrics.auction_insight_search_outranking_share
       FROM campaign WHERE ${between(from, to)} AND campaign.advertising_channel_type = 'SEARCH'`,
      { from, to }
    ),
  /** Lo no sumable de la ventana, por grupo (solo Búsqueda). */
  adGroupWindow: (from: string, to: string, windowDays: 7 | 30): AdsQuery =>
    detailq(
      'detail_ad_group_window',
      `SELECT campaign.id, ad_group.id, ${WINDOW_SHARES}
       FROM ad_group WHERE ${between(from, to)} AND campaign.advertising_channel_type = 'SEARCH' AND metrics.impressions > 0`,
      { from, to, windowDays }
    ),
  /** Lo no sumable de la ventana, por palabra clave. */
  keywordWindow: (from: string, to: string, windowDays: 7 | 30): AdsQuery =>
    detailq(
      'detail_keyword_window',
      `SELECT campaign.id, ad_group.id, ad_group_criterion.criterion_id, ${WINDOW_SHARES}
       FROM keyword_view WHERE ${between(from, to)} AND metrics.impressions > 0`,
      { from, to, windowDays }
    )
};

// --- Traducción ---------------------------------------------------------------------------------------------------------

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const frac = (v: unknown): number | null => {
  const x = num(v);
  return x !== null && x >= 0 && x <= 1 ? x : null;
};

export type DetailMetrics = { impressions: number; clicks: number; cost: number; conversions: number; value: number };
export type DetailFact = { level: 'grupo' | 'palabra' | 'anuncio'; day: string; campaignNativeId: string; adGroupNativeId: string; entityId: string; m: DetailMetrics };
export type DetailEntity = {
  level: 'grupo' | 'palabra' | 'anuncio';
  campaignNativeId: string;
  adGroupNativeId: string;
  entityId: string;
  name: string | null;
  matchType: string | null;
  status: string | null;
  adType: string | null;
  adStrength: string | null;
  finalUrl: string | null;
};
export type DetailWindowRow = { level: 'grupo' | 'palabra'; adGroupNativeId: string; entityId: string; impressions: number; clicks: number; is: number | null; top: number | null; absTop: number | null; rankLost: number | null };

const metricsOf = (r: ApiRow): DetailMetrics => {
  const m = obj(r.metrics);
  return { impressions: num(m.impressions) ?? 0, clicks: num(m.clicks) ?? 0, cost: fromMicros(m.costMicros) ?? 0, conversions: num(m.conversions) ?? 0, value: num(m.conversionsValue) ?? 0 };
};
const ids = (r: ApiRow) => ({ campaignNativeId: String(obj(r.campaign).id ?? ''), adGroupNativeId: String(obj(r.adGroup).id ?? '') });

/** Filas diarias de un nivel → hechos (una fila por pieza y día) y dimensión (la última versión de cada pieza). */
export function parseDetailDaily(level: DetailFact['level'], rows: ApiRow[]): { facts: DetailFact[]; entities: DetailEntity[] } {
  const facts: DetailFact[] = [];
  const entities = new Map<string, DetailEntity>();
  for (const r of rows) {
    const { campaignNativeId, adGroupNativeId } = ids(r);
    const day = str(obj(r.segments).date);
    if (!campaignNativeId || !adGroupNativeId || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    let e: DetailEntity;
    if (level === 'grupo') {
      const g = obj(r.adGroup);
      e = { level, campaignNativeId, adGroupNativeId, entityId: '', name: str(g.name), matchType: null, status: str(g.status), adType: null, adStrength: null, finalUrl: null };
    } else if (level === 'palabra') {
      const c = obj(r.adGroupCriterion);
      const kw = obj(c.keyword);
      const id = str(c.criterionId);
      if (!id) continue;
      e = { level, campaignNativeId, adGroupNativeId, entityId: id, name: str(kw.text), matchType: str(kw.matchType), status: str(c.status), adType: null, adStrength: null, finalUrl: null };
    } else {
      const aga = obj(r.adGroupAd);
      const ad = obj(aga.ad);
      const id = str(ad.id);
      if (!id) continue;
      const heads = obj(ad.responsiveSearchAd).headlines;
      const first = Array.isArray(heads) ? str(obj(heads[0]).text) : null;
      const urls = ad.finalUrls;
      e = { level, campaignNativeId, adGroupNativeId, entityId: id, name: first, matchType: null, status: str(aga.status), adType: str(ad.type), adStrength: str(aga.adStrength), finalUrl: Array.isArray(urls) && urls.length ? String(urls[0]) : null };
    }
    facts.push({ level, day, campaignNativeId, adGroupNativeId, entityId: e.entityId, m: metricsOf(r) });
    entities.set(`${adGroupNativeId}|${e.entityId}`, e);
  }
  // Una misma pieza y día no se repite (si Google partiera la fila, se suman).
  const merged = new Map<string, DetailFact>();
  for (const f of facts) {
    const k = `${f.adGroupNativeId}|${f.entityId}|${f.day}`;
    const prev = merged.get(k);
    if (!prev) merged.set(k, { ...f, m: { ...f.m } });
    else for (const key of Object.keys(f.m) as (keyof DetailMetrics)[]) prev.m[key] += f.m[key];
  }
  return { facts: [...merged.values()], entities: [...entities.values()] };
}

/** Filas de la ventana (grupo o palabra) → cuotas como fracciones (los centinelas 0,0999 y 0,9001, tal cual). */
export function parseDetailWindow(level: DetailWindowRow['level'], rows: ApiRow[]): DetailWindowRow[] {
  return rows
    .map((r) => {
      const m = obj(r.metrics);
      const entityId = level === 'palabra' ? (str(obj(r.adGroupCriterion).criterionId) ?? '') : '';
      return { level, adGroupNativeId: ids(r).adGroupNativeId, entityId, impressions: num(m.impressions) ?? 0, clicks: num(m.clicks) ?? 0, is: frac(m.searchImpressionShare), top: frac(m.searchTopImpressionShare), absTop: frac(m.searchAbsoluteTopImpressionShare), rankLost: frac(m.searchRankLostImpressionShare) };
    })
    .filter((r) => r.adGroupNativeId && (level === 'grupo' || r.entityId));
}

export type SegmentFact = { day: string; campaignNativeId: string; device: string; network: string; m: DetailMetrics };

/** Filas de campaña × dispositivo × red × día → hechos (si Google partiera una fila, se suman). */
export function parseSegmentDaily(rows: ApiRow[]): SegmentFact[] {
  const out = new Map<string, SegmentFact>();
  for (const r of rows) {
    const campaignNativeId = String(obj(r.campaign).id ?? '');
    const seg = obj(r.segments);
    const day = str(seg.date);
    const device = (str(seg.device) ?? 'UNKNOWN').slice(0, 16);
    const network = (str(seg.adNetworkType) ?? 'UNKNOWN').slice(0, 24);
    if (!campaignNativeId || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const k = `${campaignNativeId}|${device}|${network}|${day}`;
    const m = metricsOf(r);
    const prev = out.get(k);
    if (!prev) out.set(k, { day, campaignNativeId, device, network, m });
    else for (const key of Object.keys(m) as (keyof DetailMetrics)[]) prev.m[key] += m[key];
  }
  return [...out.values()];
}
