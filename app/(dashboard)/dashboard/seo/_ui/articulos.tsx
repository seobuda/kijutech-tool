// SEO v2 · lista de artículos, compartida por la de un cliente y la de todos.
import Link from 'next/link';
import { Chip, ChipBorde, Tabla, type Tono } from '@/components/ui/piezas';
import type { ArticleItem } from '@/lib/seo/articulos/articulos';
import { KIND_LABEL, STEP_LABEL, type ArticleStep } from '@/lib/seo/articulos/rules';

export type Parte = 'preparar' | 'revision' | 'publicados';
export const PARTES: Record<Parte, { label: string; vacio: string; nota: string }> = {
  preparar: { label: 'Por preparar', vacio: 'Nada por preparar', nota: 'Aprueba una propuesta en el mapa de contenidos y aparecerá aquí.' },
  revision: { label: 'En revisión', vacio: 'Nada por revisar', nota: 'Aquí llegan los artículos con el texto ya escrito.' },
  publicados: { label: 'Publicados', vacio: 'Todavía no hay artículos publicados', nota: 'Al marcar uno como publicado, Brain empieza a medirlo.' }
};
export const parteDe = (step: ArticleStep): Parte => (step === 'medicion' ? 'publicados' : step === 'control' || step === 'borrador' ? 'revision' : 'preparar');
export const tonoPaso = (a: Pick<ArticleItem, 'step' | 'problem'>): Tono => (a.problem ? 'aviso' : a.step === 'medicion' ? 'bien' : a.step === 'propuesta' ? 'neutro' : 'info');
export const fecha = (d: string | null) => (d ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d.slice(0, 10)}T00:00:00Z`)) : null);
export const hrefArticulo = (a: { projectId: string; id: string }) => `/dashboard/projects/${a.projectId}/articulos/${a.id}`;

export function TablaArticulos({ items, parte, conCliente }: { items: ArticleItem[]; parte: Parte; conCliente?: boolean }) {
  const pub = parte === 'publicados';
  const columnas = [{ texto: 'Artículo', ancho: 'w-[38%]' }, ...(conCliente ? [{ texto: 'Cliente' }] : []), { texto: 'Lo lleva' }, ...(pub ? [{ texto: 'Clics, 28 días', derecha: true }, { texto: 'Posición', derecha: true }] : [{ texto: 'Fecha' }, { texto: 'Paso' }])];
  return (
    <Tabla etiqueta={`Artículos: ${PARTES[parte].label}`} columnas={columnas} minimo="min-w-[720px] [&_td]:align-middle [&_tbody_th]:align-middle">
      {items.map((a) => (
        <tr key={a.id}>
          <th scope="row" className="font-normal">
            <Link href={hrefArticulo(a)} className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">{a.title}</Link>
            <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
              {a.kind !== 'nuevo' && <ChipBorde>{KIND_LABEL[a.kind] ?? a.kind}</ChipBorde>}«{a.keyword}»
            </span>
          </th>
          {conCliente && <td>{a.projectName}</td>}
          <td>{a.assigneeName ?? <span className="text-muted-foreground">Sin asignar</span>}</td>
          {pub ? (
            <>
              <td className="text-right tabular-nums">{a.result?.clicks ?? '—'}</td>
              <td className="text-right tabular-nums">{a.result?.position != null ? a.result.position.toFixed(1).replace('.', ',') : '—'}</td>
            </>
          ) : (
            <>
              <td className="whitespace-nowrap">{fecha(a.plannedOn) ?? <span className="text-muted-foreground">Sin fecha</span>}</td>
              <td>
                <Chip tono={tonoPaso(a)}>{a.working ? `${STEP_LABEL[a.step]} · preparando` : STEP_LABEL[a.step]}</Chip>
                {a.problem && <span className="mt-1 block text-muted-foreground">{a.problem}</span>}
              </td>
            </>
          )}
        </tr>
      ))}
    </Tabla>
  );
}
