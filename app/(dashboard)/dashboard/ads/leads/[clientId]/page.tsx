import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { clientLeadsView } from '@/lib/ads/lead-views';
import { clientNames } from '@/lib/ads/store';
import { getAdsGhlConfigAction } from '@/lib/ads/ghl/actions';
import { parseVista, type VistaDef } from '@/lib/ads/vistas';
import { ViewTabs, type ViewTab } from '../../view-tabs';
import { ClientLeads } from './client-leads';
import { GhlView, type GhlInitial } from './ghl-view';
import { OpportunitiesView } from './opportunities-view';
import { StagesView } from './stages-view';

export const dynamic = 'force-dynamic';

// ADS-17-UXNAV (17 dic 2026): tres vistas exclusivas con `?vista=` (regla PA-PRES-01, «una vista, una pregunta»), en vez de
// tres grupos apilados con saltos por ancla. Cada vista pide solo sus datos: Seguimiento, la lista de leads y su calidad;
// Embudo y Formularios, solo el nombre del cliente (de su tenant) y sus propias acciones con permiso en el servidor.
// Sin export: un page.tsx de Next solo exporta lo que el framework espera.
const LEADS_VISTAS = [
  { key: 'seguimiento', label: 'Seguimiento', question: '¿Qué leads llegan, de qué calidad y cuáles acaban en cliente?' },
  { key: 'embudo', label: 'Embudo', question: '¿En qué etapa del CRM está cada contacto y qué vuelve a Google?' },
  { key: 'formularios', label: 'Formularios', question: '¿Qué formulario de GoHighLevel cuenta para qué cuenta y campaña?' }
] as const satisfies readonly VistaDef[];
type LeadsVista = (typeof LEADS_VISTAS)[number]['key'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dirección de una vista (la primera sin parámetro, como en el resto de Ads). */
function leadsHref(clientId: string, vista: LeadsVista): string {
  const base = `/dashboard/ads/leads/${encodeURIComponent(clientId)}`;
  return vista === LEADS_VISTAS[0].key ? base : `${base}?vista=${vista}`;
}

// Google Ads · leads de un cliente: interruptores, captura (MED-05, MED-15), lista semanal, leads de 90 días con sus
// marcas, calidad del lead y subida a Google (admin); embudo del CRM y oportunidades; reparto de formularios de
// GoHighLevel. Los identificadores de clic nunca llegan al navegador.
export default async function AdsClientLeadsPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams?: Promise<{ vista?: string | string[] }> }) {
  const user = await requirePagePermission('view');
  const { clientId: rawId } = await params;
  const vista = parseVista(LEADS_VISTAS, (await searchParams)?.vista);
  // Un id mal formado no llega a la base; en minúsculas para que coincida con la clave que devuelve.
  if (!UUID.test(rawId)) notFound();
  const clientId = rawId.toLowerCase();
  const [canEdit, isAdmin, isSuper] = await Promise.all([checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok), checkPermission('users').then((r) => r.ok)]);

  let clientName: string | undefined;
  let content: ReactNode;
  if (vista === 'seguimiento') {
    const view = await clientLeadsView(user.tenantId, clientId, isAdmin);
    if (!view) notFound();
    clientName = view.client.name;
    content = <ClientLeads view={view} canEdit={canEdit} isSuper={isSuper} />;
  } else {
    // Solo el nombre, filtrado por tenant: sin la lista de 90 días ni los costes, que esta vista no usa.
    clientName = (await clientNames(user.tenantId, [clientId])).get(clientId);
    if (!clientName) notFound();
    if (vista === 'embudo') {
      content = (
        <>
          <StagesView clientId={clientId} isAdmin={isAdmin} />
          <OpportunitiesView clientId={clientId} canEdit={canEdit} />
        </>
      );
    } else {
      // ADS-17-GHLUI: la acción comprueba de nuevo permiso, tenant y cliente en el servidor.
      const ghlRes = await getAdsGhlConfigAction(clientId);
      const ghl: GhlInitial = ghlRes.ok ? { ok: true, view: ghlRes.view } : { ok: false, error: ghlRes.error };
      content = <GhlView clientId={clientId} initial={ghl} canEdit={canEdit} isAdmin={isAdmin} />;
    }
  }

  const tabs: ViewTab[] = LEADS_VISTAS.map((x) => ({ key: x.key, label: x.label, href: leadsHref(clientId, x.key) }));
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Megaphone}
        title={`Leads · ${clientName}`}
        description="Qué contactos de este cliente acaban siendo clientes, y si el identificador de clic llega bien."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/leads">
              <ArrowLeft aria-hidden /> Volver a Leads
            </Link>
          </Button>
        }
      />
      <ViewTabs tabs={tabs} active={vista} label="Vistas de los leads del cliente" />
      <h2 className="sr-only">{LEADS_VISTAS.find((x) => x.key === vista)?.label}</h2>
      <div id={`leads-${vista}`} data-vista={vista} className="space-y-6">
        {content}
      </div>
    </PageContainer>
  );
}
