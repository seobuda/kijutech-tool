// Proyecto → Autoridad (SEO parte 10, 27 nov 2026; docs/DISENO-SEO-CIERRE.md §B): enlaces del cliente frente a su
// competencia confirmada, dominios nuevos y perdidos, y webs que enlazan a la competencia y no al cliente (huecos).
import { notFound } from 'next/navigation';
import { Pantalla, Titulo } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getAutoridadView } from '@/lib/seo/autoridad/autoridad';
import { getDossierView } from '@/lib/seo/expediente/view';
import { ProjectSeoNav } from '../seo-nav';
import { AutoridadPanel } from './autoridad-panel';

export default async function AutoridadPage({ params }: { params: Promise<{ projectId: string }> }) {
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [dossier, view, canEdit, isAdmin] = await Promise.all([
    getDossierView(user.tenantId, projectId),
    getAutoridadView(user.tenantId, projectId),
    checkPermission('edit').then((r) => r.ok),
    checkPermission('admin').then((r) => r.ok)
  ]);
  if (!dossier) notFound();
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="autoridad" />
      <Titulo contexto={dossier.project.name} bajada="Enlaces frente a la competencia confirmada. Estimación de DataForSEO, no la lista completa.">Autoridad</Titulo>
      <AutoridadPanel projectId={projectId} view={view} canEdit={canEdit} isAdmin={isAdmin} />
    </Pantalla>
  );
}
