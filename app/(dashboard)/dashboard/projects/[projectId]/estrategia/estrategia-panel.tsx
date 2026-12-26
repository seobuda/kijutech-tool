// Estrategia SEO · los tres estados con contenido (26 dic 2026): propuesta por decidir, aprobada que espera y activa.
import Link from 'next/link';
import { Aviso, Caja, Chip, TituloSeccion, boton } from '@/components/ui/piezas';
import type { ActiveStrategy, AlertView, ProposalView, StrategyGoal } from '@/lib/seo/estrategia/contrato';
import type { TaskView } from '@/lib/seo/tareas/tareas';
import { hrefTarea, minutos } from '../../../seo/_ui/tarea';
import { Ajustar } from './ajustar';
import { Cancelar, Decidir } from './decidir';
import { Objetivo } from './objetivo-form';
import { Apuesta, ApuestasActivas, Detalles, Partida, Plegado } from './piezas';
import { costeTotal, fecha, horas, metaTexto, usd } from './vista';

const ENLACE = 'inline-flex min-h-11 items-center font-semibold underline underline-offset-2';

function Horas({ p, isAdmin }: { p: ProposalView; isAdmin: boolean }) {
  const { hours } = p.doc;
  const coste = isAdmin ? costeTotal(p.doc) : null;
  const filas = [
    { l: 'Apuestas', v: horas(hours.bets) },
    { l: 'Arreglos', v: horas(hours.reserve) },
    ...(hours.recommendations ? [{ l: 'Reseñas', v: horas(hours.recommendations) }] : []),
    { l: 'Total', v: hours.total == null ? 'Sin dato' : horas(hours.total) },
    ...(isAdmin ? [{ l: 'Coste de datos e IA', v: coste == null ? 'Sin dato' : usd(coste) }] : [])
  ];
  return (
    <>
      <dl className="flex flex-wrap gap-x-8 gap-y-3">{filas.map((f) => <div key={f.l}><dt className="text-sm text-muted-foreground">{f.l}</dt><dd className="text-lg font-semibold tabular-nums">{f.v}</dd></div>)}</dl>
      {isAdmin && p.doc.cost.note && <p className="max-w-prose text-sm text-muted-foreground">{p.doc.cost.note}</p>}
    </>
  );
}

export function Propuesta({ projectId, p, goal, kpis, isAdmin, hayActiva }: { projectId: string; p: ProposalView; goal: StrategyGoal | null; kpis: { key: string; label: string }[]; isAdmin: boolean; hayActiva: boolean }) {
  const d = p.doc;
  const abierta = p.status === 'pendiente' || p.status === 'cambios';
  return (
    <>
      {!abierta && <Aviso titulo={`Aprobada. Empieza el ${fecha(d.startsOn)}.`}>Hasta entonces, sigue con <Link href={`/dashboard/projects/${projectId}/plan`} className="font-semibold underline underline-offset-2">Arreglos</Link>.</Aviso>}
      {abierta && p.decisionReason && <Aviso titulo="Se pidieron cambios:">{p.decisionReason}</Aviso>}
      {/* La `key` rehace el formulario cuando llega un objetivo guardado. */}
      <Objetivo key={goal ? `${goal.objectiveId}:${goal.title}:${goal.target}:${goal.dueOn}` : 'sin'} projectId={projectId} goal={goal} kpis={kpis} finPrevisto={d.endsOn} canEdit={isAdmin && abierta} />
      <section aria-label="Punto de partida" className="space-y-3"><TituloSeccion nota={d.caseWhy}>De dónde partimos</TituloSeccion><Partida figures={d.baseline} /></section>
      <section aria-label="Apuestas" className="space-y-3">
        <TituloSeccion>{d.bets.length === 1 ? 'La apuesta' : 'Las apuestas'}</TituloSeccion>
        {d.bets.length ? d.bets.map((b, i) => <Apuesta key={b.key} bet={b} n={i + 1}>{abierta && isAdmin && <Ajustar projectId={projectId} proposalId={p.id} bet={b} />}</Apuesta>) : <p className="text-sm text-muted-foreground">Esta propuesta no trae ninguna apuesta.</p>}
      </section>
      <Caja id="decidir" tono={abierta && isAdmin ? 'foco' : 'normal'} aria-labelledby="decidir-t" className="scroll-mt-20 space-y-4">
        <h2 id="decidir-t" className="text-lg font-semibold">{abierta ? 'Horas y decisión' : 'Horas'}</h2>
        <Horas p={p} isAdmin={isAdmin} />
        {abierta && (isAdmin ? <Decidir projectId={projectId} proposalId={p.id} sinObjetivo={!goal} espera={hayActiva} /> : <p className="text-sm text-muted-foreground">La decide un administrador. Si algo no te cuadra, deja una duda.</p>)}
      </Caja>
      {d.recommendations.map((r) => (
        <Caja key={r.key} tono="duda" className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1"><h2 className="flex flex-wrap items-center gap-2 font-semibold">{r.title}<Chip>Recomendado</Chip></h2><p className="max-w-prose text-sm text-muted-foreground">{r.why}</p></div>
          <Link href={`/dashboard/projects/${projectId}/estrategia/resenas`} className={boton('borde')}>Ver reseñas</Link>
        </Caja>
      ))}
      <Detalles doc={d} />
    </>
  );
}

const TONO_AVISO = { grave: 'mal', aviso: 'aviso', info: 'info' } as const;
export function Avisos({ avisos }: { avisos: AlertView[] }) {
  if (!avisos.length) return null;
  return (
    <ul aria-label="Avisos" className="divide-y rounded-xl border bg-card">
      {avisos.slice(0, 5).map((a) => (
        <li key={a.id} className="space-y-1 px-4 py-3 text-sm"><p className="flex flex-wrap items-center gap-2"><Chip tono={TONO_AVISO[a.severity as keyof typeof TONO_AVISO] ?? 'info'}>{a.severity === 'grave' ? 'Grave' : 'Aviso'}</Chip><strong className="min-w-0 [overflow-wrap:anywhere]">{a.title}</strong></p><p className="max-w-prose text-muted-foreground">{a.detail}</p></li>
      ))}
    </ul>
  );
}

/** Lo que toca ahora y para qué sirve: «haces esto para conseguir aquello». */
export function EstaSemana({ projectId, a, tareas }: { projectId: string; a: ActiveStrategy; tareas: TaskView[] }) {
  const base = `/dashboard/projects/${projectId}`;
  const siguiente = a.bets.filter((b) => b.status === 'activa').flatMap((b) => b.items.map((i) => ({ ...i, bet: b.title }))).filter((i) => i.status === 'previsto' || i.status === 'aprobado').sort((x, y) => x.week.localeCompare(y.week))[0];
  const meta = a.doc.goal?.title;
  return (
    <Caja tono="foco" aria-labelledby="semana-t" className="space-y-3">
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
        <p className="text-sm">{siguiente ? <>Nada de la estrategia por hacer. Lo siguiente: <strong>{siguiente.title}</strong>, la semana del {fecha(siguiente.week)}.</> : 'No queda trabajo de la estrategia por hacer.'}</p>
      )}
      {meta && tareas.length > 0 && <p className="text-sm"><span className="text-muted-foreground">Con esto buscamos: </span>{meta}</p>}
      <p className="flex flex-wrap gap-x-5"><Link href={`${base}/tareas`} className={ENLACE}>{tareas.length > 3 ? `Ver las ${tareas.length} tareas` : 'Ver qué hacer'}</Link>{!tareas.length && <Link href={`${base}/plan`} className={ENLACE}>Seguir con Arreglos</Link>}</p>
    </Caja>
  );
}

export function Activa({ projectId, a, isAdmin }: { projectId: string; a: ActiveStrategy; isAdmin: boolean }) {
  const base = `/dashboard/projects/${projectId}`;
  const g = a.doc.goal;
  return (
    <>
      <section aria-label="Objetivo" className="space-y-3">
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">Objetivo del cliente{g?.provisional && <Chip tono="aviso">Provisional</Chip>}</h2>
          <p className="text-lg font-semibold text-pretty [overflow-wrap:anywhere]">{g?.title ?? 'Sin objetivo'}</p>
          {g && metaTexto(g) && <p className="text-sm text-muted-foreground tabular-nums">{metaTexto(g)}</p>}
        </div>
        <Partida figures={a.doc.baseline} now={a.now} />
      </section>
      <section aria-label="Apuestas" className="space-y-3"><TituloSeccion>Las apuestas</TituloSeccion><ApuestasActivas a={a} base={base} /></section>
      <section aria-label="Lo aprobado" className="grid gap-2.5">
        <TituloSeccion nota={`Versión ${a.versionN}`} accion={<Link href={`${base}/estrategia/historial`} className={`text-sm ${ENLACE}`}>Ver versiones</Link>}>Lo que se aprobó</TituloSeccion>
        <Plegado titulo="Cada apuesta, al detalle" n={a.doc.bets.length}><div className="grid gap-3">{a.doc.bets.map((b, i) => <Apuesta key={b.key} bet={b} n={i + 1} />)}</div></Plegado>
        <Detalles doc={a.doc} />
        {isAdmin && <Plegado titulo="Cancelar esta estrategia"><Cancelar projectId={projectId} cycleId={a.cycleId} /></Plegado>}
      </section>
    </>
  );
}
