'use client';

// Botón de la ficha de una cuenta: «Fijar objetivo provisional» (congelado; se explica por qué no se puede cuando no se
// puede). Después de guardar se dice qué ha pasado y la página se recarga. «Marcar revisada» vive en el guion de revisión
// (CloseReviewForm, punto 7): el formulario antiguo de aquí era código muerto y se quitó (P3 de la revisión del 29 nov).
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, Target, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { setAdsProvisionalGoalAction } from '@/lib/ads/actions';
import { money } from '@/lib/ads/format';
import { LEGACY_ANCHORS, resumenHref, type ResumenVista } from '@/lib/ads/vistas';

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
 * U7 y piloto PA-PRES-01 (I6): un ancla abre su sitio aunque esté plegado o en la otra vista del Resumen. Al cargar y al
 * cambiar el #: si el ancla es de la otra vista (LEGACY_ANCHORS: el índice antiguo de 11 anclas), cambia de vista con
 * `router.replace` conservando el ancla; si está en esta, abre el <details> que sea o contenga el ancla y la lleva a la
 * vista. La página lo monta con `key={vista}`, así que tras cambiar de vista vuelve a ejecutarse. Sin pintar nada.
 */
export function OpenFoldOnHash({ accountId, vista }: { accountId: string; vista: ResumenVista }) {
  const router = useRouter();
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const el = document.getElementById(id);
      const target = LEGACY_ANCHORS[id];
      if (!el && target && target !== vista) {
        router.replace(resumenHref(accountId, target, id), { scroll: false });
        return;
      }
      if (!el) return;
      let changed = false;
      for (let n: HTMLElement | null = el; n; n = n.parentElement) {
        if (n instanceof HTMLDetailsElement && !n.open) {
          n.open = true;
          changed = true;
        }
      }
      if (changed || target) el.scrollIntoView({ block: 'start' });
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, [accountId, vista, router]);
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
              setMsg({ ok: true, text: `Objetivo provisional fijado: CPL ${money(r.cpl, r.currency, { decimals: 2 })} y ${money(r.monthly, r.currency, { decimals: 0 })}/mes, con ${r.conversions} conversiones de base. Es un supuesto, no un objetivo de negocio.` });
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
