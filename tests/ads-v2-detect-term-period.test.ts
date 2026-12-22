import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
vi.mock('@/lib/ads/audit-store',()=>({
  loadClientFicha:vi.fn(async()=>({name:'Marca Prueba',aliases:[]})),
}));
vi.mock('@/lib/ads/periodo',async importOriginal=>{
  const real=await importOriginal<typeof import('@/lib/ads/periodo')>();
  return {...real,maturePeriod:vi.fn(real.maturePeriod)};
});
import {inArray} from 'drizzle-orm';
import {brandReview,detectTerms} from '@/lib/ads/detect-terms';
import {maturePeriod} from '@/lib/ads/periodo';
import {normTerm} from '@/lib/ads/term-rules';

it('brandReview sigue siendo pura y conserva umbral y enlace',()=>{
  const term=normTerm('marca prueba');
  expect(brandReview('a',['Marca Prueba'],[{term,clicks:9,cost:5}],'periodo')).toEqual([]);
  expect(brandReview('a',['Marca Prueba'],[{term,clicks:10,cost:5}],'periodo')).toMatchObject([
    {id:'pmax-brand',period:'periodo',href:'/dashboard/ads/cuentas/a/rendimiento?nivel=terminos'}]);
});

describe.skipIf(process.env.ADS17_ISOLATED_DB!=='1')('detectTerms con días maduros (base aislada)',()=>{
  // 21 de diciembre a las 00:30 en Madrid; en UTC todavía es día 20.
  const now=new Date('2026-12-20T23:30:00Z');
  const tenantIds:string[]=[];
  const network=vi.fn(()=>{throw new Error('Red no permitida en esta prueba');});
  let mixed:{tenantId:string;accountId:string};
  let immature:{tenantId:string;accountId:string};

  async function seed(days:[string,number][]){
    const {db}=await import('@/lib/db/drizzle');
    const {tenants,clients,adsAccounts,adsCampaigns,adsTermDaily}=await import('@/lib/db/schema');
    const tenantId=crypto.randomUUID();
    tenantIds.push(tenantId);
    await db.insert(tenants).values({id:tenantId,name:'Prueba',slug:'test-term-'+tenantId});
    const [client]=await db.insert(clients).values({tenantId,name:'Marca Prueba'}).returning();
    const customerId=String(1000000000+crypto.getRandomValues(new Uint32Array(1))[0]);
    const [account]=await db.insert(adsAccounts).values({tenantId,clientId:client.id,customerId,name:'Prueba',
      platform:'google',tracked:true,status:'ENABLED',currency:'EUR',timeZone:'Europe/Madrid',
      isTest:false,simulated:false}).returning();
    const scope={tenantId,accountId:account.id};
    const syncedAt=new Date('2026-12-20T12:00:00Z');
    await db.insert(adsCampaigns).values({...scope,nativeId:'1234',status:'ENABLED',name:'PMax',
      channelType:'PERFORMANCE_MAX',biddingStrategyType:'MAXIMIZE_CONVERSIONS',lastSeenAt:syncedAt});
    await db.insert(adsTermDaily).values(days.map(([day,clicks])=>({...scope,source:'pmax',
      campaignNativeId:'1234',term:'marca prueba',termNorm:normTerm('marca prueba'),day,
      impressions:clicks,clicks,cost:'5.00',syncedAt})));
    return scope;
  }

  beforeAll(async()=>{
    // Guarda previa a cualquier conexión.
    expect(new URL(process.env.POSTGRES_URL!).pathname).toMatch(/^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/);
    vi.stubGlobal('fetch',network);
    mixed=await seed([['2026-11-18',999],['2026-11-19',5],['2026-12-18',5],['2026-12-19',999],['2026-12-20',999]]);
    immature=await seed([['2026-12-19',999],['2026-12-20',999]]);
  });

  afterAll(async()=>{
    vi.unstubAllGlobals();
    if(!tenantIds.length)return;
    const {db}=await import('@/lib/db/drizzle');
    const {tenants,clients,adsAccounts,adsCampaigns,adsTermDaily}=await import('@/lib/db/schema');
    await db.delete(adsTermDaily).where(inArray(adsTermDaily.tenantId,tenantIds));
    await db.delete(adsCampaigns).where(inArray(adsCampaigns.tenantId,tenantIds));
    await db.delete(adsAccounts).where(inArray(adsAccounts.tenantId,tenantIds));
    await db.delete(clients).where(inArray(clients.tenantId,tenantIds));
    await db.delete(tenants).where(inArray(tenants.id,tenantIds));
  });

  it('suma solo del 19 de noviembre al 18 de diciembre y enlaza ese periodo',async()=>{
    const rows=await detectTerms(mixed.tenantId,mixed.accountId,now);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({id:'pmax-brand',ops:[31]});
    expect(rows[0].detail).toMatch(/^10 clics /);
    expect(rows[0].period).toContain('sin los 2 últimos días');
    const url=new URL(rows[0].href,'https://prueba.invalid');
    expect(url.pathname).toBe('/dashboard/ads/cuentas/'+mixed.accountId+'/rendimiento');
    expect(url.searchParams.get('nivel')).toBe('terminos');
    expect(url.searchParams.get('desde')).toBe('2026-11-19');
    expect(url.searchParams.get('hasta')).toBe('2026-12-18');
    expect(network).not.toHaveBeenCalled();
  });

  it('usa el día local de la cuenta para mover la ventana',async()=>{
    // Una hora antes aún es 20 de diciembre en Madrid: ventana del 18 nov al 17 dic.
    const rows=await detectTerms(mixed.tenantId,mixed.accountId,new Date('2026-12-20T22:30:00Z'));
    expect(rows).toHaveLength(1);
    expect(rows[0].detail).toMatch(/^1004 clics /);
    const query=new URL(rows[0].href,'https://prueba.invalid').searchParams;
    expect([query.get('desde'),query.get('hasta')]).toEqual(['2026-11-18','2026-12-17']);
  });

  it('no genera avisos solo con días inmaduros',async()=>{
    expect(await detectTerms(immature.tenantId,immature.accountId,now)).toEqual([]);
  });

  it('no da acceso a otro tenant',async()=>{
    expect(await detectTerms(immature.tenantId,mixed.accountId,now)).toEqual([]);
    expect(await detectTerms(crypto.randomUUID(),mixed.accountId,now)).toEqual([]);
  });

  it('sin periodo efectivo no inventa fechas',async()=>{
    const real=maturePeriod({p:'30'},'2026-12-21');
    vi.mocked(maturePeriod).mockReturnValueOnce({...real,effective:null});
    expect(await detectTerms(mixed.tenantId,mixed.accountId,now)).toEqual([]);
  });
});
