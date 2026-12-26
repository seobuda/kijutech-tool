// Proyecto → Expediente (Hito 1 SEO, 23 nov 2026). Lo que el sistema sabe del negocio, cada dato con su origen y su
// confianza: se recoge solo (ficha, web, archivo de Internet, Search Console) y una persona confirma, no escribe.
import { notFound } from 'next/navigation';
import { Pantalla, Titulo } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getDossierView } from '@/lib/seo/expediente/view';
import { dossierQuestionsSummary } from '@/lib/seo/preguntas/preguntas';
import { BUSINESS_TYPES } from '@/lib/core/business-types';
import { ProjectSeoNav } from '../seo-nav';
import { DossierPanel } from './dossier-panel';
import { PuestaEnMarcha } from './puesta-en-marcha';
import { projectReadiness } from '@/lib/seo/alta/alta';

export default async function ExpedientePage({ params }: { params: Promise<{ projectId: string }> }) {
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [view, canEdit, questions, ready] = await Promise.all([getDossierView(user.tenantId, projectId), checkPermission('edit').then((r) => r.ok), dossierQuestionsSummary(user.tenantId, projectId), projectReadiness(user.tenantId, projectId)]);
  if (!view) notFound();
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="expediente" />
      <Titulo contexto={view.project.name}>Expediente</Titulo>
      {ready && view.project.clientId && <PuestaEnMarcha projectId={projectId} items={ready.items} done={ready.done} total={ready.total} canEdit={canEdit} audited={ready.items.find((i) => i.key === 'auditoria')?.ok ?? false} proposing={view.proposing} />}
      <DossierPanel view={view} canEdit={canEdit} businessTypes={BUSINESS_TYPES} questions={questions} />
    </Pantalla>
  );
}
