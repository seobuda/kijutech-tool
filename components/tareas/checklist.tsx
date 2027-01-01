'use client';

// Tareas · checklist: cada punto es una acción que se entrega. Se marca al instante y vuelve atrás si no se guarda.
import { startTransition, useId, useOptimistic } from 'react';
import { TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AvisoAccion, useAccionTarea } from './accion';
import { Direccion } from './direccion';
import { BarraAvance } from './iconos';
import type { Avance, PuntoTarea, RespuestaTarea } from './tipos';

export { Copiar } from './copiar';

export function Checklist({ puntos, avance, puedeMarcar, marcar }: { puntos: PuntoTarea[]; avance: Avance; puedeMarcar: boolean; marcar: (clave: string, hecho: boolean) => Promise<RespuestaTarea> }) {
  const id = useId();
  const { lento, aviso, enviar } = useAccionTarea();
  const [vistos, ponerYa] = useOptimistic(puntos, (ps, c: { clave: string; hecho: boolean }) => ps.map((p) => (p.clave === c.clave ? { ...p, hecho: c.hecho } : p)));
  if (puntos.length === 0) return null;
  const hechos = (ps: PuntoTarea[]) => ps.filter((p) => p.hecho).length;
  // Parte de lo que dice la lista, para que el porcentaje sea el mismo en los dos sitios.
  const total = avance?.total ?? puntos.length;
  const ahora = { hechos: Math.min(total, Math.max(0, (avance?.hechos ?? hechos(puntos)) + hechos(vistos) - hechos(puntos))), total };
  const alCambiar = (clave: string, hecho: boolean) =>
    enviar(
      () => {
        ponerYa({ clave, hecho });
        return marcar(clave, hecho);
      },
      undefined,
      () => startTransition(() => ponerYa({ clave, hecho: !hecho }))
    );
  return (
    <section aria-labelledby={id} className="rounded-xl border">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-t-xl border-b bg-muted px-4 py-3">
        <h3 id={id} className="text-base font-semibold tabular-nums">Checklist · {ahora.hechos} de {ahora.total}</h3>
        {total > 1 && <BarraAvance avance={ahora} />}
      </div>
      {(aviso || lento) && <div className="border-b px-4 py-3"><AvisoAccion aviso={aviso} lento={lento} /></div>}
      <ul role="list" className="divide-y">
        {vistos.map((p, i) => (
          <li key={p.clave} className="py-1.5 pr-4 pl-1.5 text-sm">
            <label className={cn('flex min-h-11 items-start', puedeMarcar && 'cursor-pointer')}>
              <span className="grid size-11 shrink-0 place-items-center">
                <input type="checkbox" checked={p.hecho} disabled={!puedeMarcar} onChange={(e) => alCambiar(p.clave, e.target.checked)} aria-describedby={(p.falta && !p.hecho) || p.nota ? `${id}-${i}` : undefined} className="size-5 cursor-[inherit] accent-success" />
              </span>
              <span className={cn('min-w-0 py-3 font-medium [overflow-wrap:anywhere]', p.hecho && 'text-muted-foreground line-through')}>{p.texto}</span>
            </label>
            <div className="space-y-1 pl-11 empty:hidden">
              {p.detalle && <p className="[overflow-wrap:anywhere] whitespace-pre-line">{p.detalle}</p>}
              {p.falta && !p.hecho && <p id={`${id}-${i}`} className="flex items-start gap-1.5 font-medium text-destructive"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /><span className="min-w-0"><span className="sr-only">Falta: </span>{p.falta}</span></p>}
              {p.nota && <p id={p.falta && !p.hecho ? undefined : `${id}-${i}`} className="text-muted-foreground">{p.nota}</p>}
              {p.url && <Direccion url={p.url} />}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
