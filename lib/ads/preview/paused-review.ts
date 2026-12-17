import 'server-only';
import { randomBytes } from 'node:crypto';
import { pausedPlan } from '@/lib/ads/execution/trial-plan';
import { connectionFor } from '@/lib/ads/settings';
import { runQuery } from '@/lib/ads/client';
import { Q } from '@/lib/ads/queries';
import { trialPreflight } from '@/lib/ads/execution/trial';
import { trialTarget } from '@/lib/ads/execution/trial-target';
import cases from '@/lib/ads/execution/cases.json';

// Lectura técnica interna. Nunca recibe una lista de copias desde el navegador.
// No se infiere que una campaña sea desechable por su nombre ni por estar pausada.
export async function inspectPausedAccount(tenantId:string,customer:string,sourceCustomer:string,targetId:string){
  const analysis=process.env.ADS_ANALYSIS_CUSTOMER;
  const allowedCustomer=trialTarget({trial:process.env.ADS_TRIAL_CUSTOMER,analysis},customer);
  if(!tenantId||!allowedCustomer||sourceCustomer!==customer)return null;
  const {conn}=await connectionFor(tenantId);
  if(!conn||conn.tenantId!==tenantId||conn.mode==='sim')return null;
  const checkedAt=Date.now();
  const rows=await runQuery(conn,customer,Q.customer());
  const entity=rows[0]?.customer as Record<string,unknown>|undefined;
  if(rows.length!==1||entity?.id!==customer||entity.manager!==false||
     entity.testAccount!==false||entity.status!=='ENABLED')return null;
  const campaigns=(await runQuery(conn,customer,Q.campaigns())).map(row=>{
    const c=row.campaign as Record<string,unknown>|undefined;
    return {id:typeof c?.id==='string'?c.id:'',status:typeof c?.status==='string'?c.status:''};
  });
  if(!campaigns.length||campaigns.some(c=>c.status!=='PAUSED'||!/^[1-9]\d{0,18}$/.test(c.id))||
     new Set(campaigns.map(c=>c.id)).size!==campaigns.length)return null;
  const now=Date.now();
  if(now<checkedAt||now-checkedAt>60000)return null;
  // Sin procedencia registrada por Brain, ninguna de las campañas existentes es una copia.
  const isolatedIds:string[]=[];
  // El coste del borrador solo está definido en EUR. No devolver identificadores al navegador.
  const draft=analysis&&entity.currencyCode==='EUR'?pausedPlan({trial:allowedCustomer,analysis},
    {customer,campaigns,checkedAt},'Brain-LAB-'+randomBytes(12).toString('hex'),now):null;
  return {count:campaigns.length,plannedResources:draft?.mutateOperations.length??0,checks:cases.map(({id})=>({id,reason:trialPreflight(id,{
    allowedCustomer,customer,sourceCustomer,targetId,campaigns,isolatedIds,checkedAt
  },now)}))};
}
