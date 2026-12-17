import { trialTarget } from '@/lib/ads/execution/trial-target';
import { trialPreflight } from '@/lib/ads/execution/trial';
import { verifiedCopy } from '@/lib/ads/execution/trial-receipt';
import cases from '@/lib/ads/execution/cases.json';
import { trialSearchDraft, type SearchInput } from '@/lib/ads/execution/search-draft';
import { targeting, type Target } from '@/lib/ads/execution/target-draft';
import { adDraft, type AdInput } from '@/lib/ads/execution/ad-draft';

type Account = {trial:string;analysis:string};
type Campaign = {id:string;status:string};
type Inventory = {customer:string;campaigns:Campaign[];checkedAt:number};

function usable(config:Account,inventory:Inventory,now:number) {
  const {customer,campaigns,checkedAt}=inventory;
  return trialTarget(config,customer)!==null && Number.isSafeInteger(checkedAt) && checkedAt>0 &&
    Number.isSafeInteger(now)&&now>=checkedAt&&now-checkedAt<=60_000&&
    Array.isArray(campaigns)&&campaigns.length>0&&Array.from(campaigns).every(c=>
      c?.status==='PAUSED'&&typeof c.id==='string'&&/^[1-9]\d{0,18}$/.test(c.id))&&
    new Set(campaigns.map(c=>c.id)).size===campaigns.length;
}

// Borrador sin transporte. No duplicar anuncios, audiencias, páginas o recursos del cliente.
export function pausedPlan(config:Account,before:Inventory,label:string,now:number) {
  if(!usable(config,before,now)||typeof label!=='string'||!/^Brain-LAB-[a-f0-9]{24}$/.test(label))return null;
  return trialTemplate(before.customer,label);
}

export function trialTemplate(customer:string,label:string) {
  const prefix='customers/'+customer;
  const budget=prefix+'/campaignBudgets/-1',campaign=prefix+'/campaigns/-2';
  return {validateOnly:true,partialFailure:false,mutateOperations:[
    {campaignBudgetOperation:{create:{resourceName:budget,explicitlyShared:false,
      amountMicros:'1000000',deliveryMethod:'STANDARD'}}},
    {campaignOperation:{create:{resourceName:campaign,name:label,campaignBudget:budget,
      status:'PAUSED',advertisingChannelType:'SEARCH',manualCpc:{},
      containsEuPoliticalAdvertising:'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
      networkSettings:{targetGoogleSearch:true,targetSearchNetwork:false,targetContentNetwork:false}}}},
    {adGroupOperation:{create:{resourceName:prefix+'/adGroups/-3',campaign,name:label+'-grupo',
      type:'SEARCH_STANDARD',status:'PAUSED',cpcBidMicros:'100000'}}}
  ]};
}

// La simulación y validateOnly no devuelven un recibo que acredite recursos nuevos.
// Este informe nunca se usa como autorización de escritura.
function checkedTrial(config:Account,before:Inventory,after:Inventory,label:string,
  results:unknown,snapshot:unknown,now:number){
  if(!usable(config,before,now)||!usable(config,after,now)||after.checkedAt<=before.checkedAt||
    after.customer!==before.customer||after.campaigns.length!==before.campaigns.length+1)return null;
  const originals=before.campaigns.map(c=>c.id);
  const current=new Set(after.campaigns.map(c=>c.id));
  if(!originals.every(id=>current.has(id)))return null;
  const copy=verifiedCopy(after.customer,label,originals,results,snapshot);
  if(!copy||!current.has(copy.campaign))return null;
  const scope={...after,allowedCustomer:config.trial,sourceCustomer:before.customer,
    targetId:copy.campaign,isolatedIds:[copy.campaign]};
  return {scope,copy,now};
}

export function reconcileTrial(...args:Parameters<typeof checkedTrial>){
  const trial=checkedTrial(...args);
  return trial && cases.map(({id})=>({id,reason:trialPreflight(id,trial.scope,trial.now)}));
}

export function previewTrialSearch(op:number,input:SearchInput,...args:Parameters<typeof checkedTrial>){
  const trial=checkedTrial(...args);
  if(!trial)return null;
  const mutateOperations=trialSearchDraft(op,input,trial.scope,trial.copy.group,trial.now);
  return {validateOnly:true,partialFailure:false,mutateOperations};
}

// Solo para previsualizar. La pertenencia de criterios, URL y anuncios se debe releer
// antes de habilitar una escritura. Los 38 casos fuera de alcance nunca generan lote.
export function previewTrialOperation(op:number,input:SearchInput & AdInput & Partial<Target>,
  ...args:Parameters<typeof checkedTrial>){
  const trial=checkedTrial(...args);
  if(!trial||trialPreflight(op,trial.scope,trial.now))return null;
  const {copy}=trial;
  if(input.customerId!==copy.customer||input.campaignId!==copy.campaign||input.adGroupId!==copy.group)return null;
  let mutateOperations:Record<string,unknown>[];
  if(op<=11||(op>=24&&op<=28)){
    mutateOperations=targeting(op,{...input,campaignId:copy.campaign,manualCpc:true});
  }else if(op===47||op===57){
    mutateOperations=adDraft(op,input);
  }else{
    mutateOperations=trialSearchDraft(op,input,trial.scope,copy.group,trial.now);
  }
  return {validateOnly:true,partialFailure:false,mutateOperations};
}
