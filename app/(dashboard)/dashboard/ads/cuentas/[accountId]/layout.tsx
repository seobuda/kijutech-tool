import { Suspense } from 'react';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { AccountHeader, AccountHeaderSkeleton, AccountHeaderTop } from './account-header';
import { cn } from '@/lib/utils';
import { ANCHO_ADS } from '../../_ui/ancho';
import { ExpertAsk } from '../../expert-ask';

// Google Ads v2 · marco de una cuenta (su barra y sus pestañas las pone el layout del módulo): arriba, la miga y lo que esté sin comprobar; al pie, los datos de la cuenta plegados.
// Las dos partes llegan en <Suspense> y nunca tumban la página. Cada página comprueba su permiso y que la cuenta exista.
export default async function AdsAccountLayout({ children, params }: { children: React.ReactNode; params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const id = /^[0-9a-f-]{36}$/i.test(accountId) ? accountId : null;
  const canEdit = id ? (await checkPermission('edit')).ok : false;
  return (
    <>
      {id && (
        <div className={ANCHO_ADS}>
          <Suspense fallback={null}>
            <AccountHeaderTop tenantId={user.tenantId} accountId={id} />
          </Suspense>
          {/* El botón está en la barra de la cuenta; aquí solo vive el panel. */}
          <Suspense fallback={null}>
            <ExpertAsk accountId={id} listenRows hideTrigger />
          </Suspense>
        </div>
      )}
      {children}
      {id && (
        <div className={cn(ANCHO_ADS, 'pb-16')}>
          <Suspense fallback={<AccountHeaderSkeleton />}>
            <AccountHeader tenantId={user.tenantId} accountId={id} canEdit={canEdit} />
          </Suspense>
        </div>
      )}
    </>
  );
}
