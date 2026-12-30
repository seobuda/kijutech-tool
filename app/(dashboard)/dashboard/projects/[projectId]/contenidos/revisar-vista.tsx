'use client';

// Mapa de contenidos · vista «Revisar artículos»: qué artículos sobran, cuáles se reescriben y cuáles se dejan porque traen gente. Encargar es
// de dirección y se hace aquí, con la lista delante. Nada se borra solo: sale una tarea.
import { useState } from 'react';
import Link from 'next/link';
import { Aviso, Caja, Chip, Vacio, boton } from '@/components/ui/piezas';
import { count, pageStats, shortUrl } from '@/lib/seo/inventario/vista';
import type { FilaPagina, QueHacerView } from '@/lib/seo/paginas/paginas';
import { corregirPaginaAction, encargarPaginasAction } from '@/lib/seo/paginas-actions';
import { useAccion } from './usar-accion';

const TOPE = 10;
const A_LA_VISTA = 5;

export function RevisarVista({ projectId, v, canEdit, isAdmin, base }: { projectId: string; v: QueHacerView; canEdit: boolean; isAdmin: boolean; base: string }) {
  const proyecto = `/dashboard/projects/${projectId}`;
  const { lanzar, pendiente, mensaje } = useAccion();
  const [dejada, setDejada] = useState<FilaPagina | null>(null);
  const dejar = (f: FilaPagina) => lanzar(() => corregirPaginaAction(projectId, f.id, 'si'), () => setDejada(f));
  const nada = !v.retirar.length && !v.redirigir.length && !v.reescribir.length;
  const pasivas = v.visitas.length + v.esperar.length + v.mantener.length;
  if (!v.servicios) return <Vacio titulo="Falta saber qué vende el cliente" accion={<Link href={`${proyecto}/estrategia#contexto`} className={boton('principal')}>Contarlo</Link>}>Con eso Brain distingue los artículos que ayudan de los que sobran.</Vacio>;
  return (
    <div className="space-y-4">
      {dejada && v.corregidas.some((c) => c.id === dejada.id) ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-5 py-2 text-sm">
          <span className="min-w-0 break-words">Se deja «{dejada.nombre}».</span>
          <button type="button" disabled={pendiente} onClick={() => lanzar(() => corregirPaginaAction(projectId, dejada.id, null), () => setDejada(null))} className={boton('borde')}>Deshacer</button>
        </div>
      ) : mensaje}
      {v.sinMirar > 0 && <Aviso titulo={`${count(v.sinMirar, 'artículo', 'artículos')} sin mirar.`}>Brain los mira al actualizar el mapa.</Aviso>}
      {nada && !(v.sinMirar && !pasivas) && <Vacio titulo="No sobra ningún artículo">{v.encargadas ? 'Lo que sobraba ya está encargado.' : undefined}</Vacio>}
      <Quitar projectId={projectId} accion="retirar" titulo="Retirar" nota="No tratan de lo que se vende y casi nadie las visita." filas={v.retirar} isAdmin={isAdmin} foco={v.retirar.length > 0} dejar={canEdit ? dejar : null} ocupado={pendiente} />
      <Quitar projectId={projectId} accion="redirigir" titulo="Redirigir" nota="Otra página ya responde a lo mismo." filas={v.redirigir} isAdmin={isAdmin} foco={!v.retirar.length} dejar={canEdit ? dejar : null} ocupado={pendiente} />
      {v.reescribir.length > 0 && (
        <Caja aria-labelledby="rev-reescribir"><Cabecera id="rev-reescribir" titulo="Reescribir" n={v.reescribir.length} nota="Tratan de lo que se vende, pero salen lejos en Google." accion={<Link href={`${base}?vista=propuestas`} className={boton('borde')}>Ver en Propuestas</Link>} /></Caja>
      )}
      <Plegada titulo="No venden, pero traen visitas" filas={v.visitas} />
      <Plegada titulo="Aún no se puede saber" filas={v.esperar} />
      <Plegada titulo="Se quedan" filas={v.mantener} projectId={canEdit ? projectId : undefined} />
      {v.corregidas.length > 0 && (
        <details className="rounded-xl border bg-card px-5">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Decidido por el equipo · {v.corregidas.length}</summary>
          <ul className="divide-y pb-2">{v.corregidas.map((c) => <Corregida key={c.id} projectId={projectId} c={c} canEdit={canEdit} />)}</ul>
        </details>
      )}
      {v.encargadas > 0 && <p className="text-sm"><Link href={`${proyecto}/tareas`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{count(v.encargadas, 'página ya encargada', 'páginas ya encargadas')}</Link></p>}
    </div>
  );
}

const Cabecera = ({ id, titulo, n, nota, accion }: { id: string; titulo: string; n: number; nota: string; accion?: React.ReactNode }) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="min-w-0"><h2 id={id} className="flex items-center gap-2 text-lg font-semibold">{titulo}<Chip>{n}</Chip></h2><p className="text-sm text-muted-foreground">{nota}</p></div>
    {accion}
  </div>
);

function Datos({ f }: { f: FilaPagina }) {
  return (
    <div className="min-w-0 grow basis-64 text-sm">
      <p className="font-semibold break-words">{f.nombre}</p>
      <a href={f.url} target="_blank" rel="noopener noreferrer" className="inline-block py-1 break-all text-muted-foreground underline underline-offset-4">{shortUrl(f.url)}</a>
      {f.destino && <p className="break-words">Va a <a href={f.destino.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">{f.destino.nombre}</a></p>}
      <p className="break-words">{f.motivo}</p>
      <p className="text-muted-foreground tabular-nums">{pageStats(f)}</p>
    </div>
  );
}

function Quitar({ projectId, accion, titulo, nota, filas, isAdmin, foco, dejar, ocupado }: { projectId: string; accion: 'retirar' | 'redirigir'; titulo: string; nota: string; filas: FilaPagina[]; isAdmin: boolean; foco: boolean; dejar: ((f: FilaPagina) => void) | null; ocupado: boolean }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [todas, setTodas] = useState(false);
  // Lo que ya no está en la lista (encargado o corregido) deja de contar.
  const elegidas = marcadas.filter((id) => filas.some((f) => f.id === id));
  if (!filas.length) return mensaje || null;
  const vistas = todas ? filas : filas.slice(0, A_LA_VISTA);
  const cambia = (id: string) => setMarcadas(elegidas.includes(id) ? elegidas.filter((x) => x !== id) : [...elegidas, id]);
  return (
    <Caja tono={foco ? 'foco' : 'normal'} aria-labelledby={`rev-${accion}`} className="space-y-3">
      <Cabecera id={`rev-${accion}`} titulo={titulo} n={filas.length} nota={nota} />
      <ul className="divide-y border-t">
        {vistas.map((f) => (
          <li key={f.id} className="flex flex-wrap items-start gap-3 py-3">
            {isAdmin && <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" checked={elegidas.includes(f.id)} disabled={pendiente || (!elegidas.includes(f.id) && elegidas.length >= TOPE)} onChange={() => cambia(f.id)} className="size-5" /><span className="sr-only">Elegir {f.nombre}</span></label>}
            <Datos f={f} />
            {dejar && <button type="button" disabled={pendiente || ocupado} onClick={() => dejar(f)} className={boton('borde')} aria-label={`Dejar ${f.nombre}`}>Dejarla</button>}
          </li>
        ))}
      </ul>
      {filas.length > vistas.length && <button type="button" onClick={() => setTodas(true)} className={boton('borde')}>Ver {filas.length - vistas.length} más</button>}
      <div className="flex flex-wrap items-center gap-3">
        {isAdmin ? (
          <>
            {elegidas.length === 0 && <button type="button" onClick={() => setMarcadas(vistas.slice(0, TOPE).map((f) => f.id))} className={boton()}>{vistas.length > 1 ? `Elegir ${filas.length > TOPE || vistas.length < filas.length ? `las ${Math.min(TOPE, vistas.length)} primeras` : 'todas'}` : 'Elegirla'}</button>}
            {elegidas.length > 0 && <button type="button" disabled={pendiente} onClick={() => lanzar(() => encargarPaginasAction(projectId, accion, elegidas), () => setMarcadas([]))} className={boton('principal')}>{pendiente ? 'Encargando…' : `Encargar ${accion} ${elegidas.length}`}</button>}
            <p className="text-sm text-muted-foreground">Sale una tarea para el equipo. Máximo {TOPE} cada vez.</p>
          </>
        ) : <p className="text-sm text-muted-foreground">Lo encarga dirección.</p>}
        {mensaje}
      </div>
    </Caja>
  );
}

function Lista({ filas, projectId }: { filas: FilaPagina[]; projectId?: string }) {
  const [todas, setTodas] = useState(false);
  const vistas = todas ? filas : filas.slice(0, A_LA_VISTA);
  return (
    <>
      <ul className="divide-y border-t">{vistas.map((f) => <Fila key={f.id} f={f} projectId={projectId} />)}</ul>
      {filas.length > vistas.length && <button type="button" onClick={() => setTodas(true)} className={boton('borde')}>Ver {filas.length - vistas.length} más</button>}
    </>
  );
}
function Fila({ f, projectId }: { f: FilaPagina; projectId?: string }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  return (
    <li className="flex flex-wrap items-start gap-3 py-3">
      <Datos f={f} />
      {projectId && <button type="button" disabled={pendiente} onClick={() => lanzar(() => corregirPaginaAction(projectId, f.id, 'no'))} className={boton('borde')} aria-label={`No interesa: ${f.nombre}`}>No interesa</button>}
      {mensaje}
    </li>
  );
}
const Plegada = ({ titulo, filas, projectId }: { titulo: string; filas: FilaPagina[]; projectId?: string }) =>
  filas.length > 0 && (
    <details className="rounded-xl border bg-card px-5">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">{titulo} · {filas.length}</summary>
      <div className="space-y-3 pb-4"><Lista filas={filas} projectId={projectId} /></div>
    </details>
  );

function Corregida({ projectId, c, canEdit }: { projectId: string; c: QueHacerView['corregidas'][number]; canEdit: boolean }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      <span className="min-w-0 break-words"><strong>{c.d === 'si' ? 'Se deja' : 'No interesa'}</strong>: {c.nombre}<span className="text-muted-foreground"> · {c.by}</span></span>
      {canEdit && <button type="button" disabled={pendiente} onClick={() => lanzar(() => corregirPaginaAction(projectId, c.id, null))} className={boton('borde')}>Deshacer</button>}
      {mensaje}
    </li>
  );
}
