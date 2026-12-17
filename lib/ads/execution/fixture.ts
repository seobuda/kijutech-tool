import { type Segment } from '@/lib/ads/execution/detection';
import { type Evidence } from '@/lib/ads/execution/inspection';

type Fixture = { segment?: Segment; evidence?: Evidence };
const S = (kind: Segment['kind'], o: Partial<Segment> = {}): Fixture =>
  ({ segment: { kind, mature: true, measurementOk: true, days: 30, clicks: 20, spend: 40, conversions: 0, ...o } });
const E = (evidence: Evidence): Fixture => ({ evidence });
const CRM = (stage: Record<string, unknown>): Evidence =>
  ({ crm: { consent: true, gclidRate: 0.9, stages: [{ name: 'Etapa Demo', mapped: false, ...stage }] } });
const waste = { spend: 60, cplMax: 50 };

const MAP: Record<number, Fixture> = {
  1: S('hour', { overnight: true, days: 90, spend: 100, cplMax: 50, verifiedForms: 0 }),
  2: S('hour', { spend: 40, avgCpc: 1, avgCvr: 0.1 }),
  3: S('day', { days: 42, ...waste }),
  4: E({ callAsset: true, businessHoursKnown: true, missedCallsOutsideShare: 0.3 }),
  5: E({ businessHoursKnown: true, shortCallsOutsideShare: 0.3, formsOutsideHours: 0 }),
  6: S('hour', { clicks: 100, spend: 100, avgCpc: 1, avgCvr: 0.05, manualCpc: true, totalConversions: 30, conversions: 5, avgCpa: 10 }),
  7: E({ locationOption: 'PRESENCE_OR_INTEREST', outsideAreaSpendShare: 0.2, remoteBusiness: false }),
  8: S('geo', { inServiceArea: false, targeted: true, ...waste }),
  9: S('geo', { inServiceArea: false, targeted: false, qualified: 0 }),
  10: S('geo', { inServiceArea: true, targeted: false, serviceConfirmed: true }),
  11: S('geo', { inServiceArea: true, targeted: true, manualCpc: true, days: 60, clicks: 200, conversions: 20, spend: 500, avgCpa: 40 }),
  12: E({ untargetedPlaceTerms: 3 }),
  13: S('term', waste),
  14: E({ irrelevantRootTerms: 3, rootConversions: 0 }),
  15: S('term', { spendSpike: 3, spend: 20 }),
  16: E({ reviewedBatchSize: 10, batchConflicts: 0 }),
  17: E({ ownBatchId: 'L-Demo-03', postBatchDrop: 0.25 }),
  18: E({ externalNegativeBlocking: true }),
  19: S('term', { covered: false, qualified: 2, conversions: 2, spend: 30 }),
  20: S('keyword', { spend: 100, cplMax: 50, onlyActive: false }),
  21: E({ broadIrrelevantShare: 0.5 }),
  22: E({ duplicateKeywords: 2, duplicatesSameSetup: true }),
  23: E({ brandInGeneric: true, brandSpendShare: 0.2 }),
  24: S('device', { device: 'MOBILE', manualCpc: true, totalConversions: 30, clicks: 200, conversions: 10, spend: 400, avgCpa: 20 }),
  25: S('device', { device: 'DESKTOP', manualCpc: true, totalConversions: 30, clicks: 200, conversions: 10, spend: 100, avgCpa: 20, lostRank: 0.2 }),
  26: S('device', { device: 'TABLET', spend: 100, cplMax: 50 }),
  27: S('network', { network: 'PARTNERS', ...waste }),
  28: S('network', { network: 'DISPLAY', ...waste }),
  29: S('placement', { ownSite: false, ...waste }),
  30: S('app', waste),
  31: E({ pmaxBrandShare: 0.05, brandCampaignActive: true, pmaxBrandExcluded: false }),
  32: E({ autoApplyEnabled: true, unapprovedAutoChanges: 2 }),
  33: S('campaign', { cplMax: 50, conversions: 10, spend: 300, lostBudget: 0.3, limitedByBudget: true }),
  34: S('campaign', { days: 21, cplMax: 50, conversions: 10, spend: 800 }),
  35: E({ cpaSpreadBetweenCampaigns: 0.4, oneLimitedOneSurplus: true }),
  36: S('campaign', { pacing: 1.2 }),
  37: S('campaign', { pacing: 0.6 }),
  38: S('campaign', { cplMax: 50, conversions: 10, spend: 300, lostBudget: 0.1, stableWeeks: 4 }),
  39: E({ agendaFullConfirmed: true, agendaReviewDate: '2099-01-15' }),
  40: S('adgroup', { manualCpc: true, cplMax: 50, conversions: 10, spend: 300, lostRank: 0.4 }),
  41: S('adgroup', { manualCpc: true, cplMax: 50, conversions: 10, spend: 700 }),
  42: S('campaign', { manualCpc: false, targetCpa: 40, conversions: 10, spend: 300, volumeChange: -0.2, lostRank: 0.4 }),
  43: S('campaign', { manualCpc: false, targetCpa: 40, conversions: 10, spend: 300, stableWeeks: 4 }),
  44: E({ manualCpc: true, reliableConversions30d: 30 }),
  45: E({ manualCpc: true, keywordCpaDeviation: 0.4, keywordConversions: 10 }),
  46: E({ disapprovedAds: 1 }),
  47: S('ad', { impressions: 1000, ctrRatio: 0.6, cvrRatio: 0.6, enabledAds: 3 }),
  48: E({ lowHeadlines: 1 }),
  49: E({ lowDescriptions: 1 }),
  50: E({ sitelinks: 2 }),
  51: E({ callouts: 2 }),
  52: E({ expiredAssets: 1 }),
  53: E({ singleAdGroups: 1, experimentActive: false }),
  54: E({ siteDownChecks: 2, siteDownMinutes: 15 }),
  55: E({ pausedByPilot: true, siteStableMinutes: 30 }),
  56: E({ formTestFailed: true, clicksWithoutForms24h: 5 }),
  57: E({ finalUrlBroken: true }),
  58: E({ landingCvrRatio: 0.4, experimentActive: false, altLandingTagged: true }),
  59: E({ conversionsVsCrm: 1.3 }),
  60: E({ primaryIsMicro: true, microCorrelationLow: true }),
  61: E({ brokenDataDays: 3 }),
  62: E(CRM({ qualified: true, monthly: 15 })),
  63: E(CRM({ sale: true, hasValue: true })),
  64: E(CRM({ relevant: true })),
  65: E({ crm: { consent: true, gclidRate: 0.9, qualifiedImported: true, qualRateSpread: 0.3, stages: [] } }),
};

export function fixture(id: number): { segment?: Segment; evidence?: Evidence } {
  const f = Number.isInteger(id) ? MAP[id] : undefined;
  if (!f) throw new Error(`Fixture no disponible para id ${id}`);
  return structuredClone(f);
}
