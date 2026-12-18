'use server';
import {checkPermission} from '@/lib/auth/permissions';
import {revalidatePath} from 'next/cache';
import {createRequest,closeRequest,type ReviewSource} from '@/lib/ads/review-requests';

const unavailable={ok:false,message:'No se pudo confirmar. Comprueba los permisos y el estado en Hoy.'};
export async function requestReview(kind:ReviewSource,sourceId:string,note:string){
  try {
    const auth=await checkPermission('edit');
    if(!auth.ok)return unavailable;
    const result=await createRequest(auth.user,kind,sourceId,note);
    if(!result)return unavailable;
    revalidatePath('/dashboard/ads');
    if(result==='pending')return {ok:false,message:'Ya hay una revisión abierta para este caso. Tu nota no se ha guardado. Conserva el texto para el seguimiento.'};
    return {ok:true,message:'Pendiente de administración en Hoy.'};
  }catch{return unavailable;}
}

export async function resolveReview(id:string,note:string){
  try{
    const auth=await checkPermission('admin');
    if(!auth.ok || !await closeRequest(auth.user,id,note))return unavailable;
    revalidatePath('/dashboard/ads');
    return {ok:true,message:'Resultado registrado en Hoy.'};
  }catch{return unavailable;}
}
