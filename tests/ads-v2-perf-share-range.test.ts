import {expect,it,vi} from 'vitest';
import {and,eq,sql} from 'drizzle-orm';

const goals=vi.hoisted(()=>({latestGoal:vi.fn()}));
vi.mock('server-only',()=>({}));
// Solo se sustituye el objetivo acordado; cuenta, hechos, cobertura y cuotas salen de la base aislada.
vi.mock('@/lib/ads/findings-store',async(importOriginal)=>({
  ...await importOriginal<typeof import('@/lib/ads/findings-store')>(),
  latestGoal:goals.latestGoal
}));
import {detectPerf} from '@/lib/ads/detect-perf';
import {addDays,zonedDay} from '@/lib/ads/rules';

it.skipIf(process.env.ADS17_ISOLATED_DB!=='1')('solo usa la cuota perdida medida en la misma ventana que el rendimiento',async()=>{
  expect(new URL(process.env.POSTGRES_URL!).pathname).toMatch(/^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/);
  const {db}=await import('@/lib/db/drizzle');
  const {tenants,clients,adsAccounts,adsCampaigns,adsDailyCoverage,adsDailyCampaign,adsCampaignShare}=await import('@/lib/db/schema');

  // En UTC aún es día 10; en Madrid ya es día 11. Con la fecha UTC faltaría un día de cobertura.
  const now=new Date('2026-03-10T23:30:00.000Z');
  const today='2026-03-11',from='2026-02-04',to='2026-03-03';
  expect(zonedDay(now,'Europe/Madrid')).toBe(today);

  const [t]=await db.insert(tenants).values({name:'Prueba cuota',slug:'test-perf-share-'+crypto.randomUUID()}).returning();
  try{
    const [c]=await db.insert(clients).values({tenantId:t.id,name:'Prueba cuota'}).returning();
    const account={tenantId:t.id,clientId:c.id,name:'Prueba cuota',tracked:true,status:'ENABLED',currency:'EUR',
      timeZone:'Europe/Madrid',isTest:false,simulated:false};
    const [a]=await db.insert(adsAccounts).values({...account,customerId:'9991112231'}).returning();
    const [other]=await db.insert(adsAccounts).values({...account,customerId:'9991112232'}).returning();
    goals.latestGoal.mockImplementation(async(tenantId:string,clientId:string)=>
      tenantId===t.id&&clientId===c.id?{kind:'acordado',validFrom:'2026-01-01',cplMax:'30.00'}:null);

    const scope={tenantId:t.id,accountId:a.id};
    const [camp]=await db.insert(adsCampaigns).values({...scope,nativeId:'4321',status:'ENABLED',name:'Búsqueda',
      channelType:'SEARCH',biddingStrategyType:'TARGET_CPA',lastSeenAt:new Date(+now-86400000)}).returning();
    await db.execute(sql`update ads_campaigns set target_cpa=20 where id=${camp.id} and tenant_id=${t.id}`);

    // Cuatro semanas completas: CPA 10, por debajo del máximo (30) y del 80 % del objetivo (20).
    const days=Array.from({length:28},(_,i)=>addDays(from,i));
    expect(days[27]).toBe(to);
    await db.insert(adsDailyCampaign).values(days.map(day=>({...scope,day,campaignId:camp.id,
      cost:'20.00',clicks:20,impressions:200,conversions:'2'})));
    await db.insert(adsDailyCoverage).values(days.map(day=>({...scope,day,complete:true})));

    // Sin cuota no hay 33/38, pero la hipótesis 43, que no depende de ella, se conserva.
    const expectOnlyIndependent=async()=>{
      const found=await detectPerf(t.id,a.id,now);
      expect(found).toMatchObject([{ops:[43],campaignId:'4321'}]);
      expect(found[0].href).toContain('desde='+from+'&hasta='+to);
    };
    await expectOnlyIndependent();

    const share={...scope,campaignNativeId:'4321',windowDays:30,budgetLost:'0.6000',rankLost:'0.1000'};
    await db.insert(adsCampaignShare).values([
      // 30 días hasta ayer: ningún extremo coincide.
      {...share,snapshotDay:today,windowFrom:'2026-02-09',windowTo:'2026-03-10'},
      // 30 días: solo coincide el final.
      {...share,snapshotDay:addDays(today,-1),windowFrom:'2026-02-02',windowTo:to},
      // 30 días: solo coincide el inicio.
      {...share,snapshotDay:addDays(today,-2),windowFrom:from,windowTo:'2026-03-05'},
      // Rango exacto, pero de otra cuenta con el mismo identificador de campaña.
      {...share,accountId:other.id,snapshotDay:today,windowFrom:from,windowTo:to}
    ]);
    await expectOnlyIndependent();

    // Las cuotas diarias de las mismas fechas conservan las capacidades sin usar una foto ajena de 30 días.
    await db.execute(sql`update ads_daily_campaign set ext = ${JSON.stringify({searchImpressionShare:0.5,searchBudgetLostImpressionShare:0.3,searchRankLostImpressionShare:0.1})}::jsonb
      where tenant_id=${t.id} and account_id=${a.id}`);
    const dailyFound=await detectPerf(t.id,a.id,now);
    expect(dailyFound).toMatchObject([{ops:[33,38]},{ops:[43]}]);
    expect(dailyFound[0].detail).toContain('30 %');
    expect(dailyFound[0].detail).toContain('calculada con los datos de cada día');

    // Control positivo sintético: con el rango exacto sí aparece, aunque haya fotos ajenas más recientes.
    // La etiqueta windowDays sigue en 30 porque el esquema solo admite 7 o 30; mandan las fechas.
    await db.insert(adsCampaignShare).values({...share,snapshotDay:addDays(today,-3),windowFrom:from,windowTo:to});
    const exactFound=await detectPerf(t.id,a.id,now);
    expect(exactFound).toMatchObject([{ops:[33,38]},{ops:[43]}]);
    expect(exactFound[0].detail).toContain('60 %');
    expect(exactFound[0].detail).not.toContain('calculada con los datos de cada día');

    expect(await detectPerf(crypto.randomUUID(),a.id,now)).toEqual([]);
  }finally{
    goals.latestGoal.mockReset();
    // Solo filas del tenant creado aquí, de hijas a padres.
    await db.delete(adsCampaignShare).where(eq(adsCampaignShare.tenantId,t.id));
    await db.delete(adsDailyCoverage).where(eq(adsDailyCoverage.tenantId,t.id));
    await db.delete(adsDailyCampaign).where(eq(adsDailyCampaign.tenantId,t.id));
    await db.delete(adsCampaigns).where(eq(adsCampaigns.tenantId,t.id));
    await db.delete(adsAccounts).where(eq(adsAccounts.tenantId,t.id));
    await db.delete(clients).where(and(eq(clients.tenantId,t.id),eq(clients.name,'Prueba cuota')));
    await db.delete(tenants).where(eq(tenants.id,t.id));
  }
},30_000);
