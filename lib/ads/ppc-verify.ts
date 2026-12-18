import { isDeepStrictEqual as same } from 'node:util';
import { buildPpc } from '@/lib/ads/ppc-plan';
import type { PpcInput, PpcInventory } from '@/lib/ads/ppc-types';

type Op=Record<string,unknown>;
function only<T>(list:T[],predicate:(x:T)=>boolean):T{
  const found=list.filter(predicate);
  if(found.length!==1)throw new Error('Recurso inexistente o ambiguo');
  return found[0];
}
function native(value:unknown):value is string {
  return typeof value==='string'&&/^[1-9]\d{0,18}$/.test(value);
}
function created(resource:string,prefix:string){
  const suffix=resource.slice(prefix.length);
  if(!resource.startsWith(prefix)||!native(suffix))throw new Error('Recurso incorrecto');
  return suffix;
}
const close=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-7;
const norm=(s:string)=>s.toLowerCase().trim().replace(/\s+/g,' ');

/** Cada elemento del recibo debe corresponder al efecto visto en una lectura nueva del mismo cliente. */
export function verifiedPpc(input:PpcInput,before:PpcInventory,after:PpcInventory,operations:Op[],resources:string[]):boolean{
  try {
    const {op,campaignId,groupId,criterionId,adId}=input;
    const customer=before.customerId;
    if(!customer||!/^\d{10}$/.test(customer)||customer!==after.customerId||!native(campaignId)||
       before.currency!==after.currency||before.timeZone!==after.timeZone||
       !operations.length||operations.length!==resources.length||new Set(resources).size!==resources.length)return false;
    // Los nombres de las constantes solo afectan a la descripción. Los IDs y la mutación
    // se reconstruyen a partir de los datos originales para detectar recibos cruzados.
    const resolved=op===30?input.appCategoryId:input.geoId;
    if(!same(buildPpc(customer,input,before,resolved).operations,operations))return false;
    const prev=only(before.campaigns,c=>c.id===campaignId);
    const camp=only(after.campaigns,c=>c.id===campaignId);
    if(!['ENABLED','PAUSED'].includes(prev.status)||prev.status!==camp.status||prev.manualCpc!==camp.manualCpc)return false;
    const root='customers/'+customer;
    const campaign=root+'/campaigns/'+campaignId;
    const criteria=root+'/campaignCriteria/'+campaignId+'~';
    const group=root+'/adGroups/'+groupId;
    const keywords=root+'/adGroupCriteria/'+groupId+'~';
    const ads=root+'/adGroupAds/'+groupId+'~';
    const receipt=resources[0];
    const update=(kind:string,resourceName:string,fields:Op,updateMask:string,n=0)=>
      resources[n]===resourceName&&same(operations[n],{[kind+'Operation']:{update:{resourceName,...fields},updateMask}});
    const create=(kind:string,fields:Op,n=0)=>same(operations[n],{[kind+'Operation']:{create:fields}});
    if([1,2,3,6].includes(op)){
      const n=before.schedule.length;
      if(!after.schedule.length||operations.length!==n+after.schedule.length)return false;
      const removed=new Set(before.schedule.map(s=>criteria+s.criterionId));
      if(removed.size!==n)return false;
      return resources.every((resource,i)=>{
        if(i<n)return removed.has(resource)&&same(operations[i],{campaignCriterionOperation:{remove:resource}});
        const key=created(resource,criteria);
        const s=only(after.schedule,x=>x.criterionId===key);
        const base={campaign,adSchedule:{dayOfWeek:s.day,startHour:s.start,startMinute:'ZERO',endHour:s.end,endMinute:'ZERO'}};
        return create('campaignCriterion',{...base,bidModifier:s.bidModifier??1},i)||
          ((s.bidModifier??1)===1&&create('campaignCriterion',base,i));
      });
    }
    if(operations.length!==(op===21?2:1))return false;
    switch(op){
      case 7:return !prev.presence&&camp.presence&&update('campaign',campaign,{geoTargetTypeSetting:{positiveGeoTargetType:'PRESENCE'}},'geoTargetTypeSetting.positiveGeoTargetType');
      case 27:return prev.partners&&!camp.partners&&update('campaign',campaign,{networkSettings:{targetSearchNetwork:false}},'networkSettings.targetSearchNetwork');
      case 28:return prev.display&&!camp.display&&update('campaign',campaign,{networkSettings:{targetContentNetwork:false}},'networkSettings.targetContentNetwork');
      case 8:return native(criterionId)&&receipt===criteria+criterionId&&same(operations[0],{campaignCriterionOperation:{remove:receipt}})&&
        !only(before.locations,l=>l.id===criterionId).negative&&!after.locations.some(l=>l.id===criterionId);
      case 9:case 10:{
        const key=created(receipt,criteria);
        const l=only(after.locations,x=>x.id===key);
        return native(input.geoId)&&l.geoId===input.geoId&&l.negative===(op===9)&&!before.locations.some(x=>x.id===key)&&
          create('campaignCriterion',{campaign,location:{geoTargetConstant:'geoTargetConstants/'+l.geoId},...(op===9?{negative:true}:{})});
      }
      case 11:case 24:case 25:case 26:{
        const device=op===24?'MOBILE':op===25?'DESKTOP':'TABLET';
        const get=(inv:PpcInventory)=>op===11?only(inv.locations,x=>x.id===criterionId&&!x.negative):
          only(inv.devices,x=>x.device===device&&receipt===criteria+x.id);
        const a=get(before),b=get(after);
        if('geoId' in a&&(!('geoId' in b)||a.geoId!==b.geoId))return false;
        const expected=(operations[0].campaignCriterionOperation as {update:{bidModifier:number}}).update.bidModifier;
        return native(b.id)&&a.id===b.id&&!close(a.modifier,b.modifier)&&close(b.modifier,expected)&&
          update('campaignCriterion',criteria+b.id,{bidModifier:expected},'bidModifier');
      }
      case 13:case 14:case 15:case 29:case 30:{
        const key=created(receipt,criteria);
        if(!before.exclusions||before.exclusions.some(x=>x.id===key))return false;
        const e=only(after.exclusions??[],x=>x.id===key);
        const base={campaign,negative:true};
        if(op===29)return e.kind==='PLACEMENT'&&e.value===norm(input.placement!)&&create('campaignCriterion',{...base,placement:{url:e.value}});
        if(op===30)return e.kind==='MOBILE_APP_CATEGORY'&&e.value===input.appCategoryId&&
          create('campaignCriterion',{...base,mobileAppCategory:{mobileAppCategoryConstant:'mobileAppCategoryConstants/'+e.value}});
        return e.kind==='KEYWORD'&&e.match===(op===14?'PHRASE':'EXACT')&&e.value===norm(input.term!)&&
          create('campaignCriterion',{...base,keyword:{text:e.value,matchType:e.match}});
      }
    }
    if(!native(groupId))return false;
    const oldGroup=only(before.groups,g=>g.id===groupId),newGroup=only(after.groups,g=>g.id===groupId);
    if(oldGroup.status!==newGroup.status)return false;
    const findKw=(inv:PpcInventory,key=criterionId)=>only(inv.keywords,k=>k.groupId===groupId&&k.id===key);
    const paused=(n:number)=>native(criterionId)&&findKw(before).status==='ENABLED'&&findKw(after).status==='PAUSED'&&
      update('adGroupCriterion',keywords+criterionId,{status:'PAUSED'},'status',n);
    switch(op){
      case 19:case 21:{
        const key=created(receipt,keywords);
        if(before.keywords.some(k=>k.groupId===groupId&&k.id===key))return false;
        const k=findKw(after,key);
        return create('adGroupCriterion',{adGroup:group,status:k.status,keyword:{text:k.text,matchType:k.match}})&&
          (op===19||paused(1));
      }
      case 20:return paused(0);
      case 40:case 41:case 45:{
        const isKw=op===45;
        if(isKw&&!native(criterionId))return false;
        const a=isKw?findKw(before):oldGroup,b=isKw?findKw(after):newGroup;
        return b.status===a.status&&b.bid>0&&!close(a.bid,b.bid)&&
          update(isKw?'adGroupCriterion':'adGroup',isKw?keywords+criterionId:group,{cpcBidMicros:String(Math.round(b.bid*1e6))},'cpcBidMicros');
      }
      case 47:{
        const get=(inv:PpcInventory)=>only(inv.ads,a=>a.groupId===groupId&&a.id===adId);
        return native(adId)&&get(before).status==='ENABLED'&&get(after).status==='PAUSED'&&
          after.ads.filter(a=>a.groupId===groupId&&a.status==='ENABLED').length>=2&&update('adGroupAd',ads+adId,{status:'PAUSED'},'status');
      }
      case 57:{
        const key=created(receipt,ads);
        const a=only(after.ads,v=>v.id===key&&v.groupId===groupId);
        const texts=(xs:string[])=>xs.map(text=>({text}));
        return !before.ads.some(v=>v.id===key&&v.groupId===groupId)&&a.status==='PAUSED'&&a.url===input.url&&
          create('adGroupAd',{adGroup:group,status:'PAUSED',ad:{finalUrls:[a.url],responsiveSearchAd:{headlines:texts(a.headlines),descriptions:texts(a.descriptions)}}});
      }
      default:return false;
    }
  } catch{return false;}
}
