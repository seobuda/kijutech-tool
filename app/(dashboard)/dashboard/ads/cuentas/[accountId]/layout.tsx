import { Suspense } from 'react';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { AdsAccountTabs } from '../../ads-tabs';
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
          {/* E9c (2 dic): «Pregunta a la IA» junto a las sub-pestañas, en todas las secciones de la cuenta. */}
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <AdsAccountTabs accountId={id} />
            </div>
            <Suspense fallback={null}>
              <ExpertAsk accountId={id} listenRows />
            </Suspense>
          </div>
        </div>
      )}
      {children}
    </>
  );
}
