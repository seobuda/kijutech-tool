import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { clientLeadsView } from '@/lib/ads/lead-views';
import { ClientLeads } from './client-leads';

export const dynamic = 'force-dynamic';

// Google Ads · leads de un cliente: interruptores, captura (MED-05, MED-15), lista semanal, leads de 90 días con sus
// marcas, calidad del lead y subida a Google (admin). Los identificadores de clic nunca llegan al navegador.
export default async function AdsClientLeadsPage({ params }: { params: Promise<{ clientId: string }> }) {
  const user = await requirePagePermission('view');
  const { clientId } = await params;
  const [canEdit, isAdmin, isSuper] = await Promise.all([checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok), checkPermission('users').then((r) => r.ok)]);
  const view = await clientLeadsView(user.tenantId, clientId, isAdmin);
  if (!view) notFound();
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Megaphone}
        title={`Leads · ${view.client.name}`}
        description="Qué contactos de este cliente acaban siendo clientes, y si el identificador de clic llega bien."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/leads">
              <ArrowLeft aria-hidden /> Volver a Leads
            </Link>
          </Button>
        }
      />
      <ClientLeads view={view} canEdit={canEdit} isSuper={isSuper} />
    </PageContainer>
  );
}
