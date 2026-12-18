import Link from 'next/link';
import {PLAN_VISTA_SECTIONS,planHref,type PlanVista} from '@/lib/ads/vistas';
import type {reviewInbox} from '@/lib/ads/review-requests';
import {ResolveReview} from './review-request';

export function RequestInbox({rows,admin}:{rows:Awaited<ReturnType<typeof reviewInbox>>|null;admin:boolean}){
  if(!rows)return <p role="alert">No se han podido consultar las revisiones de administración.</p>;
  if(!rows.length)return null;
  const open=rows.filter(r=>!r.closed).length;
  return <details className="rounded-xl border bg-card p-3" id="revisiones-internas">
    <summary className="cursor-pointer font-medium">Revisiones de administración · {open} {open===1?'pendiente':'pendientes'} · {rows.length-open} {rows.length-open===1?'cerrada':'cerradas'}</summary>
    <ul className="max-h-96 divide-y overflow-auto">
      {rows.map(r=>{
        const root='/dashboard/ads/cuentas/'+r.account;
        const vista=(Object.keys(PLAN_VISTA_SECTIONS) as PlanVista[]).find(k=>PLAN_VISTA_SECTIONS[k].includes(r.section??''))??'margen';
        const href=r.kind==='hallazgo'?'/dashboard/ads/hallazgos/'+r.source:r.kind==='plan'?planHref(r.account,vista)+'#elemento-'+r.source:root+'/integraciones';
        return <li key={r.id} className="space-y-1 break-words py-3 text-sm">
          <p className="text-muted-foreground">{r.created.toLocaleDateString('es-ES')} · {r.name||r.customer} · {r.closed?'Cerrada':'Pendiente'}</p>
          <Link className="font-medium underline" href={href}>{r.title}</Link>
          <p>{r.note}</p>
          {admin && !r.closed && r.reviewPause && <Link className="underline" href="/dashboard/ads/ajustes?vista=avanzado#propuestas">
            Comprobar si hay una propuesta de pausa para {r.name||r.customer}
          </Link>}
          {r.closed?<p><strong>Respuesta de administración</strong> · {r.outcome}</p>:admin&&<ResolveReview id={r.id}/>}
        </li>;
      })}
    </ul>
  </details>;
}
