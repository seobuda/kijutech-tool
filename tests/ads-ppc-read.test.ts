import {beforeEach,expect,it,vi} from 'vitest';
import {readPpc,resolvePpcName} from '@/lib/ads/ppc-read';
import {runQuery,type AdsConnection} from '@/lib/ads/client';
vi.mock('@/lib/ads/client',()=>({runQuery:vi.fn()}));
const run=vi.mocked(runQuery);
const conn={mode:'oauth'} as AdsConnection;
const customer='1234567890', root='customers/'+customer;
const campaign={id:'2',resourceName:root+'/campaigns/2',name:'Ejemplo',status:'PAUSED',advertisingChannelType:'SEARCH',
  biddingStrategyType:'MANUAL_CPC',geoTargetTypeSetting:{positiveGeoTargetType:'PRESENCE'},
  networkSettings:{targetContentNetwork:false,targetSearchNetwork:true}};
const adGroup={id:'3',resourceName:root+'/adGroups/3',name:'Grupo',status:'ENABLED',cpcBidMicros:'420000'};
const criterion={resourceName:root+'/campaignCriteria/2~4',criterionId:'4',negative:false,type:'LOCATION',location:{geoTargetConstant:'geoTargetConstants/5'}};
const row={campaign,adGroup};
const seed=()=>({
  customer:[{customer:{id:customer,manager:false,status:'ENABLED',currencyCode:'EUR',timeZone:'Europe/Madrid'}}],
  campaign:[{campaign}],ad_group:[row],
  ad_group_criterion:[{...row,adGroupCriterion:{resourceName:root+'/adGroupCriteria/3~7',criterionId:'7',status:'ENABLED',negative:false,keyword:{text:'ejemplo',matchType:'EXACT'}}}],
  ad_group_ad:[{...row,adGroupAd:{resourceName:root+'/adGroupAds/3~8',status:'ENABLED',ad:{id:'8',finalUrls:['https://example.org/'],responsiveSearchAd:{headlines:[{text:'Ejemplo'}],descriptions:[{text:'Descripción'}]}}}}],
  campaign_criterion:[{campaign,campaignCriterion:criterion}],
  geo_target_constant:[{geoTargetConstant:{id:'5',canonicalName:'Lugar',status:'ENABLED'}}],
  campaign_shared_set:[{campaign,sharedSet:{resourceName:root+'/sharedSets/9',id:'9'}}],
  shared_criterion:[{sharedSet:{resourceName:root+'/sharedSets/9'},sharedCriterion:{keyword:{text:'excluir'}}}],
  mobile_app_category_constant:[{mobileAppCategoryConstant:{id:'60008',name:'Games'}}]
});
let rows:Record<string,Record<string,unknown>[]>;
beforeEach(()=>{
  rows=seed();
  run.mockReset().mockImplementation(async(_conn,c,q,opts)=>{
    expect(c).toBe(customer);
    expect(opts?.person).toBe(true);
    expect(q.gaql).toMatch(/^SELECT .* LIMIT \d+$/);
    const table=q.gaql.match(/ FROM (\w+)/)![1];
    if(['ad_group','ad_group_criterion','ad_group_ad','campaign_criterion','campaign_shared_set'].includes(table))
      expect(q.gaql).toContain('campaign.id = 2');
    if(!rows[table])throw new Error('Consulta desconocida');
    return rows[table];
  });
});
it('no trae recursos hasta elegir campaña y no ofrece campañas de otra cuenta',async()=>{
  expect((await readPpc(conn,customer)).campaigns[0]).toMatchObject({status:'PAUSED',partners:true,display:false,manualCpc:true});
  expect(run).toHaveBeenCalledTimes(2);
  rows.campaign=[{campaign:{...campaign,resourceName:'customers/9876543210/campaigns/2'}}];
  await expect(readPpc(conn,customer)).rejects.toThrow();
});
it('traduce micros, palabras, anuncios y ubicaciones incluyendo listas de negativas',async()=>{
  const data=await readPpc(conn,customer,'2');
  expect(data.groups[0].bid).toBe(0.42);
  expect(data.negatives).toEqual(['excluir']);
  expect(data.locations[0]).toMatchObject({id:'4',geoId:'5',name:'Lugar',negative:false});
  expect(data.keywords[0]).toMatchObject({id:'7',bid:0,groupId:'3',match:'EXACT'});
  expect(data.ads[0].headlines).toEqual(['Ejemplo']);
});
it('bloquea inyección, simulación y cuentas inválidas antes de consultar',async()=>{
  await expect(readPpc(conn,customer,'2 OR 1=1')).rejects.toThrow();
  await expect(readPpc(conn,'1')).rejects.toThrow();
  await expect(readPpc({...conn,mode:'sim'},customer)).rejects.toThrow();
  await expect(resolvePpcName(conn,customer,10,'5)')).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
});
it('rechaza campañas ausentes, exceso, grupos huérfanos y constantes no verificadas',async()=>{
  for(const [table,items] of Object.entries({campaign:[],ad_group:[],shared_criterion:Array(5001).fill({}),geo_target_constant:[],campaign_criterion:[...rows.campaign_criterion,...rows.campaign_criterion]})){
    rows={...seed(),[table]:items};
    await expect(readPpc(conn,customer,'2')).rejects.toThrow();
  }
});
it('no redondea una franja de minutos a horas',async()=>{
  rows.campaign_criterion=[{campaign,campaignCriterion:{...criterion,type:'AD_SCHEDULE',adSchedule:{dayOfWeek:'MONDAY',startHour:8,endHour:10,startMinute:'FIFTEEN',endMinute:'ZERO'}}}];
  await expect(readPpc(conn,customer,'2')).rejects.toThrow();
});
it('resuelve únicamente identificadores comprobados',async()=>{
  expect(await resolvePpcName(conn,customer,30,'60008')).toBe('Games');
  rows.mobile_app_category_constant=[{mobileAppCategoryConstant:{id:60008,name:'Games'}}];
  expect(await resolvePpcName(conn,customer,30,'60008')).toBe('Games');
  expect(await resolvePpcName(conn,customer,9,'5')).toBe('Lugar');
  await expect(resolvePpcName(conn,customer,10,'6')).rejects.toThrow();
  await expect(resolvePpcName(conn,customer,30,'8')).rejects.toThrow();
});

it.each([53,58])('consulta estados de experimentos compatibles y detecta la campaña en el control %i',async op=>{
 const experiment=root+'/experiments/99';
 rows.experiment=[{experiment:{resourceName:experiment,type:'SEARCH_CUSTOM',name:'Prueba',status:'SETUP'}}];
 rows.experiment_arm=[{experimentArm:{resourceName:root+'/experimentArms/99~1',experiment,campaigns:[campaign.resourceName],control:true,trafficSplit:'50'}}];
 const data=await readPpc(conn,customer,campaign.id,op);
 expect(data.experiment).toBe(true);
 expect(data.arms?.[0].trafficSplit).toBe(50);
 expect(run.mock.calls.find(c=>c[2].gaql.includes(' FROM experiment '))?.[2].gaql).toContain("experiment.status IN ('SETUP','INITIATED','ENABLED')");
});
it('las conversiones se limitan al propietario y al objetivo de la campaña',async()=>{
 rows.conversion_action=['customers/1111111111',root].map((ownerCustomer,i)=>({conversionAction:{id:String(i+1),name:'Lead',ownerCustomer,category:'QUALIFIED_LEAD',origin:'WEBSITE',primaryForGoal:true,countingType:'ONE_PER_CLICK'}}));
 rows.campaign_conversion_goal=[{campaignConversionGoal:{category:'QUALIFIED_LEAD',origin:'WEBSITE',biddable:false}}];
 const original=run.getMockImplementation()!;
 run.mockImplementation(async(c,id,q,o)=>q.gaql.startsWith('SELECT segments.conversion_action')?[{segments:{conversionAction:root+'/conversionActions/2'},metrics:{allConversions:3}}]:original(c,id,q,o));
 const inv=await readPpc(conn,customer,campaign.id,65);
 expect(inv.actions).toMatchObject([{id:'2',recent:3}]);
 expect(run.mock.calls.find(c=>c[2].gaql.includes(' FROM campaign_conversion_goal '))?.[2].gaql).toContain(campaign.resourceName);
});
