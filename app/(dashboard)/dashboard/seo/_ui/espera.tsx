// SEO · lo que Brain ha preparado o terminado y espera a una persona. Va directo a los cambios, sin pasar por la tarea.
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Chip, TituloSeccion, boton, type Tono } from '@/components/ui/piezas';
import type { Espera } from '@/lib/seo/tareas/ejecucion';

const QUE: Record<Espera['estado'], { chip: string; tono: Tono; accion: string }> = {
  lista: { chip: 'Pendiente de aprobar', tono: 'aviso', accion: 'Ver los cambios' },
  por_revisar: { chip: 'Pendiente de revisar', tono: 'aviso', accion: 'Revisar' },
  pausada: { chip: 'Brain se ha parado', tono: 'mal', accion: 'Ver por qué' }
};
/** Las que se ven sin desplegar: las tareas del día siguen cerca. */
const A_LA_VISTA = 5;
export function BrainEspera({ filas, conCliente }: { filas: Espera[]; conCliente?: boolean }) {
  if (!filas.length) return null;
  const resto = filas.slice(A_LA_VISTA);
  const parados = resto.filter((f) => f.estado === 'pausada').length;
  return (
    <section className="space-y-3">
      <TituloSeccion>Brain te espera · {filas.length}</TituloSeccion>
      <Filas filas={filas.slice(0, A_LA_VISTA)} conCliente={conCliente} />
      {resto.length > 0 && (
        <details className="group space-y-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden />{resto.length} más{parados > 0 && ` · ${parados === 1 ? '1 parado' : `${parados} parados`}`}
          </summary>
          <Filas filas={resto} conCliente={conCliente} />
        </details>
      )}
    </section>
  );
}
function Filas({ filas, conCliente }: { filas: Espera[]; conCliente?: boolean }) {
  return (
      <ul className="divide-y rounded-xl border bg-card">
        {filas.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="min-w-0 flex-1 basis-48 space-y-0.5 text-sm">
              <span className="block font-semibold [overflow-wrap:anywhere]">{f.titulo}</span>
              {conCliente && <span className="block text-muted-foreground">{f.cliente}</span>}
            </span>
            <Chip tono={QUE[f.estado].tono}>{QUE[f.estado].chip}</Chip>
            <Link href={`/dashboard/webs/trabajos/${f.ref}`} aria-label={`${QUE[f.estado].accion}: ${f.titulo}`} className={boton()}>{QUE[f.estado].accion}</Link>
          </li>
        ))}
      </ul>
  );
}
