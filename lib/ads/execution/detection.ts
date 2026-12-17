// Motor de sugerencias sobre segmentos ya agregados (simulación). Devuelve ids candidatos; no ejecuta acciones.
export type Segment = {
  kind: 'hour' | 'day' | 'geo' | 'term' | 'keyword' | 'device' | 'network' | 'placement' | 'app' | 'campaign' | 'adgroup' | 'ad';
  mature: boolean; measurementOk: boolean; manualCpc?: boolean;
  days?: number; clicks?: number; impressions?: number; spend?: number; conversions?: number; qualified?: number; verifiedForms?: number;
  cplMax?: number; avgCpa?: number; avgCpc?: number; avgCvr?: number; totalConversions?: number; targetCpa?: number;
  overnight?: boolean; device?: 'MOBILE' | 'DESKTOP' | 'TABLET'; network?: 'PARTNERS' | 'DISPLAY';
  targeted?: boolean; inServiceArea?: boolean; serviceConfirmed?: boolean; covered?: boolean; spendSpike?: number;
  onlyActive?: boolean; ownSite?: boolean; limitedByBudget?: boolean; lostBudget?: number; lostRank?: number;
  pacing?: number; stableWeeks?: number; volumeChange?: number; ctrRatio?: number; cvrRatio?: number; enabledAds?: number;
};

const n = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const pos = (v: unknown): v is number => n(v) && v > 0;
const INCREASE = [25, 33, 37, 38, 40, 42], DECREASE = [24, 34, 36, 41, 43];

export function diagnose(x: Segment): number[] {
  if (!x || x.mature !== true || x.measurementOk !== true) return [];
  const { days, clicks, spend, conversions } = x;
  if (!n(days) || !n(clicks) || !n(spend) || !n(conversions) || days < 7) return [];
  if (!clicks || !spend || conversions > clicks || (n(x.qualified) && x.qualified > conversions)) return [];
  const cap = pos(x.cplMax) ? x.cplMax : null, avg = pos(x.avgCpa) ? x.avgCpa : null;
  const cpa = conversions > 0 ? spend / conversions : null;
  const waste = (k: number) => conversions === 0 && cap !== null && spend >= k * cap;
  const vsAvg = (k: number) => cpa !== null && avg !== null && cpa > k * avg;
  const manual = x.manualCpc === true, out = new Set<number>();
  switch (x.kind) {
    case 'hour':
      if (x.overnight === true) {
        if (days >= 90 && clicks >= 20 && waste(2) && x.verifiedForms === 0) out.add(1);
      } else if (days >= 28 && pos(x.avgCpc) && pos(x.avgCvr) && clicks >= 20) {
        const expensive = spend / clicks > 1.5 * x.avgCpc && conversions / clicks < 0.5 * x.avgCvr;
        if (expensive) out.add(2);
        else if (manual && n(x.totalConversions) && x.totalConversions >= 30 && cpa !== null && avg !== null && Math.abs(cpa / avg - 1) > 0.3) out.add(6);
      }
      break;
    case 'day':
      if (days >= 42 && clicks >= 5 && ((conversions === 0 && waste(1)) || vsAvg(2))) out.add(3);
      break;
    case 'geo':
      if (x.inServiceArea === false && x.targeted === true && waste(1)) out.add(8);
      else if (x.inServiceArea === false && x.targeted === false && clicks > 0 && n(x.qualified) && x.qualified === 0) out.add(9);
      else if (x.inServiceArea === true && x.targeted === false && x.serviceConfirmed === true) out.add(10);
      else if (x.inServiceArea === true && x.targeted === true && manual && days >= 60 && conversions >= 20 && cpa !== null && avg !== null && Math.abs(cpa / avg - 1) >= 0.25) out.add(11);
      break;
    case 'term':
      if (conversions === 0 && n(x.spendSpike) && x.spendSpike >= 3) out.add(15);
      else if (waste(1)) out.add(13);
      else if (x.covered === false && n(x.qualified) && x.qualified >= 2) out.add(19);
      break;
    case 'keyword':
      if (days >= 30 && waste(2) && x.onlyActive === false) out.add(20);
      break;
    case 'device':
      if (x.device === 'TABLET' && clicks >= 20 && waste(2)) out.add(26);
      else if (manual && n(x.totalConversions) && x.totalConversions >= 30 && cpa !== null && avg !== null) {
        if (x.device === 'MOBILE' && cpa > 1.3 * avg) out.add(24);
        if (x.device === 'DESKTOP' && cpa <= 0.75 * avg && n(x.lostRank) && x.lostRank > 0.1) out.add(25);
      }
      break;
    case 'network':
      if (days >= 30 && (waste(1) || vsAvg(2))) out.add(x.network === 'PARTNERS' ? 27 : x.network === 'DISPLAY' ? 28 : 0);
      break;
    case 'placement':
      if (x.ownSite === false && clicks >= 20 && waste(1)) out.add(29);
      break;
    case 'app':
      if (clicks >= 20 && waste(1)) out.add(30);
      break;
    case 'campaign':
      if (n(x.pacing) && days >= 14 && x.pacing > 1.15) out.add(36);
      else if (n(x.pacing) && days >= 14 && x.pacing < 0.7) out.add(37);
      if (days >= 21 && cap !== null && cpa !== null && cpa > 1.5 * cap) out.add(34);
      else if (cap !== null && cpa !== null && cpa <= cap && n(x.lostBudget)) {
        if (n(x.stableWeeks) && x.stableWeeks >= 4 && x.lostBudget > 0) out.add(38);
        else if (x.limitedByBudget === true && x.lostBudget > 0.2) out.add(33);
      }
      if (x.manualCpc === false && pos(x.targetCpa) && cpa !== null && days >= 28) {
        if (cpa <= 0.8 * x.targetCpa && n(x.stableWeeks) && x.stableWeeks >= 4) out.add(43);
        else if (cpa <= x.targetCpa && typeof x.volumeChange === "number" && Number.isFinite(x.volumeChange) && x.volumeChange >= -1 && x.volumeChange <= -0.1 && n(x.lostRank) && x.lostRank > 0.3) out.add(42);
      }
      break;
    case 'adgroup':
      if (!manual || cap === null || cpa === null || days < 14) break;
      if (cpa > 1.3 * cap) out.add(41);
      else if (cpa <= cap && n(x.lostRank) && x.lostRank > 0.3) out.add(40);
      break;
    case 'ad':
      if (n(x.impressions) && x.impressions >= 1000 && n(x.ctrRatio) && n(x.cvrRatio) && x.ctrRatio <= 0.7 && x.cvrRatio <= 0.7 && n(x.enabledAds) && x.enabledAds >= 3) out.add(47);
      break;
  }
  out.delete(0);
  if (DECREASE.some(d => out.has(d))) INCREASE.forEach(i => out.delete(i));
  return [...out].sort((a, b) => a - b);
}
