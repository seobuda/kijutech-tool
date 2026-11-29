'use client';

// Botón de la ficha de una cuenta: «Fijar objetivo provisional» (congelado; se explica por qué no se puede cuando no se
// puede). Después de guardar se dice qué ha pasado y la página se recarga. «Marcar revisada» vive en el guion de revisión
// (CloseReviewForm, punto 7): el formulario antiguo de aquí era código muerto y se quitó (P3 de la revisión del 29 nov).
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, Target, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { setAdsProvisionalGoalAction } from '@/lib/ads/actions';

type Msg = { ok: boolean; text: string } | null;
function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

/**
 * U7: «Reglas» y «Línea de tiempo» van plegadas (<details>). Un ancla que apunta a una de ellas (índice, «Mira en Reglas»,
 * «línea de tiempo completa») la abre, al cargar y al cambiar el #. Sin pintar nada.
 */
export function OpenFoldOnHash() {
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const el = id ? document.getElementById(id) : null;
      if (el instanceof HTMLDetailsElement && !el.open) {
        el.open = true;
        el.scrollIntoView({ block: 'start' });
      }
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);
  return null;
}

export function ProvisionalGoalButton({ accountId, allowed, reason }: { accountId: string; allowed: boolean; reason: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <div className="space-y-2">
      <Button
        size="sm"
        variant="outline"
        disabled={!allowed || pending}
        title={reason ?? undefined}
        onClick={() =>
          start(async () => {
            if (!confirm('Se fijará como objetivo provisional el CPL de los 90 días previos (sin los 7 últimos) y quedará congelado. ¿Seguir?')) return;
            const r = await setAdsProvisionalGoalAction(accountId);
            if (r.ok) {
              setMsg({ ok: true, text: `Objetivo provisional fijado: CPL ${r.cpl.toFixed(2)} ${r.currency ?? ''} y ${r.monthly.toFixed(0)} ${r.currency ?? ''}/mes, con ${r.conversions} conversiones de base. Es un supuesto, no un objetivo de negocio.` });
              router.refresh();
            } else setMsg({ ok: false, text: r.error });
          })
        }
      >
        <Target aria-hidden /> Fijar objetivo provisional
      </Button>
      {!allowed && reason && <p className="text-xs text-muted-foreground">{reason}</p>}
      <Flash msg={msg} />
    </div>
  );
}
