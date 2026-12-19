// lib/ads/opportunity-feed.ts
import type { PlanItemView } from '@/lib/ads/plan-views';
import { opportunities } from '@/lib/ads/ppc-opportunities';

export type Measurement = 'ok' | 'unknown' | 'broken';

export type ManualRow = {
  id: string;
  source: string;
  title: string;
  detail: string;
  href: string;
  action: string;
  priority: number;
  period?: string;
  ops?: number[];
  context?: {allowed:number[];campaignId?:string;suggestion?:string};
};

export type FeedRow =
  | { kind: 'manual'; row: ManualRow }
  | { kind: 'plan'; item: PlanItemView; reason: string | null };

const normTitle = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const normHref = (s: string): string => s.trim().replace(/\/+$/, '');

function dedupeManual(manual: readonly ManualRow[]): ManualRow[] {
  const ids = new Set<string>();
  const keys = new Set<string>();
  const out: ManualRow[] = [];
  for (const row of manual) {
    const key = JSON.stringify([row.source,row.detail,normTitle(row.title),normHref(row.href),
      row.period,row.context?.campaignId,row.context?.allowed,row.context?.suggestion,
      /^(campaign|finding|landing):/.test(row.id)?row.id:null]);
    const identity = JSON.stringify([row.source,row.id]);
    if (ids.has(identity) || keys.has(key)) continue;
    ids.add(identity);
    keys.add(key);
    out.push(row);
  }
  return out;
}

function dedupePlan(items: PlanItemView[], measurement: Measurement): FeedRow[] {
  const ids = new Set<string>();
  const out: FeedRow[] = [];
  for (const { item, reason } of opportunities(items.slice(), measurement)) {
    if (ids.has(item.id)) continue;
    ids.add(item.id);
    out.push({ kind: 'plan', item, reason });
  }
  return out;
}

// 0 manual urgente · 1 plan preparable · 2 revisión manual · 3 plan bloqueado
function bucket(r: FeedRow): number {
  if (r.kind === 'manual') return r.row.priority === 0 ? 0 : 2;
  return r.reason === null ? 1 : 3;
}

const priorityOf = (r: FeedRow): number => (r.kind === 'manual' ? r.row.priority : r.item.priority);

export function buildFeed(
  items: PlanItemView[],
  measurement: Measurement,
  manual: ManualRow[],
): FeedRow[] {
  const rows: FeedRow[] = [
    ...dedupeManual(manual).map((row): FeedRow => ({ kind: 'manual', row })),
    ...dedupePlan(items, measurement),
  ];
  return rows
    .map((r, i) => ({ r, i }))
    .sort(
      (a, b) =>
        bucket(a.r) - bucket(b.r) || priorityOf(a.r) - priorityOf(b.r) || a.i - b.i,
    )
    .map(({ r }) => r);
}

export function planDestination(plan:string,section:string){
  return plan+'?vista='+(['dinero','anuncios'].includes(section)?'dinero':section==='terceros'?'cliente':'margen');
}

// Las observaciones de disponibilidad del catálogo no implican una mejora.
// Solo las dos comparaciones que ya han superado los umbrales de rendimiento.
export function extraReviews(plan:import('@/lib/ads/plan-views').PlanView|null,base:string,pending:number):ManualRow[]{
  const rows:ManualRow[]=[];
  if(pending>0) rows.push({id:'batch',source:'Términos',title:'Revisar el lote de búsquedas',
    detail:pending===1?'1 propuesta pendiente':pending+' propuestas pendientes',priority:1,
    href:base+'/terminos',action:'Abrir lote'});
  if(!plan) return rows;
  for(const i of plan.items){
    if(i.kind==='propuesta'||i.status!=='mal'||i.response||i.appliedAt)continue;
    rows.push({id:i.id,source:'Planificación',title:i.title,detail:[i.lines[0],i.todo[0]].filter(Boolean).join(' '),
      action:'Ver análisis',href:planDestination(base+'/planificacion',i.section),priority:2,
      period:plan.review?.createdAt.slice(0,10)});
  }
  for(const o of plan.checks?.options??[]){
    for(const obs of o.observations){
      const hourly=obs.source==='costlyHours';
      if(!(hourly && o.id===2 || obs.source==='weekdays' && o.id===3) || obs.count<=0)continue;
      rows.push({id:obs.source,source:'Horarios',title:hourly?'Horas caras con baja conversión':'Días con coste por conversión elevado',
        detail:obs.detail,priority:1,href:base+'/datos?vista=horas',action:'Ver horarios'});
    }
  }
  return rows;
}
