import { and, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Detection } from '@/lib/ads/detect-types';
import { zonedDay } from '@/lib/ads/rules';
import { normTerm } from '@/lib/ads/term-rules';
import { dayRange } from '@/lib/ads/format';
import { maturePeriod, withPeriod } from '@/lib/ads/periodo';

type BatchEvidence = {
  exact:number; phrase:number; approved:number; own:number; period:string;
};
export function termReviews(accountId:string, b:BatchEvidence):Detection[]{
  const rows:Detection[]=[];
  const base={source:'Términos',href:'/dashboard/ads/cuentas/'+accountId+'/terminos?vista=lote',period:b.period,priority:1};
  if(b.exact || b.phrase) rows.push({...base,id:'batch',ops:[...(b.exact?[13]:[]),...(b.phrase?[14]:[])],
    title:'Revisar búsquedas para excluir',action:'Abrir lote',
    detail:[b.exact && 'Exactas pendientes · '+b.exact,b.phrase && 'De frase pendientes · '+b.phrase,
      'Comprueba intención, conflictos y conversiones antes de aprobar.'].filter(Boolean).join(' · ')});
  if(b.approved>0)rows.push({...base,id:'batch-approved',ops:[16],title:'Negativas aprobadas sin aplicar',
    detail:b.approved+' de riesgo bajo. Comprueba en Google si siguen pendientes antes de aplicar el lote.',action:'Ver aprobadas'});
  if(b.own>0)rows.push({...base,id:'batch-own',ops:[17],title:'Revisar negativas anteriores de Brain',
    detail:b.own+' con revisión vencida. Comprueba si siguen siendo necesarias antes de deshacerlas.',action:'Ver historial'});
  return rows;
}

// La coincidencia solo justifica revisar la atribución. No prueba canibalización.
export function brandReview(accountId:string,brands:string[],terms:{term:string;clicks:number;cost:number}[],period:string):Detection[]{
  const keys=brands.map(normTerm).filter(k=>k.length>=4);
  const hits=terms.filter(t=>keys.some(k=>(' '+t.term+' ').includes(' '+k+' '))&&t.cost>0&&t.clicks>0);
  const clicks=hits.reduce((s,t)=>s+t.clicks,0);
  if(clicks<10)return [];
  return [{id:'pmax-brand',source:'PMax',ops:[31],priority:2,period,
    title:'Revisar tráfico de marca en PMax',detail:clicks+' clics de pago en búsquedas con la marca de la ficha. Contrasta el solapamiento con Búsqueda antes de excluirla.',
    href:'/dashboard/ads/cuentas/'+accountId+'/rendimiento?nivel=terminos',action:'Ver búsquedas'}];
}

export async function detectTerms(tenantId:string,accountId:string,now:Date):Promise<Detection[]> {
  const {db}=await import('@/lib/db/drizzle');
  const {adsAccounts:a,adsTermProposals:p,adsWriteLog:w,adsTermDaily:t,adsCampaigns:c}=await import('@/lib/db/schema');
  const {openBatch}=await import('@/lib/ads/term-store');
  const [account]=await db.select({tz:a.timeZone,client:a.clientId}).from(a).where(and(eq(a.tenantId,tenantId),eq(a.id,accountId),
    eq(a.platform,'google'),eq(a.tracked,true),eq(a.simulated,false),eq(a.isTest,false),eq(a.status,'ENABLED')));
  if(!account?.tz)return [];
  const today=zonedDay(now,account.tz);
  const rows:Detection[]=[];
  const b=await openBatch(tenantId,accountId);
  if(b && b.createdAt<=now && b.periodTo<=today){
    const pending=and(eq(p.kind,'negativa'),eq(p.decision,'pendiente'),eq(p.conversions,'0'));
    const [counts]=await db.select({
      exact:sql<number>`count(*) filter(where ${pending} and ${p.matchType}='EXACT')::int`,
      phrase:sql<number>`count(*) filter(where ${pending} and ${p.matchType}='PHRASE')::int`,
      approved:sql<number>`count(*) filter(where ${p.kind}='negativa' and ${p.decision}='aprobada' and ${p.risk}='R1')::int`,
    }).from(p).where(and(eq(p.tenantId,tenantId),eq(p.accountId,accountId),eq(p.batchId,b.id),isNull(p.appliedAt)));
    // El historial incluye negativas externas. Solo considerar las propias, aplicadas y sin reversión.
    const due=alias(p,'pending_review');
    const [reviews]=await db.select({n:sql<number>`count(distinct ${due.id})::int`}).from(p)
      .innerJoin(due,and(eq(due.tenantId,tenantId),eq(due.accountId,accountId),eq(due.batchId,b.id),
        eq(due.kind,'revisar_negativa'),eq(due.decision,'pendiente'),isNull(due.appliedAt),
        eq(due.campaignNativeId,p.campaignNativeId),eq(due.text,p.text),eq(due.matchType,p.matchType)))
      .where(and(eq(p.tenantId,tenantId),
      eq(p.accountId,accountId),eq(p.kind,'negativa'),lte(p.reviewOn,today),lte(p.appliedAt,now),
      sql`exists (select 1 from ${w} where ${w.tenantId}=${tenantId} and ${w.accountId}=${accountId}
        and ${w.origin}='negativas' and ${w.status}='aplicada' and not ${w.simulated}
        and ${w.undoneAt} is null and ${w.proposalIds} @> jsonb_build_array(${p.id}::text))`));
    rows.push(...termReviews(accountId,{...counts,own:reviews.n,period:dayRange(b.periodFrom,b.periodTo)}));
  }
  if(!account.client)return rows;
  // R2: la evidencia estadística solo usa días maduros. Sin periodo efectivo no se inventan fechas.
  const {effective}=maturePeriod({p:'30'},today);
  if(!effective)return rows;
  const {from,to}=effective;
  const terms=await db.select({term:t.termNorm,clicks:sql<number>`sum(${t.clicks})::int`,
    cost:sql<number>`sum(${t.cost})::float8`}).from(t).innerJoin(c,and(eq(c.accountId,accountId),eq(c.tenantId,tenantId),
    eq(c.nativeId,t.campaignNativeId),eq(c.channelType,'PERFORMANCE_MAX'),eq(c.status,'ENABLED')))
    .where(and(eq(t.tenantId,tenantId),eq(t.accountId,accountId),eq(t.source,'pmax'),gte(t.day,from),lte(t.day,to),
      gte(t.syncedAt,new Date(+now-7*86400000)),lte(t.syncedAt,now))).groupBy(t.termNorm);
  if(terms.length){
    const {loadClientFicha}=await import('@/lib/ads/audit-store');
    const f=await loadClientFicha(tenantId,account.client);
    if(f)rows.push(...brandReview(accountId,[f.name,...f.aliases],terms,dayRange(from,to)+', sin los 2 últimos días')
      .map(r=>({...r,href:withPeriod(r.href,{desde:from,hasta:to})})));
  }
  return rows;
}
