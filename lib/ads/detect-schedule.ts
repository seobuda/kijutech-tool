import {analyzeDays,dayEvidence,rangeIssue,type WindowDays} from '@/lib/ads/adaptive-days';
import { and,eq,gte,lte,sql } from 'drizzle-orm';
import { weekdayReview } from '@/lib/ads/execution/weekdays';
import { diagnose } from '@/lib/ads/execution/detection';
import { addDays,zonedDay } from '@/lib/ads/rules';
import { dayRange } from '@/lib/ads/format';
import type { Detection } from '@/lib/ads/detect-types';

type Hour={hour:number; clicks:number; spend:number; conversions:number|null};
export function bidHours(hours:Hour[],clicks:number,spend:number,conversions:number,manualCpc:boolean,measurementOk:boolean){
  if(!manualCpc||!measurementOk||!clicks||conversions<30||!spend||
    hours.some(h=>h.conversions===null||h.conversions<0||h.spend<0||h.clicks<0)||
    hours.reduce((s,h)=>s+h.clicks,0)!==clicks||
    Math.abs(hours.reduce((s,h)=>s+h.spend,0)-spend)>1||
    Math.abs(hours.reduce((s,h)=>s+Number(h.conversions),0)-conversions)>.1)return [];
  return hours.filter(h=>diagnose({kind:'hour',mature:true,measurementOk,manualCpc,days:84,clicks:h.clicks,
    spend:h.spend,conversions:Number(h.conversions),avgCpc:spend/clicks,avgCvr:conversions/clicks,
    totalConversions:conversions,avgCpa:spend/conversions}).includes(6));
}

export function attention(bands:{label:string;n:number;missed:number}[]){
  const gaps=bands.filter(b=>b.missed>=3&&b.missed<=b.n&&b.missed/b.n>=.2);
  return gaps.length?' Comprueba el horario de atención y los formularios antes de ajustar horarios. '+
    gaps.map(b=>b.label+' · '+b.missed+' de '+b.n+' sin atender').join(', ')+'.':'';
}

export type DayReport={name:string;period:string;issue?:string;details:string[]};
export async function detectSchedule(tenantId:string,accountId:string,now:Date,measurementOk:boolean,cplMax?:number,explore?:{range:WindowDays;reports:DayReport[]},validFrom?:string){
  const out:Detection[]=[];
  if(!measurementOk)return out;
  const {db}=await import('@/lib/db/drizzle');
  const {adsAccounts:a,adsDailyCoverage:v,adsDailyCampaign:d,adsHourlyCampaign:h,adsCampaigns:c}=await import('@/lib/db/schema');
  const [account]=await db.select().from(a).where(and(eq(a.tenantId,tenantId),eq(a.id,accountId)));
  if(!account?.tracked||account.platform!=='google'||account.status!=='ENABLED'||account.simulated||account.isTest||!account.timeZone||!account.currency)return out;
  const today=zonedDay(now,account.timeZone),from=explore?.range.from??addDays(today,-90),to=explore?.range.to??addDays(today,-7);
  if(rangeIssue({from,to},today))return out;
  const covered=await db.select({day:v.day}).from(v).where(and(eq(v.tenantId,tenantId),eq(v.accountId,accountId),
    eq(v.complete,true),gte(v.day,from),lte(v.day,to)));
  const dates=new Set(covered.map(r=>r.day));
  const rows=await db.select({id:c.id,native:c.nativeId,name:sql<string>`coalesce(${c.name},${c.nativeId})`,strategy:c.biddingStrategyType,
    day:d.day,clicks:d.clicks,cost:d.cost,conversions:d.conversions}).from(c)
    .innerJoin(d,and(eq(c.id,d.campaignId),eq(c.accountId,d.accountId),eq(c.tenantId,d.tenantId)))
    .where(and(eq(c.tenantId,tenantId),eq(c.accountId,accountId),eq(c.platform,'google'),eq(c.status,'ENABLED'),
      eq(c.channelType,'SEARCH'),gte(c.lastSeenAt,new Date(+now-7*86400000)),gte(d.day,from),lte(d.day,to)));
  const hours=!explore&&dates.size===84&&rows.some(r=>r.strategy==='MANUAL_CPC')?await db.select({id:h.campaignId,hour:h.hour,
    clicks:sql<number>`sum(${h.clicks})`.mapWith(Number),spend:sql<number>`sum(${h.cost})`.mapWith(Number),
    conversions:sql<number|null>`case when count(*)=count(${h.conversions}) then sum(${h.conversions}) end`.mapWith(Number)})
    .from(h).where(and(eq(h.tenantId,tenantId),eq(h.accountId,accountId),gte(h.day,from),lte(h.day,to)))
    .groupBy(h.campaignId,h.hour).orderBy(h.hour):[];
  const byCampaign=new Map<string,typeof rows>();
  for(const row of rows){
    if(!byCampaign.has(row.id))byCampaign.set(row.id,[]);
    byCampaign.get(row.id)!.push(row);
  }
  for(const group of byCampaign.values()){
    const r=group[0];
    const result=analyzeDays(group,dates,today,measurementOk,cplMax,explore?.range,validFrom);
    const period=dayRange(result.from,result.to);
    const details=result.hits.map(hit=>dayEvidence(hit,account.currency!));
    if(explore){
      explore.reports.push({name:r.name,period,issue:result.issue,details});
      continue;
    }
    if(details.length)out.push({source:'Horarios',priority:1,period,action:'Ver horarios',
      href:'/dashboard/ads/cuentas/'+accountId+'/datos?vista=horas&campana='+encodeURIComponent(r.native)+'&desde='+result.from+'&hasta='+result.to,
      id:'days-'+r.id,ops:[3],title:r.name+' · Días con coste elevado',
      detail:details.join(' ')+' Comprueba los contactos y el servicio de urgencias antes de excluir días.'});
    if(group.filter(g=>g.clicks>0).length<42)continue;
    const days=weekdayReview(group,covered.map(v=>v.day),to,measurementOk,cplMax);
    if(!days)continue;
    const spend=days.reduce((s,d)=>s+d.spend,0),conv=days.reduce((s,d)=>s+d.conversions,0);
    const common={source:'Horarios',priority:1,period:dayRange(from,to),action:'Ver horarios',
      href:'/dashboard/ads/cuentas/'+accountId+'/datos?vista=horas&campana='+encodeURIComponent(r.native)+'&desde='+from+'&hasta='+to};
    const bids=bidHours(hours.filter(h=>h.id===r.id),days.reduce((s,d)=>s+d.clicks,0),spend,conv,r.strategy==='MANUAL_CPC',measurementOk);
    if(bids.length)out.push({...common,id:'bids-'+r.id,ops:[6],title:r.name+' · Revisa la puja por hora',
      detail:'Coste por conversión medio de '+(spend/conv).toFixed(2)+' '+account.currency+'. '+
        bids.map(b=>b.hour+' h · '+(b.spend/Number(b.conversions)).toFixed(2)+' '+account.currency).join(', ')+'. Verifica el volumen y la calidad de los contactos.'});
  }
  return out;
}
