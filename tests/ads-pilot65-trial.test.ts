import { describe, expect, it } from 'vitest';
import { trialBlock, trialPreflight, type TrialScope } from '@/lib/ads/execution/trial';

const CANDIDATES = new Set([1, 2, 3, 6, 7, 8, 9, 10, 11, 13, 14, 15, 19, 20, 21, 24, 25, 26, 27, 28, 29, 30, 40, 41, 45, 47, 57]);
const NOW = 1_700_000_000_000, C = '1234567890', OTHER = '2345678901';
const base = (o: Partial<TrialScope> = {}): TrialScope => ({ allowedCustomer: C, customer: C, sourceCustomer: C, checkedAt: NOW - 1000,
  campaigns: [{ id: '111', status: 'PAUSED' }, { id: '222', status: 'PAUSED' }], targetId: '222', isolatedIds: ['222'], ...o });
const blocked = (r: string | null) => typeof r === 'string' && r.trim().length > 0;

describe('trialBlock', () => {
  it('solo los candidatos devuelven null; el resto tiene razón', () => {
    for (let id = 1; id <= 65; id++) CANDIDATES.has(id) ? expect(trialBlock(id)).toBeNull() : expect(blocked(trialBlock(id))).toBe(true);
    for (const id of [0, 66, -1, 1.5, NaN]) expect(blocked(trialBlock(id))).toBe(true);
  });
});

describe('trialPreflight', () => {
  it('acepta ámbito válido y antigüedad límite de 60 s', () => {
    expect(trialPreflight(1, base(), NOW)).toBeNull();
    expect(trialPreflight(1, base({ checkedAt: NOW - 60_000 }), NOW)).toBeNull();
  });
  it('propaga bloqueos de operación', () => expect(blocked(trialPreflight(33, base(), NOW))).toBe(true));
  it('rechaza mezcla de cuentas, originales y datos viejos', () => {
    const cases: Partial<TrialScope>[] = [
      { customer: OTHER }, { sourceCustomer: OTHER }, { allowedCustomer: OTHER }, { customer: '0000000000', allowedCustomer: '0000000000', sourceCustomer: '0000000000' },
      { customer: '123456789' }, { checkedAt: NOW - 60_001 }, { checkedAt: NOW + 1 }, { checkedAt: NaN },
      { campaigns: [{ id: '111', status: 'ENABLED' }, { id: '222', status: 'PAUSED' }] }, { campaigns: [] }, { isolatedIds: [] },
      { targetId: '111' }, { targetId: '333', isolatedIds: ['333'] }, { isolatedIds: ['222', '999'] }, { isolatedIds: ['222', '222'] },
      { campaigns: [{ id: '222', status: 'PAUSED' }, { id: '222', status: 'PAUSED' }] }, { targetId: '0', isolatedIds: ['0'] },
      { targetId: '-1' }, { campaigns: [{ id: 'abc', status: 'PAUSED' }, { id: '222', status: 'PAUSED' }] },
    ];
    for (const o of cases) expect(blocked(trialPreflight(1, base(o), NOW))).toBe(true);
  });
  it('no lanza con entradas inválidas', () => {
    for (const s of [null, undefined, {}, { ...base(), campaigns: [null] }, { ...base(), isolatedIds: null }]) {
      expect(() => trialPreflight(1, s as unknown as TrialScope, NOW)).not.toThrow();
      expect(blocked(trialPreflight(1, s as unknown as TrialScope, NOW))).toBe(true);
    }
    expect(blocked(trialPreflight(1, base(), NaN))).toBe(true);
  });
});
