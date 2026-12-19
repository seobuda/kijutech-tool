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
import { OpportunityCoverage } from './opportunity-coverage';

type Sources = Parameters<typeof manualSources>;
const linkStyle='inline-flex min-h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted';
function go(href:string,label:string){
  return <Link prefetch={false} className={linkStyle} href={href}>{label}</Link>;
}

export function AccountOpportunities({sources,plan,batch,detected}:{
  detected?:{rows:Detection[];missing:string[]};
  sources: Sources; plan: PlanView|null; batch: {pending:number;periodFrom:string;periodTo:string}|null|undefined;
}){
  const [d,p,datos,audit,signals]=sources;
  if(d.account.simulated || d.simulatedMode) return null;
  const base='/dashboard/ads/cuentas/'+d.account.id;
  const href=base+'/planificacion';
  const measurement:Measurement=d.row?.measurement==='rota'||plan?.checks?.measurementIssue
    ? 'broken':plan?.checks&&d.row?.measurement==='sana'?'ok':'unknown';
  const manual=mergeReviews([...manualSources(...sources),...extraReviews(plan,base,batch?.pending??0)],detected?.rows??[]);
  const flagged=new Set(manual.flatMap(r=>r.ops??[]));
  const feed=buildFeed(plan?.items??[],measurement,manual);
  const reviewPeriod=plan?.review?dayRange(plan.review.periodFrom,plan.review.periodTo):undefined;
  const rows=feed.map((entry):CardRow=>{
    if(entry.kind==='manual'){
      const r=entry.row;
      const ctx=r.context;
      const prepare=ctx && ctx.allowed.some(id=>PPC_IDS.some(n=>n===id)) && plan && measurement==='ok';
      const original=go(r.href,r.action);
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
    const {item:i,reason}=entry;
    const destination=planDestination(href,i.section);
    const changed=i.changedSincePlan;
    const measurementBlocked=measurement!=='ok'||i.measurementIssue;
    return {id:'p:'+i.id,title:i.title,source:'Planificación',period:reviewPeriod,
      state:!reason?'ready':!changed&&!measurementBlocked&&!i.blockedUntil&&!i.operations?.length?'manual':'review',
      details:<div className="space-y-1">
        {i.lines.map((l,n)=><p key={n}>{l}</p>)}

        {reason&&<p>{reason}</p>}
        {changed&&<div className="flex flex-wrap gap-2">
          {measurementBlocked&&go(destination,'Rehacer revisión')}
          {go(resumenHref(d.account.id,'revision')+'#cambios','Ver historial')}</div>}
        {!reason&&go(destination,'Ver análisis')}
      </div>,
      action:<div className="space-y-1">
        {i.risk==='R3'&&<p className="text-sm text-warning-strong">Consulta al responsable antes de aplicar.</p>}
        {!reason&&plan?<PlanChange account={plan.account} item={i}/>:measurementBlocked&&d.row?
        go('#medicion','Ver medición'):go(destination,changed?'Rehacer revisión':'Ver pasos')}</div>};
  });
  const missing=[
    ...(detected?.missing??[]),
    !plan?.review&&'planificación', !audit?.audit&&'auditoría', ...missingSignals(signals),
    !datos&&'rendimiento', !p&&'panel',batch===undefined&&'términos',
    p&&p.recommendations?.state!=='ok'&&'recomendaciones de Google',
    p&&(!p.keywords||p.keywords.state==='sin_descargar')&&'palabras clave'
  ].filter(Boolean);
  return <OpportunityCard rows={rows}
    notice={missing.length?'Revisión parcial. Faltan datos de '+missing.join(', ')+'.':''}
    coverage={<>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {reviewPeriod&&<span>Planificación · {reviewPeriod}</span>}
        {go(href,'Abrir planificación')}
      </div>
      <OpportunityCoverage flagged={flagged} plan={plan} href={href}/>
    </>}/>;
}
