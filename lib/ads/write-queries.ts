// Módulo Google Ads · lecturas en vivo que rodean a cada escritura (paquete C; diseño «Paso escritura»). Puras: texto GAQL
// y traducción de las filas. Antes de escribir se lee el estado real (campañas, listas, negativas) para no fiarse de lo
// guardado; antes de reanudar, el historial de cambios de esa campaña. [Formato de los recursos sin verificar en v26.]
import { writeq, type AdsQuery, type ApiRow } from '@/lib/ads/queries';

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (v === undefined || v === null || v === '' ? null : String(v));
const ids = (list: string[]) => {
  const clean = [...new Set(list)].filter((x) => /^\d{1,20}$/.test(x));
  if (!clean.length) throw new Error('Lista de ids vacía o no válida para GAQL');
  return clean.join(', ');
};
const resources = (list: string[], re: RegExp) => {
  const clean = [...new Set(list)].filter((x) => re.test(x));
  if (!clean.length) throw new Error('Lista de recursos vacía o no válida para GAQL');
  return clean.map((x) => `'${x}'`).join(', ');
};
const assertDateTime = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)) throw new Error(`Fecha y hora no válida para GAQL: ${v}`);
  return v;
};

export const WQ = {
  /** Estado real de unas campañas (antes de pausar o reanudar, y para saber si son de Búsqueda). */
  campaigns: (campaignIds: string[]): AdsQuery =>
    writeq('write_campaigns', `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type FROM campaign WHERE campaign.id IN (${ids(campaignIds)})`, { campaignIds: campaignIds.join(',') }),
  /** Cambios de una campaña desde la pausa (¿la tocó alguien más?). change_event pide fecha y LIMIT. */
  campaignChanges: (customerId: string, campaignId: string, fromLocal: string, toLocal: string): AdsQuery =>
    writeq(
      'write_campaign_changes',
      `SELECT change_event.resource_name, change_event.change_date_time, change_event.user_email, change_event.client_type,
       change_event.change_resource_type, change_event.changed_fields, change_event.campaign FROM change_event
       WHERE change_event.campaign = 'customers/${customerId}/campaigns/${ids([campaignId])}'
       AND change_event.change_date_time >= '${assertDateTime(fromLocal)}' AND change_event.change_date_time <= '${assertDateTime(toLocal)}'
       ORDER BY change_event.change_date_time LIMIT 200`,
      { campaignId, from: fromLocal, to: toLocal }
    ),
  /** ¿Siguen existiendo nuestras listas? */
  sharedSets: (customerId: string, list: string[]): AdsQuery =>
    writeq('write_shared_sets', `SELECT shared_set.resource_name, shared_set.name, shared_set.status, shared_set.type FROM shared_set WHERE shared_set.resource_name IN (${resources(list, new RegExp(`^customers/${customerId}/sharedSets/\\d+$`))})`, { list: list.join(',') }),
  /** ¿Siguen vinculadas a su campaña? */
  campaignSharedSets: (customerId: string, list: string[]): AdsQuery =>
    writeq(
      'write_campaign_shared_sets',
      `SELECT campaign_shared_set.resource_name, campaign_shared_set.campaign, campaign_shared_set.shared_set, campaign_shared_set.status FROM campaign_shared_set WHERE campaign_shared_set.shared_set IN (${resources(list, new RegExp(`^customers/${customerId}/sharedSets/\\d+$`))})`,
      { list: list.join(',') }
    ),
  /** ¿Siguen existiendo las negativas que creó la herramienta? (antes de deshacer). */
  sharedCriteria: (customerId: string, list: string[]): AdsQuery =>
    writeq('write_shared_criteria', `SELECT shared_criterion.resource_name, shared_criterion.keyword.text, shared_criterion.keyword.match_type FROM shared_criterion WHERE shared_criterion.resource_name IN (${resources(list, new RegExp(`^customers/${customerId}/sharedCriteria/\\d+~\\d+$`))})`, { list: list.join(',') }),
  /** URL finales vigentes de los anuncios activos de grupos activos de una campaña (E.11 G2: no fiarse de lo guardado). */
  adUrls: (campaignId: string): AdsQuery =>
    writeq('write_ad_urls', `SELECT campaign.id, ad_group_ad.ad.final_urls FROM ad_group_ad WHERE campaign.id = ${ids([campaignId])} AND ad_group_ad.status = 'ENABLED' AND ad_group.status = 'ENABLED'`, { campaignId }),
  /** Cuántas listas de negativas activas tiene la cuenta (límite de Google por cuenta [20, sin verificar]). */
  negativeLists: (): AdsQuery => writeq('write_negative_lists', `SELECT shared_set.resource_name FROM shared_set WHERE shared_set.type = 'NEGATIVE_KEYWORDS' AND shared_set.status = 'ENABLED'`)
};

export type LiveCampaign = { nativeId: string; name: string | null; status: string | null; channelType: string | null };
export function parseLiveCampaigns(rows: ApiRow[]): LiveCampaign[] {
  return rows.map((r) => {
    const c = obj(r.campaign);
    return { nativeId: String(c.id ?? ''), name: str(c.name), status: str(c.status), channelType: str(c.advertisingChannelType) };
  }).filter((c) => c.nativeId);
}

export type LiveChange = { at: string; userEmail: string | null; clientType: string | null; resourceType: string | null; changedFields: string[] };
export function parseLiveChanges(rows: ApiRow[]): LiveChange[] {
  return rows.map((r) => {
    const e = obj(r.changeEvent);
    const f = e.changedFields;
    return { at: String(e.changeDateTime ?? ''), userEmail: str(e.userEmail), clientType: str(e.clientType), resourceType: str(e.changeResourceType), changedFields: typeof f === 'string' ? f.split(',').map((x) => x.trim()).filter(Boolean) : Array.isArray(f) ? f.map(String) : [] };
  });
}

/** URL finales vigentes (tal cual; quien llama las normaliza). */
export function parseAdUrls(rows: ApiRow[]): string[] {
  return [...new Set(rows.flatMap((r) => {
    const u = obj(obj(r.adGroupAd).ad).finalUrls;
    return Array.isArray(u) ? u.map(String) : [];
  }))];
}

/** Recursos que siguen existiendo (listas, vínculos activos o negativas). */
export function parseExisting(rows: ApiRow[], key: 'sharedSet' | 'campaignSharedSet' | 'sharedCriterion'): { resourceName: string; status: string | null; campaign: string | null; sharedSet: string | null }[] {
  return rows.map((r) => {
    const o = obj(r[key]);
    return { resourceName: String(o.resourceName ?? ''), status: str(o.status), campaign: str(o.campaign), sharedSet: str(o.sharedSet) };
  }).filter((x) => x.resourceName && x.status !== 'REMOVED');
}
