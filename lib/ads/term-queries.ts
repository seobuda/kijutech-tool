// Módulo Google Ads · consultas GAQL del lote de términos (paso 4; diseño §14.2) y su traducción (puro). Solo lectura.
//
// Aisladas como las de la auditoría (§13.3): `terms_match_source` y `terms_pmax` usan campos SIN PROBAR contra la v26
// (`segments.search_term_match_source`, `campaign_search_term_view`); si Google rechaza una, solo esa parte queda sin
// datos con su error literal. `terms_keywords` trae las palabras clave positivas activas para TER-06 (auditoría G2).
import { fromMicros, num } from '@/lib/ads/rules';
import { termq, type AdsQuery, type ApiRow } from '@/lib/ads/queries';
import { normTerm, type TermDayRow } from '@/lib/ads/term-rules';

const assertYmd = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`Fecha no válida para GAQL: ${v}`);
  return v;
};
const between = (from: string, to: string) => `segments.date BETWEEN '${assertYmd(from)}' AND '${assertYmd(to)}'`;

export const TQ = {
  trialKeywords: (campaign:string,group:string):AdsQuery=>{
    if(![campaign,group].every(id=>typeof id==='string'&&/^[1-9]\d{0,18}$/.test(id)))throw Error('Ámbito de ensayo inválido');
    return termq('terms_keywords',
      `SELECT campaign.id, ad_group.id, ad_group_criterion.resource_name, ad_group_criterion.criterion_id,
       ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.status,
       ad_group_criterion.cpc_bid_micros, ad_group_criterion.negative FROM ad_group_criterion
       WHERE campaign.id = ${campaign} AND ad_group.id = ${group} AND ad_group_criterion.type = 'KEYWORD'
       AND ad_group_criterion.status != 'REMOVED'`);
  },
  daily: (from: string, to: string): AdsQuery =>
    termq(
      'terms_daily',
      `SELECT search_term_view.search_term, search_term_view.status, campaign.id, ad_group.id, segments.date,
       metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
       FROM search_term_view WHERE ${between(from, to)} AND metrics.impressions > 0`,
      { from, to }
    ),
  /** [no verificado en v26] Origen del emparejamiento (palabra clave, AI Max, amplia, PMax, DSA), 30 días sin fecha. */
  matchSource: (from: string, to: string): AdsQuery =>
    termq(
      'terms_match_source',
      `SELECT search_term_view.search_term, campaign.id, segments.search_term_match_source, metrics.clicks, metrics.cost_micros
       FROM search_term_view WHERE ${between(from, to)} AND metrics.impressions > 0`,
      { from, to }
    ),
  /** [no verificado en v26] Términos de Performance Max por campaña y día. */
  pmax: (from: string, to: string): AdsQuery =>
    termq(
      'terms_pmax',
      `SELECT campaign_search_term_view.search_term, campaign.id, segments.date, metrics.impressions, metrics.clicks,
       metrics.cost_micros, metrics.conversions
       FROM campaign_search_term_view WHERE ${between(from, to)} AND campaign.advertising_channel_type = 'PERFORMANCE_MAX'`,
      { from, to }
    ),
  /** Palabras clave positivas activas (para no proponer una negativa que las bloquee, TER-06). */
  keywords: (): AdsQuery =>
    termq(
      'terms_keywords',
      `SELECT campaign.id, ad_group.id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type
       FROM keyword_view WHERE ad_group_criterion.status = 'ENABLED' AND ad_group.status = 'ENABLED'
       AND campaign.status = 'ENABLED' AND ad_group_criterion.negative = FALSE`
    )
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

export function parseTermsDaily(rows: ApiRow[]): TermDayRow[] {
  return rows
    .map((r) => {
      const v = obj(r.searchTermView);
      const m = obj(r.metrics);
      const term = String(v.searchTerm ?? '').slice(0, 300);
      return {
        source: 'busqueda' as const,
        campaignNativeId: String(obj(r.campaign).id ?? ''),
        adGroupNativeId: String(obj(r.adGroup).id ?? ''),
        term,
        termNorm: normTerm(term),
        day: String(obj(r.segments).date ?? ''),
        status: str(v.status),
        impressions: num(m.impressions) ?? 0,
        clicks: num(m.clicks) ?? 0,
        cost: fromMicros(m.costMicros) ?? 0,
        conversions: num(m.conversions) ?? 0
      };
    })
    .filter((t) => t.term && t.termNorm && t.campaignNativeId && /^\d{4}-\d{2}-\d{2}$/.test(t.day));
}

export function parseTermsPmax(rows: ApiRow[]): TermDayRow[] {
  return rows
    .map((r) => {
      const term = String(obj(r.campaignSearchTermView).searchTerm ?? '').slice(0, 300);
      const m = obj(r.metrics);
      return {
        source: 'pmax' as const,
        campaignNativeId: String(obj(r.campaign).id ?? ''),
        adGroupNativeId: '',
        term,
        termNorm: normTerm(term),
        day: String(obj(r.segments).date ?? ''),
        status: null,
        impressions: num(m.impressions) ?? 0,
        clicks: num(m.clicks) ?? 0,
        cost: fromMicros(m.costMicros) ?? 0,
        conversions: num(m.conversions) ?? 0
      };
    })
    .filter((t) => t.term && t.termNorm && t.campaignNativeId && /^\d{4}-\d{2}-\d{2}$/.test(t.day));
}

/** Origen del emparejamiento por término normalizado (los de más clics primero). */
export function parseMatchSources(rows: ApiRow[]): Map<string, string[]> {
  const acc = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const t = normTerm(String(obj(r.searchTermView).searchTerm ?? ''));
    const src = str(obj(r.segments).searchTermMatchSource);
    if (!t || !src) continue;
    const m = acc.get(t) ?? acc.set(t, new Map()).get(t)!;
    m.set(src, (m.get(src) ?? 0) + (num(obj(r.metrics).clicks) ?? 0));
  }
  return new Map([...acc].map(([t, m]) => [t, [...m].sort((a, b) => b[1] - a[1]).map(([s]) => s)]));
}

export type KeywordRow = { campaignNativeId: string; text: string; match: string };
export function parseKeywords(rows: ApiRow[]): KeywordRow[] {
  return rows
    .map((r) => {
      const k = obj(obj(r.adGroupCriterion).keyword);
      return { campaignNativeId: String(obj(r.campaign).id ?? ''), text: normTerm(String(k.text ?? '')), match: String(k.matchType ?? '') };
    })
    .filter((k) => k.campaignNativeId && k.text);
}
