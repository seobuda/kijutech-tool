import type {ActiveCampaign} from '@/lib/ads/detect-creative';
import cases from '@/lib/ads/execution/cases.json';
import type {TechniqueRow,TechniqueStatus} from '@/lib/ads/technique-types';
import type {PlanView} from '@/lib/ads/plan-views';
import type {FeedRow,Measurement,ManualRow} from '@/lib/ads/opportunity-feed';
import { PPC_IDS } from '@/lib/ads/ppc-types';
import { dayRange } from '@/lib/ads/format';

const families=[
  [6,'Horarios'],[12,'Zonas'],[23,'Palabras y términos'],[32,'Dispositivos y redes'],
  [39,'Presupuestos'],[45,'Pujas'],[53,'Anuncios y recursos'],[58,'Páginas y formularios'],[65,'Conversiones y CRM']
] as const;
const editor=new Set<number>(PPC_IDS);
export const operationIds=(e:FeedRow)=>e.kind==='manual'
  ? [...new Set([...(e.row.ops??[]),...(e.row.context?.allowed??[])])]
  : (e.item.operations??[]).map(o=>o.id);
export function contextForTechnique(ctx:ManualRow['context'],technique?:number){
  if(!ctx||technique===undefined)return ctx;
  return ctx.allowed.includes(technique)?{...ctx,allowed:[technique]}:undefined;
}

const needsTracking=new Set([1,2,3,6,7,8,9,10,11,12,21,22,25,29,30,33,34,38,41,42,43,45,47,53,58]);
function period(id:number){
  if(id===3)return '28, 56 u 84 días';
  if(id===5)return '14 días';
  if(id===6)return '84 días';
  if([21,22,25,33,34,38,41,42,43,45,47,53].includes(id))return '28 días';
  if([29,30,31].includes(id))return '30 días';
  if(id===59)return '7 días';
  if(id>=62)return '90 días';
  return 'Según la fuente';
}
export function catalogue(feed:FeedRow[],plan:PlanView|null,measurement:Measurement,base:string,centre:string,partial:boolean,campaigns:ActiveCampaign[]=[]):TechniqueRow[]{
  const options=plan?.checks?.options;
  return cases.map(({id,title,reason,guard,check})=>{
    const family=families.find(([end])=>id<=end)?.[1]??'Otras';
    const signals=feed.filter(r=>operationIds(r).includes(id));
    const obs=(options?.find(o=>o.id===id)?.observations??[]).filter(o=>
      id>=62?o.source==='leads'||o.source==='stages':id!==29&&id!==30);
    const needsPlacement=(id===29||id===30)&&!signals.length;
    const ready=signals.find(r=>editor.has(id)&&(r.kind==='plan'?!r.reason&&r.item.operations?.some(o=>o.id===id&&o.practiceHref):!!plan&&measurement==='ok'&&r.row.context?.allowed.includes(id)));
    const first=ready??signals[0];
    const channels=campaigns.map(c=>c.channel);
    const incompatible=channels.length>0&&channels.every(Boolean)&&(
      (id===29||id===30)&&!channels.some(x=>x==='DISPLAY'||x==='VIDEO')||
      id===31&&!channels.includes('PERFORMANCE_MAX')||
      id===6&&campaigns.every(c=>!!c.strategy&&c.strategy!=='MANUAL_CPC'));
    const blocked=measurement!=='ok'&&needsTracking.has(id);
    const covered=!incompatible&&(!!obs.length||!!first);
    const status:TechniqueStatus=ready?'Preparar':first?'Revisar':incompatible?'No aplica':blocked?'Bloqueada':
      !options||partial?'Sin comprobar':!covered?'Faltan datos':'Datos parciales';
    const when=first?.kind==='manual'?first.row.period:
      first&&plan?.review?dayRange(plan.review.periodFrom,plan.review.periodTo):undefined;
    const evidence=first?(first.kind==='manual'?first.row.detail:first.reason??first.item.title):
      incompatible?(id===6?'No hay puja manual en las campañas activas.':'No se detecta ese tipo de campaña entre las activas.'):blocked?'Falta verificar la medición.':needsPlacement?'Revisa la descarga de emplazamientos y el coste máximo acordado.':
      id>=62&&!obs.length?'Comprueba el embudo, la atribución y el consentimiento en las integraciones.':
      obs[0]?.detail??'No hay evidencia suficiente para recomendar un cambio.';
    const step=first?[centre+'?tecnica='+id,signals.length>1?'Ver '+signals.length+' oportunidades':'Ver oportunidad']:
      incompatible?[base+'/rendimiento','Ver campañas']:
      blocked?[base+'#medicion','Ver medición']:
      id===3?[centre+'?vista=periodo','Comparar días']:
      id>=62?[base+'/integraciones','Ver integraciones']:
      id>=13&&id<=18?[base+'/terminos','Ver términos']:
      [base+'/planificacion','Revisar datos'];
    return {id,title,practice:base+'/planificacion?vista=dinero&practica='+id+'#practica',reason:id===3?'Comparar días de la semana con suficiente tráfico y conversiones.':reason,guard,detail:evidence+' '+check,family,status,covered,period:when??period(id),href:step[0],action:step[1]};
  });
}
