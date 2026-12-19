'use client';

import dynamic from 'next/dynamic';
import { useEffect, useId, useState } from 'react';
import { PPC_IDS } from '@/lib/ads/ppc-types';
import type { PlanItemView, PlanView } from '@/lib/ads/plan-views';

const PpcPanel = dynamic(() => import('./cuentas/[accountId]/planificacion/ppc-panel').then(m=>m.PpcPanel), {
  loading: () => <p role="status">Abriendo la revisión…</p>
});

type Account = Pick<PlanView['account'], 'id'|'name'|'simulated'>;
type Props = {
  account: Account;
  label: string;
  allowed: number[];
  source: {title:string; lines:string[]};
  campaignId?: string;
  keywordId?: string;
  groupId?: string;
  adId?: string;
  suggestion?: string;
  initiallyOpen?: boolean;
};

// Solo el panel abierto escucha. Abrir otro descarta el borrador anterior y sus confirmaciones.
export function PpcContext({account,label,allowed,source,initiallyOpen,...resource}:Props) {
  const id = useId();
  const ids = allowed.filter(n=>PPC_IDS.some(s=>s===n));
  const key = JSON.stringify([account.id,ids,source,resource]);
  const [active,setActive] = useState(initiallyOpen?key:'');
  const open = active===key;
  useEffect(()=>{
    if(!open) return;
    const close = ()=>setActive('');
    document.addEventListener('ads:open-change',close);
    return ()=>document.removeEventListener('ads:open-change',close);
  },[open]);
  if(account.simulated!==false || !ids.length) return null;
  return <div className="min-w-0 text-sm">
    <button type="button" className="inline-flex min-h-10 items-center rounded-md bg-primary px-3 text-left font-medium text-primary-foreground hover:bg-primary/90"
      aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>{
        if(!document.dispatchEvent(new Event('ads:before-change',{cancelable:true})))return;
        document.dispatchEvent(new Event('ads:open-change'));
        setActive(open?'':key);
      }}>{open?'Cerrar revisión':label}</button>
    {open && <div id={id} className="rounded-lg border bg-background p-3">
      <PpcPanel embedded accountId={account.id} name={account.name} simulated={false} initial={ids[0]} allowed={ids} source={source} {...resource}/>
    </div>}
  </div>;
}

export function PlanChange({account,item,filter}:{account:Account;item:PlanItemView;filter?:number[]}) {
  if(item.changedSincePlan || item.measurementIssue || item.blockedUntil || item.response || item.appliedAt ||
    item.kind!=='propuesta' || item.status!=='mal') return null;
  const ops = item.operations?.filter(op=>op.practiceHref && PPC_IDS.some(n=>n===op.id) && (!filter || filter.includes(op.id)));
  if(!ops?.length) return null;
  return <PpcContext account={account} label={ops.length===1?'Preparar mejora · '+ops[0].title:'Preparar mejora · Elegir opción'}
    allowed={ops.map(op=>op.id)} campaignId={item.campaignId}
    source={{title:item.title,lines:[...item.lines,...new Set(ops.flatMap(op=>op.context?[op.context]:[]))]}}/>;
}
