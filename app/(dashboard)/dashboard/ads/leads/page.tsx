import Link from 'next/link';
import { ArrowLeft, BookOpen, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { leadsOverview } from '@/lib/ads/lead-views';
import { planView } from '@/lib/ads/lead-measure';
import { LeadsOverviewView } from './leads-overview';

export const dynamic = 'force-dynamic';

// Google Ads · Leads (paquete D; diseño «Paso leads»): los dos interruptores (consulta legal y cliente autorizado), el
// sector sensible, la captura del identificador de clic, la lista semanal, la calidad del lead, el saneamiento de la
// medición y la subida a Google. Todo apagado por defecto. Sin llamadas a Google ni a GoHighLevel para pintarse.
export default async function AdsLeadsPage() {
  const user = await requirePagePermission('view');
  const [view, plan, canEdit, isAdmin, isSuper] = await Promise.all([
    leadsOverview(user.tenantId),
    planView(user.tenantId),
    checkPermission('edit').then((r) => r.ok),
    checkPermission('admin').then((r) => r.ok),
    checkPermission('users').then((r) => r.ok)
  ]);
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Megaphone}
        title="Leads y medición"
        description="Qué contactos de Google Ads acaban siendo clientes: captura del identificador de clic, lista semanal al cliente, calidad del lead, saneamiento de la medición y subida a Google. Apagado hasta marcar la consulta legal y autorizar a cada cliente."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/leads/guia">
                <BookOpen aria-hidden /> Guía de instalación
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads">
                <ArrowLeft aria-hidden /> Volver a Google Ads
              </Link>
            </Button>
          </>
        }
      />
      <LeadsOverviewView view={view} plan={plan} canEdit={canEdit} isAdmin={isAdmin} isSuper={isSuper} />
    </PageContainer>
  );
}
