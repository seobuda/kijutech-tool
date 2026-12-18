import { describe, expect, it } from 'vitest';
import { coverageChecks } from '@/lib/ads/execution/trial-coverage';
import { checkTrialBatch, exactTrialChecks } from '@/lib/ads/trial-channel';

type Ops = Record<string, unknown>[];
const config = { trial: '1234567890', analysis: '2345678901' };
const ctx = (copy: Record<string, unknown> = {}) => ({
  before: { customer: config.trial, campaigns: [{ id: '12', status: 'PAUSED' }, { id: '13', status: 'PAUSED' }], checkedAt: 100 },
  label: 'Brain-LAB-' + 'a'.repeat(24), currency: 'EUR',
  copy: { campaign: '13', group: '44', writeId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', devices: ['4', '5', '6'], coverage: true, ...copy } });
const ops = (): Ops => coverageChecks(config.trial, '13', '44');
const alter = (from: string, to: string): Ops => { const s = JSON.stringify(ops()); expect(s).toContain(from); return JSON.parse(s.replace(from, to)) as Ops; };
const fails = (o: Ops, c: unknown = ctx(), now = 101) => {
  expect(exactTrialChecks(config.trial, o)).toBe(false);
  expect(checkTrialBatch(config.trial, o, config, c, now)).toEqual(expect.any(String));
};

describe('lote de cobertura', () => {
  it('acepta el lote fijo de 21 operaciones', () => {
    expect(ops()).toHaveLength(21);
    expect(exactTrialChecks(config.trial,ops())).toBe(true);
    expect(JSON.stringify(ops())).not.toContain('ENABLED');
    expect(checkTrialBatch(config.trial, ops(), config, ctx(), 101)).toBeNull();
  });
  it('rechaza cambios de hora, país, puja y estado', () => {
    fails(alter('"endHour":14', '"endHour":15'));
    fails(alter('"startHour":17', '"startHour":16'));
    fails(alter('geoTargetConstants/2620', 'geoTargetConstants/2250'));
    fails(alter('geoTargetConstants/2724', 'geoTargetConstants/2620'));
    fails(alter('"bidModifier":0.8', '"bidModifier":0.7'));
    fails(alter('"cpcBidMicros":"110000"', '"cpcBidMicros":"130000"'));
    fails(alter('"cpcBidMicros":"110000"', '"cpcBidMicros":"110000","status":"ENABLED"'));
  });
  it('rechaza duplicados, mezcla, eliminación y campaña original', () => {
    fails([...ops(), ops()[0]]);
    fails(ops().slice(0, 20));
    fails([...ops().slice(0, 20), { campaignOperation: { update: { resourceName: `customers/${config.trial}/campaigns/13`, status: 'PAUSED' }, updateMask: 'status' } }]);
    for (const other of [coverageChecks(config.trial,'12','44'),coverageChecks(config.trial,'13','45')])
      expect(checkTrialBatch(config.trial,other,config,ctx(),101)).toEqual(expect.any(String));
  });
  it('rechaza contexto sin dispositivos o cobertura y datos caducados', () => {
    for (const c of [ctx({ devices: [] }), ctx({ devices: undefined }), ctx({ devices: ['4', '4', '6'] }), ctx({ coverage: false }), ctx({ campaign: '12' })])
      expect(checkTrialBatch(config.trial, ops(), config, c, 101)).toEqual(expect.any(String));
    expect(checkTrialBatch(config.trial, ops(), config, ctx(), 100 + 60_001)).toEqual(expect.any(String));
  });
});
