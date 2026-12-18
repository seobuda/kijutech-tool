import { fixtureOps } from '@/lib/ads/execution/trial-fixtures';

export function fixtureChecks(customer: string, campaign: string, group: string, tag: string, names: string[]): Record<string, unknown>[] {
  const removes = fixtureOps(customer, campaign, group, tag, names);
  const [first] = removes;
  if (!first) throw new Error('Entrada inválida');
  return [
    first,
    { campaignCriterionOperation: { update: { resourceName: names[1], bidModifier: 0.9 }, updateMask: 'bidModifier' } },
    { adGroupCriterionOperation: { update: { resourceName: names[2], status: 'PAUSED' }, updateMask: 'status' } },
    { adGroupCriterionOperation: { create: {
      adGroup: `customers/${customer}/adGroups/${group}`, status: 'PAUSED',
      keyword: { text: `ensayo brain ${tag} uno`, matchType: 'EXACT' }, cpcBidMicros: '100000' } } },
    { adGroupCriterionOperation: { update: { resourceName: names[3], cpcBidMicros: '90000' }, updateMask: 'cpcBidMicros' } },
  ];
}
