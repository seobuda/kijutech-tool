// Módulo Google Ads · ensayo de cambios (ADS-17-EXECUI). EJEMPLO FICTICIO: una cuenta inventada para aprender el flujo
// sin tocar datos reales. Nunca se mezcla con la cuenta: va con `source: 'ejemplo'`, su propio ámbito («ejemplo») y un
// id de cuenta de Google que no existe. Puro.
import type { RawAccount } from '@/lib/ads/preview/build';

export const EXAMPLE_SCOPE = { tenantId: 'ejemplo', clientId: 'ejemplo', accountId: 'ejemplo', customerId: '1234567890' } as const;

/** Cuenta ficticia con tres campañas: Smart Bidding, CPC manual con horario y una en manos quietas con cartera. */
export function exampleAccount(now: Date = new Date()): RawAccount {
  const lock = new Date(now.getTime() + 5 * 86_400_000).toISOString().slice(0, 10);
  const weekdays = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];
  return {
    source: 'ejemplo',
    simulated: true,
    scope: { ...EXAMPLE_SCOPE },
    currency: 'EUR',
    capturedAt: now.toISOString(),
    live: true,
    campaigns: [
      {
        nativeId: '1001',
        name: 'Ejemplo · Urgencias',
        status: 'ENABLED',
        channelType: 'SEARCH',
        biddingStrategyType: 'MAXIMIZE_CONVERSIONS',
        portfolio: false,
        budgetNativeId: '2001',
        targetCpa: 40,
        schedule: [],
        networks: { googleSearch: true, searchPartners: true, display: false },
        geoTargetType: 'PRESENCE_OR_INTEREST',
        devices: [
          { criterionId: '30000', device: 'MOBILE', bidModifier: null },
          { criterionId: '30001', device: 'DESKTOP', bidModifier: null },
          { criterionId: '30002', device: 'TABLET', bidModifier: null }
        ]
      },
      {
        nativeId: '1002',
        name: 'Ejemplo · Reformas',
        status: 'ENABLED',
        channelType: 'SEARCH',
        biddingStrategyType: 'MANUAL_CPC',
        portfolio: false,
        budgetNativeId: '2002',
        targetCpa: null,
        schedule: weekdays.map((day, i) => ({ day, startHour: 8, endHour: 20, criterionId: String(40000 + i) })),
        networks: { googleSearch: true, searchPartners: false, display: false },
        geoTargetType: 'PRESENCE',
        devices: [
          { criterionId: '30010', device: 'MOBILE', bidModifier: null },
          { criterionId: '30011', device: 'DESKTOP', bidModifier: null },
          { criterionId: '30012', device: 'TABLET', bidModifier: null }
        ]
      },
      {
        nativeId: '1003',
        name: 'Ejemplo · Marca',
        status: 'ENABLED',
        channelType: 'SEARCH',
        biddingStrategyType: 'TARGET_CPA',
        portfolio: true,
        budgetNativeId: '2003',
        targetCpa: 15,
        schedule: [],
        lockedUntil: lock,
        networks: { googleSearch: true, searchPartners: false, display: false },
        geoTargetType: 'PRESENCE',
        devices: []
      }
    ],
    budgets: [
      { nativeId: '2001', amount: 50, period: 'DAILY', shared: false },
      { nativeId: '2002', amount: 30, period: 'DAILY', shared: false },
      { nativeId: '2003', amount: 25, period: 'DAILY', shared: false }
    ],
    adGroups: [
      { nativeId: '5001', campaignNativeId: '1002', name: 'Reforma de baño', status: 'ENABLED', cpcBid: 1.2 },
      { nativeId: '5002', campaignNativeId: '1002', name: 'Reforma de cocina', status: 'ENABLED', cpcBid: 0.9 },
      { nativeId: '5003', campaignNativeId: '1001', name: 'Urgencias 24 h', status: 'ENABLED', cpcBid: null }
    ],
    proposals: [
      { id: 'e1', capability: 'PUJ-07', capLabel: 'Horario y dispositivo', title: 'Madrugada con gasto y sin leads en Urgencias', risk: 'R2', status: 'mal', lines: ['Ficticio: 18 % del gasto entre 0 y 7 h, 0 leads en 60 días.'], campaignNativeIds: ['1001'] },
      { id: 'e2', capability: 'CUO-02', capLabel: 'Cuota perdida por presupuesto', title: 'Reformas pierde un 30 % de cuota por presupuesto', risk: 'R2', status: 'mal', lines: ['Ficticio: CPL 32 € frente a un máximo de 55 €.'], campaignNativeIds: ['1002'] },
      { id: 'e3', capability: 'PUJ-10', capLabel: 'CPC anómalo y topes', title: 'CPC alto en Reforma de baño', risk: 'R2', status: 'mal', lines: ['Ficticio: CPC medio 1,15 € con tope de 1,20 €.'], campaignNativeIds: ['1002'] }
    ],
    limits: { agreed: true, monthlyBudgetMax: 3500, cplMax: 55 }
  };
}
