import { describe, expect, it } from 'vitest';
import { checkTrialBatch } from '@/lib/ads/trial-channel';
import { pausedPlan } from '@/lib/ads/execution/trial-plan';

type Rec = Record<string, any>;
const config = { trial: '1234567890', analysis: '2345678901' };
const ctx = (): Rec => ({ before: { customer: config.trial, campaigns: [{ id: '12', status: 'PAUSED' }], checkedAt: 100 }, label: 'Brain-LAB-' + 'a'.repeat(24), currency: 'EUR' });
const base = ctx();
const ops = (): Rec[] => structuredClone(pausedPlan(config, base.before, base.label, 101)!.mutateOperations) as Rec[];
const run = (o: unknown = ops(), c: unknown = ctx(), now = 101, cust = config.trial, cfg: Rec = config) => checkTrialBatch(cust, o, cfg, c, now);
const edit = (key: string, f: (create: Rec) => void) => { const o = ops(); const op = o.find(x => key in x); expect(op).toBeDefined(); f(op![key].create); return o; };
const fails = (r: string | null) => expect(typeof r === 'string' && r.length > 0).toBe(true);

describe('checkTrialBatch', () => {
  it('acepta reproducción idéntica del plan', () => expect(run()).toBeNull());
  it('rechaza alteraciones de presupuesto, estado, orden y extras', () => {
    fails(run(edit('campaignBudgetOperation', c => { c.amountMicros = String(Number(c.amountMicros ?? 0) + 10_000); })));
    fails(run(edit('campaignOperation', c => { c.status = 'ENABLED'; })));
    fails(run(edit('adGroupOperation', c => { c.status = 'ENABLED'; })));
    fails(run(ops().reverse()));
    fails(run([...ops(), ops()[0]]));
    fails(run(edit('campaignOperation', c => { c.extra = 1; })));
    fails(run([]));
  });
  it('rechaza caducidad, origen, moneda y configuración', () => {
    fails(run(ops(), ctx(), 100 + 60_001));
    fails(run(ops(), ctx(), 101, config.analysis));
    fails(run(ops(), { ...ctx(), before: { ...ctx().before, customer: config.analysis } }));
    fails(run(ops(), { ...ctx(), currency: 'USD' }));
    fails(run(ops(), { ...ctx(), extra: 1 }));
    for (const cfg of [{}, { trial: config.trial }, { analysis: config.analysis }, { trial: config.trial, analysis: config.trial }]) fails(run(ops(), ctx(), 101, config.trial, cfg));
  });
  it('rechaza getters, undefined, NaN y ciclos sin lanzar', () => {
    const getter = Object.defineProperty(ctx(), 'label', { get: () => base.label, enumerable: true });
    const cyclic = ops(); cyclic[0].self = cyclic;
    for (const [o, c] of [[ops(), getter], [edit('campaignOperation', c => { c.name = undefined; }), ctx()], [edit('campaignOperation', c => { c.x = NaN; }), ctx()], [cyclic, ctx()]] as [unknown, unknown][]) {
      expect(() => run(o, c)).not.toThrow();
      fails(run(o, c));
    }
  });
  it('rechaza si alguna campaña previa está activa', () => {
    fails(run(ops(), { ...ctx(), before: { ...ctx().before, campaigns: [{ id: '12', status: 'ENABLED' }] } }));
  });
});
