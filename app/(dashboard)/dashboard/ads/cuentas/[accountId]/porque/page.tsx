import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cn } from '@/lib/utils';
import { requirePagePermission } from '@/lib/auth/permissions';
import { accountViewsCached } from '@/lib/ads/views';
import { whyData } from '@/lib/ads/why-data';
import { whyDimensions, type WhyDim } from '@/lib/ads/why-dims';
import { WHY_METRICS, type WhyCampaign, type WhyMetric, type WhyMover } from '@/lib/ads/why-rules';
import { barras, cambioTexto, conPalabras, diasConCambios, factores, lectura, palabras, quien, quienCambio, repartoCambios, type AntesAhora, type Palabras } from '@/lib/ads/cuenta-v2';
import { comparaAno } from '@/lib/ads/ano-pasado';
import { haceUnAno } from '@/lib/ads/ano-pasado-datos';
import { cambiosPeriodo, diasRecientes } from '@/lib/ads/cuenta-v2-datos';
import { day, money, num, when } from '@/lib/ads/format';
import { matureComparisonLabel, maturePeriodLabel } from '@/lib/ads/period-labels';
import { periodQuery, withPeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
import { OpenPeriodPicker, PeriodPicker } from '../../../_ui/period-picker';
import { boton, Caja, ChipConfianza, Pantalla, Titulo, TituloSeccion, Vacio } from '../../../_ui/v2';
import { Fold } from '../../../fold';
import { enlace } from '../resumen-piezas';
import { Barras, DiaADia, Multiplicacion, type DiaBarra } from './porque-piezas';

export const dynamic = 'force-dynamic';

const DIAS = 13;
const cae = (que: string) => (e: unknown) => {
  console.error(`[ads] ¿por qué? · ${que}:`, e instanceof Error ? e.message : e);
  return null;
};
const antesAhora = (items: readonly WhyCampaign[]): AntesAhora[] => items.map((x) => ({ id: x.id, nombre: x.name, antes: x.before?.conversions ?? 0, ahora: x.after?.conversions ?? 0 }));

// Google Ads v2 · Por qué cambian los resultados (ESPECIFICACION §5.11; Porque.dc.html). La carga es la de siempre
// (whyData): tres factores que se multiplican, dónde está el cambio, el día a día y quién tocó qué. `?m=cpl` explica el
// coste. Solo lectura y solo datos guardados.
export default async function AdsWhyPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ m?: string } & RawPeriodQuery> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) notFound();
  const sp = await searchParams;
  const metric: WhyMetric = WHY_METRICS.includes(sp.m as WhyMetric) ? (sp.m as WhyMetric) : 'conversiones';
  const now = new Date();
  const [data, cuentas] = await Promise.all([whyData(user.tenantId, accountId, metric, 30, now, periodQuery(sp, 30)), accountViewsCached(user.tenantId)]);
  if (!data) notFound();
  const { cur, maturity, view, gap } = data;
  const ready = data.status === 'ready' ? data : null;
  const tipo = cuentas.find((x) => x.id === accountId)?.accountType ?? null;
  const p = palabras(tipo);
  const los = tipo === 'contactos' ? 'los leads' : tipo === 'tienda' ? 'las ventas' : 'las conversiones';
  const rango = ready ? { from: ready.cur.period.from, to: ready.cur.period.to } : null;
  const [dims, recientes, antiguo, cambios] = await Promise.all([
    ready?.view ? whyDimensions(user.tenantId, accountId, metric, rango!, { from: ready.cur.period.prevFrom, to: ready.cur.period.prevTo }, cur.currency).catch(cae('dispositivos')) : null,
    ready && ready.cur.period.to === maturity.latestMatureDay ? diasRecientes(user.tenantId, accountId, cur.today).catch(cae('últimos días')) : null,
    ready ? haceUnAno(user.tenantId, new Map([[accountId, ready.cur.period]])).catch(cae('año pasado')) : null,
    rango ? cambiosPeriodo(user.tenantId, accountId, rango).catch(cae('cambios')) : null
  ]);
  const base = `/dashboard/ads/cuentas/${accountId}`;
  // Los enlaces llevan lo pedido, no el recorte: cada pantalla aplica la misma regla de días maduros.
  const con = (ruta: string) => withPeriod(`${base}${ruta}`, maturity.query);
  const cpl = metric === 'cpl';

  return (
    <Pantalla>
      <Titulo
        contexto={[cur.accountName, maturePeriodLabel(maturity), matureComparisonLabel(maturity)].filter(Boolean).join(' · ')}
        acciones={
          <>
            <Link href={withPeriod(`${base}/porque${cpl ? '' : '?m=cpl'}`, maturity.query)} className={boton('borde')}>{cpl ? `Ver por qué cambian ${los}` : `Ver el ${p.coste.toLowerCase()}`}</Link>
            <PeriodPicker period={maturity.requested} maturity={maturity} today={cur.today} compare className="[&_span[role=status]]:sr-only" />
          </>
        }
      >
        {cpl ? `Por qué cambia el ${p.coste.toLowerCase()}` : `Por qué cambian ${los}`}
      </Titulo>

      {!view ? (
        <Vacio titulo={!ready ? 'Aún no hay días que cuenten en este periodo' : !ready.cur.period.compare ? 'La comparación está quitada' : gap ? 'Faltan días por descargar' : 'No hay cifras de los dos periodos'} accion={!ready || !ready.cur.period.compare ? <OpenPeriodPicker /> : <Link href={con('/datos')} className={enlace}>Ver los días →</Link>}>
          {!ready ? `Los 2 últimos días todavía reciben ${p.muchas}. Elige un periodo más largo.` : !ready.cur.period.compare ? 'Sin periodo anterior no se puede decir qué ha cambiado.' : 'La comparación saldría falseada. Brain los descarga solo.'}
        </Vacio>
      ) : (
        <Factores view={view} tipo={tipo} cpl={cpl} moneda={cur.currency} />
      )}

      {ready && view && (
        <div className="grid gap-3 md:grid-cols-2">
          <Caja>
            <h2 className="mb-4 font-semibold">Qué campaña</h2>
            {cpl ? <Aportes m={view} p={p} href={(id) => con(`/datos?campana=${encodeURIComponent(id)}`)} /> : <Campanas ready={ready} href={(id) => con(`/datos?campana=${encodeURIComponent(id)}`)} vacio={`Ninguna campaña tiene ${p.muchas} en estos periodos.`} />}
          </Caja>
          <Caja>
            <h2 className="mb-4 font-semibold">Dónde se vieron los anuncios</h2>
            <Dimension dim={dims?.segment ?? null} coste={cpl ? p : null} vacio={`Ningún sitio tiene ${p.muchas} en estos periodos.`} />
          </Caja>
        </div>
      )}

      {ready && <Dias ready={ready} recientes={recientes ?? []} muchas={p.muchas} href={con('/datos')} />}
      {ready && <Cambios ready={ready} cambios={cambios} />}

      {ready && (
        <Caja tono="duda" className="py-4 text-sm">
          <p>
            {comparaAno(antiguo?.get(accountId) ?? null, ready.cur.totals.m && !ready.cur.totals.daysGap ? { antes: view ? (ready.cur.prevTotals?.m?.conversions ?? null) : null, ahora: ready.cur.totals.m.conversions } : null, p)}
          </p>
        </Caja>
      )}

      {view && (
        <Fold title="Más detalle" summary="Por palabra clave y las cifras completas de siempre.">
          <div className="flex flex-col gap-4">
            <div>
              <h3 className="mb-3 text-sm font-semibold">Por palabra clave</h3>
              <Dimension dim={dims?.keyword ?? null} coste={cpl ? p : null} vacio={`Ninguna palabra clave tiene ${p.muchas} en estos periodos.`} />
            </div>
            {!cpl && (
              <div>
                <h3 className="mb-3 text-sm font-semibold">Lectura completa</h3>
                <ul className="mb-4 list-disc pl-5 text-sm">{view.reading.map((t) => <li key={t}>{conPalabras(t, p)}</li>)}</ul>
                <Aportes m={view} p={p} href={(id) => con(`/datos?campana=${encodeURIComponent(id)}`)} />
              </div>
            )}
            {view.caveat && <p className="text-sm text-muted-foreground">{view.caveat}</p>}
          </div>
        </Fold>
      )}
      <nav aria-label="Todos los datos" className="flex flex-wrap items-center gap-x-5 text-sm">
        <span className="text-muted-foreground">Todos los datos:</span>
        <Link href={con('/datos')} className={enlace}>Por días y CSV</Link>
        <Link href={con('/datos?vista=campanas')} className={enlace}>Por campaña</Link>
        <Link href={con('/datos?vista=conversiones')} className={enlace}>Por conversión</Link>
        <Link href={con('/datos?vista=horas')} className={enlace}>Por horas</Link>
        <Link href={con('/optimizacion?vista=periodo')} className={enlace}>Comparar días</Link>
      </nav>
    </Pantalla>
  );
}

type Ready = Extract<NonNullable<Awaited<ReturnType<typeof whyData>>>, { status: 'ready' }>;
type Tipo = 'contactos' | 'tienda' | null;

function Factores({ view, tipo, cpl, moneda }: { view: NonNullable<Ready['view']>; tipo: Tipo; cpl: boolean; moneda: string | null }) {
  const p = palabras(tipo);
  const fs = factores(view.chain, p, moneda);
  const [r] = view.chain;
  const l = lectura(view, p);
  // Sin cifras en el periodo anterior no hay lectura del coste: se dice el motivo (`caveat`), que es lo único que se sabe.
  const coste = view.reading.at(0) ?? view.caveat;
  const lee = cpl && coste ? conPalabras(coste, p) : l.texto;
  const fmt = (v: number | null) => (v === null ? `sin ${p.muchas}` : cpl ? money(v, moneda) : num(v));
  const CUANTAS = ['', 'una cosa', 'dos cosas', 'tres cosas', 'cuatro cosas'];
  return (
    <Caja className="flex flex-col gap-4">
      <TituloSeccion>{cpl ? `El ${p.coste.toLowerCase()} sale de dos cosas` : `${tipo === 'contactos' ? 'Los' : 'Las'} ${p.muchas} salen de multiplicar ${CUANTAS[fs.length] ?? 'varias cosas'}`}</TituloSeccion>
      {cpl ? (
        <ul className="grid gap-2 sm:grid-cols-3">
          {[...fs.map((f) => ({ k: f.clave, a: f.etiqueta, b: f.ahora, c: f.nota })), { k: 'r', a: p.coste, b: fmt(r.after), c: cambioTexto(r.before, r.after, fmt) }].map((x) => (
            <li key={x.k} className="rounded-lg bg-secondary/50 px-3.5 py-3"><span className="block text-sm text-muted-foreground">{x.a}</span><strong className="block text-xl tabular-nums">{x.b}</strong><span className="text-sm text-muted-foreground">{x.c}</span></li>
          ))}
        </ul>
      ) : (
        <Multiplicacion factores={fs} resultado={{ etiqueta: p.Muchas, valor: fmt(r.after), nota: cambioTexto(r.before, r.after, fmt, (r.before ?? 0) >= 10), tono: r.good === null ? 'neutro' : r.good ? 'bien' : 'mal' }} />
      )}
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <ChipConfianza valor={l.confianza} />
        <span className="min-w-0 flex-1 basis-60"><strong>Lectura:</strong> {lee}</span>
      </p>
      {cpl && view.reading.length > 1 && <ul className="list-disc pl-5 text-sm text-muted-foreground">{view.reading.slice(1).map((t) => <li key={t}>{conPalabras(t, p)}</li>)}</ul>}
    </Caja>
  );
}

function Campanas({ ready, href, vacio }: { ready: Ready; href: (id: string) => string; vacio: string }) {
  if (!ready.prev) return <p className="text-sm text-muted-foreground">No se ha podido leer el periodo anterior por campaña.</p>;
  const m = new Map<string, AntesAhora>();
  for (const [clave, v] of [['antes', ready.prev], ['ahora', ready.cur]] as const) {
    for (const c of v.byCampaign ?? []) m.set(c.nativeId, { ...(m.get(c.nativeId) ?? { id: c.nativeId, nombre: c.name, antes: 0, ahora: 0 }), [clave]: c.m?.conversions ?? 0 });
  }
  const { filas, resto } = barras([...m.values()]);
  if (!filas.length) return <p className="text-sm text-muted-foreground">{vacio}</p>;
  return (
    <>
      <Barras filas={filas} enlace={(f) => <Link href={href(f.id)} className="underline-offset-4 hover:underline">{f.nombre}</Link>} />
      {resto > 0 && <p className="mt-2 text-sm text-muted-foreground">Y {num(resto)} más, en los datos por campaña.</p>}
    </>
  );
}

/** Lo que abarata y lo que encarece cada resultado, con el gasto y los resultados de antes y de ahora. */
function Aportes({ m, p, href }: { m: { helped: WhyMover[]; hurt: WhyMover[] }; p: Palabras; href?: (id: string) => string }) {
  if (m.helped.length + m.hurt.length === 0) return <p className="text-sm text-muted-foreground">Nada cambia de forma visible.</p>;
  return (
    <div className="flex flex-col gap-4">
      {([['Lo que más ayudó', m.helped, 'text-success', '▲'], ['Lo que más restó', m.hurt, 'text-destructive', '▼']] as const).filter(([, xs]) => xs.length > 0).map(([titulo, xs, tono, signo]) => (
        <div key={titulo}>
          <h3 className={cn('text-sm font-semibold', tono)}><span aria-hidden>{signo}</span> {titulo}</h3>
          <ul className="divide-y text-sm">
            {xs.map((x) => (
              <li key={x.id} className="py-2">
                {href ? <Link href={href(x.id)} className="font-medium underline-offset-4 hover:underline">{x.name}</Link> : <span className="font-medium">{x.name}</span>}
                <span className="block text-muted-foreground tabular-nums">{conPalabras(x.text, p)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** `coste`: explicando el coste, cada fila dice cuánto lo abarata o lo encarece; si no, resultados de antes y de ahora. */
function Dimension({ dim, vacio, coste }: { dim: WhyDim | null; vacio: string; coste: Palabras | null }) {
  if (!dim) return <p className="text-sm text-muted-foreground">No se ha podido cargar. Es un fallo de Brain, no de la cuenta.</p>;
  if (!dim.available) return <p className="text-sm text-muted-foreground">Sin datos de los dos periodos.{dim.since ? ` Brain los guarda desde el ${day(dim.since)}.` : ''}{dim.readyOn ? ` Se podrá comparar hacia el ${day(dim.readyOn)}.` : ''}</p>;
  if (coste) return <Aportes m={dim} p={coste} />;
  const { filas } = barras(antesAhora(dim.items));
  return filas.length ? <Barras filas={filas} /> : <p className="text-sm text-muted-foreground">{vacio}</p>;
}

function Dias({ ready, recientes, muchas, href }: { ready: Ready; recientes: Awaited<ReturnType<typeof diasRecientes>>; muchas: string; href: string }) {
  const dias: DiaBarra[] = [
    ...ready.cur.days.slice(-(DIAS - recientes.length)).map((d) => ({ day: d.day, gasto: d.m?.cost ?? null, resultados: d.m?.conversions ?? null, cuenta: true, cambios: d.changes.length > 0 })),
    // Un día a medias en barras se lee como una caída: hasta que cierra, sin barra.
    ...recientes.map((d) => ({ day: d.day, gasto: d.cerrado && d.cifras ? d.cifras.gasto : null, resultados: d.cerrado && d.cifras ? d.cifras.resultados : null, cuenta: false, cambios: false, sinCerrar: !d.cerrado }))
  ];
  if (!dias.length) return null;
  return (
    <Caja>
      <div className="mb-3"><TituloSeccion accion={<Link href={href} className={enlace}>{day(dias[0].day)} → {day(dias[dias.length - 1].day)} · ver todos</Link>}>Día a día · gasto y {muchas}</TituloSeccion></div>
      <DiaADia dias={dias} moneda={ready.cur.currency} muchas={muchas} />
    </Caja>
  );
}

function Cambios({ ready, cambios }: { ready: Ready; cambios: Awaited<ReturnType<typeof cambiosPeriodo>> | null }) {
  const dias = diasConCambios(ready.cur.days);
  const todos = (cambios ?? []).map((c) => ({ actor: c.actor, n: 1 }));
  return (
    <section className="flex flex-col gap-3">
      <TituloSeccion>Qué cambió y quién lo hizo</TituloSeccion>
      {!ready.cur.changesKnown ? (
        <p className="text-sm text-muted-foreground">No se ha podido leer el historial de cambios. Es un fallo de Brain, no de la cuenta.</p>
      ) : dias.length ? (
        <ol className="divide-y rounded-xl border bg-card text-sm">
          {dias.slice(0, 5).map((d) => {
            const que = [...new Set((cambios ?? []).filter((c) => c.at.slice(0, 10) === d.day).map((c) => c.texto))].slice(0, 2);
            return (
              <li key={d.day} className="grid gap-x-4 px-5 py-3.5 sm:grid-cols-[5rem_1fr]">
                <span className="font-semibold tabular-nums">{day(d.day)}</span>
                <span>
                  {d.cambios.length > 0 && <strong className="block font-semibold">{quienCambio(d.cambios)}</strong>}
                  {d.eventos.map((e) => <strong key={e} className="block font-semibold">{e}</strong>)}
                  {que.length > 0 && <span className="block text-muted-foreground">{que.join(' · ')}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <Vacio titulo="Nadie ha tocado la cuenta en este periodo">Tampoco hay festivos que puedan explicar el cambio.</Vacio>
      )}
      {todos.length > 0 && (
        <Fold title={`Ver los ${num(todos.length)} cambios del periodo`} summary={repartoCambios(todos)}>
          <ul className="divide-y text-sm">
            {cambios!.slice(0, 200).map((c, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-4 py-2"><span>{c.texto}</span><span className="text-muted-foreground">{when(c.at)} · {quien(c.actor)}</span></li>
            ))}
          </ul>
          {todos.length > 200 && <p className="pt-3 text-sm text-muted-foreground">Se enseñan los 200 más recientes.</p>}
        </Fold>
      )}
    </section>
  );
}
