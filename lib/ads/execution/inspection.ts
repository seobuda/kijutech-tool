// Detector de candidatos sobre datos auditados de una campaña (simulación). Solo devuelve ids; no ejecuta acciones.
export type CrmStage = { name: string; relevant?: boolean; qualified?: boolean; sale?: boolean; mapped?: boolean; monthly?: number; hasValue?: boolean };
export type Evidence = {
  businessHoursKnown?: boolean; callAsset?: boolean; missedCallsOutsideShare?: number; shortCallsOutsideShare?: number; formsOutsideHours?: number;
  locationOption?: 'PRESENCE' | 'PRESENCE_OR_INTEREST'; outsideAreaSpendShare?: number; remoteBusiness?: boolean;
  untargetedPlaceTerms?: number; irrelevantRootTerms?: number; rootConversions?: number; reviewedBatchSize?: number; batchConflicts?: number;
  ownBatchId?: string; postBatchDrop?: number; externalNegativeBlocking?: boolean; broadIrrelevantShare?: number;
  duplicateKeywords?: number; duplicatesSameSetup?: boolean; brandInGeneric?: boolean; brandSpendShare?: number;
  pmaxBrandShare?: number; brandCampaignActive?: boolean; pmaxBrandExcluded?: boolean; autoApplyEnabled?: boolean; unapprovedAutoChanges?: number;
  cpaSpreadBetweenCampaigns?: number; oneLimitedOneSurplus?: boolean; agendaFullConfirmed?: boolean; agendaReviewDate?: string;
  manualCpc?: boolean; reliableConversions30d?: number; keywordCpaDeviation?: number; keywordConversions?: number;
  disapprovedAds?: number; lowHeadlines?: number; lowDescriptions?: number; sitelinks?: number; brokenSitelinks?: number; callouts?: number;
  expiredAssets?: number; singleAdGroups?: number; experimentActive?: boolean;
  siteDownChecks?: number; siteDownMinutes?: number; siteStableMinutes?: number; pausedByPilot?: boolean;
  formTestFailed?: boolean; clicksWithoutForms24h?: number; finalUrlBroken?: boolean; landingCvrRatio?: number; altLandingTagged?: boolean;
  conversionsVsCrm?: number; primaryIsMicro?: boolean; microCorrelationLow?: boolean; brokenDataDays?: number;
  crm?: { consent?: boolean; gclidRate?: number; qualifiedImported?: boolean; qualRateSpread?: number; stages?: CrmStage[] };
};

const n = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const ge = (v: unknown, k: number) => n(v) && v >= k;
const yes = (v: unknown) => v === true;
const MEASUREMENT = [59, 60, 61, 62, 63, 64];
const SAFE_DURING_REPAIR = new Set([4, 5, 7, 31, 32, 46, 50, 51, 52, 57, ...MEASUREMENT]);

export function inspect(x: Evidence): number[] {
  if (!x || typeof x !== 'object') return [];
  // 1. Emergencias comprobadas: bloquean todo lo demás.
  if (ge(x.siteDownChecks, 2) && ge(x.siteDownMinutes, 10)) return [54];
  if (yes(x.formTestFailed) && ge(x.clicksWithoutForms24h, 1)) return [56];
  const out: number[] = [];
  if (yes(x.pausedByPilot) && ge(x.siteStableMinutes, 30)) out.push(55);
  // 2. Medición y CRM (solo con consentimiento y datos verificables).
  if (ge(x.conversionsVsCrm, 1.2)) out.push(59);
  if (yes(x.primaryIsMicro) && yes(x.microCorrelationLow)) out.push(60);
  if (ge(x.brokenDataDays, 1) && (x.brokenDataDays as number) <= 14) out.push(61);
  const crm = x.crm, stages = Array.isArray(crm?.stages) ? crm!.stages : [];
  const valid = (s: CrmStage) => !!s && typeof s.name === 'string' && /^[\p{L}\p{N} _-]{1,40}$/u.test(s.name);
  if (yes(crm?.consent) && ge(crm?.gclidRate, 0.8)) {
    if (stages.some(s => valid(s) && yes(s.qualified) && s.mapped === false && ge(s.monthly, 15))) out.push(62);
    if (stages.some(s => valid(s) && yes(s.sale) && s.mapped === false && yes(s.hasValue))) out.push(63);
    if (stages.some(s => valid(s) && yes(s.relevant) && !yes(s.qualified) && !yes(s.sale) && s.mapped === false)) out.push(64);
    if (yes(crm?.qualifiedImported) && ge(crm?.qualRateSpread, 0.2)) out.push(65);
  }
  const repairing = out.some(id => id >= 59 && id <= 61);
  // 3. Resto, solo con evidencia específica.
  const rest: [number, boolean][] = [
    [4, yes(x.callAsset) && yes(x.businessHoursKnown) && ge(x.missedCallsOutsideShare, 0.2)],
    [5, yes(x.businessHoursKnown) && ge(x.shortCallsOutsideShare, 0.2) && x.formsOutsideHours === 0],
    [7, x.locationOption === 'PRESENCE_OR_INTEREST' && ge(x.outsideAreaSpendShare, 0.15) && x.remoteBusiness === false],
    [12, ge(x.untargetedPlaceTerms, 3)],
    [14, ge(x.irrelevantRootTerms, 3) && x.rootConversions === 0],
    [16, ge(x.reviewedBatchSize, 2) && (x.reviewedBatchSize as number) <= 25 && x.batchConflicts === 0],
    [17, typeof x.ownBatchId === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(x.ownBatchId) && ge(x.postBatchDrop, 0.2)],
    [18, yes(x.externalNegativeBlocking)],
    [21, ge(x.broadIrrelevantShare, 0.4)],
    [22, ge(x.duplicateKeywords, 1) && yes(x.duplicatesSameSetup)],
    [23, yes(x.brandInGeneric) && ge(x.brandSpendShare, 0.1)],
    [31, ge(x.pmaxBrandShare, 0.01) && yes(x.brandCampaignActive) && x.pmaxBrandExcluded === false],
    [32, yes(x.autoApplyEnabled) && ge(x.unapprovedAutoChanges, 1)],
    [35, ge(x.cpaSpreadBetweenCampaigns, 0.3) && yes(x.oneLimitedOneSurplus)],
    [39, yes(x.agendaFullConfirmed) && typeof x.agendaReviewDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.agendaReviewDate)],
    [44, yes(x.manualCpc) && ge(x.reliableConversions30d, 30)],
    [45, yes(x.manualCpc) && ge(x.keywordCpaDeviation, 0.3) && ge(x.keywordConversions, 10)],
    [46, ge(x.disapprovedAds, 1)],
    [48, ge(x.lowHeadlines, 1)],
    [49, ge(x.lowDescriptions, 1)],
    [50, (n(x.sitelinks) && x.sitelinks < 4) || ge(x.brokenSitelinks, 1)],
    [51, n(x.callouts) && x.callouts < 4],
    [52, ge(x.expiredAssets, 1)],
    [53, ge(x.singleAdGroups, 1) && x.experimentActive === false],
    [57, yes(x.finalUrlBroken)],
    [58, n(x.landingCvrRatio) && x.landingCvrRatio <= 0.5 && x.experimentActive === false && yes(x.altLandingTagged)],
  ];
  for (const [id, ok] of rest) if (ok && (!repairing || SAFE_DURING_REPAIR.has(id))) out.push(id);
  // Evitar contradicciones: no probar landing ni variantes mientras se cambia la URL; no reajustar pujas si cambia la estrategia.
  const drop = new Set<number>();
  if (out.includes(57)) drop.add(58);
  if (out.includes(44)) drop.add(45);
  if (out.includes(46)) drop.add(53);
  return out.filter(id => !drop.has(id));
}
