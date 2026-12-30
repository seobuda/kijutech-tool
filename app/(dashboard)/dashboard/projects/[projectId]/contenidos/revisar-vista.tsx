'use client';

// Mapa de contenidos · vista «Revisar artículos»: qué artículos sobran, cuáles se reescriben y cuáles se dejan porque traen gente. Encargar es
// de dirección y se hace aquí, con la lista delante. Nada se borra solo: sale una tarea.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { Aviso, Caja, Chip, Vacio, boton } from '@/components/ui/piezas';
import { count, pageStats, shortUrl } from '@/lib/seo/inventario/vista';
import type { FilaPagina, QueHacerView } from '@/lib/seo/paginas/paginas';
import { corregirPaginaAction, encargarPaginasAction } from '@/lib/seo/paginas-actions';
import { useAccion } from './usar-accion';

const TOPE = 10;
const A_LA_VISTA = 5;
const NOMBRE = { retirar: ['retirada', 'retiradas'], redirigir: ['redirección', 'redirecciones'] } as const;

export function RevisarVista({ projectId, v, canEdit, isAdmin, base }: { projectId: string; v: QueHacerView; canEdit: boolean; isAdmin: boolean; base: string }) {
  const proyecto = `/dashboard/projects/${projectId}`;
  const { lanzar, pendiente, mensaje } = useAccion();
  const [ultima, setUltima] = useState<Decidida | null>(null);
  const [donde, setDonde] = useState('');
  // Tras deshacer, el foco va al título de su lista; si se había quedado vacía, cuando vuelva a pintarse.
  const [volverA, setVolverA] = useState('');
  useEffect(() => {
    const titulo = volverA && document.getElementById(`rev-${volverA}`);
    if (!titulo) return;
    titulo.focus();
    setVolverA('');
  }, [volverA, v]);
  const decide = (lista: string, f: FilaPagina, d: 'si' | 'no', pos: number) => {
    setDonde(lista);
    lanzar(() => corregirPaginaAction(projectId, f.id, d), () => setUltima({ lista, f, d, pos }));
  };
  const deshace = (u: Decidida) =>
    lanzar(() => corregirPaginaAction(projectId, u.f.id, null), () => {
      setUltima(null);
      setVolverA(u.lista);
    });
  /** Lo que se acaba de decidir en una lista, en su mismo sitio, con «Deshacer». */
  const enLista = (lista: string): EnLista => {
    const u = ultima?.lista === lista && v.corregidas.some((c) => c.id === ultima.f.id) ? ultima : null;
    return { decide: canEdit ? (f, d, pos) => decide(lista, f, d, pos) : null, ocupado: pendiente, hueco: u && { pos: u.pos, banda: <Banda u={u} ocupado={pendiente} deshace={() => deshace(u)} /> }, mensaje: !u && donde === lista ? mensaje : null };
  };
  const nada = !v.retirar.length && !v.redirigir.length && !v.reescribir.length;
  const pasivas = v.visitas.length + v.esperar.length + v.mantener.length;
  if (!v.servicios) return <Vacio titulo="Falta saber qué vende el cliente" accion={canEdit ? <Link href={`${proyecto}/estrategia#contexto`} className={boton('principal')}>Contarlo</Link> : undefined}>{canEdit ? 'Con eso Brain distingue los artículos que ayudan de los que sobran.' : 'Lo cuenta quien lleva el proyecto, en Estrategia.'}</Vacio>;
  return (
    <div className="space-y-4">
      {v.sinMirar > 0 && <Aviso titulo={`${count(v.sinMirar, 'artículo', 'artículos')} sin mirar.`}>Brain los mira al actualizar el mapa.</Aviso>}
      {nada && !(v.sinMirar && !pasivas) && <Vacio titulo={v.sinMirar ? 'De los mirados, no sobra ninguno' : 'No sobra ningún artículo'}>{v.encargadas ? 'Lo que sobraba ya está encargado.' : undefined}</Vacio>}
      {(!nada || pasivas > 0) && <p className="text-sm text-muted-foreground">Clics y posición de los últimos 90 días.</p>}
      <Quitar projectId={projectId} accion="retirar" titulo="Retirar" nota="No tratan de lo que se vende y casi nadie las visita." filas={v.retirar} isAdmin={isAdmin} foco={v.retirar.length > 0} en={enLista('retirar')} />
      <Quitar projectId={projectId} accion="redirigir" titulo="Redirigir" nota="Otra página ya responde a lo mismo." filas={v.redirigir} isAdmin={isAdmin} foco={!v.retirar.length} en={enLista('redirigir')} />
      <Plegada id="reescribir" titulo="Reescribir" filas={v.reescribir} pie={<Link href={`${base}?vista=propuestas`} className={boton('borde')}>Ver en Propuestas</Link>} />
      <Plegada id="visitas" titulo="No venden, pero traen visitas" filas={v.visitas} />
      <Plegada id="esperar" titulo="Aún no se puede saber" filas={v.esperar} en={enLista('esperar')} />
      <Plegada id="mantener" titulo="Se quedan" filas={v.mantener} en={enLista('mantener')} />
      {v.corregidas.length > 0 && (
        <details className="group rounded-xl border bg-card px-5">
          <Resumen>Decidido por el equipo · {v.corregidas.length}</Resumen>
          <ul className="divide-y pb-2">{v.corregidas.map((c) => <Corregida key={c.id} projectId={projectId} c={c} canEdit={canEdit} />)}</ul>
        </details>
      )}
      {v.encargadas > 0 && <p className="text-sm"><Link href={`${proyecto}/tareas`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{count(v.encargadas, 'página ya encargada', 'páginas ya encargadas')}</Link></p>}
    </div>
  );
}

type Decidida = { lista: string; f: FilaPagina; d: 'si' | 'no'; pos: number };
type EnLista = { decide: ((f: FilaPagina, d: 'si' | 'no', pos: number) => void) | null; ocupado: boolean; hueco: { pos: number; banda: React.ReactNode } | null; mensaje: React.ReactNode };

const Banda = ({ u, ocupado, deshace }: { u: Decidida; ocupado: boolean; deshace: () => void }) => (
  <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm">
    <span className="min-w-0 break-words">{u.d === 'si' ? 'Se deja' : 'No interesa'} «{u.f.nombre}».</span>
    {/* El botón que se pulsó ya no está: el foco pasa a este. */}
    <button type="button" autoFocus disabled={ocupado} onClick={deshace} className={boton('borde')}>Deshacer</button>
  </div>
);
const Resumen = ({ id, children }: { id?: string; children: React.ReactNode }) => (
  <summary id={id} className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden"><span>{children}</span><ChevronDown aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground group-open:rotate-180" /></summary>
);
/** Las filas, con lo que se acaba de decidir en el hueco que dejó. */
const conHueco = (filas: React.ReactNode[], hueco: EnLista['hueco']) => (hueco ? [...filas.slice(0, hueco.pos), <li key="hueco" className="py-3">{hueco.banda}</li>, ...filas.slice(hueco.pos)] : filas);

const Cabecera = ({ id, titulo, n, nota }: { id: string; titulo: string; n: number; nota: string }) => (
  <div className="min-w-0"><h2 id={id} tabIndex={-1} className="flex items-center gap-2 text-lg font-semibold">{titulo}<Chip>{n}</Chip></h2><p className="text-sm text-muted-foreground">{nota}</p></div>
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

function Quitar({ projectId, accion, titulo, nota, filas, isAdmin, foco, en }: { projectId: string; accion: 'retirar' | 'redirigir'; titulo: string; nota: string; filas: FilaPagina[]; isAdmin: boolean; foco: boolean; en: EnLista }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [todas, setTodas] = useState(false);
  // Lo que ya no está en la lista (encargado o corregido) deja de contar.
  const elegidas = marcadas.filter((id) => filas.some((f) => f.id === id));
  if (!filas.length) return en.hueco ? <Caja>{en.hueco.banda}</Caja> : mensaje || en.mensaje || null;
  const vistas = todas ? filas : filas.slice(0, A_LA_VISTA);
  const cambia = (id: string) => setMarcadas(elegidas.includes(id) ? elegidas.filter((x) => x !== id) : [...elegidas, id]);
  return (
    <Caja tono={foco ? 'foco' : 'normal'} aria-labelledby={`rev-${accion}`} className="space-y-3">
      <Cabecera id={`rev-${accion}`} titulo={titulo} n={filas.length} nota={nota} />
      <ul className="divide-y border-t">
        {conHueco(vistas.map((f, i) => (
          <li key={f.id} className="flex flex-wrap items-start gap-3 py-3">
            {isAdmin && <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center"><input type="checkbox" checked={elegidas.includes(f.id)} disabled={pendiente || (!elegidas.includes(f.id) && elegidas.length >= TOPE)} onChange={() => cambia(f.id)} className="size-5" /><span className="sr-only">Elegir {f.nombre}</span></label>}
            <Datos f={f} />
            {en.decide && <button type="button" disabled={pendiente || en.ocupado} onClick={() => en.decide!(f, 'si', i)} className={boton('borde')} aria-label={`Dejar ${f.nombre}`}>Dejarla</button>}
          </li>
        )), en.hueco)}
      </ul>
      {filas.length > vistas.length && <button type="button" onClick={() => setTodas(true)} className={boton('borde')}>Ver {filas.length - vistas.length} más</button>}
      {en.mensaje}
      <div className="flex flex-wrap items-center gap-3">
        {isAdmin ? (
          <>
            {/* Siempre en su sitio: si apareciera donde estaba «Elegir», un doble clic encargaría sin querer. */}
            <button type="button" disabled={pendiente || !elegidas.length} onClick={() => lanzar(() => encargarPaginasAction(projectId, accion, elegidas), () => setMarcadas([]))} className={boton('principal')}>{pendiente ? 'Encargando…' : ['Encargar', elegidas.length || '', NOMBRE[accion][(elegidas.length || filas.length) === 1 ? 0 : 1]].filter(Boolean).join(' ')}</button>
            {vistas.length > 1 && <button type="button" disabled={pendiente} onClick={() => setMarcadas(elegidas.length ? [] : vistas.slice(0, TOPE).map((f) => f.id))} className={boton('borde')}>{elegidas.length ? 'Quitar selección' : filas.length > Math.min(TOPE, vistas.length) ? `Elegir ${Math.min(TOPE, vistas.length)}` : 'Elegir todas'}</button>}
            <p className="text-sm text-muted-foreground">Sale una tarea para el equipo. Máximo {TOPE} cada vez.</p>
          </>
        ) : <p className="text-sm text-muted-foreground">Lo encarga dirección.</p>}
        {mensaje}
      </div>
    </Caja>
  );
}

function Plegada({ id, titulo, filas, en, pie }: { id: string; titulo: string; filas: FilaPagina[]; en?: EnLista; pie?: React.ReactNode }) {
  const [todas, setTodas] = useState(false);
  const vistas = todas ? filas : filas.slice(0, A_LA_VISTA);
  if (!filas.length) return en?.hueco ? <Caja>{en.hueco.banda}</Caja> : (en?.mensaje ?? null);
  return (
    <details className="group rounded-xl border bg-card px-5">
      <Resumen id={`rev-${id}`}>{titulo} · {filas.length}</Resumen>
      <div className="space-y-3 pb-4">
        <ul className="divide-y border-t">
          {conHueco(vistas.map((f, i) => (
            <li key={f.id} className="flex flex-wrap items-start gap-3 py-3">
              <Datos f={f} />
              {en?.decide && <button type="button" disabled={en.ocupado} onClick={() => en.decide!(f, 'no', i)} className={boton('borde')} aria-label={`No interesa: ${f.nombre}`}>No interesa</button>}
            </li>
          )), en?.hueco ?? null)}
        </ul>
        {en?.mensaje}
        {filas.length > vistas.length && <button type="button" onClick={() => setTodas(true)} className={boton('borde')}>Ver {filas.length - vistas.length} más</button>}
        {pie}
      </div>
    </details>
  );
}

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
