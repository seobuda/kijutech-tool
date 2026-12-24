import { Titulo } from '../../../_ui/v2';
import { MeasurementHelp, notaMedicion } from '../measurement-help';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePagePermission,checkPermission } from '@/lib/auth/permissions';
import { PageContainer } from '@/components/ui/page';
import { accountDetail } from '@/lib/ads/views';
import { planView } from '@/lib/ads/plan-views';
import { auditView } from '@/lib/ads/audit-views';
import { accountSignalsView } from '@/lib/ads/signals';
import { pendingTermBatch } from '@/lib/ads/term-store';
import { detectAccount } from '@/lib/ads/detect-account';
import { datosView } from '@/lib/ads/datos-views';
import { resumenPanel } from '@/lib/ads/resumen-panel';
import { addDays,zonedDay } from '@/lib/ads/rules';
import { parsePeriod } from '@/lib/ads/datos';
import { hasPeriod,periodQuery,withPeriod,type RawPeriodQuery } from '@/lib/ads/periodo';
import { day } from '@/lib/ads/format';
import { checkpointLabel } from '@/lib/ads/optimization-results';
import { VERDICT_LABEL } from '@/lib/ads/plan-labels';
import { detectSchedule,type DayReport } from '@/lib/ads/detect-schedule';
import { rangeIssue } from '@/lib/ads/adaptive-days';
import { PeriodPicker } from '../../../_ui/period-picker';
import { ViewTabs } from '../../../view-tabs';
import { AccountOpportunities } from '../account-opportunities';
import cases from '@/lib/ads/execution/cases.json';

export const dynamic='force-dynamic';
type Query=RawPeriodQuery & Partial<Record<'grupo'|'estado'|'limite'|'buscar',string>> & {vista?:string;tecnica?:string;inicio?:string;fin?:string};
const views=[['pendientes','Oportunidades'],['tecnicas','Técnicas'],['periodo','Comparar días'],['resultados','Resultados']];
const link='inline-flex min-h-9 items-center text-sm font-medium text-brand underline underline-offset-2';

export default async function Optimization({params,searchParams}:{params:Promise<{accountId:string}>;searchParams:Promise<Query>}){
  const user=await requirePagePermission('view');
  const {accountId}=await params;
  if(!/^[a-f0-9-]{36}$/i.test(accountId))notFound();
  const t=user.tenantId;
  const [d,access,sp]=await Promise.all([accountDetail(t,accountId),checkPermission('edit'),searchParams]);
  if(!d)notFound();
  const base='/dashboard/ads/cuentas/'+accountId;
  if(!access.ok||d.simulatedMode||d.account.simulated)return <PageContainer>
    <p>La optimización está disponible para editores de cuentas reales.</p>
    <Link href={base} className={link}>Volver al resumen</Link>
  </PageContainer>;
  const now=new Date(),today=zonedDay(now,d.account.timeZone||'Europe/Madrid');
  const centre=base+'/optimizacion',pq=periodQuery(sp,30);
  const saved=new URLSearchParams();
  for(const key of ['grupo','estado','limite','buscar'] as const){
    const value=sp[key];
    if(typeof value==='string'&&value.length<=100)saved.set(key,value);
  }
  const tabs=views.map(([key,label])=>({key,label,href:withPeriod(centre+'?vista='+key+(key==='tecnicas'&&saved.size?'&'+saved.toString():''),hasPeriod(sp)?pq:null)}));
  const active=tabs.find(v=>v.key===sp.vista)?.key??'pendientes';
  const heading=<><Titulo>Optimización de la cuenta</Titulo><ViewTabs tabs={tabs} active={active} label="Optimización de la cuenta"/></>;
  if(active==='resultados'){
    const v=await planView(t,accountId,false,true).catch(()=>null);
    return <PageContainer className="space-y-4">{heading}
      <section className="rounded-lg border bg-card p-4 text-sm">
        <h2 className="font-semibold">Cambios con seguimiento</h2>
        <p className="mt-1 text-muted-foreground">Compara el coste por conversión antes y después. Otros cambios también pueden influir.</p>
        {!v?<p role="alert">No se pudo consultar el seguimiento.</p>:!v.outcomes.length?<p className="my-4">Todavía no hay cambios con evaluación registrada.</p>:
          <ul className="divide-y">{v.outcomes.map(o=><li key={o.id} className="py-3">
            <div className="flex flex-wrap justify-between gap-2"><strong>{o.title}</strong>
              <span>{o.verdict?VERDICT_LABEL[o.verdict]??'Revisar evaluación':o.status==='sin_datos'?'Faltan datos':'Evaluación · '+day(o.evalOn)}</span>
            </div>
            <p>Aplicado el {day(o.appliedOn)}</p>
            {o.points?.length?<details><summary className="cursor-pointer">Ver evolución</summary>
              {o.points.map(p=><p key={p.day}>Día {p.day} · {checkpointLabel(p,d.account.currency)}</p>)}
            </details>:null}
            <Link prefetch={false} href={base+'/planificacion?vista=resultados&resultado='+o.id+'#resultado-'+o.id} className={link}>Revisar resultado</Link>
          </li>)}</ul>}
        {v?.checksFailed&&<p role="alert">No se pudo comprobar la evolución del coste.</p>}
        <Link prefetch={false} href={base+'/planificacion?vista=resultados'} className={link}>Ver seguimiento y experimentos</Link>
      </section>
    </PageContainer>;
  }
  if(active==='periodo'){
    const range={from:typeof sp.inicio==='string'?sp.inicio:addDays(today,-90),to:typeof sp.fin==='string'?sp.fin:addDays(today,-7)};
    const asked=sp.inicio!==undefined||sp.fin!==undefined;
    const reports:DayReport[]=[];
    const plan=asked?await planView(t,accountId,true).catch(()=>null):null;
    let issue=rangeIssue(range,today);
    if(asked&&!issue){
      if(!d.account.timeZone||!d.account.currency||!d.account.tracked||!d.account.clientId||d.account.status!=='ENABLED')issue='Comprueba la conexión y la ficha de la cuenta.';
      else if(d.row?.measurement!=='sana'||!plan?.checks||plan.checks.measurementIssue)issue='Comprueba la medición de conversiones antes de comparar días.';
      else {
        const cpl=d.goal?.kind==='acordado'&&d.goal.validFrom<=range.from?d.goal.cplMax??undefined:undefined;
        await detectSchedule(t,accountId,now,true,cpl,{range,reports}).catch(()=>{issue='No se pudieron leer los datos.'});
        if(!issue&&!reports.length)issue='No hay campañas de búsqueda activas con datos recientes en esas fechas.';
      }
    }
    return <PageContainer className="space-y-4">{heading}
      <section className="space-y-3 rounded-lg border bg-card p-4 text-sm">
        <h2 className="font-semibold">Coste por día de la semana</h2>
        <p>Compara entre 28 y 90 días. Dejamos siete días de margen para registrar conversiones.</p>
        <form action={centre} method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="vista" value="periodo"/>
          {Object.entries(pq).map(([k,v])=>v?<input key={k} type="hidden" name={k} value={v}/>:null)}
          <label>Desde<input required className="block min-h-10 rounded-md border bg-card px-2" type="date" name="inicio" defaultValue={range.from} max={addDays(today,-34)}/></label>
          <label>Hasta<input required className="block min-h-10 rounded-md border bg-card px-2" type="date" name="fin" defaultValue={range.to} max={addDays(today,-7)}/></label>
          <button className="min-h-10 rounded-md border px-4 font-medium text-brand">Analizar periodo</button>
        </form>
        <p className="text-muted-foreground">Esta consulta no modifica las recomendaciones automáticas ni las campañas.</p>
        {asked&&(issue?<div role="status">{issue} {!rangeIssue(range,today) && (d.row && d.row.measurement!=='sana' ? <MeasurementHelp note={notaMedicion(d.row)}/> : <Link href={base+'/planificacion'} className={link}>Revisar datos</Link>)}</div>:
          reports.map((r,i)=><div className="border-t pt-3" key={i}><strong>{r.name} · {r.period}</strong>
            <p>{r.issue||r.details.join(' ')||'Sin señales con la muestra disponible.'}</p></div>))}
        {asked&&!issue&&(!d.goal?.cplMax||d.goal.kind!=='acordado'||d.goal.validFrom>range.from)&&<p>Sin coste máximo acordado para todo el periodo, se omiten los días sin conversiones.</p>}
        <Link className={link} href={withPeriod(base+'/rendimiento',asked&&!issue?{desde:range.from,hasta:range.to}:pq)}>Comparar campañas, palabras y anuncios</Link>
      </section>
    </PageContainer>;
  }
  const [panel,datos,plan,audit,signals,batch]=await Promise.all([
    resumenPanel(t,accountId,now,hasPeriod(sp)?pq:undefined).catch(()=>null),
    datosView(t,accountId,{...pq,comparar:undefined},now).catch(()=>null),
    planView(t,accountId,true).catch(()=>null),auditView(t,accountId,now).catch(()=>null),
    accountSignalsView(t,accountId,now).catch(()=>null),pendingTermBatch(t,accountId).catch(()=>undefined)
  ]);
  const detected=await detectAccount(t,d,now,d.row?.measurement==='sana'&&!!plan?.checks&&!plan.checks.measurementIssue,signals)
    .catch(()=>({rows:[],missing:['detección adicional']}));
  const technique=active==='pendientes'?cases.find(c=>String(c.id)===sp.tecnica)?.id:undefined;
  return <PageContainer className="space-y-4">{heading}
    {active==='pendientes'&&<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>El selector cambia el rendimiento. Cada técnica usa su propio periodo.</span>
      <PeriodPicker period={parsePeriod({...pq,comparar:undefined},today)} today={today} compare={false} drop={['paginaMejoras']}/>
    </div>}
    <AccountOpportunities sources={[d,panel,datos,audit,signals,pq]} plan={plan} detected={detected} batch={batch}
      technique={technique} saved={saved.toString()} mode={active==='tecnicas'?'techniques':'opportunities'}/>
  </PageContainer>;
}
