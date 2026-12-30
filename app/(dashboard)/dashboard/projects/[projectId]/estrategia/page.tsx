// Proyecto SEO → Estrategia (26 dic 2026, docs/seo/ESTRATEGIA-ESPECIFICACION.md §4). Pregunta de la pantalla: «¿a qué apostamos y qué
// hago ahora?». Un estado cada vez: sin propuesta, por decidir, aprobada que espera, activa (con su cambio de apuesta) o error.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { Aviso, Caja, Fallo, Pantalla, Titulo, Vacio, Vistas, boton } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { kpiProvider } from '@/lib/core/capabilities';
import { gatherFacts } from '@/lib/seo/arranque/arranque';
import { strategyStates } from '@/lib/seo/cartera/cartera';
import { cuandoVa } from '@/lib/seo/cartera/rules';
import { listAlerts } from '@/lib/seo/estrategia/avisos';
import { openChange } from '@/lib/seo/estrategia/cambio';
import { listNotes } from '@/lib/seo/estrategia/notas';
import { getGoal, goalNow } from '@/lib/seo/estrategia/objetivo';
import { lastProposals, openProposal } from '@/lib/seo/estrategia/propuesta';
import { getActive } from '@/lib/seo/estrategia/seguimiento';
import { getContexto } from '@/lib/seo/paginas/paginas';
import { listTasks, madridToday } from '@/lib/seo/tareas/tareas';
import { addDays } from '@/lib/seo/tareas/rules';
import { ProjectSeoNav } from '../seo-nav';
import { CambioApuesta } from './cambio-apuesta';
import { AprobarPendiente, Proponer } from './decidir';
import { Contexto } from './contexto-form';
import { Dudas } from './dudas';
import { ConResultado, Resultado } from './accion';
import { Activa, Avisos, EstaSemana, Propuesta, Tira } from './estrategia-panel';
import { Objetivo } from './objetivo-form';
import { trabajosEnCurso, type EnCurso } from './trabajo';
import { activeFor, enumera, faltaPara, fecha, loQueFalta, proposalFor, resumenActiva, tocaPreparar } from './vista';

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
  const [canEdit, isAdmin, activaRaw, propuestaRaw, cambioRaw, goal, notas, avisos, tareas, contexto] = await Promise.all([
    checkPermission('edit').then((r) => r.ok),
    checkPermission('admin').then((r) => r.ok),
    safe(getActive(t, projectId), null, 'la estrategia'),
    safe(openProposal(t, projectId), null, 'la estrategia'),
    safe(openChange(t, projectId), null, 'el cambio propuesto'),
    safe(getGoal(t, projectId), null, 'el objetivo'),
    safe(listNotes(t, projectId), [], 'las dudas'),
    safe(listAlerts(t, projectId), [], 'los avisos'),
    safe(listTasks(t, { projectId, status: ['pendiente'] }), [], 'las tareas'),
    safe(getContexto(t, projectId), null, 'el contexto')
  ]);
  // El coste se quita aquí, en el servidor: a quien no es administrador no le llega.
  const activa = activaRaw && activeFor(activaRaw, isAdmin);
  const propuesta = propuestaRaw && proposalFor(propuestaRaw, isAdmin);
  const cambio = cambioRaw && proposalFor(cambioRaw, isAdmin);
  const verPropuesta = Boolean(propuesta && (!activa || ver === 'propuesta'));
  const doc = verPropuesta ? propuesta!.doc : activa?.doc;
  const porDecidir = propuesta && (propuesta.status === 'pendiente' || propuesta.status === 'cambios');
  const deEstrategia = activa ? tareas.filter((x) => x.cycleLineId && activa.bets.some((b) => b.lineId === x.cycleLineId)) : [];
  // En las últimas cuatro semanas, sin otra propuesta viva (por ejemplo, porque se rechazó), se puede preparar la siguiente.
  const preparar = Boolean(isAdmin && activa && !propuesta && !fallos.has('la estrategia') && tocaPreparar(activa.endsOn));
  const [enCurso, previas] = await Promise.all([activa && !verPropuesta ? safe<EnCurso[] | null>(trabajosEnCurso(t, projectId, activa.cycleId), null, 'el trabajo en marcha') : null, preparar ? safe(lastProposals(t, projectId, 1), [], 'la propuesta anterior') : []]);
  const siguienteRechazada = previas.find((x) => x.status === 'rechazada' && x.kind === 'siguiente');
  // Un solo foco: primero lo que frena el trabajo, después el cambio por decidir; si no hay nada que decidir, «Esta semana».
  const foco = isAdmin && activa && activa.pendingApproval > 0 ? 'aprobar' : isAdmin && cambio ? 'cambio' : 'semana';
  const kpis = (kpiProvider()?.list() ?? []).map((k) => ({ key: k.key, label: k.label }));
  const vacio = !activa && !propuesta && !fallos.has('la estrategia');
  const [anteriores, datos, estados] = vacio ? await Promise.all([safe(lastProposals(t, projectId, 1), [], 'la propuesta anterior'), safe(gatherFacts(t, projectId, []), null, 'lo que falta'), safe(strategyStates(t, [projectId]), new Map(), 'el estado')]) : [[], null, new Map()];
  const falta = datos ? faltaPara({ client: Boolean(p.clientId), monthlyHours: datos.monthlyHours, web: Boolean(datos.web.url), searchConsole: datos.gsc !== 'sin_asignar' }) : [];
  const rechazada = anteriores.find((x) => x.status === 'rechazada');
  // Trimestre creado con el método anterior: sigue en marcha, pero no tiene documento que enseñar.
  const antiguo = vacio && ['activa', 'prorroga'].includes(estados.get(projectId)?.key ?? '');

  // Solo para quien puede corregirlo. Si no se puede medir, no se avisa: no es un fallo de la pantalla.
  // Tampoco si es el objetivo de la que está en marcha: su cifra de partida es la de cuando empezó y no se cambia.
  const propio = !activa || Boolean(activa.doc.goal && activa.doc.goal.objectiveId !== propuesta?.doc.goal?.objectiveId);
  const aRevisar = !isAdmin ? null : verPropuesta && porDecidir ? (propio ? propuesta!.doc.goal : null) : vacio ? goal : null;
  const ahora = aRevisar?.kpiKey ? await goalNow(t, projectId, aRevisar.kpiKey).catch(() => null) : null;

  return (
    <ConResultado>
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="estrategia" />
      <Titulo
        contexto={verPropuesta ? `${doc!.name} · del ${fecha(doc!.startsOn)} al ${fecha(doc!.endsOn)}` : activa ? `${activa.name} · ${cuandoVa(activa.startsOn, activa.endsOn, madridToday()).toLowerCase()}` : undefined}
        bajada={activa && !verPropuesta ? resumenActiva(activa) : doc?.summary}
        acciones={verPropuesta && porDecidir && isAdmin ? <a href="#decidir" className={boton('borde')}>Ir a la decisión</a> : undefined}
      >
        {verPropuesta && porDecidir ? 'Estrategia propuesta' : 'Estrategia'}
      </Titulo>

      <Resultado projectId={projectId} />
      {fallos.size > 0 && <Fallo que={enumera([...fallos])} href={`${base}/estrategia`} />}
      {activa && propuesta && (
        <Vistas etiqueta="Qué estrategia ver" activa={verPropuesta ? 'propuesta' : 'marcha'} items={[{ key: 'marcha', label: 'En marcha', href: `${base}/estrategia` }, { key: 'propuesta', label: porDecidir ? 'Siguiente, por decidir' : 'Siguiente, aprobada', href: `${base}/estrategia?ver=propuesta` }]} />
      )}

      {/* Antes de proponer: lo que se cuente aquí cambia la propuesta. Con una en marcha, baja al final. */}
      {vacio && !fallos.has('el contexto') && <Contexto projectId={projectId} c={contexto} canEdit={canEdit} />}
      {vacio && (
        <Vacio
          titulo={antiguo ? 'Hay un trimestre anterior en marcha' : 'Aún no hay estrategia'}
          accion={
            <div className="flex flex-col items-center gap-3">
              {isAdmin && falta.length > 0 && <p className="max-w-md text-sm"><strong>{loQueFalta(falta.map((f) => f.text))}.</strong> <Link href={`${base}/edit`} className="font-semibold underline underline-offset-2">Editar proyecto</Link></p>}
              {rechazada?.decisionReason && <p className="max-w-md text-sm text-muted-foreground">La anterior se rechazó: {rechazada.decisionReason}</p>}
              {isAdmin ? <Proponer projectId={projectId} /> : <p className="text-sm">La propone dirección.</p>}
              <Link href={`${base}/${antiguo ? 'tareas' : 'plan'}`} className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-2">{antiguo ? 'Ver sus tareas' : 'Seguir con Arreglos'}</Link>
            </div>
          }
        >
          {antiguo ? 'Se aprobó con el método anterior. La nueva empieza cuando acabe.' : 'Brain mira la web y propone a qué apostar este trimestre. No encarga nada.'}
        </Vacio>
      )}

      {/* El objetivo va antes que la propuesta: se puede poner sin tenerla. */}
      {vacio && isAdmin && !fallos.has('el objetivo') && <Objetivo key={goal ? `${goal.objectiveId}:${goal.title}:${goal.baseline}:${goal.target}:${goal.dueOn}` : 'sin'} projectId={projectId} goal={goal} ahora={ahora} kpis={kpis} finPrevisto={addDays(madridToday(), 91)} canEdit cerrado />}

      {verPropuesta && propuesta && <Propuesta projectId={projectId} p={propuesta} ahora={ahora} canEdit={canEdit} vigente={fallos.has('el objetivo') ? undefined : goal} kpis={kpis} isAdmin={isAdmin} hayActiva={Boolean(activa)} />}

      {activa && !verPropuesta && (
        <>
          <Tira projectId={projectId} a={activa} vigente={fallos.has('el objetivo') ? undefined : goal} kpis={kpis} isAdmin={isAdmin} />
          {activa.pendingApproval > 0 && (
            <Caja tono={foco === 'aprobar' ? 'foco' : 'normal'} aria-label="Trabajos sin aprobar" className="space-y-3">
              <div className="space-y-1"><h2 className="font-semibold">{activa.pendingApproval === 1 ? 'Queda 1 trabajo sin aprobar' : `Quedan ${activa.pendingApproval} trabajos sin aprobar`}</h2><p className="text-sm text-muted-foreground">{isAdmin ? 'Hasta entonces no se encargan.' : 'Los aprueba dirección. Hasta entonces no se encargan.'}</p></div>
              {isAdmin && <AprobarPendiente projectId={projectId} cycleId={activa.cycleId} n={activa.pendingApproval} />}
            </Caja>
          )}
          {cambio && isAdmin && <CambioApuesta projectId={projectId} p={cambio} isAdmin foco={foco === 'cambio'} />}
          <EstaSemana projectId={projectId} a={activa} tareas={deEstrategia} enCurso={enCurso} foco={foco === 'semana'} />
          {cambio && !isAdmin && <CambioApuesta projectId={projectId} p={cambio} isAdmin={false} />}
          {activa.extendedUntil && <Aviso titulo={`Prorrogada hasta el ${fecha(activa.extendedUntil)}.`}>Sigue lo aprobado; no empieza nada nuevo.</Aviso>}
          {preparar && (
            <Caja aria-label="Siguiente estrategia" className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1"><h2 className="font-semibold">Toca preparar la siguiente</h2><p className="max-w-prose text-sm text-muted-foreground">{siguienteRechazada?.decisionReason ? `La anterior propuesta se rechazó: ${siguienteRechazada.decisionReason}` : `La actual acaba el ${fecha(activa.endsOn)}.`}</p></div>
              <Proponer projectId={projectId} texto="Proponer la siguiente" tipo="borde" />
            </Caja>
          )}
          <Avisos avisos={avisos} breve={Boolean(cambio)} />
          <Activa projectId={projectId} a={activa} isAdmin={isAdmin} />
        </>
      )}

      {!vacio && !fallos.has('el contexto') && <Contexto projectId={projectId} c={contexto} canEdit={canEdit} breve />}
      {(activa || propuesta) && <Dudas projectId={projectId} notas={notas} apuestas={(doc?.bets ?? []).map((b) => ({ key: b.key, title: b.title }))} canEdit={canEdit} isAdmin={isAdmin} />}
    </Pantalla>
    </ConResultado>
  );
}
