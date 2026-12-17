// Borradores de solicitudes REST (simulación, NO verificados contra la versión vigente de la API).
// No hay transporte: un humano debe revisar cada cuerpo y seguir la guía de checklist() antes de usarlo.
export type GuidedInput = {
  customerId: string; authorized: boolean; reliableMeasurement?: boolean;
  campaignId?: string; assetId?: string; sharedSetId?: string; conversionActionId?: string; experimentId?: string;
  startHour?: number; endHour?: number; approvedDailyBudget?: number; budgetApproved?: boolean;
  euPoliticalAds?: 'CONTAINS_EU_POLITICAL_ADVERTISING' | 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING';
  recommendationTypes?: string[]; volumeConfirmed?: boolean; reliableConversions30d?: number; targetCpa?: number;
  conversionCategory?: string; duplicateEvidence?: boolean; valuesApproved?: boolean;
};
type Req = { service: string; body: Record<string, unknown> };

const fail = (m: string): never => { throw new Error(`Bloqueado: ${m}`); };
const num = (v: unknown, n: string) => typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v) ? v : fail(`${n} no numérico`);
const micros = (eur: unknown, n: string) => {
  if (typeof eur !== 'number' || !Number.isFinite(eur) || eur <= 0 || Math.abs(eur * 100 - Math.round(eur * 100)) > 1e-6) fail(`${n} inválido`);
  return String(Math.round((eur as number) * 100) * 10000);
};
const LEAD = new Set(['SUBMIT_LEAD_FORM', 'IMPORTED_LEAD', 'QUALIFIED_LEAD', 'CONTACT', 'BOOK_APPOINTMENT', 'REQUEST_QUOTE', 'PHONE_CALL_LEAD']);
const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];

export function guidedDraft(id: number, x: GuidedInput): { service: string; body: Record<string, unknown> }[] {
  if (![4, 23, 31, 32, 44, 58, 59, 65].includes(id)) fail(`id ${id} sin guía`);
  if (!x || typeof x.customerId !== 'string' || !/^\d{10}$/.test(x.customerId)) fail('customerId inválido');
  if (x.authorized !== true) fail('falta autorización');
  if ([44, 58, 59, 65].includes(id) && x.reliableMeasurement !== true) fail('medición no fiable');
  const c = `customers/${x.customerId}`, camp = () => `${c}/campaigns/${num(x.campaignId, 'campaignId')}`;
  const req = (service: string, operations: unknown[]): Req => ({ service, body: { customerId: x.customerId, operations, validateOnly: true } });
  switch (id) {
    case 4: {
      const s = x.startHour, e = x.endHour;
      if (!Number.isInteger(s) || !Number.isInteger(e) || (s as number) < 0 || (e as number) > 24 || (s as number) >= (e as number)) fail('horario inválido');
      const adScheduleTargets = DAYS.map(dayOfWeek => ({ dayOfWeek, startHour: s, startMinute: 'ZERO', endHour: e, endMinute: 'ZERO' }));
      return [req('AssetService.MutateAssets', [{ update: { resourceName: `${c}/assets/${num(x.assetId, 'assetId')}`, callAsset: { adScheduleTargets } },
        updateMask: 'call_asset.ad_schedule_targets' }])];
    }
    case 23: {
      if (x.budgetApproved !== true) fail('presupuesto no aprobado');
      if (!x.euPoliticalAds) fail('declaración de publicidad política UE sin confirmar');
      const budget = `${c}/campaignBudgets/-1`;
      return [{ service: 'GoogleAdsService.Mutate', body: { customerId: x.customerId, validateOnly: true, mutateOperations: [
        { campaignBudgetOperation: { create: { resourceName: budget, name: `Marca piloto presupuesto ${x.customerId}`,
          amountMicros: micros(x.approvedDailyBudget, 'presupuesto'), deliveryMethod: 'STANDARD', explicitlyShared: false } } },
        { campaignOperation: { create: { resourceName: `${c}/campaigns/-2`, name: `Marca piloto ${x.customerId}`, status: 'PAUSED',
          advertisingChannelType: 'SEARCH', campaignBudget: budget, manualCpc: {}, containsEuPoliticalAdvertising: x.euPoliticalAds,
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false } } } },
      ] } }]; // Negativas de marca en genéricas: paso posterior, tras activar y verificar.
    }
    case 31:
      return [req('CampaignCriterionService.MutateCampaignCriteria', [{ create: { campaign: camp(), negative: true,
        brandList: { sharedSet: `${c}/sharedSets/${num(x.sharedSetId, 'sharedSetId')}` } } }])];
    case 32: {
      const types = x.recommendationTypes;
      if (!Array.isArray(types) || !types.length || types.some(t => typeof t !== 'string' || !/^[A-Z][A-Z_]{2,60}$/.test(t))) fail('tipologías inválidas');
      if (new Set(types).size !== types!.length) fail('tipologías duplicadas');
      return types!.map(t => req('RecommendationSubscriptionService.MutateRecommendationSubscription',
        [{ update: { resourceName: `${c}/recommendationSubscriptions/${t}`, status: 'PAUSED' }, updateMask: 'status' }]));
    }
    case 44:
      if (x.volumeConfirmed !== true || typeof x.reliableConversions30d !== 'number' || !Number.isSafeInteger(x.reliableConversions30d) || x.reliableConversions30d < 30) fail('volumen no confirmado');
      return [req('CampaignService.MutateCampaigns', [{ update: { resourceName: camp(), maximizeConversions: { targetCpaMicros: micros(x.targetCpa, 'CPA objetivo') } },
        updateMask: 'maximize_conversions.target_cpa_micros' }])];
    case 58: {
      const base = camp();
      if (x.experimentId === undefined)
        return [req('ExperimentService.MutateExperiments', [{ create: { name: `Test landing ${num(x.campaignId, 'campaignId')}`, suffix: '[test]', type: 'SEARCH_CUSTOM', status: 'SETUP' } }])];
      const experiment = `${c}/experiments/${num(x.experimentId, 'experimentId')}`;
      return [req('ExperimentArmService.MutateExperimentArms', [
        { create: { experiment, name: 'Control', control: true, trafficSplit: 50, campaigns: [base] } },
        { create: { experiment, name: 'Tratamiento', control: false, trafficSplit: 50 } },
      ])]; // Sin programar: scheduleExperiment queda para revisión humana.
    }
    case 59:
      if (x.duplicateEvidence !== true) fail('sin evidencia de duplicados');
      if (!LEAD.has(x.conversionCategory ?? '')) fail('solo acciones de lead');
      return [req('ConversionActionService.MutateConversionActions', [{ update: { resourceName: `${c}/conversionActions/${num(x.conversionActionId, 'conversionActionId')}`,
        countingType: 'ONE_PER_CLICK' }, updateMask: 'counting_type' }])];
    case 65:
      if (x.valuesApproved !== true) fail('objetivos no aprobados');
      return [req('CampaignConversionGoalService.MutateCampaignConversionGoals', [{ update: {
        resourceName: `${c}/campaignConversionGoals/${num(x.campaignId, 'campaignId')}~QUALIFIED_LEAD~IMPORT`, biddable: true }, updateMask: 'biddable' }])];
  }
  return fail(`id ${id} sin guía`);
}
