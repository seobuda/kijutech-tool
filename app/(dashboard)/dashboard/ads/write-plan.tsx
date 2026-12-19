'use client';

// Google Ads · plan de escritura y su confirmación (30 nov 2026). Toda escritura en Google Ads va en dos pasos de la misma
// persona: «Preparar» (el servidor lee lo de ahora, pasa las barreras y guarda el plan; aquí se enseña en palabras) y
// «Confirmar» (el servidor lo vuelve a comprobar y, si nada ha cambiado, escribe exactamente eso). «Cancelar» lo anula.
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cancelAdsWriteAction, confirmAdsWriteAction } from '@/lib/ads/write-actions';
import type { SavedPlan } from '@/lib/ads/write-confirm';

export type PlanMsg = { ok: boolean; text: string } | null;
type PrepareResult = { ok: true; plan: SavedPlan } | { ok: false; error: string };

export function PlanFlash({ msg }: { msg: PlanMsg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

/** Estado del plan en pantalla: preparar, confirmar y cancelar. */
export function useWritePlan() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [plan, setPlan] = useState<SavedPlan | null>(null);
  const [msg, setMsg] = useState<PlanMsg>(null);
  const prepare = (fn: () => Promise<PrepareResult>) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (r.ok) setPlan(r.plan);
      else {
        setPlan(null);
        setMsg({ ok: false, text: r.error });
        router.refresh();
      }
    });
  const confirm = () => {
    if (!plan) return;
    const id = plan.ticketId;
    start(async () => {
      const r = await confirmAdsWriteAction(id).catch(()=>({ok:false as const,error:'No se recibió el resultado. No repitas el cambio. Comprueba el registro de escrituras.'}));
      setPlan(null);
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      router.refresh();
    });
  };
  const cancel = () => {
    if (!plan) return;
    const id = plan.ticketId;
    start(async () => {
      await cancelAdsWriteAction(id);
      setPlan(null);
      setMsg({ ok: true, text: 'Cancelado: no se ha cambiado nada en Google Ads.' });
    });
  };
  return { pending, plan, msg, setMsg, prepare, confirm, cancel };
}

/** El plan tal y como se va a escribir, con «Confirmar» y «Cancelar». */
export function PlanBox({ plan, pending, onConfirm, onCancel, confirmLabel = 'Confirmar y escribir en Google Ads' }: { plan: SavedPlan; pending: boolean; onConfirm: () => void; onCancel: () => void; confirmLabel?: string }) {
  const until = new Date(plan.expiresAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second:'2-digit', timeZone: 'Europe/Madrid' });
  const [expired,setExpired]=useState(false);
  useEffect(()=>{
    const remaining=Date.parse(plan.expiresAt)-Date.now();
    setExpired(!Number.isFinite(remaining)||remaining<=0);
    if(remaining>0){
      const timer=setTimeout(()=>setExpired(true),remaining);
      return ()=>clearTimeout(timer);
    }
  },[plan.ticketId,plan.expiresAt]);
  return (
    <div role="group" aria-label="Revisar y confirmar el cambio" className="space-y-2 rounded-lg border bg-warning-soft p-3 text-sm">
      <p className="flex items-start gap-1.5 font-medium">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> {plan.summary}
      </p>
      {plan.lines.length > 0 && (
        <ul className="list-disc space-y-1 pl-5">
          {plan.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
      <p role="status" className="text-xs text-muted-foreground">
        {expired&&!pending?'Este plan ha caducado. Ciérralo y prepara otro con los datos actuales.':
          plan.validationOnly ? `Solo tú puedes confirmar hasta las ${until}. Google comprobará el plan sin aplicarlo.` :
          `Solo tú puedes confirmar hasta las ${until}. Si cambia la cuenta, Brain bloqueará la escritura.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending||expired} onClick={onConfirm}>
          <ShieldCheck aria-hidden /> {confirmLabel}
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={onCancel}>
          <X aria-hidden /> {expired?'Cerrar':'Cancelar'}
        </Button>
      </div>
    </div>
  );
}
