import type { TrainingCase } from '@/lib/ads/execution/sandbox';
import { evaluate, type Sample } from '@/lib/ads/execution/outcomes';

export const reviews = [1,7,14,30] as const;
export type Phase = 'pendiente'|'preparada'|'comprobar'|'seguimiento'|'incidencia'|'revertida'|'cerrada'|'descartada';
export type Run = {
  id:number; phase:Phase; value:string; changes:number; history:string[];
  // Copia de la propuesta preparada. La versión persistente incluye las operaciones ficticias.
  snapshot?:{value:string;draft?:unknown};
  checks:{day:number;result:string}[];
};
export type Event =
  | {type:'preparar'|'guiar'|'descartar'|'verificar'|'incidencia'|'revertir'}
  | {type:'confirmar'; role:string; readback:string}
  | {type:'revisar'; day:number; before:Sample; after:Sample};

export const start = (c:TrainingCase):Run => ({
  id:c.id,phase:'pendiente',value:c.before,changes:0,history:[],checks:[]
});

// Estado didáctico, nunca constituye permiso ni comprobante para el adaptador de escritura.
export function advance(c:TrainingCase, r:Run, event:Event):Run {
  if (r.id!==c.id || !c.detected || !c.count) throw Error('Solo disponible como guía');
  const move=(phase:Phase,extra:Partial<Run>={}):Run=>({...r,...extra,phase,history:[...r.history,event.type]});
  if(event.type==='descartar' && ['pendiente','preparada'].includes(r.phase)) return move('descartada');
  if(event.type===(c.manual?'guiar':'preparar') && r.phase==='pendiente' && c.count>0 && r.value===c.before) return move('preparada',{snapshot:{value:c.after}});
  if(event.type==='confirmar' && r.phase==='preparada' && !r.changes){
    if(!r.snapshot || r.snapshot.value!==c.after || event.role!==c.role || r.value!==c.before) throw Error('Permiso insuficiente o configuración modificada');
    return move(event.readback===c.after?'comprobar':'incidencia',{value:event.readback,changes:1});
  }
  if(event.type==='verificar' && r.phase==='comprobar' && r.value===c.after) return move('seguimiento');
  if(event.type==='incidencia' && ['comprobar','seguimiento'].includes(r.phase)) return move('incidencia');
  if(event.type==='revertir' && reversible(c,r)) return move('revertida',{value:c.before});
  if(event.type==='revisar' && r.phase==='seguimiento' && reviews[r.checks.length]===event.day){
    if(event.after.days!==event.day || event.before.days!==event.day) throw Error('Periodos no comparables');
    const result=evaluate(event.before,event.after);
    return move(event.day===30?'cerrada':'seguimiento',{checks:[...r.checks,{day:event.day,result}]});
  }
  throw Error('Transición inválida o duplicada');
}

export function reversible(c:TrainingCase,r:Run) {
  return c.id===r.id && c.id<59 && !c.manual && r.value===c.after && r.changes===1 &&
    ['comprobar','seguimiento','incidencia','cerrada'].includes(r.phase);
}

export function summarize(runs:Run[]) {
  const finals=runs.flatMap(r=>r.phase==='cerrada'?r.checks.filter(t=>t.day===30):[]);
  return {total:finals.length,better:finals.filter(t=>t.result==='mejora').length,worse:finals.filter(t=>t.result==='empeora').length};
}
