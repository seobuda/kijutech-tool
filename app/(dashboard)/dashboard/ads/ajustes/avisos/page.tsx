import Link from 'next/link';
import { ArrowLeft, BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { requirePagePermission } from '@/lib/auth/permissions';
import { avisosAdminView } from '@/lib/ads/avisos-views';
import { AvisosTareasView } from './avisos-tareas-view';

export const dynamic = 'force-dynamic';

// Google Ads · Ajustes → Avisos y tareas (solo admin; 29 nov 2026, diseño v2 punto 7): quién recibe cada tipo de aviso y
// por dónde, el parte de cada persona, qué tipos crean tarea (con aprobación o automática), qué tramo le falta a cada
// persona, la vista previa de la última semana (sin enviar nada) y «Enviarme una prueba» (solo a uno mismo).
export default async function AdsAvisosPage() {
  const user = await requirePagePermission('admin');
  const view = await avisosAdminView(user.tenantId, user.id);
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={BellRing}
        title="Google Ads · Avisos y tareas"
        description="Quién recibe cada aviso de Google Ads y por dónde, y qué avisos crean una tarea en ClickUp (con tu aprobación o solos). Sin tocar nada, todo va al dueño por Telegram como hasta ahora; un aviso que nadie pueda recibir va siempre al dueño."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/ajustes">
              <ArrowLeft aria-hidden /> Volver a Ajustes
            </Link>
          </Button>
        }
      />
      {!view.hasDirectory ? (
        <EmptyState icon={BellRing} title="El equipo no está disponible" description="No se puede leer el equipo (fichas de Operaciones). Mientras tanto, los avisos siguen yendo al dueño por Telegram." />
      ) : (
        <AvisosTareasView view={view} />
      )}
    </PageContainer>
  );
}
