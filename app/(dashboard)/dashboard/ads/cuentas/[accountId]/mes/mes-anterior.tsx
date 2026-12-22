import { ViewSelect } from '../../../_ui/view-select';
import { notFound } from 'next/navigation';
import { pendingReportDecision } from '@/lib/ads/revision-store';
import { MessageDecisionCard } from '@/app/(dashboard)/dashboard/para-ti/decision-cards';
import { approveReport, rejectReport } from './decision-actions';
import { PageContainer } from '@/components/ui/page';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { monthView } from '@/lib/ads/revision-views';
import { MES_VISTAS, mesHref, parseVista } from '@/lib/ads/vistas';
import { RefreshButton } from '../revision-ui';
import { ViewTabs, type ViewTab } from '../../../view-tabs';
import { MesView, mesTabNotes } from './mes-view';



// Google Ads · mes de una cuenta (paso 7): cierre de mes con cuadre y propuesta de presupuestos (INF-07), previsión con
// rango y el error publicado de las anteriores (PLAN-01), registro de valor (AGE-04), informe al cliente (INF-03: borrador
// que revisa y pasa a aprobación una persona; la herramienta no envía nada), ficha de reunión (INF-08) y minutos.
// 5C: sin «P10-P90» ni «Día −5» a la vista; formato común; sin «Volver a la cuenta» (lo hacen las sub-pestañas, F9).
// Tanda 2 del piloto PA-PRES-01 (3 dic 2026): dos vistas con `?vista=` (`MES_VISTAS`): «Cierre» (por defecto) e «Informe
// al cliente». La presentación vive en `mes-view.tsx`; aquí, los datos, la barra de mes y las pestañas. El mes elegido
// viaja con la vista y la vista con el mes (`mesHref`). Los formularios con cambios sin guardar frenan el cambio de vista
// (marcador `data-sin-guardar`, lo lee `ViewTabs`).
/** Pantalla anterior de Mes e informe, entera: no tiene ruta propia; la nueva reutiliza sus piezas. */
export async function MesAnterior({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ mes?: string; vista?: string | string[] }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const sp = await searchParams;
  const mes = typeof sp.mes === 'string' ? sp.mes : null;
  const vista = parseVista(MES_VISTAS, sp.vista);
  const canEdit = (await checkPermission('edit')).ok;
  const v = await monthView(user.tenantId, accountId, mes);
  if (!v) notFound();
  const review = vista==='informe' && v.report.status==='en_aprobacion' && v.report.messageStatus==='pendiente_aprobacion'
    && !v.computed.blockedReason && !v.simulated && (await checkPermission('admin')).ok;
  // R2: con el mes sin madurar o incompleto el informe se puede leer, pero no se ofrece aprobarlo (el servidor lo vuelve a comprobar).
  const blockedReason = v.computed.blockedReason;
  const decision = review && !blockedReason ? await pendingReportDecision(user.tenantId,v.accountId,v.month).catch(()=>null) : null;
  // El mes solo va en la dirección si el usuario eligió uno (sin él, la pantalla abre el último mes terminado).
  const chosen = mes ? v.month : null;
  const notes = mesTabNotes(v);
  const tabs: ViewTab[] = [
    { key: 'cierre', label: 'Cierre', href: mesHref(v.accountId, 'cierre', chosen), note: notes.cierre, warn: notes.cierreWarn },
    { key: 'informe', label: 'Informe al cliente', href: mesHref(v.accountId, 'informe', chosen), note: notes.informe }
  ];
  return (
    <PageContainer className="space-y-4">
      {/* Piloto PA-PRES-01: la cabecera de la cuenta (layout) dice qué cuenta es y si es simulada. Barra de la vista: el mes
          y la acción propia de esta pantalla. */}
      <h2 className="sr-only">
        Mes e informe · {v.monthLabel} · {MES_VISTAS.find((x) => x.key === vista)?.label}
      </h2>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <ViewSelect label="Mes" value={v.month} options={v.months.map(m=>({
          value:m.value, label:m.label, href:mesHref(v.accountId, vista, m.value)
        }))}/>
        {canEdit && <RefreshButton accountId={v.accountId} />}
      </div>
      <ViewTabs tabs={tabs} active={vista} label="Vistas del mes e informe" />
      <MesView v={v} canEdit={canEdit} vista={vista} approval={review ? decision
        ? <ul><MessageDecisionCard key={decision.fingerprint} c={decision}
            approveAction={approveReport.bind(null,v.accountId,v.month,decision.fingerprint)}
            rejectAction={rejectReport.bind(null,v.accountId,v.month,decision.fingerprint)}/></ul>
        : <p role="alert">No se pudo verificar el informe o sus destinatarios. Revisa la vinculación y los contactos del cliente antes de aprobar.</p>
        : undefined} />
    </PageContainer>
  );
}
