// SEO v2 · ajustes: quién lleva cada cliente, imágenes de los artículos y las pantallas técnicas de SEO.
import Link from 'next/link';
import { Caja, EtiquetaDemo, Pantalla, Titulo, TituloSeccion, Vacio, boton } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { isDemoTenant } from '@/lib/core/demo';
import { listClients } from '@/lib/seo/cartera/cartera';
import { DEFAULT_SETTINGS, projectSettings, teamPeople } from '@/lib/seo/equipo/equipo';
import { AjustesCliente } from './ajustes-cliente';

export const metadata = { title: 'Ajustes · SEO' };

export default async function AjustesSeoPage() {
  const user = await requirePagePermission('admin');
  const [cl, people, isSuper, demo] = await Promise.all([listClients(user.tenantId), teamPeople(user.tenantId), checkPermission('users').then((r) => r.ok), isDemoTenant(user.tenantId)]);
  const settings = await projectSettings(user.tenantId, cl.map((c) => c.projectId));
  const enlaces = [
    { href: '/dashboard/seo/fuentes', t: 'Fuentes de novedades' },
    { href: '/dashboard/seo/jefe', t: 'Rendimiento del Jefe SEO' },
    ...(isSuper ? [{ href: '/dashboard/seo/admin/settings', t: 'Configuración SEO' }, { href: '/dashboard/seo/admin/cards', t: 'Fichas SEO' }] : [])
  ];
  return (
    <Pantalla>
      <Titulo contexto={demo ? <EtiquetaDemo /> : 'SEO'}>Ajustes</Titulo>
      <section className="space-y-3">
        <TituloSeccion nota="Sin responsable propio, vale el de la ficha del cliente.">Quién lleva cada cliente</TituloSeccion>
        {people.length === 0 && <p className="text-sm text-warning-strong">No hay fichas de equipo activas. Créalas en Equipo.</p>}
        {cl.length === 0 ? <Vacio titulo="Todavía no hay clientes de SEO" /> : cl.sort((a, b) => a.name.localeCompare(b.name, 'es')).map((c) => {
          const s = settings.get(c.projectId) ?? DEFAULT_SETTINGS;
          return <AjustesCliente key={c.projectId} projectId={c.projectId} nombre={c.name} personas={people.map((p) => ({ id: p.id, name: p.name }))} demo={demo} inicial={{ seoAssigneeId: s.seoAssigneeId, articlesAssigneeId: s.articlesAssigneeId, imageProvider: s.imageProvider, imageBudgetUsd: Number(s.imageBudgetUsd), autoDraft: s.autoDraft }} />;
        })}
      </section>
      <Caja className="space-y-3">
        <TituloSeccion>Pantallas técnicas</TituloSeccion>
        <div className="flex flex-wrap gap-2">{enlaces.map((e) => <Link key={e.href} href={e.href} className={boton()}>{e.t}</Link>)}</div>
      </Caja>
    </Pantalla>
  );
}
