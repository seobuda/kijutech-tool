import 'server-only';
import { and,eq,gte,sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsOutcomes as o,adsAccounts as a } from '@/lib/db/schema';
import { addDays } from '@/lib/ads/rules';
import { pilotChecks } from '@/lib/ads/pilot-checks-store';
import { earlySignal } from '@/lib/ads/pilot-early';

// Solo una señal provisional por resultado. Nunca modifica el veredicto, la memoria o Google.
export async function refreshPilotSignals(tenantId:string,simulated:boolean,now:Date){
  const from=addDays(now.toISOString().slice(0,10),-90);
  const rows=await db.select({id:o.id,accountId:o.accountId,tenantId:o.tenantId,appliedOn:o.appliedOn,
    campaignNativeIds:o.campaignNativeIds,sourceKind:o.sourceKind,zone:a.timeZone,
    previous:sql<boolean>`${o.measured}->'pilotSignal' is not null`})
    .from(o).innerJoin(a,and(eq(a.tenantId,o.tenantId),eq(a.id,o.accountId)))
    .where(and(eq(o.tenantId,tenantId),eq(a.simulated,simulated),eq(a.tracked,true),eq(o.status,'esperando'),gte(o.appliedOn,from)));
  const groups=new Map<string,typeof rows>();
  for(const row of rows){
    if(!groups.has(row.accountId))groups.set(row.accountId,[]);
    groups.get(row.accountId)!.push(row);
  }
  let failures=0;
  for(const [id,items] of groups){
    try{
      const data=await pilotChecks({tenantId,id,timeZone:items[0].zone},items,now);
      for(const row of items){
        const signal=earlySignal(data.get(row.id)??[]);
        if(!signal&&!row.previous)continue;
        const payload=JSON.stringify({...signal,checked:now.getTime()});
        await db.update(o).set({measured:signal?
          sql`jsonb_set(${o.measured},'{pilotSignal}',${payload}::jsonb)`:sql`${o.measured}-'pilotSignal'`})
          .where(and(eq(o.tenantId,tenantId),eq(o.accountId,id),eq(o.id,row.id),eq(o.status,'esperando')));
      }
    }catch{failures++;}
  }
  if(failures)throw new Error(`Controles de coste pendientes en ${failures} cuentas. Se reintentará en la siguiente pasada.`);
}
