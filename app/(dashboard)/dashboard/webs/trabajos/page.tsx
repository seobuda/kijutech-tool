import Link from 'next/link';
import { boton, Chip, Pantalla, Titulo, TituloSeccion, Vacio } from '@/components/ui/piezas';
import { requirePagePermission } from '@/lib/auth/permissions';
import { listarRuns } from '@/lib/web/runs/motor';
import { cuando, ESTADO, TE_TOCA, VIVO } from './estados';

export const metadata = { title: 'Trabajos de Brain' };
export const dynamic = 'force-dynamic';

export default async function TrabajosPage() {
  const user = await requirePagePermission('view');
  const [abiertos, todos] = await Promise.all([listarRuns(user.tenantId, { abiertos: true, limite: 100 }), listarRuns(user.tenantId, { limite: 60 })]);
  const grupos = [
    { titulo: 'Te toca mirar', filas: abiertos.filter((r) => TE_TOCA.includes(r.status)) },
    { titulo: 'Brain está en ello', filas: abiertos.filter((r) => VIVO.includes(r.status)) },
    { titulo: 'Terminados', filas: todos.filter((r) => !TE_TOCA.includes(r.status) && !VIVO.includes(r.status)) }
  ].filter((g) => g.filas.length);
  return (
    <Pantalla>
      <Titulo contexto={<Link href="/dashboard/webs" className="underline underline-offset-2">Webs</Link>} acciones={<Link href="/dashboard/webs/conectar" className={boton()}>Conectar una web</Link>}>Trabajos de Brain</Titulo>
      {!grupos.length && <Vacio titulo="Brain aún no ha trabajado en ninguna web" accion={<Link href="/dashboard/seo" className={boton('principal')}>Ver las tareas</Link>}>Se encargan desde cada tarea de SEO.</Vacio>}
      {grupos.map((g) => (
        <section key={g.titulo} className="space-y-3">
          <TituloSeccion>{g.titulo}</TituloSeccion>
          <ul className="divide-y rounded-xl border bg-card">
            {g.filas.map((r) => (
              <li key={r.id}>
                <Link href={`/dashboard/webs/trabajos/${r.id}`} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-brand">
                  <span className="min-w-0 flex-1 basis-60 font-medium [overflow-wrap:anywhere]">{r.title}</span>
                  <span className="text-sm text-muted-foreground">{r.sitio} · {cuando(r.updatedAt)}</span>
                  <Chip tono={ESTADO[r.status]?.t}>{ESTADO[r.status]?.l ?? r.status}</Chip>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Pantalla>
  );
}
