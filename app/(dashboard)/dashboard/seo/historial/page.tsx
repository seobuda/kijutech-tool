// SEO · historial: todo lo terminado, de todos los clientes.
import { EtiquetaDemo, Pantalla, Titulo } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { isDemoTenant } from '@/lib/core/demo';
import { personOfUser, teamPeople } from '@/lib/seo/equipo/equipo';
import { historyClients, madridToday } from '@/lib/seo/tareas/tareas';
import { Historial, type Consulta } from '../_ui/lista';
import { VistasSeo } from '../_ui/vistas';

export const metadata = { title: 'Historial · SEO' };

export default async function HistorialSeoPage({ searchParams }: { searchParams: Promise<Consulta> }) {
  const user = await requirePagePermission('view');
  const { tarea, terminar: _, ...q } = await searchParams;
  const [personas, me, canEdit, demo, clientes] = await Promise.all([teamPeople(user.tenantId), personOfUser(user.tenantId, user.id), checkPermission('edit').then((r) => r.ok), isDemoTenant(user.tenantId), historyClients(user.tenantId)]);
  return (
    <Pantalla>
      <Titulo contexto={demo ? <EtiquetaDemo /> : 'SEO'}>Historial</Titulo>
      <VistasSeo activa="historial" sinDia={!me} />
      <Historial c={{ tenantId: user.tenantId, base: '/dashboard/seo/historial', q: { cliente: q.cliente, quien: q.quien, tipo: q.tipo, texto: q.texto, pagina: q.pagina }, tarea, canEdit, personas, today: madridToday() }} clientes={clientes} />
    </Pantalla>
  );
}
