import { CrumbLabel } from '@/components/app-shell/crumb-label';
import { Titulo } from '../../../_ui/v2';
import Link from 'next/link';
import { PpcPanel } from './ppc-panel';
import { getPilots } from '@/lib/operaciones/cabina';
import { pilotAccess } from '@/lib/ads/pilot-inbox';
import { roleAllows } from '@/lib/auth/permissions';
import { notFound } from 'next/navigation';
import { PageContainer } from '@/components/ui/page';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { planView } from '@/lib/ads/plan-views';
import { parseVista, PLAN_VISTAS, planHref } from '@/lib/ads/vistas';
import { ViewTabs, type ViewTab } from '../../../view-tabs';
import { PlanBar, planVistaCounts, PlanVistaView } from './plan-view';
import { ExecutionSection } from './execution-section';

export const dynamic = 'force-dynamic';

// Google Ads · Planificación de una cuenta (paso 10 y paso final; diseño «Paso planificacion»). Semáforo de escalado,
// escenarios de presupuesto con rango, y la revisión por secciones del guion de revisión de cuenta (5 margen, 4 dinero,
// anuncios, planificación, 6 terceros), más lo aprendido de lo aplicado. Sin llamadas a Google al pintarse.
// Tanda 2 del piloto PA-PRES-01 (3 dic 2026): cinco vistas con `?vista=` (`PLAN_VISTAS`); la presentación vive en
// `plan-view.tsx`. Aquí, los datos, la barra común de la revisión y las pestañas con su recuento de cosas que mirar.
// «Ver la planificación completa» (Revisión, punto 5) no lleva `vista=` y cae en «Margen».
export default async function AdsPlanPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams?: Promise<{ vista?: string | string[]; resultado?:string; practica?:string; propuesta?:string; operacion?:string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const vista = parseVista(PLAN_VISTAS, (await searchParams)?.vista);
  const auth=await checkPermission('edit');
  const canEdit=auth.ok;
  const raw=(await searchParams)?.practica;
  const practice=typeof raw==='string' && /^(?:[1-9]|[1-5][0-9]|6[0-5])$/.test(raw)?Number(raw):undefined;
  const requested=(await searchParams)?.operacion;
  const operation=typeof requested==='string' && /^[1-9]\d?$/.test(requested)?Number(requested):0;
  const reviewer=vista==='resultados' && auth.ok && pilotAccess({
    userId:user.id,canEdit,isAdmin:roleAllows(auth.roles,'admin'),mine:false,slot:(await getPilots(user.tenantId)).ads
  }).show;
  const v = await planView(user.tenantId, accountId, canEdit && (vista === 'margen' || vista === 'dinero'), vista === 'resultados',reviewer,vista==='resultados'?(await searchParams)?.resultado:undefined);
  if (!v) notFound();
  const proposal=(await searchParams)?.propuesta;
  const source=proposal && canEdit ? v.items.find(i=>i.id===proposal && !i.changedSincePlan && !i.response && !i.measurementIssue && !i.blockedUntil && i.operations?.some(o=>o.id===operation)):undefined;
  const counts = planVistaCounts(v);
  const dataFailed = v.data.some((d) => !d.ok);
  const tabs: ViewTab[] = PLAN_VISTAS.map((x) => ({
    key: x.key,
    label: x.label,
    href: planHref(v.account.id, x.key),
    count: counts[x.key],
    note: x.key === 'ajustes' && dataFailed ? 'un grupo de datos falló' : null,
    warn: x.key === 'ajustes' && dataFailed
  }));
  return (
    <PageContainer className="space-y-3">
      {/* Piloto PA-PRES-01: la cabecera de la cuenta (layout) dice qué cuenta es y si es simulada; volver, las sub-pestañas;
          «Aprendizaje de la agencia», la pestaña del módulo. Aquí, solo la nota de seguridad. */}
      <Titulo>{vista === 'resultados' ? 'Cambios y su resultado' : 'Técnicas y ensayos'}</Titulo>
      <CrumbLabel label={vista === 'resultados' ? 'Cambios y su resultado' : 'Técnicas y ensayos'} />
      {/* ADS-17-PLAN: la nota de seguridad va en la línea de la barra (una fila menos antes de las decisiones). */}
      <PlanBar key={vista} v={v} canEdit={canEdit} vista={vista} />
      <ViewTabs tabs={tabs} active={vista} label="Vistas de la planificación" />
      {canEdit && (vista === 'margen' || vista === 'dinero') && (
        proposal && !source ? <p role="status" className="text-sm text-warning-strong">La propuesta ya no está disponible. Actualiza la revisión antes de continuar.</p> :
        <PpcPanel key={`${v.account.id}:${vista}:${operation}:${source?.id}`} campaignId={source?.campaignId} allowed={source?[operation]:undefined} source={source && {title:source.title,lines:source.lines}} accountId={v.account.id} name={v.account.name} simulated={v.account.simulated} initial={operation} />
      )}
      {canEdit && !v.account.simulated && (vista==='margen' || vista==='dinero') && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Negativas aplicadas, incidencias web y conversiones del CRM</summary>
          <ul className="mt-2 space-y-2">
            <li><Link className="underline" href={`/dashboard/ads/cuentas/${accountId}/terminos?vista=lote#aplicar`}>Revisar el historial y deshacer negativas propias</Link></li>
            <li>{auth.ok && roleAllows(auth.roles,'admin') ? <Link className="underline" href="/dashboard/ads/ajustes?vista=avanzado#propuestas">Revisar propuestas de pausa o reanudación por caída de la web</Link> :
              'Si la web falla, pide al responsable que revise la pausa desde el hallazgo de la cuenta. Solo administración puede confirmar la pausa o la reanudación.'}</li>
            {v.account.clientId ? <>
              <li><Link className="underline" href={`/dashboard/ads/leads/${v.account.clientId}?vista=seguimiento`}>Comprobar leads cualificados, ventas y su envío a Google</Link></li>
              <li><Link className="underline" href={`/dashboard/ads/leads/${v.account.clientId}?vista=embudo`}>Revisar las etapas del embudo del cliente</Link></li>
            </> : <li>Vincula la cuenta a un cliente para revisar su embudo y sus conversiones.</li>}
          </ul>
        </details>
      )}
      {/* ADS-17-EXECUI: ensayo plegado donde se deciden presupuesto, puja y horario. Solo quien edita; sin efectos. */}
      {canEdit && (vista === 'margen' || vista === 'dinero') && <ExecutionSection practice={practice} tenantId={user.tenantId} accountId={v.account.id} checks={v.checks} />}
      <PlanVistaView v={v} canEdit={canEdit} vista={vista} />
    </PageContainer>
  );
}
