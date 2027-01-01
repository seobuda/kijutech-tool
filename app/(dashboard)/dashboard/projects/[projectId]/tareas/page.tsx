// SEO · «Qué hacer» de un cliente: la misma lista y ficha que Mi día, lo siguiente de la estrategia y su historial.
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { Pantalla, Titulo, Vacio, Vistas, boton } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { teamPeople } from '@/lib/seo/equipo/equipo';
import { lleno, MAX_ESPERANDO } from '@/lib/seo/piloto/rules';
import { estadoPiloto } from '@/lib/seo/piloto/piloto';
import { brainEspera } from '@/lib/seo/tareas/ejecucion';
import { ABIERTAS, listTasks, madridToday, recentDone } from '@/lib/seo/tareas/tareas';
import { upcomingWork } from '@/lib/seo/estrategia/adelantar';
import { Comprobando } from '../../../seo/_ui/comprobacion';
import { Historial, Tareas, type Consulta } from '../../../seo/_ui/lista';
import { comprobandose, leFalta } from '../../../seo/_ui/tarea';
import { BrainEspera } from '../../../seo/_ui/espera';
import { Piloto } from './piloto';
import { ActualizarTareas } from './actualizar';
import { Adelantar } from './adelantar';
import { ProjectSeoNav } from '../seo-nav';

export const metadata = { title: 'Qué hacer' };

export default async function TareasPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Consulta> }) {
  const user = await requirePagePermission('view');
  const [{ projectId }, q] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [p] = await db.select({ name: projects.name }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1);
  if (!p) notFound();
  const [people, canEdit, esAdmin, piloto, espera] = await Promise.all([teamPeople(user.tenantId), checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok), estadoPiloto(user.tenantId, projectId), brainEspera(user.tenantId, { projectId })]);
  const base = `/dashboard/projects/${projectId}/tareas`;
  // «hecho» era el nombre anterior: los enlaces guardados siguen valiendo.
  const historial = q.parte === 'historial' || q.parte === 'hecho';
  const comun = { tenantId: user.tenantId, base, tarea: q.tarea, terminar: q.terminar, canEdit, personas: people, today: madridToday(), projectId };
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="tareas" />
      <Titulo acciones={canEdit && !historial ? <ActualizarTareas projectId={projectId} /> : undefined}>Qué hacer</Titulo>
      <Vistas etiqueta="Vistas de las tareas" activa={historial ? 'historial' : 'tareas'} items={[{ key: 'tareas', label: 'Tareas', href: base }, { key: 'historial', label: 'Historial', href: `${base}?parte=historial` }]} />
      {!historial && <><Piloto projectId={projectId} estado={piloto.on && espera.length >= MAX_ESPERANDO ? { ...piloto, nota: lleno(espera.length) } : piloto} puede={esAdmin} /><BrainEspera filas={espera} /></>}
      {historial ? <Historial c={{ ...comun, q: { parte: 'historial', quien: q.quien, tipo: q.tipo, texto: q.texto, pagina: q.pagina } }} /> : <Abiertas c={comun} repartir={q.repartir === '1'} />}
    </Pantalla>
  );
}

async function Abiertas({ c, repartir }: { c: Omit<Parameters<typeof Tareas>[0]['c'], 'q'> & { projectId: string }; repartir: boolean }) {
  const [open, listo, siguiente] = await Promise.all([listTasks(c.tenantId, { projectId: c.projectId, status: ABIERTAS }), recentDone(c.tenantId, 7, { projectId: c.projectId }), upcomingWork(c.tenantId, c.projectId)]);
  // «Repartir» (Supervisión): las que no tienen responsable van primero. Si no, lo que Brain vio que falta.
  open.sort((a, b) => (repartir ? Number(Boolean(a.assigneeId)) - Number(Boolean(b.assigneeId)) : Number(leFalta(b)) - Number(leFalta(a))));
  const pendientes = open.filter((t) => t.status === 'pendiente');
  return (
    <>
      {listo.some(comprobandose) && <Comprobando texto="Brain está comprobando lo recién terminado." />}
      {pendientes.length > 0 && siguiente.length > 0 && <a href="#siguiente" className="inline-flex min-h-11 items-center self-start text-sm font-semibold underline underline-offset-2">Adelantar trabajo de la estrategia · {siguiente.reduce((a, b) => a + b.items.length, 0)}</a>}
      <Tareas
        c={{ ...c, q: { repartir: repartir ? '1' : undefined } }}
        sinCliente
        conQuien
        grupos={[
          { clave: 'pendiente', titulo: 'Pendiente', tono: 'neutro', tareas: pendientes },
          { clave: 'esperando', titulo: 'Esperando', tono: 'aviso', tareas: open.filter((t) => t.status === 'esperando') },
          { clave: 'listo', titulo: 'Listo', tono: 'bien', nota: 'Últimos 7 días', plegado: true, tareas: listo }
        ]}
        vacio={siguiente.length ? <p className="text-base">No queda nada por hacer ahora en este cliente.</p> : <Vacio titulo="Nada por hacer en este cliente" accion={<a href={`/dashboard/projects/${c.projectId}/estrategia`} className={boton()}>Ver la estrategia</a>}>Las tareas nacen de la estrategia, los arreglos y los artículos.</Vacio>}
      />
      <Adelantar projectId={c.projectId} bets={siguiente} canEdit={c.canEdit} sinTareas={!pendientes.length} />
    </>
  );
}
