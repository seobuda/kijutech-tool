import { DAYS_OF_WEEK } from '@/lib/ads/execution/contract';
import { describe, expect, it } from 'vitest';
import { verifiedCopy } from '@/lib/ads/execution/trial-receipt';
import { previewTrialOperation,pausedPlan,reconcileTrial,previewTrialSearch } from '@/lib/ads/execution/trial-plan';

type Rec = Record<string, unknown>;
const C = '1234567890', L = `Brain-LAB-${'a1'.repeat(12)}`, B = '123', K = '456', G = '789', O = ['111', '222'];
const rn = (p: string, id: string, c = C) => `customers/${c}/${p}/${id}`;
const cfg={trial:C,analysis:'2345678901'};
const before={customer:C,campaigns:O.map(id=>({id,status:'PAUSED'})),checkedAt:1000};
const after={customer:C,campaigns:[...before.campaigns,{id:K,status:'PAUSED'}],checkedAt:2000};
it('vincula los nueve borradores de búsqueda al recibo y al grupo releído',()=>{
  const input={customerId:C,campaignId:K,adGroupId:G,positives:[],negatives:[],terms:['demo'],
    currentMatchType:'BROAD' as const,matchType:'EXACT' as const,criterionId:'88',manualCpc:true,currentBid:1};
  for(const op of [13,14,15,19,20,21,40,41,45]){
    const x={...input,newBid:op===41?0.9:1.1};
    const draft=previewTrialSearch(op,x,cfg,before,after,L,results(),snap(),3000);
    expect(draft).toMatchObject({validateOnly:true,partialFailure:false});
    expect(JSON.stringify(draft)).not.toMatch(/ENABLED|sharedSet|sharedCriterion/);
    expect(previewTrialSearch(op,x,cfg,before,after,L,[],snap(),3000)).toBeNull();
    expect(()=>previewTrialSearch(op,{...x,adGroupId:'111'},cfg,before,after,L,results(),snap(),3000)).toThrow();
  }
});
it('prepara solo validación con recursos nuevos, sin anuncios ni campañas activas',()=>{
  const plan=pausedPlan(cfg,before,L,3000)!;
  expect(plan.validateOnly).toBe(true);
  expect(plan.partialFailure).toBe(false);
  expect(plan.mutateOperations).toHaveLength(3);
  expect(JSON.stringify(plan)).not.toMatch(/ENABLED|adGroupAdOperation|sharedSetOperation/);
  expect(plan.mutateOperations[0].campaignBudgetOperation?.create.explicitlyShared).toBe(false);
  expect(plan.mutateOperations[1].campaignOperation?.create.status).toBe('PAUSED');
  expect(plan.mutateOperations[2].adGroupOperation?.create.status).toBe('PAUSED');
  expect(pausedPlan(cfg,{...before,customer:cfg.analysis},L,3000)).toBeNull();
  expect(pausedPlan(cfg,before,L,61001)).toBeNull();
});
it('solo clasifica la campaña nueva si el inventario coincide',()=>{
  const read=(inventory:typeof after)=>reconcileTrial(cfg,before,inventory,L,results(),snap(),3000);
  const checks=read(after);
  expect(checks).toHaveLength(65);
  expect(checks?.filter(c=>!c.reason)).toHaveLength(27);
  expect(checks?.find(c=>c.id===55)?.reason).toBeTruthy();
  for(const changed of [before,{...after,checkedAt:999},{...after,customer:cfg.analysis},
    {...after,campaigns:[...after.campaigns,{id:'888',status:'PAUSED'}]},
    {...after,campaigns:[{id:'777',status:'PAUSED'},...after.campaigns.slice(1)]},
    {...after,campaigns:after.campaigns.map(c=>({...c,status:'ENABLED'}))}])expect(read(changed)).toBeNull();
  expect(reconcileTrial(cfg,before,after,L,[],snap(),3000)).toBeNull();
});
const results = (): Rec[] => [{ campaignBudgetResult: { resourceName: rn('campaignBudgets', B) } }, { campaignResult: { resourceName: rn('campaigns', K) } }, { adGroupResult: { resourceName: rn('adGroups', G) } }];
const snap = (): Record<'campaign' | 'campaignBudget' | 'adGroup', Rec> => ({
  campaign: { id: K, name: L, status: 'PAUSED', campaignBudget: rn('campaignBudgets', B), advertisingChannelType: 'SEARCH', biddingStrategyType: 'MANUAL_CPC' },
  campaignBudget: { id: B, explicitlyShared: false, referenceCount: '1' },
  adGroup: { id: G, name: `${L}-grupo`, status: 'PAUSED', campaign: rn('campaigns', K) } });
const edit = (part: 'campaign' | 'campaignBudget' | 'adGroup', k: string, v?: unknown) => { const s = snap(); v === undefined ? delete s[part][k] : (s[part][k] = v); return s; };
const run = (o: { c?: string; l?: string; orig?: string[]; r?: unknown; s?: unknown } = {}) => verifiedCopy(o.c ?? C, o.l ?? L, o.orig ?? O, ('r' in o ? o.r : results()), ('s' in o ? o.s : snap()));

describe('verifiedCopy', () => {
  it('acepta copia verificada con referenceCount texto o número', () => {
    expect(run()).toEqual({ customer: C, campaign: K, budget: B, group: G, label: L });
    expect(run({ s: edit('campaignBudget', 'referenceCount', 1) })).not.toBeNull();
  });
  it('rechaza cliente, etiqueta y originales inválidos', () => {
    for (const c of ['0000000000', '123456789', ` ${C}`]) expect(run({ c })).toBeNull();
    for (const l of [`Brain-LAB-${'A1'.repeat(12)}`, `Brain-LAB-${'a'.repeat(23)}`, `brain-lab-${'a1'.repeat(12)}`]) expect(run({ l })).toBeNull();
    for (const orig of [[], ['111', '111'], ['111', K], ['0'], ['abc']]) expect(run({ orig })).toBeNull();
  });
  it('rechaza resultados con orden, cuenta o recursos incorrectos', () => {
    const r = results();
    for (const bad of [r.slice(0, 2), [...r, r[0]], [r[1], r[0], r[2]], 'x', null]) expect(run({ r: bad })).toBeNull();
    for (const name of [rn('campaignBudgets', B, '2345678901'), rn('campaignBudgets', '0'), rn('campaignBudgets', '1'.repeat(20)), rn('campaignBudgets', '-1'), rn('campaigns', B)])
      expect(run({ r: [{ campaignBudgetResult: { resourceName: name } }, r[1], r[2]] })).toBeNull();
    expect(run({ r: [{ ...r[0], campaignResult: {} }, r[1], r[2]] })).toBeNull();
  });
  it('rechaza snapshot discordante, incompleto o con errores', () => {
    const bad: [('campaign' | 'campaignBudget' | 'adGroup'), string, unknown?][] = [['campaign', 'id', '999'], ['campaign', 'name', `${L}x`], ['campaign', 'status', 'ENABLED'],
      ['campaign', 'advertisingChannelType', 'DISPLAY'], ['campaign', 'biddingStrategyType', 'TARGET_CPA'], ['campaign', 'campaignBudget', rn('campaignBudgets', '999')],
      ['campaignBudget', 'id', '999'], ['campaignBudget', 'explicitlyShared', true], ['campaignBudget', 'referenceCount', '2'], ['adGroup', 'name', L],
      ['adGroup', 'status', 'ENABLED'], ['adGroup', 'campaign', rn('campaigns', '999')], ['campaign', 'status'], ['campaignBudget', 'referenceCount'], ['adGroup', 'extra', 1]];
    for (const [p, k, v] of bad) expect(run({ s: edit(p, k, v) })).toBeNull();
    const hostile = new Proxy({}, { get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); } });
    for (const s of [null, [], { ...snap(), extra: {} }, hostile]) expect(() => run({ s })).not.toThrow();
    for (const s of [null, [], { ...snap(), extra: {} }, hostile]) expect(run({ s })).toBeNull();
  });
});
it('previsualiza solo candidatos de prueba, en validateOnly y sin activar ni compartir', () => {
  const CANDIDATES = new Set([1, 2, 3, 6, 7, 8, 9, 10, 11, 13, 14, 15, 19, 20, 21, 24, 25, 26, 27, 28, 29, 30, 40, 41, 45, 47, 57]);
  type In = Parameters<typeof previewTrialOperation>[1];
  const schedule = (op: number) => op === 6
    ? DAYS_OF_WEEK.map(day => ({ day, start: 0, end: 24, bidModifier: 0.8 }))
    : DAYS_OF_WEEK.filter(day => op !== 3 || day !== 'SUNDAY').map(day => ({ day, start: 7, end: 24 }));
  const input = (op: number, o: Partial<In> = {}):In => ({
    customerId: C, campaignId: K, adGroupId: G, manualCpc: true, criterionId: '33', geoTargetId: '5',
    bidModifier: op === 24 ? 0.8 : 1.15, device: op === 24 ? 'MOBILE' : op === 25 ? 'DESKTOP' : 'TABLET', desiredSchedule: schedule(op),
    terms: ['prueba'], matchType: 'EXACT', currentMatchType: 'BROAD', positives: [], negatives: [], placement: 'demo.example', appCategoryId: '60008',
    currentBid: 1, newBid: op === 41 ? 0.9 : 1.1, humanReviewed: true, adId: '3', enabledAdIds: ['1', '2', '3'],
    headlines: ['Técnico de prueba', 'Atención rápida', 'Presupuesto claro'], descriptions: ['Servicio de prueba en zona demo.', 'Revisión sin compromiso.'],
    allowedHosts: ['demo.example'], finalUrl: 'https://demo.example/nueva', currentUrl: 'https://demo.example/old', ...o,
  });
  for (let op = 1; op <= 65; op++) {
    const out = previewTrialOperation(op, input(op), cfg, before, after, L, results(), snap(), 3000);
    if (!CANDIDATES.has(op)) { expect(out, `op ${op}`).toBeNull(); continue; }
    expect(out, `op ${op}`).not.toBeNull();
    expect(out!.validateOnly).toBe(true);
    expect(out!.partialFailure).toBe(false);
    expect(Array.isArray(out!.mutateOperations) && out!.mutateOperations.length > 0).toBe(true);
    const json = JSON.stringify(out);
    expect(json, `op ${op}`).not.toContain('ENABLED');
    expect(json.toLowerCase(), `op ${op}`).not.toContain('sharedset');
  }
  // Sin anuncios de referencia o sin URL revisada el laboratorio solo puede simular.
  const adPreview=(op:47|57,overrides:Partial<In>)=>previewTrialOperation(op,input(op,overrides),cfg,before,after,L,results(),snap(),3000);
  expect(()=>adPreview(47,{enabledAdIds:[]})).toThrow(/no está activo/);
  expect(()=>adPreview(47,{enabledAdIds:['2','3']})).toThrow(/menos de dos/);
  expect(()=>adPreview(57,{currentUrl:undefined})).toThrow(/actual desconocida/);
  expect(()=>adPreview(57,{humanReviewed:false})).toThrow(/revisión humana/);
  expect(()=>adPreview(57,{finalUrl:'https://otro.example/nueva'})).toThrow();
  expect(adPreview(57,{})?.mutateOperations).toMatchObject([{adGroupAdOperation:{create:{status:'PAUSED'}}}]);
  expect(previewTrialOperation(13, input(13, { customerId: '2345678901' } as Partial<In>), cfg, before, after, L, results(), snap(), 3000)).toBeNull();
  expect(previewTrialOperation(13, input(13), cfg, before, after, L, [], snap(), 3000)).toBeNull();
  expect(previewTrialOperation(13, input(13), cfg, before, after, L, results(), null, 3000)).toBeNull();
});
