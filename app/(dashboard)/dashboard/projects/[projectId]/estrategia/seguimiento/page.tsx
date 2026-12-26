// Estrategia SEO → Seguimiento (26 dic 2026). Por apuesta, tres preguntas separadas: ¿hay datos?, ¿se ha hecho?, ¿da resultado?
// Nunca una nota única. Debajo, sus trabajos y lo que debe el cliente.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { Chip, Fallo, Pantalla, Titulo, TituloSeccion, Vacio, boton, type Tono } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import type { BetProgress } from '@/lib/seo/estrategia/contrato';
import { listNeeds } from '@/lib/seo/estrategia/necesidades';
import { getActive } from '@/lib/seo/estrategia/seguimiento';
import { ProjectSeoNav } from '../../seo-nav';
import { Datos, Partida } from '../piezas';
import { HECHO, SENAL, fecha, horas, hoy, nf, resultado, retiradasAlFinal } from '../vista';
import { cuandoVa } from '@/lib/seo/cartera/rules';
import { trabajosEnCurso, type EnCurso } from '../trabajo';
import { LoDelCliente } from './cliente';
import { Revisar, Trabajos } from './trabajos';

export const metadata = { title: 'Seguimiento · Estrategia SEO' };

const Pregunta = ({ q, tono, estado, children }: { q: string; tono?: Tono; estado: string; children: React.ReactNode }) => (
  <div className="space-y-1.5 border-t pt-3 md:border-t-0 md:pt-0"><h3 className="text-sm font-semibold">{q}</h3><p><Chip tono={tono}>{estado}</Chip></p><div className="space-y-1 text-sm">{children}</div></div>
);

function Seguida({ b, projectId, canEdit, editable, enCurso }: { enCurso: EnCurso[]; b: BetProgress; projectId: string; canEdit: boolean; editable: boolean }) {
  const { done, signal, result } = b.answers;
  return (
    <section id={`apuesta-${b.key}`} aria-labelledby={`t-${b.key}`} className="scroll-mt-20 space-y-4 rounded-xl border bg-card p-5">
      <h2 id={`t-${b.key}`} className="flex flex-wrap items-center gap-2 font-semibold text-pretty [overflow-wrap:anywhere]">{b.title}{b.status === 'cancelada' && <Chip>Retirada</Chip>}</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <Pregunta q="¿Se está haciendo?" tono={HECHO[done.state]?.t} estado={HECHO[done.state]?.l ?? 'Sin dato'}>
          <p>{done.text}</p>
          <p className="text-muted-foreground tabular-nums">{nf(b.hoursDone)} de {horas(b.hoursPlanned)}{b.hoursReal != null ? ` · ${horas(b.hoursReal)} reales` : ''}</p>
        </Pregunta>
        <Pregunta q="¿Hay primeras señales?" tono={SENAL[signal.state]?.t} estado={SENAL[signal.state]?.l ?? 'Sin dato'}>
          <p>{signal.text}</p>
          {signal.checkOn && <p className="font-medium">Se mira el {fecha(signal.checkOn)}</p>}
          {signal.meanwhile && <p><span className="font-medium">Mientras tanto: </span>{signal.meanwhile}</p>}
        </Pregunta>
        <Pregunta q="¿Funciona?" tono={resultado(result.state)?.t} estado={resultado(result.state)?.l ?? 'Sin dato'}>
          <p>{result.text}</p>
          {result.checkOn && <p className="font-medium">Se sabrá el {fecha(result.checkOn)}</p>}
          {result.meanwhile && result.meanwhile !== signal.meanwhile && <p><span className="font-medium">Mientras tanto: </span>{result.meanwhile}</p>}
        </Pregunta>
      </div>
      {b.signals.length > 0 && (
        <details className="border-t text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold focus-visible:outline-2 focus-visible:outline-ring">Señales, una a una <Chip>{b.signals.length}</Chip></summary>
          <ul className="divide-y">{b.signals.map((s, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"><span>{s.what} <span className="text-muted-foreground">· semana {s.byWeek}</span></span><span className="flex items-center gap-2 tabular-nums">{s.ok == null ? <span className="text-muted-foreground">{s.value}</span> : <>{s.value}<Chip tono={s.ok ? 'info' : 'neutro'}>{s.ok ? 'Cumplida' : 'Aún no'}</Chip></>}</span></li>)}</ul>
        </details>
      )}
      <Trabajos projectId={projectId} items={b.items} canEdit={canEdit && editable && b.status === 'activa'} comprueba={canEdit} enCurso={enCurso} />
    </section>
  );
}

export default async function SeguimientoPage({ params }: { params: Promise<{ projectId: string }> }) {
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1);
  if (!p) notFound();
  const base = `/dashboard/projects/${projectId}/estrategia`;
  let fallo = false;
  const log = <T,>(si: T) => (e: unknown): T => { console.error('[seo] seguimiento:', e instanceof Error ? e.message : e); fallo = true; return si; };
  const [a, needs, canEdit] = await Promise.all([getActive(user.tenantId, projectId).catch(log(null)), listNeeds(user.tenantId, projectId).catch(log([])), checkPermission('edit').then((r) => r.ok)]);
  const enCurso = a ? await trabajosEnCurso(user.tenantId, projectId, a.cycleId).catch(log([] as EnCurso[])) : [];
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="seguimiento" />
      <Titulo contexto={a ? `${a.name} · ${cuandoVa(a.startsOn, a.endsOn, hoy()).toLowerCase()}` : undefined} acciones={a && canEdit ? <Revisar projectId={projectId} /> : undefined}>Seguimiento</Titulo>
      {fallo && <Fallo que="el seguimiento" href={`${base}/seguimiento`} />}
      {!a && !fallo && <Vacio titulo="Nada que seguir todavía" accion={<Link href={base} className={boton('principal')}>Ver la estrategia</Link>}>El seguimiento empieza cuando hay una estrategia aprobada en marcha.</Vacio>}
      {a && (
        <>
          <Datos data={a.data} base={`/dashboard/projects/${projectId}`} />
          <Partida figures={a.doc.baseline} now={a.now} />
          {retiradasAlFinal(a.bets).map((b) => <Seguida key={b.lineId} b={b} projectId={projectId} canEdit={canEdit} editable={!a.extendedUntil} enCurso={enCurso} />)}
          <section aria-label="Arreglos" className="flex flex-wrap items-center justify-between gap-x-4 rounded-xl border bg-card px-5 py-3">
            <TituloSeccion nota={`${nf(a.reserve.done)} de ${horas(a.reserve.hours)} reservadas`}>Arreglos</TituloSeccion>
            <Link href={`/dashboard/projects/${projectId}/plan`} className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-2">Ver Arreglos</Link>
          </section>
        </>
      )}
      {(a || needs.length > 0) && <LoDelCliente projectId={projectId} needs={needs} canEdit={canEdit} />}
    </Pantalla>
  );
}
