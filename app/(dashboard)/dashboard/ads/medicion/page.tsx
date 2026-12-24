import Link from 'next/link';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { leadsOverview } from '@/lib/ads/lead-views';
import { planView } from '@/lib/ads/lead-measure';
import { avisoSinAyer } from '@/lib/ads/hoy-cartera';
import { medicionDatos } from '@/lib/ads/medicion-datos';
import { Fold } from '../fold';
import { LeadsOverviewView } from '../leads/leads-overview';
import { Aviso, Caja, Fallo, Pantalla, Titulo, TituloSeccion, boton } from '../_ui/v2';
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
  const overview = await leadsOverview(user.tenantId);
  // Lo legal y la credencial son del responsable: a los demás no les llegan ni como datos de la página.
  const leads = overview && !isAdmin ? { ...overview, legal: { ...overview.legal, by: null, at: null, note: null }, dmKeyHint: null } : overview;
  const sinAyer = m?.frescura ? avisoSinAyer(m.frescura) : null;
  return (
    <Pantalla>
      <Titulo bajada="¿Se cuentan bien los leads y las ventas de cada cuenta? Si no se cuentan, Google decide a ciegas y todo lo demás falla. Por eso esto va antes que cualquier otra mejora.">Medición</Titulo>
      {m ? (
        <>
          {sinAyer?.texto && <Aviso titulo={sinAyer.titulo}>{sinAyer.texto}</Aviso>}
          <Contadores m={m} />
          <EnDuda m={m} />
          <CuentanBien m={m} />
        </>
      ) : (
        <Fallo que="las cuentas" href="/dashboard/ads/medicion" />
      )}
      <Caja tono="duda" aria-labelledby="crm">
        <TituloSeccion><span id="crm">Saber qué leads acaban siendo clientes</span></TituloSeccion>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Para eso hay que conectar el programa de clientes de cada negocio (por ejemplo GoHighLevel). Lo prepara tu responsable: requiere una consulta legal y un permiso aparte.
          {!isAdmin && ' Tú no tienes que hacer nada aquí.'}
        </p>
      </Caja>
      {leads && (
        <Fold id="responsable" title="Clientes, permisos y plan de medición" summary="Listas de cada cliente y plan de arreglos. Permisos, consulta legal y valores: solo responsable.">
          <div className="mb-4 flex justify-end">
            <Link href="/dashboard/ads/leads/guia" className={boton('borde')}>Guía de instalación</Link>
          </div>
          <LeadsOverviewView view={leads} plan={plan} canEdit={canEdit} isAdmin={isAdmin} isSuper={isSuper} />
        </Fold>
      )}
    </Pantalla>
  );
}
