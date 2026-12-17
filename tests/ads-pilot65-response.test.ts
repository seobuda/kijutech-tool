import { describe, expect, it } from 'vitest';
import { trialReceipt } from '@/lib/ads/trial-channel';

const C = '1234567890';
const r = (k: string, p: string, id: string, c = C) => ({ [k]: { resourceName: `customers/${c}/${p}/${id}` } });
const B = r('campaignBudgetResult', 'campaignBudgets', '101'), K = r('campaignResult', 'campaigns', '102'), G = r('adGroupResult', 'adGroups', '103');
const body = (list: unknown[] = [B, K, G], extra: object = {}) => ({ mutateOperationResponses: list, ...extra });

describe('trialReceipt', () => {
  it('devuelve ids del recibo válido', () => expect(trialReceipt(C, body())).toEqual({ budget: '101', campaign: '102', group: '103' }));
  it('rechaza cuerpos y recibos inválidos', () => {
    const bad: unknown[] = [null, undefined, 'x', [], {}, body([]), body([B, K]), body([B, K, G, G]), body([G, K, B]),
      body([r('campaignBudgetResult', 'campaignBudgets', '101', '2345678901'), K, G]),
      body([r('campaignBudgetResult', 'campaigns', '101'), K, G]), body([r('budgetResult', 'campaignBudgets', '101'), K, G]),
      body([{ campaignBudgetResult: { resourceName: 101 } }, K, G]), body([{ ...B, ...K }, K, G]),
      body([r('campaignBudgetResult', 'campaignBudgets', '0'), K, G]), body([r('campaignBudgetResult', 'campaignBudgets', '-1'), K, G]),
      body([B, K, G], { partialFailureError: { code: 3, message: 'fallo' } }), body([B, K, G], { extra: true })];
    for (const b of bad) expect(trialReceipt(C, b)).toBeNull();
    expect(trialReceipt('2345678901', body())).toBeNull();
  });
});
import { trialReadback } from '@/lib/ads/execution/trial-readback';

describe('Relectura independiente del alta',()=>{
  const customer='1234567890', label='Brain-LAB-'+'a'.repeat(24),prefix='customers/'+customer;
  const refs={campaign:prefix+'/campaigns/2',group:prefix+'/adGroups/3',budget:prefix+'/campaignBudgets/4'};
  const original={id:'1',status:'PAUSED'};
  const campaign={id:'2',status:'PAUSED',name:label,campaignBudget:refs.budget,
    advertisingChannelType:'SEARCH',biddingStrategyType:'MANUAL_CPC'};
  const adGroup={id:'3',resourceName:refs.group,campaign:refs.campaign,status:'PAUSED',name:label+'-grupo',cpcBidMicros:'100000'};
  const campaignBudget={id:'4',explicitlyShared:false,referenceCount:1,status:'ENABLED',amountMicros:1000000};
  const read=(cs=[{campaign:original},{campaign}],gs=[{adGroup}],bs=[{campaignBudget}])=>
    trialReadback(customer,label,['1'],refs,cs,gs,bs);
  it('solo acepta la nueva campaña, el grupo pausado y el presupuesto exacto',()=>{
    expect(read()).toBe(true);
    expect(read([{campaign},{campaign}])).toBe(false);
    expect(read([{campaign:{...original,status:'ENABLED'}},{campaign}])).toBe(false);
    expect(read([{campaign:original},{campaign:{...campaign,status:'ENABLED'}}])).toBe(false);
    expect(read(undefined,[{adGroup:{...adGroup,campaign:prefix+'/campaigns/1'}}])).toBe(false);
    expect(read(undefined,[{adGroup:{...adGroup,status:'ENABLED'}}])).toBe(false);
    expect(read(undefined,[{adGroup},{adGroup}])).toBe(false);
    for(const patch of [{amountMicros:2000000},{referenceCount:2},{explicitlyShared:true},{status:'REMOVED'}])
      expect(read(undefined,undefined,[{campaignBudget:{...campaignBudget,...patch}}])).toBe(false);
    expect(read(undefined,undefined,[{campaignBudget},{campaignBudget}])).toBe(false);
  });
});
