// SEO · Mi día y el departamento: una sola lista de tareas y su ficha (docs/tareas/ESPECIFICACION-TAREAS.md).
import Link from 'next/link';
import { EtiquetaDemo, Pantalla, Titulo, Vacio, boton } from '@/components/ui/piezas';
import { Filtros } from '@/components/tareas/filtros';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { isDemoTenant } from '@/lib/core/demo';
import { personOfUser, teamPeople } from '@/lib/seo/equipo/equipo';
import { shortDay } from '@/lib/seo/tareas/rules';
import { brainEspera } from '@/lib/seo/tareas/ejecucion';
import { ABIERTAS, listTasks, madridToday, recentDone, type TaskView } from '@/lib/seo/tareas/tareas';
import { BrainEspera } from './_ui/espera';
import { Comprobando } from './_ui/comprobacion';
import { Tareas, UUID, campoCliente, campoPersona, direccion, type Consulta, type Grupo } from './_ui/lista';
import { comprobandose, leFalta, minutos, terminadaEl } from './_ui/tarea';
import { VistasSeo } from './_ui/vistas';

export const metadata = { title: 'Mi día · SEO' };
const BASE = '/dashboard/seo';
/** Lo que Brain vio que falta va arriba: ya está empezado. */
const primeroFalta = (ts: TaskView[]) => [...ts.filter(leFalta), ...ts.filter((t) => !leFalta(t))];

export default async function MiDiaSeoPage({ searchParams }: { searchParams: Promise<Consulta> }) {
  const user = await requirePagePermission('view');
  const p = await searchParams;
  const [people, me, canEdit, demo] = await Promise.all([teamPeople(user.tenantId), personOfUser(user.tenantId, user.id), checkPermission('edit').then((r) => r.ok), isDemoTenant(user.tenantId)]);
  // Quien no está en el equipo no tiene día propio: ve el departamento.
  const elegida = p.vista === 'departamento' || p.de === 'todos' ? null : (people.find((x) => x.id === p.de) ?? me);
  const quien = !elegida && p.quien && UUID.test(p.quien) ? p.quien : undefined;
  const cliente = p.cliente && UUID.test(p.cliente) ? p.cliente : undefined;
  const today = madridToday();
  const f = elegida ? { assigneeId: elegida.id } : {};
  const [espera, open, done] = await Promise.all([brainEspera(user.tenantId, { ...f, projectId: cliente }), listTasks(user.tenantId, { ...f, status: ABIERTAS }), recentDone(user.tenantId, elegida ? 2 : 7, f)]);
  const listo = elegida ? done.filter((t) => terminadaEl(t) === today) : done;
  // El avance del día cuenta lo que hizo la persona, no lo que cerró Brain.
  const hechasHoy = listo.filter((t) => t.doneAt && terminadaEl(t) === today);
  const pendientes = open.filter((t) => t.status === 'pendiente');
  // Tres por cliente y día, contando lo ya hecho; lo demás espera en «Otro día».
  const { today: hoy, later } = elegida ? shortDay(pendientes, today, hechasHoy) : { today: pendientes, later: [] };
  const mio = (t: TaskView) => (!cliente || t.projectId === cliente) && (!quien || t.assigneeId === quien);
  const grupos: Grupo[] = [
    { clave: 'pendiente', titulo: 'Pendiente', tono: 'neutro', tareas: primeroFalta(hoy).filter(mio) },
    { clave: 'esperando', titulo: 'Esperando', tono: 'aviso', tareas: open.filter((t) => t.status === 'esperando' && mio(t)) },
    { clave: 'otro', titulo: 'Otro día', tono: 'neutro', nota: 'Por si te da tiempo a más', plegado: hoy.length > 0, tareas: later.filter(mio) },
    { clave: 'listo', titulo: 'Listo', tono: 'bien', nota: elegida ? 'Hoy' : 'Últimos 7 días', plegado: true, tareas: listo.filter(mio) }
  ];
  const visibles = [...open, ...listo];
  const clientes = [...new Map(visibles.map((t) => [t.projectId, { id: t.projectId, name: t.projectName }])).values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const conTareas = new Set(visibles.map((t) => t.assigneeId));
  const yo = Boolean(elegida && elegida.id === me?.id);
  const q: Consulta = elegida ? { de: yo ? undefined : elegida.id, cliente } : { vista: 'departamento', cliente, quien };
  const total = hoy.length + hechasHoy.length;
  const quedan = hoy.reduce((a, t) => a + t.minutes, 0);
  const deQuien = quien ? people.find((x) => x.id === quien) : null;
  return (
    <Pantalla>
      <Titulo
        contexto={<span className="flex flex-wrap items-center gap-2 font-semibold">{new Date(`${today}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}{demo && <EtiquetaDemo />}</span>}
        acciones={
          elegida && total > 0 ? (
            <div className="w-80 max-w-full">
              <p className="flex flex-wrap justify-between gap-x-3 text-sm"><span className="text-muted-foreground">Hoy</span><strong className="tabular-nums">{hechasHoy.length} de {total} hechas{quedan ? ` · quedan ${minutos(quedan)}` : ''}</strong></p>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-secondary" aria-hidden><div className="h-full rounded-full bg-brand" style={{ width: `${(hechasHoy.length / total) * 100}%` }} /></div>
            </div>
          ) : undefined
        }
      >
        {!elegida ? 'Departamento de SEO' : yo ? 'Mi día' : `El día de ${elegida.name}`}
      </Titulo>
      <VistasSeo activa={!elegida ? 'departamento' : yo ? 'dia' : ''} sinDia={!me} />
      {listo.some(comprobandose) && <Comprobando texto="Brain está comprobando lo recién terminado." />}
      <BrainEspera filas={espera} conCliente />
      <Tareas
        c={{ tenantId: user.tenantId, base: BASE, q, tarea: p.tarea, terminar: p.terminar, canEdit, personas: people, today }}
        grupos={grupos}
        conQuien={!elegida}
        arriba={
          (clientes.length > 1 || !elegida) && (
            <div className="flex flex-wrap items-end gap-3">
              <Filtros campos={[campoCliente(cliente, clientes), ...(elegida ? [] : [campoPersona(quien, people.filter((x) => conTareas.has(x.id)))])]} limpiar={direccion(BASE, { ...q, cliente: undefined, quien: undefined })} />
              {deQuien && <Link href={direccion(BASE, { de: deQuien.id })} className={boton('borde')}>Ver el día de {deQuien.name}</Link>}
            </div>
          )
        }
        vacio={
          cliente || quien ? <Vacio titulo="Nada con esos filtros" /> : (
            <Vacio titulo={!elegida ? 'Nadie tiene tareas de SEO' : yo ? 'No tienes tareas de SEO' : `${elegida.name} no tiene tareas de SEO`} accion={<Link href="/dashboard/seo/clientes" className={boton()}>Ver los clientes</Link>}>
              Aparecen al aprobar la estrategia o los arreglos de un cliente.
            </Vacio>
          )
        }
      />
      {elegida && !open.length && hechasHoy.length > 0 && <Vacio titulo="Lo de hoy está terminado" accion={<Link href={`/dashboard/projects/${hechasHoy[0].projectId}/tareas#siguiente`} className={boton()}>Seguir con {hechasHoy[0].projectName}</Link>}>Puedes adelantar trabajo de la estrategia.</Vacio>}
    </Pantalla>
  );
}
