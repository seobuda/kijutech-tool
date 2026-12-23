import { OpenFoldOnHash } from '../account-actions';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cn } from '@/lib/utils';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { accountViewsCached } from '@/lib/ads/views';
import { cuantas, palabras, type Palabras, type TipoCuenta } from '@/lib/ads/cuenta-v2';
import { terminosPeriodo, type Termino, type TerminosPeriodo } from '@/lib/ads/cuenta-v2-datos';
import { juicio, MIN_GASTO_BUSQUEDA, queSignifica, sinResultado } from '@/lib/ads/familias';
import { excluidasDe, familiasCuenta, type Excluida, type Medias } from '@/lib/ads/familias-datos';
import { day, money, num, plural } from '@/lib/ads/format';
import { METRICS } from '@/lib/ads/metric-rules';
import { maturePeriodLabel } from '@/lib/ads/period-labels';
import { hasPeriod, maturePeriod, periodQuery, withPeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
import { perfView } from '@/lib/ads/perf-views';
import { zonedParts } from '@/lib/ads/rules';
import { MOTIVE_INFO, type TermMotive } from '@/lib/ads/term-labels';
import { termBatchView } from '@/lib/ads/term-views';
import type { TerminosVista } from '@/lib/ads/vistas';
import { OpenPeriodPicker, PeriodPicker } from '../../../_ui/period-picker';
import { PerfTable } from '../../../_ui/perf-table';
import { Aviso, Caja, ChipConfianza, ChipNivel, Fallo, Pantalla, Tabla, Titulo, TituloSeccion, Vacio } from '../../../_ui/v2';
import { Fold } from '../../../fold';
import AdsTermsPage from '../terminos/page';
import { AvisosFamilias } from './familia-acciones';
import { FamiliaTarjeta } from './familia-tarjeta';

export const dynamic = 'force-dynamic';

// Tres vistas por enlace. Entre paréntesis, la vista antigua de Términos que se conserva plegada dentro de cada una.
const VISTAS = [
  { key: 'importante', label: 'Lo importante', antigua: 'lote' },
  { key: 'todas', label: 'Todas', antigua: 'explorar' },
  { key: 'excluidas', label: 'Ya excluidas', antigua: 'listas' }
] as const satisfies readonly { key: string; label: string; antigua: TerminosVista }[];
type Vista = (typeof VISTAS)[number]['key'];

const cae = (que: string) => (e: unknown) => {
  console.error(`[ads] búsquedas · ${que}:`, e instanceof Error ? e.message : e);
  return null;
};

// Google Ads v2 · Búsquedas de una cuenta (ESPECIFICACION §5.13; Busquedas.dc.html): primero dónde se va el dinero, luego
// las familias que Brain proponía excluir, con sus pruebas. Decidir solo anota; aplicar en Google Ads sigue siendo el paso de
// siempre (Términos: administración, con vista previa y confirmación). Sin llamadas a Google al abrir la página.
export default async function BusquedasPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ vista?: string; nivel?: string } & RawPeriodQuery> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) notFound();
  const sp = await searchParams;
  const vista: Vista = VISTAS.find((v) => v.key === sp.vista || v.antigua === sp.vista)?.key ?? (sp.nivel === 'terminos' ? 'todas' : 'importante');
  const now = new Date();
  const [cuentas, canEdit, esAdmin] = await Promise.all([accountViewsCached(user.tenantId), checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok)]);
  const cuenta = cuentas.find((x) => x.id === accountId);
  if (!cuenta) notFound();
  const pq = periodQuery(sp, 30);
  const m = maturePeriod(pq, zonedParts(now, cuenta.timeZone || 'Europe/Madrid').date);
  const r = m.effective;
  const p = palabras(cuenta.accountType);
  const base = `/dashboard/ads/cuentas/${accountId}/busquedas`;
  const de = (v: Vista) => withPeriod(v === 'importante' ? base : `${base}?vista=${v}`, hasPeriod(sp) ? pq : null);
  const [terminos, excluidas] = await Promise.all([r ? terminosPeriodo(user.tenantId, accountId, r, now).catch(cae('búsquedas')) : null, excluidasDe(user.tenantId, accountId).catch(cae('excluidas'))]);
  const ctx = { tenantId: user.tenantId, accountId, p, tipo: cuenta.accountType, moneda: cuenta.currency };

  return (
    <Pantalla>
      <Titulo
        contexto={[cuenta.name ?? cuenta.customerIdLabel, maturePeriodLabel(m), terminos?.lista.length ? `${num(terminos.lista.length)} búsquedas distintas` : null].filter(Boolean).join(' · ')}
        bajada="Primero, dónde se va el dinero. Después, lo que Brain proponía excluir."
        acciones={<PeriodPicker period={m.requested} maturity={m} today={m.today} compare={false} className="[&_span[role=status]]:sr-only" />}
      >
        Búsquedas
      </Titulo>
      <nav aria-label="Qué búsquedas ver" className="flex flex-wrap gap-1 self-start rounded-xl border bg-card p-1">
        {VISTAS.map((v) => (
          <Link key={v.key} href={de(v.key)} aria-current={v.key === vista ? 'page' : undefined} className={cn('inline-flex min-h-11 items-center rounded-lg px-3.5 text-sm focus-visible:outline-2 focus-visible:outline-ring', v.key === vista ? 'bg-secondary font-semibold' : 'text-muted-foreground hover:text-foreground')}>{v.label}{v.key === 'excluidas' && excluidas ? ` · ${num(excluidas.length)}` : ''}</Link>
        ))}
      </nav>
      {vista === 'excluidas' ? (
        excluidas ? <Excluidas lista={excluidas} /> : <Fallo que="las búsquedas excluidas" href={de(vista)} />
      ) : !r ? (
        <Vacio titulo="Aún no hay días que cuenten en este periodo" accion={<OpenPeriodPicker />}>Los 2 últimos días todavía reciben {p.muchas}.</Vacio>
      ) : !terminos ? (
        <Fallo que="las búsquedas" href={de(vista)} />
      ) : !terminos.lista.length ? (
        <Vacio titulo="No hay búsquedas de este periodo">{terminos.ultimoDia ? `La última descarga llega al ${day(terminos.ultimoDia)}.` : 'Brain las descarga una vez a la semana y aún no ha traído ninguna de esta cuenta.'} Una cuenta sin campañas de Búsqueda no las tiene.</Vacio>
      ) : (
        <>
          {!terminos.cubierto && <Aviso titulo="Faltan días por descargar.">{terminos.ultimoDia ? `Las búsquedas llegan hasta el ${day(terminos.ultimoDia)}. ` : ''}Estas cifras son parciales.</Aviso>}
          {vista === 'todas' ? <Todas {...ctx} pq={pq} now={now} simulada={cuenta.simulated} nombre={cuenta.name ?? cuenta.customerIdLabel} canEdit={canEdit} /> : <Importante {...ctx} t={terminos} r={r} excluidas={new Set((excluidas ?? []).map((x) => x.norm))} canEdit={canEdit} esAdmin={esAdmin} />}
        </>
      )}
      <Lote tenantId={user.tenantId} accountId={accountId} vista={VISTAS.find((v) => v.key === vista)!.antigua} />
    </Pantalla>
  );
}

type Ctx = { tenantId: string; accountId: string; p: Palabras; tipo: TipoCuenta; moneda: string | null };

async function Importante({ tenantId, accountId, p, tipo, moneda, t, r, excluidas, canEdit, esAdmin }: Ctx & { t: TerminosPeriodo; r: { from: string; to: string }; excluidas: ReadonlySet<string>; canEdit: boolean; esAdmin: boolean }) {
  const f = await familiasCuenta(tenantId, accountId, r).catch(cae('familias'));
  const medias = f?.medias ?? null;
  const conJuicio = (f?.familias ?? []).map((x) => ({ x, j: juicio(x, medias?.porResultado ?? null, p, moneda) }));
  const decidir = conJuicio.filter((x) => x.j.valor !== 'sin_pruebas');
  const espera = conJuicio.filter((x) => x.j.valor === 'sin_pruebas');
  const tarjeta = (x: (typeof conJuicio)[number]['x']) => <FamiliaTarjeta key={x.clave} f={x} medias={medias} tipo={tipo} moneda={moneda} canEdit={canEdit} esAdmin={esAdmin} aplicarHref="#aplicar" />;
  return (
    <>
      <SinResultado lista={sinResultado(t.lista, excluidas)} medias={medias} p={p} moneda={moneda} />
      <div className="grid items-start gap-3 md:grid-cols-2">
        <Marca t={t} medias={medias} p={p} moneda={moneda} />
        <Competencia t={t} p={p} moneda={moneda} />
      </div>
      <AvisosFamilias>
      <section id="familias" className="flex scroll-mt-32 flex-col gap-3">
        <TituloSeccion nota={canEdit && !esAdmin && decidir.length > 0 ? 'Si estás de acuerdo con excluir una, no pulses nada: la confirma tu responsable.' : undefined}>Familias para decidir{f ? ` · ${num(decidir.length)}` : ''}</TituloSeccion>
        {!f ? <Fallo que="las familias" href={`/dashboard/ads/cuentas/${accountId}/busquedas`} /> : decidir.length === 0 ? <Vacio titulo="No hay ninguna familia para decidir">Brain avisará aquí cuando una sume clics suficientes.</Vacio> : decidir.slice(0, 5).map(({ x }) => tarjeta(x))}
        {decidir.length > 5 && <Fold title={`Otras ${num(decidir.length - 5)} familias`} summary="Las que menos gastan."><div className="flex flex-col gap-3">{decidir.slice(5).map(({ x }) => tarjeta(x))}</div></Fold>}
      </section>
      </AvisosFamilias>
      {espera.length > 0 && (
        <Caja tono="duda" className="py-4 text-sm"><strong>Sin pruebas todavía · {plural(espera.reduce((s, { x }) => s + x.propuestas, 0), 'búsqueda')}.</strong> Brain espera a tener más clics antes de pedirte nada.</Caja>
      )}
    </>
  );
}

function SinResultado({ lista, medias, p, moneda }: { lista: Termino[]; medias: Medias | null; p: Palabras; moneda: string | null }) {
  const cada = medias?.clicsPorResultado ?? null;
  return (
    <section className="flex flex-col gap-2.5">
      <TituloSeccion accion={lista.length > 0 ? <span className="flex gap-1.5"><ChipConfianza valor="confirmado" /><ChipNivel valor="responsable">Decide tu responsable</ChipNivel></span> : undefined}>Lo que más gasta sin {p.muchas}</TituloSeccion>
      {lista.length === 0 ? (
        <Vacio titulo={`Ninguna búsqueda general gasta de más sin ${p.muchas}`}>Se miran las que pasan de {money(MIN_GASTO_BUSQUEDA, moneda)} en el periodo.</Vacio>
      ) : (
        <>
          <Tabla etiqueta={`Búsquedas que más gastan sin ${p.muchas}`} minimo="min-w-[680px]" columnas={[{ texto: 'Búsqueda' }, { texto: 'Clics', derecha: true }, { texto: 'Gasto', derecha: true }, { texto: p.Muchas, derecha: true }, { texto: 'Qué significa', ancho: 'w-2/5' }]}>
            {lista.map((b, i) => (
              <tr key={b.norm}>
                <th scope="row" className="font-semibold">{b.texto}</th>
                <td className="text-right tabular-nums">{num(b.clics)}</td>
                <td className="text-right tabular-nums">{money(b.gasto, moneda)}</td>
                <td className="text-right font-semibold text-destructive tabular-nums">0</td>
                <td>{queSignifica(b, lista.slice(0, i), { clicsPorResultado: cada, cpc: medias?.cpc ?? null }, p, moneda)}</td>
              </tr>
            ))}
          </Tabla>
          {cada !== null && <p className="text-sm text-muted-foreground">En Búsqueda, 1 de cada {num(cada, 0)} clics acaba en {p.una}. Con menos clics, un cero puede ser mala suerte.</p>}
        </>
      )}
    </section>
  );
}

const Linea = ({ b, children }: { b: Termino; children: React.ReactNode }) => <li className="flex flex-wrap justify-between gap-x-4 py-2 text-sm"><span>{b.texto}</span><span className="tabular-nums">{children}</span></li>;

function Marca({ t, medias, p, moneda }: { t: TerminosPeriodo; medias: Medias | null; p: Palabras; moneda: string | null }) {
  const lista = t.lista.filter((x) => x.clase === 'marca');
  return (
    <Caja>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{t.marcas.length ? `Con el nombre de «${t.marcas[0]}»` : 'Con el nombre de la marca'}</h2>{lista.length > 0 && <ChipConfianza valor="confirmado">Protegidas</ChipConfianza>}</div>
      {!t.marcas.length ? <p className="text-sm text-muted-foreground">La ficha del cliente no dice cuál es su marca. <Link href="/dashboard/clientes" className="font-medium text-brand underline underline-offset-4">Ir a las fichas</Link></p> : !lista.length ? <p className="text-sm text-muted-foreground">Nadie ha buscado la marca en este periodo.</p> : (
        <>
          <ul className="divide-y">{lista.slice(0, 3).map((b) => <Linea key={b.norm} b={b}>{b.resultados < 0.05 ? `${money(b.gasto, moneda)} · sin ${p.muchas}` : <><strong>{cuantas(b.resultados, p)}</strong> a {money(b.gasto / b.resultados, moneda)}</>}</Linea>)}</ul>
          <p className="mt-2 text-sm text-muted-foreground">No se proponen para excluir.{medias?.porResultado != null && ` La media de la cuenta es ${money(medias.porResultado, moneda)}.`}</p>
        </>
      )}
    </Caja>
  );
}

function Competencia({ t, p, moneda }: { t: TerminosPeriodo; p: Palabras; moneda: string | null }) {
  const lista = t.lista.filter((x) => x.clase === 'competidor');
  return (
    <Caja>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Marcas de la competencia</h2>{lista.length > 0 && <ChipNivel valor="responsable">Decide tu responsable</ChipNivel>}</div>
      {!t.hayCompetidores ? <p className="text-sm text-muted-foreground">La ficha del cliente no tiene competidores apuntados, así que no se pueden reconocer.</p> : !lista.length ? <p className="text-sm text-muted-foreground">Ningún competidor de la ficha aparece en este periodo.</p> : (
        <>
          <ul className="divide-y">{lista.slice(0, 3).map((b) => <Linea key={b.norm} b={b}>{plural(b.clics, 'clic')} · {money(b.gasto, moneda)} · <strong>{cuantas(b.resultados, p)}</strong></Linea>)}</ul>
          <p className="mt-2 text-sm text-muted-foreground">Salir cuando buscan a otro es una decisión del cliente, no un fallo.</p>
        </>
      )}
    </Caja>
  );
}

async function Todas({ tenantId, accountId, p, moneda, pq, now, simulada, nombre, canEdit }: Ctx & { pq: ReturnType<typeof periodQuery>; now: Date; simulada: boolean; nombre: string; canEdit: boolean }) {
  const v = await perfView(tenantId, accountId, { level: 'terminos', days: 30, period: pq }, now).catch(cae('todas'));
  if (!v || v.state === 'pendiente') return <Fallo que="la lista completa" href={`/dashboard/ads/cuentas/${accountId}/busquedas?vista=todas`} />;
  const periodo = `${day(v.from)} – ${day(v.to)}`;
  return (
    <section className="flex flex-col gap-2.5">
      <TituloSeccion nota={v.note ?? 'Incluye lo que Google enseña de Pmax.'}>Todas las búsquedas</TituloSeccion>
      <PerfTable
        key={`${v.from}:${v.to}`}
        changes={canEdit && !simulada && !v.coverageFrom ? { account: { id: accountId, name: nombre, simulated: false }, level: 'terminos', period: periodo } : undefined}
        columns={[
          { key: 'name', label: 'Búsqueda', subKey: 'sub', minWidth: 260 },
          { key: 'clicks', label: 'Clics', help: METRICS.clicks.help, kind: 'int' },
          { key: 'cost', label: 'Gasto', help: METRICS.cost.help, kind: 'money' },
          { key: 'conversions', label: p.Muchas, help: METRICS.conversions.help, kind: 'decimal' },
          { key: 'cpl', label: p.coste, help: METRICS.cpl.help, kind: 'money', tone: 'cplVsTarget' },
          { key: 'convRate', label: 'De cada 100 clics', help: METRICS.convRate.help, kind: 'ratio' },
          { key: 'cpc', label: 'Cada clic', help: METRICS.cpc.help, kind: 'money' },
          { key: 'impressions', label: 'Veces visto', help: METRICS.impressions.help, kind: 'int' },
          { key: 'ctr', label: 'Pinchan', help: METRICS.ctr.help, kind: 'ratio' }
        ]}
        rows={v.rows}
        totals={v.totals}
        currency={moneda}
        target={v.target}
        defaultSort={{ key: 'cost', dir: 'desc' }}
        csvName={`busquedas-${v.from}-${v.to}`}
        empty="Ninguna búsqueda en este periodo."
      />
    </section>
  );
}

function Excluidas({ lista }: { lista: Excluida[] }) {
  if (!lista.length) return <Vacio titulo="Todavía no hay ninguna búsqueda excluida">Es lo que consta en la última descarga de Google Ads.</Vacio>;
  return (
    <Caja>
      <TituloSeccion nota="Según la última descarga de Google Ads.">{plural(lista.length, 'búsqueda excluida', 'búsquedas excluidas')}</TituloSeccion>
      <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">
        {lista.slice(0, 200).map((x) => <li key={x.norm} className="flex flex-wrap justify-between gap-x-3 border-b py-2 text-sm"><span>{x.norm}</span><span className="text-muted-foreground">{x.motive ? (MOTIVE_INFO[x.motive as TermMotive]?.label ?? '') : ''}</span></li>)}
      </ul>
      {lista.length > 200 && <p className="mt-3 text-sm text-muted-foreground">Se enseñan 200. El resto, en Google Ads.</p>}
    </Caja>
  );
}

const PLEGADO: Record<TerminosVista, { titulo: string; resumen: string }> = {
  lote: { titulo: 'Decidir búsqueda a búsqueda y aplicar en Google Ads', resumen: 'El lote completo, con filtros, lista para pegar, aplicar y deshacer.' },
  explorar: { titulo: 'Por palabras repetidas', resumen: 'Qué palabras se repiten y cuánto gastan juntas.' },
  listas: { titulo: 'Listas y estado de la descarga', resumen: 'Lo que el cliente no ofrece, lo protegido y el último lote.' }
};

/**
 * El lote de siempre, entero: es la propia página de Términos, la única autorizada a montar lo que escribe en Google Ads
 * (tests/arquitectura-guardrails.test.ts, G2). Aplicar sigue siendo de administración, con vista previa y confirmación.
 */
async function Lote({ tenantId, accountId, vista }: { tenantId: string; accountId: string; vista: TerminosVista }) {
  const view = await termBatchView(tenantId, accountId).catch(cae('lote'));
  if (!view) return <Fallo que="el lote de búsquedas" href={`/dashboard/ads/cuentas/${accountId}/busquedas`} />;
  const listas = view.output.count;
  return (
    <div id="lote" className="scroll-mt-32">
      <Fold title={PLEGADO[vista].titulo} summary={listas > 0 ? `${plural(listas, 'exclusión anotada', 'exclusiones anotadas')} sin aplicar.` : view.source.lastError ? 'La última descarga falló: mira el estado.' : PLEGADO[vista].resumen} initiallyOpen={vista === 'lote' && listas > 0}>
        <AdsTermsPage params={Promise.resolve({ accountId })} searchParams={Promise.resolve({ vista, dentro: '1' })} />
      </Fold>
      <OpenFoldOnHash accountId={accountId} vista="estado" />
    </div>
  );
}
