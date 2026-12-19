'use server';
import {checkPermission} from '@/lib/auth/permissions';
import {accountRefresh} from '@/lib/ads/account-refresh';

export async function checkAccountAction(accountId:string,request:boolean|'entry'){
  try{
    const auth=await checkPermission('edit');
    if(auth.ok && typeof accountId==='string' && (typeof request==='boolean'||request==='entry'))return await accountRefresh(auth.user.tenantId,accountId,request);
  }catch{}
  return {pending:false,done:false,message:'No se pudo confirmar la lectura. Comprueba los permisos y el estado de la cuenta.'};
}
