'use client';

// Fila de pestañas que no cabe entera: la activa a la vista, degradado de «hay más» y flechas para el ratón. Nació en Google Ads
// (ADS-17-FRANJA, 17 dic 2026) y desde el 26 dic la usan también los proyectos SEO.
import { useCallback, useEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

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
