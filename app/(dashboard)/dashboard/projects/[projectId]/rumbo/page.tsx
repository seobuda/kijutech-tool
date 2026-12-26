// SEO v2 · el plan único: rumbo a 12 meses, trimestre y mes en una sola pantalla (D7). Cada bloque lleva a su detalle.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { Caja, Chip, Cifra, Cifras, Pantalla, Tabla, Titulo, TituloSeccion, Vacio, boton, type Tono } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import { getRumbo } from '@/lib/seo/rumbo/rumbo';
import { madridToday } from '@/lib/seo/tareas/tareas';
import { dia } from '../../../seo/_ui/tarea';
import { ProjectSeoNav } from '../seo-nav';
import { AprobarTrimestre } from './aprobar';

export const metadata = { title: 'Plan único' };
const ESTADO: Record<string, { l: string; t: Tono }> = { previsto: { l: 'Por aprobar', t: 'aviso' }, aprobado: { l: 'Aprobado', t: 'info' }, encargado: { l: 'Encargado', t: 'info' }, hecho: { l: 'Hecho', t: 'bien' } };
const mes = (m: string, largo = true) => new Date(`${m.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('es-ES', { month: largo ? 'long' : 'short', year: largo ? undefined : '2-digit', timeZone: 'UTC' });
const h = (v: number) => `${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })} h`;

export default async function RumboPage({ params }: { params: Promise<{ projectId: string }> }) {
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [p] = await db.select({ name: projects.name }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1);
  if (!p) notFound();
  const isAdmin = (await checkPermission('admin')).ok;
  const r = await getRumbo(user.tenantId, projectId, isAdmin);
  const base = `/dashboard/projects/${projectId}`;
  const ym = madridToday().slice(0, 7);
  const actual = r.cycle?.months.find((m) => m.month === ym) ?? r.cycle?.months.find((m) => m.month > ym) ?? null;
  const horasMes = actual ? actual.items.reduce((a, i) => a + i.hours, 0) : 0;
  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="rumbo" />
      <Titulo contexto={p.name} bajada={r.plan?.thesis ? undefined : 'Del rumbo del año al trabajo de este mes.'}>Plan</Titulo>
      <Cifras>
        <Cifra etiqueta="Horas al mes" valor={r.monthlyHours == null ? '—' : h(r.monthlyHours)} nota={r.monthlyHours == null ? 'Añádelas en Editar proyecto' : 'contratadas'} sinDato={r.monthlyHours == null} href={r.monthlyHours == null ? `${base}/edit` : undefined} />
        <Cifra etiqueta={actual ? `Trabajo de ${mes(actual.month)}` : 'Trabajo del mes'} valor={actual ? h(horasMes) : '—'} sinDato={!actual} nota={actual && r.monthlyHours != null ? (horasMes > r.monthlyHours ? `${h(horasMes - r.monthlyHours)} de más` : `quedan ${h(r.monthlyHours - horasMes)}`) : undefined} tono={actual && r.monthlyHours != null && horasMes > r.monthlyHours ? 'mal' : 'neutro'} />
        <Cifra etiqueta="Por aprobar" valor={r.cycle?.pending ?? 0} nota="del trimestre" />
        <Cifra etiqueta="Mejoras propuestas" valor={r.improvements.pending} nota={r.improvements.pending ? `${h(r.improvements.hours)} caben este mes` : 'ninguna'} href={`${base}/plan`} />
      </Cifras>

      <section className="space-y-3">
        <TituloSeccion accion={<Link href={`${base}/servicio`} className={boton('borde')}>{r.plan ? 'Ver el detalle' : 'Pedir el plan'}</Link>}>Rumbo del año</TituloSeccion>
        {!r.plan ? <Vacio titulo="Este cliente aún no tiene rumbo">Brain lo propone con la web, el negocio, la competencia y las búsquedas.</Vacio> : (
          <>
            {r.plan.status !== 'aprobado' && <p><Chip tono="aviso">{r.plan.status === 'propuesto' ? 'Por aprobar' : 'Borrador interno'}</Chip></p>}
            <p className="max-w-prose text-base">{r.plan.thesis}</p>
            <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {r.plan.quarters.map((q) => (
                <li key={q.n} className={cn('rounded-xl border bg-card p-4', q.current && 'border-brand')}>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">Trimestre {q.n}{q.current && <Chip tono="info">Ahora</Chip>}</p>
                  <p className="text-xs text-muted-foreground">desde {mes(q.from, false)}</p>
                  {q.items.length ? <ul className="mt-2 list-disc space-y-1 pl-4 text-sm">{q.items.map((i) => <li key={i.id}>{i.title}</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">Sin frentes</p>}
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      <section className="space-y-3">
        <TituloSeccion nota={r.cycle ? `${r.cycle.name} · ${dia(r.cycle.startsOn)} a ${dia(r.cycle.endsOn)} · ${h(r.cycle.hours)}` : undefined} accion={<Link href={`${base}/estrategia`} className={boton('borde')}>{r.cycle ? 'Ver el detalle' : 'Crear el trimestre'}</Link>}>Este trimestre</TituloSeccion>
        {!r.cycle ? <Vacio titulo="No hay trimestre en marcha">{r.plan ? 'Se crea a partir del rumbo aprobado.' : 'Primero hace falta el rumbo del año.'}</Vacio> : (
          <>
            {r.cycle.pending > 0 && (isAdmin ? <AprobarTrimestre projectId={projectId} n={r.cycle.pending} /> : <p className="text-sm text-muted-foreground">Queda por aprobar: lo hace el responsable.</p>)}
            {r.cycle.months.map((m) => (
              <details key={m.month} open={m.month === actual?.month} className="rounded-xl border bg-card px-4">
                <summary className="flex min-h-12 cursor-pointer flex-wrap items-center justify-between gap-2 font-semibold"><span className="capitalize">{mes(m.month)}</span><span className="text-sm font-normal text-muted-foreground">{m.items.length} {m.items.length === 1 ? 'trabajo' : 'trabajos'} · {h(m.items.reduce((a, i) => a + i.hours, 0))}</span></summary>
                <div className="pb-4">
                  <Tabla etiqueta={`Trabajo de ${mes(m.month)}`} minimo="min-w-[560px]" columnas={[{ texto: 'Trabajo' }, { texto: 'Línea' }, { texto: 'Semana' }, { texto: 'Horas', derecha: true }, { texto: 'Estado' }]}>
                    {m.items.map((i) => <tr key={i.id}><th scope="row" className="font-medium">{i.title}</th><td>{i.line}</td><td>{dia(i.week)}</td><td className="text-right tabular-nums">{h(i.hours)}</td><td><Chip tono={ESTADO[i.status]?.t}>{ESTADO[i.status]?.l ?? i.status}</Chip></td></tr>)}
                  </Tabla>
                </div>
              </details>
            ))}
          </>
        )}
      </section>
      <Caja className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm">Lo aprobado aparece explicado en «Qué hacer».</p><Link href={`${base}/tareas`} className={boton()}>Ir a Qué hacer</Link></Caja>
    </Pantalla>
  );
}
