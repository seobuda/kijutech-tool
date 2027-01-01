// SEO · lo que Brain ha preparado o terminado y espera a una persona. Va directo a los cambios, sin pasar por la tarea.
import Link from 'next/link';
import { Chip, TituloSeccion, boton, type Tono } from '@/components/ui/piezas';
import type { Espera } from '@/lib/seo/tareas/ejecucion';

const QUE: Record<Espera['estado'], { chip: string; tono: Tono; accion: string }> = {
  lista: { chip: 'Por aprobar', tono: 'aviso', accion: 'Ver los cambios' },
  por_revisar: { chip: 'Hecho: míralo', tono: 'info', accion: 'Revisar' },
  pausada: { chip: 'Parado', tono: 'mal', accion: 'Ver por qué' }
};
export function BrainEspera({ filas, conCliente }: { filas: Espera[]; conCliente?: boolean }) {
  if (!filas.length) return null;
  return (
    <section className="space-y-3">
      <TituloSeccion>Brain te espera · {filas.length}</TituloSeccion>
      <ul className="divide-y rounded-xl border bg-card">
        {filas.map((f) => (
          <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="min-w-0 flex-1 space-y-0.5 text-sm">
              <span className="block font-semibold [overflow-wrap:anywhere]">{f.titulo}</span>
              {conCliente && <span className="block text-muted-foreground">{f.cliente}</span>}
            </span>
            <Chip tono={QUE[f.estado].tono}>{QUE[f.estado].chip}</Chip>
            <Link href={`/dashboard/webs/trabajos/${f.ref}`} aria-label={`${QUE[f.estado].accion}: ${f.titulo}`} className={boton(f.estado === 'lista' ? 'principal' : 'secundario')}>{QUE[f.estado].accion}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
