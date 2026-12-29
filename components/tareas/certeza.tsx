'use client';

import { useId, useState } from 'react';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { GuiaTarea } from './tipos';

const TONO = { Alta: 'bg-success-soft text-success', Media: 'bg-warning-soft text-warning-strong', Baja: 'bg-secondary text-foreground' };

/** Una propiedad más de la ficha (va dentro de su <dl>): la (i) despliega qué se sabe y qué no. */
export function Certeza({ nivel, texto }: GuiaTarea['certeza']) {
  const id = useId();
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">Certeza</dt>
        <dd className="mt-0.5">
          {/* El área que se pulsa llega a 44 px sin agrandar la fila. */}
          <button type="button" aria-expanded={abierta} aria-controls={id} onClick={() => setAbierta(!abierta)} className={cn('relative inline-flex min-h-7 min-w-11 cursor-pointer items-center gap-1.5 rounded-md px-2 font-semibold after:absolute after:-inset-x-1 after:-inset-y-2 focus-visible:outline-2 focus-visible:outline-ring', TONO[nivel])}>
            {nivel}
            <Info className="size-4" aria-hidden />
            <span className="sr-only">: qué se sabe y qué no</span>
          </button>
        </dd>
      </div>
      <div id={id} hidden={!abierta} className="col-span-full">
        <dt className="sr-only">Qué se sabe y qué no</dt>
        <dd className="max-w-prose">{texto}</dd>
      </div>
    </>
  );
}
