'use client';

// «Qué hacer» · lo aprobado que viene después: quien ejecuta lo coge antes, de uno en uno o por bloques.
import { Caja, Chip, boton } from '@/components/ui/piezas';
import type { UpcomingBet } from '@/lib/seo/estrategia/adelantar';
import { bringForwardAction } from '@/lib/seo/estrategia-actions';
import { Mensaje, useAccion } from '../estrategia/accion';
import { fecha } from '../estrategia/vista';

export function Adelantar({ projectId, bets, canEdit, sinTareas }: { projectId: string; bets: UpcomingBet[]; canEdit: boolean; sinTareas: boolean }) {
  const { pendiente, msg, ir } = useAccion();
  if (!bets.length) return null;
  const coger = (ids: string[]) => ir(() => bringForwardAction(projectId, ids));
  // Función y no componente: así los botones no se rehacen (ni pierden el foco) en cada pintado.
  const lista = (items: UpcomingBet['items']) => (
      <ul className="divide-y">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
            <span className="min-w-0 flex-1 basis-60"><span className="block font-medium [overflow-wrap:anywhere]">{i.title}</span><span className="text-muted-foreground">Semana del {fecha(i.week)}</span></span>
            {i.preparing ? <Chip tono="info">Brain prepara el guion</Chip> : canEdit && <button type="button" disabled={pendiente} onClick={() => coger([i.id])} aria-label={`Hacer ahora: ${i.title}`} className={boton()}>Hacer ahora</button>}
          </li>
        ))}
      </ul>
    );
  return (
    <Caja id="siguiente" tono={sinTareas ? 'foco' : 'normal'} aria-labelledby="siguiente-t" className="scroll-mt-20 space-y-4">
      <div className="space-y-1">
        <h2 id="siguiente-t" className="text-lg font-semibold">{sinTareas ? '¿Sigues con la estrategia?' : 'Lo siguiente de la estrategia'}</h2>
        <p className="text-sm text-muted-foreground">{canEdit ? 'Si te sobra tiempo, coge trabajo antes de su semana.' : 'Aprobado y sin empezar.'}</p>
      </div>
      <Mensaje msg={msg} />
      {bets.map((b) => {
        const libres = b.items.filter((i) => !i.preparing).map((i) => i.id);
        const tope = b.content ? 3 : 10;
        return (
          <section key={b.lineId} aria-label={b.title} className="space-y-2 border-t pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-2 font-semibold [overflow-wrap:anywhere]">{b.title} <Chip>{b.items.length}</Chip></h3>
              {canEdit && libres.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {libres.length > 3 && <button type="button" disabled={pendiente} onClick={() => coger(libres.slice(0, 3))} aria-label={`Hacer ahora los 3 siguientes de ${b.title}`} className={boton('borde')}>Los 3 siguientes</button>}
                  {libres.length <= tope && <button type="button" disabled={pendiente} onClick={() => coger(libres)} aria-label={`Hacer ahora los ${libres.length} de ${b.title}`} className={boton('borde')}>Los {libres.length} que quedan</button>}
                </div>
              )}
            </div>
            {lista(b.items.slice(0, 3))}
            {b.items.length > 3 && <details className="text-sm"><summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold focus-visible:outline-2 focus-visible:outline-ring">Ver {b.items.length - 3} más</summary>{lista(b.items.slice(3))}</details>}
          </section>
        );
      })}
    </Caja>
  );
}
