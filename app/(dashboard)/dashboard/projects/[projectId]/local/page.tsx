// Proyecto → Local (SEO parte 5a, 26 nov 2026): la ficha de Google del cliente (identificada y vigilada), sus reseñas
// frente a la competencia. El programa de reseñas vive en Estrategia. Datos de DataForSEO (Google Places no permite guardarlos).
import { notFound } from 'next/navigation';
import { Pantalla, Titulo } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getLocalView } from '@/lib/seo/local/view';
import { getDossierView } from '@/lib/seo/expediente/view';
import { ProjectSeoNav } from '../seo-nav';
import { LocalPanel } from './local-panel';
import { GeogridPanel } from './geogrid-panel';
import { getGeogridView } from '@/lib/seo/local/geogrid-view';
import { getCitasView } from '@/lib/seo/local/citas-view';
import { CitasPanel } from './citas-panel';
import { pickView, SubNav } from '../sub-nav';
import { paginasDeVenta } from '@/lib/seo/prepara/datos';
import { ultimo } from '@/lib/seo/prepara/prepara';
import { Publicacion } from './publicacion';

export default async function LocalPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ vista?: string }> }) {
  const vista = pickView((await searchParams).vista, ['ficha', 'mapa', 'citas'] as const);
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [view, canEdit, dossier, grid, citas] = await Promise.all([getLocalView(user.tenantId, projectId), checkPermission('edit').then((r) => r.ok), getDossierView(user.tenantId, projectId), getGeogridView(user.tenantId, projectId), getCitasView(user.tenantId, projectId)]);
  if (!view || !dossier) notFound();
  const publicar = vista === 'ficha' && view.clientId && canEdit ? await Promise.all([paginasDeVenta(user.tenantId, projectId), ultimo(user.tenantId, projectId, 'publicacion')]).catch((e) => (console.error('[seo] publicación de la ficha:', e instanceof Error ? e.message : e), null)) : null;
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="local" />
      <Titulo>Ficha local</Titulo>
      <SubNav
        base={`/dashboard/projects/${projectId}/local`}
        active={vista}
        items={[
          { key: 'ficha', label: 'Ficha, reseñas y competencia' },
          { key: 'mapa', label: 'Mapa por zonas' },
          { key: 'citas', label: 'Teléfonos antiguos y directorios', count: citas.oldNap.length, alert: true }
        ]}
      />
      {vista === 'ficha' && <LocalPanel projectId={projectId} view={view} canEdit={canEdit} />}
      {publicar && <Publicacion projectId={projectId} paginas={publicar[0]} inicial={publicar[1]} />}
      {vista === 'mapa' && (view.client ? <GeogridPanel projectId={projectId} grid={grid} canEdit={canEdit} /> : <p className="text-sm text-muted-foreground">Primero hay que confirmar su ficha de Google (vista «Ficha»).</p>)}
      {vista === 'citas' && !view.clientId && <p className="text-sm text-muted-foreground">El proyecto no tiene cliente: edítalo y elige el cliente para buscar sus teléfonos antiguos y sus directorios.</p>}
      {vista === 'citas' && view.clientId && <CitasPanel projectId={projectId} citas={citas} canEdit={canEdit} name={view.client?.snap?.title ?? dossier.project.clientName ?? dossier.project.name} category={view.client?.snap?.category ?? null} projectPath={`/dashboard/projects/${projectId}`} />}
    </Pantalla>
  );
}
