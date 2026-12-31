import Link from 'next/link';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { boton, Chip, Pantalla, Titulo, Vacio } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { projectWebUrl } from '@/lib/core/project-web';
import { getWebSettings } from '@/lib/web/store';
import { AREAS } from '@/lib/core/areas-web';
import { RECETAS } from '@/lib/web/runs/recetas';
import { capacidadesDe, webDeProyecto } from '@/lib/web/runs/register';
import { sabe } from '@/lib/web/runs/protocolo';
import { Conectar } from './conectar';

export const metadata = { title: 'Conectar una web' };
export const dynamic = 'force-dynamic';

export default async function ConectarPage({ searchParams }: { searchParams: Promise<{ proyecto?: string }> }) {
  const user = await requirePagePermission('edit');
  const { proyecto } = await searchParams;
  const [administra, puede, ajustes, lista] = await Promise.all([
    checkPermission('admin').then((r) => r.ok),
    checkPermission('seo').then((r) => r.ok),
    getWebSettings(user.tenantId),
    db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.tenantId, user.tenantId)).orderBy(projects.name)
  ]);
  const p = lista.find((x) => x.id === proyecto);
  const cabecera = <Link href="/dashboard/webs" className="underline underline-offset-2">Webs</Link>;
  if (!p) {
    const filas = (await Promise.all(lista.map(async (x) => { const url = await projectWebUrl(user.tenantId, x.id); return { ...x, url, site: url ? await webDeProyecto(user.tenantId, x.id, url) : null }; }))).filter((x) => x.url);
    return (
      <Pantalla>
        <Titulo contexto={cabecera} acciones={<Link href="/dashboard/projects/new?luego=conectar" className={boton()}>Añadir una web</Link>}>Conectar una web</Titulo>
        {!filas.length && <Vacio titulo="Ningún proyecto tiene web" accion={<Link href="/dashboard/projects" className={boton('principal')}>Ver proyectos</Link>} />}
        {filas.length > 0 && (
          <ul className="divide-y rounded-xl border bg-card">
            {filas.map((x) => (
              <li key={x.id}>
                <Link href={`/dashboard/webs/conectar?proyecto=${x.id}`} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-brand">
                  <span className="min-w-0 flex-1 basis-48 font-medium">{x.name}</span>
                  <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{x.url!.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>
                  <Chip tono={x.site?.checkedAt ? 'bien' : 'neutro'}>{x.site?.checkedAt ? 'Conectada' : x.site?.env?.noEsWordPress === true ? 'No es WordPress' : 'Sin conectar'}</Chip>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Pantalla>
    );
  }
  const url = await projectWebUrl(user.tenantId, p.id);
  const site = url ? await webDeProyecto(user.tenantId, p.id, url) : null;
  const caps = site ? capacidadesDe(site) : [];
  const encendido = ajustes.enabled && ajustes.mode === 'real';
  return (
    <Pantalla>
      <Titulo contexto={<>{cabecera} · {p.name}</>} bajada={url ? url.replace(/^https?:\/\//, '').replace(/\/$/, '') : undefined}>{site?.checkedAt ? 'Brain en esta web' : 'Conectar la web'}</Titulo>
      {!url ? <Vacio titulo="El proyecto no tiene web" accion={<Link href={`/dashboard/projects/${p.id}/edit`} className={boton('principal')}>Editar proyecto</Link>} />
        : !encendido ? <Vacio titulo="Los trabajos en webs están apagados" accion={<Link href="/dashboard/webs" className={boton()}>Ir a Webs</Link>}>Los enciende un administrador en sus ajustes.</Vacio>
          : !puede ? <Vacio titulo="La conecta el responsable de SEO" />
            : <Conectar
                projectId={p.id} sinWordPress={site?.env?.noEsWordPress === true} admin={`${new URL(url).origin}/wp-admin/`}
                site={site ? { id: site.id, preparada: Boolean(site.connectorKeyId), conectada: Boolean(site.checkedAt), activa: site.execEnabled, apagadas: site.recipesOff, version: String(site.env?.version ?? ''), editores: Array.isArray(site.env?.editores) ? (site.env.editores as string[]).join(', ') : '', soloLectura: site.env?.soloLectura === true, pruebas: site.testSite } : null}
                recetas={Object.values(RECETAS).filter((r) => r.fase === 'probada' || site?.testSite).map((r) => ({ key: r.key, area: AREAS[r.area], accion: r.accion, prueba: r.fase === 'en_prueba', sabe: sabe(caps, r.necesita) }))} administra={administra}
              />}
    </Pantalla>
  );
}
