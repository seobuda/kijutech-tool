// Proyecto → Posiciones (SEO parte 4, 26 nov 2026): la posición real en Google de las búsquedas que se siguen, cada
// semana, con el mapa (paquete local), el AI Overview y la cuota de visibilidad frente a la competencia confirmada.
import { notFound } from 'next/navigation';
import { Pantalla, Titulo } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getPositionsView } from '@/lib/seo/posiciones/view';
import { getDossierView } from '@/lib/seo/expediente/view';
import { ProjectSeoNav } from '../seo-nav';
import { PosicionesPanel } from './posiciones-panel';

export default async function PosicionesPage({ params }: { params: Promise<{ projectId: string }> }) {
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [view, canEdit, dossier] = await Promise.all([getPositionsView(user.tenantId, projectId), checkPermission('edit').then((r) => r.ok), getDossierView(user.tenantId, projectId)]);
  if (!view || !dossier) notFound();
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="posiciones" />
      <Titulo contexto={dossier.project.name} bajada="Google real cada semana, desde su zona y en móvil.">Posiciones</Titulo>
      <PosicionesPanel projectId={projectId} view={view} canEdit={canEdit} />
    </Pantalla>
  );
}
