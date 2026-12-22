import type { Detection } from '@/lib/ads/detect-types';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { dayRange } from '@/lib/ads/format';
import {effectiveDetailSince} from '@/lib/ads/perf-rules';
import { windowShare } from '@/lib/ads/share';
import { sql } from 'drizzle-orm';

type Metric = {cost:number;conv:number;clicks:number;impr:number};
export type PerfEvidence = Metric & {
  campaign:string; name:string; strategy:string|null; tcpa:number|null; lost:number|null; rank:number|null;
  level:'campanas'|'grupos'|'anuncios'|'palabras'|'dispositivos';
  grp:string; entity:string; label:string; match:string|null; week:number; days:number;
  /** De dónde sale `lost`: la foto de Google de estas fechas o la cuota agregada de los días. */
  lostSource?:'google'|'dias';
};
const sum=(list:Metric[])=>list.reduce((a,b)=>({cost:a.cost+b.cost,conv:a.conv+b.conv,clicks:a.clicks+b.clicks,impr:a.impr+b.impr}),{cost:0,conv:0,clicks:0,impr:0});
const cpa=(m:Metric)=>m.conv>0?m.cost/m.conv:Infinity;
const fmt=(x:number)=>x.toFixed(2).replace('.',',');
function group<T>(rows:T[],key:(r:T)=>string){
  const map=new Map<string,T[]>();
  for(const r of rows){const k=key(r);if(!map.has(k))map.set(k,[]);map.get(k)!.push(r)}
  return map;
}

// Solo hipótesis para revisión. No crea borradores ni calcula importes que aplicar.
export function perfCandidates(rows:PerfEvidence[],account:string,from:string,to:string,target:number|null,currency:string):Detection[]{
  const out:Detection[]=[];
  for(const [campaign,data] of group(rows,r=>r.campaign)){
    const weeks=data.filter(r=>r.level==='campanas').sort((a,b)=>a.week-b.week);
    if(weeks.length!==4||weeks.some((r,i)=>r.week!==i||r.days<4||r.cost<=0||r.clicks<10||r.conv<0))continue;
    const c=weeks[0], manual=c.strategy==='MANUAL_CPC',total=sum(weeks),avg=cpa(total);
    const add=(ops:number[],r:PerfEvidence,title:string,detail:string)=>{
      out.push({id:['perf',campaign,r.level,r.grp,r.entity,ops.join('-')].join(':'),ops,campaignId:campaign,
        source:'Rendimiento',title:title+' · '+c.name,detail,priority:1,period:dayRange(from,to),
        href:'/dashboard/ads/cuentas/'+account+'/rendimiento?nivel='+r.level+'&desde='+from+'&hasta='+to,action:'Ver rendimiento'});
    };
    const stable=weeks.every(w=>w.conv>=3);
    const limit=target&&target>0?target:null;
    const money=(x:number)=>fmt(x)+' '+currency;
    if(limit&&stable){
      const cheap=weeks.every(w=>cpa(w)<limit);
      const lost=c.lost??0;
      if(avg<limit && lost>.2 || cheap && lost>0){
        const scale=cheap&&Math.max(...weeks.map(cpa))<=1.35*Math.min(...weeks.map(cpa));
        const ops=[...(avg<limit&&lost>.2?[33]:[]),...(scale&&lost>0?[38]:[])];
        if(ops.length)add(ops,c,'Revisar margen de inversión','CPA '+money(avg)+' frente al máximo '+money(limit)+' y '+Math.round(lost*100)+' % de cuota perdida por presupuesto (estas cuatro semanas)'+(c.lostSource==='dias'?', calculada con los datos de cada día':'')+'. Comprueba capacidad, límites y calidad de los contactos.');
      }
      if(weeks.slice(1).every(w=>cpa(w)>1.5*limit)&&cpa(weeks[3])>=cpa(weeks[1]))
        add([34],c,'Revisar inversión cara','Tres semanas por encima de 1,5 veces el máximo de '+money(limit)+'. Última semana '+money(cpa(weeks[3]))+' por conversión. Contrasta los cambios recientes.');
    }
    if(['TARGET_CPA','MAXIMIZE_CONVERSIONS'].includes(c.strategy??'')&&c.tcpa&&c.tcpa>0&&stable){
      const first=sum(weeks.slice(0,2)),last=sum(weeks.slice(2));
      if(limit&&limit>c.tcpa&&avg<=limit&&avg>1.2*c.tcpa&&last.conv<=.7*first.conv&&(c.rank??0)>.2)
        add([42],c,'Revisar si el objetivo frena la entrega','Conversiones por quincena '+fmt(first.conv)+' → '+fmt(last.conv)+'. CPA '+money(avg)+' frente al objetivo '+money(c.tcpa)+'. Comprueba también el ranking.');
      if(weeks.every(w=>cpa(w)<.8*c.tcpa!)&&Math.min(...weeks.map(w=>w.conv))>=.8*Math.max(...weeks.map(w=>w.conv)))
        add([43],c,'Revisar el margen del CPA objetivo','CPA '+money(avg)+' con volumen estable y cuatro semanas por debajo del 80 % del objetivo '+money(c.tcpa)+'.');
    }
    const desktop=data.filter(r=>r.level==='dispositivos'&&r.entity==='DESKTOP');
    const desk=sum(desktop);
    if(manual&&desktop.length===4&&desk.conv>=10&&total.conv>=desk.conv+5&&desk.cost>0&&cpa(desk)<=.75*avg&&(c.rank??0)>.2)
      add([25],desktop[0],'Revisar puja en ordenador','CPA en ordenador '+money(cpa(desk))+' frente a '+money(avg)+' general. Verifica la pérdida por ranking en ese dispositivo.');
    const duplicates=new Map<string,PerfEvidence>();
    for(const [,part] of group(data.filter(r=>r.grp),r=>r.grp)){
      const g=part.filter(r=>r.level==='grupos').sort((a,b)=>a.week-b.week);
      if(g.length!==4)continue;
      const ga=sum(g),early=sum(g.slice(0,2)),late=sum(g.slice(2));
      if(manual&&limit&&early.clicks>=30&&late.clicks>=30&&early.cost>0&&late.conv>=3&&late.conv<=early.conv&&
        late.cost/late.clicks>1.2*early.cost/early.clicks&&cpa(late)>1.3*limit)
        add([41],g[0],'CPC creciente en '+g[0].label,'El CPC subió más del 20 % entre quincenas sin ganar conversiones. CPA reciente '+money(cpa(late))+'.');
      for(const [,kw] of group(part.filter(r=>r.level==='palabras'),r=>r.entity)){
        const k=kw[0],m=sum(kw);
        if(!k.label||!k.match||m.clicks<20||m.cost<=0)continue;
        const key=JSON.stringify([k.label.trim().toLowerCase(),k.match]);
        const peer=duplicates.get(key);
        if(peer&&peer.grp!==k.grp)
          add([22],k,'Posible duplicado de «'+k.label+'»','Misma concordancia en los grupos '+peer.grp+' y '+k.grp+'. Comprueba intención, CPA y URL antes de consolidar.');
        else duplicates.set(key,k);
        const rest={cost:ga.cost-m.cost,conv:ga.conv-m.conv,clicks:ga.clicks-m.clicks,impr:ga.impr-m.impr};
        if(rest.conv<5||rest.cost<=0||rest.clicks<30)continue;
        const broad=k.match==='BROAD'&&m.cost>=3*cpa(rest)&&cpa(m)>1.5*cpa(rest);
        const bid=manual&&m.conv>=5&&(cpa(m)>1.5*cpa(rest)||cpa(m)<.6*cpa(rest));
        if(broad||bid)add([...(broad?[21]:[]),...(bid?[45]:[])],k,(broad?'Revisar concordancia de «':'Revisar puja de «')+k.label+'»',
          'Grupo '+k.grp+' · '+(m.conv?'CPA '+money(cpa(m)):money(m.cost)+' sin conversiones')+' frente a '+money(cpa(rest))+' por conversión en el resto del grupo. '+(broad?'Contrasta las consultas antes de restringir la concordancia.':'Revisa el CPC manual.'));
      }
      const ads=[...group(part.filter(r=>r.level==='anuncios'),r=>r.entity).values()].map(a=>({r:a[0],m:sum(a)}));
      for(const {r,m} of ads){
        if(m.impr<1000||m.clicks<50)continue;
        if(ads.length===1)add([53],r,'Revisar una variante de anuncio','Solo el anuncio '+r.entity+' tiene tráfico registrado en el grupo '+r.grp+' ('+m.clicks+' clics). Comprueba si hay pruebas activas.');
        if(ads.length<3)continue;
        const peers=sum(ads.filter(a=>a.r!==r).map(a=>a.m));
        if(peers.conv>=10&&peers.clicks>=100&&peers.impr>=1000&&m.clicks/m.impr<=.7*peers.clicks/peers.impr&&m.conv/m.clicks<=.7*peers.conv/peers.clicks)
          add([47],r,'Revisar el anuncio '+r.entity,'CTR y tasa de conversión al menos un 30 % inferiores al resto del grupo '+r.grp+'. Confirma que queden dos anuncios activos.');
      }
    }
  }
  return out;
}

// Cuatro semanas con siete días de margen de atribución. No cargar consultas ni creatividades.
export async function detectPerf(tenantId:string,accountId:string,now:Date):Promise<Detection[]>{
  const {db}=await import('@/lib/db/drizzle');
  const {getAccount,getSyncState,shareDays}=await import('@/lib/ads/store');
  const {latestGoal}=await import('@/lib/ads/findings-store');
  const a=await getAccount(tenantId,accountId);
  if(!a?.tracked||a.simulated||a.isTest||a.status!=='ENABLED'||a.platform!=='google'||!a.timeZone||!a.currency)return [];
  const today=zonedParts(now,a.timeZone).date,from=addDays(today,-35),to=addDays(today,-8);
  const goal=a.clientId?await latestGoal(tenantId,a.clientId):null;
  const target=goal?.kind==='acordado'&&goal.validFrom<=from?Number(goal.cplMax):null;
  const cursor=((await getSyncState(tenantId,accountId,'metricas'))?.cursor??{}) as {
    detail?:{since?:string|null;segmentSince?:string|null;lastOk?:Record<string,string>};backfillSince?:string|null};
  const since=effectiveDetailSince(cursor)??cursor.detail?.since;
  const complete=(level:string,start=since)=>!!start&&start<=from&&(cursor.detail?.lastOk?.[level]??'')>=to;
  const scope=sql`x.tenant_id=${tenantId} and x.account_id=${accountId} and x.day between ${from} and ${to}`;
  const result=await db.execute<PerfEvidence>(sql`
    with camps as (
      select c.id,c.native_id,c.name,c.bidding_strategy_type,c.target_cpa,s.budget_lost,s.rank_lost
      from ads_campaigns c left join lateral (
        select budget_lost,rank_lost from ads_campaign_share
        where tenant_id=c.tenant_id and account_id=c.account_id and campaign_native_id=c.native_id
          and window_from=${from}::date and window_to=${to}::date
          and snapshot_day between ${addDays(today,-7)} and ${today}
        order by snapshot_day desc limit 1
      ) s on true
      where c.tenant_id=${tenantId} and c.account_id=${accountId} and (select count(*) from ads_daily_coverage v where v.tenant_id=c.tenant_id and v.account_id=c.account_id
          and v.day between ${from} and ${to} and v.complete)=28
        and c.channel_type='SEARCH' and c.status='ENABLED'
        and c.last_seen_at between ${new Date(+now-7*86400000).toISOString()}::timestamptz and ${now.toISOString()}::timestamptz
    ), facts as (
      select c.native_id campaign,'campanas' level,'' grp,'' entity,x.day,x.cost,x.conversions,x.clicks,x.impressions
        from ads_daily_campaign x join camps c on x.campaign_id=c.id where ${scope}
      union all select campaign_native_id,'dispositivos','','DESKTOP',day,cost,conversions,clicks,impressions from ads_daily_segment x where ${scope} and ${complete('segmento',cursor.detail?.segmentSince??null)}::boolean and device='DESKTOP'
      union all select campaign_native_id,'grupos',ad_group_native_id,'',day,cost,conversions,clicks,impressions from ads_daily_ad_group x where ${scope} and ${complete('grupo')}::boolean
      union all select campaign_native_id,'palabras',ad_group_native_id,criterion_id,day,cost,conversions,clicks,impressions from ads_daily_keyword x where ${scope} and ${complete('palabra')}::boolean
      union all select campaign_native_id,'anuncios',ad_group_native_id,ad_id,day,cost,conversions,clicks,impressions from ads_daily_ad x where ${scope} and ${complete('anuncio')}::boolean
    ), agg as (
      select campaign,level,grp,entity,(day-${from}::date)/7 week,count(distinct day)::int days,
        sum(cost)::float8 cost,sum(conversions)::float8 conv,sum(clicks)::float8 clicks,sum(impressions)::float8 impr
      from facts group by 1,2,3,4,5 having count(conversions)=count(*)
    )
    select t.*,coalesce(c.name,c.native_id) name,c.bidding_strategy_type strategy,c.target_cpa::float8 tcpa,
      c.budget_lost::float8 lost,c.rank_lost::float8 rank,coalesce(e.name,t.grp) label,e.match_type as "match"
    from agg t join camps c on c.native_id=t.campaign
    left join ads_detail_entity e on e.tenant_id=${tenantId} and e.account_id=${accountId}
      and e.campaign_native_id=t.campaign and e.ad_group_native_id=t.grp and e.entity_id=t.entity
      and e.level=case t.level when 'grupos' then 'grupo' when 'palabras' then 'palabra' when 'anuncios' then 'anuncio' end
    where t.grp='' or (e.status='ENABLED' and e.updated_at>=${addDays(today,-7)}::date)
    order by campaign,grp,entity,week
  `);
  const evidence=Array.from(result);
  // Sin foto exacta de estas fechas, la cuota sale de los días. Si no hay cobertura suficiente, queda null.
  const daily=evidence.some(r=>r.lost===null||r.rank===null)?await shareDays(tenantId,accountId,from,to):[];
  const shares=new Map([...group(daily,r=>r.campaignNativeId)].map(([campaign,days])=>[campaign,windowShare(days,from,to)] as const));
  const rows=evidence.map((r):PerfEvidence=>{
    const share=shares.get(r.campaign);
    const lost=r.lost??share?.budgetLost??null;
    return {...r,lost,rank:r.rank??share?.rankLost??null,
      lostSource:lost===null?undefined:r.lost===null?'dias':'google'};
  });
  return perfCandidates(rows,accountId,from,to,target,a.currency);
}
