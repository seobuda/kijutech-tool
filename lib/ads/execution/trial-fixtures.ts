const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/, TAG = /^[a-f0-9]{12}$/, CRIT = '([1-9]\\d{0,18})';
const fail = (): never => { throw new Error('Entrada inválida'); };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function base(customer: unknown, campaign: unknown, group: unknown): boolean {
  return typeof customer === 'string' && CID.test(customer) && typeof campaign === 'string' && NID.test(campaign)
    && typeof group === 'string' && NID.test(group);
}

function validNames(customer: string, campaign: string, group: string, names: unknown): names is string[] {
  if (!Array.isArray(names) || names.length !== 4 || !names.every(n => typeof n === 'string') || new Set(names).size !== 4) return false;
  const camp = new RegExp(`^customers/${esc(customer)}/campaignCriteria/${esc(campaign)}~${CRIT}$`);
  const grp = new RegExp(`^customers/${esc(customer)}/adGroupCriteria/${esc(group)}~${CRIT}$`);
  return camp.test(names[0]) && camp.test(names[1]) && grp.test(names[2]) && grp.test(names[3]);
}

export function fixtureOps(customer: string, campaign: string, group: string, tag: string, remove?: string[]): Record<string, unknown>[] {
  if (!base(customer, campaign, group) || typeof tag !== 'string' || !TAG.test(tag)) fail();
  if (remove !== undefined) {
    if (!validNames(customer, campaign, group, remove)) fail();
    return [
      { campaignCriterionOperation: { remove: remove[0] } },
      { campaignCriterionOperation: { remove: remove[1] } },
      { adGroupCriterionOperation: { remove: remove[2] } },
      { adGroupCriterionOperation: { remove: remove[3] } },
    ];
  }
  const camp = `customers/${customer}/campaigns/${campaign}`, adGroup = `customers/${customer}/adGroups/${group}`;
  return [
    ...['2724', '2620'].map(id => ({ campaignCriterionOperation: { create: { campaign: camp, location: { geoTargetConstant: `geoTargetConstants/${id}` } } } })),
    ...['uno', 'dos'].map(n => ({ adGroupCriterionOperation: { create: {
      adGroup, status: 'PAUSED', keyword: { text: `ensayo brain ${tag} ${n}`, matchType: 'PHRASE' }, cpcBidMicros: '100000' } } })),
  ];
}

function exact(v: unknown, keys: string[]): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.getOwnPropertySymbols(v).length) return false;
  const p = Object.getPrototypeOf(v);
  if (p !== Object.prototype && p !== null) return false;
  const own = Object.getOwnPropertyNames(v);
  return own.length === keys.length && keys.every(k => { const d = Object.getOwnPropertyDescriptor(v, k); return !!d && 'value' in d; });
}

export function fixtureReceipt(customer: string, campaign: string, group: string, body: unknown): string[] | null {
  try {
    if (!base(customer, campaign, group) || !exact(body, ['mutateOperationResponses'])) return null;
    const list = body.mutateOperationResponses;
    if (!Array.isArray(list) || list.length !== 4) return null;
    const fields = ['campaignCriterionResult', 'campaignCriterionResult', 'adGroupCriterionResult', 'adGroupCriterionResult'];
    const names: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      const r = list[i];
      if (!exact(r, [fields[i]])) return null;
      const inner = r[fields[i]];
      if (!exact(inner, ['resourceName'])) return null;
      names.push(inner.resourceName);
    }
    return validNames(customer, campaign, group, names) ? names : null;
  } catch {
    return null;
  }
}
