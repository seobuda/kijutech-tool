import { Titulo } from '../../../_ui/v2';
import { PaginaAds } from '../../../_ui/pagina';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { getAccount } from '@/lib/ads/store';
import { getAdsGhlConfigAction } from '@/lib/ads/ghl/actions';
import { AccountForms } from './account-forms';
import { RequestReview } from '../../../_piloto/review-request';

export default async function Integrations({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(accountId)) notFound();
  const account = await getAccount(user.tenantId, accountId);
  if (!account || account.simulated) notFound();
  if (!account.clientId) {
    const admin = (await checkPermission('admin')).ok;
    return <PaginaAds lectura className="space-y-3">
      <Titulo>Integraciones · GoHighLevel</Titulo>
      <p>Para elegir formularios, la cuenta tiene que estar vinculada a la ficha del cliente.</p>
      {admin ? <Link className="underline" href={`/dashboard/ads/alta?cuenta=${account.id}`}>Vincular el cliente</Link>
        : account.tracked && (await checkPermission('edit')).ok && <RequestReview kind="vinculo" sourceId={account.id}/>}
      <Link className="block text-sm underline" href={`/dashboard/ads/cuentas/${account.id}`}>Volver al resumen</Link>
    </PaginaAds>;
  }
  const clientId = account.clientId;
  const [config, admin, edit] = await Promise.all([getAdsGhlConfigAction(clientId),checkPermission('admin'),checkPermission('edit')]);
  const view = config.ok ? config.view : null;
  return <PaginaAds lectura className="space-y-4">
    <Link className="text-sm underline" href={`/dashboard/ads/cuentas/${account.id}`}>Volver al resumen</Link>
    <Titulo>Integraciones · GoHighLevel</Titulo>
    {view && view.accounts.some(a=>a.id===account.id)
      ? <AccountForms key={JSON.stringify([account.id,clientId,view.version,view.forms,view.connection.status])}
          accountId={account.id} clientId={clientId} admin={admin.ok} edit={edit.ok}
          status={view.connection.status} blocked={!!view.orphanMappings.length || view.connection.formsTruncated}
          version={view.version} forms={view.forms.filter(f=>!f.mapped || f.accountId===account.id)}
          campaigns={view.campaigns.filter(c=>c.accountId===account.id)} />
      : <p role="alert">{config.ok ? 'Cuenta no disponible.' : config.error}</p>}
    {view && !view.connection.status && !admin.ok && edit.ok && account.tracked && <RequestReview kind="vinculo" sourceId={account.id}/>}
    <Link className="inline-block text-sm underline" href={`/dashboard/ads/leads/${clientId}?vista=formularios`}>Ver reparto del cliente y simular envíos</Link>
  </PaginaAds>;
}
