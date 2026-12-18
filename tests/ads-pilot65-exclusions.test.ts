import { describe, expect, it } from 'vitest';
import { exclusionCheck } from '@/lib/ads/execution/trial-exclusions';
import { checkTrialBatch, exactTrialChecks } from '@/lib/ads/trial-channel';

type Kind = 'placement' | 'apps';
type Ops = Record<string, unknown>[];
const config = { trial: '1234567890', analysis: '2345678901' };
const ctx = (kind: Kind, copy: Record<string, unknown> = {}) => ({
  before: { customer: config.trial, campaigns: [{ id: '13', status: 'PAUSED' }], checkedAt: 100 }, label: 'Brain-LAB-' + 'a'.repeat(24), currency: 'EUR',
  copy: { campaign: '13', group: '44', writeId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', exclusion: kind, ...copy } });
const ops = (kind: Kind, campaign = '13'): Ops => exclusionCheck(config.trial, campaign, kind);
const alter = (kind: Kind, from: string, to: string): Ops => { const s = JSON.stringify(ops(kind)); expect(s).toContain(from); return JSON.parse(s.replace(from, to)) as Ops; };
const check = (o: Ops, c: unknown, now = 101) => checkTrialBatch(config.trial, o, config, c, now);
const KINDS: Kind[] = ['placement', 'apps'];
const TARGET: Record<Kind, Record<string, unknown>> = { placement: { placement: { url: 'example.org' } }, apps: { mobileAppCategory: { mobileAppCategoryConstant: 'mobileAppCategoryConstants/60008' } } };

describe('exclusiones de prueba', () => {
  it.each(KINDS)('%s genera una única negativa y pasa el canal', kind => {
    expect(exactTrialChecks(config.trial,ops(kind))).toBe(true);
    expect(ops(kind)).toEqual([{ campaignCriterionOperation: { create: { campaign: `customers/${config.trial}/campaigns/13`, negative: true, ...TARGET[kind] } } }]);
    expect(check(ops(kind), ctx(kind))).toBeNull();
  });
  it.each(KINDS)('%s rechaza alteraciones, mezcla de tipo y duplicados', kind => {
    const bad: Ops[] = [alter(kind, '"negative":true', '"negative":false'), [...ops(kind), ...ops(kind)], [],
      kind === 'placement' ? alter(kind, 'example.org', 'example.com') : alter(kind, 'mobileAppCategoryConstants/60008', 'mobileAppCategoryConstants/8')];
    expect(check(ops(kind === 'placement' ? 'apps' : 'placement'),ctx(kind))).toEqual(expect.any(String));
    for (const o of bad) { expect(exactTrialChecks(config.trial, o)).toBe(false); expect(check(o, ctx(kind))).toEqual(expect.any(String)); }
  });
  it.each(KINDS)('%s rechaza campaña ajena, copia con fixture o devices y caducidad', kind => {
    expect(check(ops(kind, '12'), ctx(kind))).toEqual(expect.any(String));
    expect(check(ops(kind, '12'), ctx(kind, { campaign: '12' }))).toEqual(expect.any(String));
    for (const extra of [{ fixture: true }, { devices: ['4', '5', '6'] }, { coverage: true }, { exclusion: undefined }])
      expect(check(ops(kind), ctx(kind, extra))).toEqual(expect.any(String));
    expect(check(ops(kind), ctx(kind), 100 + 60_001)).toEqual(expect.any(String));
  });
  it('valida límites de ID y tipo', () => {
    expect(() => exclusionCheck(config.trial, '9223372036854775807', 'apps')).not.toThrow();
    for (const c of ['0000000000', '123456789', '12345678901', ' 1234567890', 1234567890]) expect(() => exclusionCheck(c as string, '13', 'apps')).toThrow();
    for (const k of ['0', '01', '-1', '1.0', '9223372036854775808', '1'.repeat(20), 13]) expect(() => exclusionCheck(config.trial, k as string, 'placement')).toThrow();
    for (const kind of ['display', '', undefined]) expect(() => exclusionCheck(config.trial, '13', kind as Kind)).toThrow();
  });
});
