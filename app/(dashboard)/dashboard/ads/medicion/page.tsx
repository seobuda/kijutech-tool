import Link from 'next/link';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { leadsOverview } from '@/lib/ads/lead-views';
import { planView } from '@/lib/ads/lead-measure';
import { medicionDatos } from '@/lib/ads/medicion-datos';
import { Fold } from '../fold';
import { LeadsOverviewView } from '../leads/leads-overview';
import { PlanPanel } from '../leads/leads-ui';
import { Caja, Fallo, Pantalla, Titulo, TituloSeccion, boton } from '../_ui/v2';
import { Contadores, CuentanBien, EnDuda } from './tablas';

export const dynamic = 'force-dynamic';

// Google Ads v2 · Medición (Medicion.dc.html): primero lo que no cuenta, luego lo que cuenta bien. Lo del programa de
// clientes, la consulta legal, la credencial y la subida es del responsable y va plegado al final. Sin llamadas a Google.
export default async function MedicionPage() {
  const user = await requirePagePermission('view');
  const [m, plan, canEdit, isAdmin, isSuper] = await Promise.all([
    medicionDatos(user.tenantId),
    planView(user.tenantId),
    checkPermission('edit').then((r) => r.ok),
    checkPermission('admin').then((r) => r.ok),
    checkPermission('users').then((r) => r.ok)
  ]);
  const leads = isAdmin ? await leadsOverview(user.tenantId) : null;
  return (
    <Pantalla>
      <Titulo bajada="¿Se cuentan bien los leads y las ventas de cada cuenta? Si no se cuentan, Google decide a ciegas y todo lo demás falla. Por eso esto va antes que cualquier otra mejora.">Medición</Titulo>
      {m ? (
        <>
          <Contadores m={m} />
          <EnDuda m={m} />
          <CuentanBien m={m} />
        </>
      ) : (
        <Fallo que="las cuentas" href="/dashboard/ads/medicion" />
      )}
      {!isAdmin && (plan.rows.length > 0 || plan.standing.length > 0) && (
        <Fold id="arreglos" title="Arreglar lo que se cuenta, paso a paso" summary={`${plan.rows.length} pasos en el plan`}>
          <PlanPanel rows={plan.rows} standing={plan.standing} canEdit={canEdit} />
        </Fold>
      )}
      <Caja tono="duda" aria-labelledby="crm">
        <TituloSeccion><span id="crm">Saber qué leads acaban siendo clientes</span></TituloSeccion>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Para eso hay que conectar el programa de clientes de cada negocio (por ejemplo GoHighLevel). Lo prepara tu responsable: requiere una consulta legal y un permiso aparte.
          {!isAdmin && ' Tú no tienes que hacer nada aquí.'}
        </p>
      </Caja>
      {leads && (
        <Fold id="responsable" title="Clientes, permisos y plan de medición" summary="Solo responsable: clientes autorizados, plan de arreglos, consulta legal, credencial y valores.">
          <div className="mb-4 flex justify-end">
            <Link href="/dashboard/ads/leads/guia" className={boton('borde')}>Guía de instalación</Link>
          </div>
          <LeadsOverviewView view={leads} plan={plan} canEdit={canEdit} isAdmin={isAdmin} isSuper={isSuper} />
        </Fold>
      )}
    </Pantalla>
  );
}
