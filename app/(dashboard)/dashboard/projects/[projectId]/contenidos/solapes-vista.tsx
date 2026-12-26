'use client';

// Mapa de contenidos · vista «Se pisan»: las dos páginas, las señales y la decisión.
import { useState } from 'react';
import { Caja, Chip, Vacio, boton } from '@/components/ui/piezas';
import type { OverlapView, PageView } from '@/lib/seo/inventario/inventario';
import { count, pageName, pageStats, ROLE_LABEL, shortUrl } from '@/lib/seo/inventario/vista';
import { decideOverlapAction } from '@/lib/seo/inventario-actions';
import { useAccion } from './usar-accion';

const TOPE = 5;
const PROPUESTA = ' · propuesta';
const DECIDIDO: Record<string, string> = { unir: 'Unir y redirigir', diferenciar: 'Diferenciarlas', dejar: 'Dejarlas así' };

export function SolapesVista({ projectId, solapes, canEdit, sinBusquedas }: { projectId: string; solapes: OverlapView[]; canEdit: boolean; sinBusquedas: boolean }) {
  const abiertos = solapes.filter((o) => o.status === 'abierto');
  const [todos, setTodos] = useState(false);
  const vistos = todos ? abiertos : abiertos.slice(0, TOPE);
  const decididos = solapes.filter((o) => o.status === 'decidido');
  return (
    <div className="space-y-4">
      {!abiertos.length && <Vacio titulo={sinBusquedas ? 'Sin Search Console solo se compara el texto' : 'Ninguna página se pisa con otra'}>{sinBusquedas ? 'No hay páginas con un texto demasiado parecido.' : undefined}</Vacio>}
      {vistos.map((o, i) => <Solape key={o.id} projectId={projectId} o={o} canEdit={canEdit} primero={i === 0} />)}
      {abiertos.length > vistos.length && <button type="button" onClick={() => setTodos(true)} className={boton()}>Ver {abiertos.length - vistos.length} más</button>}
      {decididos.length > 0 && (
        <details className="rounded-xl border bg-card px-5">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Ya decididas · {decididos.length}</summary>
          <ul className="divide-y pb-2">{decididos.map((o) => <Decidido key={o.id} projectId={projectId} o={o} canEdit={canEdit} />)}</ul>
        </details>
      )}
    </div>
  );
}

function Pagina({ p, titulo }: { p: PageView; titulo: string | null }) {
  return (
    <div className="min-w-0 rounded-lg bg-muted p-4 text-sm">
      {titulo && <p className="text-xs font-semibold text-muted-foreground">{titulo}</p>}
      <h3 className="text-base font-semibold break-words">{pageName(p)}</h3>
      <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center break-all text-muted-foreground underline underline-offset-4">{shortUrl(p.url)}</a>
      <ul className="list-disc space-y-0.5 pl-5">
        <li>{ROLE_LABEL[p.role]}</li>
        <li>{pageStats(p)}</li>
        {p.inlinks !== null && <li>{count(p.inlinks, 'página la enlaza', 'páginas la enlazan')}</li>}
        {p.words !== null && <li>{count(p.words, 'palabra', 'palabras')}</li>}
      </ul>
    </div>
  );
}

function Solape({ projectId, o, canEdit, primero }: { projectId: string; o: OverlapView; canEdit: boolean; primero: boolean }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  const s = o.signals;
  const n = s.queries?.length ?? 0;
  const unir = o.suggestion === 'unir' && o.mergeable;
  const decidir = (d: 'unir' | 'diferenciar' | 'dejar') => () => lanzar(() => decideOverlapAction(projectId, o.id, d));
  return (
    <Caja tono={primero && unir ? 'foco' : 'normal'} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Chip tono={n ? 'mal' : 'aviso'}>{n ? 'Confirmado en Google' : 'Solo por el texto'}</Chip>
        <h2 className="text-lg font-semibold break-words">{n ? `«${s.queries![0]}»` : `${pageName(o.keep)} y ${pageName(o.drop)}`}</h2>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground tabular-nums">
        {n > 0 && <li>{n >= 20 ? '20 o más búsquedas compartidas' : count(n, 'búsqueda compartida', 'búsquedas compartidas')}</li>}
        {(s.sharedImpressions ?? 0) > 0 && <li>{count(s.sharedImpressions!, 'impresión en ellas', 'impresiones en ellas')}</li>}
        {s.titleSim != null && <li>Títulos parecidos al {s.titleSim} %</li>}
        {s.bodySim != null && <li>Texto parecido al {s.bodySim} %</li>}
        {(s.switches ?? 0) > 0 && <li>Se turnan en Google {count(s.switches!, 'vez', 'veces')}</li>}
      </ul>
      <div className="grid gap-3 md:grid-cols-2"><Pagina p={o.keep} titulo={unir ? 'Se queda' : null} /><Pagina p={o.drop} titulo={unir ? 'Se redirige' : null} /></div>
      {n > 1 && <details className="text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-medium">Ver las búsquedas</summary><ul className="list-disc pl-5 text-muted-foreground">{s.queries!.map((q) => <li key={q}>{q}</li>)}</ul></details>}
      <div className="flex flex-wrap items-center gap-2">
        {!canEdit && <p className="basis-full text-sm">Brain propone: {(DECIDIDO[o.suggestion] ?? 'Diferenciarlas').toLowerCase()}.</p>}
        {canEdit && (
          <>
            {o.mergeable && <button type="button" disabled={pendiente} onClick={decidir('unir')} className={boton(unir ? 'principal' : 'secundario')}>Unir y redirigir{unir && PROPUESTA}</button>}
            <button type="button" disabled={pendiente} onClick={decidir('diferenciar')} className={boton(o.suggestion === 'diferenciar' ? 'principal' : 'secundario')}>Diferenciarlas{o.suggestion === 'diferenciar' && PROPUESTA}</button>
            <button type="button" disabled={pendiente} onClick={decidir('dejar')} className={boton(o.suggestion === 'dejar' ? 'principal' : 'secundario')}>Dejarlas así{o.suggestion === 'dejar' && PROPUESTA}</button>
          </>
        )}
        {mensaje}
      </div>
    </Caja>
  );
}

function Decidido({ projectId, o, canEdit }: { projectId: string; o: OverlapView; canEdit: boolean }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
      <span className="min-w-0 break-words"><strong>{DECIDIDO[o.decision ?? ''] ?? 'Decidido'}</strong>: {shortUrl(o.keep.url)} y {shortUrl(o.drop.url)}{o.decidedBy && <span className="text-muted-foreground"> · {o.decidedBy}</span>}</span>
      {canEdit && <button type="button" disabled={pendiente} onClick={() => lanzar(() => decideOverlapAction(projectId, o.id, null))} className={boton('borde')}>Deshacer</button>}
      {mensaje}
    </li>
  );
}
