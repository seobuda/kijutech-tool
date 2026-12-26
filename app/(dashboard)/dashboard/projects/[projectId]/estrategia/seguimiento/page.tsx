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
import { Partida } from '../piezas';
import { DATOS, HECHO, RESULTADO, fecha, horas, nf } from '../vista';
import { LoDelCliente } from './cliente';
import { Revisar, Trabajos } from './trabajos';

export const metadata = { title: 'Seguimiento · Estrategia SEO' };

const Pregunta = ({ q, tono, estado, children }: { q: string; tono?: Tono; estado: string; children: React.ReactNode }) => (
  <div className="space-y-1.5 border-t pt-3 md:border-t-0 md:pt-0"><h3 className="text-sm font-semibold">{q}</h3><p><Chip tono={tono}>{estado}</Chip></p><div className="space-y-1 text-sm">{children}</div></div>
);

function Seguida({ b, projectId, canEdit, editable }: { b: BetProgress; projectId: string; canEdit: boolean; editable: boolean }) {
  const { data, done, result } = b.answers;
  return (
    <section id={`apuesta-${b.key}`} aria-labelledby={`t-${b.key}`} className="scroll-mt-20 space-y-4 rounded-xl border bg-card p-5">
      <h2 id={`t-${b.key}`} className="flex flex-wrap items-center gap-2 text-lg font-semibold text-pretty [overflow-wrap:anywhere]">{b.title}{b.status === 'cancelada' && <Chip>Retirada</Chip>}</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <Pregunta q="¿Hay datos fiables?" tono={DATOS[data.state]?.t} estado={DATOS[data.state]?.l ?? 'Sin dato'}><p>{data.text}</p></Pregunta>
        <Pregunta q="¿Se ha hecho?" tono={HECHO[done.state]?.t} estado={HECHO[done.state]?.l ?? 'Sin dato'}>
          <p>{done.text}</p>
          <p className="text-muted-foreground tabular-nums">{nf(b.hoursDone)} de {horas(b.hoursPlanned)}{b.hoursReal != null ? ` · ${horas(b.hoursReal)} reales` : ''}</p>
        </Pregunta>
        <Pregunta q="¿Da resultado?" tono={RESULTADO[result.state]?.t} estado={RESULTADO[result.state]?.l ?? 'Sin dato'}>
          <p>{result.text}</p>
          {result.checkOn && <p className="font-medium">Se sabrá el {fecha(result.checkOn)}</p>}
          {result.meanwhile && <p><span className="font-medium">Mientras tanto: </span>{result.meanwhile}</p>}
        </Pregunta>
      </div>
      {b.signals.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold">Señales</h3>
          <ul className="divide-y rounded-lg border text-sm">{b.signals.map((s, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5"><span>{s.what} <span className="text-muted-foreground">· semana {s.byWeek}</span></span><span className="flex items-center gap-2 tabular-nums">{s.value}{s.ok != null && <Chip tono={s.ok ? 'bien' : 'aviso'}>{s.ok ? 'Cumplida' : 'Aún no'}</Chip>}</span></li>)}</ul>
        </div>
      )}
      <Trabajos projectId={projectId} items={b.items} canEdit={canEdit && editable && b.status === 'activa'} />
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
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="seguimiento" />
      <Titulo contexto={a ? `${a.name} · semana ${a.week} de ${a.weeks}` : undefined} acciones={a && canEdit ? <Revisar projectId={projectId} /> : undefined}>Seguimiento</Titulo>
      {fallo && <Fallo que="el seguimiento" href={`${base}/seguimiento`} />}
      {!a && !fallo && <Vacio titulo="Nada que seguir todavía" accion={<Link href={base} className={boton('principal')}>Ver la estrategia</Link>}>El seguimiento empieza cuando hay una estrategia aprobada en marcha.</Vacio>}
      {a && (
        <>
          <Partida figures={a.doc.baseline} now={a.now} />
          {a.bets.map((b) => <Seguida key={b.lineId} b={b} projectId={projectId} canEdit={canEdit} editable={!a.extendedUntil} />)}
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
