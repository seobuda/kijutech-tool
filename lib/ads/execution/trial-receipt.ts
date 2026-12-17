export type TrialCopy = { customer: string; campaign: string; budget: string; group: string; label: string };

const CID = /^(?!0{10}$)\d{10}$/, RID = /^[1-9]\d{0,18}$/, LABEL = /^Brain-LAB-[0-9a-f]{24}$/;
const own = (o: unknown, k: string): unknown => {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return undefined;
  const p = Object.getPrototypeOf(o);
  if (p !== Object.prototype && p !== null) return undefined;
  const d = Object.getOwnPropertyDescriptor(o, k);
  return d && 'value' in d ? d.value : undefined;
};
const keysIn = (o: unknown, allowed: string[]) =>
  o !== null && typeof o === 'object' && !Object.getOwnPropertySymbols(o).length && Object.getOwnPropertyNames(o).every(k => allowed.includes(k));

function resultId(r: unknown, field: string, path: string, customer: string): string | null {
  if (!keysIn(r, [field])) return null;
  const inner = own(r, field), name = own(inner, 'resourceName');
  if (!keysIn(inner, ['resourceName']) || typeof name !== 'string') return null;
  const m = /^customers\/(\d{10})\/([A-Za-z]+)\/(\d+)$/.exec(name);
  return m && m[1] === customer && m[2] === path && RID.test(m[3]) ? m[3] : null;
}

export function verifiedCopy(customer: string, label: string, originals: string[], results: unknown, snapshot: unknown): TrialCopy | null {
  try {
    if (typeof customer !== 'string' || !CID.test(customer) || typeof label !== 'string' || !LABEL.test(label)) return null;
    if (!Array.isArray(originals) || originals.length === 0 || !Array.from(originals).every(o => typeof o === 'string' && RID.test(o))) return null;
    if (new Set(originals).size !== originals.length || !Array.isArray(results) || results.length !== 3) return null;
    const budget = resultId(results[0], 'campaignBudgetResult', 'campaignBudgets', customer);
    const campaign = resultId(results[1], 'campaignResult', 'campaigns', customer);
    const group = resultId(results[2], 'adGroupResult', 'adGroups', customer);
    if (!budget || !campaign || !group || originals.includes(campaign)) return null;
    const c = own(snapshot, 'campaign'), b = own(snapshot, 'campaignBudget'), g = own(snapshot, 'adGroup');
    if (!keysIn(snapshot, ['campaign', 'campaignBudget', 'adGroup'])) return null;
    if (!keysIn(c, ['id', 'name', 'status', 'campaignBudget', 'advertisingChannelType', 'biddingStrategyType', 'resourceName'])) return null;
    if (!keysIn(b, ['id', 'explicitlyShared', 'referenceCount', 'resourceName']) || !keysIn(g, ['id', 'name', 'status', 'campaign', 'resourceName'])) return null;
    const ref = own(b, 'referenceCount');
    const checks = [
      own(c, 'id') === campaign, own(c, 'name') === label, own(c, 'status') === 'PAUSED',
      own(c, 'campaignBudget') === `customers/${customer}/campaignBudgets/${budget}`,
      own(c, 'advertisingChannelType') === 'SEARCH', own(c, 'biddingStrategyType') === 'MANUAL_CPC',
      own(b, 'id') === budget, own(b, 'explicitlyShared') === false, ref === 1 || ref === '1',
      own(g, 'id') === group, own(g, 'name') === `${label}-grupo`, own(g, 'status') === 'PAUSED',
      own(g, 'campaign') === `customers/${customer}/campaigns/${campaign}`,
    ];
    for (const [o, path, id] of [[c, 'campaigns', campaign], [b, 'campaignBudgets', budget], [g, 'adGroups', group]] as const) {
      const rn = own(o, 'resourceName');
      if (rn !== undefined && rn !== `customers/${customer}/${path}/${id}`) return null;
    }
    return checks.every(Boolean) ? { customer, campaign, budget, group, label } : null;
  } catch {
    return null;
  }
}
