import {it,expect,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {detectCommercial} from '@/lib/ads/detect-commercial';
import {detectTerms} from '@/lib/ads/detect-terms';
import {detectPerf} from '@/lib/ads/detect-perf';
import {detectSchedule} from '@/lib/ads/detect-schedule';

it.skipIf(process.env.ADS17_ISOLATED_DB!=='1')('consulta el esquema aislado sin inventar oportunidades ni mezclar cuentas',async()=>{
  expect(new URL(process.env.POSTGRES_URL!).pathname).toMatch(/^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/);
  const {db}=await import('@/lib/db/drizzle');
  const {tenants,clients,adsAccounts}=await import('@/lib/db/schema');
  const [t]=await db.insert(tenants).values({name:'Prueba',slug:'test-det-'+crypto.randomUUID()}).returning();
  const [c]=await db.insert(clients).values({tenantId:t.id,name:'Prueba'}).returning();
  const [a]=await db.insert(adsAccounts).values({tenantId:t.id,clientId:c.id,customerId:'9991112223',name:'Prueba',
    tracked:true,status:'ENABLED',currency:'EUR',timeZone:'Europe/Madrid',isTest:false,simulated:false}).returning();
  for(const tenant of [t.id,crypto.randomUUID()]){
    const now=new Date();
    expect(await detectPerf(tenant,a.id,now)).toEqual([]);
    expect(await detectTerms(tenant,a.id,now)).toEqual([]);
    expect(await detectCommercial(tenant,a.id,now)).toEqual([]);
    expect(await detectSchedule(tenant,a.id,now,true)).toEqual([]);
  }
});
