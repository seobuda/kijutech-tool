import Link from 'next/link';
import { ArrowLeft, BellRing, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { requirePagePermission } from '@/lib/auth/permissions';
import { previewView } from '@/lib/ads/previa';
import { PreviaView } from './previa-view';

export const dynamic = 'force-dynamic';

// Google Ads · Ajustes → Vista previa de los avisos (solo admin; tanda 6, punto 6.1). La puerta para encender avisos:
// con la repetición de 90 días y el reparto de «Avisos y tareas», qué le habría llegado a cada persona por cada regla, y
// para cada cambio de umbral, qué avisos se habrían perdido (con las marcas «era real» y los casos de oro). No envía nada.
export default async function AdsPreviaPage() {
  const user = await requirePagePermission('admin');
  const view = await previewView(user.tenantId);
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Eye}
        title="Google Ads · Vista previa de los avisos"
        description="Antes de encender los avisos: qué le habría llegado a cada persona en los últimos 90 días con el reparto guardado, y qué avisos perderías si cambias un umbral. No se envía nada ni se cambia ningún umbral."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/ajustes/avisos">
                <BellRing aria-hidden /> Avisos y tareas
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/ajustes">
                <ArrowLeft aria-hidden /> Volver a Ajustes
              </Link>
            </Button>
          </div>
        }
      />
      <PreviaView view={view} />
    </PageContainer>
  );
}
