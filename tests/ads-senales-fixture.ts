import { DEFAULT_THRESHOLDS, type AccountInput, type ActionIn, type CampaignIn, type ConversionIn, type DailyIn } from '@/lib/ads/finding-rules';
import { type CrmIn, type LeadDayIn } from '@/lib/ads/signal-rules';
import { addDays, SOURCES, type AdsSource, type SourceHealth } from '@/lib/ads/rules';

export const TODAY = '2026-11-25';
export const YESTERDAY = '2026-11-24';
export const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;
export const days = (n: number, to = YESTERDAY) => Array.from({ length: n }, (_, i) => addDays(to, -i)).reverse();
export const camp = (id: string, over: Partial<CampaignIn> = {}): CampaignIn => ({ nativeId: id, name: `Campaña ${id}`, status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: `b${id}`, startDate: '2025-01-01', endDate: null, adSchedule: null, ...over });
export const FORM: ActionIn = { resourceName: 'customers/1/conversionActions/1', name: 'Formulario', primaryForGoal: true, includeInConversions: true, status: 'ENABLED', category: 'SUBMIT_LEAD_FORM', type: 'WEBPAGE' };
export const CALL: ActionIn = { resourceName: 'customers/1/conversionActions/2', name: 'Llamada', primaryForGoal: true, includeInConversions: true, status: 'ENABLED', category: 'PHONE_CALL_LEAD', type: 'AD_CALL' };

export function input(over: Partial<AccountInput> = {}): AccountInput {
  return {
    accountId: 'acc',
    name: 'Cuenta',
    status: 'ENABLED',
    currency: 'EUR',
    today: TODAY,
    hour: 12,
    now: new Date(`${TODAY}T11:00:00Z`),
    campaigns: [camp('1')],
    budgets: [{ nativeId: 'b1', amount: 50, period: 'DAILY', status: 'ENABLED' }],
    daily: [],
    covered: new Set(days(120)),
    hourly: [],
    hourlyDays: new Set(),
    hourlyThrough: null,
    policies: [],
    landing: [],
    changes: [],
    conversions: [],
    actions: [FORM, CALL],
    goal: null,
    health: { ...SANA },
    t: { ...DEFAULT_THRESHOLDS },
    ...over
  };
}

/** 120 días con 40 clics; formularios y llamadas al día según las funciones dadas. */
export function series(form: (d: string, i: number) => number, call: (d: string, i: number) => number): { daily: DailyIn[]; conversions: ConversionIn[] } {
  const ds = days(120);
  return {
    daily: ds.map((d) => ({ campaignNativeId: '1', day: d, cost: 50, impressions: 1000, clicks: 40, conversions: form(d, 0) + call(d, 0) })),
    conversions: ds.flatMap((d, i) => [
      { conversionAction: FORM.resourceName, day: d, conversionsByConvDate: form(d, i) },
      { conversionAction: CALL.resourceName, day: d, conversionsByConvDate: call(d, i) }
    ])
  };
}

export function crm(leads: (d: string) => LeadDayIn, over: Partial<CrmIn> = {}): CrmIn {
  return { provider: 'simulado', health: 'sana', lastOkAt: new Date(`${TODAY}T03:00:00Z`), lastError: null, dataFrom: addDays(TODAY, -120), completeThrough: YESTERDAY, days: days(120).map(leads), ...over };
}
