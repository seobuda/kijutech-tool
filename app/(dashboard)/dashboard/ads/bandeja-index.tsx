'use client';

// Rediseño Ads · E5 (docs/ads/REDISENO-ADS.md §5 y §9): «Por hacer» de Hoy como bandeja. En pantalla ancha, a la izquierda
// la lista compacta de todo lo pendiente (en el orden de siempre: Urgente → Vencido → Por decidir → Tareas → Lotes) y a la
// derecha el detalle, que son las mismas tarjetas de siempre (HacerView): la lógica y las respuestas no cambian. Al elegir
// una fila, su tarjeta se despliega (aunque esté plegada o dentro de «más de menor prioridad») y se lleva a la vista.
// Arriba, el avance del día: cuántos hallazgos ha respondido el equipo hoy y cuántos quedan.
// Bloque 2 (3 dic): recuerda la última fila elegida (en esta pestaña del navegador) y, al responder un hallazgo, pasa sola
// al siguiente de la lista.
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export type BandejaItem = { id: string; title: string; meta: string; severity: string; band: string; bandLabel: string; anchor?: string };

/** Evento que escucha FindingCard para desplegarse (la tarjeta se identifica por `h-<id>`). */
export const OPEN_FINDING_EVENT = 'ads:abrir-hallazgo';

/** Lo emite FindingCard al responder (también lo escucha el aviso «Ver · Deshacer» de la página). */
const RESPONDED_EVENT = 'ads:hallazgo-respondido';
const STORE_KEY = 'ads-bandeja-activa';
const remember = (id: string | null) => {
  try {
    if (id) sessionStorage.setItem(STORE_KEY, id);
    else sessionStorage.removeItem(STORE_KEY);
  } catch {
    /* sin almacenamiento (modo privado): no pasa nada */
  }
};

const DOT: Record<string, string> = { alta: 'bg-destructive', media: 'bg-warning-strong', baja: 'bg-muted-foreground/50' };

/** Elegir, recordar y avanzar: lo comparten la lista lateral (`BandejaIndex`) y la tira de avance (`BandejaAvance`). */
function useBandeja(items: BandejaItem[]) {
  const [active, setActive] = useState<string | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const go = useCallback((it: BandejaItem) => {
    setActive(it.id);
    remember(it.id);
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
  }, []);
  // Al volver a Hoy, la fila que se estaba mirando (si sigue en la lista).
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(STORE_KEY);
    } catch {
      saved = null;
    }
    if (saved && itemsRef.current.some((x) => x.id === saved)) setActive(saved);
  }, []);
  // Al responder uno, el siguiente de la lista (o el anterior si era el último).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const on = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      const list = itemsRef.current;
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) return;
      const next = list[i + 1] ?? list[i - 1] ?? null;
      if (!next) {
        setActive(null);
        remember(null);
        return;
      }
      // Tras el repintado de la página (la respondida puede irse a otra vista).
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => go(next), 400);
    };
    window.addEventListener(RESPONDED_EVENT, on);
    return () => {
      window.removeEventListener(RESPONDED_EVENT, on);
      if (timer) clearTimeout(timer);
    };
  }, [go]);
  return { active, go };
}

/** Avance del equipo hoy (null: no se enseña, con «Solo lo mío» o si la consulta falló). «Quedan» = el recuento de la pestaña. */
function Avance({ reviewedToday, remaining }: { reviewedToday: number | null; remaining: number }) {
  const total = reviewedToday !== null ? reviewedToday + remaining : 0;
  const done = total > 0 && reviewedToday !== null ? Math.round((reviewedToday / total) * 100) : 0;
  return (
    <>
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
    </>
  );
}

/**
 * Una sola lista (decisión de Enric, 12 dic 2026, tanda 2 del recorte): con las filas de una línea, la lista lateral repetía
 * las mismas filas que «Por hacer». Queda la tira de avance encima de las bandas y, al responder un hallazgo, se abre el
 * siguiente en su sitio. `BandejaIndex` (la lista lateral) se conserva por si se vuelve atrás: es reversible.
 */
export function BandejaAvance({ items, reviewedToday, remaining }: { items: BandejaItem[]; reviewedToday: number | null; remaining: number }) {
  useBandeja(items);
  // Sin avance que enseñar (con «Solo lo mío»), la tira solo repetiría el número de la pestaña: no se pinta.
  if (reviewedToday === null) return null;
  return (
    <div className="space-y-1.5 rounded-xl border bg-card px-4 py-2.5">
      <Avance reviewedToday={reviewedToday} remaining={remaining} />
    </div>
  );
}

export function BandejaIndex({ items, reviewedToday, remaining }: { items: BandejaItem[]; reviewedToday: number | null; remaining: number }) {
  const { active, go } = useBandeja(items);
  let lastBand = '';
  return (
    <nav aria-label="Bandeja de hoy" className="flex max-h-[calc(100vh-2rem)] flex-col rounded-xl border bg-card lg:sticky lg:top-4">
      <div className="space-y-1.5 border-b px-3 py-2.5">
        <Avance reviewedToday={reviewedToday} remaining={remaining} />
      </div>
      <ol className="min-h-0 flex-1 overflow-y-auto py-1">
        {items.map((it) => {
          const head = it.band !== lastBand ? it.bandLabel : null;
          lastBand = it.band;
          return (
            <li key={`${it.band}-${it.id}`}>
              {head && <p className="px-3 pb-0.5 pt-2 text-xs font-semibold text-muted-foreground">{head}</p>}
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
