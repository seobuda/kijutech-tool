import {money} from '@/lib/ads/format';
import type {Point} from '@/lib/ads/pilot-checkpoints';
export function checkpointLabel(p:Point,currency:string|null){
  const label={futuro:'Pendiente',sin_datos:'Faltan datos',observacion:'En observación',revisar:'Revisar',estable:'Estable'}[p.state];
  if(p.state==='revisar'&&p.after===null)return label+' · Sin conversiones con igual o mayor gasto';
  return label+(p.before!=null&&p.after!=null?' · '+money(p.before,currency)+' → '+money(p.after,currency):'');
}
