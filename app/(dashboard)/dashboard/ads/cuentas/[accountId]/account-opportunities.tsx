import { MeasurementHelp, notaMedicion } from './measurement-help';
import type {ActiveCampaign} from '@/lib/ads/detect-creative';
import { mergeReviews } from '@/lib/ads/detect-merge';
import type { Detection } from '@/lib/ads/detect-types';
import cases from '@/lib/ads/execution/cases.json';
import Link from 'next/link';
import { dayRange } from '@/lib/ads/format';
import { resumenHref } from '@/lib/ads/vistas';
import { buildFeed, extraReviews, planDestination, type Measurement } from '@/lib/ads/opportunity-feed';
import { manualSources, missingSignals } from '@/lib/ads/opportunity-sources';
import { PPC_IDS } from '@/lib/ads/ppc-types';
import type { PlanView } from '@/lib/ads/plan-views';
import { PlanChange, PpcContext } from '../../ppc-context';
import { OpportunityCard, type CardRow } from './opportunity-card';
import { TechniqueExplorer } from './optimizacion/technique-explorer';
import { catalogue,operationIds,contextForTechnique } from '@/lib/ads/technique-catalogue';
import { withPeriod } from '@/lib/ads/periodo';

type Sources = Parameters<typeof manualSources>;
const linkStyle='inline-flex min-h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted';
function go(href:string,label:string){
  return <Link prefetch={false} className={linkStyle} href={href}>{label}</Link>;
}

export function AccountOpportunities({sources,plan,batch,detected,mode='summary',technique,saved=''}:{
  mode?:'summary'|'opportunities'|'techniques'; technique?:number;saved?:string;
  detected?:{rows:Detection[];missing:string[];campaigns?:ActiveCampaign[]};
  sources: Sources; plan: PlanView|null; batch: {pending:number;periodFrom:string;periodTo:string}|null|undefined;
}){
  const [d,p,datos,audit,signals]=sources;
  if(d.account.simulated || d.simulatedMode) return null;
  const base='/dashboard/ads/cuentas/'+d.account.id;
  const href=base+'/planificacion';
  const measurement:Measurement=d.row?.measurement==='rota'||plan?.checks?.measurementIssue
    ? 'broken':plan?.checks&&d.row?.measurement==='sana'?'ok':'unknown';
  const manual=mergeReviews([...manualSources(...sources),...extraReviews(plan,base,batch?.pending??0)],detected?.rows??[]);
  const centre=base+'/optimizacion';
  const compact=mode==='summary';
  const needsSource=!d.row||d.row.measurement==='sana'&&measurement!=='ok';
  const measurementHref=needsSource?href:compact?'#medicion':base+'#medicion';
  const measureLabel=needsSource?'Revisar planificación':'Ver medición';
  const measurementControl=needsSource ? go(href,measureLabel) : <MeasurementHelp note={notaMedicion(d.row)} />;
  const full=withPeriod(centre,sources[5]);
  const techniques=withPeriod(centre+'?vista=tecnicas'+(saved?'&'+saved:''),sources[5]);
  const feed=buildFeed(plan?.items??[],measurement,manual);
  const reviewPeriod=plan?.review?dayRange(plan.review.periodFrom,plan.review.periodTo):undefined;
  const rows=feed.filter(e=>!technique||operationIds(e).includes(technique)).map((entry):CardRow=>{
    if(entry.kind==='manual'){
      const r=entry.row;
      const ctx=contextForTechnique(r.context,technique);
      const prepare=ctx && ctx.allowed.some(id=>PPC_IDS.some(n=>n===id)) && plan && measurement==='ok';
      const original=r.href==='#medicion'?measurementControl:go(r.href,r.action);
      return {id:'m:'+r.id,source:r.source,title:r.title,
        period:r.id==='batch'&&batch?dayRange(batch.periodFrom,batch.periodTo):r.period,
        state:prepare?'ready':ctx||r.ops?.length||r.priority===0?'review':'manual',
        details:<div className="space-y-2"><p>{r.detail}</p>
          {!!r.ops?.length&&<p className="text-muted-foreground">Para revisar · {cases.filter(c=>r.ops?.includes(c.id)).map(c=>c.title).join(' · ')}</p>}
          {ctx && measurement!=='ok' && <p>Comprueba la medición antes de preparar cambios.</p>}
          {prepare && original}</div>,
        action:prepare&&ctx&&plan?<PpcContext account={plan.account} label="Preparar mejora"
          allowed={ctx.allowed} campaignId={ctx.campaignId} suggestion={ctx.suggestion}
          source={{title:r.title,lines:[r.detail]}}/>:original};
    }
    const {item:i}=entry;
    const reason=entry.reason??(technique&&!i.operations?.some(o=>o.id===technique&&o.practiceHref&&PPC_IDS.some(id=>id===technique))?'Requiere revisión manual.':null);
    const destination=planDestination(href,i.section);
    const changed=i.changedSincePlan;
    const measurementBlocked=measurement!=='ok'||i.measurementIssue;
    return {id:'p:'+i.id,title:i.title,source:'Técnicas y ensayos',period:reviewPeriod,
      state:!reason?'ready':!changed&&!measurementBlocked&&!i.blockedUntil&&!i.operations?.length?'manual':'review',
      details:<div className="space-y-1">
        {i.lines.map((l,n)=><p key={n}>{l}</p>)}


        {changed&&<div className="flex flex-wrap gap-2">
          {measurementBlocked&&go(destination,'Rehacer revisión')}
          {go(resumenHref(d.account.id,'revision')+'#cambios','Ver historial')}</div>}
        {!reason&&go(destination,'Ver análisis')}
      </div>,
      action:<div className="space-y-1">
        {reason&&!measurementBlocked&&<p className="max-w-64 text-sm text-muted-foreground">{reason}</p>}
        {i.risk==='R3'&&<p className="text-sm text-warning-strong">Consulta al responsable antes de aplicar.</p>}
        {!reason&&plan?<PlanChange account={plan.account} item={i} filter={technique?[technique]:undefined}/>:measurementBlocked&&d.row?
        measurementControl:go(destination,changed?'Rehacer revisión':'Ver pasos')}</div>};
  });
  const missing=[
    ...(detected?.missing??[]),
    !plan?.review&&'planificación', !audit?.audit&&'auditoría', ...missingSignals(signals),
    !datos&&'rendimiento', !p&&'panel',batch===undefined&&'términos',
    p?.status==='ready'&&(!p.keywords||p.keywords.state==='sin_descargar')&&'palabras clave'
  ].filter(Boolean);
  const notice=missing.length?'Revisión parcial. Faltan datos de '+missing.join(', ')+'.':'';
  const diagnostic=measurement!=='ok'?<div className="flex flex-wrap items-center gap-2 text-sm text-warning-strong">
    <span>{!d.row?'Falta la evaluación de la cuenta.':needsSource?'La revisión de la cuenta no ha confirmado la medición. Revisa sus datos.':measurement==='broken'?'Revisa las conversiones antes de preparar cambios.':'Preparación bloqueada hasta verificar las conversiones.'}</span>
    {measurementControl}
  </div>:null;
  if(mode==='techniques'){
    const list=catalogue(feed,plan,measurement,base,centre,!!missing.length,detected?.campaigns);
    return <>
      {diagnostic}
      {notice&&<p role="note" className="text-sm">{notice}</p>}
      <TechniqueExplorer measurementNote={notaMedicion(d.row)} initial={saved} rows={list.map(r=>({...r,action:r.href===base+'#medicion'?measureLabel:r.action,href:r.href===base+'#medicion'?measurementHref:r.href.startsWith(centre+'?tecnica=')?withPeriod(r.href,sources[5]):r.href}))}/>
    </>;
  }
  return <div className="space-y-2">
    {diagnostic}
    {technique&&<div className="flex flex-wrap items-center gap-2 text-sm">
      {go(techniques,'Volver a técnicas')}{cases.find(c=>c.id===technique)?.title}
      {go(full,'Quitar filtro')}
    </div>}
    <OpportunityCard key={technique??mode} rows={rows} notice={notice} pageSize={compact?3:8}
      compact={compact?<div className="flex flex-wrap gap-2">{go(full,'Ver todas ('+rows.length+')')}{go(techniques,'Explorar técnicas')}</div>:null}
      coverage={compact?null:<div className="space-y-2">
        <p>La cobertura indica qué datos hay disponibles para cada técnica.</p>
        {reviewPeriod&&<p>Última planificación · {reviewPeriod}</p>}
        {go(href,'Abrir planificación')} {go(techniques,'Ver técnicas')}
      </div>}/>
  </div>;
}
