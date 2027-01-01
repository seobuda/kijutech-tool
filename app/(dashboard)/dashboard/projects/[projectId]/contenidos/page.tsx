// SEO v2 · Mapa de contenidos de un cliente (docs/seo/SEO-V2-ESPECIFICACION.md §5): mapa, páginas, las que se pisan, enlaces,
// propuestas de artículos y calendario. Solo lee tablas propias; el cálculo va en la cola («seo.inventario»).
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Aviso, Chip, Pantalla, Titulo, Vacio, Vistas, boton } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getAnchorConflicts, getContentMap, type ContentMap } from '@/lib/seo/inventario/inventario';
import { count, INTENT_LABEL, pageName, ROLE_LABEL, TYPE_LABEL } from '@/lib/seo/inventario/vista';
import { getQueHacer } from '@/lib/seo/paginas/paginas';
import { ProjectSeoNav } from '../seo-nav';
import { CalendarioVista } from './calendario-vista';
import { EnlacesVista } from './enlaces-vista';
import { MapaVista } from './mapa-vista';
import { PaginasVista } from './paginas-vista';
import { PropuestasVista } from './propuestas-vista';
import { SolapesVista } from './solapes-vista';
import { RevisarVista } from './revisar-vista';
import { ActualizarMapa } from './usar-accion';

export const metadata = { title: 'Mapa de contenidos' };
const VISTAS = ['mapa', 'paginas', 'revisar', 'solapes', 'enlaces', 'propuestas', 'calendario'] as const;
type Vista = (typeof VISTAS)[number];
const fecha = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Madrid' });
const dias = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);

/** De cuándo son los datos, siempre a la vista. Rastreo de más de 35 días o Search Console de más de 7: aviso. */
function Fuentes({ s }: { s: ContentMap['sources'] }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Chip tono={!s.crawledAt || dias(s.crawledAt) > 35 ? 'aviso' : 'neutro'}>{s.crawledAt ? `Web leída el ${fecha(s.crawledAt)}` : 'Web sin leer'}</Chip>
      <Chip tono={!s.searchConsoleTo || dias(s.searchConsoleTo) > 7 ? 'aviso' : 'neutro'}>{s.searchConsoleTo ? `Search Console hasta el ${fecha(s.searchConsoleTo)}` : 'Sin Search Console'}</Chip>
      {s.crawlTruncated && <Chip tono="aviso">Lectura incompleta: web muy grande</Chip>}
      {s.crawlRunning && <Chip tono="info">Leyendo la web ahora</Chip>}
      {s.crawlFailed && <Chip tono="mal">La última lectura falló</Chip>}
      {s.buildFailed && <Chip tono="mal">El último cálculo falló</Chip>}
      {s.builtAt && <Chip>Mapa del {fecha(s.builtAt)}</Chip>}
    </div>
  );
}

export default async function ContenidosPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ vista?: string; tipo?: string; intencion?: string; papel?: string }> }) {
  const user = await requirePagePermission('view');
  const [{ projectId }, q] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(projectId)) notFound();
  const vista: Vista = VISTAS.find((v) => v === q.vista) ?? 'mapa';
  const [mapa, canEdit, isAdmin] = await Promise.all([getContentMap(user.tenantId, projectId), checkPermission('edit').then((r) => r.ok), checkPermission('seo').then((r) => r.ok)]);
  if (!mapa) notFound();
  const { sources: s, pages } = mapa;
  const conflictos = vista === 'enlaces' && pages.length ? await getAnchorConflicts(user.tenantId, projectId) : [];
  const quehacer = pages.length ? await getQueHacer(user.tenantId, projectId) : null;
  const base = `/dashboard/projects/${projectId}/contenidos`;
  const n = (t: string) => pages.filter((p) => p.pageType === t).length;
  const filtro = (v: string | undefined, de: Record<string, string>) => (v && Object.hasOwn(de, v) ? v : '');
  const hayDatos = Boolean(s.crawledAt || s.searchConsoleTo);
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="contenidos" />
      <Titulo bajada={pages.length ? `${count(pages.length, 'página', 'páginas')}: ${n('transaccional')} de servicio, ${count(n('articulo'), 'artículo', 'artículos')} y ${n('otra')} de otro tipo.` : undefined} acciones={canEdit && hayDatos ? <ActualizarMapa projectId={projectId} enMarcha={s.building} tipo={pages.length ? 'secundario' : 'principal'} /> : undefined}>
        Mapa de contenidos
      </Titulo>
      <Fuentes s={s} />
      {!pages.length ? (
        s.building ? (
          <Aviso titulo="Preparando el mapa.">Tarda unos minutos.</Aviso>
        ) : hayDatos ? (
          <Vacio titulo="El mapa está por hacer">Pulsa «Actualizar el mapa» y Brain ordenará las páginas.</Vacio>
        ) : (
          <Vacio titulo="Falta leer la web" accion={<Link href={`/dashboard/projects/${projectId}/salud`} className={boton('principal')}>Ir a Salud web</Link>}>Lanza la revisión de la web o conecta Search Console.</Vacio>
        )
      ) : (
        <>
          <Vistas
            etiqueta="Vistas del mapa de contenidos"
            activa={vista}
            items={[
              { key: 'mapa', label: 'Pilares y satélites', href: base },
              { key: 'paginas', label: 'Páginas', href: `${base}?vista=paginas` },
              { key: 'revisar', label: 'Revisar artículos', href: `${base}?vista=revisar`, n: quehacer ? quehacer.retirar.length + quehacer.redirigir.length : 0 },
              { key: 'solapes', label: 'Se pisan', href: `${base}?vista=solapes`, n: mapa.overlaps.filter((o) => o.status === 'abierto').length },
              { key: 'enlaces', label: 'Enlaces', href: `${base}?vista=enlaces`, n: mapa.links.filter((l) => l.status === 'propuesto').length },
              { key: 'propuestas', label: 'Propuestas', href: `${base}?vista=propuestas`, n: mapa.proposals.length },
              { key: 'calendario', label: 'Calendario', href: `${base}?vista=calendario` }
            ]}
          />
          {vista === 'mapa' && <MapaVista mapa={mapa} base={base} />}
          {vista === 'paginas' && <PaginasVista key={`${q.tipo}|${q.intencion}|${q.papel}`} projectId={projectId} paginas={pages} canEdit={canEdit} dirige={isAdmin} inicial={{ tipo: filtro(q.tipo, TYPE_LABEL), intencion: filtro(q.intencion, INTENT_LABEL), papel: filtro(q.papel, ROLE_LABEL) }} />}
          {vista === 'revisar' && quehacer && <RevisarVista projectId={projectId} v={quehacer} canEdit={canEdit} isAdmin={isAdmin} base={base} />}
          {vista === 'solapes' && <SolapesVista projectId={projectId} solapes={mapa.overlaps} canEdit={canEdit} sinBusquedas={!s.searchConsoleTo} />}
          {vista === 'enlaces' && <EnlacesVista projectId={projectId} enlaces={mapa.links} aisladas={pages.filter((p) => p.inlinks === 0 && p.indexable && p.pageType !== 'otra')} conflictos={conflictos} canEdit={canEdit} sinRastreo={!s.crawledAt} />}
          {vista === 'propuestas' && <PropuestasVista projectId={projectId} propuestas={mapa.proposals} aprobadas={mapa.approved} descartadas={mapa.discarded} nombres={Object.fromEntries(pages.map((p) => [p.id, pageName(p)]))} responsable={mapa.articlesOwner} canEdit={canEdit} />}
          {vista === 'calendario' && <CalendarioVista articulos={mapa.approved} projectId={projectId} base={base} />}
        </>
      )}
    </Pantalla>
  );
}
