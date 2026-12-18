import 'server-only';
import { and, eq, gte, lt, gt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsLeadLinks as l, adsDailyCampaign as d, adsCampaigns as c, adsDailyCoverage as cov, type AdsOutcomeRow } from '@/lib/db/schema';
import { addDays, dayClosed, zonedParts, localToUtc } from '@/lib/ads/rules';
import { checkpoints, type Point } from '@/lib/ads/pilot-checkpoints';

import { cohort, type CohortLead } from '@/lib/ads/pilot-cohort';
import { leadGate } from '@/lib/ads/lead-rules';
import { getLeadSettings,getLeadClient,legalOf,switchesOf,SUPPRESSED } from '@/lib/ads/lead-store';

export type BusinessPoint=Point & {business?:ReturnType<typeof cohort>};
type Account = {clientId?:string|null;simulated?:boolean;tracked?:boolean;id:string;tenantId:string;timeZone:string|null};
type Outcome = Pick<AdsOutcomeRow,'id'|'appliedOn'|'tenantId'|'accountId'|'campaignNativeIds'|'sourceKind'>;
async function linkedLeads(a:Account,start:string,now:Date):Promise<CohortLead[]|null>{
  if(a.simulated!==false||!a.tracked||!a.clientId||!a.timeZone)return null;
  const [settings,client]=await Promise.all([getLeadSettings(a.tenantId),getLeadClient(a.tenantId,a.clientId)]);
  if(!leadGate(legalOf(settings),switchesOf(client)).quality)return null;
  const from=localToUtc(start+' 00:00:00',a.timeZone);
  if(!from)return null;
  const rows=await db.select({at:l.submittedAt,campaign:l.campaignNativeId,stage:l.stage}).from(l)
    .where(and(eq(l.tenantId,a.tenantId),eq(l.accountId,a.id),eq(l.clientId,a.clientId),eq(l.platform,'google'),
      eq(l.isTest,false),eq(l.consent,'granted'),gt(l.expiresAt,now),gte(l.submittedAt,from),lt(l.submittedAt,now),
      sql`${l.stageSource} IS DISTINCT FROM ${SUPPRESSED}`));
  return rows.map(r=>({day:zonedParts(r.at,a.timeZone!).date,campaign:r.campaign,stage:r.stage}));
}

export async function pilotChecks(account:Account, outcomes:Outcome[], now=new Date()){
  const result = new Map<string,BusinessPoint[]>();
  if(!account.timeZone || !outcomes.length) return result;
  const zone=account.timeZone;
  const today=zonedParts(now,zone).date;
  const recent=outcomes.filter(o=>o.tenantId===account.tenantId && o.accountId===account.id &&
    o.sourceKind!=='experimento' && o.appliedOn>=addDays(today,-90) && o.appliedOn<=today);
  if(!recent.length)return result;
  const start=addDays(today,-120);
  const [coverage,metrics,known,leads]=await Promise.all([
    db.select({day:cov.day}).from(cov).where(and(eq(cov.tenantId,account.tenantId),eq(cov.accountId,account.id),
      eq(cov.complete,true),gte(cov.day,start),lt(cov.day,today))),
    db.select({day:d.day,campaign:c.nativeId,cost:d.cost,conversions:d.conversions}).from(d)
      .innerJoin(c,and(eq(c.id,d.campaignId),eq(c.accountId,d.accountId),eq(c.tenantId,d.tenantId)))
      .where(and(eq(d.tenantId,account.tenantId),eq(d.accountId,account.id),eq(d.platform,'google'),gte(d.day,start),lt(d.day,today))),
    db.select({id:c.nativeId}).from(c).where(and(eq(c.tenantId,account.tenantId),eq(c.accountId,account.id),eq(c.platform,'google'))),
    linkedLeads(account,start,now).catch(()=>null)
  ]);
  const ids=new Set(known.map(r=>r.id));
  const closed=coverage.filter(r=>dayClosed(r.day,zone,now));
  const cache=new Map<string,ReturnType<typeof totals>>();
  function totals(scope:Set<string>){
    const rows=new Map(closed.map(r=>[r.day,{day:r.day,cost:0,conversions:0,complete:true}]));
    for(const m of metrics){
      const row=rows.get(m.day);
      if(!row || (scope.size && !scope.has(m.campaign)))continue;
      if(m.conversions===null||!(Number(m.conversions)>=0)||!(Number(m.cost)>=0))row.complete=false;
      row.cost+=Number(m.cost);
      row.conversions+=Number(m.conversions);
    }
    return [...rows.values()];
  }
  for(const o of recent){
    const scope=new Set(o.campaignNativeIds);
    if(!ids.size || [...scope].some(x=>!ids.has(x)))continue;
    const key=JSON.stringify([...scope].sort());
    if(!cache.has(key))cache.set(key,totals(scope));
    const daily=cache.get(key)!;
    const points:BusinessPoint[]=checkpoints(o.appliedOn,today,daily);
    if(leads)for(const point of points){
      if(point.state==='futuro'||point.state==='sin_datos')continue;
      const from=addDays(o.appliedOn,1),to=addDays(o.appliedOn,point.day);
      const spend=daily.filter(d=>d.day>=from&&d.day<=to).reduce((t,d)=>t+d.cost,0);
      point.business=cohort(leads,o.campaignNativeIds,from,to,spend);
    }
    result.set(o.id,points);
  }
  return result;
}
