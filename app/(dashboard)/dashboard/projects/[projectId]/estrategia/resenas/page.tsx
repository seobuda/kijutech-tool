// Estrategia SEO → Reseñas (26 dic 2026): recomendación aparte de las apuestas. La página solo carga; el panel es de Ficha local.
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { Fallo, Pantalla, Titulo } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getReviewProgram } from '@/lib/seo/resenas/programa';
import { ResenasPanel } from '../../local/resenas-panel';
import { ultimo } from '@/lib/seo/prepara/prepara';
import { ProjectSeoNav } from '../../seo-nav';
import { ResponderResena } from './responder';

export const metadata = { title: 'Reseñas · Estrategia SEO' };

export default async function ResenasPage({ params }: { params: Promise<{ projectId: string }> }) {
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1);
  if (!p) notFound();
  const [program, canEdit, respuesta] = await Promise.all([
    getReviewProgram(user.tenantId, projectId).catch((e) => { console.error('[seo] reseñas:', e instanceof Error ? e.message : e); return null; }),
    checkPermission('edit').then((r) => r.ok),
    ultimo(user.tenantId, projectId, 'resena').catch(() => null)
  ]);
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="resenas" />
      <Titulo bajada="Recomendado, aparte de las apuestas: las pide el cliente.">Reseñas</Titulo>
      {program ? <ResenasPanel projectId={projectId} program={program} canEdit={canEdit} /> : <Fallo que="las reseñas" href={`/dashboard/projects/${projectId}/estrategia/resenas`} />}
      {canEdit && <ResponderResena projectId={projectId} inicial={respuesta} />}
    </Pantalla>
  );
}
