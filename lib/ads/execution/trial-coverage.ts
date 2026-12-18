const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/;
const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'] as const;
const SLOTS: [number, number, number?][] = [[0, 14], [17, 20], [20, 24, 0.8]];

export function verifiedCountries(rows: {id:string; name:string|null; type:string|null}[]) {
  return rows.length===2 && [['2724','Spain'],['2620','Portugal']].every(([id,name])=>
    rows.some(r=>r.id===id && r.name===name && r.type==='Country'));
}

export function coverageChecks(customer: string, campaign: string, group: string): Record<string, unknown>[] {
  if (typeof customer !== 'string' || !CID.test(customer)) throw new Error('Entrada inválida');
  if (typeof campaign !== 'string' || !NID.test(campaign) || typeof group !== 'string' || !NID.test(group)) throw new Error('Entrada inválida');
  const camp = `customers/${customer}/campaigns/${campaign}`;
  const schedules = DAYS.flatMap(dayOfWeek => SLOTS.map(([startHour, endHour, bidModifier]) => ({
    campaignCriterionOperation: {
      create: {
        campaign: camp,
        adSchedule: { dayOfWeek, startHour, startMinute: 'ZERO', endHour, endMinute: 'ZERO' },
        ...(bidModifier !== undefined ? { bidModifier } : {}),
      },
    },
  })));
  const locations = [
    { campaignCriterionOperation: { create: { campaign: camp, location: { geoTargetConstant: 'geoTargetConstants/2724' } } } },
    { campaignCriterionOperation: { create: { campaign: camp, negative: true, location: { geoTargetConstant: 'geoTargetConstants/2620' } } } },
  ];
  const bid = { adGroupOperation: { update: { resourceName: `customers/${customer}/adGroups/${group}`, cpcBidMicros: '110000' }, updateMask: 'cpcBidMicros' } };
  return [...schedules, ...locations, bid];
}
