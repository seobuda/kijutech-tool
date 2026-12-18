import {it,expect} from 'vitest';
import {eq,and} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import {db} from '@/lib/db/drizzle';
import {tenants,adsSettings,adsAccounts,adsApiUsage,jobs} from '@/lib/db/schema';
import {accountRefresh} from '@/lib/ads/account-refresh';
import {refreshStatus} from '@/lib/ads/account-refresh-status';
import {saveCredentials} from '@/lib/ads/settings';
import {discoverAccounts,ADS_JOB} from '@/lib/ads/sync';
import {registerAdsCapabilities} from '@/lib/ads/register';
import {jobKind} from '@/lib/core/jobs';
import {pacificDay} from '@/lib/ads/rules';

it('una lectura parcial o antigua nunca equivale a datos actualizados',()=>{
  const now=new Date();
  const rows=['metricas','estructura','cambios'].map(source=>({source,lastOkAt:now,lastError:null}));
  expect(refreshStatus(rows,now).done).toBe(true);
  expect(refreshStatus(rows.slice(1),now).done).toBe(false);
  expect(refreshStatus(rows,new Date(+now+1)).done).toBe(false);
  const failure=refreshStatus(rows.map(r=>({...r,lastError:'privado'})),now);
  expect(failure.done).toBe(false);
  expect(failure.message).not.toContain('privado');
});

it('actualiza solo una cuenta, sin duplicar, respetando la reserva diaria y el modo simulado',async()=>{
  registerAdsCapabilities();
  const tenantId=randomUUID();
  await db.insert(tenants).values({id:tenantId,name:'Brain LAB',slug:tenantId});
  try {
    await saveCredentials(tenantId,'SIM','LAB');
    await discoverAccounts(tenantId);
    const [a,b]=await db.select().from(adsAccounts).where(eq(adsAccounts.tenantId,tenantId));
    await db.update(adsSettings).set({syncEnabled:true,dailyOpsBudget:2500}).where(eq(adsSettings.tenantId,tenantId));
    expect((await accountRefresh(tenantId,randomUUID(),true)).pending).toBe(false);
    const requests=await Promise.all([1,2].map(()=>accountRefresh(tenantId,a.id,true)));
    expect(requests.every(x=>x.pending)).toBe(true);
    const queued=await db.select().from(jobs).where(and(eq(jobs.tenantId,tenantId),eq(jobs.kind,ADS_JOB.sincronizar)));
    expect(queued).toHaveLength(1);
    const job=queued[0];
    expect(job.scopeId).toBe(a.id);
    expect(job.payload).toMatchObject({manual:true,checkAccount:true,simulated:true});
    const receipt=await jobKind(job.kind)!.run({tenantId,job,heartbeat:async()=>{},signal:new AbortController().signal},job.payload as Record<string,unknown>);
    expect(receipt).toMatchObject({checkedAccount:true});
    await db.update(jobs).set({status:'hecho',result:receipt||null}).where(eq(jobs.id,job.id));
    expect(await accountRefresh(tenantId,a.id,false)).toMatchObject({done:true});
    expect((await accountRefresh(tenantId,a.id,true)).pending).toBe(false);
    await db.insert(adsApiUsage).values({tenantId,day:pacificDay(),operations:2125}).onConflictDoUpdate({target:[adsApiUsage.tenantId,adsApiUsage.day],set:{operations:2125}});
    expect((await accountRefresh(tenantId,b.id,true)).message).toContain('cupo');
  }finally{await db.delete(tenants).where(eq(tenants.id,tenantId));}
},30000);
