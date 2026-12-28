// SEO v2 · «Qué hacer» de un cliente: la tarea abierta y la lista numerada a su derecha (docs/seo/SEO-V2-ESPECIFICACION.md §4).
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { Pantalla, Titulo, Vacio, Vistas, boton } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { teamPeople } from '@/lib/seo/equipo/equipo';
import { listTasks, taskEvents } from '@/lib/seo/tareas/tareas';
import { TareaFila, TareaPanel, anuncio } from '../../../seo/_ui/tarea';
import { upcomingWork } from '@/lib/seo/estrategia/adelantar';
import { ActualizarTareas } from './actualizar';
import { Adelantar } from './adelantar';
import { ProjectSeoNav } from '../seo-nav';

export const metadata = { title: 'Qué hacer' };
const PARTES = { hacer: ['pendiente'], esperando: ['esperando'], hecho: ['hecha', 'verificada', 'no_problema', 'cerrada'] } as const;
type Parte = keyof typeof PARTES;

export default async function TareasPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ tarea?: string; parte?: string; repartir?: string }> }) {
  const user = await requirePagePermission('view');
  const [{ projectId }, q] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [p] = await db.select({ name: projects.name }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1);
  if (!p) notFound();
  const [all, people, canEdit] = await Promise.all([listTasks(user.tenantId, { projectId }), teamPeople(user.tenantId), checkPermission('edit').then((r) => r.ok)]);
  const pedida = all.find((t) => t.id === q.tarea);
  const parteDe = (status: string) => (Object.keys(PARTES) as Parte[]).find((k) => (PARTES[k] as readonly string[]).includes(status)) ?? 'hacer';
  // «Repartir» (Supervisión): las que no tienen responsable van primero, en la parte donde estén.
  const repartir = q.repartir === '1';
  const sinNadie = repartir ? all.find((t) => !t.assigneeId && parteDe(t.status) !== 'hecho') : undefined;
  const parte: Parte = pedida ? parteDe(pedida.status) : sinNadie ? parteDe((all.find((t) => !t.assigneeId && t.status === 'pendiente') ?? sinNadie).status) : q.parte && Object.hasOwn(PARTES, q.parte) ? (q.parte as Parte) : 'hacer';
  const lista = all.filter((t) => parteDe(t.status) === parte);
  if (repartir) lista.sort((a, b) => Number(Boolean(a.assigneeId)) - Number(Boolean(b.assigneeId)));
  if (parte === 'hecho') lista.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const activa = pedida ?? lista[0] ?? null;
  const siguiente = parte === 'hacer' ? await upcomingWork(user.tenantId, projectId) : [];
  const eventos = activa ? await taskEvents(user.tenantId, activa.id) : [];
  const base = `/dashboard/projects/${projectId}/tareas`;
  const n = (k: Parte) => all.filter((t) => parteDe(t.status) === k).length;
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="tareas" />
      <Titulo acciones={canEdit ? <ActualizarTareas projectId={projectId} /> : undefined}>Qué hacer</Titulo>
      <Vistas
        etiqueta="Partes de Qué hacer"
        activa={parte}
        items={[
          { key: 'hacer', label: 'Por hacer', href: base, n: n('hacer') },
          { key: 'esperando', label: 'Esperando', href: `${base}?parte=esperando`, n: n('esperando') },
          { key: 'hecho', label: 'Hecho y su resultado', href: `${base}?parte=hecho`, n: n('hecho') }
        ]}
      />
      <p aria-live="polite" className="sr-only">{activa ? anuncio(activa) : ''}</p>
      {activa && siguiente.length > 0 && <a href="#siguiente" className="inline-flex min-h-11 items-center self-start text-sm font-semibold underline underline-offset-2">Adelantar trabajo de la estrategia · {siguiente.reduce((a, b) => a + b.items.length, 0)}</a>}
      {!activa ? (
        parte === 'hacer' && siguiente.length ? (
          <p className="text-base">No queda nada por hacer ahora en este cliente.</p>
        ) : parte === 'hacer' ? (
          <Vacio titulo="Nada por hacer en este cliente" accion={<a href={`/dashboard/projects/${projectId}/estrategia`} className={boton()}>Ver la estrategia</a>}>Las tareas nacen de la estrategia, los arreglos y los artículos.</Vacio>
        ) : (
          <Vacio titulo={parte === 'esperando' ? 'No hay nada esperando' : 'Todavía no hay tareas terminadas'} />
        )
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0"><TareaPanel key={`${activa.id}:${activa.status}`} t={activa} eventos={eventos} personas={people} canEdit={canEdit} /></div>
          <nav aria-label="Tareas" className="min-w-0 space-y-2.5">{lista.slice(0, 60).map((t, i) => <TareaFila key={t.id} t={t} n={i + 1} activa={t.id === activa.id} sinCliente />)}{lista.length > 60 && <p className="text-sm text-muted-foreground">y {lista.length - 60} más</p>}</nav>
        </div>
      )}
      <Adelantar projectId={projectId} bets={siguiente} canEdit={canEdit} sinTareas={!activa} />
    </Pantalla>
  );
}
