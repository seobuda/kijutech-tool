'use server';

import { and,desc,eq } from 'drizzle-orm';
import { checkPermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsPilotExercises as ledger } from '@/lib/db/schema';
import { advance, start, reviews, type Event, type Run } from '@/lib/ads/execution/training';
import { trainingCases, demoDraft } from '@/lib/ads/execution/sandbox';
import { deny, type Access } from '@/lib/ads/execution/policy';
import { sha256 } from '@/lib/ads/execution/hash';

type Saved = { revision:number; run:Run };
export type Progress = Record<number,Saved>;

function publicRun(run:Run):Run{
  return run.snapshot ? {...run,snapshot:{value:run.snapshot.value}} : run;
}

async function context(accountId:string,auth:Awaited<ReturnType<typeof checkPermission>>){
  if(!auth.ok || typeof accountId!=='string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(accountId)) return null;
  const {tenantId,id:userId}=auth.user;
  const where=and(eq(adsAccounts.id,accountId),eq(adsAccounts.tenantId,tenantId),eq(adsAccounts.simulated,true));
  const [account]=await db.select({customerId:adsAccounts.customerId,clientId:adsAccounts.clientId}).from(adsAccounts).where(where);
  if(!account?.clientId) return null;
  const ids={tenantId,accountId,clientId:account.clientId,customerId:account.customerId};
  const role=auth.roles.includes('super_admin')?'direccion':auth.roles.includes('admin')?'responsable':'piloto';
  const actor:Access={...ids,actorId:String(userId),role,human:true,canEdit:true,canAdmin:role!=='piloto',
    // Los límites se refieren exclusivamente al acuerdo ficticio del ejercicio.
    agreedLimits:true,allowedAccounts:[accountId]};
  const filter=and(eq(ledger.accountId,accountId),eq(ledger.tenantId,tenantId),eq(ledger.userId,userId));
  return {actor,ids,userId,filter,where};
}

export async function exerciseProgress(accountId:string):Promise<Progress|null>{
  const ctx=await context(accountId,await checkPermission('edit'));
  if(!ctx) return null;
  const rows=await db.selectDistinctOn([ledger.operation]).from(ledger).where(ctx.filter).orderBy(ledger.operation,desc(ledger.revision));
  return Object.fromEntries(rows.map(row=>[row.operation,{revision:row.revision,run:publicRun(row.exercise)}]));
}

// La entrada remota selecciona un paso y un escenario. No acepta roles, métricas ni operaciones.
export async function exerciseStep(accountId:string,id:number,revision:number,step:string,scenario:string):
  Promise<{ok:true;data:Saved}|{ok:false;error:string}> {
  if(!Number.isInteger(id)||id<1||id>65||!Number.isSafeInteger(revision)||revision<0||
     !['guiar','preparar','descartar','confirmar','verificar','incidencia','revertir','revisar','reiniciar'].includes(step)||
     !['estable','mejora','empeora'].includes(scenario)) return {ok:false,error:'Petición no válida.'};
  const ctx=await context(accountId,await checkPermission('edit'));
  if(!ctx) return {ok:false,error:'Solo cuentas simuladas con permiso de edición.'};
  const c=trainingCases().find(x=>x.id===id)!;
  if(!c.count || !c.detected) return {ok:false,error:'Revisa la guía manual.'};
  const draft=JSON.parse(JSON.stringify(demoDraft(id)));
  const fingerprint=sha256([ctx.ids,c,draft]);
  try{
    const data=await db.transaction(async tx=>{
      const [acc]=await tx.select({client:adsAccounts.clientId,customer:adsAccounts.customerId}).from(adsAccounts).where(ctx.where).for('update');
      if(!acc||acc.client!==ctx.ids.clientId||acc.customer!==ctx.ids.customerId) throw Error();
      const [last]=await tx.select().from(ledger).where(and(ctx.filter,eq(ledger.operation,id))).orderBy(desc(ledger.revision)).limit(1);
      if((last?.revision??0)!==revision || (last&&last.fingerprint!==fingerprint&&step!=='reiniciar')) throw Error();
      const now=new Date();
      const capturedAt=step==='confirmar'&&last?last.updatedAt:now;
      const blocked=deny(id,ctx.actor,{...ctx.ids,capturedAt:capturedAt.toISOString(),lockedUntil:null},now);
      if(blocked) return blocked;
      const prior=last?.exercise??start(c);
      let exercise:Run;
      if(step==='reiniciar'){
        if(!last) throw Error();
        exercise=start(c);
      }else{
        let event:Event;
        if(prior.snapshot && sha256(prior.snapshot.draft)!==sha256(draft)) throw Error();
        if(step==='confirmar'){
          if(!prior.snapshot) throw Error();
          event={type:step,role:c.role,readback:prior.snapshot.value};
        }
        else if(step==='revisar'){
          const day=reviews[prior.checks.length];
          if(!day) throw Error();
          const before={days:day,spend:day*50,leads:day*4,qualified:day*2,mature:day>=7};
          event={type:step,day,before,after:{...before,spend:day*(scenario==='mejora'?40:scenario==='empeora'?60:50)}};
        }else event={type:step} as Event;
        exercise=advance(c,prior,event);
        if(exercise.phase==='preparada'&&exercise.snapshot) exercise.snapshot.draft=draft;
      }
      const [saved]=await tx.insert(ledger).values({tenantId:ctx.ids.tenantId,accountId,userId:ctx.userId,
        revision:revision+1,operation:id,exercise,fingerprint,updatedAt:now}).returning();
      const [copy]=await tx.select({run:ledger.exercise}).from(ledger).where(eq(ledger.id,saved.id));
      if(!copy || sha256(copy.run)!==sha256(exercise)) throw Error();
      return {revision:saved.revision,run:publicRun(saved.exercise)};
    });
    if(typeof data==='string') return {ok:false,error:data};
    return {ok:true,data};
  }catch{
    return {ok:false,error:'No se guardó el paso. Recarga para comprobar la última revisión.'};
  }
}
