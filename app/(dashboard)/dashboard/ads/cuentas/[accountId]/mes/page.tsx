import { notFound } from 'next/navigation';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { mesDatos } from '@/lib/ads/mes-datos';
import { Fold } from '../../../fold';
import { ViewSelect } from '../../../_ui/view-select';
import { Pantalla, Titulo } from '../../../_ui/v2';
import { InformePantalla } from '../informe/pantalla';
import { RefreshButton } from '../revision-ui';
import { AvisoCierre, Cierre, Invertir, VaAsi } from './bloques';
import { PrevisionYError, PropuestaPresupuestos } from './mes-view';

export const dynamic = 'force-dynamic';

type P = { params: Promise<{ accountId: string }>; searchParams: Promise<{ mes?: string | string[]; vista?: string | string[] }> };

// Google Ads v2 · Mes y presupuesto (Mes.dc.html): cómo va el mes, si se puede invertir más y los tres pasos del cierre.
// La previsión sale de un solo sitio (`lib/ads/prevision-mes.ts`, D3 provisional). La pantalla anterior, entera, está en
// `mes-anterior.tsx`; sus piezas de consulta van aquí plegadas. Los enlaces viejos con `?vista=informe` abren el informe.
export default async function MesPage({ params, searchParams }: P) {
  const user = await requirePagePermission('view');
  const [{ accountId }, sp] = await Promise.all([params, searchParams]);
  const pedido = typeof sp.mes === 'string' ? sp.mes : null;
  if (sp.vista === 'informe') return InformePantalla({ tenantId: user.tenantId, accountId, pedido });
  const [d, canEdit, isAdmin] = await Promise.all([
    mesDatos(user.tenantId, accountId, pedido),
    checkPermission('edit').then((r) => r.ok),
    checkPermission('admin').then((r) => r.ok)
  ]);
  if (!d) notFound();
  const base = `/dashboard/ads/cuentas/${accountId}`;
  // El historial es lo que se publicó cada mes; la del mes que se mira ya está arriba, con el criterio único.
  const historial = { ...d.mes, forecastHistory: d.mes.forecastHistory.filter((f) => f.month !== d.mes.month) };
  const lineas = d.mes.computed.proposal.lines.length;
  return (
    <Pantalla>
      <Titulo
        contexto={d.cuenta.nombre}
        acciones={<ViewSelect label="Mes" value={d.mes.month} options={d.mes.months.map((m) => ({ value: m.value, label: m.label, href: `${base}/mes?mes=${m.value}` }))} />}
      >
        Mes y presupuesto
      </Titulo>
      <AvisoCierre d={d} />
      <VaAsi d={d} />
      <Invertir d={d} />
      <Cierre d={d} canEdit={canEdit} isAdmin={isAdmin} />
      <Fold id="presupuestos" title="Presupuestos diarios propuestos" summary={lineas ? `${lineas} para el mes siguiente. Se aplican a mano en Google Ads.` : 'Sin propuesta para el mes siguiente.'}>
        <PropuestaPresupuestos v={d.mes} />
      </Fold>
      <Fold id="previsiones" title="El mes siguiente y los aciertos anteriores" summary={historial.forecastHistory.length ? `${historial.forecastHistory.length} meses para comparar con lo que pasó.` : 'Todavía no hay meses para comparar.'}>
        <PrevisionYError v={historial} />
        {canEdit && <div className="mt-4 border-t pt-4"><RefreshButton accountId={d.cuenta.id} /></div>}
      </Fold>
    </Pantalla>
  );
}
