import 'server-only';
import {and,desc,eq,inArray,sql} from 'drizzle-orm';
import {db} from '@/lib/db/drizzle';
import {jobs,adsSyncState as s,adsAccounts as a} from '@/lib/db/schema';
import {enqueueJob} from '@/lib/core/jobs';
import {getSettingsRow,getUsage} from '@/lib/ads/store';
import {classCap} from '@/lib/ads/quota';
import {pacificDay} from '@/lib/ads/rules';
import {ADS_JOB} from '@/lib/ads/sync';
import {refreshStatus} from '@/lib/ads/account-refresh-status';

import {currentStep,steps,entryDue,type RefreshStep} from '@/lib/ads/refresh-steps';

export async function recordStep(tenantId:string,id:string,phase:RefreshStep){
  await db.update(jobs).set({result:{phase}}).where(and(eq(jobs.id,id),eq(jobs.tenantId,tenantId),eq(jobs.status,'en_curso')));
}

const result=(message:string,pending=false,done=false,phase?:RefreshStep,revision?:string)=>({message,pending,done,phase,revision});
export async function accountRefresh(tenantId:string,accountId:string,request:boolean|'entry'){
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(accountId))return result('Cuenta no disponible.');
  const settings=await getSettingsRow(tenantId);
  if(!settings?.syncEnabled || (settings.authMode==='none' && settings.connectionKind!=='oauth'))return result('Descarga desactivada o sin conexión.');
  const now=new Date();
  const usage=await getUsage(tenantId,pacificDay(now));
  return db.transaction(async tx=>{
    const [account]=await tx.select({id:a.id,zone:a.timeZone}).from(a).where(and(eq(a.id,accountId),eq(a.tenantId,tenantId),eq(a.tracked,true),
      eq(a.simulated,settings.authMode==='sim'))).for('update');
    if(!account)return result('Cuenta no disponible para actualizar.');
    const key='ads:actualizar:'+account.id;
    const [last]=await tx.select({id:jobs.id,created:jobs.createdAt,finished:jobs.finishedAt,status:jobs.status,receipt:jobs.result}).from(jobs)
      .where(and(eq(jobs.tenantId,tenantId),eq(jobs.dedupeKey,key))).orderBy(desc(jobs.createdAt)).limit(1);
    const phase=currentStep(last?.receipt);
    if(last && ['pendiente','en_curso'].includes(last.status))return result(phase?steps[phase]:'En cola',true,false,phase);
    const auto=request==='entry';
    const receipt=last?.receipt as {checkedAccount?:boolean;incomplete?:unknown;termsTo?:string}|null;
    const complete=last?.status==='hecho'&&receipt?.checkedAccount===true&&Array.isArray(receipt.incomplete)&&!receipt.incomplete.length;
    const recent=last && now.getTime()-last.created.getTime()<900000;
    const due=!last||entryDue(complete?(last.finished??last.created):last.created,now,account.zone);
    // Las lecturas automáticas no reintentan cada vez que se cambia de pestaña.
    if(last && (auto?!due:!request||recent)){
      if(last.status!=='hecho'||(last.receipt as {checkedAccount?:boolean}|null)?.checkedAccount!==true)
        return result('Comprobación incompleta'+(phase?' en '+steps[phase]:'')+'. Revisa la conexión y el cupo.',false,false,undefined,last.id);
      if(Array.isArray(receipt?.incomplete)&&receipt.incomplete.length){
        const missing=receipt.incomplete.map(phase=>currentStep({phase})).map(k=>k==='segments'?'Detalle de rendimiento':k?steps[k]:'Datos pendientes');
        return result('Actualización parcial · '+missing.join(', ')+'. Se conservan las últimas lecturas disponibles.',false,false,undefined,last.id);
      }
      const rows=await tx.select({source:s.source,lastOkAt:s.lastOkAt,lastError:s.lastError}).from(s)
        .where(and(eq(s.tenantId,tenantId),eq(s.accountId,account.id),inArray(s.source,['estructura','metricas','cambios'])));
      const status=refreshStatus(rows,last.created);
      const time=(last.finished??last.created).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'});
      if(status.done&&complete)return result('Comprobado a las '+time+' (Madrid)'+(receipt?.termsTo?' · Términos hasta '+receipt.termsTo.split('-').reverse().join('/'):'')+'.',false,true,undefined,last.id);
      return result('Solicitud de las '+time+' (Madrid). '+status.message+(request?' Una solicitud cada 15 min.':''),false,status.done,undefined,last.id);
    }
    if(!request)return result('Sin actualización manual registrada.');
    // Margen estimado. Cada consulta vuelve a comprobar el límite de forma atómica en admitUsage.
    const cap=classCap(settings.dailyOpsBudget,auto?'fondo':'diaria');
    if(usage.operations+40>cap)return result('Actualización aplazada por el límite interno de Brain. '+
      usage.operations.toLocaleString('es-ES')+' operaciones usadas entre todas las cuentas. '+
      (auto&&usage.operations+40<=classCap(settings.dailyOpsBudget,'diaria')?'Puedes pulsar «Comprobar cambios».':'Se reserva cupo para vigilancia.'));
    const [busy]=await tx.select({id:jobs.id}).from(jobs).where(and(eq(jobs.tenantId,tenantId),eq(jobs.scopeId,account.id),
      inArray(jobs.kind,[ADS_JOB.sincronizar,ADS_JOB.estructura,ADS_JOB.cambios,ADS_JOB.terminos,ADS_JOB.latido]),inArray(jobs.status,['pendiente','en_curso']),
      sql`${jobs.runAt} <= now()`)).limit(1);
    if(busy)return auto?{...result('Esperando a que termine otra descarga',true),retryEntry:true}:
      result('Ya hay una descarga para esta cuenta. Vuelve a comprobarla cuando termine.');
    await enqueueJob({tenantId,kind:ADS_JOB.sincronizar,payload:{accountId:account.id,manual:true,entry:auto,checkAccount:true,simulated:settings.authMode==='sim'},
      scopeType:'cuenta',scopeId:account.id,priority:5,maxAttempts:1,dedupeKey:key},tx);
    return result('En cola',true);
  });
}
