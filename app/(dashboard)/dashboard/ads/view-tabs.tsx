'use client';

// Google Ads · pestañas de vista (piloto PA-PRES-01, 1 dic 2026). Enlaces reales (valen sin JavaScript y con clic central)
// con `scroll={false}`: cambiar de vista no salta arriba. Al pulsar, la navegación va dentro de una transición: mientras
// llegan los datos de la nueva vista, la pestaña pulsada ya se marca y el `nav` lleva `aria-busy` (Next no vuelve a
// enseñar loading.tsx cuando solo cambian los parámetros). La activa lleva aria-current="true" (no "page": ese es de la
// sub-pestaña de la cuenta). El recuento va dentro del texto del enlace y el tono de aviso lleva icono, no solo color.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type MouseEvent } from 'react';
import { TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ViewTab = { key: string; label: string; href: string; count?: number | null; note?: string | null; warn?: boolean };

export function ViewTabs({ tabs, active, label }: { tabs: ViewTab[]; active: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [clicked, setClicked] = useState<string | null>(null);
  const activeRef = useRef<HTMLAnchorElement | null>(null);
  const shown = pending && clicked ? clicked : active;

  useEffect(() => {
    // A 390 px de ancho la fila se desplaza en horizontal: la pestaña activa, siempre a la vista.
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  const onClick = (e: MouseEvent<HTMLAnchorElement>, t: ViewTab) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (t.key === active) return;
    setClicked(t.key);
    start(() => router.push(t.href, { scroll: false }));
  };

  return (
    <nav aria-label={label} aria-busy={pending || undefined} data-vistas="" className="-mx-1 flex gap-1 overflow-x-auto px-1">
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
              'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-sm whitespace-nowrap',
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
  );
}
