'use client';

// Tareas · la lista: grupos por estado. Toda la fila abre la ficha y el círculo la marca sin abrirla (ESPECIFICACION-TAREAS §§1 y 6).
import { useEffect, useOptimistic, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ChevronRight, LoaderCircle, X } from 'lucide-react';
import { boton, Chip, Vacio } from '@/components/ui/piezas';
import { cn } from '@/lib/utils';
import { AvisoAccion, useAccionTarea } from './accion';
import { duracion, formatoFecha, opcionesMinutos, paraTerminar } from './formato';
import { BarraAvance, Prioridad, TipoIcono } from './iconos';
import type { FilaTarea, GrupoTareas, RespuestaTarea } from './tipos';

export { formatoFecha } from './formato';

type Accion = (id: string) => Promise<RespuestaTarea>;
type Props = { grupos: GrupoTareas[]; conQuien?: boolean; sinCliente?: boolean; /** Todo está terminado: el avance no dice nada. */ sinAvance?: boolean; /** La página ya pone el título de la sección. */ sinTitulo?: boolean; puedeMarcar: boolean; abierta?: string | null; marcar: Accion; deshacer: Accion; tiempo: (id: string, minutos: number) => Promise<RespuestaTarea>; vacio?: ReactNode };

const NADIE: ReadonlySet<string> = new Set();
const TONO = { neutro: 'bg-secondary text-foreground', aviso: 'bg-warning-soft text-warning-strong', bien: 'bg-success-soft text-success' };
// En estrecho: círculo, título y avance. Con sitio, todas las columnas (--columnas).
const REJILLA = 'grid items-center gap-x-2 pr-3 @5xl:grid-cols-(--columnas)';
const estrecha = (sinAvance?: boolean) => (sinAvance ? 'grid-cols-[2.75rem_minmax(0,1fr)]' : 'grid-cols-[2.75rem_minmax(0,1fr)_5.5rem]');
const ANCHA = 'relative hidden min-w-0 @5xl:block';

export function ListaTareas({ grupos, conQuien, sinCliente, sinAvance, sinTitulo, puedeMarcar, abierta, marcar, deshacer, tiempo, vacio }: Props) {
  const router = useRouter();
  const marca = useAccionTarea();
  const respuesta = useAccionTarea();
  const [marcadas, marcarYa] = useOptimistic(NADIE, (s: ReadonlySet<string>, id: string) => new Set([...s, id]));
  const [ultima, setUltima] = useState<{ fila: FilaTarea; preguntar: boolean } | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const visibles = grupos.filter((g) => g.filas.length > 0);
  const columnas = ['2.75rem', 'minmax(0,1fr)', !sinCliente && '7.5rem', '9rem', conQuien && '5.5rem', '5.5rem', '5.5rem', !sinAvance && '7rem'].filter(Boolean).join(' ');

  // Al cambiar de grupo, la fila se lleva el foco del círculo: lo recoge el aviso.
  useEffect(() => {
    if (ultima && document.activeElement === document.body) caja.current?.focus({ preventScroll: true });
  }, [grupos, ultima]);

  const alMarcar = (f: FilaTarea) =>
    marca.enviar(
      () => {
        marcarYa(f.id);
        return marcar(f.id);
      },
      () => {
        respuesta.setAviso(null);
        setUltima({ fila: f, preguntar: true });
      },
      (r) => {
        setUltima(null);
        respuesta.setAviso(null);
        if (!r?.faltanPuntos) return;
        // La ficha dice qué puntos faltan y deja terminarla.
        marca.setAviso(null);
        router.push(paraTerminar(f.href, Date.now()), { scroll: false });
      }
    );
  const alDeshacer = (id: string) => respuesta.enviar(() => deshacer(id), () => setUltima((u) => (u?.fila.id === id ? null : u)));
  const alTiempo = (id: string, m: number) => respuesta.enviar(() => tiempo(id, m), () => setUltima((u) => (u?.fila.id === id ? { ...u, preguntar: false } : u)));
  const cerrar = () => {
    setUltima(null);
    marca.setAviso(null);
    respuesta.setAviso(null);
  };
  const aviso = respuesta.aviso ?? marca.aviso;
  const lento = marca.lento || respuesta.lento;

  return (
    <div className="@container min-w-0" style={{ '--columnas': columnas } as CSSProperties}>
      <div aria-live="polite" className="sticky top-16 z-20">
        {(ultima || aviso || lento) && (
          <div ref={caja} tabIndex={-1} className={cn('mb-4 flex items-start gap-2 rounded-xl border bg-card py-2 pr-2 pl-4 shadow-md outline-none', aviso && !aviso.ok ? 'border-destructive' : ultima && 'border-success')}>
            <div className="min-w-0 flex-1 space-y-2 py-2.5">
              {ultima && <p className="text-sm font-semibold [overflow-wrap:anywhere]">{ultima.fila.titulo}</p>}
              <AvisoAccion aviso={aviso} lento={lento} />
              {ultima && (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={respuesta.pendiente} onClick={() => alDeshacer(ultima.fila.id)} className={boton('borde')}>{respuesta.pendiente ? 'Guardando…' : 'Deshacer'}</button>
                  {ultima.preguntar && (
                    <fieldset disabled={respuesta.pendiente} className="flex flex-wrap items-center gap-2">
                      <legend className="float-left mr-1 text-sm">¿Cuánto has tardado?</legend>
                      {opcionesMinutos(ultima.fila.minutos).map((m, i) => (
                        <button key={m} type="button" onClick={() => alTiempo(ultima.fila.id, m)} className={boton()}>{duracion(m)}{i === 0 && ', lo previsto'}</button>
                      ))}
                    </fieldset>
                  )}
                </div>
              )}
            </div>
            {(ultima || aviso) && <button type="button" onClick={cerrar} aria-label="Cerrar el aviso" className={boton('borde', 'w-11 shrink-0 border-transparent px-0')}><X className="size-4" aria-hidden /></button>}
          </div>
        )}
      </div>
      {visibles.length === 0 ? (vacio ?? <Vacio titulo="No hay tareas" />) : (
        <div className="space-y-6">
          {visibles.map((g, i) => {
            const cabeza = (
              <>
                <h2 className={cn('rounded-md px-2 py-0.5 text-sm font-semibold', TONO[g.tono])}>{g.titulo}</h2>
                <span className="text-sm text-muted-foreground tabular-nums">{g.filas.length}<span className="sr-only">{g.filas.length === 1 ? ' tarea' : ' tareas'}</span></span>
                {g.nota && <span className="min-w-0 text-sm text-muted-foreground">{g.nota}</span>}
              </>
            );
            const filas = (
              <div className="rounded-xl border bg-card">
                {/* Los nombres de las columnas, una vez: en cada fila van para el lector de pantalla. */}
                {i === 0 && <div aria-hidden className={cn(REJILLA, estrecha(sinAvance), 'min-h-10 border-b text-xs font-medium text-muted-foreground')}>
                  <span />
                  <span>Tarea</span>
                  {!sinCliente && <span className={ANCHA}>Cliente</span>}
                  <span className={ANCHA}>Tipo</span>
                  {conQuien && <span className={ANCHA}>Quién</span>}
                  <span className={ANCHA}>Fecha</span>
                  <span className={ANCHA}>Prioridad</span>
                  {!sinAvance && <span className="text-right">Avance</span>}
                </div>}
                <ul role="list" aria-label={g.titulo} className="divide-y">
                  {g.filas.map((f) => <Fila key={f.id} f={f} conQuien={conQuien} sinCliente={sinCliente} sinAvance={sinAvance} puedeMarcar={puedeMarcar} abierta={abierta === f.id} marcada={f.lista || marcadas.has(f.id)} alMarcar={alMarcar} />)}
                </ul>
              </div>
            );
            return g.plegado ? (
              <details key={g.clave} className="group">
                <summary className="flex min-h-11 w-fit max-w-full cursor-pointer list-none flex-wrap items-center gap-2 rounded-lg pr-2 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
                  {cabeza}
                </summary>
                <div className="mt-2">{filas}</div>
              </details>
            ) : (
              <section key={g.clave} aria-label={g.titulo} className="space-y-2">
                {!sinTitulo && <div className="flex flex-wrap items-center gap-2">{cabeza}</div>}
                {filas}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Fila({ f, conQuien, sinCliente, sinAvance, puedeMarcar, abierta, marcada, alMarcar }: { f: FilaTarea; conQuien?: boolean; sinCliente?: boolean; sinAvance?: boolean; puedeMarcar: boolean; abierta: boolean; marcada: boolean; alMarcar: (f: FilaTarea) => void }) {
  const circulo = (
    <span aria-hidden className={cn('grid size-5 place-items-center rounded-full border-2', marcada ? 'border-success bg-success text-card' : 'border-current')}>
      {marcada && <Check className="size-3" strokeWidth={4} />}
    </span>
  );
  const dato = (etiqueta: string) => <span className="sr-only">{etiqueta}: </span>;
  return (
    <li data-tarea={f.id} className={cn(REJILLA, estrecha(sinAvance), 'relative min-h-13 py-1 text-sm hover:bg-secondary/60', abierta && 'bg-secondary shadow-[inset_3px_0_0_var(--brand)]')}>
      {puedeMarcar && !f.lista ? (
        <button type="button" aria-pressed={marcada} aria-disabled={marcada || undefined} aria-label={`Marcar como hecha: ${f.titulo}`} onClick={() => !marcada && alMarcar(f)} className="relative z-10 grid size-11 cursor-pointer place-items-center rounded-full text-muted-foreground hover:text-success focus-visible:outline-2 focus-visible:outline-ring aria-disabled:cursor-default">
          {circulo}
        </button>
      ) : (
        // Donde no se puede marcar, el círculo vacío no se enseña: parecería un botón.
        <span className="grid size-11 place-items-center text-muted-foreground">{f.lista ? circulo : <span aria-hidden className="size-1.5 rounded-full bg-current" />}</span>
      )}
      <div className="min-w-0 py-1.5">
        {/* El enlace cubre la fila entera; el círculo queda por encima. */}
        <Link href={f.href} scroll={false} aria-current={abierta ? 'true' : undefined} className="font-medium [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-lg focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring">
          {f.lista && <span className="sr-only">Lista: </span>}
          {f.titulo}
          <Cargando />
        </Link>
        {f.estado && <div className="mt-1"><Chip tono={f.estado.tono}>{f.estado.texto}</Chip></div>}
        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground @5xl:hidden">
          <TipoIcono tipo={f.tipo} />
          {f.prioridad === 1 && !f.lista && <Prioridad n={1} />}
          <span className="[overflow-wrap:anywhere]">
            {[!sinCliente && f.cliente, conQuien && (f.quien ?? 'Sin asignar')].filter(Boolean).map((x) => `${x} · `).join('')}
            <span className={cn(f.vencida && 'font-medium text-destructive')}>{formatoFecha(f.fecha)}{f.vencida && ', vencida'}</span>
          </span>
        </p>
      </div>
      {!sinCliente && <span className={cn(ANCHA, '[overflow-wrap:anywhere]')}>{dato('Cliente')}{f.cliente}</span>}
      <span className={ANCHA}>{dato('Tipo')}<TipoIcono tipo={f.tipo} /></span>
      {conQuien && <span className={cn(ANCHA, '[overflow-wrap:anywhere]', !f.quien && 'text-muted-foreground')}>{dato('Quién')}{f.quien ?? 'Sin asignar'}</span>}
      <span className={cn(ANCHA, 'tabular-nums', !f.fecha && 'text-muted-foreground', f.vencida && 'font-medium text-destructive')}>{dato('Fecha')}{formatoFecha(f.fecha)}{f.vencida && <span className="block text-xs">Vencida</span>}</span>
      <span className={ANCHA}>{dato('Prioridad')}<Prioridad n={f.prioridad} /></span>
      {!sinAvance && <BarraAvance avance={f.avance} />}
    </li>
  );
}

function Cargando() {
  const { pending } = useLinkStatus();
  return pending ? <LoaderCircle role="img" aria-label="Abriendo" className="ml-1.5 inline size-4 animate-spin text-muted-foreground" /> : null;
}
