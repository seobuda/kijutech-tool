'use server';
import {checkPermission} from '@/lib/auth/permissions';
import {approveClientMessageAction,rejectClientMessageAction} from '@/lib/core/comms-actions';
import {AdsRevisionError,assertReportMonthReady} from '@/lib/ads/revision';
import {pendingReportDecision} from '@/lib/ads/revision-store';

async function verified(tenantId:string,account:string,month:string,stamp:string,id:string){
  const latest=await pendingReportDecision(tenantId,account,month).catch(()=>null);
  return !!latest && latest.id===id && latest.fingerprint===stamp;
}
const changed={ok:false as const,error:'No se pudo verificar el informe o sus destinatarios. Recarga y revisa antes de decidir.'};
// R2: solo se aprueba con el mes terminado, maduro y completo. Esta comprobación cubre la aprobación desde «Mes e informe»;
// la de «Para ti» no pasa por este archivo.
export async function approveReport(account:string,month:string,stamp:string,id:string,corrected?:{subject?:string;body?:string}){
  const auth=await checkPermission('admin');
  if(!auth.ok || !await verified(auth.user.tenantId,account,month,stamp,id))return changed;
  try{
    await assertReportMonthReady(auth.user.tenantId,account,month);
  }catch(e){
    return {ok:false as const,error:e instanceof AdsRevisionError
      ? e.userMessage
      : 'No se pudo comprobar si los datos del mes están listos. El informe no se ha aprobado: vuelve a intentarlo.'};
  }
  return approveClientMessageAction(id,corrected);
}
// Rechazar no exige un mes maduro: no sale nada hacia el cliente.
export async function rejectReport(account:string,month:string,stamp:string,id:string,reason?:string){
  const auth=await checkPermission('admin');
  if(!auth.ok || !await verified(auth.user.tenantId,account,month,stamp,id))return changed;
  return rejectClientMessageAction(id,reason);
}
