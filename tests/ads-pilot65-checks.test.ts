import { describe, expect, it } from 'vitest';
import { checkTrialBatch, exactTrialChecks } from '@/lib/ads/trial-channel';
import { trialChecks } from '@/lib/ads/execution/trial-checks';
import { deviceChecks,readDeviceIds } from '@/lib/ads/execution/trial-devices';
import { checkMutateOperations } from '@/lib/ads/write-rules';

type Ops = Record<string, unknown>[];
const config = { trial: '1234567890', analysis: '2345678901' };
const ctx = (copy: Partial<{ campaign: string; group: string }> = {}, customer = config.trial) => ({
  before: { customer, campaigns: [{ id: '12', status: 'PAUSED' }, { id: '13', status: 'PAUSED' }], checkedAt: 100 },
  label: 'Brain-LAB-' + 'a'.repeat(24), currency: 'EUR', copy: { campaign: '13', group: '44', writeId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', ...copy } });
const ops = (): Ops => trialChecks(config.trial, '13', '44');
const alter = (f: (s: string) => string): Ops => JSON.parse(f(JSON.stringify(ops()))) as Ops;
const rejected = (o: Ops, c: unknown = ctx(), now = 101) => {
  expect(exactTrialChecks(config.trial, o)).toBe(false);
  expect(checkTrialBatch(config.trial, o, config, c, now)).toEqual(expect.any(String));
};

describe('lote de comprobaciones de prueba', () => {
  it('solo permite tres ajustes en la copia y con los criterios releídos',()=>{
    const rows=['TABLET','MOBILE','DESKTOP'].map((type,i)=>({campaign:{id:'13'},campaignCriterion:{
      type:'DEVICE',status:'ENABLED',negative:false,device:{type},criterionId:String(101+i),
      resourceName:'customers/'+config.trial+'/campaignCriteria/13~'+(101+i)}}));
    const devices=readDeviceIds(rows,config.trial,'13');
    expect(devices).toEqual(['102','103','101']);
    const context={...ctx(),copy:{...ctx().copy,devices}};
    const batch=deviceChecks(config.trial,'13',devices);
    expect(exactTrialChecks(config.trial,batch)).toBe(true);
    expect(checkTrialBatch(config.trial,batch,config,context,101)).toBeNull();
    expect(checkTrialBatch(config.trial,batch,config,ctx(),101)).toBeTruthy();
    expect(checkTrialBatch(config.trial,batch,config,context,60101)).toBeTruthy();
    expect(checkTrialBatch(config.trial,deviceChecks(config.trial,'12',devices),config,context,101)).toBeTruthy();
    expect(checkTrialBatch(config.trial,deviceChecks(config.trial,'13',[...devices].reverse()),config,context,101)).toBeTruthy();
    expect(()=>readDeviceIds(rows,config.analysis,'13')).toThrow();
    expect(()=>readDeviceIds([...rows,rows[0]],config.trial,'13')).toThrow();
    expect(()=>readDeviceIds(rows.slice(1),config.trial,'13')).toThrow();
    expect(()=>readDeviceIds(rows.map(r=>({...r,campaignCriterion:{...r.campaignCriterion,bidModifier:0.8}})),config.trial,'13')).toThrow();
    expect(()=>deviceChecks(config.trial,'13',['1','1','2'])).toThrow();
    rejected(JSON.parse(JSON.stringify(batch).replace('0.9','0.8')),context);
  });
  it('acepta solo el lote exacto de 13 operaciones sin ENABLED', () => {
    const o = ops();
    expect(o).toHaveLength(13);
    expect(JSON.stringify(o)).not.toContain('ENABLED');
    expect(exactTrialChecks(config.trial, o)).toBe(true);
    expect(checkMutateOperations(config.trial, o)).toBeNull();
    expect(checkTrialBatch(config.trial, o, config, ctx(), 101)).toBeNull();
  });
  it('rechaza cambios de referencia, mezcla, eliminación, inversión y CPC', () => {
    rejected(alter(s => s.replace('campaigns/13', 'campaigns/12')));
    rejected(alter(s => s.replace('adGroups/44', 'adGroups/45')));
    rejected([...ops().slice(0, 12), trialChecks(config.analysis, '13', '44')[12]]);
    rejected(ops().slice(1));
    rejected([...ops(), ops()[0]]);
    rejected(ops().reverse());
    rejected(alter(s => s.replace("'90000'", '').replace('"90000"', '"100000"')));
    rejected(alter(s => s.replace('"PAUSED"', '"ENABLED"')));
  });
  it('rechaza contexto ajeno, grupo cambiado y caducidad', () => {
    expect(checkTrialBatch(config.trial, ops(), config, ctx({ campaign: '12' }), 101)).toEqual(expect.any(String));
    expect(checkTrialBatch(config.trial, ops(), config, ctx({ group: '45' }), 101)).toEqual(expect.any(String));
    expect(checkTrialBatch(config.trial, ops(), config, ctx({}, config.analysis), 101)).toEqual(expect.any(String));
    expect(checkTrialBatch(config.trial, ops(), config, ctx(), 100 + 60_001)).toEqual(expect.any(String));
  });
});
