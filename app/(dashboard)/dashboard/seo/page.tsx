// SEO v2 · Mi día: la lista de quien ha entrado. Primero lo urgente, después las apuestas activas y luego los arreglos.
import Link from 'next/link';
import { Aviso, Chip, EtiquetaDemo, Pantalla, Titulo, TituloSeccion, Vacio, boton } from '@/components/ui/piezas';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { isDemoTenant } from '@/lib/core/demo';
import { personOfUser, teamPeople } from '@/lib/seo/equipo/equipo';
import { shortDay } from '@/lib/seo/tareas/rules';
import { listTasks, madridToday, type TaskView } from '@/lib/seo/tareas/tareas';
import { cn } from '@/lib/utils';
import { Comprobando } from './_ui/comprobacion';
import { TareaFila, TareaFoco, comprobandose, leFalta, espera as textoEspera, hrefTarea, minutos } from './_ui/tarea';

export const metadata = { title: 'Mi día · SEO' };

export default async function MiDiaSeoPage({ searchParams }: { searchParams: Promise<{ de?: string }> }) {
  const user = await requirePagePermission('view');
  const { de } = await searchParams;
  const [people, me, canEdit, demo] = await Promise.all([teamPeople(user.tenantId), personOfUser(user.tenantId, user.id), checkPermission('edit').then((r) => r.ok), isDemoTenant(user.tenantId)]);
  const elegida = de === 'todos' ? null : (people.find((p) => p.id === de) ?? me);
  const today = madridToday();
  const all = await listTasks(user.tenantId, elegida ? { assigneeId: elegida.id } : {});
  const abiertas = all.filter((t) => t.status === 'pendiente');
  const espera = all.filter((t) => t.status === 'esperando');
  const hechasHoy = all.filter((t) => t.doneAt && madridToday(new Date(t.doneAt)) === today);
  // Tres por cliente y día, contando lo ya hecho; lo demás se ofrece al terminar.
  const { today: hoy, later } = elegida ? shortDay(abiertas, today, hechasHoy) : shortDay(abiertas, today, [], Infinity);
  const falta = abiertas.filter(leFalta);
  const mirando = hechasHoy.some(comprobandose);
  const total = hoy.length + hechasHoy.length;
  const quedan = hoy.reduce((a, t) => a + t.minutes, 0);
  const vuelto = abiertas.filter((t) => t.returns > 0).length;
  // Quien tiene tareas, y siempre yo: el selector no enseña a toda la agencia.
  const conTareas = new Set((elegida ? await listTasks(user.tenantId, { status: ['pendiente', 'esperando'] }) : all).map((t) => t.assigneeId));
  const opciones = people.filter((p) => conTareas.has(p.id) || p.id === me?.id);
  return (
    <Pantalla>
      <Titulo
        contexto={<span className="flex flex-wrap items-center gap-2 font-semibold">{new Date(`${today}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}{demo && <EtiquetaDemo />}</span>}
        bajada={hoy.length ? `${hoy.length === 1 ? '1 tarea' : `${hoy.length} tareas`}, primero lo urgente y después la estrategia.` : 'No queda nada por hacer hoy.'}
        acciones={
          total > 0 ? (
            <div className="w-80 max-w-full">
              <p className="flex flex-wrap justify-between gap-x-3 text-sm"><span className="text-muted-foreground">Progreso de hoy</span><strong className="tabular-nums">{hechasHoy.length} de {total}{quedan ? ` · quedan ${minutos(quedan)}` : ''}</strong></p>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-secondary" aria-hidden><div className="h-full rounded-full bg-brand" style={{ width: `${(hechasHoy.length / total) * 100}%` }} /></div>
            </div>
          ) : undefined
        }
      >
        {elegida && elegida.id !== me?.id ? `El día de ${elegida.name}` : elegida ? 'Mi día' : 'El día de todo el equipo'}
      </Titulo>
      {opciones.length > 0 && (
        <nav aria-label="De quién" className="flex flex-wrap gap-1.5">
          {[...opciones.map((p) => ({ id: p.id, name: p.id === me?.id ? 'Lo mío' : p.name })), { id: 'todos', name: 'Todo el equipo' }].map((o) => {
            const on = o.id === (elegida?.id ?? 'todos');
            return <Link key={o.id} href={`/dashboard/seo?de=${o.id}`} aria-current={on ? 'true' : undefined} className={cn('inline-flex min-h-11 items-center rounded-full border px-4 text-sm', on ? 'border-brand bg-brand-soft font-semibold text-brand' : 'text-muted-foreground hover:bg-secondary')}>{o.name}</Link>;
          })}
        </nav>
      )}
      {mirando && <Comprobando texto={elegida && elegida.id === me?.id ? 'Brain está comprobando lo que acabas de terminar.' : 'Brain está comprobando lo recién terminado.'} />}
      {falta.length > 0 && <Aviso titulo={falta.length === 1 ? 'A una tarea le falta algo.' : `A ${falta.length} tareas les falta algo.`}><Link href={hrefTarea(falta[0])} className="font-semibold underline underline-offset-2">{falta.length === 1 ? 'Ver qué falta' : 'Ver la primera'}</Link></Aviso>}
      {vuelto > 0 && <Aviso titulo={vuelto === 1 ? 'Una tarea ha vuelto.' : `${vuelto} tareas han vuelto.`}>Brain lo comprobó y sigue mal.</Aviso>}
      {hoy.length === 0 ? (
        <Vacio titulo={hechasHoy.length ? (elegida && elegida.id === me?.id ? 'Has terminado lo de hoy' : 'Lo de hoy está terminado') : !elegida ? 'Nadie tiene tareas de SEO' : elegida.id === me?.id ? 'No tienes tareas de SEO' : `${elegida.name} no tiene tareas de SEO`} accion={hechasHoy.length && later.length ? undefined : hechasHoy.length ? <Link href={`/dashboard/projects/${hechasHoy[0].projectId}/tareas#siguiente`} className={boton()}>Seguir con {hechasHoy[0].projectName}</Link> : <Link href="/dashboard/seo/clientes" className={boton()}>Ver los clientes</Link>}>
          {hechasHoy.length ? (later.length ? 'Debajo tienes lo de otro día, por si te da tiempo.' : 'Puedes adelantar trabajo de la estrategia, en «Qué hacer» de cada cliente.') : 'Aparecen al aprobar la estrategia o los arreglos de un cliente asignado.'}
        </Vacio>
      ) : (
        <>
          <TituloSeccion>Empieza por aquí</TituloSeccion>
          <TareaFoco key={hoy[0].id} t={hoy[0]} canEdit={canEdit} />
          {hoy.length > 1 && <><TituloSeccion>Después</TituloSeccion><div className="grid gap-2.5">{hoy.slice(1).map((t, i) => <TareaFila key={t.id} t={t} n={i + 2} />)}</div></>}
        </>
      )}
      {hoy.length === 0 && later.length > 0 && <><TituloSeccion>¿Te da tiempo a más?</TituloSeccion><div className="grid gap-2.5">{later.slice(0, 3).map((t) => <TareaFila key={t.id} t={t} />)}</div></>}
      <Lista titulo="Otro día" tareas={hoy.length ? later : later.slice(3)} />
      <Lista titulo="Esperando" tareas={espera} extra={textoEspera} />
      <Lista titulo="Hecho hoy" tareas={hechasHoy} />
    </Pantalla>
  );
}

function Lista({ titulo, tareas, extra }: { titulo: string; tareas: TaskView[]; extra?: (t: TaskView) => string }) {
  if (!tareas.length) return null;
  return (
    <details className="rounded-xl border bg-card px-4">
      <summary className="flex min-h-12 cursor-pointer items-center gap-2 font-semibold">{titulo} <Chip>{tareas.length}</Chip></summary>
      <ul className="divide-y pb-2">
        {tareas.slice(0, 40).map((t) => (
          <li key={t.id}><Link href={hrefTarea(t)} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 py-2 text-sm hover:underline"><span className="min-w-0 [overflow-wrap:anywhere]">{t.title}</span><span className="text-muted-foreground">{t.projectName} · {extra ? extra(t) : minutos(t.minutes)}</span></Link></li>
        ))}
        {tareas.length > 40 && <li className="py-2 text-sm text-muted-foreground">y {tareas.length - 40} más</li>}
      </ul>
    </details>
  );
}
