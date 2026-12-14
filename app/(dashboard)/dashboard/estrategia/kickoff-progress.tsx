'use client';

// Puesta en marcha (14 dic 2026): la comprobación inicial del cliente en vivo. Cada fila es un proceso real (no una
// barra de adorno): hecho ✓, en marcha, en cola o con error. Se refresca sola cada 4 s mientras queda algo por hacer.
import { useEffect, useState } from 'react';
import { CircleCheck, CircleDashed, CircleAlert, CircleMinus, Loader2, TriangleAlert } from 'lucide-react';
import { kickoffStatusAction } from '@/lib/estrategia/actions';
import type { KickoffView } from '@/lib/estrategia/kickoff';

export function KickoffProgress({ clientId, since, onFinish, onClose }: { clientId: string; since: string; onFinish: () => void; onClose: () => void }) {
  const [view, setView] = useState<KickoffView | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const r = await kickoffStatusAction(clientId, since);
      if (!alive) return;
      if (r.ok) setView(r.view);
      const left = r.ok ? r.view.steps.some((s) => s.state === 'en_marcha' || s.state === 'en_cola') : false;
      // Terminado, o atascado (este proceso ya no lo está ejecutando: lo hará el planificador): se deja de preguntar.
      if (r.ok && (!left || !r.view.running)) onFinish();
      else timer = setTimeout(tick, 4000);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [clientId, since, onFinish]);

  if (!view || !view.steps.length) return null;
  const done = view.steps.filter((s) => s.state !== 'en_marcha' && s.state !== 'en_cola').length;
  const total = view.steps.length;
  const finished = done === total;
  const stalled = !finished && !view.running;
  const skipped = view.steps.filter((s) => s.state === 'omitido').length;
  // otro_sitio cuenta como hecho (lo vigila el proyecto SEO).
  return (
    <section aria-live="polite" className="rounded-xl border bg-card p-4 shadow-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">{finished ? (skipped ? `Comprobación terminada: ${skipped} sin poder comprobar` : 'Comprobación terminada') : stalled ? 'Comprobación a medias' : 'Comprobando el cliente…'}</h3>
        <span className="flex items-center gap-3 text-sm tabular-nums text-muted-foreground">
          {done} de {total}
          {(finished || stalled) && (
            <button type="button" onClick={onClose} className="text-xs underline hover:text-foreground">
              Cerrar
            </button>
          )}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </div>
      <ul className="mt-3 grid gap-1.5 text-sm sm:grid-cols-2">
        {view.steps.map((s) => (
          <li key={s.key} className="flex items-start gap-2">
            {s.state === 'hecho' && <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Hecho" />}
            {s.state === 'aviso' && <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-label="Con avisos" />}
            {s.state === 'error' && <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Error" />}
            {s.state === 'en_marcha' && <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-brand" aria-label="En marcha" />}
            {s.state === 'en_cola' && <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="En cola" />}
            {s.state === 'omitido' && <CircleMinus className="mt-0.5 size-4 shrink-0 text-warning" aria-label="Sin comprobar" />}
            {s.state === 'otro_sitio' && <CircleCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Lo hace el proyecto SEO" />}
            <span className="min-w-0">
              <span className={s.state === 'en_cola' ? 'text-muted-foreground' : ''}>{s.label}</span>
              {s.summary && (s.state === 'error' || s.state === 'aviso' || s.state === 'omitido') && <span className="block text-xs text-muted-foreground">{s.summary}</span>}
              {s.state === 'otro_sitio' && <span className="block text-xs text-muted-foreground">Lo hace su proyecto SEO (pestaña Salud).</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        {finished
          ? skipped
            ? 'Lo marcado sin comprobar necesita un dato (normalmente Search Console o la web): conéctalo y vuelve a comprobar.'
            : 'Listo. Desde ahora se repite sola con la frecuencia de su seguimiento; los resultados están en Resumen y Salud de la web.'
          : stalled
            ? 'Lo que falta lo hará el sistema más tarde (en unas horas como mucho).'
            : 'Puedes salir de esta pantalla: sigue sola.'}
      </p>
    </section>
  );
}
