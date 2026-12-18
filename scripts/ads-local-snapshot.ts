import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { tenants } from '@/lib/db/schema';
import { connectionFor } from '@/lib/ads/settings';
import { AdsApiError,runQuery } from '@/lib/ads/client';
import { Q,execq } from '@/lib/ads/queries';
import { TQ } from '@/lib/ads/term-queries';
import { DQX } from '@/lib/ads/detail-queries';
import { PQ,parseSegments,parsePlanGeoNames } from '@/lib/ads/plan-queries';
import { verifiedCountries } from '@/lib/ads/execution/trial-coverage';
import { segmentSummary } from '@/lib/ads/execution/segment-summary';
import { nightContext } from '@/lib/ads/execution/night-context';
import { addDays,zonedDay } from '@/lib/ads/rules';
import { trialEvidence } from '@/lib/ads/execution/trial-evidence';
import { historicalReplay } from '@/lib/ads/execution/historical-replay';
import { trialSignals } from '@/lib/ads/execution/trial-signals';
import { readDeviceIds,deviceChecks } from '@/lib/ads/execution/trial-devices';
import { trialReceipt,trialCreationProof } from '@/lib/ads/write-store';
import { opsHash } from '@/lib/ads/write-rules';
import { trialReadback } from '@/lib/ads/execution/trial-readback';
import { trialPreflight } from '@/lib/ads/execution/trial';
import cases from '@/lib/ads/execution/cases.json';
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
  const checkedAt=Date.now();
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
  step='receipt';
  const write=await trialReceipt(tenant.id,account.id);
  if(write){
    if(!write.confirmationId)throw Error();
    const receipt=await trialCreationProof(tenant.id,account.id,write.confirmationId);
    if(!receipt||receipt.customerId!==trial||receipt.writeId!==write.id||
      receipt.userId!==write.confirmedBy||opsHash(receipt.operations)!==receipt.opsHash)throw Error();
    const originals=(receipt.context.before as {campaigns:{id:string}[]}).campaigns.map(x=>x.id);
    const {campaign,group,budget}=write.resources;
    const targetId=campaign.split('/').pop()!;
    const groups=adGroups.filter(r=>(r.adGroup as Record<string,unknown>).campaign===campaign);
    const refs=await runQuery(conn,trial,Q.budgets());
    if(!trialReadback(trial,String(receipt.context.label),originals,{campaign,group,budget},campaigns,groups,refs))throw Error();
    step='preflight';
    const scope={allowedCustomer:trial,customer:trial,sourceCustomer:trial,checkedAt,
      campaigns:snapshot.campaigns,targetId,isolatedIds:[targetId]};
    const now=Date.now();
    if(now-checkedAt>60_000 || cases.length!==65 || new Set(cases.map(c=>c.id)).size!==65)throw Error();
    const previews=cases.filter(({id})=>trialPreflight(id,scope,now)===null);
    if(!previews.length||originals.some(id=>cases.some(c=>!trialPreflight(c.id,{...scope,targetId:id},now))))throw Error();
    console.log({verifiedPausedCopy:true,originalsProtected:originals.length,checksPerTarget:cases.length,
      eligibleForPreview:previews.length,excluded:cases.length-previews.length});
    step='devices';
    const own=criteria.filter(r=>(r.campaign as Record<string,unknown>).id===targetId);
    const ids=readDeviceIds(own,trial,targetId);
    console.log({devicePreviews:deviceChecks(trial,targetId,ids).length});
    step='countries';
    const countries=parsePlanGeoNames(await runQuery(conn,trial,PQ.geoNames(['2724','2620'])));
    console.log({coverageReady:own.length===3&&verifiedCountries(countries)});
    step='inventory';
    const groupId=group.split('/').pop()!;
    if(![targetId,groupId].every(v=>/^[1-9]\d{0,18}$/.test(v)))throw Error();
    const keywords=await runQuery(conn,trial,TQ.trialKeywords(targetId,groupId));
    const ads=(await runQuery(conn,trial,Q.adPolicies())).filter(r=>
      (r.campaign as Record<string,unknown>).id===targetId && (r.adGroup as Record<string,unknown>).id===groupId);
    console.log({copyKeywords:keywords.length,copyAds:ads.length,
      copyLocations:own.filter(r=>(r.campaignCriterion as Record<string,unknown>).type==='LOCATION').length});
  }
  if(typeof c.timeZone!=='string')throw Error();
  const to=addDays(zonedDay(new Date(),c.timeZone),-1),from=addDays(to,-89);
  step='segments';
  const segments=await runQuery(conn,trial,DQX.segmentDaily(from,to));
  const evidence=trialEvidence(segments,snapshot.campaigns.map(c=>c.id),from,to);
  if(!evidence)throw Error();
  const replay=historicalReplay(segments,snapshot.campaigns.map(c=>c.id),from,to);
  if(!replay)throw Error();
  console.log({observedCPA:replay.filter(r=>r.cutoff).map(r=>[r.before?.days,r.after?.days,r.comparison]),
    noComparison:replay.filter(r=>!r.cutoff).length});
  step='hours';
  const rawHours=await runQuery(conn,trial,PQ.segments(from,to,'pausedTrial'));
  const hours=parseSegments(rawHours,'micros');
  if(hours.some(h=>!evidence.some(c=>c.id===h.campaignNativeId)))throw Error();
  const compared=evidence.map(c=>{
    const hourly=segmentSummary(hours,c.id);
    if(!hourly)return {matched:false,night:false};
    const t=hourly.total;
    const matched=t.clicks===c.clicks&&Math.round(t.spend*1e6)===Math.round(c.spend*1e6)
      &&Math.abs(t.conversions-c.conversions)<0.001;
    const night=matched?nightContext(hours,c.id):null;
    if(night&&t.spend>0)console.log({nightSpendPercent:Math.round(night.cost/t.spend*10000)/100,
      nightClicks:night.clicks,nightConversions:night.conversions});
    return {matched,night:night!==null};
  });
  console.log({hourlyMatched:compared.filter(x=>x.matched).length,
    hourlyUnverified:compared.filter(x=>!x.matched).length,withNightRows:compared.filter(x=>x.night).length});
  const reports=evidence.flatMap(c=>{
    const settings=snapshot.campaigns.find(x=>x.id===c.id);
    if(!settings)throw Error();
    const report=trialSignals(c,settings);
    return report?[report]:[];
  });
  console.log({searchCampaigns:reports.length,withoutMeasurementAudit:reports.filter(r=>!r.reliable).length,
    networksUnder30Days:reports.reduce((n,r)=>n+r.networksUnder30Days,0),
    historicalCandidates:reports.reduce((n,r)=>n+r.historicalCandidates.length,0)});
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
