'use client';

// Rediseño Ads · E5 (docs/ads/REDISENO-ADS.md §5 y §9): «Por hacer» de Hoy como bandeja. En pantalla ancha, a la izquierda
// la lista compacta de todo lo pendiente (en el orden de siempre: Urgente → Vencido → Por decidir → Tareas → Lotes) y a la
// derecha el detalle, que son las mismas tarjetas de siempre (HacerView): la lógica y las respuestas no cambian. Al elegir
// una fila, su tarjeta se despliega (aunque esté plegada o dentro de «más de menor prioridad») y se lleva a la vista.
// Arriba, el avance del día: cuántos hallazgos ha respondido el equipo hoy y cuántos quedan.
import { useState } from 'react';
import { cn } from '@/lib/utils';

export type BandejaItem = { id: string; title: string; meta: string; severity: string; band: string; bandLabel: string; anchor?: string };

/** Evento que escucha FindingCard para desplegarse (la tarjeta se identifica por `h-<id>`). */
export const OPEN_FINDING_EVENT = 'ads:abrir-hallazgo';

const DOT: Record<string, string> = { alta: 'bg-destructive', media: 'bg-warning-strong', baja: 'bg-muted-foreground/50' };

export function BandejaIndex({ items, reviewedToday, remaining }: { items: BandejaItem[]; reviewedToday: number | null; remaining: number }) {
  const [active, setActive] = useState<string | null>(null);
  const go = (it: BandejaItem) => {
    setActive(it.id);
    const el = document.getElementById(it.anchor ?? `h-${it.id}`);
    if (!el) return;
    const fold = el.closest('details');
    if (fold && !fold.open) fold.open = true;
    if (!it.anchor) window.dispatchEvent(new CustomEvent(OPEN_FINDING_EVENT, { detail: { id: it.id } }));
    // Tras desplegar y repintar (dos cuadros): se busca de nuevo la tarjeta y se enfoca ella (no un botón que se desmonta
    // al desplegarse; revisor E5), para que teclado y lector de pantalla sigan en su sitio.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const target = document.getElementById(it.anchor ?? `h-${it.id}`);
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      })
    );
  };
  // Avance del equipo hoy (null: no se enseña, con «Solo lo mío» o si la consulta falló). «Quedan» = el recuento de la pestaña.
  const total = reviewedToday !== null ? reviewedToday + remaining : 0;
  const done = total > 0 && reviewedToday !== null ? Math.round((reviewedToday / total) * 100) : 0;
  let lastBand = '';
  return (
    <nav aria-label="Bandeja de hoy" className="flex max-h-[calc(100vh-2rem)] flex-col rounded-xl border bg-card lg:sticky lg:top-4">
      <div className="space-y-1.5 border-b px-3 py-2.5">
        <p className="flex items-baseline justify-between text-xs">
          <span className="font-semibold">Bandeja de hoy</span>
          <span className="tabular-nums text-muted-foreground">
            {reviewedToday !== null && `${reviewedToday} revisado${reviewedToday === 1 ? '' : 's'} hoy por el equipo · `}quedan {remaining}
          </span>
        </p>
        {reviewedToday !== null && (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={done} aria-label="Avance del equipo hoy">
            <div className="h-full rounded-full bg-success" style={{ width: `${done}%` }} />
          </div>
        )}
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto py-1">
        {items.map((it) => {
          const head = it.band !== lastBand ? it.bandLabel : null;
          lastBand = it.band;
          return (
            <li key={`${it.band}-${it.id}`}>
              {head && <p className="px-3 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{head}</p>}
              <button
                type="button"
                onClick={() => go(it)}
                aria-current={active === it.id ? 'true' : undefined}
                className={cn('flex w-full items-start gap-2 border-l-2 px-3 py-1.5 text-left text-sm hover:bg-muted/60', active === it.id ? 'border-brand bg-brand/5' : 'border-transparent')}
              >
                <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', DOT[it.severity] ?? DOT.baja)} aria-hidden />
                <span className="sr-only">gravedad {it.severity}: </span>
                <span className="min-w-0">
                  <span className="line-clamp-2 font-medium leading-snug">{it.title}</span>
                  {it.meta && <span className="block truncate text-xs text-muted-foreground">{it.meta}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
