'use server';
import {checkPermission} from '@/lib/auth/permissions';
import {approveClientMessageAction,rejectClientMessageAction} from '@/lib/core/comms-actions';
import {pendingReportDecision} from '@/lib/ads/revision-store';

async function verified(tenantId:string,account:string,month:string,stamp:string,id:string){
  const latest=await pendingReportDecision(tenantId,account,month).catch(()=>null);
  return !!latest && latest.id===id && latest.fingerprint===stamp;
}
const changed={ok:false as const,error:'No se pudo verificar el informe o sus destinatarios. Recarga y revisa antes de decidir.'};
export async function approveReport(account:string,month:string,stamp:string,id:string,corrected?:{subject?:string;body?:string}){
  const auth=await checkPermission('admin');
  if(!auth.ok || !await verified(auth.user.tenantId,account,month,stamp,id))return changed;
  return approveClientMessageAction(id,corrected);
}
export async function rejectReport(account:string,month:string,stamp:string,id:string,reason?:string){
  const auth=await checkPermission('admin');
  if(!auth.ok || !await verified(auth.user.tenantId,account,month,stamp,id))return changed;
  return rejectClientMessageAction(id,reason);
}
