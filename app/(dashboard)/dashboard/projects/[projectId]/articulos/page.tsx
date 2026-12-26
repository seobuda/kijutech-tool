// SEO v2 · artículos de un cliente (docs/seo/SEO-V2-ESPECIFICACION.md §6): por preparar, en revisión y publicados.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { EtiquetaDemo, Fallo, Pantalla, Titulo, Vacio, Vistas, boton } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { clients, projects } from '@/lib/db/schema';
import { requirePagePermission } from '@/lib/auth/permissions';
import { isDemoTenant } from '@/lib/core/demo';
import { listArticles } from '@/lib/seo/articulos/articulos';
import { PARTES, parteDe, TablaArticulos, type Parte } from '../../../seo/_ui/articulos';
import { ProjectSeoNav } from '../seo-nav';

export const metadata = { title: 'Artículos' };

export default async function ArticulosPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ parte?: string }> }) {
  const user = await requirePagePermission('view');
  const [{ projectId }, q] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [p] = await db.select({ name: projects.name, client: clients.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1);
  if (!p) notFound();
  const [items, demo] = await Promise.all([
    listArticles(user.tenantId, { projectId }).catch((e) => {
      console.error('[seo] artículos:', e);
      return null;
    }),
    isDemoTenant(user.tenantId)
  ]);
  const base = `/dashboard/projects/${projectId}/articulos`;
  const de = (k: Parte) => (items ?? []).filter((a) => parteDe(a.step) === k);
  const parte: Parte = q.parte && Object.hasOwn(PARTES, q.parte) ? (q.parte as Parte) : de('revision').length ? 'revision' : 'preparar';
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="articulos" />
      <Titulo contexto={p.client ?? p.name} acciones={<>{demo && <EtiquetaDemo />}<Link href={`/dashboard/projects/${projectId}/contenidos`} className={boton()}>Ver propuestas</Link></>}>Artículos</Titulo>
      {!items ? (
        <Fallo que="los artículos" href={base} />
      ) : (
        <>
          <Vistas etiqueta="Partes de Artículos" activa={parte} items={(Object.keys(PARTES) as Parte[]).map((k) => ({ key: k, label: PARTES[k].label, href: `${base}?parte=${k}`, n: de(k).length }))} />
          {de(parte).length ? <TablaArticulos items={de(parte)} parte={parte} /> : <Vacio titulo={PARTES[parte].vacio} accion={<Link href={`/dashboard/projects/${projectId}/contenidos`} className={boton()}>Abrir el mapa de contenidos</Link>}>{PARTES[parte].nota}</Vacio>}
        </>
      )}
    </Pantalla>
  );
}
