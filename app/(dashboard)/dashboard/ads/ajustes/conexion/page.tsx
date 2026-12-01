import Link from 'next/link';
import { ArrowLeft, Plug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { getTenantRoleNames, requirePagePermission, roleAllows } from '@/lib/auth/permissions';
import { loadPublicSettings } from '@/lib/ads/settings';
import { oauthPickerView } from '@/lib/ads/oauth-discovery';
import { OAUTH_MESSAGES, oauthErrorCode } from '@/lib/ads/oauth';
import { quotaView } from '@/lib/ads/quota-view';
import { ConexionView } from './conexion-view';

export const dynamic = 'force-dynamic';

// Google Ads · Ajustes → Conexión con Google (30 nov 2026). Guía paso a paso para crear el cliente OAuth PROPIO de Google
// Ads, «Conectar con Google» con el correo de Enric, la lista de cuentas que ve ese correo (con buscador y casillas) y
// «Guardar conexión». La ven los administradores; solo el superadministrador conecta, desconecta y elige (el servidor lo
// comprueba). Nunca llega al navegador un secreto ni un token.
export default async function AdsConexionPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const user = await requirePagePermission('admin');
  const canManage = roleAllows(await getTenantRoleNames(user.id), 'users');
  const [settings, picker, quota, sp] = await Promise.all([loadPublicSettings(user.tenantId), oauthPickerView(user.tenantId), quotaView(user.tenantId), searchParams]);
  const code = sp?.google ? oauthErrorCode(sp.google) : null;
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Plug}
        title="Conexión con Google"
        description="La herramienta entra en Google Ads con tu correo de Google y solo lee. Eliges qué cuentas de clientes sigue; recuerda desde qué MCC (o directamente) se entra a cada una. Ningún cambio en Google Ads sin que una persona lo confirme."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/ads/ajustes">
              <ArrowLeft aria-hidden /> Volver a Ajustes
            </Link>
          </Button>
        }
      />
      <ConexionView settings={settings} picker={picker} canManage={canManage} flash={code ? OAUTH_MESSAGES[code] : null} activation={{ today: quota.activation.today, left: Math.max(0, quota.forecast.budget - quota.forecast.used), budget: quota.forecast.budget }} />
    </PageContainer>
  );
}
