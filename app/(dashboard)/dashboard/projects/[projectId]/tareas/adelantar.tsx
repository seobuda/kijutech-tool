'use client';

// «Qué hacer» · lo aprobado que viene después: quien ejecuta lo coge antes, de uno en uno o por bloques.
import { useEffect, useRef, useState } from 'react';
import { Caja, Chip, boton } from '@/components/ui/piezas';
import type { UpcomingBet } from '@/lib/seo/estrategia/adelantar';
import { bringForwardAction } from '@/lib/seo/estrategia-actions';
import { Mensaje, useAccion } from '../estrategia/accion';
import { fecha } from '../estrategia/vista';

export function Adelantar({ projectId, bets, canEdit, sinTareas }: { projectId: string; bets: UpcomingBet[]; canEdit: boolean; sinTareas: boolean }) {
  const { pendiente, msg, ir } = useAccion();
  const [bloque, setBloque] = useState<{ lineId: string; ids: string[] } | null>(null);
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => { if (msg) aviso.current?.focus(); }, [msg]);
  const dicho = <div ref={aviso} tabIndex={-1} className={msg ? 'outline-none' : 'hidden'}><Mensaje msg={msg} /></div>;
  // Al coger lo último, el bloque se va pero lo ocurrido se sigue leyendo.
  if (!bets.length) return msg ? <Caja id="siguiente" aria-label="Lo siguiente de la estrategia">{dicho}</Caja> : null;
  const coger = (ids: string[]) => ir(() => bringForwardAction(projectId, ids), () => setBloque(null));
  // Función y no componente: así los botones no se rehacen (ni pierden el foco) en cada pintado.
  const lista = (items: UpcomingBet['items']) => (
      <ul className="divide-y">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
            <span className="min-w-0 flex-1 basis-60"><span className="block font-medium [overflow-wrap:anywhere]">{i.title}</span><span className="text-muted-foreground">Semana del {fecha(i.week)}</span></span>
            {i.preparing ? <Chip tono="info">Guion en curso</Chip> : canEdit && <button type="button" disabled={pendiente} onClick={() => coger([i.id])} aria-label={`Hacer ahora: ${i.title}`} className={boton()}>Hacer ahora</button>}
          </li>
        ))}
      </ul>
    );
  return (
    <Caja id="siguiente" tono={sinTareas ? 'foco' : 'normal'} aria-labelledby="siguiente-t" className="scroll-mt-20 space-y-4">
      <div className="space-y-1">
        <h2 id="siguiente-t" className="text-xl font-bold">{sinTareas ? '¿Sigues con la estrategia?' : 'Lo siguiente de la estrategia'}</h2>
        <p className="text-sm text-muted-foreground">{canEdit ? 'Si te sobra tiempo, coge trabajo antes de su semana.' : 'Aprobado y sin empezar.'}</p>
      </div>
      {dicho}
      {bets.map((b) => {
        // Primero lo que se puede coger: los botones de bloque cogen justo lo que se ve.
        const items = [...b.items].sort((x, y) => Number(x.preparing) - Number(y.preparing));
        const libres = items.filter((i) => !i.preparing).map((i) => i.id);
        const tope = b.content ? 3 : 10;
        return (
          <section key={b.lineId} aria-label={b.title} className="space-y-2 border-t pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-2 font-semibold [overflow-wrap:anywhere]">{b.title} <Chip>{b.items.length}</Chip></h3>
              {canEdit && libres.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {libres.length > 3 && <button type="button" disabled={pendiente} onClick={() => setBloque({ lineId: b.lineId, ids: libres.slice(0, 3) })} aria-label={`Coger los 3 siguientes: ${b.title}`} className={boton('borde')}>Coger los 3 siguientes</button>}
                  {libres.length <= tope && <button type="button" disabled={pendiente} onClick={() => setBloque({ lineId: b.lineId, ids: libres })} aria-label={`Coger los ${libres.length} que quedan: ${b.title}`} className={boton('borde')}>Coger los {libres.length} que quedan</button>}
                </div>
              )}
            </div>
            {bloque?.lineId === b.lineId && (
              <div role="group" aria-label="Confirmar" className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/40 p-3 text-sm">
                <p className="min-w-0 flex-1 basis-60">{b.items.filter((i) => bloque.ids.includes(i.id)).every((i) => i.article) ? (bloque.ids.length === 1 ? 'Brain escribe el artículo y te lo deja para revisar.' : `Brain escribe ${bloque.ids.length} artículos y te los deja para revisar.`) : <>Se {bloque.ids.length === 1 ? 'encarga 1 trabajo' : `encargan ${bloque.ids.length} trabajos`} a la vez en ClickUp.</>}</p>
                <button type="button" autoFocus disabled={pendiente} onClick={() => coger(bloque.ids)} className={boton('principal')}>{pendiente ? 'Un momento…' : bloque.ids.length === 1 ? 'Sí, cogerlo' : 'Sí, cogerlos'}</button>
                <button type="button" disabled={pendiente} onClick={() => setBloque(null)} className={boton('borde')}>Cancelar</button>
              </div>
            )}
            {lista(items.slice(0, 3))}
            {b.items.length > 3 && <details className="text-sm"><summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold focus-visible:outline-2 focus-visible:outline-ring">Ver {b.items.length - 3} más</summary>{lista(items.slice(3))}</details>}
          </section>
        );
      })}
    </Caja>
  );
}
