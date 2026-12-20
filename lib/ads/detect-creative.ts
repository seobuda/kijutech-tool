import {and,eq,gte,lte,inArray} from 'drizzle-orm';
import type {AssetCoverage,AssetPerfRow} from '@/lib/ads/plan-queries';
import type {Detection} from '@/lib/ads/detect-types';
import {day} from '@/lib/ads/format';

export type ActiveCampaign={native:string;name:string|null;channel:string|null;strategy:string|null};
export type CreativeInput={campaigns:ActiveCampaign[];coverage?:AssetCoverage;assets?:AssetPerfRow[];since:Record<string,string>;at?:Date;performanceAt?:Date};

export function creativeReviews(account:string,input:CreativeInput):Detection[]{
  const out:Detection[]=[];
  for(const c of input.campaigns){
    if(c.channel!=='SEARCH')continue;
    const label=c.name||c.native;
    const common={source:'Anuncios y recursos',priority:2,campaignId:c.native,action:'Revisar anuncios',
      href:'/dashboard/ads/cuentas/'+account+'/rendimiento?nivel=anuncios'};
    const cov=input.coverage;
    if(cov&&input.at&&Array.isArray(cov.customer)&&Array.isArray(cov.campaign)){
      const n=cov.customer.filter(f=>f==='CALLOUT').length+cov.campaign.filter(r=>r.campaignNativeId===c.native&&r.field==='CALLOUT').length;
      if(n<4)out.push({...common,id:'callouts:'+c.native,ops:[51],title:label+' · Revisar textos destacados',
        period:day(input.at.toISOString()),action:'Ver recursos',href:'/dashboard/ads/cuentas/'+account+'/planificacion?vista=dinero',
        detail:n+' vínculos activos entre cuenta y campaña. Comprueba los grupos de anuncios y las aprobaciones antes de añadir destacados.'});
    }
    const at=input.performanceAt;
    if(!at||!Array.isArray(input.assets))continue;
    for(const [field,op,text] of [['HEADLINE',48,'titulares'],['DESCRIPTION',49,'descripciones']] as const){
      const ids=new Set(input.assets.filter(r=>r.campaignNativeId===c.native&&r.field===field&&r.label==='LOW'
        &&r.impressions>=200&&Date.parse(input.since[r.adGroupNativeId+'~'+r.assetId])<=+at-30*86400000).map(r=>r.assetId));
      if(ids.size)out.push({...common,id:'asset:'+op+':'+c.native,ops:[op],period:day(at.toISOString()),title:label+' · Revisar '+text,
        detail:'Recursos con rendimiento bajo durante al menos 30 días · '+ids.size+'. Contrasta el mensaje con la ficha antes de proponer cambios.'});
    }
  }
  return out;
}

export async function activeInventory(tenantId:string,accountId:string,now:Date){
  const {db}=await import('@/lib/db/drizzle');
  const {adsCampaigns:c,adsAccounts:a}=await import('@/lib/db/schema');
  return db.select({native:c.nativeId,name:c.name,channel:c.channelType,strategy:c.biddingStrategyType}).from(c)
    .innerJoin(a,and(eq(c.accountId,a.id),eq(a.tenantId,tenantId),eq(a.isTest,false),eq(a.simulated,false),eq(a.tracked,true),eq(a.status,'ENABLED'),eq(a.platform,'google')))
    .where(and(eq(c.tenantId,tenantId),eq(c.accountId,accountId),eq(c.platform,'google'),eq(c.status,'ENABLED'),
      gte(c.lastSeenAt,new Date(+now-7*86400000)),lte(c.lastSeenAt,now)));
}

export async function detectCreative(tenant:string,account:string,now:Date,campaigns:ActiveCampaign[]){
  if(!campaigns.some(c=>c.channel==='SEARCH'))return [];
  const {db}=await import('@/lib/db/drizzle');
  const {adsPlanData:p}=await import('@/lib/db/schema');
  const {getPlanAccount}=await import('@/lib/ads/plan-store');
  const [rows,pa]=await Promise.all([
    db.select({kind:p.kind,data:p.data,at:p.syncedAt}).from(p).where(and(eq(p.tenantId,tenant),eq(p.accountId,account),eq(p.ok,true),
      inArray(p.kind,['recursos_cobertura','recursos_rendimiento']),gte(p.syncedAt,new Date(+now-7*86400000)),lte(p.syncedAt,now))),
    getPlanAccount(tenant,account)]);
  const cov=rows.find(r=>r.kind==='recursos_cobertura'),perf=rows.find(r=>r.kind==='recursos_rendimiento');
  return creativeReviews(account,{campaigns,coverage:cov?.data as AssetCoverage|undefined,at:cov?.at,assets:perf?.data as AssetPerfRow[]|undefined,
    performanceAt:perf?.at,since:(pa?.state as {lowSince?:Record<string,string>}|null)?.lowSince??{}});
}
