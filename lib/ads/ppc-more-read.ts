import 'server-only';
import {z} from 'zod';
import {runQuery,type AdsConnection} from '@/lib/ads/client';
import {execq} from '@/lib/ads/queries';
import {MORE_PPC_IDS,type PpcInventory} from '@/lib/ads/ppc-types';
import {readMoney} from '@/lib/ads/ppc-money-read';
import {readAssets} from '@/lib/ads/ppc-assets-read';

const id=z.string().regex(/^[1-9]\d{0,18}$/),s=z.string().min(1),b=z.boolean();
export async function readAdditional(conn:AdsConnection,customer:string,campaignId:string,op:number,v:PpcInventory){
 if(!MORE_PPC_IDS.some(x=>x===op))return;
 id.parse(campaignId);
 const root='customers/'+customer;
 const rows=async<T extends z.ZodTypeAny>(sql:string,schema:T):Promise<z.output<T>[]>=>{
   const data=await runQuery(conn,customer,execq('exec_snapshot_criteria',sql+' LIMIT 1001'),{person:true});
   if(data.length>1000)throw new Error('Inventario incompleto, acota la selección.');
   return data.map(r=>schema.parse(r)).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 };
 v.today=new Intl.DateTimeFormat('sv-SE',{timeZone:v.timeZone}).format(new Date());
 if([23,33,34,35,36,37,38,39,42,43,44].includes(op))v.money=await readMoney(conn,customer,v.today);
 if(op===23){
   const brand=v.money?.all.find(y=>y.name==='Marca · '+v.campaigns[0].name+' · '+campaignId);
   if(brand){
     const result=await rows("SELECT ad_group.id,ad_group.cpc_bid_micros,ad_group_criterion.criterion_id,ad_group_criterion.keyword.text FROM ad_group_criterion WHERE campaign.id="+id.parse(brand.id)+" AND ad_group.status='PAUSED' AND ad_group_criterion.status='PAUSED' AND ad_group_criterion.type='KEYWORD' AND ad_group_criterion.negative=FALSE AND ad_group_criterion.keyword.match_type='EXACT'",z.object({adGroup:z.object({id,cpcBidMicros:z.string().regex(/^\d+$/)}),adGroupCriterion:z.object({criterionId:id,keyword:z.object({text:s})})}));
     v.brandWords=result.map(r=>({groupId:r.adGroup.id,id:r.adGroupCriterion.criterionId,text:r.adGroupCriterion.keyword.text,bid:Number(r.adGroup.cpcBidMicros)/1e6}));
   }
 }
 if([4,50,51,52].includes(op))v.assets=await readAssets(conn,customer,campaignId);
 if(op===31){
   const lists=await rows("SELECT shared_set.id,shared_set.name FROM shared_set WHERE shared_set.type='BRANDS' AND shared_set.status='ENABLED'",z.object({sharedSet:z.object({id,name:s})}));
   const excluded=await rows("SELECT campaign_criterion.criterion_id,campaign_criterion.brand_list.shared_set FROM campaign_criterion WHERE campaign.id="+campaignId+" AND campaign_criterion.type='BRAND_LIST' AND campaign_criterion.negative=TRUE AND campaign_criterion.status='ENABLED'",z.object({campaignCriterion:z.object({criterionId:id,brandList:z.object({sharedSet:s})})}));
   v.brands=lists.map(({sharedSet:x})=>{const hit=excluded.find(y=>y.campaignCriterion.brandList.sharedSet===root+'/sharedSets/'+x.id);return {...x,excluded:!!hit,criterion:hit?.campaignCriterion.criterionId}});
   v.search=(await rows("SELECT campaign.id,campaign.name FROM campaign WHERE campaign.advertising_channel_type='SEARCH' AND campaign.status='ENABLED'",z.object({campaign:z.object({id,name:s})}))).map(r=>r.campaign);
 }
 if(op===32){
   const all=await rows("SELECT recommendation_subscription.type,recommendation_subscription.status FROM recommendation_subscription WHERE recommendation_subscription.status IN ('ENABLED','PAUSED')",z.object({recommendationSubscription:z.object({type:s,status:s})}));
   const types=(status:string)=>all.map(r=>r.recommendationSubscription).filter(x=>x.status===status).map(x=>x.type);
   v.subs=types('ENABLED');v.pausedSubs=types('PAUSED');
 }
 if([59,60,65].includes(op)){
   const actions=await rows("SELECT conversion_action.id,conversion_action.name,conversion_action.category,conversion_action.origin,conversion_action.owner_customer,conversion_action.primary_for_goal,conversion_action.counting_type FROM conversion_action WHERE conversion_action.status='ENABLED'",z.object({conversionAction:z.object({id,name:s,category:s,origin:s,ownerCustomer:s.optional(),primaryForGoal:b,countingType:s})}));
   const counts=await rows('SELECT segments.conversion_action,metrics.all_conversions FROM campaign WHERE campaign.id='+campaignId+' AND segments.date DURING LAST_7_DAYS',z.object({segments:z.object({conversionAction:s}),metrics:z.object({allConversions:z.number()})}));
   v.actions=actions.map(r=>r.conversionAction).filter(a=>a.ownerCustomer===root).map(a=>({id:a.id,name:a.name,category:a.category,origin:a.origin,primary:a.primaryForGoal,counting:a.countingType,recent:counts.filter(r=>r.segments.conversionAction===root+'/conversionActions/'+a.id).reduce((n,r)=>n+r.metrics.allConversions,0)}));
   if(op===65)v.goals=(await rows('SELECT campaign_conversion_goal.category,campaign_conversion_goal.origin,campaign_conversion_goal.biddable FROM campaign_conversion_goal WHERE campaign_conversion_goal.campaign=\''+root+'/campaigns/'+campaignId+'\'',z.object({campaignConversionGoal:z.object({category:s,origin:s,biddable:b})}))).map(r=>r.campaignConversionGoal);
 }
 if(op===61){
   const list=await rows("SELECT bidding_data_exclusion.data_exclusion_id,bidding_data_exclusion.start_date_time,bidding_data_exclusion.end_date_time,bidding_data_exclusion.campaigns,bidding_data_exclusion.scope FROM bidding_data_exclusion WHERE bidding_data_exclusion.status='ENABLED'",z.object({biddingDataExclusion:z.object({dataExclusionId:id,startDateTime:s,endDateTime:s,campaigns:z.array(s).optional(),scope:s})}));
   v.outages=list.map(r=>r.biddingDataExclusion).filter(a=>a.scope!=='CAMPAIGN'||a.campaigns?.includes(root+'/campaigns/'+campaignId)).map(a=>({id:a.dataExclusionId,start:a.startDateTime.slice(0,10),end:a.endDateTime.slice(0,10),exact:a.scope==='CAMPAIGN'&&a.campaigns?.length===1&&[a.startDateTime,a.endDateTime].every(t=>t.endsWith(' 00:00:00'))}));
 }
 if([53,58].includes(op)){
   v.experiments=(await rows("SELECT experiment.resource_name,experiment.name,experiment.status,experiment.type FROM experiment WHERE experiment.status IN ('SETUP','INITIATED','ENABLED')",z.object({experiment:z.object({resourceName:s,name:s,status:s,type:s})}))).map(r=>r.experiment);
   v.arms=(await rows('SELECT experiment_arm.resource_name,experiment_arm.experiment,experiment_arm.control,experiment_arm.traffic_split,experiment_arm.campaigns FROM experiment_arm',z.object({experimentArm:z.object({resourceName:s,experiment:s,control:b,trafficSplit:z.coerce.number().int(),campaigns:z.array(s).default([])})}))).map(r=>r.experimentArm);
   v.experiment=v.arms.some(r=>r.campaigns.includes(root+'/campaigns/'+campaignId)&&v.experiments?.some(e=>e.resourceName===r.experiment));
 }
}
