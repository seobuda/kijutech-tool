'use client';

// Google Ads · aviso tras responder un hallazgo (piloto PA-PRES-01, I5). Al responder, la tarjeta se recarga y puede irse a
// otra vista (silenciada → «En espera»), con su «Deshacer» fuera de la vista. Este aviso, encima de las bandas, lo dice:
// «“Título”: marcado como X. Ahora está en En espera · Ver · Deshacer». Escucha el evento `ads:hallazgo-respondido` que
// emite FindingCard; se borra al cambiar de vista (la página lo monta con `key={vista}`) o al responder otro.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { CircleCheck, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { reopenAdsFindingAction } from '@/lib/ads/actions';
import { responseDestination, type ResponseKey } from '@/lib/ads/hoy-cartera';

type Moved = { id: string; title: string; label: string; key: ResponseKey };

export function MovedNotice({ esperaHref }: { esperaHref: string }) {
  const router = useRouter();
  const [moved, setMoved] = useState<Moved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<Moved>).detail;
      if (d?.id) {
        setMoved(d);
        setError(null);
      }
    };
    window.addEventListener('ads:hallazgo-respondido', on);
    return () => window.removeEventListener('ads:hallazgo-respondido', on);
  }, []);

  if (!moved) return null;
  // F1: el aviso dice a dónde ha ido de verdad (descartar no lo deja en «En espera»).
  const descartado = responseDestination(moved.key) === 'descartado';
  const undo = () =>
    start(async () => {
      const r = await reopenAdsFindingAction(moved.id);
      if (r.ok) {
        setMoved(null);
        router.refresh();
      } else setError(r.error);
    });
  return (
    // F2: fijo bajo la cabecera de la aplicación (sticky) y opaco, para que se vea aunque se responda una tarjeta de abajo.
    <div role="status" className="sticky top-16 z-20 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card px-4 py-2.5 text-sm shadow-sm">
      <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
      {descartado ? (
        <span className="min-w-0 flex-1">«{moved.title}»: descartado: no se volverá a avisar de esta causa. Queda en «Cerrados» de la ficha de la cuenta.</span>
      ) : (
        <>
          <span className="min-w-0 flex-1">
            «{moved.title}»: marcado como {moved.label.toLowerCase()}. Ahora está en En espera.
          </span>
          <Link className="font-medium underline-offset-2 hover:underline" href={esperaHref}>
            Ver
          </Link>
        </>
      )}
      <Button type="button" size="sm" variant="outline" onClick={undo} disabled={pending}>
        <RotateCcw aria-hidden /> Deshacer
      </Button>
      <button type="button" aria-label="Cerrar el aviso" onClick={() => setMoved(null)} className="text-muted-foreground hover:text-foreground">
        <X className="size-4" aria-hidden />
      </button>
      {error && <span className="w-full text-xs text-destructive">{error}</span>}
    </div>
  );
}
