import 'server-only';
import { detectCommercial } from '@/lib/ads/detect-commercial';
import { detectPerf } from '@/lib/ads/detect-perf';
import { detectTerms } from '@/lib/ads/detect-terms';
import { detectSchedule } from '@/lib/ads/detect-schedule';
import { detectPlacements } from '@/lib/ads/detect-placements';
import { collectReviews } from '@/lib/ads/detect-merge';
import { addDays,zonedDay } from '@/lib/ads/rules';
import type { AccountDetail } from '@/lib/ads/views';
import type { AccountSignalsView } from '@/lib/ads/signals';

export function detectAccount(tenant:string,d:AccountDetail,now:Date,ok:boolean,signals:AccountSignalsView|null){
  const a=d.account;
  if(!a.tracked||a.status!=='ENABLED'||!a.clientId||a.simulated||d.simulatedMode)return collectReviews({});
  const cpl=a.timeZone&&d.goal?.kind==='acordado'&&d.goal.validFrom<=addDays(zonedDay(now,a.timeZone),-90)
    &&Number(d.goal.cplMax)>0?Number(d.goal.cplMax):undefined;
  const args=[tenant,a.id,now] as const;
  return collectReviews({
    'análisis de términos':()=>detectTerms(...args),
    'destinos y conversiones':()=>detectCommercial(...args,signals),
    'comparación de rendimiento':()=>ok?detectPerf(...args):Promise.resolve([]),
    'horarios':()=>detectSchedule(...args,ok,cpl),
    'emplazamientos':()=>detectPlacements(...args,ok,cpl)
  });
}
