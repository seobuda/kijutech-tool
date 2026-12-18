import 'server-only';
import { and, eq, inArray, isNull, desc, asc, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts as a, adsReviewRequests as q, adsPlanItems as p, adsFindings as f } from '@/lib/db/schema';
import { getSettingsRow } from '@/lib/ads/store';

export type ReviewSource = 'plan'|'hallazgo'|'vinculo';
type Actor = {tenantId:string;id:number};
const valid=(id:string,note:string)=>typeof id==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
  && typeof note==='string' && note.trim().length>=12 && note.length<=300 && !note.includes('\0');

export async function createRequest(user:Actor,kind:ReviewSource,id:string,note:string){
  if (!valid(id,note) || !['plan','hallazgo','vinculo'].includes(kind)) return false;
  const {tenantId}=user;
  const sim=(await getSettingsRow(tenantId))?.authMode==='sim';
  const scope=and(eq(a.tenantId,tenantId),eq(a.simulated,sim),eq(a.tracked,true));
  return db.transaction(async tx=>{
    const [source]=kind==='plan'
      ? await tx.select({accountId:a.id,title:p.title}).from(p).innerJoin(a,eq(a.id,p.accountId))
        .where(and(scope,eq(p.tenantId,tenantId),eq(p.id,id),eq(p.kind,'propuesta'),eq(p.status,'mal'),isNull(p.response))).for('update')
      : kind==='hallazgo'
      ? await tx.select({accountId:a.id,title:f.title}).from(f).innerJoin(a,eq(a.id,f.accountId))
        .where(and(scope,eq(f.tenantId,tenantId),eq(f.id,id),inArray(f.status,['abierto','silenciado']))).for('update')
      : await tx.select({accountId:a.id,title:sql<string>`'Revisar conexión de GoHighLevel'`}).from(a)
        .where(and(scope,eq(a.id,id),eq(a.simulated,false))).for('update');
    if (!source) return false;
    const [saved]=await tx.insert(q).values({...source,kind,tenantId,sourceId:id,note:note.trim(),requestedBy:user.id})
      .onConflictDoNothing().returning({id:q.id});
    return saved?'created':'pending';
  });
}

export async function closeRequest(user:Actor,id:string,note:string){
  if (!valid(id,note)) return false;
  const sim=(await getSettingsRow(user.tenantId))?.authMode==='sim';
  const [saved]=await db.update(q).set({outcome:note.trim(),resolvedBy:user.id,resolvedAt:new Date()})
    .where(and(eq(q.tenantId,user.tenantId),eq(q.id,id),isNull(q.resolvedAt),
      sql`exists(select 1 from ${a} where ${a.id}=${q.accountId} and ${a.tenantId}=${user.tenantId} and ${a.simulated}=${sim})`))
    .returning({id:q.id});
  return !!saved;
}

export async function reviewInbox(user:Actor,all:boolean){
  const sim=(await getSettingsRow(user.tenantId))?.authMode==='sim';
  return db.select({id:q.id,kind:q.kind,source:q.sourceId,account:a.id,name:a.name,customer:a.customerId,
    reviewPause:sql<boolean>`coalesce(${f.kind}='landing_caida' and ${f.status} in ('abierto','silenciado'),false)`,
    section:p.section,title:q.title,note:q.note,outcome:q.outcome,created:q.createdAt,closed:q.resolvedAt})
    .from(q).innerJoin(a,eq(a.id,q.accountId))
    .leftJoin(f,and(eq(q.kind,'hallazgo'),eq(f.id,q.sourceId),eq(f.tenantId,q.tenantId),eq(f.accountId,q.accountId)))
    .leftJoin(p,and(eq(q.kind,'plan'),eq(p.id,q.sourceId),eq(p.tenantId,q.tenantId),eq(p.accountId,q.accountId)))
    .where(and(eq(q.tenantId,user.tenantId),eq(a.tenantId,user.tenantId),eq(a.simulated,sim),
      all?undefined:eq(q.requestedBy,user.id)))
    .orderBy(asc(sql`${q.resolvedAt} is not null`),desc(q.resolvedAt),asc(q.createdAt));
}
