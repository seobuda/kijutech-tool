'use server';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts as a, adsOutcomes as o } from '@/lib/db/schema';
import { checkPermission, roleAllows } from '@/lib/auth/permissions';
import { getPilots } from '@/lib/operaciones/cabina';
import { pilotAccess } from '@/lib/ads/pilot-inbox';

export async function recordPilotReview(accountId:string,id:string,reason:string,note:string){
  const auth=await checkPermission('edit');
  if(!auth.ok || ![id,accountId].every(v=>typeof v==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v))
     || typeof note!=='string'||note.trim().length<12||note.length>300||
     (reason!=='perjudico'&&reason!=='sin_datos'))return false;
  const {tenantId,id:userId}=auth.user;
  const isAdmin=roleAllows(auth.roles,'admin');
  const slot=(await getPilots(tenantId)).ads;
  if(!pilotAccess({userId,isAdmin,canEdit:true,slot,mine:false}).show)return false;
  const review={userId,note:note.trim(),at:new Date().toISOString(),reason};
  const updated=await db.update(o).set({measured:sql`jsonb_set(${o.measured},'{pilotReview}',${JSON.stringify(review)}::jsonb)`})
    .where(and(eq(o.tenantId,tenantId),eq(o.accountId,accountId),eq(o.id,id),
      reason==='perjudico'?and(eq(o.status,'evaluado'),eq(o.verdict,'perjudico')):eq(o.status,'sin_datos'),
      sql`${o.measured}->'pilotReview' is null`,
      sql`exists(select 1 from ${a} where ${a.tenantId}=${tenantId} and ${a.id}=${accountId} and ${a.tracked})`))
    .returning({id:o.id});
  return updated.length===1;
}
