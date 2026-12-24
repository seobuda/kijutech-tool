import 'server-only';
import { readAdditional } from '@/lib/ads/ppc-more-read';
import { z } from 'zod';
import { runQuery, type AdsConnection } from '@/lib/ads/client';
import { execq, type ExecSnapshotQueryKey } from '@/lib/ads/queries';
import type { PpcInventory } from '@/lib/ads/ppc-types';

const id = z.string().regex(/^[1-9]\d{0,18}$/);
const label = z.string().trim().min(1);
const status = z.enum(['ENABLED','PAUSED']);
const bid = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().safe()).optional().transform(n=>(n??0)/1e6);
const modifier = z.number().finite().min(0).max(10).optional().default(1);
const fail = ():never=>{throw new Error('Inventario incompleto o incompatible. Revisa los recursos en Google Ads.');};
function ensure(ok:unknown): asserts ok { if(!ok) fail(); }
function unique(items:string[]){ensure(items.length===new Set(items).size);}
function reader(conn:AdsConnection, customer:string){
  ensure(/^\d{10}$/.test(customer) && typeof customer==='string' && conn.mode!=='sim');
  return async <T extends z.ZodTypeAny>(key:ExecSnapshotQueryKey,sql:string,schema:T,max=5000):Promise<z.output<T>[]>=>{
    const rows=await runQuery(conn,customer,execq(key,sql+' LIMIT '+(max+1)),{person:true});
    ensure(Array.isArray(rows)&&rows.length<=max);
    return rows.map(row=>{
      const parsed=schema.safeParse(row);
      return parsed.success?parsed.data:fail();
    });
  };
}

async function geoNames(read:ReturnType<typeof reader>,ids:string[],active=false){
  const names=new Map<string,string>();
  if(!ids.length)return names;
  ensure(ids.length<=200 && ids.every(v=>id.safeParse(v).success));
  const result=await read('exec_snapshot_criteria',
    'SELECT geo_target_constant.id, geo_target_constant.canonical_name, geo_target_constant.status FROM geo_target_constant WHERE geo_target_constant.id IN ('+ids.join(',')+')',
    z.object({geoTargetConstant:z.object({id,canonicalName:label,status:label})}),ids.length);
  for(const {geoTargetConstant:g} of result){
    ensure(ids.includes(g.id)&&(!active||g.status==='ENABLED'));
    names.set(g.id,g.canonicalName);
  }
  ensure(names.size===ids.length);
  return names;
}

export async function resolvePpcName(conn:AdsConnection,customer:string,op:number,value:string):Promise<string>{
  ensure(id.safeParse(value).success);
  const read=reader(conn,customer);
  if(op===9||op===10)return (await geoNames(read,[value],true)).get(value)??fail();
  ensure(op===30);
  const rows=await read('exec_snapshot_criteria',
    'SELECT mobile_app_category_constant.id, mobile_app_category_constant.name FROM mobile_app_category_constant WHERE mobile_app_category_constant.id = '+value,
    z.object({mobileAppCategoryConstant:z.object({id:z.union([id,z.number().int().safe().positive()]).refine(x=>String(x)===value),name:label})}),1);
  return rows[0]?.mobileAppCategoryConstant.name??fail();
}

export async function readPpc(conn:AdsConnection,customer:string,campaignId?:string,op=0):Promise<PpcInventory>{
  const read=reader(conn,customer);
  if(campaignId!==undefined)ensure(id.safeParse(campaignId).success);
  const root='customers/'+customer;
  const [account]=await read('exec_snapshot_customer',
    'SELECT customer.id,customer.currency_code,customer.time_zone,customer.manager,customer.status FROM customer',
    z.object({customer:z.object({id:z.literal(customer),manager:z.literal(false),status:z.literal('ENABLED'),currencyCode:z.string().regex(/^[A-Z]{3}$/),timeZone:label})}),1);
  ensure(account);
  const data:PpcInventory={customerId:customer,exclusions:[],currency:account.customer.currencyCode,timeZone:account.customer.timeZone,
    campaigns:[],groups:[],keywords:[],negatives:[],ads:[],locations:[],devices:[],schedule:[],placements:[],appCategories:[]};
  const where=campaignId?' AND campaign.id = '+campaignId:'';
  if(op===31){
    const pm=await read('exec_snapshot_campaigns',`SELECT campaign.id,campaign.resource_name,campaign.status,campaign.name FROM campaign WHERE campaign.advertising_channel_type='PERFORMANCE_MAX' AND campaign.status IN ('ENABLED','PAUSED')`+where,z.object({campaign:z.object({id,resourceName:label,status,name:label})}),campaignId?1:500);
    data.channel='PERFORMANCE_MAX';
    data.campaigns=pm.map(({campaign:c})=>{
      ensure(c.resourceName===root+'/campaigns/'+c.id&&(!campaignId||c.id===campaignId));
      return {...c,manualCpc:false,presence:false,partners:false,display:false};
    });
    if(campaignId){ensure(pm.length===1);await readAdditional(conn,customer,campaignId,op,data);}
    return data;
  }
  const list=await read('exec_snapshot_campaigns',
    `SELECT campaign.id,campaign.resource_name,campaign.status,campaign.name,campaign.advertising_channel_type,
     campaign.bidding_strategy_type,campaign.geo_target_type_setting.positive_geo_target_type,
     campaign.network_settings.target_search_network,campaign.network_settings.target_content_network
     FROM campaign WHERE campaign.advertising_channel_type = 'SEARCH' AND campaign.status IN ('ENABLED','PAUSED')`+where,
    z.object({campaign:z.object({id,resourceName:label,status,name:label,advertisingChannelType:z.literal('SEARCH'),biddingStrategyType:label,
      geoTargetTypeSetting:z.object({positiveGeoTargetType:z.enum(['PRESENCE','PRESENCE_OR_INTEREST','SEARCH_INTEREST'])}),
      networkSettings:z.object({targetSearchNetwork:z.boolean(),targetContentNetwork:z.boolean()})})}),campaignId?1:500);
  for(const {campaign:c} of list){
    ensure(c.resourceName===root+'/campaigns/'+c.id&&(!campaignId||c.id===campaignId));
    data.campaigns.push({id:c.id,name:c.name,status:c.status,manualCpc:c.biddingStrategyType==='MANUAL_CPC',
      presence:c.geoTargetTypeSetting.positiveGeoTargetType==='PRESENCE',partners:c.networkSettings.targetSearchNetwork,display:c.networkSettings.targetContentNetwork});
  }
  unique(data.campaigns.map(c=>c.id));
  data.campaigns.sort((a,b)=>a.id.localeCompare(b.id));
  if(!campaignId)return data;
  ensure(list.length===1);
  if(op!==0)await readAdditional(conn,customer,campaignId,op,data);
  if([23,32,33,34,35,36,37,38,39,42,43,44,56,59,60,61,65].includes(op))return data;
  const campaign=z.object({resourceName:z.literal(root+'/campaigns/'+campaignId)});
  const groups=await read('exec_snapshot_adGroups',
    "SELECT campaign.resource_name,ad_group.id,ad_group.resource_name,ad_group.status,ad_group.name,ad_group.cpc_bid_micros FROM ad_group WHERE ad_group.status != 'REMOVED'"+where,
    z.object({campaign,adGroup:z.object({id,resourceName:label,name:label,status,cpcBidMicros:bid})}));
  const groupIds=new Set<string>();
  for(const {adGroup:g} of groups){
    ensure(g.resourceName===root+'/adGroups/'+g.id&&!groupIds.has(g.id));
    groupIds.add(g.id);
    data.groups.push({id:g.id,name:g.name,status:g.status,bid:g.cpcBidMicros});
  }
  const adGroup=z.object({id:id.refine(v=>groupIds.has(v))});
  const kw=await read('exec_snapshot_criteria',
    `SELECT campaign.resource_name, ad_group.id,ad_group_criterion.resource_name,ad_group_criterion.criterion_id,
     ad_group_criterion.final_urls,ad_group_criterion.negative,ad_group_criterion.status,ad_group_criterion.cpc_bid_micros,
     ad_group_criterion.keyword.text,ad_group_criterion.keyword.match_type
     FROM ad_group_criterion WHERE ad_group_criterion.type='KEYWORD' AND ad_group_criterion.status!='REMOVED' AND ad_group.status!='REMOVED'`+where,
    z.object({campaign,adGroup,adGroupCriterion:z.object({resourceName:label,criterionId:id,finalUrls:z.array(label).optional(),negative:z.boolean(),status,cpcBidMicros:bid,
      keyword:z.object({text:label,matchType:z.enum(['PHRASE','BROAD','EXACT'])})})}));
  unique(kw.map(r=>r.adGroupCriterion.resourceName));
  for(const {adGroup:g,adGroupCriterion:k} of kw){
    ensure(k.resourceName===root+'/adGroupCriteria/'+g.id+'~'+k.criterionId);
    if(k.negative)data.negatives.push(k.keyword.text);
    else data.keywords.push({id:k.criterionId,groupId:g.id,text:k.keyword.text,...(k.finalUrls?{urls:k.finalUrls}:{}),match:k.keyword.matchType,bid:k.cpcBidMicros,status:k.status});
  }
  const textAssets=z.array(z.object({text:label})).transform(xs=>xs.map(x=>x.text));
  const ads=await read('exec_snapshot_adGroups',
    `SELECT campaign.resource_name,ad_group.id,ad_group_ad.resource_name,ad_group_ad.status,ad_group_ad.ad.id,ad_group_ad.ad.final_urls,ad_group_ad.policy_summary.approval_status,ad_group_ad.policy_summary.policy_topic_entries,
     ad_group_ad.ad.responsive_search_ad.headlines,ad_group_ad.ad.responsive_search_ad.descriptions
     FROM ad_group_ad WHERE ad_group_ad.ad.type='RESPONSIVE_SEARCH_AD' AND ad_group_ad.status!='REMOVED' AND ad_group.status!='REMOVED'`+where,
    z.object({campaign,adGroup,adGroupAd:z.object({resourceName:label,status,policySummary:z.object({approvalStatus:label.optional(),policyTopicEntries:z.array(z.object({topic:label})).optional()}).optional(),ad:z.object({id,finalUrls:z.array(label).length(1),
      responsiveSearchAd:z.object({headlines:textAssets,descriptions:textAssets})})})}));
  unique(ads.map(r=>r.adGroupAd.resourceName));
  for(const {adGroup:g,adGroupAd:a} of ads){
    ensure(a.resourceName===root+'/adGroupAds/'+g.id+'~'+a.ad.id);
    data.ads.push({id:a.ad.id,groupId:g.id,status:a.status,url:a.ad.finalUrls[0],...(a.policySummary?.approvalStatus==='DISAPPROVED'&&a.policySummary.policyTopicEntries?.length&&a.policySummary.policyTopicEntries.every(t=>/^(?:CAPITALIZATION|PUNCTUATION_AND_SYMBOLS|EXCESSIVE_CAPITALIZATION|REPETITION|EDITORIAL|SPELLING_AND_GRAMMAR)$/.test(t.topic))?{rejected:true}:{}),...a.ad.responsiveSearchAd});
  }
  const criteria=await read('exec_snapshot_criteria',
    `SELECT campaign.resource_name,campaign_criterion.resource_name,campaign_criterion.criterion_id,campaign_criterion.type,
     campaign_criterion.negative,campaign_criterion.bid_modifier,campaign_criterion.location.geo_target_constant,
     campaign_criterion.device.type,campaign_criterion.keyword.text,campaign_criterion.keyword.match_type,campaign_criterion.placement.url,
     campaign_criterion.mobile_app_category.mobile_app_category_constant,campaign_criterion.ad_schedule.day_of_week,
     campaign_criterion.ad_schedule.start_hour,campaign_criterion.ad_schedule.end_hour,
     campaign_criterion.ad_schedule.start_minute,campaign_criterion.ad_schedule.end_minute
     FROM campaign_criterion WHERE campaign_criterion.status='ENABLED'
     AND campaign_criterion.type IN ('KEYWORD','DEVICE','LOCATION','AD_SCHEDULE','PLACEMENT','MOBILE_APP_CATEGORY')`+where,
    z.object({campaign,campaignCriterion:z.object({resourceName:label,criterionId:id,type:label,negative:z.boolean(),bidModifier:modifier,
      location:z.object({geoTargetConstant:label}).optional(),device:z.object({type:label}).optional(),
      keyword:z.object({text:label,matchType:label}).optional(),placement:z.object({url:label}).optional(),
      mobileAppCategory:z.object({mobileAppCategoryConstant:label}).optional(),
      adSchedule:z.object({dayOfWeek:z.enum(['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']),
        startHour:z.number().int().min(0).max(23),endHour:z.number().int().min(1).max(24),
        startMinute:z.literal('ZERO'),endMinute:z.literal('ZERO')}).optional()})}));
  unique(criteria.map(r=>r.campaignCriterion.resourceName));
  for(const {campaignCriterion:c} of criteria){
    const key=c.criterionId;
    ensure(c.resourceName===root+'/campaignCriteria/'+campaignId+'~'+key);
    switch(c.type){
      case 'AD_SCHEDULE': {
        const a=c.adSchedule;
        ensure(!c.negative&&a&&a.startHour<a.endHour);
        data.schedule.push({day:a.dayOfWeek,start:a.startHour,end:a.endHour,bidModifier:c.bidModifier,criterionId:key});
        break;
      }
      case 'DEVICE':
        ensure(!c.negative&&c.device);
        data.devices.push({id:key,device:c.device.type,modifier:c.bidModifier});
        break;
      case 'LOCATION': {
        const geoId=c.location?.geoTargetConstant.match(/^geoTargetConstants\/([1-9]\d{0,18})$/)?.[1];
        ensure(geoId);
        data.locations.push({id:key,geoId,name:'',negative:c.negative,modifier:c.bidModifier});
        break;
      }
      case 'KEYWORD':
        ensure(c.negative&&c.keyword);
        data.negatives.push(c.keyword.text);
        data.exclusions!.push({id:key,kind:c.type,value:c.keyword.text,match:c.keyword.matchType});
        break;
      case 'PLACEMENT':
        ensure(c.negative&&c.placement);
        data.placements.push(c.placement.url);
        data.exclusions!.push({id:key,kind:c.type,value:c.placement.url});
        break;
      case 'MOBILE_APP_CATEGORY':
        ensure(c.negative);
        data.appCategories.push(c.mobileAppCategory?.mobileAppCategoryConstant.match(/^mobileAppCategoryConstants\/([1-9]\d{0,18})$/)?.[1]??fail());
        data.exclusions!.push({id:key,kind:c.type,value:data.appCategories[data.appCategories.length-1]});
        break;
      default: fail();
    }
  }
  data.exclusions!.sort((a,b)=>a.id.localeCompare(b.id));
  unique(data.devices.map(d=>d.device));
  const names=await geoNames(read,[...new Set(data.locations.map(l=>l.geoId))]);
  for(const l of data.locations) l.name=names.get(l.geoId)??fail();
  const links=await read('exec_snapshot_criteria',
    "SELECT campaign.resource_name,shared_set.id,shared_set.resource_name FROM campaign_shared_set WHERE shared_set.type='NEGATIVE_KEYWORDS' AND campaign_shared_set.status='ENABLED'"+where,
    z.object({campaign,sharedSet:z.object({id,resourceName:label})}),100);
  const sets=links.map(({sharedSet:s})=>{
    ensure(s.resourceName===root+'/sharedSets/'+s.id);
    return s.id;
  });
  unique(sets);
  if(sets.length){
    const shared=await read('exec_snapshot_criteria',
      "SELECT shared_set.resource_name, shared_criterion.keyword.text FROM shared_criterion WHERE shared_criterion.type='KEYWORD' AND shared_set.id IN ("+sets.join(',')+')',
      z.object({sharedSet:z.object({resourceName:label}),sharedCriterion:z.object({keyword:z.object({text:label})})}));
    for(const row of shared){
      ensure(sets.some(s=>row.sharedSet.resourceName===root+'/sharedSets/'+s));
      data.negatives.push(row.sharedCriterion.keyword.text);
    }
  }
  for(const items of [data.groups,data.keywords,data.ads,data.locations,data.devices,data.schedule,data.placements,data.appCategories,data.negatives])
    items.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return data;
}
