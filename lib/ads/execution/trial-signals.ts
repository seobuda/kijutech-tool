import { diagnose, type Segment } from '@/lib/ads/execution/detection';
import type { CampaignEvidence } from '@/lib/ads/execution/trial-evidence';
import type { SnapCampaign } from '@/lib/ads/execution/contract';

type Settings = Pick<SnapCampaign, 'id' | 'status' | 'channelType' | 'biddingStrategyType' | 'networks'>;
type Audit = { campaignId: string; mature: boolean; measurementOk: boolean; cplMax?: number };

// Informe histórico. Nunca constituye autorización ni recomienda reactivar una campaña.
export function trialSignals(c: CampaignEvidence, settings: Settings, audit?: Audit) {
  if (settings.id !== c.id || settings.status !== 'PAUSED' || settings.channelType !== 'SEARCH') return null;
  const candidates = new Set<number>();
  const reliable = audit?.campaignId === c.id && audit.measurementOk === true && audit.mature === true;
  const common = {
    measurementOk: reliable, mature: reliable, manualCpc: settings.biddingStrategyType === 'MANUAL_CPC',
    cplMax: audit?.cplMax, avgCpa: c.conversions > 0 ? c.spend / c.conversions : undefined,
    totalConversions: c.conversions,
  };
  const evaluate = (s: Segment) => {
    for (const id of diagnose(s)) candidates.add(id);
  };
  evaluate({ ...common, kind: 'campaign', days:c.days, spend:c.spend, clicks:c.clicks, conversions:c.conversions });
  for (const part of c.devices) {
    const device = part.key;
    if (device === 'MOBILE' || device === 'TABLET' || device === 'DESKTOP')
      evaluate({ ...common, ...part, kind:'device', device });
  }
  const enabled = c.networks.filter(p => (p.key === 'SEARCH_PARTNERS' && settings.networks.searchPartners)
    || (p.key === 'CONTENT' && settings.networks.display));
  for (const part of enabled) {
    evaluate({ ...common, ...part, kind:'network', network:part.key === 'CONTENT' ? 'DISPLAY' : 'PARTNERS' });
  }
  return {
    reliable, networksUnder30Days: enabled.filter(p => p.days < 30).length,
    historicalCandidates: [...candidates].sort((a,b) => a-b),
  };
}
