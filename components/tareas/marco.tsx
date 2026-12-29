'use client';

// Tareas · dónde se abre la ficha: en ventana, al lado o completa. Se recuerda; en pantallas estrechas, siempre en ventana.
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, useTransition, type KeyboardEvent, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AppWindow, ArrowLeft, Maximize2, PanelRight, X, type LucideIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { usePreferencia } from './preferencia';

type Vista = 'ventana' | 'lado' | 'completa';
const VISTAS: { valor: Vista; texto: string; icono: LucideIcon }[] = [
  { valor: 'ventana', texto: 'Ventana', icono: AppWindow },
  { valor: 'lado', texto: 'Al lado', icono: PanelRight },
  { valor: 'completa', texto: 'Completa', icono: Maximize2 }
];
const ANCHA = '(min-width: 900px)';
const oirAncho = (f: () => void) => {
  const m = window.matchMedia(ANCHA);
  m.addEventListener('change', f);
  return () => m.removeEventListener('change', f);
};
const BOTON = 'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring';
const esCampo = (x: EventTarget | null) => x instanceof HTMLElement && x.matches('textarea, input, select');

export function MarcoTareas({ lista, ficha, cerrar, contexto, titulo }: { lista: ReactNode; ficha: ReactNode | null; cerrar: string; contexto: string; titulo: string }) {
  const router = useRouter();
  const tarea = useSearchParams().get('tarea');
  const ancha = useSyncExternalStore(oirAncho, () => window.matchMedia(ANCHA).matches, () => false);
  // Nulo hasta saber qué eligió la persona: así no se pinta una vista y salta a otra.
  const [guardada, guardar] = usePreferencia('tareas-vista', 'ventana', null);
  const vista: Vista | null = guardada === null ? null : ancha ? (VISTAS.find((v) => v.valor === guardada)?.valor ?? 'ventana') : 'ventana';
  // Se cierra al instante; la dirección cambia detrás.
  const [cerrando, empezar] = useTransition();
  const abierta = ficha !== null && ficha !== undefined && !cerrando;
  const completa = abierta && vista === 'completa';
  const raiz = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const fila = useRef<string | null>(null);
  const antes = useRef({ abierta: false, completa: false, y: 0 });

  const alCerrar = () => empezar(() => router.push(cerrar, { scroll: false }));
  const enfocarFila = () => {
    const el = [...(raiz.current?.querySelectorAll<HTMLElement>('[data-tarea]') ?? [])].find((x) => x.dataset.tarea === fila.current);
    const plegado = el?.closest('details');
    if (plegado) plegado.open = true;
    (el?.querySelector('a') ?? raiz.current)?.focus({ preventScroll: true });
  };

  // Completa esconde la lista: al volver, la página queda donde estaba.
  useLayoutEffect(() => {
    const a = antes.current;
    if (completa) {
      a.completa = true;
      panel.current?.scrollIntoView({ block: 'start' });
      return;
    }
    if (a.completa) window.scrollTo(0, a.y);
    a.completa = false;
    const apunta = () => { a.y = window.scrollY; };
    apunta();
    window.addEventListener('scroll', apunta, { passive: true });
    return () => window.removeEventListener('scroll', apunta);
  }, [completa]);

  // El foco entra en la ficha y vuelve a su fila. En ventana lo lleva el propio diálogo.
  useEffect(() => {
    if (abierta) fila.current = raiz.current?.querySelector('[data-tarea] a[aria-current]')?.closest<HTMLElement>('[data-tarea]')?.dataset.tarea ?? tarea;
    if (vista && vista !== 'ventana') {
      if (abierta) panel.current?.focus({ preventScroll: true });
      else if (antes.current.abierta) enfocarFila();
    }
    antes.current.abierta = abierta;
  }, [abierta, vista, tarea]);

  // Escape dentro de un campo solo sale del campo: lo escrito no se pierde.
  const alTeclear = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    if (esCampo(e.target)) panel.current?.focus({ preventScroll: true });
    else alCerrar();
  };

  const cabecera = (
    <div className={cn('sticky z-20 flex flex-wrap items-center justify-between gap-x-3 border-b bg-card py-1.5 pr-2 pl-4 @2xl:pl-6', completa ? 'top-14 rounded-t-xl' : 'top-0')}>
      {completa ? <button type="button" onClick={alCerrar} className={cn(BOTON, '-ml-2.5 font-semibold')}><ArrowLeft className="size-4" aria-hidden />Volver a la lista</button> : <p className="min-w-0 flex-1 text-sm text-muted-foreground">{contexto}</p>}
      <div className="flex items-center gap-0.5">
        {ancha && (
          <div role="group" aria-label="Cómo ver la tarea" className="flex items-center gap-0.5">
            {VISTAS.map(({ valor, texto, icono: Icono }) => (
              <button key={valor} type="button" aria-pressed={vista === valor} onClick={() => guardar(valor)} className={cn(BOTON, vista === valor ? 'bg-secondary font-semibold text-foreground' : 'text-muted-foreground')}><Icono className="size-4" aria-hidden />{texto}</button>
            ))}
          </div>
        )}
        {!completa && <button type="button" onClick={alCerrar} aria-label="Cerrar la tarea" className={BOTON}><X className="size-5" aria-hidden /></button>}
      </div>
    </div>
  );
  // La clave por tarea evita que lo escrito o avisado en una salga en la siguiente.
  const contenido = <div key={tarea ?? titulo} className="@container">{cabecera}{completa && <p className="px-4 pt-4 text-sm text-muted-foreground @2xl:px-6">{contexto}</p>}{ficha}</div>;

  return (
    <div ref={raiz} tabIndex={-1} className={cn('min-w-0 outline-none', abierta && vista === 'lado' && 'grid grid-cols-2 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)]')}>
      <div hidden={completa} className="min-w-0">{lista}</div>
      {abierta && (vista === 'lado' || completa) && (
        <section ref={panel} tabIndex={-1} aria-label={titulo} onKeyDown={alTeclear} className={cn('min-w-0 rounded-xl border bg-card outline-none', completa ? 'scroll-mt-16' : 'sticky top-18 max-h-[calc(100dvh-5.5rem)] overflow-y-auto')}>{contenido}</section>
      )}
      {vista === 'ventana' && (
        <Dialog open={abierta} onOpenChange={(si) => !si && alCerrar()}>
          {/* El botón de cerrar del diálogo común se oculta: el de la cabecera mide 44 px. */}
          <DialogContent
            ref={panel}
            aria-describedby={undefined}
            className="block max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-[1120px] overflow-y-auto overscroll-contain bg-card p-0 outline-none min-[900px]:max-h-[90vh] [&>button]:hidden"
            onOpenAutoFocus={(e) => { e.preventDefault(); panel.current?.focus({ preventScroll: true }); }}
            onCloseAutoFocus={(e) => { e.preventDefault(); if (!antes.current.abierta) enfocarFila(); }}
            onEscapeKeyDown={(e) => { if (esCampo(e.target)) { e.preventDefault(); panel.current?.focus({ preventScroll: true }); } }}
            onInteractOutside={(e) => {
              // Pulsar fuera no tira lo escrito. El comentario sí deja cerrar: guarda su borrador.
              const aMedias = [...(panel.current?.querySelectorAll<HTMLTextAreaElement>('textarea:not([data-borrador])') ?? [])].find((x) => x.value.trim());
              if (aMedias) { e.preventDefault(); aMedias.focus(); }
            }}
          >
            <DialogTitle asChild><span className="sr-only">{titulo}</span></DialogTitle>
            {contenido}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
