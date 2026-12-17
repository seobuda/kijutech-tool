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
    await db.insert(adsDailyCoverage).values(covered[0]);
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
});
