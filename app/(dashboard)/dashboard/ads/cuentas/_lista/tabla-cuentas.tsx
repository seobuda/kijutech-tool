// Google Ads v2 · tabla de seis columnas de Todas las cuentas. Presentación pura. El color sale del estado por tareas; el
// objetivo provisional nunca pinta (R7). Un hueco se dice con palabras, nunca con un 0.
import Link from 'next/link';
import { cambioConversiones } from '@/lib/ads/cartera-aviso';
import { motivoSinRitmo, paceState, type CarteraAccountPeriod } from '@/lib/ads/cartera-rules';
import type { EstadoFila, FilaCuenta } from '@/lib/ads/cuentas-vista';
import { contraQue, money, num, pct, plural } from '@/lib/ads/format';
import { hrefTarea } from '@/lib/ads/tarea-respuesta';
import type { PortfolioRow } from '@/lib/ads/views';
import { cn } from '@/lib/utils';
import { Tabla } from '../../_ui/v2';

export type Fila = FilaCuenta<PortfolioRow>;
const ESTADO: Record<EstadoFila, { texto: string; cls: string; punto: string }> = {
  con_tarea: { texto: 'Con tarea', cls: 'text-warning-strong', punto: 'bg-current' },
  por_comprobar: { texto: 'Por comprobar', cls: 'text-info', punto: 'bg-current' },
  descargando: { texto: 'Descargando', cls: 'text-info', punto: 'border border-dashed border-current' },
  sin_datos: { texto: 'Sin datos hoy', cls: 'text-muted-foreground', punto: 'border border-dashed border-current' },
  sin_novedad: { texto: 'Sin novedad', cls: 'text-foreground', punto: 'border border-current' }
};
const RITMO = { dentro: ['En ritmo', ''], encima: ['Se pasa', 'text-warning-strong'], debajo: ['No llega', 'text-info'], sin_afirmar: ['Sin comparar', 'text-muted-foreground'] } as const;
const Nota = ({ children }: { children: React.ReactNode }) => <span className="block text-xs text-muted-foreground">{children}</span>;
const signo = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '');

/** Leads en contactos, ventas en tienda; sin tipo confirmado no se llama ni una cosa ni otra (R9). */
const unidad = (tipo: Fila['tipo']) => (tipo === 'tienda' ? 'ventas' : tipo === 'contactos' ? 'leads' : 'conversiones');

export function TablaCuentas({ etiqueta, filas, periodos }: { etiqueta: string; filas: Fila[]; periodos: Record<string, CarteraAccountPeriod> | null }) {
  const tipos = new Set(filas.map((f) => f.tipo));
  const comun = tipos.size === 1 ? [...tipos][0] : undefined;
  return (
    <Tabla
      etiqueta={etiqueta}
      columnas={[
        { texto: 'Cuenta', ancho: 'w-[24%]' },
        { texto: 'Estado' },
        { texto: comun === 'contactos' ? 'Leads' : comun === 'tienda' ? 'Ventas' : 'Leads o ventas', derecha: true },
        { texto: comun === 'contactos' ? 'Coste por lead' : comun === 'tienda' ? 'Coste por venta' : 'Coste por lead o venta', derecha: true },
        { texto: 'Gasto del mes', derecha: true },
        { texto: 'Lo siguiente', ancho: 'w-[24%]' }
      ]}
    >
      {filas.map((f) => {
        const { r } = f, p = periodos?.[r.accountId], cur = p?.cur ?? null, e = ESTADO[f.estado];
        const cambio = cambioConversiones(p), u = unidad(f.tipo), ritmo = paceState(r), motivo = motivoSinRitmo(r), [rt, rc] = RITMO[ritmo];
        const objetivo = r.goalKind === 'acordado' && r.target?.kind === 'acordado' ? r.target.value : null;
        return (
          <tr key={r.accountId}>
            <th scope="row" className="font-semibold">
              <Link href={`/dashboard/ads/cuentas/${r.accountId}`} className="hover:underline [overflow-wrap:anywhere]">{r.name}</Link>
              {comun === undefined && <span className="ml-1.5 inline-block rounded-full bg-secondary px-2 text-xs font-medium text-muted-foreground">{f.tipo === 'tienda' ? 'Tienda' : f.tipo === 'contactos' ? 'Contactos' : 'Tipo sin confirmar'}</span>}
              {r.simulated && <Nota>Simulada</Nota>}
            </th>
            <td className={cn('font-medium whitespace-nowrap', e.cls)}>
              <span className={cn('mr-1.5 inline-block size-2 rounded-full', e.punto)} aria-hidden />
              {f.tareas > 1 ? plural(f.tareas, 'tarea') : e.texto}
            </td>
            <td className="text-right tabular-nums">
              {cur ? num(cur.conversions) : <span className="text-muted-foreground">sin datos</span>}
              {cur && <Nota>{cambio === null || !p?.prev ? 'sin comparar' : cambio === 0 ? 'igual que antes' : `${cambio > 0 ? '▲' : '▼'} ${pct(Math.abs(cambio))} · antes ${num(p.prev.conversions)}`}{comun === undefined && f.tipo === null ? ` · ${u}` : ''}</Nota>}
            </td>
            <td className="text-right tabular-nums">
              {cur && cur.conversions > 0 ? money(cur.cpl, r.currency) : <span className="text-muted-foreground">—</span>}
              <Nota>{!cur ? 'sin datos' : cur.conversions > 0 ? (objetivo !== null ? `objetivo ${money(objetivo, r.currency)}` : 'sin objetivo fiable') : `sin ${u} · ${money(cur.cost, r.currency)} gastados`}</Nota>
            </td>
            <td className={cn('text-right tabular-nums', rc)}>
              {rt}
              {ritmo === 'sin_afirmar' && motivo && <Nota>{motivo.corto}</Nota>}
              {ritmo !== 'sin_afirmar' && r.paceRatio !== null && <Nota>{signo(Math.round((r.paceRatio - 1) * 100))}{pct(Math.abs(r.paceRatio - 1))}</Nota>}
            </td>
            <td>
              {f.principal ? (
                <>
                  <Link href={hrefTarea(f.principal)} className="line-clamp-2 underline-offset-2 hover:underline [overflow-wrap:anywhere]">{f.principal.titulo}</Link>
                  <Nota>{f.puesto ? `tarea ${f.puesto} de Mi día` : 'en duda: hay que mirarlo'}</Nota>
                </>
              ) : f.estado === 'descargando' ? (
                <Link href={`/dashboard/ads/cuentas/${r.accountId}/objetivo`} className="underline-offset-2 hover:underline">Objetivo rápido</Link>
              ) : (
                <span className="text-muted-foreground">{f.estado === 'sin_datos' ? 'Esperar los datos: lo hace Brain' : ritmo === 'debajo' ? `Gasta menos que ${contraQue(r.reference?.mode)}: ¿es a propósito?` : 'Nada hoy'}{f.estado === 'sin_datos' && r.problems.length > 0 && <Nota>{r.problems.join('. ')}</Nota>}</span>
              )}
            </td>
          </tr>
        );
      })}
    </Tabla>
  );
}
