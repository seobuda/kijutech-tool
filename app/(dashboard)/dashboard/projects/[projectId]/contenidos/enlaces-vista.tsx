'use client';

// Mapa de contenidos · vista «Enlaces»: los que faltan, las páginas aisladas y los textos repetidos.
import { useState } from 'react';
import { Chip, Tabla, TituloSeccion, Vacio, boton } from '@/components/ui/piezas';
import type { ConflictView, LinkView, PageView } from '@/lib/seo/inventario/inventario';
import { count, pageName, pageStats, shortUrl } from '@/lib/seo/inventario/vista';
import { setLinkStatusAction } from '@/lib/seo/inventario-actions';
import { useAccion } from './usar-accion';

const Direccion = ({ p }: { p: PageView }) => (
  <>
    <span className="block font-semibold">{pageName(p)}</span>
    <a href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center break-all text-muted-foreground underline-offset-4 hover:underline">{shortUrl(p.url)}</a>
  </>
);

export function EnlacesVista({ projectId, enlaces, aisladas, conflictos, canEdit, sinRastreo }: { projectId: string; enlaces: LinkView[]; aisladas: PageView[]; conflictos: ConflictView[]; canEdit: boolean; sinRastreo: boolean }) {
  const [tope, setTope] = useState(40);
  const faltan = enlaces.filter((l) => l.status === 'propuesto');
  const cerrados = enlaces.filter((l) => l.status !== 'propuesto');
  if (sinRastreo) return <Vacio titulo="Falta leer la web">Sin un rastreo no se sabe qué página enlaza con cuál.</Vacio>;
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <TituloSeccion nota={faltan.length ? count(faltan.filter((l) => l.kind === 'a_servicio').length, 'hacia una página de servicio', 'hacia páginas de servicio') : undefined}>Enlaces que faltan · {faltan.length}</TituloSeccion>
        {!faltan.length ? (
          <Vacio titulo="No falta ningún enlace entre pilares, satélites y servicios" />
        ) : (
          <Tabla etiqueta="Enlaces que faltan" columnas={[{ texto: 'Desde' }, { texto: 'Hacia' }, { texto: 'Texto del enlace' }, { texto: 'Por qué' }, ...(canEdit ? [{ texto: 'Estado' }] : [])]}>
            {faltan.slice(0, tope).map((l) => (
              <tr key={l.id}>
                <th scope="row" className="font-normal"><Direccion p={l.from} /></th>
                <td><Direccion p={l.to} /></td>
                <td><span className="block">{l.anchor}</span><Copiar enlace={l} /></td>
                <td>{l.priority === 1 && <Chip tono="aviso">Primero</Chip>}<span className="block">{l.reason}</span></td>
                {canEdit && <td><Estado projectId={projectId} l={l} /></td>}
              </tr>
            ))}
          </Tabla>
        )}
        {faltan.length > tope && <button type="button" onClick={() => setTope(tope + 100)} className={boton()}>Ver más enlaces</button>}
      </section>
      <section className="space-y-3">
        <TituloSeccion nota="Solo se llega a ellas por el menú, o ni eso.">Páginas aisladas · {aisladas.length}</TituloSeccion>
        {aisladas.length > 0 && <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{aisladas.slice(0, 30).map((p) => <li key={p.id} className="rounded-lg border px-3 py-2 text-sm"><Direccion p={p} /><span className="block text-muted-foreground">{pageStats(p)}</span></li>)}</ul>}
        {aisladas.length > 30 && <p className="text-sm text-muted-foreground">y {aisladas.length - 30} más</p>}
      </section>
      <section className="space-y-3">
        <TituloSeccion nota="Usa un texto distinto para cada destino.">Mismo texto, destinos distintos · {conflictos.length}</TituloSeccion>
        {conflictos.length > 0 && (
          <ul className="divide-y rounded-xl border px-4">
            {conflictos.map((c) => <li key={c.anchor} className="py-3 text-sm"><strong className="break-words">«{c.anchor}»</strong><ul className="mt-1 text-muted-foreground">{c.targets.slice(0, 6).map((t) => <li key={t.url} className="break-all">{shortUrl(t.url)} · {count(t.from, 'página', 'páginas')}</li>)}</ul></li>)}
          </ul>
        )}
      </section>
      {cerrados.length > 0 && (
        <details className="rounded-xl border bg-card px-5">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Hechos y descartados · {cerrados.length}</summary>
          <ul className="divide-y pb-2">
            {cerrados.slice(0, 100).map((l) => <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span className="min-w-0 break-all"><Chip tono={l.status === 'hecho' ? 'bien' : 'neutro'}>{l.status === 'hecho' ? 'Hecho' : 'Descartado'}</Chip> {shortUrl(l.from.url)} hacia {shortUrl(l.to.url)}</span>{canEdit && <Volver projectId={projectId} id={l.id} />}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function Copiar({ enlace }: { enlace: LinkView }) {
  const [estado, setEstado] = useState<'copiado' | 'fallo' | null>(null);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(enlace.anchor);
      setEstado('copiado');
    } catch {
      setEstado('fallo');
    }
    setTimeout(() => setEstado(null), 2500);
  };
  return (
    <button type="button" onClick={copiar} aria-label={`Copiar el texto «${enlace.anchor}»`} className={boton('borde', 'mt-1')}>
      <span aria-live="polite">{estado === 'copiado' ? 'Copiado' : estado === 'fallo' ? 'Selecciónalo a mano' : 'Copiar'}</span>
    </button>
  );
}
function Estado({ projectId, l }: { projectId: string; l: LinkView }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={pendiente} onClick={() => lanzar(() => setLinkStatusAction(projectId, l.id, 'hecho'))} className={boton()}>Hecho</button>
      <button type="button" disabled={pendiente} onClick={() => lanzar(() => setLinkStatusAction(projectId, l.id, 'descartado'))} className={boton('borde')}>Descartar</button>
      {mensaje}
    </div>
  );
}
function Volver({ projectId, id }: { projectId: string; id: string }) {
  const { lanzar, pendiente, mensaje } = useAccion();
  return <span className="flex items-center gap-2">{mensaje}<button type="button" disabled={pendiente} onClick={() => lanzar(() => setLinkStatusAction(projectId, id, 'propuesto'))} className={boton('borde')}>Volver a proponerlo</button></span>;
}
