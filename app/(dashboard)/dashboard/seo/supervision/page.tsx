// SEO v2 · supervisión: solo lo que necesita a dirección. Lo demás sigue su curso.
import Link from 'next/link';
import { Caja, Chip, Cifra, Cifras, EtiquetaDemo, Pantalla, Titulo, TituloSeccion, Vacio, boton, type Tono } from '@/components/ui/piezas';
import { requirePagePermission } from '@/lib/auth/permissions';
import { isDemoTenant } from '@/lib/core/demo';
import { listClients, listPending, openQuestions, type Pending } from '@/lib/seo/cartera/cartera';
import { isStale } from '@/lib/seo/cartera/rules';
import { listAlerts } from '@/lib/seo/estrategia/avisos';
import { listTasks, madridToday, teamLoad } from '@/lib/seo/tareas/tareas';
import { ListaTareas } from '@/components/tareas/lista';
import { doneTaskAction, logMinutesAction, undoTaskAction } from '@/lib/seo/tareas-actions';
import { dia, filaDe, hrefTarea, minutos } from '../_ui/tarea';

export const metadata = { title: 'Supervisión · SEO' };
const TIPO: Record<Pending['kind'], { t: (n: number) => string; accion: string; tono: Tono }> = {
  atascos: { t: (n) => (n === 1 ? 'Alguien pide ayuda' : `${n} peticiones de ayuda`), accion: 'Ayudar', tono: 'mal' },
  estrategia: { t: () => 'Estrategia por decidir', accion: 'Ver la estrategia', tono: 'aviso' },
  cambio: { t: () => 'Cambio de una apuesta por decidir', accion: 'Ver el cambio', tono: 'aviso' },
  plan: { t: () => 'Rumbo del año por aprobar', accion: 'Ver el rumbo', tono: 'info' },
  solapes: { t: (n) => (n === 1 ? '1 par de páginas que se pisan' : `${n} pares de páginas que se pisan`), accion: 'Decidir', tono: 'info' },
  articulos: { t: (n) => (n === 1 ? '1 artículo propuesto' : `${n} artículos propuestos`), accion: 'Elegir', tono: 'info' },
  mejoras: { t: (n) => (n === 1 ? '1 arreglo por aprobar' : `${n} arreglos por aprobar`), accion: 'Revisar', tono: 'info' },
  sin_responsable: { t: (n) => (n === 1 ? '1 tarea sin responsable' : `${n} tareas sin responsable`), accion: 'Repartir', tono: 'aviso' }
};

export default async function SupervisionSeoPage() {
  const user = await requirePagePermission('admin');
  const [pending, clientsList, load, tasks, demo, alertas, dudas] = await Promise.all([listPending(user.tenantId), listClients(user.tenantId), teamLoad(user.tenantId), listTasks(user.tenantId, { status: ['pendiente', 'esperando'] }), isDemoTenant(user.tenantId), listAlerts(user.tenantId), openQuestions(user.tenantId)]);
  const today = madridToday();
  const cliente = new Map(clientsList.map((c) => [c.projectId, c.name]));
  const avisos = alertas.filter((a) => a.severity !== 'info' && cliente.has(a.projectId));
  // Las peticiones de ayuda ya salen arriba, con su tarea: no se repiten como decisión.
  const decisiones = pending.filter((p) => p.kind !== 'atascos');
  const stuck = tasks.filter((t) => t.waitReason === 'atascado' && t.status === 'esperando');
  const back = tasks.filter((t) => t.returns > 1 && t.status === 'pendiente');
  const ciegos = clientsList.flatMap((c) => {
    const f = [c.noData ? 'sin Search Console' : isStale(c.clicksTo, today, 5) ? `Search Console parado el ${dia(c.clicksTo!)}` : null, !c.positionsAt ? 'posiciones sin medir' : isStale(c.positionsAt, today, 14) ? `posiciones del ${dia(c.positionsAt)}` : null].filter(Boolean);
    return f.length ? [{ id: c.projectId, name: c.name, text: f.join(' · ') }] : [];
  });
  return (
    <Pantalla>
      <Titulo contexto={demo ? <EtiquetaDemo /> : 'SEO'} bajada="Solo lo que te necesita. Lo demás sigue su curso.">Supervisión</Titulo>
      <Cifras>
        <Cifra etiqueta="Decisiones" valor={decisiones.length} nota={decisiones.length ? 'por cliente y tipo' : 'al día'} tono={decisiones.length ? 'neutro' : 'bien'} />
        <Cifra etiqueta="Piden ayuda" valor={stuck.length} tono={stuck.length ? 'mal' : 'bien'} nota={stuck.length ? 'contesta primero' : 'nadie'} />
        <Cifra etiqueta="Trabajo abierto" valor={minutos(load.reduce((a, l) => a + l.minutes, 0))} nota={load.length === 1 ? '1 persona' : `${load.length} personas`} />
        <Cifra etiqueta="Clientes a ciegas" valor={ciegos.length} tono={ciegos.length ? 'mal' : 'bien'} nota={`de ${clientsList.length}`} />
      </Cifras>
      {stuck.length > 0 && <section className="space-y-3"><TituloSeccion>Piden ayuda</TituloSeccion><ListaTareas sinTitulo conQuien puedeMarcar={false} marcar={doneTaskAction} deshacer={undoTaskAction} tiempo={logMinutesAction} grupos={[{ clave: 'ayuda', titulo: 'Piden ayuda', tono: 'aviso', filas: stuck.map((t) => filaDe(t, hrefTarea(t), today)) }]} /></section>}
      {dudas.length > 0 && (
        <section className="space-y-3">
          <TituloSeccion>Dudas sobre estrategias</TituloSeccion>
          <ul className="divide-y rounded-xl border bg-card">
            {dudas.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0 flex-1 text-sm"><strong className="font-semibold">{d.name}</strong> · <span className="font-medium">{d.byName}:</span> <span className="[overflow-wrap:anywhere]">{d.body.length > 160 ? `${d.body.slice(0, 157)}…` : d.body}</span></span>
                <Link href={`/dashboard/projects/${d.projectId}/estrategia#dudas`} aria-label={`Contestar la duda de ${d.byName}: ${d.name}`} className={boton()}>Contestar</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-3">
        <TituloSeccion>Decisiones</TituloSeccion>
        {decisiones.length === 0 ? <Vacio titulo="No hay nada que decidir">Brain avisa aquí cuando una estrategia o un artículo te necesite.</Vacio> : (
          <ul className="divide-y rounded-xl border bg-card">
            {decisiones.map((p) => (
              <li key={`${p.kind}:${p.projectId}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0 text-sm"><strong className="font-semibold">{p.name}</strong> · <span className={TIPO[p.kind].tono === 'info' ? undefined : 'font-medium text-warning-strong'}>{TIPO[p.kind].t(p.n)}</span></span>
                <Link href={p.href} aria-label={`${TIPO[p.kind].accion}: ${p.name}`} className={boton()}>{TIPO[p.kind].accion}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {avisos.length > 0 && (
        <section className="space-y-3">
          <TituloSeccion>Avisos de las estrategias</TituloSeccion>
          <ul className="divide-y rounded-xl border bg-card">
            {avisos.slice(0, 20).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0 flex-1 text-sm"><Chip tono={a.severity === 'grave' ? 'mal' : 'aviso'}>{a.severity === 'grave' ? 'Grave' : 'Aviso'}</Chip> <span className="ml-1 font-semibold">{cliente.get(a.projectId)}</span> · <span className="[overflow-wrap:anywhere]">{a.title}</span></span>
                <Link href={`/dashboard/projects/${a.projectId}/estrategia`} aria-label={`Ver el aviso de ${cliente.get(a.projectId)}: ${a.title}`} className={boton('borde')}>Ver el aviso</Link>
              </li>
            ))}
            {avisos.length > 20 && <li className="px-4 py-3 text-sm text-muted-foreground">y {avisos.length - 20} más</li>}
          </ul>
        </section>
      )}
      {back.length > 0 && <section className="space-y-3"><TituloSeccion nota="Se dieron por hechas y siguen mal.">Vuelven una y otra vez</TituloSeccion><ListaTareas sinTitulo conQuien puedeMarcar={false} marcar={doneTaskAction} deshacer={undoTaskAction} tiempo={logMinutesAction} grupos={[{ clave: 'vuelven', titulo: 'Vuelven una y otra vez', tono: 'aviso', filas: back.map((t) => filaDe(t, hrefTarea(t), today)) }]} /></section>}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Caja className="space-y-3">
          <TituloSeccion>Quién lleva qué</TituloSeccion>
          {load.length ? <ul className="divide-y text-sm">{load.map((l) => <li key={l.id ?? 'nadie'} className="flex flex-wrap justify-between gap-2 py-2.5"><span className="font-medium">{l.name}</span><span className="text-muted-foreground tabular-nums">{l.open} abiertas · {l.waiting} esperando · {minutos(l.minutes)}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">No hay tareas abiertas.</p>}
        </Caja>
        <Caja tono="duda" className="space-y-3">
          <TituloSeccion>Lo que Brain no sabe</TituloSeccion>
          {ciegos.length ? <ul className="divide-y text-sm">{ciegos.map((c) => <li key={c.id}><Link href={`/dashboard/projects/${c.id}/resumen`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 hover:underline"><span className="font-medium">{c.name}</span><span className="text-muted-foreground">{c.text}</span></Link></li>)}</ul> : <p className="text-sm text-muted-foreground">Todos los clientes tienen datos al día.</p>}
        </Caja>
      </div>
    </Pantalla>
  );
}
