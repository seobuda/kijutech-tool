'use client';

import { SIN_GUARDAR_ATTR } from '@/lib/ads/vistas';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

/** Un filtro, una selección. Cada destino conserva el contexto de la vista. */
export function ViewSelect({label, value, options}: {
  label:string;
  value:string;
  options:{value:string; label:string; href:string}[];
}) {
  const router = useRouter();
  const [pending,start] = useTransition();
  return <label className="inline-flex max-w-full items-center gap-2 text-sm">
    <span className="text-muted-foreground">{label}</span>
    <select className="h-10 min-w-0 rounded-lg border bg-card px-2 font-medium disabled:opacity-60"
      value={value} disabled={pending} aria-busy={pending}
      onChange={event=>{
        const target=options.find(o=>o.value===event.currentTarget.value);
        if (document.querySelector(`[${SIN_GUARDAR_ATTR}]`) &&
            !window.confirm('Hay cambios sin guardar. ¿Descartarlos y cambiar la selección?')) return;
        if(target) start(()=>router.push(target.href,{scroll:false}));
      }}>
      {options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
    {pending && <span role="status" className="sr-only">Cargando…</span>}
  </label>;
}
