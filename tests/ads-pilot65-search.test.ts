import { describe, expect, it } from 'vitest';
import { trialSearchDraft } from '@/lib/ads/execution/search-draft';

type P = Parameters<typeof trialSearchDraft>;
const scope = (): P[2] => ({ allowedCustomer: '1234567890', customer: '1234567890', sourceCustomer: '1234567890', checkedAt: 100,
  campaigns: [{ id: '1', status: 'PAUSED' }, { id: '2', status: 'PAUSED' }], targetId: '2', isolatedIds: ['2'] });
const input = (): P[1] => ({ customerId: '1234567890', campaignId: '2', adGroupId: '3', positives: [] as string[], negatives: [] as string[],
  terms: ['Prueba'], matchType: 'EXACT' as const, criterionId: '4', currentMatchType: 'BROAD' as const });
const run = (op: number, x: Partial<P[1]> = {}, s: Partial<P[2]> = {}, group = '3', now = 101) =>
  trialSearchDraft(op, { ...input(), ...x } as P[1], { ...scope(), ...s } as P[2], group, now);
type Op = { campaignCriterionOperation?: { create: Record<string, unknown> }; adGroupCriterionOperation?: Record<string, Record<string, unknown>> };

describe('trialSearchDraft', () => {
  it.each([[13, 'EXACT'], [14, 'PHRASE'], [15, 'EXACT']])('op %i crea negativa de campaña %s sin listas compartidas', (op, matchType) => {
    const ops = run(op) as Op[];
    expect(ops).toHaveLength(1);
    expect(ops[0].campaignCriterionOperation?.create).toEqual({ campaign: 'customers/1234567890/campaigns/2', negative: true, keyword: { text: 'prueba', matchType } });
    expect(JSON.stringify(ops).toLowerCase()).not.toContain('shared');
  });
  it('op 19 crea positiva en pausa', () => {
    const [o] = run(19) as Op[];
    expect(o.adGroupCriterionOperation?.create).toMatchObject({ adGroup: 'customers/1234567890/adGroups/3', status: 'PAUSED', keyword: { text: 'prueba', matchType: 'EXACT' } });
  });
  it('op 21 crea en pausa y pausa la original', () => {
    const ops = run(21) as Op[];
    expect(ops).toHaveLength(2);
    expect(ops[0].adGroupCriterionOperation?.create).toMatchObject({ status: 'PAUSED', keyword: { matchType: 'EXACT' } });
    expect(ops[1].adGroupCriterionOperation).toEqual({ update: { resourceName: 'customers/1234567890/adGroupCriteria/3~4', status: 'PAUSED' }, updateMask: 'status' });
  });
  it('bloquea operaciones y conflictos', () => {
    expect(() => run(16)).toThrow();
    expect(() => run(14, { terms: ['curso'], positives: ['curso demo'] })).toThrow();
    expect(() => run(13, { negatives: ['Prueba'] })).toThrow();
  });
  it('bloquea ámbito incorrecto, caducado o con campañas activas', () => {
    expect(() => run(13, { customerId: '2345678901' })).toThrow();
    expect(() => run(13, { campaignId: '1' })).toThrow();
    expect(() => run(19, { adGroupId: '5' })).toThrow();
    expect(() => run(19, {}, {}, '5')).toThrow();
    expect(() => run(13, {}, {}, '3', 100 + 60_001)).toThrow();
    expect(() => run(13, {}, { campaigns: [{ id: '1', status: 'ENABLED' }, { id: '2', status: 'PAUSED' }] })).toThrow();
  });
});
