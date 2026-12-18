const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/;
const INT64_MAX = 9223372036854775807n;

export function exclusionCheck(customer: string, campaign: string, kind: 'placement' | 'apps'): Record<string, unknown>[] {
  if (typeof customer !== 'string' || !CID.test(customer)) throw new Error('Entrada inválida');
  if (typeof campaign !== 'string' || !NID.test(campaign) || BigInt(campaign) > INT64_MAX) throw new Error('Entrada inválida');
  if (kind !== 'placement' && kind !== 'apps') throw new Error('Entrada inválida');
  const target = kind === 'placement'
    ? { placement: { url: 'example.org' } }
    : { mobileAppCategory: { mobileAppCategoryConstant: 'mobileAppCategoryConstants/60008' } };
  return [{
    campaignCriterionOperation: {
      create: { campaign: `customers/${customer}/campaigns/${campaign}`, negative: true, ...target },
    },
  }];
}
