import Link from 'next/link';
import { boton, Chip, Pantalla, Tabla, Titulo, TituloSeccion, Vacio } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { listarRuns } from '@/lib/web/runs/motor';
import { costesDeEnsayos, websDePrueba } from '@/lib/web/runs/ensayos';
import { RECETAS } from '@/lib/web/runs/recetas';
import { Ensayar } from './ensayar';
import { cuando, ESTADO, TE_TOCA, VIVO } from './estados';

export const metadata = { title: 'Trabajos de Brain' };
export const dynamic = 'force-dynamic';

function Lista({ filas }: { filas: Awaited<ReturnType<typeof listarRuns>> }) {
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {filas.map((r) => (
        <li key={r.id}>
          <Link href={`/dashboard/webs/trabajos/${r.id}`} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-brand">
            <span className="min-w-0 flex-1 basis-60 font-medium [overflow-wrap:anywhere]">{r.title}</span>
            <span className="text-sm text-muted-foreground">{r.sitio} · {cuando(r.updatedAt)}</span>
            <Chip tono={ESTADO[r.status]?.t}>{ESTADO[r.status]?.l ?? r.status}</Chip>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function TrabajosPage() {
  const user = await requirePagePermission('view');
  const webs = (await checkPermission('admin')).ok ? await websDePrueba(user.tenantId) : [];
  const costes = webs.length ? await costesDeEnsayos(user.tenantId) : [];
  // Los ensayos no son trabajo de nadie: van aparte, para quien los encarga.
  const [abiertos, todos, ensayos, ensayados] = await Promise.all([
    listarRuns(user.tenantId, { abiertos: true, ensayos: false, limite: 100 }),
    listarRuns(user.tenantId, { ensayos: false, limite: 60 }),
    webs.length ? listarRuns(user.tenantId, { abiertos: true, ensayos: true, limite: 40 }) : [],
    webs.length ? listarRuns(user.tenantId, { ensayos: true, limite: 30 }) : []
  ]);
  const grupos = [
    { titulo: 'Te toca mirar', filas: abiertos.filter((r) => TE_TOCA.includes(r.status)) },
    { titulo: 'Brain está en ello', filas: abiertos.filter((r) => VIVO.includes(r.status)) }
  ].filter((g) => g.filas.length);
  const cerrados = ensayados.filter((r) => !ensayos.some((e) => e.id === r.id)).slice(0, 10);
  const terminados = todos.filter((r) => !TE_TOCA.includes(r.status) && !VIVO.includes(r.status));
  const seccion = (g: { titulo: string; filas: typeof todos }) => (
    <section key={g.titulo} className="space-y-3">
      <TituloSeccion>{g.titulo}</TituloSeccion>
      <Lista filas={g.filas} />
    </section>
  );
  return (
    <Pantalla>
      <Titulo contexto={<Link href="/dashboard/webs" className="underline underline-offset-2">Webs</Link>} acciones={<Link href="/dashboard/webs/conectar" className={boton()}>Conectar una web</Link>}>Trabajos de Brain</Titulo>
      {!grupos.length && !terminados.length && <Vacio titulo="Brain aún no ha trabajado en webs" accion={<Link href="/dashboard/seo" className={boton('principal')}>Ver las tareas</Link>}>Se encargan desde cada tarea de SEO.</Vacio>}
      {grupos.map(seccion)}
      {webs.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand">Ensayar un trabajo{ensayos.length ? ` · ${ensayos.length} sin cerrar` : ''}</summary>
          <div className="space-y-6 pt-4">
            <p className="max-w-prose text-sm">Solo en webs de pruebas. Te enseña los cambios antes de publicarlos y se puede deshacer.</p>
            <Ensayar webs={webs} trabajos={Object.values(RECETAS).map((r) => ({ key: r.key, accion: r.accion })).sort((a, b) => a.accion.localeCompare(b.accion, 'es'))} />
            {ensayos.length > 0 && (
              <section className="space-y-3">
                <TituloSeccion>Ensayos sin cerrar</TituloSeccion>
                <Lista filas={ensayos} />
              </section>
            )}
            {cerrados.length > 0 && (
              <section className="space-y-3">
                <TituloSeccion>Últimos ensayos cerrados</TituloSeccion>
                <Lista filas={cerrados} />
              </section>
            )}
            {costes.length > 0 && (
              <section className="space-y-3">
              <TituloSeccion>Coste de los ensayos</TituloSeccion>
              <Tabla etiqueta="Coste de los ensayos" minimo="" columnas={[{ texto: 'Trabajo' }, { texto: 'IA por página ($)', derecha: true }, { texto: 'Páginas', derecha: true }, { texto: 'Ensayos', derecha: true }]}>
                {costes.map((c) => (
                  <tr key={c.recipe}>
                    <th scope="row" className="font-normal">{RECETAS[c.recipe]?.accion ?? c.recipe}</th>
                    <td className="text-right tabular-nums">{c.usd ? `${(c.usd / c.filas).toLocaleString('es-ES', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}` : 'Sin IA'}</td>
                    <td className="text-right tabular-nums">{c.filas}</td>
                    <td className="text-right tabular-nums">{c.trabajos}</td>
                  </tr>
                ))}
              </Tabla>
              </section>
            )}
          </div>
        </details>
      )}
      {terminados.length > 0 && seccion({ titulo: 'Terminados', filas: terminados })}
    </Pantalla>
  );
}
