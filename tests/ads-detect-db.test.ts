import {it,expect,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {detectCommercial} from '@/lib/ads/detect-commercial';
import {detectTerms} from '@/lib/ads/detect-terms';
import {detectPerf} from '@/lib/ads/detect-perf';
import {addDays,zonedDay} from '@/lib/ads/rules';
import {detectPlacements} from '@/lib/ads/detect-placements';
import {detectSchedule} from '@/lib/ads/detect-schedule';

it.skipIf(process.env.ADS17_ISOLATED_DB!=='1')('consulta el esquema aislado sin inventar oportunidades ni mezclar cuentas',async()=>{
  expect(new URL(process.env.POSTGRES_URL!).pathname).toMatch(/^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/);
  const {db}=await import('@/lib/db/drizzle');
  const {tenants,clients,adsAccounts,adsCampaigns,adsDailyCoverage,adsDailyCampaign}=await import('@/lib/db/schema');
  const [t]=await db.insert(tenants).values({name:'Prueba',slug:'test-det-'+crypto.randomUUID()}).returning();
  const [c]=await db.insert(clients).values({tenantId:t.id,name:'Prueba'}).returning();
  const [a]=await db.insert(adsAccounts).values({tenantId:t.id,clientId:c.id,customerId:'9991112223',name:'Prueba',
    tracked:true,status:'ENABLED',currency:'EUR',timeZone:'Europe/Madrid',isTest:false,simulated:false}).returning();
  for(const tenant of [t.id,crypto.randomUUID()]){
    const now=new Date();
    expect(await detectPlacements(tenant,a.id,now,true,30)).toEqual([]);
    expect(await detectPerf(tenant,a.id,now)).toEqual([]);
    expect(await detectTerms(tenant,a.id,now)).toEqual([]);
    expect(await detectCommercial(tenant,a.id,now)).toEqual([]);
    expect(await detectSchedule(tenant,a.id,now,true)).toEqual([]);
  }
  const now=new Date(),today=zonedDay(now,'Europe/Madrid');
  const scope={tenantId:t.id,accountId:a.id};
  const [camp]=await db.insert(adsCampaigns).values({...scope,nativeId:'1234',status:'ENABLED',name:'Búsqueda',
    channelType:'SEARCH',biddingStrategyType:'MANUAL_CPC',lastSeenAt:now}).returning();
  const days=Array.from({length:84},(_,i)=>({...scope,day:addDays(today,i-90),complete:true}));
  await db.insert(adsDailyCampaign).values(days.map(({day},i)=>({...scope,day,campaignId:camp.id,
    cost:'20.00',clicks:20,impressions:200,conversions:i%7?'2':'0'})));
  await db.insert(adsDailyCoverage).values(days.slice(0,-1));
  expect(await detectSchedule(t.id,a.id,now,true,30)).toEqual([]);
  await db.insert(adsDailyCoverage).values(days[83]);
  expect(await detectSchedule(t.id,a.id,now,true,30)).toMatchObject([{ops:[3]}]);
  expect(await detectSchedule(t.id,a.id,now,false,30)).toEqual([]);
  expect(await detectSchedule(crypto.randomUUID(),a.id,now,true,30)).toEqual([]);
  expect(await detectPerf(t.id,a.id,now)).toEqual([]);
});
