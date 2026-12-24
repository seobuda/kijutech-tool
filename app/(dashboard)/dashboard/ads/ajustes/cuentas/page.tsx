import Link from 'next/link';
import { ArrowLeft, ClipboardList, Plug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/page';
import { PaginaAds } from '../../_ui/pagina';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { requirePagePermission } from '@/lib/auth/permissions';
import { altaView } from '@/lib/ads/alta';
import { ViewTabs } from '../../view-tabs';
import { AltaView } from './alta-view';

export const dynamic = 'force-dynamic';

// Google Ads · Ajustes → Cuentas: completar las fichas (alta en bloque, 11 dic 2026). Las cuentas descubiertas con lo que
// le falta a su ficha (cliente, gestor, código postal y CPL máximo), una propuesta calculada solo con lo ya guardado (sin
// IA ni Google) y «Aplicar a las seleccionadas» con confirmación. Solo admin (vincular y seguir lo son). Nada escribe en
// Google Ads. Filtro en la dirección: `?ver=todas`.
export default async function AdsAltaCuentasPage({ searchParams }: { searchParams?: Promise<{ ver?: string }> }) {
  const user = await requirePagePermission('admin');
  const sp = (await searchParams) ?? {};
  const all = sp.ver === 'todas';
  const view = await altaView(user.tenantId);
  const pending = view.rows.filter((r) => r.incomplete);
  const rows = all ? view.rows : pending;
  return (
    <PaginaAds className="space-y-5">
      <PageHeader
        icon={ClipboardList}
        title="Cuentas: completar las fichas"
        description="Lo que le falta a cada cuenta para empezar a vigilarla (cliente, gestor de Google Ads, código postal del local principal y CPL máximo), con una propuesta calculada solo con lo que ya está guardado: el nombre de la cuenta y el dominio de sus anuncios frente a las fichas de los clientes. Nada se guarda hasta pulsar «Aplicar a las seleccionadas», y nada se escribe en Google Ads."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/ajustes">
              <ArrowLeft aria-hidden /> Volver a Ajustes
            </Link>
          </Button>
        }
      />
      {view.rows.length === 0 ? (
        <EmptyState
          icon={Plug}
          title="Aún no hay cuentas descubiertas"
          description="Las cuentas llegan solas desde Google cuando la herramienta está conectada. Conéctala (o elige las cuentas) y vuelve aquí."
          action={
            <Button asChild size="sm">
              <Link href="/dashboard/ads/ajustes/conexion">Conexión con Google</Link>
            </Button>
          }
        />
      ) : (
        <>
          <ViewTabs
            label="Qué cuentas ver"
            active={all ? 'todas' : 'pendientes'}
            tabs={[
              { key: 'pendientes', label: 'Por completar', href: '/dashboard/ads/ajustes/cuentas', count: pending.length },
              { key: 'todas', label: 'Todas', href: '/dashboard/ads/ajustes/cuentas?ver=todas', count: view.rows.length }
            ]}
          />
          <AltaView key={all ? 'todas' : 'pendientes'} view={view} rows={rows} showingAll={all} />
        </>
      )}
    </PaginaAds>
  );
}
