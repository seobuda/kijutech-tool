import { describe, expect, it } from 'vitest';
import { fixtureOps, fixtureReceipt } from '@/lib/ads/execution/trial-fixtures';
import { fixtureInventory } from '@/lib/ads/execution/trial-inventory';
import { checkMutateOperations } from '@/lib/ads/write-rules';
import { checkTrialBatch } from '@/lib/ads/trial-channel';

type Rec = Record<string, unknown>;
const C = '1234567890', K = '13', G = '44', TAG = '0123456789ab';
const cc = (crit: string, camp = K, cust = C) => `customers/${cust}/campaignCriteria/${camp}~${crit}`;
const ac = (crit: string, grp = G, cust = C) => `customers/${cust}/adGroupCriteria/${grp}~${crit}`;
const NAMES = [cc('101'), cc('102'), ac('201'), ac('202')];
const body = (n: string[] = NAMES, extra: Rec = {}) => ({ mutateOperationResponses: n.map((resourceName, i) => ({ [i < 2 ? 'campaignCriterionResult' : 'adGroupCriterionResult']: { resourceName } })), ...extra });
const loc = (crit: string, geo: string, o: Rec = {}) => ({ campaign: { id: K }, campaignCriterion: { type: 'LOCATION', negative: false, status: 'ENABLED', resourceName: cc(crit), criterionId: crit, location: { geoTargetConstant: `geoTargetConstants/${geo}` }, ...o } });
const kw = (crit: string, n: string, o: Rec = {}, t = TAG) => ({ campaign: { id: K }, adGroup: { id: G }, adGroupCriterion: { resourceName: ac(crit), criterionId: crit, status: 'PAUSED', negative: false, cpcBidMicros: '100000', keyword: { text: `ensayo brain ${t} ${n}`, matchType: 'PHRASE' }, ...o } });
const LOCS = () => [loc('101', '2724'), loc('102', '2620')], KWS = () => [kw('201', 'uno'), kw('202', 'dos')];
const inv = (l: unknown = LOCS(), k: unknown = KWS()) => fixtureInventory(C, K, G, TAG, l, k);

describe('fixtureOps', () => {
  it('no permite el alta o retirada por la vía ordinaria ni con un billete de otro tipo',()=>{
    for(const names of [[],NAMES]){
      const ops=fixtureOps(C,K,G,TAG,names.length?names:undefined);
      expect(checkMutateOperations(C,ops)).toBeTruthy();
      expect(checkMutateOperations(C,ops,names.length?'crear_prueba':'retirar_prueba')).toBeTruthy();
      const before={customer:C,campaigns:[{id:K,status:'PAUSED'}],checkedAt:1};
      const copy={campaign:K,group:G,writeId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',fixture:{tag:TAG,names}};
      const ctx={before,copy,currency:'EUR',label:'Brain-LAB-'+TAG+TAG};
      const cfg={trial:C,analysis:'2345678901'};
      expect(checkTrialBatch(C,ops,cfg,ctx,2)).toBeNull();
      expect(checkTrialBatch(C,ops,cfg,ctx,60002)).toBeTruthy();
      expect(checkTrialBatch(C,ops,cfg,{...ctx,copy:{...copy,group:'55'}},2)).toBeTruthy();
    }
  });
  it('crea cuatro recursos en orden y sin ENABLED', () => {
    const ops = fixtureOps(C, K, G, TAG);
    const s = JSON.stringify(ops);
    expect(ops).toHaveLength(4);
    expect(s).not.toContain('ENABLED');
    expect(s.indexOf('2724')).toBeLessThan(s.indexOf('2620'));
    expect(s.indexOf(`${TAG} uno`)).toBeLessThan(s.indexOf(`${TAG} dos`));
  });
  it('retira exactamente los cuatro recursos', () => {
    expect(fixtureOps(C, K, G, TAG, NAMES)).toEqual([
      { campaignCriterionOperation: { remove: NAMES[0] } }, { campaignCriterionOperation: { remove: NAMES[1] } },
      { adGroupCriterionOperation: { remove: NAMES[2] } }, { adGroupCriterionOperation: { remove: NAMES[3] } }]);
  });
  it('rechaza remove fuera de grupo, campaña o cuenta, desordenado o duplicado', () => {
    for (const r of [[...NAMES.slice(0, 3), ac('202', '45')], [cc('101', '12'), ...NAMES.slice(1)], [cc('101', K, '2345678901'), ...NAMES.slice(1)],
      [NAMES[2], NAMES[3], NAMES[0], NAMES[1]], [NAMES[0], NAMES[0], NAMES[2], NAMES[3]], NAMES.slice(0, 3)]) expect(() => fixtureOps(C, K, G, TAG, r)).toThrow();
    for (const t of ['0123456789AB', '0123456789a', 'xyz']) expect(() => fixtureOps(C, K, G, t)).toThrow();
  });
});

describe('fixtureReceipt', () => {
  it('acepta respuesta exacta', () => expect(fixtureReceipt(C, K, G, body())).toEqual(NAMES));
  it('rechaza respuesta alterada o parcial', () => {
    for (const b of [body([NAMES[2], NAMES[3], NAMES[0], NAMES[1]]), body(NAMES.slice(0, 3)), body([...NAMES.slice(0, 3), NAMES[2]]),
      body([cc('101', '12'), ...NAMES.slice(1)]), body(NAMES, { partialFailureError: { code: 3 } }), null, {}])
      expect(fixtureReceipt(C, K, G, b)).toBeNull();
  });
});

describe('fixtureInventory', () => {
  it('devuelve nombres ordenados aunque las filas lleguen invertidas', () => {
    expect(inv()).toEqual(NAMES);
    expect(inv(LOCS().reverse(), KWS().reverse())).toEqual(NAMES);
    expect(inv([], [])).toEqual([]);
  });
  it('rechaza faltas, duplicados, estado, tag, ubicaciones y recursos ajenos', () => {
    const bad: [unknown, unknown][] = [[LOCS().slice(1), KWS()], [LOCS(), []], [[], KWS()], [[loc('101', '2724'), loc('102', '2724')], KWS()],
      [LOCS(), [kw('201', 'uno'), kw('202', 'uno')]], [LOCS(), [kw('201', 'uno', { status: 'ENABLED' }), kw('202', 'dos')]],
      [LOCS(), [kw('201', 'uno', {}, 'ba9876543210'), kw('202', 'dos')]], [[loc('101', '2250'), loc('102', '2620')], KWS()],
      [[loc('101', '2724', { negative: true }), loc('102', '2620')], KWS()], [[loc('101', '2724', { resourceName: cc('101', '12') }), loc('102', '2620')], KWS()],
      [LOCS(), [kw('201', 'uno', { resourceName: ac('201', '45') }), kw('202', 'dos')]], [LOCS(), [kw('201', 'uno'), kw('201', 'dos', { resourceName: ac('201') })]]];
    for (const [l, k] of bad) expect(inv(l, k)).toBeNull();
  });
});
