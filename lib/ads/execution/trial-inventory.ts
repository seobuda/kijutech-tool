const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/, TAG = /^[a-f0-9]{12}$/;
const GEOS = ['geoTargetConstants/2724', 'geoTargetConstants/2620'];

const own = (o: unknown, k: string): unknown => {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return undefined;
  const p = Object.getPrototypeOf(o);
  if (p !== Object.prototype && p !== null) return undefined;
  const d = Object.getOwnPropertyDescriptor(o, k);
  return d && 'value' in d ? d.value : undefined;
};

export function fixtureInventory(customer: string, campaign: string, group: string, tag: string, locations: unknown, keywords: unknown): string[] | null {
  try {
    if (typeof customer !== 'string' || !CID.test(customer) || typeof campaign !== 'string' || !NID.test(campaign)) return null;
    if (typeof group !== 'string' || !NID.test(group) || typeof tag !== 'string' || !TAG.test(tag)) return null;
    if (!Array.isArray(locations) || !Array.isArray(keywords)) return null;
    if (locations.length === 0 && keywords.length === 0) return [];
    if (locations.length !== 2 || keywords.length !== 2) return null;
    const texts = [`ensayo brain ${tag} uno`, `ensayo brain ${tag} dos`];
    const byGeo = new Map<string, string>(), byText = new Map<string, string>();
    for (const r of locations) {
      const c = own(r, 'campaignCriterion'), id = own(c, 'criterionId'), geo = own(own(c, 'location'), 'geoTargetConstant'), bm = own(c, 'bidModifier');
      if (own(own(r, 'campaign'), 'id') !== campaign || typeof id !== 'string' || !NID.test(id)) return null;
      if (own(c, 'type') !== 'LOCATION' || own(c, 'negative') !== false || own(c, 'status') !== 'ENABLED') return null;
      if (bm !== undefined && bm !== 1) return null;
      if (typeof geo !== 'string' || !GEOS.includes(geo) || byGeo.has(geo)) return null;
      if (own(c, 'resourceName') !== `customers/${customer}/campaignCriteria/${campaign}~${id}`) return null;
      byGeo.set(geo, `customers/${customer}/campaignCriteria/${campaign}~${id}`);
    }
    for (const r of keywords) {
      const c = own(r, 'adGroupCriterion'), id = own(c, 'criterionId'), kw = own(c, 'keyword'), text = own(kw, 'text');
      if (own(own(r, 'campaign'), 'id') !== campaign || own(own(r, 'adGroup'), 'id') !== group) return null;
      if (typeof id !== 'string' || !NID.test(id) || own(c, 'status') !== 'PAUSED' || own(c, 'negative') !== false) return null;
      if (own(c, 'cpcBidMicros') !== '100000' || own(kw, 'matchType') !== 'PHRASE') return null;
      if (typeof text !== 'string' || !texts.includes(text) || byText.has(text)) return null;
      if (own(c, 'resourceName') !== `customers/${customer}/adGroupCriteria/${group}~${id}`) return null;
      byText.set(text, `customers/${customer}/adGroupCriteria/${group}~${id}`);
    }
    const out = [...GEOS.map(g => byGeo.get(g)), ...texts.map(t => byText.get(t))];
    if (!out.every((n): n is string => typeof n === 'string') || new Set(out).size !== 4) return null;
    return out;
  } catch {
    return null;
  }
}
