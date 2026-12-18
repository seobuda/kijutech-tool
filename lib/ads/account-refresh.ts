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

const result=(message:string,pending=false,done=false)=>({message,pending,done});
export async function accountRefresh(tenantId:string,accountId:string,request:boolean){
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(accountId))return result('Cuenta no disponible.');
  const settings=await getSettingsRow(tenantId);
  if(!settings?.syncEnabled || (settings.authMode==='none' && settings.connectionKind!=='oauth'))return result('Descarga desactivada o sin conexión.');
  const now=new Date();
  const usage=await getUsage(tenantId,pacificDay(now));
  return db.transaction(async tx=>{
    const [account]=await tx.select({id:a.id}).from(a).where(and(eq(a.id,accountId),eq(a.tenantId,tenantId),eq(a.tracked,true),
      eq(a.simulated,settings.authMode==='sim'))).for('update');
    if(!account)return result('Cuenta no disponible para actualizar.');
    const key='ads:actualizar:'+account.id;
    const [last]=await tx.select({created:jobs.createdAt,status:jobs.status,receipt:jobs.result}).from(jobs)
      .where(and(eq(jobs.tenantId,tenantId),eq(jobs.dedupeKey,key))).orderBy(desc(jobs.createdAt)).limit(1);
    if(last && ['pendiente','en_curso'].includes(last.status))return result('Comprobando esta cuenta. Las recomendaciones anteriores siguen sin verificar.',true);
    if(last && (!request || now.getTime()-last.created.getTime()<900000)){
      if(last.status!=='hecho'||(last.receipt as {checkedAccount?:boolean}|null)?.checkedAccount!==true)
        return result('No se pudo completar la comprobación. Revisa la conexión y el cupo. No des por resuelto el aviso.');
      const rows=await tx.select({source:s.source,lastOkAt:s.lastOkAt,lastError:s.lastError}).from(s)
        .where(and(eq(s.tenantId,tenantId),eq(s.accountId,account.id),inArray(s.source,['estructura','metricas','cambios'])));
      const status=refreshStatus(rows,last.created);
      const time=last.created.toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'});
      return result('Solicitud de las '+time+' (Madrid). '+status.message+(request?' Una solicitud cada 15 min.':''),false,status.done);
    }
    if(!request)return result('Sin actualización manual registrada.');
    // Margen estimado. Cada consulta vuelve a comprobar el límite de forma atómica en admitUsage.
    if(usage.operations+30>classCap(settings.dailyOpsBudget,'diaria'))return result('Sin margen de cupo para una lectura manual. Se mantiene la reserva de vigilancia.');
    const [busy]=await tx.select({id:jobs.id}).from(jobs).where(and(eq(jobs.tenantId,tenantId),eq(jobs.scopeId,account.id),
      inArray(jobs.kind,[ADS_JOB.sincronizar,ADS_JOB.estructura,ADS_JOB.cambios]),inArray(jobs.status,['pendiente','en_curso']),
      sql`${jobs.runAt} <= now()`)).limit(1);
    if(busy)return result('Ya hay una descarga para esta cuenta. Vuelve a comprobarla cuando termine.');
    await enqueueJob({tenantId,kind:ADS_JOB.sincronizar,payload:{accountId:account.id,manual:true,checkAccount:true,simulated:settings.authMode==='sim'},
      scopeType:'cuenta',scopeId:account.id,priority:5,maxAttempts:1,dedupeKey:key},tx);
    return result('Comprobando estructura, historial y métricas de esta cuenta.',true);
  });
}
