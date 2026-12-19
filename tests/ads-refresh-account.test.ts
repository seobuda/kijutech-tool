import {it,expect} from 'vitest';
import {eq,and} from 'drizzle-orm';
import {randomUUID} from 'node:crypto';
import {db} from '@/lib/db/drizzle';
import {tenants,adsSettings,adsAccounts,adsApiUsage,jobs} from '@/lib/db/schema';
import {entryDue} from '@/lib/ads/refresh-steps';
import {accountRefresh,recordStep} from '@/lib/ads/account-refresh';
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
    const [a,b]=await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId,tenantId),eq(adsAccounts.tracked,true)));
    await db.update(adsSettings).set({syncEnabled:true,dailyOpsBudget:2500}).where(eq(adsSettings.tenantId,tenantId));
    expect((await accountRefresh(tenantId,randomUUID(),true)).pending).toBe(false);
    const requests=await Promise.all([1,2].map(()=>accountRefresh(tenantId,a.id,'entry')));
    expect(requests,JSON.stringify(requests)).toMatchObject([{pending:true},{pending:true}]);
    const queued=await db.select().from(jobs).where(and(eq(jobs.tenantId,tenantId),eq(jobs.kind,ADS_JOB.sincronizar)));
    expect(queued).toHaveLength(1);
    const job=queued[0];
    expect(job.scopeId).toBe(a.id);
    expect(job.payload).toMatchObject({manual:true,checkAccount:true,simulated:true});
    await db.update(jobs).set({status:'en_curso'}).where(eq(jobs.id,job.id));
    await recordStep(tenantId,job.id,'palabra');
    expect(await accountRefresh(tenantId,a.id,'entry')).toMatchObject({pending:true,phase:'palabra'});
    const receipt=await jobKind(job.kind)!.run({tenantId,job,heartbeat:async()=>{},signal:new AbortController().signal},job.payload as Record<string,unknown>);
    expect(receipt).toMatchObject({checkedAccount:true});
    await db.update(jobs).set({status:'hecho',result:receipt||null}).where(eq(jobs.id,job.id));
    expect(await accountRefresh(tenantId,a.id,false)).toMatchObject({done:true});
    expect(await accountRefresh(tenantId,a.id,'entry')).toMatchObject({pending:false,done:true,revision:job.id});
    expect((await accountRefresh(tenantId,a.id,true)).pending).toBe(false);
    await db.update(jobs).set({result:{checkedAccount:true,incomplete:['keywords']}}).where(eq(jobs.id,job.id));
    expect(await accountRefresh(tenantId,a.id,'entry')).toMatchObject({pending:false,done:false,revision:job.id,message:expect.stringContaining('parcial')});
    await db.update(jobs).set({result:receipt||null,finishedAt:new Date(Date.now()-7201000),createdAt:new Date(Date.now()-7300000)}).where(eq(jobs.id,job.id));
    expect(await accountRefresh(tenantId,a.id,'entry')).toMatchObject({pending:true});
    await db.insert(adsApiUsage).values({tenantId,day:pacificDay(),operations:2125}).onConflictDoUpdate({target:[adsApiUsage.tenantId,adsApiUsage.day],set:{operations:2125}});
    expect((await accountRefresh(tenantId,b.id,'entry')).message).toContain('cupo');
    expect((await accountRefresh(tenantId,b.id,true)).message).toContain('cupo');
  }finally{await db.delete(tenants).where(eq(tenants.id,tenantId));}
},30000);

it('primera entrada del día local o dos horas desde la última comprobación',()=>{
 const last=new Date('2026-12-19T22:30:00Z');
 expect(entryDue(last,new Date('2026-12-19T23:01:00Z'),'Europe/Madrid')).toBe(true);
 expect(entryDue(last,new Date('2026-12-20T00:29:59Z'),'America/New_York')).toBe(false);
 expect(entryDue(last,new Date('2026-12-20T00:30:00Z'),'America/New_York')).toBe(true);
});
