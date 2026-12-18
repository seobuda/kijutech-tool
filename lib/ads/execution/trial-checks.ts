const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/;
const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'] as const;
const NEGATIVES = [['curso demo gratuito', 'EXACT'], ['formacion demo', 'PHRASE'], ['empleo demo', 'EXACT']] as const;

export function trialChecks(customer: string, campaign: string, group: string): Record<string, unknown>[] {
  if (typeof customer !== 'string' || !CID.test(customer)) throw new Error('customer inválido');
  if (typeof campaign !== 'string' || !NID.test(campaign)) throw new Error('campaign inválido');
  if (typeof group !== 'string' || !NID.test(group)) throw new Error('group inválido');
  const camp = `customers/${customer}/campaigns/${campaign}`;
  const adGroup = `customers/${customer}/adGroups/${group}`;
  return [
    ...DAYS.map(dayOfWeek => ({
      campaignCriterionOperation: {
        create: { campaign: camp, adSchedule: { dayOfWeek, startHour: 7, startMinute: 'ZERO', endHour: 24, endMinute: 'ZERO' } },
      },
    })),
    ...NEGATIVES.map(([text, matchType]) => ({
      campaignCriterionOperation: { create: { campaign: camp, negative: true, keyword: { text, matchType } } },
    })),
    {
      adGroupCriterionOperation: {
        create: { adGroup, status: 'PAUSED', keyword: { text: 'servicio demo', matchType: 'EXACT' } },
      },
    },
    {
      campaignOperation: {
        update: {
          resourceName: camp,
          geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE' },
          networkSettings: { targetSearchNetwork: false, targetContentNetwork: false },
        },
        updateMask: 'geoTargetTypeSetting.positiveGeoTargetType,networkSettings.targetSearchNetwork,networkSettings.targetContentNetwork',
      },
    },
    {
      adGroupOperation: {
        update: { resourceName: adGroup, cpcBidMicros: '90000' },
        updateMask: 'cpcBidMicros',
      },
    },
  ];
}
