'use client';

// Google Ads · ayuda «(?)» junto a un título o una columna (1 dic 2026, petición de Enric: «el título y a la derecha un
// iconito de información»). Se abre al pasar el ratón Y al pulsar (con el dedo o con Intro/Espacio), y se cierra con Esc
// o al salir; así no repite el fallo de los `title` que solo salían con ratón (U26). El texto es el que antes ocupaba una
// línea entera bajo cada título.
import { useId, useRef, useState, type ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { CircleHelp } from 'lucide-react';
import { cn } from '@/lib/utils';

export function InfoTip({ children, label = 'Qué es esto', className }: { children: ReactNode; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const hoverOpen = () => {
    cancelClose();
    setOpen(true);
  };
  const hoverClose = () => {
    if (pinned.current) return;
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 150);
  };
  return (
    <Popover.Root
      open={open}
      onOpenChange={(v) => {
        pinned.current = v;
        setOpen(v);
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-describedby={open ? id : undefined}
          // Solo el ratón abre al pasar por encima (un toque emula «mouseenter» y luego clic: abriría y cerraría).
          onPointerEnter={(e) => e.pointerType === 'mouse' && hoverOpen()}
          onPointerLeave={(e) => e.pointerType === 'mouse' && hoverClose()}
          // Si ya estaba abierta por el ratón, el clic la fija en vez de cerrarla.
          onClick={(e) => {
            if (open && !pinned.current) {
              e.preventDefault();
              pinned.current = true;
            }
          }}
          className={cn('inline-flex size-5 shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring', className)}
        >
          <CircleHelp className="size-4" aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          id={id}
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={16}
          onMouseEnter={cancelClose}
          onMouseLeave={hoverClose}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="z-50 max-w-[min(26rem,calc(100vw-2rem))] rounded-lg border bg-popover px-3.5 py-2.5 text-left text-sm leading-relaxed font-normal whitespace-normal text-popover-foreground normal-case shadow-md"
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Título con su ayuda a la derecha (para cabeceras de tabla y etiquetas). */
export function WithTip({ children, tip, label }: { children: ReactNode; tip: ReactNode; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {children}
      <InfoTip label={label ?? 'Qué significa'}>{tip}</InfoTip>
    </span>
  );
}
