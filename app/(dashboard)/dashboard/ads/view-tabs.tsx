'use client';

// Google Ads · pestañas de vista (piloto PA-PRES-01, 1 dic 2026). Enlaces reales (valen sin JavaScript y con clic central)
// con `scroll={false}`: cambiar de vista no salta arriba. Al pulsar, la navegación va dentro de una transición: mientras
// llegan los datos de la nueva vista, la pestaña pulsada ya se marca y el `nav` lleva `aria-busy` (Next no vuelve a
// enseñar loading.tsx cuando solo cambian los parámetros). La activa lleva aria-current="true" (no "page": ese es de la
// sub-pestaña de la cuenta). El recuento va dentro del texto del enlace y el tono de aviso lleva icono, no solo color.
// Tanda 2 (3 dic 2026): guarda de cambios sin guardar. Como aquí no hay recarga, el aviso `beforeunload` de los
// formularios no salta: si la página tiene un formulario con cambios (marcador `data-sin-guardar`), el primer clic no
// navega y avisa; el segundo clic en la misma pestaña sale. Sin la ventana del navegador (AP-08).
// ADS-17-FRANJA (17 dic 2026): en móvil la fila se desplaza en horizontal. La activa se trae a la vista moviendo solo la
// fila (antes `scrollIntoView`, que también movía la página) y un degradado en cada borde dice que hay más pestañas.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { frenaPorSinGuardar, SIN_GUARDAR_ATTR, SIN_GUARDAR_AVISO } from '@/lib/ads/vistas';

/**
 * Fila de pestañas que se desplaza en horizontal: mantiene la activa a la vista sin mover la página y sabe si queda algo
 * oculto a cada lado. El `nav` debe ser `relative` (la posición de la pestaña se mide respecto a él).
 */
export function useTabRow(activeKey: unknown) {
  const rowRef = useRef<HTMLElement | null>(null);
  const activeRef = useRef<HTMLAnchorElement | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const max = row.scrollWidth - row.clientWidth;
    const left = row.scrollLeft > 1;
    const right = row.scrollLeft < max - 1;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  const reveal = useCallback((el: HTMLElement | null) => {
    const row = rowRef.current;
    if (!row || !el || row.scrollWidth <= row.clientWidth) return;
    const start = el.offsetLeft;
    const end = start + el.offsetWidth;
    // Solo si no se ve entera; se centra en la fila (con un trozo de la siguiente a la vista).
    if (start < row.scrollLeft || end > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = Math.max(0, Math.min(start - (row.clientWidth - el.offsetWidth) / 2, row.scrollWidth - row.clientWidth));
    }
  }, []);

  /** Dónde dejó la fila `showActive`: si ya no está ahí, la ha movido la persona y no se le recoloca. */
  const placedAt = useRef(0);
  const showActive = useCallback(() => {
    reveal(activeRef.current);
    placedAt.current = rowRef.current?.scrollLeft ?? 0;
    measure();
  }, [measure, reveal]);

  useEffect(showActive, [activeKey, showActive]);

  /** Con el teclado, la pestaña enfocada se ve entera (el navegador no mueve la fila si ya asoma un trozo). */
  const onFocus = useCallback((e: FocusEvent<HTMLElement>) => {
    if (e.target.matches('a:focus-visible')) reveal(e.target);
  }, [reveal]);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    row.addEventListener('scroll', measure, { passive: true });
    // La fila encoge al salir las flechas y las pestañas crecen al llegar sus contadores: la activa sigue entera.
    const onResize = () => (Math.abs(row.scrollLeft - placedAt.current) <= 1 ? showActive() : measure());
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    ro?.observe(row);
    for (const tab of row.children) ro?.observe(tab);
    return () => {
      row.removeEventListener('scroll', measure);
      ro?.disconnect();
    };
  }, [measure, showActive]);

  /** Avanza casi una pantalla de pestañas; las animaciones respetan la preferencia de menos movimiento. */
  const move = useCallback((dir: -1 | 1) => {
    const row = rowRef.current;
    if (!row) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollBy({ left: dir * row.clientWidth * 0.7, behavior: calm ? 'auto' : 'smooth' });
  }, []);

  return { rowRef, activeRef, edges, move, onFocus };
}

const FLECHA = 'flex w-8 cursor-pointer items-center justify-center text-muted-foreground hover:text-foreground disabled:cursor-default disabled:opacity-40 disabled:hover:text-muted-foreground';

/**
 * Envoltorio de la fila con los degradados de «hay más» a cada lado. Con `onMove`, en escritorio y solo si no caben todas, dos
 * flechas para el ratón al final. Van fuera de la fila, para no tapar ninguna pestaña, y al llegar al borde se desactivan en su
 * sitio: un clic de más no abre la pestaña de debajo. El teclado y el lector ya recorren las pestañas una a una.
 */
export function TabRowFrame({ edges, onMove, children }: { edges: { left: boolean; right: boolean }; onMove?: (dir: -1 | 1) => void; children: ReactNode }) {
  return (
    <div className="flex min-w-0">
      <div className="relative min-w-0 flex-1">
        {children}
        <span aria-hidden className={cn('pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-background to-transparent transition-opacity', edges.left ? 'opacity-100' : 'opacity-0')} />
        <span aria-hidden className={cn('pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent transition-opacity', edges.right ? 'opacity-100' : 'opacity-0')} />
      </div>
      {onMove && (edges.left || edges.right) && (
        <div aria-hidden data-flechas="" className="hidden shrink-0 md:flex">
          <button type="button" tabIndex={-1} disabled={!edges.left} onClick={() => onMove(-1)} className={FLECHA}>
            <ChevronLeft className="size-4" />
          </button>
          <button type="button" tabIndex={-1} disabled={!edges.right} onClick={() => onMove(1)} className={FLECHA}>
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export type ViewTab = { key: string; label: string; href: string; count?: number | null; note?: string | null; warn?: boolean };

export function ViewTabs({ tabs, active, label }: { tabs: ViewTab[]; active: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [clicked, setClicked] = useState<string | null>(null);
  // La pestaña para la que ya se avisó de que hay cambios sin guardar (el segundo clic en ella sale).
  const [warned, setWarned] = useState<string | null>(null);
  const { rowRef, activeRef, edges, onFocus } = useTabRow(active);
  const shown = pending && clicked ? clicked : active;

  useEffect(() => {
    setWarned(null);
  }, [active]);

  // Revisor (tanda 2): al guardar, el formulario quita su marcador; entonces el aviso se va y el siguiente clic vuelve a
  // comprobar (si no, el aviso se quedaba y un cambio nuevo salía sin avisar al primer clic).
  useEffect(() => {
    if (!warned) return;
    const check = () => {
      if (!document.querySelector(`[${SIN_GUARDAR_ATTR}]`)) setWarned(null);
    };
    const obs = new MutationObserver(check);
    obs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: [SIN_GUARDAR_ATTR] });
    return () => obs.disconnect();
  }, [warned]);

  const onClick = (e: MouseEvent<HTMLAnchorElement>, t: ViewTab) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (t.key === active) return;
    if (frenaPorSinGuardar({ marcador: document.querySelector(`[${SIN_GUARDAR_ATTR}]`) !== null, avisadoPara: warned, destino: t.key })) {
      setWarned(t.key);
      return;
    }
    setWarned(null);
    setClicked(t.key);
    start(() => router.push(t.href, { scroll: false }));
  };

  return (
    <>
    <TabRowFrame edges={edges}>
      <nav ref={rowRef} onFocus={onFocus} aria-label={label} aria-busy={pending || undefined} data-vistas="" className="relative -mx-1 flex gap-1 overflow-x-auto overscroll-x-contain px-1 py-0.5">
        {tabs.map((t) => {
          const on = t.key === shown;
          return (
            <Link
              key={t.key}
              ref={t.key === active ? activeRef : undefined}
              href={t.href}
              scroll={false}
              onClick={(e) => onClick(e, t)}
              aria-current={t.key === active ? 'true' : undefined}
              className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-sm whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:text-foreground',
                pending && on && 'opacity-80'
              )}
            >
              {t.warn && <TriangleAlert className={cn('size-3.5', on ? '' : 'text-warning-strong')} aria-hidden />}
              {t.warn && <span className="sr-only">Aviso: </span>}
              {t.label}
              {typeof t.count === 'number' && <span className="tabular-nums">({t.count})</span>}
              {t.note && <span className={on ? '' : 'text-xs'}>· {t.note}</span>}
            </Link>
          );
        })}
      </nav>
    </TabRowFrame>
    {warned && (
      <p role="status" className="flex items-start gap-1.5 text-sm text-warning-strong">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{SIN_GUARDAR_AVISO}</span>
      </p>
    )}
    </>
  );
}
