import {randomUUID} from 'node:crypto';
import {and,eq,inArray} from 'drizzle-orm';
import {describe,it,expect,afterAll,beforeAll} from 'vitest';
import {db} from '@/lib/db/drizzle';
import {adsAccounts,clients,adsPilotExercises} from '@/lib/db/schema';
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
      id,tenantId,clientId:client,simulated:i===0,customerId:String(8900040000+i)
    })));
  });
  afterAll(async()=>{
    if(!safe()||!fx) return;
    await loginAs(null);
    await db.delete(adsAccounts).where(inArray(adsAccounts.id,[account,other]));
    if(client) await db.delete(clients).where(eq(clients.id,client));
    await cleanupFixtures();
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
