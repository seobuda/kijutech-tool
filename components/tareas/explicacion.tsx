'use client';

// Tareas · la explicación para quien empieza. Se pliega a mano y se recuerda por tipo de tarea; nunca se pliega sola.
import { useId, type ReactNode } from 'react';
import { ChevronDown, CircleHelp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePreferencia } from './preferencia';
import type { GuiaTarea, TipoTarea } from './tipos';

const Parte = ({ titulo, children }: { titulo: string; children: ReactNode }) => (
  <div className="space-y-1">
    <h4 className="text-sm font-semibold">{titulo}</h4>
    {children}
  </div>
);

export function Explicacion({ tipo, guia, children }: { tipo: TipoTarea; guia: GuiaTarea; children?: ReactNode }) {
  const id = useId();
  const [estado, guardar] = usePreferencia(`tareas-explicacion:${tipo}`, 'abierta', 'abierta');
  const abierta = estado !== 'plegada';
  return (
    <section className="rounded-xl border">
      <h3>
        <button type="button" aria-expanded={abierta} aria-controls={id} onClick={() => guardar(abierta ? 'plegada' : 'abierta')} className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-4 text-left text-base font-semibold hover:bg-secondary/60 focus-visible:outline-2 focus-visible:outline-ring">
          Explicación
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', abierta && 'rotate-180')} aria-hidden />
        </button>
      </h3>
      <div id={id} hidden={!abierta} className="max-w-prose space-y-4 px-4 pt-1 pb-4 text-sm">
        <Parte titulo="Qué pasa y por qué importa"><p>{guia.que}</p>{children}</Parte>
        <Parte titulo="Qué ganamos"><p>{guia.gana}</p></Parte>
        {guia.concepto && (
          <details>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-semibold text-info focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"><CircleHelp className="size-4 shrink-0" aria-hidden />{guia.concepto.pregunta}</summary>
            <p>{guia.concepto.respuesta}</p>
          </details>
        )}
        {guia.pasos.length > 0 && <Parte titulo="Cómo se hace"><ol className="list-decimal space-y-1.5 pl-5">{guia.pasos.map((p, i) => <li key={i}>{p}</li>)}</ol></Parte>}
      </div>
    </section>
  );
}
