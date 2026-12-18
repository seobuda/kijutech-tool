import { describe, expect, it } from 'vitest';
import { trialSignals } from '@/lib/ads/execution/trial-signals';

type P = Parameters<typeof trialSignals>;
type Seg = { days: number; clicks: number; spend: number; conversions: number };
const ID = '1001';
const ev = (tablet: Seg = { days: 5, clicks: 5, spend: 5, conversions: 1 }, content: Seg = { days: 90, clicks: 10, spend: 10, conversions: 2 }, partners?: Seg): P[0] => {
  const desk = { days: 90, clicks: 200, spend: 500, conversions: 20 };
  const total = { clicks: desk.clicks + tablet.clicks, spend: desk.spend + tablet.spend, conversions: desk.conversions + tablet.conversions };
  const extra = [content, ...(partners ? [partners] : [])];
  const search = { days: 90, clicks: total.clicks - extra.reduce((s, x) => s + x.clicks, 0), spend: total.spend - extra.reduce((s, x) => s + x.spend, 0),
    conversions: total.conversions - extra.reduce((s, x) => s + x.conversions, 0) };
  return { id: ID, days: 90, ...total, devices: [{ key: 'DESKTOP', ...desk }, { key: 'TABLET', ...tablet }],
    networks: [{ key: 'SEARCH', ...search }, { key: 'CONTENT', ...content }, ...(partners ? [{ key: 'SEARCH_PARTNERS', ...partners }] : [])] } as P[0];
};
const settings = (o: object = {}, networks: object = {}): P[1] => ({ id: ID, status: 'PAUSED', channelType: 'SEARCH', biddingStrategyType: 'MANUAL_CPC',
  networks: { searchPartners: true, display: true, googleSearch: true, ...networks }, ...o }) as P[1];
const audit = (o: object = {}): P[2] => ({ campaignId: ID, measurementOk: true, mature: true, cplMax: 50, ...o }) as P[2];
const wasteContent = { days: 30, clicks: 20, spend: 100, conversions: 0 }, wasteTablet = { days: 7, clicks: 20, spend: 100, conversions: 0 };

describe('trialSignals', () => {
  it('devuelve null para campaña distinta, activa o no SEARCH', () => {
    for (const s of [settings({ id: '1002' }), settings({ status: 'ENABLED' }), settings({ channelType: 'DISPLAY' })]) expect(trialSignals(ev(), s, audit())).toBeNull();
  });
  it('sin medición, madurez o auditoría no hay sugerencias', () => {
    for (const a of [undefined, audit({ measurementOk: false }), audit({ mature: false })]) {
      const r = trialSignals(ev(wasteTablet, wasteContent), settings(), a);
      expect(r?.reliable).toBe(false);
      expect(r?.historicalCandidates).toEqual([]);
    }
  });
  it('CONTENT con 30 días y gasto sin conversiones da 28 solo si Display está activado', () => {
    expect(trialSignals(ev(undefined, wasteContent), settings(), audit())?.historicalCandidates).toContain(28);
    expect(trialSignals(ev(undefined, wasteContent), settings({}, { display: false }), audit())?.historicalCandidates).not.toContain(28);
    expect(trialSignals(ev(undefined, { ...wasteContent, days: 29 }), settings(), audit())?.historicalCandidates).not.toContain(28);
    expect(trialSignals(ev(undefined, { ...wasteContent, conversions: 4 }), settings(), audit())?.historicalCandidates).not.toContain(28);
  });
  it('TABLET exige 20 clics, 7 días, gasto y cero conversiones para 26', () => {
    expect(trialSignals(ev(wasteTablet), settings(), audit())?.historicalCandidates).toContain(26);
    for (const t of [{ ...wasteTablet, clicks: 19 }, { ...wasteTablet, days: 6 }, { ...wasteTablet, conversions: 1 }, { ...wasteTablet, spend: 40 }])
      expect(trialSignals(ev(t), settings(), audit())?.historicalCandidates).not.toContain(26);
  });
  it('casos simultáneos: ids únicos ordenados y redes con menos de 30 días', () => {
    const r = trialSignals(ev(wasteTablet, wasteContent, { days: 10, clicks: 2, spend: 2, conversions: 0 }), settings(), audit());
    expect(r?.reliable).toBe(true);
    expect(r?.historicalCandidates).toEqual(expect.arrayContaining([26, 28]));
    expect(r?.historicalCandidates).toEqual([...new Set(r?.historicalCandidates)].sort((a, b) => a - b));
    expect(r?.networksUnder30Days).toBe(1);
  });
});
