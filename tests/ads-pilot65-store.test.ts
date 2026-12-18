import { refreshPilotSignals } from '@/lib/ads/pilot-early-store';
import { listOutcomes,measuredHistory } from '@/lib/ads/plan-store';
import { reviewQueue } from '@/lib/ads/pilot-reviews';
import { pilotChecks } from '@/lib/ads/pilot-checks-store';
import { recordPilotReview } from '@/app/(dashboard)/dashboard/ads/_piloto/review-actions';
import { adsOutcomes,clientLeads,adsLeadSettings,adsLeadClients,adsLeadLinks } from '@/lib/db/schema';
import {randomUUID} from 'node:crypto';
import {and,eq,inArray} from 'drizzle-orm';
import {describe,it,expect,afterAll,beforeAll} from 'vitest';
import {db} from '@/lib/db/drizzle';
import {accountObservations,coverage,sources} from '@/lib/ads/preview/observations';
import {aggregateHours} from '@/lib/ads/execution/hours-observed';
import {adsDailyCoverage,adsDailyCampaign} from '@/lib/db/schema';
import {weekdayReview} from '@/lib/ads/execution/weekdays';
import {addDays} from '@/lib/ads/rules';
import {adsAccounts,clients,adsPilotExercises,adsCampaigns,adsHourlyCampaign,adsPlanData} from '@/lib/db/schema';
import {exerciseProgress,exerciseStep} from '@/lib/ads/preview/exercise-actions';
import {createFixtures,cleanupFixtures,loginAs,type Fixtures} from './fixtures';

describe.skipIf(process.env.ADS17_ISOLATED_DB!=='1')('Registro de prácticas PPC',()=>{
  let fx:Fixtures,client:string;
  const account=randomUUID(),other=randomUUID();
  const safe=()=>/^\/kiju_[a-z0-9]+_test_[a-f0-9]+$/.test(new URL(process.env.POSTGRES_URL!).pathname);
  beforeAll(async()=>{
    if(!safe()) throw Error('Se requiere una base desechable');
    fx=await createFixtures();
    const tenantId=fx.kijutechTenantId;
    const [row]=await db.insert(clients).values({tenantId,name:'Ejemplo PPC'}).returning();
    client=row.id;
    await db.insert(adsAccounts).values([account,other].map((id,i)=>({
      id,tenantId,clientId:client,timeZone:'Europe/Madrid',simulated:i===0,customerId:String(8900040000+i)
    })));
  });
  afterAll(async()=>{
    if(!safe()||!fx) return;
    await loginAs(null);
    await db.delete(adsAccounts).where(inArray(adsAccounts.id,[account,other]));
    if(client) await db.delete(clients).where(eq(clients.id,client));
    await cleanupFixtures();
  });
  it('separa la cobertura de una cuenta de los datos de entrenamiento',async()=>{
    const tenantId=fx.kijutechTenantId, accountId=other, now=new Date('2026-03-04T10:00:00Z');
    expect(await accountObservations(tenantId,account,now)).toBeNull();
    expect(await accountObservations(randomUUID(),accountId,now)).toBeNull();
    const [camp]=await db.insert(adsCampaigns).values({tenantId,accountId,nativeId:'123',status:'ENABLED'}).returning();
    const hour={tenantId,accountId,campaignId:camp.id,day:'2026-03-02',hour:6,impressions:12,clicks:2,cost:'1.01',conversions:'0'};
    await db.insert(adsHourlyCampaign).values([hour,{...hour,hour:7},{...hour,day:'2026-03-04'}]);
    await db.insert(adsPlanData).values([{accountId,tenantId,kind:'segmentos',ok:true,syncedAt:now,data:[{a:1}]},
      {accountId,tenantId,kind:'palabras',ok:true,syncedAt:new Date('2026-01-01'),data:[{a:1}]}]);
    const read=await accountObservations(tenantId,accountId,now);
    expect(read?.rows.map(r=>r.source)).toEqual(['hours','segments']);
    expect(read?.rows[0].detail).toContain('1/90 días observados · 2 clics');
    expect(JSON.stringify(read)).not.toContain(accountId);
    expect(coverage(read!.rows).find(c=>c.id===65)?.observations).toEqual([]);
    expect(new Set(Object.values(sources).flat()).size).toBe(65);
    const total=aggregateHours([hour,{...hour,hour:7}],hour.day,hour.day);
    expect(total.week[0].spend).toBe(2.02);
    expect(()=>aggregateHours([hour,hour],hour.day,hour.day)).toThrow();
    expect(()=>aggregateHours([{...hour,conversions:null}],hour.day,hour.day)).toThrow();
    await db.update(adsCampaigns).set({status:'PAUSED'}).where(eq(adsCampaigns.id,camp.id));
  });
  it('contrasta semanas completas y distingue el informe de 90 días del latido',async()=>{
    const tenantId=fx.kijutechTenantId,accountId=other,now=new Date('2026-09-10T10:00:00Z');
    const [camp]=await db.insert(adsCampaigns).values({tenantId,accountId,nativeId:'456',status:'ENABLED'}).returning();
    const end='2026-09-03';
    const dates=Array.from({length:84},(_,i)=>addDays(end,-i));
    const daily=dates.map((day,i)=>({tenantId,accountId,campaignId:camp.id,day,clicks:10,impressions:100,
      cost:i%7===0?'10.00':'1.00',conversions:'1'}));
    expect(weekdayReview(daily,dates,end,true)?.filter(x=>x.flag).map(x=>x.weekday)).toEqual([4]);
    expect(weekdayReview(daily,dates,end,false)?.some(x=>x.flag)).toBe(false);
    expect(weekdayReview([...daily,daily[0]],dates,end,true)).toBeNull();
    expect(weekdayReview([{...daily[0],conversions:null}],dates,end,true)).toBeNull();
    await db.insert(adsDailyCampaign).values(daily);
    const covered=dates.map(day=>({tenantId,accountId,day,complete:true}));
    await db.insert(adsDailyCoverage).values(covered.slice(1));
    const read=async()=>coverage((await accountObservations(tenantId,accountId,now))!.rows);
    expect((await read())[2].observations).toHaveLength(0);
    const scope={tenantId,id:accountId,timeZone:'Europe/Madrid',tracked:true,simulated:false,clientId:client};
    const item={id:randomUUID(),tenantId,accountId,sourceKind:'plan',campaignNativeIds:['456'],appliedOn:addDays(end,-30)};
    expect((await pilotChecks(scope,[item],now)).get(item.id)?.at(-1)?.state).toBe('sin_datos');
    await db.insert(adsDailyCoverage).values(covered[0]);
    const measured=(await pilotChecks(scope,[item],now)).get(item.id);
    expect(measured?.at(-1)?.state).toBe('estable');
    expect(measured?.at(-1)?.business).toBeUndefined();
    await db.insert(adsOutcomes).values({...item,sourceId:randomUUID(),capability:'A',actionKey:'ensayo',risk:'R2',
      title:'Coste',prediction:{},evalOn:'2026-09-20',status:'esperando'});
    const target=and(eq(adsDailyCampaign.accountId,accountId),eq(adsDailyCampaign.campaignId,camp.id),eq(adsDailyCampaign.day,end));
    await db.update(adsDailyCampaign).set({cost:'120'}).where(target);
    await refreshPilotSignals(tenantId,true,now);
    expect((await reviewQueue(tenantId,[accountId],now)).due).toHaveLength(0);
    await refreshPilotSignals(tenantId,false,now);
    expect((await reviewQueue(tenantId,[accountId],now)).due[0]?.reason).toBe('coste');
    expect((await reviewQueue(tenantId,[accountId],new Date(+now+48*3600000))).due).toHaveLength(0);
    await db.update(adsDailyCampaign).set({cost:'10'}).where(target);
    await refreshPilotSignals(tenantId,false,now);
    expect((await reviewQueue(tenantId,[accountId],now)).pending).toHaveLength(1);
    await db.delete(adsOutcomes).where(eq(adsOutcomes.id,item.id));
    const submittedAt=new Date('2026-09-01T10:00:00Z');
    const contacts=await db.insert(clientLeads).values(Array.from({length:15},()=>({
      tenantId,clientId:client,provider:'gohighlevel',externalId:randomUUID(),submittedAt
    }))).returning();
    await db.insert(adsLeadLinks).values(contacts.map((lead,i)=>({
      tenantId,clientId:client,accountId,leadId:lead.id,platform:'google',campaignNativeId:i===10?'123':'456',
      consent:i===11?'denied':'granted',submittedAt,stage:i===0?'venta':'cualificado',
      expiresAt:i===12?submittedAt:new Date('2026-12-01'),isTest:i===13,stageSource:i===14?'suprimid':null
    })));
    await db.insert(adsLeadClients).values({tenantId,clientId:client,authorized:true,sensitive:false});
    const [setting]=await db.select().from(adsLeadSettings).where(eq(adsLeadSettings.tenantId,tenantId));
    await db.insert(adsLeadSettings).values({tenantId,legalDone:true}).onConflictDoUpdate({target:adsLeadSettings.tenantId,set:{legalDone:true}});
    try{
      const data=(await pilotChecks(scope,[item],now)).get(item.id)?.at(-1);
      expect(data?.business).toMatchObject({total:10,qualified:10,sales:1,limited:false});
      expect(data?.business?.cpq).toBeGreaterThan(0);
      expect((await pilotChecks({...scope,simulated:true},[item],now)).get(item.id)?.at(-1)?.business).toBeUndefined();
    } finally {
      if(setting)await db.update(adsLeadSettings).set({legalDone:setting.legalDone}).where(eq(adsLeadSettings.tenantId,tenantId));
      else await db.delete(adsLeadSettings).where(eq(adsLeadSettings.tenantId,tenantId));
    }
    expect((await pilotChecks(scope,[{...item,campaignNativeIds:['999']}],now)).size).toBe(0);
    const data=[{campaignNativeId:camp.nativeId,device:'MOBILE',dayOfWeek:'MONDAY',hour:4,clicks:22,cost:12,conversions:3}];
    const snapshot={ok:true,syncedAt:now,data,dataFrom:addDays(end,-89),dataTo:end};
    await db.insert(adsPlanData).values({...snapshot,tenantId,accountId,kind:'segmentos'})
      .onConflictDoUpdate({target:[adsPlanData.accountId,adsPlanData.kind],set:snapshot});
    const checks=await read();
    expect(checks[2].observations[0].detail).toContain('jueves 10.00');
    expect(checks[0].observations[0].detail).toContain('22 clics');
    expect(checks[0].observations[0].detail).toContain('No se cumple');
    expect(checks[23].observations[0].detail).toContain('Móvil');
    expect(checks[24].observations.some(x=>x.source==='mobile')).toBe(false);
    expect(checks[1].observations.some(x=>x.source==='night')).toBe(false);
  });
  it('rechaza acceso ajeno, lector, cuenta no simulada y función de dirección',async()=>{
    for(const user of [null,fx.users.lector,fx.users.otraCuenta]){
      await loginAs(user);
      expect(await exerciseProgress(account)).toBeNull();
      expect((await exerciseStep(account,1,0,'preparar','estable')).ok).toBe(false);
    }
    await loginAs(fx.users.editor);
    expect((await exerciseStep(other,1,0,'preparar','estable')).ok).toBe(false);
    expect((await exerciseStep(account,63,0,'preparar','estable')).ok).toBe(false);
  });
  it('detecta una alteración del borrador guardado y exige volver a prepararlo',async()=>{
    await loginAs(fx.users.admin);
    expect((await exerciseStep(account,4,0,'preparar','estable')).ok).toBe(false);
    expect((await exerciseStep(account,4,0,'guiar','estable')).ok).toBe(true);
    const saved=(await exerciseProgress(account))![4].run;
    expect(saved.snapshot?.draft).toBeUndefined();
    await db.update(adsPilotExercises).set({exercise:{...saved,snapshot:{value:saved.snapshot!.value,draft:[]}}})
      .where(and(eq(adsPilotExercises.accountId,account),eq(adsPilotExercises.operation,4)));
    expect((await exerciseStep(account,4,1,'confirmar','estable')).ok).toBe(false);
    await db.delete(adsPilotExercises).where(and(eq(adsPilotExercises.accountId,account),eq(adsPilotExercises.operation,4)));
  });
  it('dos clics simultáneos producen una revisión y conserva el progreso por usuario',async()=>{
    await loginAs(fx.users.editor);
    const step=(rev:number,name:string)=>exerciseStep(account,1,rev,name,'estable');
    const replies=await Promise.all([step(0,'preparar'),step(0,'preparar')]);
    expect(replies.filter(x=>x.ok)).toHaveLength(1);
    expect((await step(1,'confirmar')).ok).toBe(true);
    expect((await step(1,'confirmar')).ok).toBe(false);
    expect((await step(2,'verificar')).ok).toBe(true);
    for(const rev of [3,4,5,6]) expect((await step(rev,'revisar')).ok).toBe(true);
    expect((await exerciseProgress(account))?.[1].run.phase).toBe('cerrada');
    await loginAs(fx.users.admin);
    expect(await exerciseProgress(account)).toEqual({});
    expect(await db.select().from(adsPilotExercises).where(eq(adsPilotExercises.accountId,account))).toHaveLength(7);
  });
  it('separa fechas, cuentas, notas y permisos sin modificar el resultado medido',async()=>{
    const tenantId=fx.kijutechTenantId,now=new Date('2026-03-04T10:00:00Z');
    const base={tenantId,accountId:account,sourceKind:'plan',capability:'A',actionKey:'ensayo',risk:'R2',
      title:'Práctica',prediction:{},appliedOn:'2026-02-01',evalOn:'2026-03-03'};
    const [bad]=await db.insert(adsOutcomes).values([
      {...base,sourceId:randomUUID(),status:'evaluado',verdict:'perjudico',evaluatedAt:now,measured:{note:'Original'}},
      {...base,sourceId:randomUUID(),status:'esperando'},
      {...base,sourceId:randomUUID(),status:'esperando',evalOn:'2026-03-06'},
      {...base,sourceId:randomUUID(),status:'sin_datos'}
    ]).returning();
    expect(await measuredHistory(tenantId,false,now)).toHaveLength(0);
    expect(await measuredHistory(tenantId,true,now)).toHaveLength(1);
    expect(await measuredHistory(tenantId,true,new Date(now.getTime()-1))).toHaveLength(0);
    expect(await measuredHistory(tenantId,true,new Date('2027-03-05'))).toHaveLength(0);
    expect((await listOutcomes(tenantId,account,bad.id))[0].id).toBe(bad.id);
    expect(await listOutcomes(tenantId,other,bad.id)).toHaveLength(0);
    const read=()=>reviewQueue(tenantId,[account],now);
    expect((await read()).due.map(r=>r.reason).sort()).toEqual(['perjudico','retraso','sin_datos']);
    expect((await read()).pending).toHaveLength(1);
    expect(await reviewQueue(fx.otherTenantId,[account],now)).toEqual({due:[],pending:[]});
    expect(await reviewQueue(tenantId,[other],now)).toEqual({due:[],pending:[]});
    const note='Revisar el coste con el responsable';
    const submit=()=>recordPilotReview(account,bad.id,'perjudico',note);
    for(const user of [null,fx.users.lector,fx.users.otraCuenta,fx.users.editor]){
      await loginAs(user);
      expect(await submit()).toBe(false);
    }
    await loginAs(fx.users.admin);
    expect(await recordPilotReview(other,bad.id,'perjudico',note)).toBe(false);
    expect(await recordPilotReview(account,bad.id,'sin_datos',note)).toBe(false);
    expect(await recordPilotReview(account,bad.id,'perjudico','ok')).toBe(false);
    expect((await Promise.all([submit(),submit()])).filter(Boolean)).toHaveLength(1);
    expect((await read()).due).toHaveLength(2);
    const [stored]=await db.select().from(adsOutcomes).where(eq(adsOutcomes.id,bad.id));
    expect(stored.measured).toMatchObject({note:'Original',pilotReview:{note,userId:fx.users.admin.id}});
    expect(stored.verdict).toBe('perjudico');
    const acc={id:account,tenantId,timeZone:'Europe/Madrid'};
    expect((await pilotChecks(acc,[bad],now)).size).toBe(0);
    expect((await pilotChecks({...acc,id:other},[bad],now)).size).toBe(0);
  });
});
