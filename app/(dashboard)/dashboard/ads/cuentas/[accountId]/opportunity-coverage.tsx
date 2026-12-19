import Link from 'next/link';
import type { PlanView } from '@/lib/ads/plan-views';
import cases from '@/lib/ads/execution/cases.json';
import { PPC_IDS } from '@/lib/ads/ppc-types';

const groups = [
  [6, 'Horarios'], [12, 'Zonas'], [23, 'Palabras y términos'],
  [32, 'Dispositivos y redes'], [39, 'Presupuestos'], [45, 'Pujas'],
  [53, 'Anuncios y recursos'], [58, 'Páginas y formularios'], [65, 'Conversiones y CRM']
] as const;
const editor = new Set<number>(PPC_IDS);
const routes: Record<number,string> = {
  17: 'Historial de negativas', 54: 'Propuestas de pausa', 55: 'Propuestas de reanudación',
  62: 'CRM · leads', 63: 'CRM · ventas', 64: 'CRM · etapas'
};

export function OpportunityCoverage({plan,href,flagged=new Set<number>()}:{flagged?:Set<number>;plan:PlanView|null;href:string}) {
  const available = new Set(plan?.checks?.options.filter(o=>o.observations.length).map(o=>o.id));
  for(const id of flagged)available.add(id);
  const known = Boolean(plan?.checks);
  return (
    <div className="space-y-2 py-2 text-sm">
      <p>{known ? `${available.size} técnicas con datos · ${cases.length-available.size} sin datos recientes` : 'Cobertura de datos no disponible.'}</p>
      <p className="text-muted-foreground">Tener datos permite investigar. Cada práctica usa ejemplos ficticios.</p>
      {plan?.review && <p>Última revisión · {plan.counts.noComprobado} sin comprobar · {plan.counts.apagada} desactivadas por volumen</p>}
      <div className="grid items-start gap-x-4 sm:grid-cols-2">
        {groups.map(([end,label],index)=>{
          const start = index ? groups[index-1][0] : 0;
          const items = cases.filter(c=>c.id>start && c.id<=end);
          return (
            <details key={end} className="min-w-0 border-t">
              <summary className="cursor-pointer py-2 font-medium">
                {label} <span className="font-normal text-muted-foreground">
                  {known ? `· ${items.filter(c=>available.has(c.id)).length}/${items.length} con datos` : `· ${items.length}`}
                </span>
              </summary>
              <ul className="divide-y">
                {items.map(({id,title})=>(
                  <li key={id} className="flex flex-wrap items-center justify-between gap-x-2 py-1">
                    <div className="min-w-0 flex-1 basis-44">
                      <p>{title}</p>
                      <p className="text-muted-foreground">
                        {flagged.has(id)?'Para revisar':known ? (available.has(id) ? 'Con datos' : 'Sin datos recientes') : 'Sin comprobar'}
                        {' · '}{editor.has(id) ? 'Editor PPC' : routes[id]}
                      </p>
                    </div>
                    <Link prefetch={false} href={`${href}?vista=dinero&practica=${id}#practica`}
                      aria-label={`Practicar en simulación · ${title}`}
                      className="inline-flex min-h-9 items-center text-brand underline">Practicar</Link>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </div>
  );
}
