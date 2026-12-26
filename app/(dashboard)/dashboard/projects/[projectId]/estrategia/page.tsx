// Proyecto SEO → Estrategia (26 dic 2026, docs/seo/ESTRATEGIA-ESPECIFICACION.md §4). Pregunta de la pantalla: «¿a qué apostamos y qué
// hago ahora?». Un estado cada vez: sin propuesta, por decidir, aprobada que espera, activa (con su cambio de apuesta) o error.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { Aviso, Fallo, Pantalla, Titulo, Vacio, Vistas, boton } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { kpiProvider } from '@/lib/core/capabilities';
import { gatherFacts } from '@/lib/seo/arranque/arranque';
import { strategyStates } from '@/lib/seo/cartera/cartera';
import { listAlerts } from '@/lib/seo/estrategia/avisos';
import { openChange } from '@/lib/seo/estrategia/cambio';
import { listNotes } from '@/lib/seo/estrategia/notas';
import { getGoal } from '@/lib/seo/estrategia/objetivo';
import { lastProposals, openProposal } from '@/lib/seo/estrategia/propuesta';
import { getActive } from '@/lib/seo/estrategia/seguimiento';
import { listTasks } from '@/lib/seo/tareas/tareas';
import { ProjectSeoNav } from '../seo-nav';
import { CambioApuesta } from './cambio-apuesta';
import { Proponer } from './decidir';
import { Dudas } from './dudas';
import { Activa, Avisos, EstaSemana, Propuesta } from './estrategia-panel';
import { activeFor, enumera, faltaPara, fecha, proposalFor } from './vista';

export const metadata = { title: 'Estrategia SEO' };

export default async function EstrategiaPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ ver?: string }> }) {
  const user = await requirePagePermission('view');
  const [{ projectId }, { ver }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1);
  if (!p) notFound();
  const t = user.tenantId;
  const base = `/dashboard/projects/${projectId}`;
  const fallos = new Set<string>();
  // Un bloque que falla no tumba la pantalla: se dice en su sitio.
  const safe = <T,>(x: Promise<T>, si: T, que: string) => x.catch((e) => { console.error(`[seo] estrategia ${que}:`, e instanceof Error ? e.message : e); fallos.add(que); return si; });
  const [canEdit, isAdmin, activaRaw, propuestaRaw, cambioRaw, goal, notas, avisos, tareas] = await Promise.all([
    checkPermission('edit').then((r) => r.ok),
    checkPermission('admin').then((r) => r.ok),
    safe(getActive(t, projectId), null, 'la estrategia'),
    safe(openProposal(t, projectId), null, 'la estrategia'),
    safe(openChange(t, projectId), null, 'el cambio propuesto'),
    safe(getGoal(t, projectId), null, 'el objetivo'),
    safe(listNotes(t, projectId), [], 'las dudas'),
    safe(listAlerts(t, projectId), [], 'los avisos'),
    safe(listTasks(t, { projectId, status: ['pendiente'] }), [], 'las tareas')
  ]);
  // El coste se quita aquí, en el servidor: a quien no es administrador no le llega.
  const activa = activaRaw && activeFor(activaRaw, isAdmin);
  const propuesta = propuestaRaw && proposalFor(propuestaRaw, isAdmin);
  const cambio = cambioRaw && proposalFor(cambioRaw, isAdmin);
  const verPropuesta = Boolean(propuesta && (!activa || ver === 'propuesta'));
  const doc = verPropuesta ? propuesta!.doc : activa?.doc;
  const porDecidir = propuesta && (propuesta.status === 'pendiente' || propuesta.status === 'cambios');
  const deEstrategia = activa ? tareas.filter((x) => x.cycleLineId && activa.bets.some((b) => b.lineId === x.cycleLineId)) : [];
  const vacio = !activa && !propuesta && !fallos.has('la estrategia');
  const [anteriores, datos, estados] = vacio ? await Promise.all([safe(lastProposals(t, projectId, 1), [], 'la propuesta anterior'), safe(gatherFacts(t, projectId, []), null, 'lo que falta'), safe(strategyStates(t, [projectId]), new Map(), 'el estado')]) : [[], null, new Map()];
  const falta = datos ? faltaPara({ client: Boolean(p.clientId), monthlyHours: datos.monthlyHours, web: Boolean(datos.web.url), searchConsole: datos.gsc !== 'sin_asignar' }) : [];
  const rechazada = anteriores.find((x) => x.status === 'rechazada');
  // Trimestre creado con el método anterior: sigue en marcha, pero no tiene documento que enseñar.
  const antiguo = vacio && ['activa', 'prorroga'].includes(estados.get(projectId)?.key ?? '');

  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="estrategia" />
      <Titulo
        contexto={verPropuesta ? `${doc!.name} · del ${fecha(doc!.startsOn)} al ${fecha(doc!.endsOn)}` : activa ? `${activa.name} · semana ${activa.week} de ${activa.weeks}` : undefined}
        bajada={doc?.summary}
        acciones={verPropuesta && porDecidir && isAdmin ? <a href="#decidir" className={boton('borde')}>Ir a la decisión</a> : undefined}
      >
        {verPropuesta && porDecidir ? 'Estrategia propuesta' : 'Estrategia'}
      </Titulo>

      {fallos.size > 0 && <Fallo que={enumera([...fallos])} href={`${base}/estrategia`} />}
      {activa && propuesta && (
        <Vistas etiqueta="Qué estrategia ver" activa={verPropuesta ? 'propuesta' : 'marcha'} items={[{ key: 'marcha', label: 'En marcha', href: `${base}/estrategia` }, { key: 'propuesta', label: porDecidir ? 'Siguiente, por decidir' : 'Siguiente, aprobada', href: `${base}/estrategia?ver=propuesta` }]} />
      )}

      {vacio && (
        <Vacio
          titulo={antiguo ? 'Hay un trimestre anterior en marcha' : 'Aún no hay estrategia'}
          accion={
            <div className="flex flex-col items-center gap-3">
              {isAdmin && falta.length > 0 && <p className="max-w-md text-sm"><strong>Falta {enumera(falta.map((f) => f.text))}.</strong> <Link href={`${base}/edit`} className="font-semibold underline underline-offset-2">Editar proyecto</Link></p>}
              {rechazada?.decisionReason && <p className="max-w-md text-sm text-muted-foreground">La anterior se rechazó: {rechazada.decisionReason}</p>}
              {isAdmin ? <Proponer projectId={projectId} /> : <p className="text-sm">La propone un administrador.</p>}
              <Link href={`${base}/${antiguo ? 'tareas' : 'plan'}`} className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-2">{antiguo ? 'Ver sus tareas' : 'Seguir con Arreglos'}</Link>
            </div>
          }
        >
          {antiguo ? 'Se aprobó con el método anterior. La nueva empieza cuando acabe.' : 'Brain mira la web y propone a qué apostar este trimestre. No encarga nada.'}
        </Vacio>
      )}

      {verPropuesta && propuesta && <Propuesta projectId={projectId} p={propuesta} goal={porDecidir ? goal : (propuesta.doc.goal ?? goal)} kpis={(kpiProvider()?.list() ?? []).map((k) => ({ key: k.key, label: k.label }))} isAdmin={isAdmin} hayActiva={Boolean(activa)} />}

      {activa && !verPropuesta && (
        <>
          {activa.extendedUntil && <Aviso titulo={`Prorrogada hasta el ${fecha(activa.extendedUntil)}.`}>Sigue lo aprobado; no empieza nada nuevo.</Aviso>}
          {cambio && <CambioApuesta projectId={projectId} p={cambio} isAdmin={isAdmin} />}
          <EstaSemana projectId={projectId} a={activa} tareas={deEstrategia} />
          <Avisos avisos={avisos} />
          <Activa projectId={projectId} a={activa} isAdmin={isAdmin} />
        </>
      )}

      {(activa || propuesta) && <Dudas projectId={projectId} notas={notas} apuestas={(doc?.bets ?? []).map((b) => ({ key: b.key, title: b.title }))} canEdit={canEdit} isAdmin={isAdmin} />}
    </Pantalla>
  );
}
