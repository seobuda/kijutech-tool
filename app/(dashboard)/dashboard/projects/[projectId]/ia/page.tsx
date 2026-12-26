// Proyecto → IA (SEO parte 11, 27 nov 2026; docs/DISENO-SEO-CIERRE.md §A): si ChatGPT, Gemini, Google (modo IA) y
// Perplexity recomiendan al cliente o a su competencia ante las preguntas de compra que se siguen. Tres muestras al mes.
import { notFound } from 'next/navigation';
import { Pantalla, Titulo } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getAiPanelView } from '@/lib/seo/panel-ia/panel';
import { getDossierView } from '@/lib/seo/expediente/view';
import { ProjectSeoNav } from '../seo-nav';
import { IaPanel } from './ia-panel';

export default async function IaPage({ params }: { params: Promise<{ projectId: string }> }) {
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [dossier, view, canEdit] = await Promise.all([getDossierView(user.tenantId, projectId), getAiPanelView(user.tenantId, projectId), checkPermission('edit').then((r) => r.ok)]);
  if (!dossier) notFound();
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="ia" />
      <Titulo contexto={dossier.project.name} bajada="Tres consultas al mes a cada IA: es una muestra, no una verdad.">Asistentes de IA</Titulo>
      <IaPanel projectId={projectId} view={view} canEdit={canEdit} />
    </Pantalla>
  );
}
