import {it,expect} from 'vitest';
import {eq} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import {db} from '@/lib/db/drizzle';
import {tenants,users,adsAccounts,adsFindings} from '@/lib/db/schema';
import {reviewInbox,createRequest,closeRequest} from '@/lib/ads/review-requests';
import {reviewGuide} from '@/lib/ads/execution/review-guide';

it('guía manual cuando no hay un ejercicio aplicable',()=>{
  expect(reviewGuide('objetivo_realista')).toContain('CPA');
  expect(reviewGuide('__proto__')).toBe(reviewGuide(null));
});

it('dos pilotos, revisión concurrente, aislamiento, respuesta y cierre único',async()=>{
  const tenantId=randomUUID();
  await db.insert(tenants).values({id:tenantId,name:'Brain LAB',slug:tenantId});
  try{
    const [pilot,admin]=await db.insert(users).values([1,2].map(n=>({tenantId,email:n+tenantId+'@example.invalid',passwordHash:'disabled'}))).returning();
    const [a,sim]=await db.insert(adsAccounts).values([false,true].map((simulated,i)=>({tenantId,customerId:String(9000010000+i),simulated}))).returning();
    const note='Confirmar si hay que solicitar la pausa';
    const [f]=await db.insert(adsFindings).values({tenantId,accountId:a.id,kind:'landing_caida',causeKey:'sintetica',title:'Destino en revisión',channel:'interrupcion'}).returning();
    expect(await createRequest(pilot,'vinculo',sim.id,note)).toBe(false);
    expect(await createRequest(pilot,'plan',a.id,note)).toBe(false);
    expect(await createRequest(pilot,'hallazgo',f.id,'corto')).toBe(false);
    expect(await createRequest({...pilot,tenantId:randomUUID()},'hallazgo',f.id,note)).toBe(false);
    expect((await Promise.all([1,2].map(()=>createRequest(pilot,'hallazgo',f.id,note)))).sort()).toEqual(['created','pending']);
    expect(await reviewInbox(admin,false)).toHaveLength(0);
    const [r]=await reviewInbox(admin,true);
    expect(r.title).toBe(f.title);
    expect(r.reviewPause).toBe(true);
    await db.update(adsFindings).set({status:'resuelto'}).where(eq(adsFindings.id,f.id));
    expect((await reviewInbox(admin,true))[0].reviewPause).toBe(false);
    expect(await closeRequest({...admin,tenantId:randomUUID()},r.id,note)).toBe(false);
    expect(await closeRequest(admin,r.id,'Revisada sin cambios en Google')).toBe(true);
    expect(await closeRequest(admin,r.id,note)).toBe(false);
    expect((await reviewInbox(pilot,false))[0].outcome).toBe('Revisada sin cambios en Google');
    expect(await createRequest(pilot,'vinculo',a.id,note)).toBe('created');
  }finally{
    await db.delete(users).where(eq(users.tenantId,tenantId));
    await db.delete(tenants).where(eq(tenants.id,tenantId));
  }
});
