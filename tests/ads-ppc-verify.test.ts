import {it,expect} from 'vitest';
import {verifiedPpc} from '@/lib/ads/ppc-verify';
import {type PpcInventory,type PpcInput,ORIGINAL_PPC_IDS as PPC_IDS} from '@/lib/ads/ppc-types';
import {buildPpc} from '@/lib/ads/ppc-plan';
import {type Slot} from '@/lib/ads/execution/target-draft';

const customerId='1234567890', campaignId='1',groupId='2',criterionId='3',adId='4',geoId='5';
const root='customers/'+customerId, campaign=root+'/campaigns/1',criteria=root+'/campaignCriteria/1~',group=root+'/adGroups/2',
  keywords=root+'/adGroupCriteria/2~',ads=root+'/adGroupAds/2~';

const before=():PpcInventory=>({
  customerId,currency:'EUR',timeZone:'Europe/Madrid',
  campaigns:[{id:campaignId,status:'PAUSED',manualCpc:true,partners:true,display:true,presence:false,name:'Campaña'}],
  groups:[{id:groupId,bid:1,status:'ENABLED',name:'Grupo'}],
  keywords:[{id:criterionId,groupId,bid:1,status:'ENABLED',text:'prueba',match:'BROAD'}],
  locations:[{id:criterionId,geoId,name:'Lugar',negative:false,modifier:1}],
  devices:['MOBILE','DESKTOP','TABLET'].map((device,i)=>({id:String(10+i),device,modifier:1})),
  ads:['4','6','7'].map(id=>({id,groupId,status:'ENABLED',url:'https://example.org/a',headlines:['Uno','Dos','Tres'],descriptions:['Texto uno','Texto dos']})),
  placements:[],appCategories:[],exclusions:[],schedule:[],negatives:[]
});
function fixture(op:number){
  const a=before(),b=before(),input:PpcInput={op,campaignId,groupId,criterionId,geoId,adId,reason:'Ensayo ficticio',term:'prueba',reviewed:true,bid:op===41?0.9:1.1,
    day:op===3?'TUESDAY':'MONDAY',from:0,to:op===2?3:24,pct:op===24?-10:10,
    url:'https://example.org/b',placement:'example.net',appCategoryId:'60008',match:'EXACT'};
  let resources:string[]=[];
  if([1,2,3,6].includes(op)){
    a.schedule=[{criterionId:'15',day:'MONDAY',start:0,end:24},{criterionId:'16',day:'TUESDAY',start:7,end:12}];
    const slots:Slot[]=[{day:'MONDAY',start:op===1?7:op===2?3:0,end:24,...(op===6?{bidModifier:1.1}:{})}];
    if(op!==3)slots.push({day:'TUESDAY',start:7,end:12});
    b.schedule=slots.map((s,i)=>({...s,criterionId:String(20+i)}));
    resources=[...a.schedule,...b.schedule].map(s=>criteria+s.criterionId);
  }else if(op===7||op===27||op===28){
    if(op===7)b.campaigns[0].presence=true;
    if(op===27)b.campaigns[0].partners=false;
    if(op===28)b.campaigns[0].display=false;
    resources=[campaign];
  }else if(op>=8&&op<=11){
    if(op===8)b.locations=[];
    if(op===9||op===10){a.locations=[];b.locations[0].negative=op===9;}
    if(op===11)b.locations[0].modifier=1.1;
    const second={...before().locations[0],id:'88',geoId:'88'};
    a.locations.push(second);b.locations.push(second);
    resources=[criteria+criterionId];
  }else if(op>=13&&op<=15){
    a.keywords=[];b.keywords=[];
    const match=op===14?'PHRASE':'EXACT';
    b.exclusions=[{kind:'KEYWORD',id:'8',value:'prueba',match}];
    b.negatives=['prueba'];
    resources=[criteria+'8'];
  }else if(op>=19&&op<=21){
    if(op===20)for(const v of [a,b])v.keywords.push({...v.keywords[0],id:'91',text:'otra'});
    if(op!==19)b.keywords[0].status='PAUSED';
    if(op!==20){b.keywords.push({...a.keywords[0],id:'8',match:'EXACT'});resources.push(keywords+'8');}
    if(op!==19)resources.push(keywords+criterionId);
  }else if(op>=24&&op<=26){
    const dev=b.devices[op-24];
    dev.modifier=op===24?0.9:op===25?1.1:0;
    resources=[criteria+dev.id];
  }else if(op===29||op===30){
    b.exclusions=[{id:'8',kind:op===29?'PLACEMENT':'MOBILE_APP_CATEGORY',value:op===29?'example.net':'60008'}];
    resources=[criteria+'8'];
  }else if(op===40||op===41||op===45){
    const newBid=op===41?0.9:1.1;
    if(op===45)b.keywords[0].bid=newBid;
    else b.groups[0].bid=newBid;
    resources=[op===45?keywords+criterionId:group];
  }else{
    if(op===47)b.ads[0].status='PAUSED';
    else b.ads.push({...a.ads[0],id:'8',status:'PAUSED',url:input.url!});
    resources=[ads+(op===47?adId:'8')];
  }
  const {operations}=buildPpc(customerId,input,a,'Constante');
  return {a,b,input,operations,resources};
}

it.each([...PPC_IDS])('relectura %i exige cambio, recibo completo y campaña sin activar',op=>{
  const {a,b,input,operations,resources}=fixture(op);
  expect(verifiedPpc(input,a,b,operations,resources)).toBe(true);
  expect(verifiedPpc(input,a,a,operations,resources)).toBe(false);
  expect(verifiedPpc(input,a,b,operations,[...resources,resources[0]])).toBe(false);
  expect(verifiedPpc(input,a,b,operations,resources.map(r=>r.replace(customerId,'9999999999')))).toBe(false);
  expect(verifiedPpc(input,a,b,[{},...operations.slice(1)],resources)).toBe(false);
  b.campaigns[0].status='ENABLED';
  expect(verifiedPpc(input,a,b,operations,resources)).toBe(false);
});

import {describe,vi,beforeAll,afterAll,afterEach} from 'vitest';
import {eq} from 'drizzle-orm';
import {db} from '@/lib/db/drizzle';
import {tenants,users,adsAccounts} from '@/lib/db/schema';
import * as permissions from '@/lib/auth/permissions';
import * as ws from '@/lib/ads/write-store';
import * as settings from '@/lib/ads/settings';
import * as reader from '@/lib/ads/ppc-read';
import * as api from '@/lib/ads/client';
import * as pages from '@/lib/core/crawler';
import {createWritePlan} from '@/lib/ads/write-confirm';
import {planPpc,executeConfirmed} from '@/lib/ads/writes';

describe.skipIf(process.env.ADS17_ISOLATED_DB!=='1')('PPC con billete y base aislada, transporte ficticio',()=>{
  let tid='',account='',uid=0;
  const person=()=>({id:uid,name:'Piloto',email:'piloto@example.invalid'});
  beforeAll(async()=>{
    expect(new URL(process.env.POSTGRES_URL!).pathname).toMatch(/^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/);
    const [u]=await db.select({id:users.id}).from(users).limit(1);
    uid=u.id;
    const [tenant]=await db.insert(tenants).values({name:'Prueba PPC',slug:'test-ppc-'+crypto.randomUUID()}).returning();
    tid=tenant.id;
    const [a]=await db.insert(adsAccounts).values({tenantId:tid,customerId,tracked:true,status:'ENABLED',name:'Prueba PPC',simulated:false}).returning();
    account=a.id;
    await ws.upsertWriteSettings(tid,{writesEnabled:true,negativesEnabled:true,writerUserIds:[uid]});
    await ws.setWriteAccount(tid,account,{enabled:true,clientNotifiedOn:'2025-01-01',updatedBy:uid});
    expect(await ws.setPpcPermission(tid,account,true,uid)).toBe(true);
  });
  afterAll(async()=>{if(tid)await db.delete(tenants).where(eq(tenants.id,tid));});
  afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
  function mock(op:number,mode='ok'){
    const {a,b,input,resources,operations}=MORE_PPC_IDS.some(n=>n===op)?(()=>{
      const {a,b,x,r}=moreFixture(op);return {a,b,input:x,resources:r,operations:buildPpc(customerId,x,a).operations};
    })():fixture(op);
    vi.spyOn(permissions,'getTenantRoleNames').mockResolvedValue(mode==='editor'?['editor']:['super_admin']);
    const calls:boolean[]=[];
    const conn:api.AdsConnection={tenantId:tid,mode:'oauth',key:null,apiVersion:'v26',developerToken:'test',
      mccId:customerId,dailyOpsBudget:20000,oauth:api.oauthHandle({email:null,clientId:'test',clientSecret:'test',refreshToken:'test'})};
    vi.stubGlobal('fetch',vi.fn(async (url:string,opts:RequestInit)=>{
      if(String(url).includes('oauth2.googleapis.com'))return Response.json({access_token:'test',expires_in:3600});
      if(!String(url).endsWith('/customers/'+customerId+'/googleAds:mutate'))throw Error('Destino inesperado');
      const body=JSON.parse(String(opts.body));
      expect(body.mutateOperations).toEqual(operations);
      expect(body.partialFailure).toBe(false);
      calls.push(body.validateOnly);
      if(!body.validateOnly&&mode==='reject')return Response.json({error:{}},{status:400});
      return Response.json(body.validateOnly?{}:{mutateOperationResponses:resources.map(resourceName=>({result:{resourceName}}))});
    }));
    vi.spyOn(settings,'connectionFor').mockResolvedValue({conn,row:null,reason:null});
    vi.spyOn(reader,'readPpc').mockImplementation(async()=>calls.includes(false)&&mode!=='missing'?b:a);
    vi.spyOn(reader,'resolvePpcName').mockResolvedValue('Constante');
    vi.spyOn(api,'runQuery').mockResolvedValue([{metrics:{clicks:'2',conversions:0}}]);
    vi.spyOn(pages,'safeFetcher').mockResolvedValue({status:200,contentType:'text/html',body:'html',location:null,xRobots:null,ms:1,bytes:4});
    const prepare=async()=>createWritePlan(tid,uid,await planPpc(tid,person(),account,input));
    return {calls,prepare,a,input,conn};
  }
  it.each([18,32,59,60])('un editor no puede preparar la operación %i reservada',async op=>{
    const {calls,prepare}=mock(op,'editor');
    await expect(prepare()).rejects.toThrow(/superadministrador/);
    expect(calls).toEqual([]);
  });
  it.each([...PPC_IDS,...MORE_PPC_IDS])('operación %i valida, aplica una vez y verifica',async op=>{
    const {calls,prepare}=mock(op);
    const {ticketId}=await prepare();
    expect(calls).toEqual([]);
    const done=await executeConfirmed(tid,person(),ticketId);
    expect((await ws.getWrite(tid,done.writeId!))?.status).toBe('aplicada');
    await expect(executeConfirmed(tid,person(),ticketId)).rejects.toThrow();
    expect(calls).toEqual([true,false]);
  });
  it('no envía ni la validación si no queda margen para verificar',async()=>{
    const {calls,prepare,conn}=mock(27);
    const {ticketId}=await prepare();
    conn.dailyOpsBudget=20;
    await expect(executeConfirmed(tid,person(),ticketId)).rejects.toThrow(/Falta cupo/);
    expect(calls).toEqual([]);
    expect(await ws.uncertainPpc(tid,account)).toBe(false);
  });
  it('un consumo concurrente después de validar frena el envío sin dejarlo incierto',async()=>{
    const {calls,prepare}=mock(27);
    const {ticketId}=await prepare();
    vi.spyOn(ws,'admitPpcUsage').mockResolvedValueOnce(1).mockResolvedValueOnce(null);
    await expect(executeConfirmed(tid,person(),ticketId)).rejects.toThrow(/Falta cupo/);
    expect(calls).toEqual([true]);
    expect(await ws.uncertainPpc(tid,account)).toBe(false);
  });
  it('dos solicitudes concurrentes no superan el límite ni cobran los intentos rechazados',async()=>{
    const charge=(n:number)=>ws.admitPpcUsage(tid,'2020-01-01',n,10);
    expect(await charge(11)).toBeNull();
    expect((await Promise.all([charge(6),charge(6)])).sort()).toEqual([6,null]);
    expect(await charge(4)).toBe(10);
    expect(await charge(1)).toBeNull();
  });
  it('caduca a los dos minutos sin enviar nada a Google',async()=>{
    const {calls,prepare}=mock(27);
    const plan=await prepare();
    await expect(executeConfirmed(tid,person(),plan.ticketId,{now:new Date(plan.expiresAt)})).rejects.toThrow(/2 minutos/);
    expect(calls).toEqual([]);
  });
  it('bloquea un cambio si se retira al editor después de preparar',async()=>{
    const {calls,prepare}=mock(27);
    const plan=await prepare();
    await ws.upsertWriteSettings(tid,{writerUserIds:[]});
    try{
      await expect(executeConfirmed(tid,person(),plan.ticketId)).rejects.toThrow(/lista de personas/);
      expect(calls).toEqual([]);
    }finally{await ws.upsertWriteSettings(tid,{writerUserIds:[uid]});}
  });
  it.each([[],[{metrics:{clicks:'0',conversions:0}}],[{metrics:{clicks:'8',conversions:1}}]].map(rows=>({rows})))('rechaza negativas sin evidencia reciente de clics sin conversión ($rows)',async({rows})=>{
    const {calls,prepare}=mock(15);
    vi.mocked(api.runQuery).mockResolvedValue(rows);
    await expect(prepare()).rejects.toThrow(/30 días/);
    expect(calls).toEqual([]);
  });
  it('impide proponer cambios en DYM Vilanova aunque esté pausada',async()=>{
    const {calls,prepare,a}=mock(27);
    a.campaigns[0].name='DYM Vilanova';
    await expect(prepare()).rejects.toThrow(/protegida/i);
    expect(calls).toEqual([]);
  });
  it('cancela el billete si cambia la cuenta o falta la revisión',async()=>{
    const {calls,a,input,prepare}=mock(27);
    await expect(planPpc(tid,person(),account,{...input,reviewed:false})).rejects.toThrow();
    const {ticketId}=await prepare();
    a.campaigns[0].status='ENABLED';
    await expect(executeConfirmed(tid,person(),ticketId)).rejects.toThrow();
    expect(calls).toEqual([]);
  });
  it('un rechazo inequívoco no bloquea la cuenta',async()=>{
    const {prepare}=mock(27,'reject');
    await expect(executeConfirmed(tid,person(),(await prepare()).ticketId)).rejects.toThrow(/No se aplicó/);
    expect(await ws.uncertainPpc(tid,account)).toBe(false);
  });
  it('relectura sin efecto bloquea reintentos y se concilia una vez sin reenviar',async()=>{
    const {prepare,calls}=mock(27,'missing');
    await expect(executeConfirmed(tid,person(),(await prepare()).ticketId)).rejects.toThrow(/sin verificar/);
    await expect(prepare()).rejects.toThrow(/pendiente/);
    const [w]=await ws.listWrites(tid);
    expect(w.status).toBe('incierta');
    expect(await ws.resolvePpcRecord(tid,w.id,uid,false,'Verificado manualmente')).toBe(account);
    expect(await ws.resolvePpcRecord(tid,w.id,uid,false,'Segundo intento')).toBeUndefined();
    expect(await ws.uncertainPpc(tid,account)).toBe(false);
    expect(calls).toEqual([true,false]);
  });
});

import {MORE_PPC_IDS} from '@/lib/ads/ppc-types';
function moreFixture(op:number){
 const a=before(),x:PpcInput={op,campaignId,reason:'Ensayo ficticio',reviewed:true,evidence:'Aprobado en prueba ficticia',groupId,criterionId,adId,from:9,to:17,reviewDate:'2027-01-01',start:'2026-12-01',end:'2026-12-03',terms:['otra','tercera'],amount:[34,36,39,43].includes(op)?9:11,cap:10000,ceiling:15,second:'8',target:'7',headline:'Nuevo titular',description:'Nueva descripción',index:0,url:'https://example.org/b'};
 a.today='2026-12-19';
 const state={id:'1',name:'Campaña',budgetId:'11',status:'PAUSED',daily:10,shared:false,portfolio:false,learning:false,strategy:op===44?'MANUAL_CPC':'TARGET_CPA',cpa:10};
 a.money={all:[state,{...state,name:'Otra',id:'8',budgetId:'12'}],spent:40,days:12,conversions:{'1':38}};
 a.assets=[{id:'7',type:op===4?'CALL':'CALLOUT',text:'Antiguo',phone:'123456789',country:'ES',end:'2026-01-01'}];
 a.keywords[0].urls=['https://example.org/a'];
 a.keywords.push({...a.keywords[0],id:'8'});
 a.ads[0].rejected=true;a.experiment=false;a.experiments=[];a.arms=[];
 a.exclusions=[{id:'3',kind:'KEYWORD',value:'antigua',match:'EXACT'}];
 a.brands=[{id:'7',name:'Marca',excluded:false}];a.search=[{id:'8',name:'Marca'}];a.subs=['ADD_KEYWORD'];
 a.actions=['7','8'].map(id=>({id,name:'Conversión '+id,primary:id==='7',category:'QUALIFIED_LEAD',origin:'WEBSITE',counting:'MANY_PER_CLICK',recent:4}));
 a.goals=[{category:'QUALIFIED_LEAD',origin:'WEBSITE',biddable:false}];a.outages=[];
 const b=structuredClone(a);let r:string[]=[];
 if(op===5){
   const days:Slot['day'][]=['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY'];
   b.schedule=days.map((day,i)=>({day,start:9,end:17,criterionId:String(20+i)}));r=b.schedule.map(t=>criteria+t.criterionId);
 }else if([12,16].includes(op)){
   for(const [i,value] of x.terms!.entries()){const id=String(i+10);b.exclusions!.push({id,kind:'KEYWORD',value,match:op===12?'PHRASE':'EXACT'});r.push(criteria+id)}
 }else if(op===18){b.exclusions=[];r=[criteria+'3']}
 else if(op===22){x.target='2~8';b.keywords[0].status='PAUSED';r=[keywords+'3']}
 else if(op===23){
   x.target='DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING';r=[root+'/campaignBudgets/99',root+'/campaigns/66'];
   x.bid=0.1;b.brandWords=x.terms!.map((text,i)=>({text,groupId:'55',id:String(i+10),bid:0.1}));
   r.push(root+'/adGroups/55',...b.brandWords.map(w=>root+'/adGroupCriteria/55~'+w.id));
   b.money!.all.push({...state,id:'66',budgetId:'99',daily:11,strategy:'MANUAL_CPC',name:'Marca · Campaña · 1'});
 }else if(op===31){a.channel='PERFORMANCE_MAX';b.brands![0].excluded=true;b.brands![0].criterion='55';r=[criteria+'55']}
 else if(op===32){x.target='ADD_KEYWORD';b.subs=[];b.pausedSubs=['ADD_KEYWORD'];r=[root+'/recommendationSubscriptions/ADD_KEYWORD']}
 else if(op>=33&&op<=39){
   b.money!.all[0].daily=x.amount!;r=[root+'/campaignBudgets/11'];
   if(op===35){b.money!.all[1].daily=9;r.push(root+'/campaignBudgets/12')}
 }else if([42,43,44].includes(op)){
   b.money!.all[0].cpa=x.amount!;if(op===44){b.money!.all[0].strategy='MAXIMIZE_CONVERSIONS';b.campaigns[0].manualCpc=false}r=[campaign];
 }else if([46,48,49,53,58].includes(op)){
   const ad=structuredClone(a.ads[0]);ad.id='98';ad.status='PAUSED';
   if([46,48,53].includes(op))ad.headlines[0]=x.headline!;
   if([46,49,53].includes(op))ad.descriptions[0]=x.description!;
   if(op===58)ad.url=x.url!;
   b.ads.push(ad);r=[ads+'98'];
   if(op===53||op===58){
     const experiment=root+'/experiments/99';
     b.experiments=[{resourceName:experiment,name:'Brain '+(op===53?'anuncio':'página')+' 1 4 2026-12-19',type:'SEARCH_CUSTOM',status:'SETUP'}];
     b.arms=[true,false].map((control,i)=>({experiment,control,resourceName:root+'/experimentArms/99~'+(i+1),trafficSplit:50,campaigns:control?[campaign]:[]}));
     r.push(experiment,...b.arms.map(y=>y.resourceName));
   }
 }else if([4,50,51].includes(op)){
   const type=op===4?'CALL':op===50?'SITELINK':'CALLOUT';
   r=[root+'/assets/88',root+'/campaignAssets/1~88~'+type];
   if(op===4){
     const days:Slot['day'][]=['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY'];
     b.assets=[{...a.assets[0],id:'88',slots:days.map(day=>({day,start:9,end:17}))}];r.push(root+'/campaignAssets/1~7~CALL');
   }else b.assets!.push({id:'88',type,text:x.headline!,url:x.url});
 }else if(op===52){b.assets=[];r=[root+'/campaignAssets/1~7~CALLOUT']}
 else if(op===56){a.campaigns[0].status='ENABLED';r=[campaign]}
 else if(op===59){b.actions![0].counting='ONE_PER_CLICK';r=[root+'/conversionActions/7']}
 else if(op===60){b.actions![0].primary=false;b.actions![1].primary=true;r=['8','7'].map(id=>root+'/conversionActions/'+id)}
 else if(op===61){b.outages=[{id:'88',start:x.start!,end:x.end!,exact:true}];r=[root+'/biddingDataExclusions/88']}
 else if(op===65){x.target='QUALIFIED_LEAD~WEBSITE';b.goals![0].biddable=true;r=[root+'/campaignConversionGoals/1~'+x.target]}
 return {a,b,x,r};
}
it.each([...MORE_PPC_IDS])('operación %i · exige revisión, recibo exacto y relectura',op=>{
 const {a,b,x,r}=moreFixture(op);
 const {operations}=buildPpc(customerId,x,a);
 expect(verifiedPpc(x,a,b,operations,r)).toBe(true);
 expect(verifiedPpc(x,a,a,operations,r)).toBe(false);
 expect(verifiedPpc(x,a,b,operations,r.map(t=>t.replace(customerId,'9999999999')))).toBe(false);
 expect(()=>buildPpc(customerId,{...x,reviewed:false},a)).toThrow();
 expect(()=>buildPpc(customerId,{...x,evidence:''},a)).toThrow();
});

it('no ignora gasto activo sin proyección diaria ni admite un CPA fraccionado en estrategia',()=>{
 const {a,x}=moreFixture(33);
 Object.assign(a.money!.all[1],{dailyBudget:false,status:'ENABLED'});
 expect(()=>buildPpc(customerId,x,a)).toThrow(/sin presupuesto diario/);
 const y=moreFixture(44);
 expect(()=>buildPpc(customerId,{...y.x,amount:10.00999999},y.a)).toThrow();
});

it.each([53,58])('el ensayo %i no se programa y se comprueba el reparto antes de darlo por bueno',op=>{
 const {a,b,x,r}=moreFixture(op);
 const {operations}=buildPpc(customerId,x,a);
 expect(JSON.stringify(operations)).not.toContain('ENABLED');
 b.arms![1].trafficSplit=10;
 expect(verifiedPpc(x,a,b,operations,r)).toBe(false);
 a.experiment=true;
 expect(()=>buildPpc(customerId,x,a)).toThrow(/experimentos/);
});
it('la campaña de marca se crea con grupo y palabras pausados, sin anuncios',()=>{
 const {a,b,x,r}=moreFixture(23);
 const {operations}=buildPpc(customerId,x,a);
 expect(JSON.stringify(operations)).not.toMatch(/ENABLED|adGroupAdOperation/);
 b.brandWords![0].bid=20;
 expect(verifiedPpc(x,a,b,operations,r)).toBe(false);
});
it.each([32,59,60])('alcance explícito de toda la cuenta al confirmar %i',op=>{
 const {a,x}=moreFixture(op);
 expect(buildPpc(customerId,x,a).lines[0]).toMatch(/toda la cuenta/);
});
