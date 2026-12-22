import { Suspense } from 'react';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { AccountHeader, AccountHeaderSkeleton } from './account-header';
import { ExpertAsk } from '../../expert-ask';

// Google Ads · marco de una cuenta (U16; piloto PA-PRES-01, 1 dic 2026). Encima de las sub-pestañas (Resumen · Datos ·
// Términos · Planificación · Mes e informe · Acuerdo), la cabecera persistente de la cuenta: nombre, número copiable, nivel,
// «Abrir Google Ads», cliente, frescura y próxima revisión, en las seis. La cabecera llega en <Suspense> (las pestañas
// salen al instante) y nunca tumba la página. Cada página sigue comprobando su permiso y que la cuenta exista.
export default async function AdsAccountLayout({ children, params }: { children: React.ReactNode; params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const id = /^[0-9a-f-]{36}$/i.test(accountId) ? accountId : null;
  const canEdit = id ? (await checkPermission('edit')).ok : false;
  return (
    <>
      {id && (
        <div className="mx-auto w-full max-w-[1400px] px-4 pt-3 lg:px-8">
          <Suspense fallback={<AccountHeaderSkeleton />}>
            <AccountHeader tenantId={user.tenantId} accountId={id} canEdit={canEdit} />
          </Suspense>
          {/* El botón está en el pie del menú de la cuenta; aquí solo vive el panel. */}
          <Suspense fallback={null}>
            <ExpertAsk accountId={id} listenRows hideTrigger />
          </Suspense>
        </div>
      )}
      {children}
    </>
  );
}
