// SEO v2 · clientes por prioridad: a quién atender primero y por qué, con la carga del equipo.
import Link from 'next/link';
import { Caja, Chip, EtiquetaDemo, Pantalla, Tabla, Titulo, TituloSeccion, Vacio, boton } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { isDemoTenant } from '@/lib/core/demo';
import { listClients } from '@/lib/seo/cartera/cartera';
import { isStale } from '@/lib/seo/cartera/rules';
import { madridToday, teamLoad } from '@/lib/seo/tareas/tareas';
import { dia, minutos } from '../_ui/tarea';

export const metadata = { title: 'Clientes · SEO' };
const nf = (v: number) => v.toLocaleString('es-ES');

export default async function ClientesSeoPage() {
  const user = await requirePagePermission('view');
  const [rows, load, canEdit, isAdmin, demo] = await Promise.all([listClients(user.tenantId), teamLoad(user.tenantId), checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok), isDemoTenant(user.tenantId)]);
  const today = madridToday();
  const max = Math.max(1, ...load.map((l) => l.minutes));
  return (
    <Pantalla>
      <Titulo contexto={demo ? <EtiquetaDemo /> : 'SEO'} bajada="Arriba, el que más necesita que alguien lo mire." acciones={<><Link href="/dashboard/projects" className={boton('borde')}>Gestionar proyectos</Link>{canEdit && <Link href="/dashboard/projects/new" className={boton('principal')}>Nuevo proyecto</Link>}</>}>Clientes</Titulo>
      {rows.length === 0 ? (
        <Vacio titulo="Todavía no hay clientes de SEO" accion={canEdit ? <Link href="/dashboard/projects/new" className={boton('principal')}>Crear el primero</Link> : undefined}>Un proyecto de SEO necesita su web y sus horas al mes.</Vacio>
      ) : (
        <Tabla etiqueta="Clientes por prioridad" minimo="min-w-[840px] [&_td]:align-middle [&_tbody_th]:align-middle" columnas={[{ texto: 'Cliente' }, { texto: 'Qué pasa' }, { texto: 'Estrategia' }, { texto: 'Clics, 28 días', derecha: true }, { texto: 'Tareas abiertas' }, { texto: 'Posiciones medidas' }, { texto: 'Responsables' }]}>
          {rows.map((r) => (
            <tr key={r.projectId}>
              <th scope="row"><Link href={`/dashboard/projects/${r.projectId}/resumen`} className="inline-flex min-h-11 items-center font-semibold underline-offset-2 hover:underline">{r.name}</Link>{r.project !== r.name && <span className="block text-xs font-normal text-muted-foreground">{r.project}</span>}</th>
              <td><Chip tono={r.state.tone}>{r.state.label}</Chip></td>
              <td><Link href={`/dashboard/projects/${r.projectId}/estrategia${r.strategy.key === 'por_decidir' ? '?ver=propuesta' : ''}`} aria-label={`Estrategia de ${r.name}: ${r.strategy.label}`} className="inline-flex min-h-11 flex-col justify-center underline-offset-2 hover:underline"><span className={r.strategy.tone === 'aviso' || r.strategy.tone === 'mal' ? 'font-medium text-warning-strong' : undefined}>{r.strategy.label}</span>{r.strategy.note && <span className="text-xs text-muted-foreground">{r.strategy.note}</span>}</Link></td>
              <td className="text-right tabular-nums">
                {r.clicks == null ? <span className="text-muted-foreground">Sin datos</span> : <>{nf(r.clicks)}{r.trendPct != null && <span className={r.trendPct < 0 ? 'block text-destructive' : 'block text-success'}>{r.trendPct > 0 ? '+' : ''}{r.trendPct} %</span>}</>}
                {r.clicksTo && <span className={isStale(r.clicksTo, today, 5) ? 'block text-xs text-warning-strong' : 'block text-xs text-muted-foreground'}>hasta el {dia(r.clicksTo)}</span>}
              </td>
              <td><Link href={`/dashboard/projects/${r.projectId}/tareas`} className="inline-flex min-h-11 items-center underline-offset-2 hover:underline">{r.open ? `${r.open} · ${minutos(r.minutes)}` : 'Sin tareas'}</Link></td>
              <td>{r.positionsAt ? <span className={isStale(r.positionsAt, today, 14) ? 'text-warning-strong' : undefined}>{isStale(r.positionsAt, today, 14) ? 'Viejas: ' : ''}{dia(r.positionsAt)}</span> : <span className="text-muted-foreground">Sin medir</span>}</td>
              <td className="text-sm">{r.assignee ?? <span className="text-muted-foreground">El de su ficha</span>}{r.articles && r.articles !== r.assignee && <span className="block text-muted-foreground">Artículos: {r.articles}</span>}</td>
            </tr>
          ))}
        </Tabla>
      )}
      {load.length > 0 && (
        <Caja className="space-y-3">
          <TituloSeccion>Carga del equipo</TituloSeccion>
          <ul className="grid gap-3 sm:grid-cols-2">
            {load.map((l) => (
              <li key={l.id ?? 'nadie'}>
                <Link href={l.id ? `/dashboard/seo?de=${l.id}` : isAdmin ? '/dashboard/seo/supervision' : '/dashboard/seo?de=todos'} className="block rounded-lg p-2 hover:bg-secondary">
                  <span className="flex flex-wrap justify-between gap-2 text-sm"><strong className={l.id ? undefined : 'text-warning-strong'}>{l.name}</strong><span className="text-muted-foreground tabular-nums">{l.open} {l.open === 1 ? 'tarea' : 'tareas'} · {minutos(l.minutes)}{l.stuck ? ` · ${l.stuck} con ayuda pedida` : ''}</span></span>
                  <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-secondary" aria-hidden><span className="block h-full rounded-full bg-brand" style={{ width: `${(l.minutes / max) * 100}%` }} /></span>
                </Link>
              </li>
            ))}
          </ul>
        </Caja>
      )}
    </Pantalla>
  );
}
