// Estrategia SEO · los tres estados con contenido (26 dic 2026): propuesta por decidir, aprobada que espera y activa.
import Link from 'next/link';
import { Aviso, Caja, Chip, TituloSeccion, boton } from '@/components/ui/piezas';
import type { ActiveStrategy, AlertView, ProposalView, StrategyGoal } from '@/lib/seo/estrategia/contrato';
import type { TaskView } from '@/lib/seo/tareas/tareas';
import { hrefTarea, minutos } from '../../../seo/_ui/tarea';
import { Ajustar } from './ajustar';
import { Cancelar, Decidir, RechazarAprobada } from './decidir';
import { Objetivo } from './objetivo-form';
import { Apuesta, ApuestasActivas, Datos, Detalles, Partida, Plegado, Recomendado } from './piezas';
import type { EnCurso } from './trabajo';
import { costeTotal, fecha, horas, sinRepartir, usd } from './vista';

const ENLACE = 'inline-flex min-h-11 items-center font-semibold underline underline-offset-2';

/** Enlace con nombre completo para quien no ve el contexto. Lo de fuera se abre en otra pestaña y se dice. */
function Ir({ href, nombre, children }: { href: string; nombre: string; children: string }) {
  const fuera = /^https?:/i.test(href);
  return <Link href={href} aria-label={fuera ? `${nombre} (se abre en otra pestaña)` : nombre} {...(fuera ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={ENLACE}>{children}</Link>;
}

function Horas({ p, isAdmin }: { p: ProposalView; isAdmin: boolean }) {
  const { hours } = p.doc;
  const coste = isAdmin ? costeTotal(p.doc) : null;
  const libres = sinRepartir(hours);
  const filas = [
    { l: 'Apuestas', v: horas(hours.bets) },
    { l: 'Arreglos', v: horas(hours.reserve) },
    ...(hours.recommendations ? [{ l: 'Reseñas', v: horas(hours.recommendations) }] : []),
    ...(libres ? [{ l: 'Sin repartir', v: horas(libres) }] : []),
    { l: 'Total', v: hours.total == null ? 'Sin dato' : horas(hours.total) },
    ...(isAdmin ? [{ l: 'Coste de datos e IA', v: coste == null ? 'Sin dato' : usd(coste) }] : [])
  ];
  return (
    <>
      <dl className="flex flex-wrap gap-x-8 gap-y-3">{filas.map((f) => <div key={f.l}><dt className="text-sm text-muted-foreground">{f.l}</dt><dd className="font-semibold tabular-nums">{f.v}</dd></div>)}</dl>
      {libres > 0 && hours.unassigned?.why && <p className="max-w-prose text-sm"><span className="font-medium">Sin repartir: </span>{hours.unassigned.why}</p>}
      {isAdmin && p.doc.cost.note && <p className="max-w-prose text-sm text-muted-foreground">{p.doc.cost.note}</p>}
    </>
  );
}

export function Propuesta({ projectId, p, vigente, ahora, kpis, canEdit, isAdmin, hayActiva }: { projectId: string; p: ProposalView; ahora?: { value: number; asOf: string } | null; vigente: StrategyGoal | null | undefined; kpis: { key: string; label: string }[]; canEdit: boolean; isAdmin: boolean; hayActiva: boolean }) {
  const d = p.doc;
  // Se enseña el objetivo que se aprueba: el de la propuesta, no el que tenga ahora el cliente.
  const goal = d.goal;
  const abierta = p.status === 'pendiente' || p.status === 'cambios';
  return (
    <>
      {!abierta && <Aviso titulo={`Aprobada. Empieza el ${fecha(d.startsOn)}.`}>Hasta entonces, sigue con <Link href={`/dashboard/projects/${projectId}/plan`} className="font-semibold underline underline-offset-2">Arreglos</Link>.</Aviso>}
      {abierta && !isAdmin && <Aviso titulo="Pendiente de dirección.">Al aprobarla se encargan las tareas.{canEdit && <> Si algo no te cuadra, <a href="#dudas" className="font-semibold underline underline-offset-2">deja una duda</a>.</>}</Aviso>}
      {abierta && p.decisionReason && <Aviso titulo="Se pidieron cambios:">{p.decisionReason}</Aviso>}
      {/* La `key` rehace el formulario cuando llega un objetivo guardado. */}
      <Objetivo key={JSON.stringify([goal, vigente])} projectId={projectId} goal={goal} vigente={vigente} ahora={ahora} bets={d.bets} kpis={kpis} finPrevisto={d.endsOn} canEdit={isAdmin && abierta} />
      <section aria-label="Punto de partida" className="space-y-3"><TituloSeccion nota={d.caseWhy}>De dónde partimos</TituloSeccion><Partida figures={d.baseline} /></section>
      <section aria-label="Apuestas" className="space-y-3">
        <TituloSeccion>{d.bets.length === 1 ? 'La apuesta' : 'Las apuestas'}</TituloSeccion>
        {d.bets.length ? d.bets.map((b, i) => <Apuesta key={b.key} bet={b} n={i + 1}>{abierta && isAdmin && <Ajustar projectId={projectId} proposalId={p.id} version={p.updatedAt} bet={b} />}</Apuesta>) : <p className="text-sm text-muted-foreground">Esta propuesta no trae ninguna apuesta.</p>}
      </section>
      <Caja id="decidir" tono={abierta && isAdmin && goal ? 'foco' : 'normal'} aria-labelledby="decidir-t" className="scroll-mt-20 space-y-4">
        <h2 id="decidir-t" className="text-lg font-semibold">{abierta && isAdmin ? 'Horas y decisión' : 'Horas'}</h2>
        <Horas p={p} isAdmin={isAdmin} />
        {abierta && isAdmin && <Decidir projectId={projectId} proposalId={p.id} version={p.updatedAt} bets={d.bets} falta={p.falta ?? (goal ? [] : ['objetivo'])} espera={hayActiva} />}
        {isAdmin && p.waitingStart && <RechazarAprobada projectId={projectId} proposalId={p.id} />}
      </Caja>
      <Recomendado doc={d} base={`/dashboard/projects/${projectId}`} />
      <Detalles doc={d} />
    </>
  );
}

const TONO_AVISO = { grave: 'mal', aviso: 'aviso', info: 'info' } as const;
/** `breve`: con un cambio por decidir, el detalle de cada aviso va plegado para no competir con la decisión. */
export function Avisos({ avisos, breve }: { avisos: AlertView[]; breve?: boolean }) {
  if (!avisos.length) return null;
  return (
    <ul aria-label="Avisos" className="divide-y rounded-xl border bg-card">
      {avisos.slice(0, 5).map((a) => (
        <li key={a.id} className="space-y-1 px-4 py-3 text-sm"><p className="flex flex-wrap items-center gap-2"><Chip tono={TONO_AVISO[a.severity as keyof typeof TONO_AVISO] ?? 'info'}>{a.severity === 'grave' ? 'Grave' : 'Aviso'}</Chip><strong className="min-w-0 [overflow-wrap:anywhere]">{a.title}</strong></p>{breve ? <details><summary aria-label={`Ver el detalle: ${a.title}`} className="inline-flex min-h-11 cursor-pointer items-center font-semibold focus-visible:outline-2 focus-visible:outline-ring">Ver el detalle</summary><p className="max-w-prose text-muted-foreground">{a.detail}</p></details> : <p className="max-w-prose text-muted-foreground">{a.detail}</p>}{a.action && <Ir href={a.action.href} nombre={`${a.action.label}: ${a.title}`}>{a.action.label}</Ir>}</li>
      ))}
      {avisos.length > 5 && <li className="px-4 py-3 text-sm text-muted-foreground">y {avisos.length - 5} más</li>}
    </ul>
  );
}

/** Lo que toca ahora y para qué sirve: «haces esto para conseguir aquello». */
export function EstaSemana({ projectId, a, tareas, enCurso, foco }: { projectId: string; a: ActiveStrategy; tareas: TaskView[]; enCurso: EnCurso[] | null; foco: boolean }) {
  const base = `/dashboard/projects/${projectId}`;
  const siguiente = a.bets.filter((b) => b.status === 'activa').flatMap((b) => b.items.map((i) => ({ ...i, bet: b.title }))).filter((i) => i.status === 'previsto' || i.status === 'aprobado').sort((x, y) => x.week.localeCompare(y.week))[0];
  const esperan = (enCurso ?? []).filter((x) => x.espera);
  return (
    <Caja tono={foco ? 'foco' : 'normal'} aria-labelledby="semana-t" className="space-y-3">
      <h2 id="semana-t" className="text-lg font-semibold">Esta semana</h2>
      {tareas.length ? (
        <ul className="divide-y">
          {tareas.slice(0, 3).map((t) => (
            <li key={t.id} className="py-1">
              <Link href={hrefTarea(t)} className="block min-h-11 rounded-lg py-2 focus-visible:outline-2 focus-visible:outline-ring">
                <span className="block font-semibold text-pretty underline-offset-2 [overflow-wrap:anywhere] hover:underline">{t.title}</span>
                <span className="block text-sm text-muted-foreground">{t.purpose ? `Para: ${t.purpose.bet} · ` : ''}{minutos(t.minutes)}{t.assigneeName ? ` · ${t.assigneeName}` : ''}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">{siguiente ? <>{esperan.length ? 'Nada que hacer ahora.' : 'Nada de la estrategia por hacer.'} Lo siguiente: <strong>{siguiente.title}</strong>, la semana del {fecha(siguiente.week)}.</> : esperan.length ? 'Nada que hacer ahora: lo que queda está en espera.' : enCurso ? 'No queda trabajo de la estrategia por hacer.' : 'No se pudo comprobar qué queda en marcha.'}</p>
      )}
      {esperan.length > 0 && (
        <div className="space-y-1">
          <h3 className="flex items-center gap-2 text-sm font-semibold">En espera <Chip>{esperan.length}</Chip></h3>
          <ul className="text-sm">
            {esperan.slice(0, 3).map((x, i) => <li key={x.slotId ?? i} className="flex flex-wrap items-center gap-x-2 [overflow-wrap:anywhere]">{x.href || x.comprobar ? <Ir href={x.href ?? `${base}/estrategia/seguimiento`} nombre={x.title}>{x.title}</Ir> : <span className="inline-flex min-h-11 items-center font-semibold">{x.title}</span>}<span className="text-muted-foreground">{x.espera}</span></li>)}
          </ul>
          {esperan.length > 3 && <Link href={`${base}/estrategia/seguimiento`} className={`text-sm ${ENLACE}`}>Ver {esperan.length - 3} más</Link>}
        </div>
      )}
      <p className="flex flex-wrap gap-x-5"><Link href={`${base}/tareas`} className={ENLACE}>{tareas.length > 3 ? `Ver las ${tareas.length} tareas` : 'Ver qué hacer'}</Link>{!tareas.length && <Link href={`${base}/plan`} className={ENLACE}>Seguir con Arreglos</Link>}</p>
    </Caja>
  );
}

/** Lo primero de una estrategia en marcha: el objetivo en una línea y cómo va cada apuesta. */
export function Tira({ projectId, a, vigente, kpis, isAdmin }: { projectId: string; a: ActiveStrategy; vigente: StrategyGoal | null | undefined; kpis: { key: string; label: string }[]; isAdmin: boolean }) {
  const base = `/dashboard/projects/${projectId}`;
  return (
    <Caja aria-label="Objetivo y apuestas" className="space-y-3 p-4">
      <Objetivo key={JSON.stringify([a.doc.goal, vigente])} projectId={projectId} goal={a.doc.goal} vigente={vigente} kpis={kpis} finPrevisto={a.endsOn} canEdit={isAdmin} enMarcha />
      {a.data.state !== 'bien' && <Datos data={a.data} base={base} />}
      <ApuestasActivas a={a} base={base} />
    </Caja>
  );
}

export function Activa({ projectId, a, isAdmin }: { projectId: string; a: ActiveStrategy; isAdmin: boolean }) {
  const base = `/dashboard/projects/${projectId}`;
  return (
    <>
      <section aria-label="Cifras" className="space-y-3"><TituloSeccion>Desde el inicio</TituloSeccion><Partida figures={a.doc.baseline} now={a.now} /></section>
      <Recomendado doc={a.doc} base={base} breve />
      <section aria-label="Lo aprobado" className="grid gap-2.5">
        <TituloSeccion nota={`Versión ${a.versionN}`} accion={<Link href={`${base}/estrategia/historial`} className={`text-sm ${ENLACE}`}>Ver versiones</Link>}>Lo que se aprobó</TituloSeccion>
        <Plegado titulo="Cada apuesta, al detalle" n={a.doc.bets.length}>{a.doc.bets.map((b, i) => <Apuesta key={b.key} bet={b} n={i + 1} plana />)}</Plegado>
        <Detalles doc={a.doc} />
        {isAdmin && <Plegado titulo="Cancelar esta estrategia"><Cancelar projectId={projectId} cycleId={a.cycleId} /></Plegado>}
      </section>
    </>
  );
}
