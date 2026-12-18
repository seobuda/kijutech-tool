import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { tenants } from '@/lib/db/schema';
import { connectionFor } from '@/lib/ads/settings';
import { AdsApiError,runQuery } from '@/lib/ads/client';
import { Q,execq } from '@/lib/ads/queries';
import { DQX } from '@/lib/ads/detail-queries';
import { addDays,zonedDay } from '@/lib/ads/rules';
import { trialEvidence } from '@/lib/ads/execution/trial-evidence';
import { trialTarget } from '@/lib/ads/execution/trial-target';
import { SNAPSHOT_GAQL as S, type SnapshotQuery, SnapshotError, budgetIdsFromCampaignRows,parseSnapshot } from '@/lib/ads/transport/snapshot';
import { upsertAccount,updateAccount } from '@/lib/ads/store';

let step='config';
async function inspect(){
  const url=new URL(process.env.POSTGRES_URL!);
  const trial=process.env.ADS_TRIAL_CUSTOMER,analysis=process.env.ADS_ANALYSIS_CUSTOMER;
  if(url.hostname!=='ads17_db'||url.pathname!=='/kiju_ads_test_f65e084d'||url.search||
    process.env.BASE_URL!=='http://127.0.0.1:3217'||!trial||!trialTarget({trial,analysis},trial))throw Error();
  const [tenant]=await db.select({id:tenants.id}).from(tenants).where(eq(tenants.slug,'kijutech'));
  const {conn}=await connectionFor(tenant.id);
  if(!conn||conn.mode!=='oauth'||conn.mccId!==process.env.ADS_LOCAL_MANAGER)throw Error();
  const read=(query:SnapshotQuery)=>{
    step=query.part;
    return runQuery(conn,trial,execq(query.key,query.gaql));
  };
  step='account';
  const identity=await runQuery(conn,trial,Q.customer());
  const c=identity[0]?.customer as Record<string,unknown>;
  if(identity.length!==1||c?.id!==trial||c.manager!==false||c.testAccount!==false||c.status!=='ENABLED'||c.currencyCode!=='EUR')throw Error();
  const customer=await read(S.customer());
  const campaigns=await read(S.campaigns());
  if(!campaigns.length||campaigns.some(r=>(r.campaign as Record<string,unknown>)?.status!=='PAUSED'))throw Error();
  const budgets=await read(S.budgets(budgetIdsFromCampaignRows(trial,campaigns)));
  const criteria=await read(S.criteria());
  const adGroups=await read(S.adGroups());
  const conversionActions=await read(S.conversionActions());
  step='parse';
  const snapshot=parseSnapshot({tenantId:tenant.id,customerId:trial,clientId:'',accountId:''},
    {customer,campaigns,budgets,criteria,adGroups,conversionActions},{now:new Date(),live:true});
  step='local';
  const {account}=await upsertAccount(tenant.id,{customerId:trial,name:'Laboratorio Ads',currency:snapshot.currency,
    timeZone:typeof c.timeZone==='string'?c.timeZone:null,status:'ENABLED',isTest:false,simulated:false});
  await updateAccount(tenant.id,account.id,{tracked:true});
  if(typeof c.timeZone!=='string')throw Error();
  const to=addDays(zonedDay(new Date(),c.timeZone),-1),from=addDays(to,-89);
  step='segments';
  const segments=await runQuery(conn,trial,DQX.segmentDaily(from,to));
  const evidence=trialEvidence(segments,snapshot.campaigns.map(c=>c.id),from,to);
  if(!evidence)throw Error();
  console.log({from,to,withHistory:evidence.length,days:evidence.map(c=>c.days),
    byDevice:evidence.reduce((sum,c)=>sum+c.devices.length,0),
    byNetwork:evidence.reduce((sum,c)=>sum+c.networks.length,0)});
  console.log({paused:snapshot.campaigns.length,budgets:snapshot.budgets.length,criteria:criteria.length,
    groups:snapshot.adGroups.length,conversionActions:snapshot.conversionActions.length});
}
inspect().then(()=>process.exit(0)).catch(e=>{
  console.error(step,e instanceof AdsApiError||e instanceof SnapshotError?e.code:'bloqueado');
  process.exit(1);
});
