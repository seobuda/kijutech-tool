'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { connectAccountFormsAction } from '@/lib/ads/ghl/actions';
import { refreshAdsGhlFormsAction, saveAccountFormsAction } from '@/lib/ads/ghl/actions';
import type { AdsGhlView } from '@/lib/ads/ghl/store';

type Props = Pick<AdsGhlView,'forms'|'campaigns'|'version'> & {
  clientId:string; accountId:string; admin:boolean; edit:boolean; blocked:boolean;
  status: AdsGhlView['connection']['status'];
};

export function AccountForms({clientId,accountId,admin,edit,blocked,status,forms,campaigns,version}:Props) {
  const router = useRouter();
  const [pending,start] = useTransition();
  const [message,setMessage] = useState('');
  const [draft,setDraft] = useState(()=>new Map(forms.filter(f=>f.mapped).map(f=>[f.id,f.campaignNativeId])));
  const dirty = forms.some(f=>f.mapped!==draft.has(f.id) || (f.mapped && f.campaignNativeId!==draft.get(f.id)));
  function run(fn:()=>Promise<{ok:true}|{ok:false;error:string}>,done:string) {
    setMessage('');
    start(async()=>{
      try {
        const result = await fn();
        if (!result.ok) return setMessage(result.error);
        setMessage(done);
        router.refresh();
      } catch { setMessage('No se pudo confirmar el resultado. Recarga antes de repetir.'); }
    });
  }
  const enabled = admin && status==='ok' && !blocked && !pending;
  return <section className="space-y-4 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">{status==='ok'?'Conexión compartida con el cliente':status?'Error de conexión':'Sin conectar'}</h2>
      {status && edit && <Button variant="outline" disabled={pending||dirty} onClick={()=>run(()=>refreshAdsGhlFormsAction(clientId),'Formularios actualizados.')}>Actualizar formularios</Button>}
    </div>
    {!status && admin && <form className="space-y-3" onSubmit={e=>{
      e.preventDefault();
      const form = e.currentTarget;
      const data = new FormData(form);
      form.reset();
      run(()=>connectAccountFormsAction(accountId,clientId,String(data.get('location')).trim(),String(data.get('token')).trim(),String(data.get('form'))),'Conexión guardada.');
    }}>
      <p className="text-sm">La conexión y la descarga diaria se comparten con los servicios del cliente. Ads solo recibirá el formulario indicado. Después podrás añadir otros.</p>
      <label className="block">ID del formulario de Ads<Input name="form" required /></label>
      <label className="block">ID de subcuenta<Input name="location" required pattern="[A-Za-z0-9]{8,40}" /></label>
      <label className="block">Token privado con permiso forms.readonly<Input type="password" autoComplete="new-password" name="token" required /></label>
      <Button disabled={pending}>Conectar y programar la descarga</Button>
    </form>}
    {!admin && <p className="text-sm text-muted-foreground">Solo administración puede conectar y guardar formularios.</p>}
    {status && <>
      <p className="text-sm">Elige formularios exclusivos de Ads. El primer reparto filtra todo el cliente. La campaña de respaldo solo se usa con indicios de tráfico de pago y sin campaña identificada por UTM.</p>
      {blocked && <p role="alert">Lista incompleta o con asignaciones antiguas. Revisa el reparto del cliente antes de guardar.</p>}
      {!forms.length && <p>No hay formularios disponibles para esta cuenta.</p>}
      <div className="max-h-96 divide-y overflow-auto">
        {forms.map(f=><div key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <label className="flex min-w-0 items-center gap-2">
            <input type="checkbox" disabled={!enabled} checked={draft.has(f.id)} onChange={e=>{
              const next = new Map(draft);
              if(e.target.checked) next.set(f.id,null); else next.delete(f.id);
              setDraft(next);
            }}/>
            <span className="break-all">{f.name}<small className="block text-muted-foreground">{f.id}</small></span>
          </label>
          {draft.has(f.id) && <select aria-label={'Campaña de respaldo de '+f.name} disabled={!enabled} className="max-w-full rounded-md border bg-background p-2 text-sm" value={draft.get(f.id)??''}
            onChange={e=>setDraft(new Map(draft).set(f.id,e.target.value||null))}>
            <option value="">Sin campaña de respaldo</option>
            {draft.get(f.id) && !campaigns.some(c=>c.nativeId===draft.get(f.id)) && <option disabled value={draft.get(f.id)!}>Campaña no disponible</option>}
            {campaigns.map(c=><option key={c.nativeId} value={c.nativeId}>{c.name} · {c.nativeId}</option>)}
          </select>}
        </div>)}
      </div>
      {admin && <Button disabled={!enabled||!dirty} onClick={()=>run(()=>saveAccountFormsAction(accountId,clientId,version,Array.from(draft,([formId,campaignNativeId])=>({formId,campaignNativeId}))),'Reparto guardado.')}>Guardar formularios de esta cuenta</Button>}
    </>}
    <p role="status" className="text-sm">{pending?'Procesando…':message}</p>
  </section>;
}
