import 'server-only';
import {connectionFor} from '@/lib/ads/settings';
import {runQuery} from '@/lib/ads/client';
import {Q} from '@/lib/ads/queries';
import {z} from 'zod';

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsLeadSettings, adsLeadClients, adsLeadLinks, adsLeadUploads, adsSettings, type AdsLeadLinkRow } from '@/lib/db/schema';
import { ingestEvents, transactionIdFor, type DmEvent } from '@/lib/ads/datamanager';
import { actionByResource, uploadReadiness } from '@/lib/ads/lead-upload';
import { actionUploadProblem, validateUpload, type UploadCandidate, type UploadKind } from '@/lib/ads/lead-rules';
import { AdsLeadError, dmKeyOf, getLeadClient, getLeadSettings, legalOf } from '@/lib/ads/lead-store';

export type LeadScope = {clientId:string;accountId:string;kind:UploadKind};
export type LeadPreview = LeadScope & {
  customerId:string;action:string;resource:string;count:number;excluded:number;
  amounts:Record<string,number>;remaining:number;expires:number;proof:string;
};
type Actor={tenantId:string;id:number};
const changed = () => new AdsLeadError('El lote ha cambiado o ha caducado. Vuelve a prepararlo.');
const retryable = ['rechazada_validacion','sin_consentimiento','filtrada_spam','error'];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function eligibleLead(l:AdsLeadLinkRow, kind:UploadKind, now:Date, opts:Parameters<typeof validateUpload>[3]):DmEvent|null {
  if(l.platform!=='google'||!l.hasClickId||l.expiresAt<=now || !['cualificado','venta'].includes(l.stage) || (kind==='venta' && !(Number(l.value)>0 && l.currency))) return null;
  const candidate:UploadCandidate={
    linkId:l.id,stage:l.stage as UploadCandidate['stage'],stageAt:l.stageAt,submittedAt:l.submittedAt,clickAt:l.clickAt,
    gclid:l.gclid,gbraid:l.gbraid,wbraid:l.wbraid,consent:l.consent as UploadCandidate['consent'],isTest:l.isTest,
    suppressed:false,value:l.value===null?null:Number(l.value),currency:l.currency,invalidReason:l.invalidReason as UploadCandidate['invalidReason']
  };
  const v=validateUpload(candidate,kind,now,opts);
  if(!v.ok) return null;
  return {transactionId:transactionIdFor(l.id,kind),gclid:l.gclid,gbraid:l.gclid?null:l.gbraid,wbraid:l.gclid||l.gbraid?null:l.wbraid,
    eventAt:v.eventAt,value:v.value,currency:v.currency,adUserData:'granted',adPersonalization:l.personalization as DmEvent['adPersonalization']};
}

// No se envían identificadores de clic ni de personas al navegador. La firma incluye los valores exactos y el intento anterior.
async function snapshot(actor:Actor,scope:LeadScope,expires?:number){
  const {tenantId}=actor;
  const {clientId,accountId,kind}=scope;
  if(typeof clientId!=='string'||typeof accountId!=='string'||!uuid.test(clientId)||!uuid.test(accountId)||(kind!=='cualificado'&&kind!=='venta'))
    throw new AdsLeadError('Elige cliente, cuenta y tipo de conversión.');
  const secret=process.env.AUTH_SECRET;
  if(!secret || secret.length<16) throw new AdsLeadError('No se puede proteger la confirmación.');
  const now=new Date();
  const [s,c,[ads]]=await Promise.all([getLeadSettings(tenantId),getLeadClient(tenantId,clientId),
    db.select({mode:adsSettings.authMode}).from(adsSettings).where(eq(adsSettings.tenantId,tenantId)).limit(1)]);
  const key=dmKeyOf(s);
  if(ads?.mode!=='service_account'||!key||!s||!c||c.uploadAccountId!==accountId) throw new AdsLeadError('Comprueba la conexión y la cuenta de subida de este cliente.');
  const ready=await uploadReadiness(tenantId,c,true,legalOf(s));
  if(!ready.gate.upload || ready.account?.id!==accountId || ready.account.simulated) throw new AdsLeadError(ready.gate.reasons.upload??'Cuenta no disponible.');
  const customerId=ready.account.customerId;
  const chosen=ready.actions[kind];
  if(!chosen || chosen.problem || c.actionQualified===c.actionSale) throw new AdsLeadError(chosen?.problem??'Configura una acción distinta para cada tipo de conversión.');
  const action=await actionByResource(accountId,chosen.resource);
  if(!action?.nativeId || action.status!=='ENABLED'||action.type!=='UPLOAD_CLICKS'||action.resourceName!==`customers/${customerId}/conversionActions/${action.nativeId}` ||
    actionUploadProblem(action,customerId,!!c.primaryConfirmedAt)) throw new AdsLeadError('Revisa la acción de importación de clics y su propietario.');
  const l=adsLeadLinks, u=adsLeadUploads;
  const rows=await db.select({link:l,previous:u.batchKey,updated:u.updatedAt}).from(l)
    .leftJoin(u,and(eq(u.tenantId,tenantId),eq(u.linkId,l.id),eq(u.kind,kind)))
    .where(and(eq(l.tenantId,tenantId),eq(l.clientId,clientId),eq(l.accountId,accountId),gt(l.expiresAt,now),
      inArray(l.stage,kind==='venta'?['venta']:['cualificado','venta']),or(isNull(u.id),inArray(u.status,retryable))))
    .orderBy(l.id);
  const duplicate=await db.select({gclid:l.gclid}).from(l).where(and(eq(l.tenantId,tenantId),eq(l.clientId,clientId),eq(l.isTest,false)))
    .groupBy(l.gclid).having(sql`count(*)>1`);
  const dup=new Set(duplicate.map(x=>x.gclid));
  const windowDays=Number(action.attrs?.clickThroughLookbackWindowDays)||30;
  const pending=rows.flatMap(({link,previous,updated})=>{
    const event=eligibleLead(link,kind,now,{defaultValue:Number(s.qualifiedValue),currency:s.currency,clickWindowDays:windowDays,duplicateClick:!!link.gclid&&dup.has(link.gclid)});
    return event?[{id:link.id,event,previous,updated}]:[];
  });
  const selected=pending.slice(0,2000);
  if(!selected.length) throw new AdsLeadError('No hay conversiones válidas pendientes de este tipo. Revisa las 24 horas de espera, el consentimiento, el clic y el importe de venta.');
  const amounts:Record<string,number>={};
  for(const {event:e} of selected) amounts[e.currency]=Math.round(((amounts[e.currency]??0)+e.value)*100)/100;
  const info={clientId,accountId,kind,customerId,resource:action.resourceName,action:action.name??action.nativeId,
    count:selected.length,excluded:rows.length-pending.length,remaining:pending.length-selected.length,amounts,expires:expires??Date.now()+60000};
  const proof=createHmac('sha256',secret).update(JSON.stringify(['ads.manual.v1',tenantId,actor.id,info,c.updatedAt,s.updatedAt,action.primaryForGoal,selected])).digest('hex');
  return {primary:action.primaryForGoal,preview:{...info,proof},key,selected,opts:{defaultValue:Number(s.qualifiedValue),currency:s.currency,clickWindowDays:windowDays},body:{customerId,conversionActionId:action.nativeId,events:selected.map(x=>x.event)}};
}

export async function prepareLeadBatch(actor:Actor,scope:LeadScope):Promise<LeadPreview>{
  return (await snapshot(actor,scope)).preview;
}

async function verified(actor:Actor,plan:LeadPreview){
  if(typeof plan.proof!=='string'||!/^[a-f0-9]{64}$/.test(plan.proof)||!Number.isSafeInteger(plan.expires)||plan.expires<=Date.now()) throw changed();
  const batch=await snapshot(actor,plan,plan.expires);
  if(!timingSafeEqual(Buffer.from(plan.proof),Buffer.from(batch.preview.proof)) || plan.expires<=Date.now() ||
     plan.customerId!==batch.preview.customerId || plan.resource!==batch.preview.resource || plan.count!==batch.preview.count ||
     plan.action!==batch.preview.action || plan.excluded!==batch.preview.excluded || plan.remaining!==batch.preview.remaining ||
     JSON.stringify(plan.amounts)!==JSON.stringify(batch.preview.amounts)) throw changed();
  return batch;
}

export async function sendLeadBatch(actor:Actor,plan:LeadPreview){
  const first=await verified(actor,plan);
  const check=await ingestEvents({mode:'service_account',key:first.key},{...first.body,validateOnly:true});
  if(!check.ok||check.simulated) throw new AdsLeadError('Google no validó el lote. No se ha importado nada.');
  const {conn}=await connectionFor(actor.tenantId);
  if(!conn||conn.mode==='sim')throw changed();
  const live=await runQuery(conn,first.preview.customerId,Q.conversionActions(),{person:true});
  const actions=z.array(z.object({conversionAction:z.object({resourceName:z.string(),ownerCustomer:z.string().optional(),type:z.string(),status:z.string(),primaryForGoal:z.boolean()})})).parse(live)
    .map(r=>r.conversionAction).filter(a=>a.resourceName===first.preview.resource);
  if(actions.length!==1||actions[0].ownerCustomer!=='customers/'+first.preview.customerId||actions[0].type!=='UPLOAD_CLICKS'||actions[0].status!=='ENABLED'||actions[0].primaryForGoal!==first.primary)
    throw new AdsLeadError('La acción de conversión ha cambiado en Google Ads. Actualiza la cuenta y revisa el lote.');
  const {preview,selected,key,body,opts}=await verified(actor,plan);
  const {clientId,accountId,kind,resource}=preview;
  const {tenantId}=actor;
  const batchKey=`manual:${actor.id}:${randomUUID()}`;
  const u=adsLeadUploads;
  // Reserva completa frente al trabajo programado. Si entra otro proceso se revierte todo el lote.
  await db.transaction(async tx=>{
    const [legal]=await tx.select({ok:adsLeadSettings.legalDone}).from(adsLeadSettings)
      .where(eq(adsLeadSettings.tenantId,tenantId)).for('share');
    const [account]=await tx.select({id:adsAccounts.id}).from(adsAccounts)
      .where(and(eq(adsAccounts.tenantId,tenantId),eq(adsAccounts.id,accountId),eq(adsAccounts.clientId,clientId),
        eq(adsAccounts.customerId,preview.customerId),eq(adsAccounts.simulated,false),eq(adsAccounts.tracked,true),eq(adsAccounts.platform,'google'))).for('share');
    if(!legal?.ok || !account) throw changed();
    const [enabled]=await tx.select({id:adsLeadClients.clientId}).from(adsLeadClients)
      .where(and(eq(adsLeadClients.tenantId,tenantId),eq(adsLeadClients.clientId,clientId),eq(adsLeadClients.uploadAccountId,accountId),
        eq(adsLeadClients.uploadEnabled,true),eq(adsLeadClients.authorized,true),eq(adsLeadClients.sensitive,false),
        eq(adsLeadClients.nativeOffConfirmed,true),eq(kind==='venta'?adsLeadClients.actionSale:adsLeadClients.actionQualified,resource))).for('update');
    if(!enabled) throw changed();
    const links=await tx.select().from(adsLeadLinks).where(and(eq(adsLeadLinks.tenantId,tenantId),
      eq(adsLeadLinks.clientId,clientId),eq(adsLeadLinks.accountId,accountId),eq(adsLeadLinks.consent,'granted'),
      eq(adsLeadLinks.isTest,false),gt(adsLeadLinks.expiresAt,new Date()),inArray(adsLeadLinks.id,selected.map(x=>x.id))))
      .orderBy(adsLeadLinks.id).for('share');
    if(links.length!==selected.length || links.some((l,i)=>l.id!==selected[i].id ||
      JSON.stringify(eligibleLead(l,kind,new Date(),opts))!==JSON.stringify(selected[i].event))) throw changed();
    const reserved=await tx.insert(u).values(selected.map(({id,event:e})=>({
      tenantId,clientId,accountId,linkId:id,kind,actionResource:resource,transactionId:e.transactionId,eventAt:e.eventAt,
      value:e.value.toFixed(2),currency:e.currency,status:'pendiente',batchKey
    }))).onConflictDoUpdate({target:[u.linkId,u.kind],set:{
      status:'pendiente',reason:null,accountId,actionResource:resource,eventAt:sql`excluded.event_at`,
      value:sql`excluded.value`,currency:sql`excluded.currency`,batchKey,updatedAt:new Date()
    },setWhere:and(eq(u.tenantId,tenantId),eq(u.clientId,clientId),inArray(u.status,retryable))}).returning({id:u.id});
    if(reserved.length!==selected.length || preview.expires<=Date.now()) throw changed();
  });
  const result=await ingestEvents({mode:'service_account',key},{...body,validateOnly:false}).catch(()=>null);
  const sent=result?.ok && !result.simulated;
  const unknown=!result || (!result.ok && result.unknownOutcome);
  await db.update(u).set({updatedAt:new Date(),...(sent&&result?.ok?{status:'enviada',requestId:result.requestId,sentAt:new Date()}:
    {status:unknown?'desconocido':'error',reason:unknown?'Resultado sin confirmar. No repetir.':'Google rechazó el envío.'})})
    .where(and(eq(u.tenantId,tenantId),eq(u.clientId,clientId),eq(u.accountId,accountId),eq(u.kind,kind),eq(u.batchKey,batchKey),eq(u.status,'pendiente')));
  if(!sent) throw new AdsLeadError(unknown?'Resultado sin confirmar. Revisa Google antes de continuar. No repitas el envío.':'Google rechazó el envío.');
  return selected.length;
}
