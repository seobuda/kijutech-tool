// Mapa de contenidos · vista «Calendario»: los artículos aprobados, mes a mes.
import Link from 'next/link';
import { Caja, Chip, Vacio, boton } from '@/components/ui/piezas';
import type { ArticleView } from '@/lib/seo/inventario/inventario';
import { KIND_CHIP } from '@/lib/seo/inventario/vista';

const mes = (m: string) => {
  const t = new Date(`${m}-15T12:00:00Z`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const dia = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function CalendarioVista({ articulos, projectId, base }: { articulos: ArticleView[]; projectId: string; base: string }) {
  if (!articulos.length) return <Vacio titulo="Todavía no hay artículos aprobados" accion={<Link href={`${base}?vista=propuestas`} className={boton()}>Ver las propuestas</Link>} />;
  const meses = new Map<string, ArticleView[]>();
  for (const a of [...articulos].sort((x, y) => (x.plannedOn ?? '9').localeCompare(y.plannedOn ?? '9'))) meses.set(a.plannedOn?.slice(0, 7) ?? '', [...(meses.get(a.plannedOn?.slice(0, 7) ?? '') ?? []), a]);
  return (
    <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      {[...meses].map(([m, lista]) => (
        <Caja key={m || 'sin'} tono={m ? 'normal' : 'duda'} className="space-y-1">
          <h2 className="text-lg font-semibold">{m ? mes(m) : 'Sin fecha'} · {lista.length}</h2>
          <ul className="divide-y">
            {lista.map((a) => {
              const k = KIND_CHIP[a.kind] ?? KIND_CHIP.nuevo;
              return (
                <li key={a.id} className="py-2 text-sm">
                  <Link href={`/dashboard/projects/${projectId}/articulos/${a.id}`} className="flex min-h-11 items-center font-semibold break-words underline-offset-4 hover:underline">{a.title}</Link>
                  <span className="flex flex-wrap items-center gap-2 text-muted-foreground"><Chip tono={k.tono}>{k.label}</Chip>{a.plannedOn && <span>{dia(a.plannedOn)}</span>}<span>{a.assigneeName ?? 'Sin asignar'}</span></span>
                </li>
              );
            })}
          </ul>
        </Caja>
      ))}
    </div>
  );
}
