'use client';

import { SIN_GUARDAR_ATTR } from '@/lib/ads/vistas';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';

/** Un filtro, una selección. Cada destino conserva el contexto de la vista. */
export function ViewSelect({label, value, options}: {
  label:string;
  value:string;
  options:{value:string; label:string; href:string}[];
}) {
  const router = useRouter();
  const [pending,start] = useTransition();
  const [leaving,setLeaving] = useState<string|null>(null);
  const control = useRef<HTMLSelectElement>(null);
  const targetOption = options.find(o=>o.href===leaving);
  useEffect(()=>setLeaving(null),[value]);
  useEffect(()=>{
    if(!leaving) return;
    const resetIfClean = () => {
      if(!document.querySelector(`[${SIN_GUARDAR_ATTR}]`)) setLeaving(null);
    };
    const observer = new MutationObserver(resetIfClean);
    observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:[SIN_GUARDAR_ATTR],childList:true});
    resetIfClean();
    return ()=>observer.disconnect();
  },[leaving]);
  const navigate = (href:string) => {
    setLeaving(null);
    start(()=>router.push(href,{scroll:false}));
  };
  return <div className="max-w-full space-y-2"><label className="inline-flex max-w-full items-center gap-2 text-sm">
    <span className="text-muted-foreground">{label}</span>
    <select ref={control} className="h-10 min-w-0 rounded-lg border bg-card px-2 font-medium disabled:opacity-60"
      value={value} disabled={pending} aria-busy={pending}
      onChange={event=>{
        const target=options.find(o=>o.value===event.currentTarget.value);
        if(!target) return;
        if(document.querySelector(`[${SIN_GUARDAR_ATTR}]`)) setLeaving(target.href);
        else navigate(target.href);
      }}>
      {options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
    {pending && <span role="status" className="sr-only">Cargando…</span>}
  </label>
    {targetOption && <div className="flex flex-wrap items-center gap-3 rounded-lg border p-2 text-sm">
      <p role="alert">Hay cambios sin guardar. Si vas a {targetOption.label}, se perderán.</p>
      <button type="button" className="underline" onClick={()=>{setLeaving(null);control.current?.focus()}}>Seguir editando</button>
      <button type="button" className="text-destructive underline" onClick={()=>navigate(targetOption.href)}>Descartar y cambiar</button>
    </div>}
  </div>;
}
