import { and, eq, gt, gte, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts as a, adsPauseProposals as p, adsLandingUrls as w, adsConversionActions as c,
  adsLeadLinks as l, adsLeadClients as lc, adsLeadSettings as ls, adsLeadUploads as u, adsPlanData as pd } from '@/lib/db/schema';
import type { Detection } from '@/lib/ads/detect-types';
import type { AccountSignalsView } from '@/lib/ads/signals';

type Data = {
  pauses:{kind:string;campaign:string}[];
  broken:number; failed:number; weak:number; pages:unknown;
  funnel:{qualified:number;sales:number;mapping:boolean;rates:number[];forms:number;crm:number}|null;
};

function weakerPages(data:unknown) {
  if(!Array.isArray(data))return 0;
  const hosts=new Map<string,Map<string,{n:number;c:number}>>();
  for(const r of data){
    if(typeof r?.url!=='string'||!Number.isFinite(r.cost)||r.cost<=0||!Number.isInteger(r.clicks)||r.clicks<1||
      !Number.isFinite(r.conversions)||r.conversions<0)continue;
    try{
      const url=new URL(r.url);
      if(!['http:','https:'].includes(url.protocol))continue;
      const group=hosts.get(url.host)??new Map<string,{n:number;c:number}>();
      hosts.set(url.host,group);
      const key=url.pathname.replace(/\/+$/,'');
      const v=group.get(key)??{n:0,c:0};
      group.set(key,{n:v.n+r.clicks,c:v.c+r.conversions});
    }catch{continue}
  }
  let count=0;
  for(const group of hosts.values()){
    const pages=[...group.values()].filter(r=>r.n>=50);
    const total=pages.reduce((x,r)=>({n:x.n+r.n,c:x.c+r.c}),{n:0,c:0});
    count+=pages.filter(r=>total.c-r.c>=10 && r.c/r.n<0.5*(total.c-r.c)/(total.n-r.n)).length;
  }
  return count;
}

export function commercialReviews(accountId:string,clientId:string|null,d:Data):Detection[]{
  const rows:Detection[]=[];
  const base='/dashboard/ads/cuentas/'+accountId;
  const web=base+'?vista=revision#despues-del-clic';
  const conversions=base+'/datos?vista=conversiones';
  const add=(op:number,title:string,detail:string,href:string,action:string,priority=1,campaignId?:string)=>{
    rows.push({ops:[op],id:'commercial-'+op+'-'+(campaignId??'all'),source:op<59?'Página de destino':op<62?'Medición':'CRM',
      title,detail,href,action,priority,campaignId});
  };
  for(const r of d.pauses){
    const pause=r.kind==='pausar';
    if(!pause&&r.kind!=='reanudar')continue;
    add(pause?54:55,pause?'Revisar pausa por caída de la web':'Comprobar recuperación de la web',
      'Campaña '+r.campaign+'. Hay una propuesta abierta. Pide al administrador que compruebe el estado actual.',
      web,'Revisar destino',0,r.campaign);
  }
  if(d.failed)add(56,'Verificar formularios con fallos repetidos',d.failed+' destinos con gasto y dos o más fallos. Confirma la incidencia y las vías alternativas antes de valorar una pausa.',web,'Ver formularios',0);
  if(d.broken)add(57,'Revisar URL final de anuncios',d.broken+' destinos con gasto y fallos repetidos. Verifica si hay otra URL válida para la misma oferta.',web,'Revisar destino',0);
  const low=weakerPages(d.pages);
  if(low)add(58,'Comparar páginas de destino',low+' páginas convierten a menos de la mitad que otras del mismo dominio. Contrasta oferta y tráfico antes de probar una variante.',base+'/planificacion?vista=dinero','Ver análisis');
  if(d.weak)add(60,'Revisar objetivos de visitas',d.weak+' acciones de visita a página son principales. Comprueba si predicen ventas o contactos.',conversions,'Ver conversiones');
  const f=d.funnel;
  if(!clientId||!f)return rows;
  const leads='/dashboard/ads/leads/'+clientId;
  if(f.crm>=10 && f.forms>1.2*f.crm)add(59,'Contrastar formularios con el CRM',
    f.forms+' conversiones de formulario frente a '+f.crm+' contactos de Google en 7 días. Contrasta atribución y posibles duplicados.',web,'Comparar datos');
  if(f.qualified)add(62,'Revisar contactos cualificados',f.qualified+' candidatos pendientes de validar. Comprueba consentimiento y atribución.',leads,'Revisar contactos');
  if(f.sales)add(63,'Revisar ventas para importar',f.sales+' ventas con importe pendientes de validar. Revisa valor y moneda.',leads,'Revisar ventas');
  if(f.mapping)add(64,'Completar el mapeo de conversiones','Hay etapas comerciales registradas sin acción de conversión asociada. Confirma la correspondencia del embudo.',leads+'?vista=embudo','Revisar embudo');
  if(f.rates.length>=2&&Math.max(...f.rates)-Math.min(...f.rates)>=0.25)add(65,'Comparar calidad de contactos','Las tasas de cualificación difieren al menos 25 puntos entre campañas con 20 o más contactos evaluados. Confirma objetivos con el cliente.',leads,'Comparar calidad');
  return rows;
}

export async function detectCommercial(tenantId:string,accountId:string,now:Date,signals?:AccountSignalsView|null):Promise<Detection[]>{
  const [account]=await db.select({clientId:a.clientId,accountType:a.accountType}).from(a).where(and(eq(a.tenantId,tenantId),eq(a.id,accountId),eq(a.tracked,true),eq(a.status,'ENABLED'),eq(a.platform,'google'),eq(a.simulated,false),eq(a.isTest,false)));
  if(!account)return [];
  const {clientId}=account;
  // D1 · R9: fallos de formulario solo como evidencia elegible. Tienda: nunca. Contactos: como siempre. Sin tipo: solo si
  // antes se vio un formulario en esa página. Las páginas caídas (broken) no dependen del tipo.
  const formEligible=account.accountType==='tienda'?sql`false`:account.accountType==='contactos'?sql`true`:sql`${w.formSeenAt} is not null`;
  const since=(days:number)=>new Date(+now-days*86400000);
  const [pauses,pages,weak,snapshot,gate]=await Promise.all([
    db.select({kind:p.kind,campaign:p.campaignNativeId}).from(p).where(and(eq(p.tenantId,tenantId),eq(p.accountId,accountId),eq(p.status,'abierta'),lte(p.createdAt,now))),
    db.select({broken:sql<number>`count(*) filter(where ${w.lastCheckOk}=false and ${w.consecutiveFailures}>=2 and ${w.lastCheckAt} between ${since(1).toISOString()} and ${now.toISOString()})::int`,
      failed:sql<number>`count(*) filter(where ${formEligible} and ${w.formFailures}>=2 and ${w.formCheckedAt} between ${since(7).toISOString()} and ${now.toISOString()} and (${w.formStatus}='sin_formulario' or (${w.formStatus}='con_formulario' and ${w.formSummary}->>'endpointOk'='false')))::int`})
      .from(w).where(and(eq(w.tenantId,tenantId),eq(w.accountId,accountId),gt(w.cost7d,'0'),gte(w.lastSeenAt,since(7)),lte(w.lastSeenAt,now))),
    db.select({n:sql<number>`count(*)::int`}).from(c).where(and(eq(c.tenantId,tenantId),eq(c.accountId,accountId),eq(c.status,'ENABLED'),eq(c.primaryForGoal,true),eq(c.category,'PAGE_VIEW'),gte(c.lastSeenAt,since(7)),lte(c.lastSeenAt,now))),
    db.select({data:pd.data}).from(pd).where(and(eq(pd.tenantId,tenantId),eq(pd.accountId,accountId),eq(pd.kind,'paginas'),eq(pd.ok,true),gte(pd.syncedAt,since(7)),lte(pd.syncedAt,now))),
    clientId?db.select({qualified:lc.actionQualified,sale:lc.actionSale}).from(lc).innerJoin(ls,eq(ls.tenantId,lc.tenantId)).where(and(eq(lc.tenantId,tenantId),eq(lc.clientId,clientId),eq(lc.uploadAccountId,accountId),eq(lc.authorized,true),eq(lc.sensitive,false),eq(ls.legalDone,true))):[]
  ]);
  let funnel:Data['funnel']=null;
  if(clientId&&gate[0]){
    const pending=(kind:'venta'|'cualificado')=>sql<number>`count(*) filter(where ${l.hasClickId} and ${l.stageAt} <= ${now.toISOString()}
      and not exists(select 1 from ${u} where ${u.tenantId}=${l.tenantId} and ${u.linkId}=${l.id} and ${u.kind}=${kind}
        and ${u.status} not in ('rechazada_validacion','sin_consentimiento','filtrada_spam','error'))
      and (${kind}::text='cualificado' or (${l.value}>0 and ${l.currency} is not null)))::int`;
    const groups=await db.select({campaign:l.campaignNativeId,stage:l.stage,n:sql<number>`count(*)::int`,
      qualified:pending('cualificado'),sales:pending('venta')})
      .from(l).where(and(eq(l.tenantId,tenantId),eq(l.clientId,clientId),eq(l.accountId,accountId),eq(l.isTest,false),eq(l.platform,'google'),eq(l.consent,'granted'),gt(l.expiresAt,now),gte(l.submittedAt,since(90)),lte(l.submittedAt,now))).groupBy(l.campaignNativeId,l.stage);
    const rates=new Map<string,{n:number;q:number}>();
    let qualified=0,sales=0;
    for(const g of groups){
      if(g.stage==='cualificado'||g.stage==='venta')qualified+=g.qualified;
      if(g.stage==='venta')sales+=g.sales;
      if(!g.campaign||g.stage==='nuevo')continue;
      const v=rates.get(g.campaign)??{n:0,q:0};
      v.n+=g.n;
      if(['cualificado','venta'].includes(g.stage))v.q+=g.n;
      rates.set(g.campaign,v);
    }
    const crm=signals?.crm;
    const valid=crm?.connected&&crm.health==='sana'&&!crm.lastError&&crm.lastOkAt&&Date.parse(crm.lastOkAt)>=+since(1)&&Date.parse(crm.lastOkAt)<=+now;
    funnel={qualified:gate[0].qualified?qualified:0,sales:gate[0].sale?sales:0,
      mapping:!!((qualified&&!gate[0].qualified)||(sales&&!gate[0].sale)),
      rates:[...rates.values()].filter(v=>v.n>=20).map(v=>v.q/v.n),forms:valid?crm.adsForms7??0:0,crm:valid?crm.last7.google:0};
  }
  return commercialReviews(accountId,clientId,{pauses,broken:pages[0].broken,failed:pages[0].failed,weak:weak[0].n,pages:snapshot[0]?.data,funnel});
}
