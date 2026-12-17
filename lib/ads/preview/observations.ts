import 'server-only';
import { and,eq,gte,lte,gt,sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsDailyCoverage as control,adsAccounts as accounts,adsCampaigns as campaigns,adsHourlyCampaign as hours,adsLeadLinks as leads,
  adsGhlStageEvents as events,adsGhlStageConfigs as configs,adsLandingUrls as urls,adsTermProposals as terms,adsTermBatches as batches,
  adsConversionActions as goals,adsFindings as findings,adsDailyCampaign as daily,adsBudgets as budgets,
  adsPlanData as plan, adsAuditData as audit } from '@/lib/db/schema';
import { aggregateHours } from '@/lib/ads/execution/hours-observed';
import { weekdayReview } from '@/lib/ads/execution/weekdays';
import { segmentSummary } from '@/lib/ads/execution/segment-summary';
import { zonedDay,addDays } from '@/lib/ads/rules';
import cases from '@/lib/ads/execution/cases.json';

// Solo cobertura. Ningún recuento confirma por sí solo un diagnóstico ni concede permisos.
export const sources = {
  mobile:[24],desktop:[25],tablet:[26],costlyHours:[2,6],
  weekdays:[3],night:[1],hours:[1,2,4,5,6], geo:[7,8,9,10,11,12], terms:[12,13,14,15,16,17,18,19,21,23],
  keywords:[19,20,21,22,40,41,45], segments:[1,2,6,24,25,26], networks:[27,28,29,30,31],
  subscriptions:[32], budgets:[33,34,35,36,37,38,39], daily:[33,34,35,36,37,38,39,40,41,42,43,44,45],
  ads:[46,47,48,49,53], assets:[4,48,49,50,51,52], pages:[54,55,56,57,58],
  goals:[59,60,61,62,63,64,65], leads:[1,5,39,55,56,59,60,62,63,64,65], stages:[62,63,64,65]
};
type Source=keyof typeof sources;
export type Observation={source:Source; count:number; detail:string};
export function coverage(rows:Observation[]){
  return cases.map(({id,title,guard,check})=>({id,title,guard,check,observations:rows.filter(r=>sources[r.source].includes(id))}));
}

// Solo para la vista de edición. No devuelve nombres, identificadores, URLs ni contenido del CRM.
export async function accountObservations(tenantId:string,accountId:string,now=new Date()){
  const [scope]=await db.select({client:accounts.clientId,tz:accounts.timeZone,currency:accounts.currency}).from(accounts).where(and(
    eq(accounts.tenantId,tenantId),eq(accounts.id,accountId),eq(accounts.platform,'google'),
    eq(accounts.tracked,true),eq(accounts.simulated,false),eq(accounts.isTest,false)));
  if(!scope?.client||!scope.tz) return null;
  const today=zonedDay(now,scope.tz),start=addDays(today,-90),end=addDays(today,-1);
  const recent=new Date(+now-7*86400000);
  const common=(t:{tenantId:import('drizzle-orm/pg-core').AnyPgColumn;accountId:import('drizzle-orm/pg-core').AnyPgColumn})=>and(eq(t.tenantId,tenantId),eq(t.accountId,accountId));
  const rows:Observation[]=[];
  const add=(source:Source,count:number,detail:string)=>{if(count>0)rows.push({source,count,detail})};
  // Doce semanas completas. Excluimos los seis últimos días cerrados por atribución tardía.
  const until=addDays(today,-7);
  const complete=await db.select({day:control.day}).from(control).where(and(common(control),
    eq(control.complete,true),gte(control.day,start),lte(control.day,until)));
  const active=await db.select({native:campaigns.nativeId}).from(campaigns).where(and(common(campaigns),
    eq(campaigns.platform,'google'),eq(campaigns.status,'ENABLED')));
  if(complete.length===84&&active.length===1){
    const stats=await db.select({campaign:daily.campaignId,day:daily.day,clicks:daily.clicks,cost:daily.cost,conversions:daily.conversions})
      .from(daily).innerJoin(campaigns,and(common(campaigns),eq(campaigns.id,daily.campaignId),eq(campaigns.status,'ENABLED'),
        eq(campaigns.platform,'google'))).where(and(common(daily),eq(daily.platform,'google'),gte(daily.day,start),lte(daily.day,until)));
    const groups=new Map<string,typeof stats>();
    for(const row of stats){const group=groups.get(row.campaign)??[];group.push(row);groups.set(row.campaign,group)}
    for(const group of groups.values()){
      if(group.length<42)continue;
      const review=weekdayReview(group,complete.map(r=>r.day),until,false);
      if(!review)continue;
      const total=review.reduce((sum,r)=>sum+r.spend,0),conv=review.reduce((sum,r)=>sum+r.conversions,0);
      if(conv<=0)continue;
      const avg=total/conv;
      const high=review.filter(r=>r.clicks>=5&&r.conversions>0&&r.spend/r.conversions>2*avg);
      if(high.length)add('weekdays',high.length,`12 semanas · CPA medio ${avg.toFixed(2)} ${scope.currency??''} · `+
        high.map(r=>['domingo','lunes','martes','miércoles','jueves','viernes','sábado'][r.weekday]+' '+(r.spend/r.conversions).toFixed(2)).join(', ')+
        ' · Contrasta la medición y los leads antes de excluir días.');
    }
  }
  const [snapshot]=await db.select({data:plan.data,from:plan.dataFrom,to:plan.dataTo}).from(plan).where(and(
    common(plan),eq(plan.kind,'segmentos'),eq(plan.ok,true),gte(plan.syncedAt,recent),lte(plan.syncedAt,now),
    gte(plan.dataTo,addDays(today,-7)),lte(plan.dataTo,end)));
  if(snapshot?.to&&snapshot.from===addDays(snapshot.to,-89)){
    // Esta vista no incluye identidad de campaña. Evitar extrapolar datos de una a otra.
    const report=active.length===1?segmentSummary(snapshot.data,active[0].native):null;
    if(report){
      const nights=report.hours.filter(h=>h.hour<7);
      const sum=nights.reduce((s,n)=>({clicks:s.clicks+n.clicks,cost:s.cost+n.spend,conversions:s.conversions+n.conversions}),
        {clicks:0,cost:0,conversions:0});
      const metrics=(x:typeof report.total)=>`${x.clicks} clics · ${x.spend.toFixed(2)} ${scope.currency??''} · ${x.conversions.toFixed(2)} conversiones`;
      add('night',nights.length,`00–07 h · ${snapshot.from} a ${snapshot.to} · ${metrics({...sum,spend:sum.cost})}`+
        (sum.conversions>0?' · Hay conversiones. No se cumple el criterio de exclusión.':''));
      for(const [device,key,label] of [['MOBILE','mobile','Móvil'],['DESKTOP','desktop','Ordenador'],['TABLET','tablet','Tablet']] as const){
        const row=report.devices.find(d=>d.device===device);
        if(row)add(key,1,`${label} · 90 días · ${metrics(row)}`);
      }
      const t=report.total;
      const high=report.hours.filter(h=>t.clicks>0&&h.clicks>=20&&h.spend/h.clicks>1.5*t.spend/t.clicks&&
        h.conversions/h.clicks<0.5*t.conversions/t.clicks);
      if(high.length)add('costlyHours',high.length,'Horas de coste alto y baja conversión · '+high.map(h=>h.hour+' h').join(', ')+
        ' · Revisa el horario de atención y la estrategia de puja.');
    }
  }
  const hr=await db.select({campaign:hours.campaignId,day:hours.day,hour:hours.hour,clicks:hours.clicks,cost:hours.cost,conversions:hours.conversions})
    .from(hours).innerJoin(campaigns,and(eq(hours.campaignId,campaigns.id),eq(campaigns.tenantId,tenantId),eq(campaigns.accountId,accountId),eq(campaigns.status,'ENABLED')))
    .where(and(common(hours),gte(hours.day,start),lte(hours.day,end)));
  const byCampaign=new Map<string,typeof hr>();
  for(const row of hr){const list=byCampaign.get(row.campaign)??[];list.push(row);byCampaign.set(row.campaign,list)}
  let clicks=0;
  const days=new Set<string>();
  for(const group of byCampaign.values()){
    try{
      const data=aggregateHours(group,start,end);
      clicks+=data.overnight.clicks;
      for(const row of group) days.add(row.day);
    }catch{continue}
  }
  add('hours',days.size,`${days.size}/90 días observados · ${clicks} clics de madrugada · datos provisionales`);
  const [p,a]=await Promise.all([plan,audit].map(t=>db.select({kind:t.kind}).from(t).where(and(common(t),eq(t.ok,true),gte(t.syncedAt,recent),lte(t.syncedAt,now),
    sql`jsonb_typeof(${t.data}) = 'array' and ${t.data} <> '[]'::jsonb`))));
  for(const [key,source,label] of [
    ['zonas','geo','Ubicaciones'],['palabras','keywords','Palabras clave'],['segmentos','segments','Dispositivos y horas'],
    ['anuncios','ads','Anuncios'],['recursos_rendimiento','assets','Recursos'],['redes','networks','Redes'],['suscripciones','subscriptions','Suscripciones']
  ] as const) if([...p,...a].some(r=>r.kind===key))add(source,1,label+' · descarga en los últimos 7 días');
  const count=sql<number>`count(*)::int`;
  const [[t],[b],[d],[u],[g],[l],[s],[f]]=await Promise.all([
    db.select({n:count}).from(terms).innerJoin(batches,and(eq(terms.batchId,batches.id),common(batches),eq(batches.status,'abierto'))).where(and(common(terms),eq(terms.decision,'pendiente'),gte(terms.createdAt,recent),lte(terms.createdAt,now))),
    db.select({n:count}).from(budgets).where(and(common(budgets),eq(budgets.status,'ENABLED'),gte(budgets.lastSeenAt,recent),lte(budgets.lastSeenAt,now))),
    db.select({n:sql<number>`count(distinct ${daily.day})::int`}).from(daily).where(and(common(daily),gte(daily.day,start),lte(daily.day,end))),
    db.select({n:count}).from(urls).where(and(common(urls),gte(urls.lastCheckAt,recent),lte(urls.lastCheckAt,now))),
    db.select({n:count}).from(goals).where(and(common(goals),eq(goals.status,'ENABLED'),gte(goals.lastSeenAt,recent),lte(goals.lastSeenAt,now))),
    db.select({n:count}).from(leads).where(and(common(leads),eq(leads.clientId,scope.client),eq(leads.isTest,false),eq(leads.platform,'google'),
      eq(leads.consent,'granted'),gt(leads.expiresAt,now),gte(leads.submittedAt,recent),lte(leads.submittedAt,now))),
    db.select({n:sql<number>`count(distinct (${events.configId},${events.stageId}))::int`}).from(events)
      .innerJoin(leads,eq(leads.id,events.leadLinkId)).innerJoin(configs,eq(configs.id,events.configId))
      .where(and(common(leads),eq(leads.clientId,scope.client),eq(leads.isTest,false),eq(leads.platform,'google'),eq(leads.consent,'granted'),
        gt(leads.expiresAt,now),eq(events.tenantId,tenantId),eq(events.clientId,scope.client),eq(events.match,'exacto'),
        eq(events.timeSource,'exact'),gt(events.expiresAt,now),gte(events.occurredAt,recent),lte(events.occurredAt,now),
        eq(configs.tenantId,tenantId),eq(configs.clientId,scope.client),eq(configs.enabled,true),
        sql`${configs.steps} @> jsonb_build_array(jsonb_build_object('id',${events.stageId}))`)),
    db.select({n:count}).from(findings).where(and(common(findings),eq(findings.status,'abierto'),eq(findings.kind,'medicion_rota')))
  ]);
  add('terms',t.n,`${t.n} propuestas pendientes de términos`);
  add('budgets',b.n,`${b.n} presupuestos activos`);
  add('daily',d.n,`${d.n}/90 días con métricas de campaña`);
  add('pages',u.n,`${u.n} páginas comprobadas`);
  add('goals',g.n,`${g.n} acciones de conversión activas`);
  add('leads',l.n,`${l.n} envíos con consentimiento en 7 días`);
  add('stages',s.n,`${s.n} etapas vinculadas en 7 días`);
  return {rows,measurementIssue:f.n>0};
}
