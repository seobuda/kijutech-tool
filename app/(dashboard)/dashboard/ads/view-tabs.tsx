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
import { useEffect, useState, useTransition, type MouseEvent } from 'react';
import { TriangleAlert } from 'lucide-react';
import { TabRowFrame, useTabRow } from '@/components/ui/tab-row';
import { cn } from '@/lib/utils';
import { frenaPorSinGuardar, SIN_GUARDAR_ATTR, SIN_GUARDAR_AVISO } from '@/lib/ads/vistas';

export { TabRowFrame, useTabRow };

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
