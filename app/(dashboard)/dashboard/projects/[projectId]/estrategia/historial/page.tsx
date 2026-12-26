// Estrategia SEO · Historial (26 dic 2026): cómo acabó cada estrategia, dos lado a lado, y quién cambió qué y por qué.
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { notFound } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { Caja, Chip, Fallo, Pantalla, Titulo, TituloSeccion, Vacio, boton, type Tono } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { nf, VERDICT_LABEL } from '@/lib/seo/estrategia/cierre-rules';
import { StrategyError, type PastStrategy, type Verdict, type VersionView } from '@/lib/seo/estrategia/contrato';
import { comparable, compareStrategies, listPast, listVersions, type Comparison } from '@/lib/seo/estrategia/historial';
import { ProjectSeoNav } from '../../seo-nav';
import { CAMPO } from '../vista';
import { ResumenCliente } from './resumen-cliente';

export const metadata = { title: 'Historial de la estrategia' };
const VERDICT_TONE: Record<Verdict, Tono> = { funciono: 'bien', no_funciono: 'mal', no_concluyente: 'neutro', no_se_hizo: 'aviso', no_medible: 'neutro' };
const STATUS: Record<string, string> = { activo: 'En marcha', cerrado: 'Terminada', leido: 'Con resultado', cancelado: 'Cancelada' };
const KIND: Record<string, string> = { aprobada: 'Aprobada', cambio: 'Cambio', tema: 'Tema', orden: 'Orden', prorroga: 'Prórroga', cierre: 'Cierre', lectura: 'Resultado' };
const UUID = /^[0-9a-f-]{36}$/i;
const fecha = (d: string) => new Date(d.length > 10 ? d : `${d}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Madrid' });
const SUMMARY = 'inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring';

/** Lo que se hizo y cómo acabó. Lo usan la última, abierta, y las anteriores al desplegarse. */
function Cuerpo({ s }: { s: PastStrategy }) {
  const figures = (s.read ?? s.close)?.figures ?? [];
  return (
    <>
      <p className="text-sm [overflow-wrap:anywhere]">Objetivo: {s.goal?.title ?? 'sin dato'}</p>
      <ul className="divide-y border-y">
        {s.bets.map((b, i) => (
          <li key={i} className="space-y-1 py-3">
            <p className="flex flex-wrap items-center gap-2 text-sm"><strong className="[overflow-wrap:anywhere]">{b.title}</strong>{b.verdict && <Chip tono={VERDICT_TONE[b.verdict]}>{VERDICT_LABEL[b.verdict]}</Chip>}</p>
            {b.text && <p className="max-w-prose text-sm text-muted-foreground">{b.text}</p>}
          </li>
        ))}
      </ul>
      {(s.close || figures.length > 0) && (
        <details>
          <summary className={SUMMARY}>Ver cifras y cierre</summary>
          <dl className="grid gap-x-8 gap-y-2 pt-2 text-sm sm:grid-cols-2">
            {figures.map((f) => <div key={f.start.key} className="flex justify-between gap-3"><dt className="text-muted-foreground">{f.start.label}</dt><dd className="tabular-nums">{f.start.value == null ? 'sin dato' : nf(f.start.value)} → {f.end == null ? 'sin dato' : nf(f.end)}</dd></div>)}
            {s.close && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Horas previstas y reales</dt><dd className="tabular-nums">{nf(s.close.hoursPlanned)} · {s.close.hoursReal == null ? 'sin dato' : nf(s.close.hoursReal)}</dd></div>}
            {s.close && s.close.pendingClient.length > 0 && <div className="sm:col-span-2"><dt className="text-muted-foreground">Faltó del cliente</dt><dd>{s.close.pendingClient.join(', ')}</dd></div>}
            {s.close && s.close.carried.length > 0 && <div className="sm:col-span-2"><dt className="text-muted-foreground">Continúa después</dt><dd>{s.close.carried.join(', ')}</dd></div>}
          </dl>
        </details>
      )}
    </>
  );
}
const fechas = (s: PastStrategy) => `Del ${fecha(s.startsOn)} al ${fecha(s.endsOn)}`;

function Terminada({ s }: { s: PastStrategy }) {
  return (
    <Caja aria-label={s.name} className="space-y-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold [overflow-wrap:anywhere]">{s.name}</h3><Chip>{STATUS[s.status] ?? s.status}</Chip></div>
        <p className="text-sm text-muted-foreground">{fechas(s)}{s.readDueOn ? ` · resultado, el ${fecha(s.readDueOn)}` : ''}</p>
      </div>
      <Cuerpo s={s} />
    </Caja>
  );
}

/** Una anterior: nombre, fechas y el veredicto de cada apuesta. El resto, al desplegar. */
function Anterior({ s }: { s: PastStrategy }) {
  const juzgadas = s.bets.filter((b) => b.verdict);
  return (
    <details className="group rounded-xl border bg-card px-5">
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1.5 py-3 text-sm focus-visible:outline-2 focus-visible:outline-ring">
        <strong className="font-semibold [overflow-wrap:anywhere]">{s.name}</strong>
        <span className="text-muted-foreground">{fechas(s)}</span>
        {(!juzgadas.length || s.status === 'cancelado') && <Chip>{STATUS[s.status] ?? s.status}</Chip>}
        {juzgadas.map((b, i) => <Chip key={i} tono={VERDICT_TONE[b.verdict!]}><span className="sr-only">{b.title}: </span>{VERDICT_LABEL[b.verdict!]}</Chip>)}
        <ChevronDown aria-hidden className="ml-auto size-4 shrink-0 text-muted-foreground group-open:rotate-180" />
      </summary>
      <div className="space-y-4 pb-5">
        {s.readDueOn && <p className="text-sm text-muted-foreground">Resultado, el {fecha(s.readDueOn)}</p>}
        <Cuerpo s={s} />
      </div>
    </details>
  );
}

function Cambios({ versions }: { versions: VersionView[] }) {
  const Fila = ({ v }: { v: VersionView }) => (
    <li className="space-y-1 py-3 text-sm">
      <p className="flex flex-wrap items-center gap-2"><Chip>{KIND[v.kind] ?? 'Cambio'}</Chip><span className="[overflow-wrap:anywhere]">{v.summary}</span></p>
      {v.reason && <p className="max-w-prose [overflow-wrap:anywhere]">Por qué: {v.reason}</p>}
      <p className="text-muted-foreground">{v.byName} · {fecha(v.createdAt)} · {v.cycleName}</p>
    </li>
  );
  return (
    <div className="rounded-xl border bg-card px-5">
      <ul className="divide-y">{versions.slice(0, 5).map((v) => <Fila key={v.id} v={v} />)}</ul>
      {versions.length > 5 && <details className="border-t"><summary className={SUMMARY}>Ver {versions.length - 5} más</summary><ul className="divide-y">{versions.slice(5).map((v) => <Fila key={v.id} v={v} />)}</ul></details>}
    </div>
  );
}

function Comparacion({ c }: { c: Comparison }) {
  const lados = [{ k: 'a', s: c.a }, { k: 'b', s: c.b }] as const;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {lados.map(({ k, s }) => (
        <Caja key={k} aria-label={s.name}>
          <h3 className="font-semibold [overflow-wrap:anywhere]">{s.name}</h3>
          <p className="text-sm text-muted-foreground">{fecha(s.startsOn)} – {fecha(s.endsOn)} · {STATUS[s.status] ?? s.status}</p>
          <dl className="mt-3 divide-y text-sm">
            {c.rows.map((r) => <div key={r.label} className="py-2.5"><dt className="text-muted-foreground">{r.label}</dt><dd className="[overflow-wrap:anywhere]">{r[k]}</dd></div>)}
          </dl>
        </Caja>
      ))}
    </div>
  );
}

export default async function HistorialPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!UUID.test(projectId)) notFound();
  const [p] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1);
  if (!p) notFound();
  const q = await searchParams;
  const pick = (k: string) => (typeof q[k] === 'string' && UUID.test(q[k]) ? q[k] : null);
  const [a, b] = [pick('a'), pick('b')];
  const href = `/dashboard/projects/${projectId}/estrategia/historial`;
  const safe = <T,>(what: string, x: Promise<T>) => x.catch((e) => (console.error(`[seo] historial: ${what}`, e), null));
  const [past, versions, options, canEdit] = await Promise.all([safe('terminadas', listPast(user.tenantId, projectId)), safe('cambios', listVersions(user.tenantId, projectId)), safe('comparar', comparable(user.tenantId, projectId)), checkPermission('edit').then((r) => r.ok)]);
  // Abierta, solo la última que llegó a terminar; si todas se cancelaron, la más reciente.
  const ultima = (past?.find((s) => s.status !== 'cancelado') ?? past?.[0])?.cycleId;
  let comparison: Comparison | null = null;
  let problem: string | null = null;
  if (a && b)
    await compareStrategies(user.tenantId, projectId, a, b).then(
      (c) => { comparison = c; },
      (e) => {
        if (!(e instanceof StrategyError)) console.error('[seo] historial: comparar', e);
        problem = e instanceof StrategyError ? e.userMessage : 'No se han podido comparar. Prueba otra vez.';
      }
    );

  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="historial" />
      <Titulo>Historial</Titulo>

      <section className="space-y-3">
        <TituloSeccion>Estrategias terminadas</TituloSeccion>
        {!past ? <Fallo que="las estrategias" href={href} /> : past.length === 0 ? (
          <Vacio titulo="Aún no hay ninguna terminada" accion={<Link href={`/dashboard/projects/${projectId}/estrategia`} className={boton('borde')}>Ver la estrategia</Link>}>Aquí verás qué se hizo y qué funcionó.</Vacio>
        ) : past.map((s) => (s.cycleId === ultima ? <Terminada key={s.cycleId} s={s} /> : <Anterior key={s.cycleId} s={s} />))}
      </section>

      {options && options.length > 1 && (
        <section className="space-y-3">
          <TituloSeccion>Comparar dos estrategias</TituloSeccion>
          <form action={href} className="grid items-end gap-3 md:grid-cols-[1fr_1fr_auto]">
            {(['a', 'b'] as const).map((k, i) => (
              <label key={k} className="space-y-1 text-sm font-medium">
                <span>{i ? 'Segunda' : 'Primera'}</span>
                <select name={k} defaultValue={(i ? b : a) ?? options[i ? 0 : 1].id} className={CAMPO}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
              </label>
            ))}
            <button type="submit" className={boton('secundario')}>Comparar</button>
          </form>
          {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
          {comparison && <Comparacion c={comparison} />}
        </section>
      )}

      <section className="space-y-3">
        <TituloSeccion>Cambios y decisiones</TituloSeccion>
        {!versions ? <Fallo que="los cambios" href={href} /> : versions.length === 0 ? <Vacio titulo="Sin cambios apuntados">Cada decisión quedará aquí con su motivo.</Vacio> : <Cambios versions={versions} />}
      </section>

      {canEdit && options && options.length > 0 && (
        <section className="space-y-3">
          <TituloSeccion nota="Lo revisas y lo envías tú.">Resumen para el cliente</TituloSeccion>
          <ResumenCliente projectId={projectId} />
        </section>
      )}
    </Pantalla>
  );
}
