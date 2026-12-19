// Módulo Google Ads · consultas GAQL de planificación (paso 10; diseño «Paso planificacion») y su traducción (puro).
//
// Aisladas como las de la auditoría (§13.3): casi todos los campos de aquí (simulaciones, nivel de calidad, rendimiento de
// recursos, audiencias, zonas por ciudad, topes de puja) están escritos desde la documentación de la v26 y SIN PROBAR. Si
// Google rechaza una, solo su grupo queda «sin datos» con el error literal; nunca la descarga diaria. Solo lectura.
import { fromMicros, num } from '@/lib/ads/rules';
import { planq, type AdsQuery, type ApiRow } from '@/lib/ads/queries';

const assertYmd = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`Fecha no válida para GAQL: ${v}`);
  return v;
};
const between = (from: string, to: string) => `segments.date BETWEEN '${assertYmd(from)}' AND '${assertYmd(to)}'`;

export const PQ = {
  placements: (from: string, to: string): AdsQuery =>
    planq('plan_placements',
      `SELECT campaign.id, detail_placement_view.placement_type, detail_placement_view.group_placement_target_url,
       metrics.clicks, metrics.cost_micros, metrics.conversions
       FROM detail_placement_view WHERE campaign.status = 'ENABLED'
       AND campaign.advertising_channel_type IN ('DISPLAY', 'VIDEO')
       AND detail_placement_view.placement_type IN ('WEBSITE', 'MOBILE_APPLICATION')
       AND ${between(from, to)}`, { from, to }),
  /** [no verificado en v26] Simulaciones de presupuesto y de CPA objetivo por campaña (puntos con coste y conversiones). */
  simulations: (): AdsQuery =>
    planq(
      'plan_simulations',
      `SELECT campaign_simulation.campaign_id, campaign_simulation.type, campaign_simulation.modification_method,
       campaign_simulation.start_date, campaign_simulation.end_date, campaign_simulation.budget_point_list.points,
       campaign_simulation.target_cpa_point_list.points
       FROM campaign_simulation WHERE campaign_simulation.type IN ('BUDGET', 'TARGET_CPA')`
    ),
  /** [no verificado en v26] Nivel de calidad y sus tres componentes, con impresiones y coste de 30 días (LAN-01). */
  quality: (from: string, to: string): AdsQuery =>
    planq(
      'plan_quality',
      `SELECT campaign.id, ad_group.id, ad_group_criterion.criterion_id, ad_group_criterion.keyword.text,
       ad_group_criterion.keyword.match_type, ad_group_criterion.quality_info.quality_score,
       ad_group_criterion.quality_info.creative_quality_score, ad_group_criterion.quality_info.post_click_quality_score,
       ad_group_criterion.quality_info.search_predicted_ctr, metrics.impressions, metrics.cost_micros
       FROM keyword_view WHERE ${between(from, to)} AND ad_group_criterion.status = 'ENABLED' AND ad_group.status = 'ENABLED'
       AND campaign.status = 'ENABLED'`,
      { from, to }
    ),
  /** Palabras clave con su rendimiento de 90 días (TER-07). */
  keywords: (from: string, to: string): AdsQuery =>
    planq(
      'plan_keywords',
      `SELECT campaign.id, ad_group.id, ad_group_criterion.criterion_id, ad_group_criterion.keyword.text,
       ad_group_criterion.keyword.match_type, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
       FROM keyword_view WHERE ${between(from, to)} AND ad_group_criterion.status = 'ENABLED' AND ad_group.status = 'ENABLED'
       AND campaign.status = 'ENABLED'`,
      { from, to }
    ),
  /** Anuncios adaptables de búsqueda activos con sus textos y URL final (ANU-01, ANU-06, ANU-07, LAN-02). */
  ads: (): AdsQuery =>
    planq(
      'plan_ads',
      `SELECT campaign.id, ad_group.id, ad_group.name, ad_group_ad.ad.id, ad_group_ad.ad.type,
       ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions,
       ad_group_ad.ad.final_urls, ad_group_ad.ad_strength
       FROM ad_group_ad WHERE ad_group_ad.status = 'ENABLED' AND ad_group.status = 'ENABLED' AND campaign.status = 'ENABLED'
       AND campaign.advertising_channel_type = 'SEARCH'`
    ),
  /** [no verificado en v26] Rendimiento de cada recurso de texto con su etiqueta (ANU-02). */
  assetPerf: (from: string, to: string): AdsQuery =>
    planq(
      'plan_asset_perf',
      `SELECT campaign.id, ad_group.id, asset.id, asset.text_asset.text, ad_group_ad_asset_view.field_type,
       ad_group_ad_asset_view.performance_label, metrics.impressions, metrics.clicks, metrics.conversions
       FROM ad_group_ad_asset_view WHERE ${between(from, to)} AND ad_group_ad_asset_view.enabled = TRUE`,
      { from, to }
    ),
  /** Recursos de campaña (enlaces, llamada, ubicación, mensaje, formulario) para la cobertura mínima (ANU-01, EST-09). */
  assetsCampaign: (): AdsQuery =>
    planq('plan_assets_campaign', `SELECT campaign.id, campaign_asset.field_type, campaign_asset.status FROM campaign_asset WHERE campaign_asset.status = 'ENABLED'`),
  assetsCustomer: (): AdsQuery => planq('plan_assets_customer', `SELECT customer_asset.field_type, customer_asset.status FROM customer_asset WHERE customer_asset.status = 'ENABLED'`),
  /** [no verificado en v26] Audiencias por grupo y si restringen (segmentación) u observan (EST-05). */
  audiences: (): AdsQuery =>
    planq(
      'plan_audiences',
      `SELECT campaign.id, campaign.name, campaign.advertising_channel_type, ad_group.id, ad_group.name,
       ad_group.targeting_setting.target_restrictions, ad_group_criterion.type, ad_group_criterion.criterion_id
       FROM ad_group_criterion WHERE ad_group_criterion.type IN ('USER_LIST', 'USER_INTEREST', 'CUSTOM_AUDIENCE', 'COMBINED_AUDIENCE')
       AND ad_group_criterion.status = 'ENABLED' AND campaign.status = 'ENABLED'`
    ),
  /** Dispositivo, día de la semana y hora de 90 días por campaña (PUJ-07). */
  segments: (from: string, to: string, scope: 'enabled' | 'pausedTrial' = 'enabled'): AdsQuery =>
    planq(
      'plan_segments',
      `SELECT campaign.id, segments.device, segments.day_of_week, segments.hour, metrics.clicks, metrics.cost_micros, metrics.conversions
       FROM campaign WHERE ${between(from, to)} AND campaign.status = '${scope === 'pausedTrial' ? 'PAUSED' : 'ENABLED'}'`,
      scope === 'pausedTrial' ? { from, to, scope } : { from, to }
    ),
  /** [no verificado en v26] Coste y conversiones por ciudad de la persona, 90 días (ESC-06). */
  geo: (from: string, to: string): AdsQuery =>
    planq(
      'plan_geo',
      `SELECT campaign.id, segments.geo_target_city, user_location_view.targeting_location, metrics.clicks, metrics.cost_micros,
       metrics.conversions FROM user_location_view WHERE ${between(from, to)}`,
      { from, to }
    ),
  geoNames: (ids: string[]): AdsQuery => {
    const clean = [...new Set(ids.filter((x) => /^\d{1,12}$/.test(x)))].slice(0, 200);
    return planq(
      'plan_geo_names',
      `SELECT geo_target_constant.id, geo_target_constant.name, geo_target_constant.canonical_name, geo_target_constant.target_type
       FROM geo_target_constant WHERE geo_target_constant.id IN (${clean.length ? clean.join(', ') : '0'})`,
      { ids: clean.join(',') }
    );
  },
  /** Páginas de destino con coste y conversiones de 90 días (LAN-05). */
  landing: (from: string, to: string): AdsQuery =>
    planq(
      'plan_landing',
      `SELECT landing_page_view.unexpanded_final_url, metrics.clicks, metrics.cost_micros, metrics.conversions
       FROM landing_page_view WHERE ${between(from, to)}`,
      { from, to }
    ),
  /** [no verificado en v26] Topes de CPC de las estrategias de cartera (PUJ-10). */
  bidCaps: (): AdsQuery =>
    planq(
      'plan_bid_caps',
      `SELECT bidding_strategy.id, bidding_strategy.name, bidding_strategy.type, bidding_strategy.target_cpa.cpc_bid_ceiling_micros,
       bidding_strategy.maximize_conversions.cpc_bid_ceiling_micros, bidding_strategy.target_impression_share.cpc_bid_ceiling_micros
       FROM bidding_strategy`
    )
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const m = (r: ApiRow) => {
  const x = obj(r.metrics);
  return { impressions: num(x.impressions) ?? 0, clicks: num(x.clicks) ?? 0, cost: fromMicros(x.costMicros) ?? 0, conversions: num(x.conversions) ?? 0 };
};
const idOf = (v: unknown) => String(obj(v).id ?? '');

export type SimPoint = { budget: number | null; target: number | null; cost: number; conversions: number; clicks: number; impressions: number };
// `method` (2 dic 2026): UNIFORM, DEFAULT o SCALING. Los datos guardados antes no lo traen (undefined → se trata como null).
export type SimulationRow = { campaignNativeId: string; type: string; method?: string | null; startDate: string | null; endDate: string | null; points: SimPoint[] };

const METHOD_RANK: Record<string, number> = { UNIFORM: 0, DEFAULT: 1, SCALING: 2 };
const methodRank = (m: string | null | undefined) => METHOD_RANK[m ?? ''] ?? 3;
const spanDays = (s: SimulationRow) => (s.startDate && s.endDate ? Date.parse(s.endDate) - Date.parse(s.startDate) : -1);

/**
 * Una sola simulación por (campaña, tipo) (2 dic 2026). Google devuelve para una campaña de búsqueda TARGET_CPA en UNIFORM
 * y en SCALING a la vez, y quizá rangos de fechas distintos; antes pasaban todas y el guardado diario chocaba consigo mismo
 * («ON CONFLICT DO UPDATE command cannot affect row a second time»), dejando a las reglas sin ninguna simulación.
 * Criterio determinista (no depende del orden de llegada): UNIFORM > DEFAULT > SCALING, porque las propuestas cambian un
 * único valor por campaña, que es lo que simula UNIFORM; después el rango que acaba más tarde, el más largo y el de más puntos.
 */
export function pickSimulations(sims: SimulationRow[]): SimulationRow[] {
  const best = new Map<string, SimulationRow>();
  const better = (a: SimulationRow, b: SimulationRow) =>
    methodRank(a.method) - methodRank(b.method) ||
    (b.endDate ?? '').localeCompare(a.endDate ?? '') ||
    spanDays(b) - spanDays(a) ||
    b.points.length - a.points.length ||
    (a.startDate ?? '').localeCompare(b.startDate ?? '');
  for (const s of sims) {
    const k = `${s.campaignNativeId}~${s.type}`;
    const cur = best.get(k);
    if (!cur || better(s, cur) < 0) best.set(k, s);
  }
  return [...best.values()];
}

export function parseSimulations(rows: ApiRow[]): SimulationRow[] {
  return rows
    .map((r) => {
      const s = obj(r.campaignSimulation);
      const list = arr(obj(s.budgetPointList).points).length ? arr(obj(s.budgetPointList).points) : arr(obj(s.targetCpaPointList).points);
      const points = list
        .map((p) => obj(p))
        .map((p) => ({
          budget: fromMicros(p.budgetAmountMicros),
          target: fromMicros(p.targetCpaMicros),
          cost: fromMicros(p.costMicros) ?? 0,
          conversions: num(p.biddableConversions) ?? 0,
          clicks: num(p.clicks) ?? 0,
          impressions: num(p.impressions) ?? 0
        }))
        .filter((p) => p.cost > 0);
      return { campaignNativeId: String(s.campaignId ?? ''), type: String(s.type ?? ''), method: str(s.modificationMethod), startDate: str(s.startDate), endDate: str(s.endDate), points };
    })
    .filter((s) => s.campaignNativeId && s.points.length);
}

export type QualityRow = { campaignNativeId: string; adGroupNativeId: string; criterionId: string; text: string; match: string | null; qs: number | null; creative: string | null; postClick: string | null; predictedCtr: string | null; impressions: number; cost: number };
export function parseQuality(rows: ApiRow[]): QualityRow[] {
  const out = new Map<string, QualityRow>();
  for (const r of rows) {
    const c = obj(r.adGroupCriterion);
    const q = obj(c.qualityInfo);
    const k = obj(c.keyword);
    const row: QualityRow = {
      campaignNativeId: idOf(r.campaign),
      adGroupNativeId: idOf(r.adGroup),
      criterionId: String(c.criterionId ?? ''),
      text: String(k.text ?? '').slice(0, 300),
      match: str(k.matchType),
      qs: num(q.qualityScore),
      creative: str(q.creativeQualityScore),
      postClick: str(q.postClickQualityScore),
      predictedCtr: str(q.searchPredictedCtr),
      ...(({ impressions, cost }) => ({ impressions, cost }))(m(r))
    };
    if (!row.criterionId || !row.adGroupNativeId) continue;
    // Si la consulta viene por días, se suman las filas de la misma palabra.
    const key = `${row.adGroupNativeId}~${row.criterionId}`;
    const prev = out.get(key);
    out.set(key, prev ? { ...row, impressions: prev.impressions + row.impressions, cost: prev.cost + row.cost } : row);
  }
  return [...out.values()];
}

export type KeywordPerfRow = { campaignNativeId: string; adGroupNativeId: string; criterionId: string; text: string; match: string | null; impressions: number; clicks: number; cost: number; conversions: number };
export function parseKeywordPerf(rows: ApiRow[]): KeywordPerfRow[] {
  const out = new Map<string, KeywordPerfRow>();
  for (const r of rows) {
    const c = obj(r.adGroupCriterion);
    const k = obj(c.keyword);
    const row: KeywordPerfRow = { campaignNativeId: idOf(r.campaign), adGroupNativeId: idOf(r.adGroup), criterionId: String(c.criterionId ?? ''), text: String(k.text ?? '').slice(0, 300), match: str(k.matchType), ...m(r) };
    if (!row.criterionId) continue;
    const key = `${row.adGroupNativeId}~${row.criterionId}`;
    const p = out.get(key);
    out.set(key, p ? { ...row, impressions: p.impressions + row.impressions, clicks: p.clicks + row.clicks, cost: p.cost + row.cost, conversions: p.conversions + row.conversions } : row);
  }
  return [...out.values()];
}

export type AdRow = { campaignNativeId: string; adGroupNativeId: string; adGroupName: string | null; adId: string; type: string | null; headlines: string[]; descriptions: string[]; finalUrls: string[]; strength: string | null };
const texts = (v: unknown) => arr(v).map((x) => String(obj(x).text ?? '')).filter(Boolean);
export function parseAds(rows: ApiRow[]): AdRow[] {
  return rows
    .map((r) => {
      const aa = obj(r.adGroupAd);
      const ad = obj(aa.ad);
      const rsa = obj(ad.responsiveSearchAd);
      return {
        campaignNativeId: idOf(r.campaign),
        adGroupNativeId: idOf(r.adGroup),
        adGroupName: str(obj(r.adGroup).name),
        adId: String(ad.id ?? ''),
        type: str(ad.type),
        headlines: texts(rsa.headlines),
        descriptions: texts(rsa.descriptions),
        finalUrls: arr(ad.finalUrls).map(String),
        strength: str(aa.adStrength)
      };
    })
    .filter((a) => a.adId && a.adGroupNativeId);
}

export type AssetPerfRow = { campaignNativeId: string; adGroupNativeId: string; assetId: string; text: string | null; field: string | null; label: string | null; impressions: number; clicks: number; conversions: number };
export function parseAssetPerf(rows: ApiRow[]): AssetPerfRow[] {
  const out = new Map<string, AssetPerfRow>();
  for (const r of rows) {
    const v = obj(r.adGroupAdAssetView);
    const a = obj(r.asset);
    const x = m(r);
    const row: AssetPerfRow = { campaignNativeId: idOf(r.campaign), adGroupNativeId: idOf(r.adGroup), assetId: String(a.id ?? ''), text: str(obj(a.textAsset).text), field: str(v.fieldType), label: str(v.performanceLabel), impressions: x.impressions, clicks: x.clicks, conversions: x.conversions };
    if (!row.assetId) continue;
    const key = `${row.adGroupNativeId}~${row.assetId}~${row.field}`;
    const p = out.get(key);
    out.set(key, p ? { ...row, impressions: p.impressions + row.impressions, clicks: p.clicks + row.clicks, conversions: p.conversions + row.conversions } : row);
  }
  return [...out.values()];
}

export type AssetCoverage = { campaign: { campaignNativeId: string; field: string }[]; customer: string[] };
export function parseAssetCoverage(campaignRows: ApiRow[], customerRows: ApiRow[]): AssetCoverage {
  return {
    campaign: campaignRows.map((r) => ({ campaignNativeId: idOf(r.campaign), field: String(obj(r.campaignAsset).fieldType ?? '') })).filter((x) => x.campaignNativeId && x.field),
    customer: customerRows.map((r) => String(obj(r.customerAsset).fieldType ?? '')).filter(Boolean)
  };
}

export type AudienceRow = { campaignNativeId: string; campaignName: string | null; channel: string | null; adGroupNativeId: string; adGroupName: string | null; type: string | null; restricts: boolean };
export function parseAudiences(rows: ApiRow[]): AudienceRow[] {
  return rows
    .map((r) => {
      const ag = obj(r.adGroup);
      const restrictions = arr(obj(ag.targetingSetting).targetRestrictions).map((x) => obj(x));
      // bidOnly = false en la dimensión de audiencia ⇒ «segmentación» (restringe); true o sin fila ⇒ «observación».
      const aud = restrictions.find((x) => String(x.targetingDimension ?? '') === 'AUDIENCE');
      return {
        campaignNativeId: idOf(r.campaign),
        campaignName: str(obj(r.campaign).name),
        channel: str(obj(r.campaign).advertisingChannelType),
        adGroupNativeId: String(ag.id ?? ''),
        adGroupName: str(ag.name),
        type: str(obj(r.adGroupCriterion).type),
        restricts: aud ? aud.bidOnly === false : false
      };
    })
    .filter((a) => a.adGroupNativeId);
}

export type SegmentRow = { campaignNativeId: string; device: string | null; dayOfWeek: string | null; hour: number | null; clicks: number; cost: number; conversions: number };
export function parseSegments(rows: ApiRow[], precision: 'cents' | 'micros' = 'cents'): SegmentRow[] {
  return rows.map((r) => {
    const s = obj(r.segments);
    const x = m(r);
    if (precision === 'micros') {
      const {costMicros, clicks, conversions} = obj(r.metrics);
      if (typeof costMicros !== 'string' || typeof clicks !== 'string' || typeof conversions !== 'number' ||
          !/^\d+$/.test(costMicros) || !/^\d+$/.test(clicks) || !Number.isSafeInteger(Number(costMicros)) ||
          !Number.isSafeInteger(Number(clicks)) || !Number.isFinite(conversions) || conversions < 0)
        throw new Error('Métricas horarias incompletas para conciliar');
      x.cost = Number(costMicros) / 1_000_000;
    }
    return { campaignNativeId: idOf(r.campaign), device: str(s.device), dayOfWeek: str(s.dayOfWeek), hour: num(s.hour), clicks: x.clicks, cost: x.cost, conversions: x.conversions };
  });
}

export type GeoRow = { campaignNativeId: string; cityId: string | null; targeted: boolean | null; clicks: number; cost: number; conversions: number };
export function parseGeo(rows: ApiRow[]): GeoRow[] {
  return rows.map((r) => {
    const s = obj(r.segments);
    const v = obj(r.userLocationView);
    const city = str(s.geoTargetCity);
    const x = m(r);
    return { campaignNativeId: idOf(r.campaign), cityId: city ? (city.split('/').pop() ?? null) : null, targeted: typeof v.targetingLocation === 'boolean' ? v.targetingLocation : null, clicks: x.clicks, cost: x.cost, conversions: x.conversions };
  });
}
export function parsePlanGeoNames(rows: ApiRow[]): { id: string; name: string | null; type: string | null }[] {
  return rows.map((r) => obj(r.geoTargetConstant)).map((g) => ({ id: String(g.id ?? ''), name: str(g.name), type: str(g.targetType) })).filter((g) => g.id);
}

export type LandingPerfRow = { url: string; clicks: number; cost: number; conversions: number };
export function parseLandingPerf(rows: ApiRow[]): LandingPerfRow[] {
  const out = new Map<string, LandingPerfRow>();
  for (const r of rows) {
    const url = String(obj(r.landingPageView).unexpandedFinalUrl ?? '');
    if (!url) continue;
    const x = m(r);
    const p = out.get(url);
    out.set(url, p ? { url, clicks: p.clicks + x.clicks, cost: p.cost + x.cost, conversions: p.conversions + x.conversions } : { url, clicks: x.clicks, cost: x.cost, conversions: x.conversions });
  }
  return [...out.values()];
}

export type BidCapRow = { strategyNativeId: string; name: string | null; type: string | null; cpcCeiling: number | null };
export function parseBidCaps(rows: ApiRow[]): BidCapRow[] {
  return rows
    .map((r) => {
      const b = obj(r.biddingStrategy);
      const ceil = fromMicros(obj(b.targetCpa).cpcBidCeilingMicros) ?? fromMicros(obj(b.maximizeConversions).cpcBidCeilingMicros) ?? fromMicros(obj(b.targetImpressionShare).cpcBidCeilingMicros);
      return { strategyNativeId: String(b.id ?? ''), name: str(b.name), type: str(b.type), cpcCeiling: ceil };
    })
    .filter((b) => b.strategyNativeId);
}

export type PlacementRow = {
  campaign: string; kind: 'app' | 'placement'; target: string; clicks: number; spend: number; conversions: number;
};

export function placementHost(raw: string): string {
  try {
    const url = new URL(raw.includes('://') ? raw : 'https://' + raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return '';
    const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
    return /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host) ? host : '';
  } catch { return ''; }
}

function storeId(raw: string): string {
  try {
    const u = new URL(raw.includes('://') ? raw : 'https://' + raw);
    if (u.hostname === 'play.google.com') {
      const id = u.searchParams.get('id') ?? '';
      if (/^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+$/.test(id)) return 'Android ' + id;
    }
    if (['apps.apple.com', 'itunes.apple.com'].includes(u.hostname)) {
      const id = u.pathname.match(/\/id(\d+)\/?$/)?.[1];
      if (id) return 'iOS ' + id;
    }
  } catch { /* Formato no reconocido. */ }
  return '';
}

// Una misma web o app puede aparecer en varios grupos. Conservar también conversiones sin clic.
export function parsePlacements(rows: ApiRow[]): PlacementRow[] {
  const sums = new Map<string, PlacementRow>();
  const invalid = new Set<string>();
  for (const row of rows) {
    const view = obj(row.detailPlacementView), metrics = obj(row.metrics);
    const campaign = String(obj(row.campaign).id ?? '');
    const kind = view.placementType === 'WEBSITE' ? 'placement' : view.placementType === 'MOBILE_APPLICATION' ? 'app' : null;
    const raw = String(view.groupPlacementTargetUrl ?? '');
    const target = kind === 'placement' ? placementHost(raw) : storeId(raw);
    if (!kind || !target || !/^\d+$/.test(campaign)) continue;
    const key = [campaign, kind, target].join(':');
    const values = [metrics.clicks, metrics.costMicros, metrics.conversions];
    if (!values.every(v => (typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(Number(v)) && Number(v) >= 0)) {
      invalid.add(key);
      continue;
    }
    const sum = sums.get(key) ?? { campaign, kind, target, clicks: 0, spend: 0, conversions: 0 };
    sum.clicks += Number(metrics.clicks);
    sum.spend += Number(metrics.costMicros);
    sum.conversions += Number(metrics.conversions);
    sums.set(key, sum);
  }
  for (const key of invalid) sums.delete(key);
  return [...sums.values()].filter(r => r.clicks >= 20 && r.spend > 0 && !r.conversions)
    .map(r => ({ ...r, spend: r.spend / 1e6 })).sort((a,b) => b.spend - a.spend);
}
