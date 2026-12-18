import 'server-only';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts as a, adsOutcomes as o } from '@/lib/db/schema';
import { zonedParts } from '@/lib/ads/rules';

export type ReviewRow = {
  id:string; accountId:string; account:string; clientId:string|null; simulated:boolean;
  title:string; date:string; reason:'perjudico'|'sin_datos'|'retraso'|'esperando'|'zona'|'coste';
};

export async function reviewQueue(tenantId:string, accountIds:string[], now=new Date()){
  const due:ReviewRow[]=[], pending:ReviewRow[]=[];
  if(!accountIds.length)return {due,pending};
  const rows=await db.select({id:o.id,accountId:a.id,account:a.name,customer:a.customerId,clientId:a.clientId,
    simulated:a.simulated,signal:sql<unknown>`${o.measured}->'pilotSignal'`,zone:a.timeZone,title:o.title,date:o.evalOn,status:o.status,verdict:o.verdict})
    .from(o).innerJoin(a,and(eq(a.tenantId,o.tenantId),eq(a.id,o.accountId)))
    .where(and(eq(o.tenantId,tenantId),inArray(a.id,accountIds),eq(a.tracked,true),
      or(eq(o.status,'esperando'),eq(o.status,'sin_datos'),eq(o.verdict,'perjudico')),
      sql`${o.measured}->'pilotReview' is null`)).orderBy(o.evalOn,o.id);
  const dates=new Map<string,string>();
  for(const row of rows){
    if(row.zone && !dates.has(row.zone))dates.set(row.zone,zonedParts(now,row.zone).date);
    const signal=row.signal as {date?:string;checked?:number}|null;
    const early=signal && typeof signal.checked==='number' && typeof signal.date==='string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(signal.date) && now.getTime()>=signal.checked && now.getTime()-signal.checked<48*3600000;
    const reason=row.verdict==='perjudico'?'perjudico':row.status==='sin_datos'?'sin_datos':!row.zone?'zona':
      row.date<dates.get(row.zone)!?'retraso':early?'coste':'esperando';
    (reason==='esperando'?pending:due).push({id:row.id,accountId:row.accountId,clientId:row.clientId,
      account:row.account??row.customer,title:row.title,date:reason==='coste'?signal!.date!:row.date,simulated:row.simulated,reason});
  }
  due.sort((x,y)=>Number(y.reason==='perjudico')-Number(x.reason==='perjudico'));
  return {due,pending};
}
