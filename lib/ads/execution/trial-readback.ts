const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/, LABEL = /^Brain-LAB-[a-f0-9]{24}$/;
const own = (o: unknown, k: string): unknown => {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return undefined;
  const p = Object.getPrototypeOf(o);
  if (p !== Object.prototype && p !== null) return undefined;
  const d = Object.getOwnPropertyDescriptor(o, k);
  return d && 'value' in d ? d.value : undefined;
};
const numLike = (v: unknown, n: number) => v === n || v === String(n);
const rows = (v: unknown, key: string): unknown[] | null => {
  if (!Array.isArray(v)) return null;
  const out = Array.from(v,r => own(r, key));
  return out.every(x => own(x, 'id') !== undefined) ? out : null;
};

export function trialReadback(customer: string, label: string, originals: string[], resources: { budget: string; campaign: string; group: string },
  campaigns: unknown, groups: unknown, budgets: unknown): boolean {
  try {
    if (typeof customer !== 'string' || !CID.test(customer) || typeof label !== 'string' || !LABEL.test(label)) return false;
    if (!Array.isArray(originals) || !originals.length || !Array.from(originals).every(o => typeof o === 'string' && NID.test(o)) || new Set(originals).size !== originals.length) return false;
    const path = (k: 'budget' | 'campaign' | 'group', seg: string) => {
      const m = new RegExp(`^customers/${customer}/${seg}/([1-9]\\d{0,18})$`).exec(String(own(resources, k) ?? ''));
      return m ? m[1] : null;
    };
    const budgetId = path('budget', 'campaignBudgets'), campaignId = path('campaign', 'campaigns'), groupId = path('group', 'adGroups');
    if (!budgetId || !campaignId || !groupId || originals.includes(campaignId)) return false;
    const c = rows(campaigns, 'campaign'), g = rows(groups, 'adGroup'), b = rows(budgets, 'campaignBudget');
    if (!c || !g || !b) return false;
    const ids = c.map(x => own(x, 'id'));
    const expected = new Set([...originals, campaignId]);
    if (ids.length !== expected.size || new Set(ids).size !== ids.length || !ids.every(id => typeof id === 'string' && expected.has(id))) return false;
    if (!c.every(x => own(x, 'status') === 'PAUSED')) return false;
    const nc = c.find(x => own(x, 'id') === campaignId);
    if (own(nc, 'name') !== label || own(nc, 'campaignBudget') !== resources.budget
      || own(nc, 'advertisingChannelType') !== 'SEARCH' || own(nc, 'biddingStrategyType') !== 'MANUAL_CPC') return false;
    if (g.length !== 1) return false;
    const ng = g[0];
    if (own(ng, 'resourceName') !== resources.group || own(ng, 'id') !== groupId || own(ng, 'campaign') !== resources.campaign
      || own(ng, 'status') !== 'PAUSED' || own(ng, 'name') !== `${label}-grupo` || !numLike(own(ng, 'cpcBidMicros'), 100000)) return false;
    const nb = b.filter(x => own(x, 'id') === budgetId);
    if (nb.length !== 1) return false;
    return numLike(own(nb[0], 'amountMicros'), 1000000) && own(nb[0], 'explicitlyShared') === false
      && numLike(own(nb[0], 'referenceCount'), 1) && own(nb[0], 'status') === 'ENABLED';
  } catch {
    return false;
  }
}
