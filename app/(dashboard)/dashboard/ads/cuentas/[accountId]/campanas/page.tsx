import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cn } from '@/lib/utils';
import { requirePagePermission } from '@/lib/auth/permissions';
import { accountViewsCached } from '@/lib/ads/views';
import { fraseCampana, saleEn } from '@/lib/ads/campanas-v2';
import { palabras, type Palabras, type TipoCuenta } from '@/lib/ads/cuenta-v2';
import { campanasHoy, terminosPeriodo, type CampanaEstado, type Termino, type TerminosPeriodo } from '@/lib/ads/cuenta-v2-datos';
import { money, num, plural } from '@/lib/ads/format';
import { matureComparisonLabel, maturePeriodLabel } from '@/lib/ads/period-labels';
import { hasPeriod, periodQuery, withPeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
import { perfView, type PerfView } from '@/lib/ads/perf-views';
import { whyData } from '@/lib/ads/why-data';
import { OpenPeriodPicker, PeriodPicker } from '../../../_ui/period-picker';
import { Aviso, boton, Caja, Fallo, Pantalla, Tabla, Titulo, TituloSeccion, Vacio } from '../../../_ui/v2';
import { Fold } from '../../../fold';
import { enlace } from '../resumen-piezas';
import { NIVELES, TablaNivel, type Nivel } from './niveles';

export const dynamic = 'force-dynamic';

const cae = (que: string) => (e: unknown) => {
  console.error(`[ads] campañas · ${que}:`, e instanceof Error ? e.message : e);
  return null;
};

// Google Ads v2 · Campañas (ESPECIFICACION §5.12; Campanas.dc.html): la tabla de cinco columnas con su frase, y Búsqueda
// partida en con y sin marca. Los demás niveles (`?nivel=`) son enlaces, no pestañas con estado: se pueden compartir y
// volver atrás. Acepta los parámetros de Rendimiento (`nivel`, `revisar` y el periodo). Solo lectura.
export default async function CampanasPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ nivel?: string; revisar?: string; pausadas?: string } & RawPeriodQuery> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) notFound();
  const sp = await searchParams;
  const level: Nivel = NIVELES.find((n) => n.key === sp.nivel)?.key ?? 'campanas';
  const pq = periodQuery(sp, 30);
  const now = new Date();
  const [cuentas, v] = await Promise.all([accountViewsCached(user.tenantId), perfView(user.tenantId, accountId, { level, days: 30, period: pq }, now)]);
  const cuenta = cuentas.find((x) => x.id === accountId);
  if (!cuenta || !v?.maturity) notFound();
  const nombre = cuenta.name ?? cuenta.customerIdLabel;
  const base = `/dashboard/ads/cuentas/${accountId}`;
  const de = (n: Nivel, extra = '') => withPeriod(`${base}/campanas${n === 'campanas' ? (extra ? `?${extra}` : '') : `?nivel=${n}`}`, hasPeriod(sp) ? pq : null);

  return (
    <Pantalla className={level === 'campanas' ? undefined : 'max-w-[1400px]'}>
      <Titulo
        contexto={[nombre, maturePeriodLabel(v.maturity), matureComparisonLabel(v.maturity)].filter(Boolean).join(' · ')}
        acciones={<PeriodPicker period={v.maturity.requested} maturity={v.maturity} today={v.today ?? v.maturity.today} compare className="[&_span[role=status]]:sr-only" />}
      >
        Campañas
      </Titulo>
      <nav aria-label="Nivel" className="flex flex-wrap gap-1 self-start rounded-xl border bg-card p-1">
        {NIVELES.map((n) => (
          <Link key={n.key} href={de(n.key)} aria-current={n.key === level ? 'page' : undefined} className={cn('inline-flex min-h-11 items-center rounded-lg px-3.5 text-sm focus-visible:outline-2 focus-visible:outline-ring', n.key === level ? 'bg-secondary font-semibold' : 'text-muted-foreground hover:text-foreground')}>{n.label}</Link>
        ))}
      </nav>
      {v.state === 'pendiente' ? (
        <Vacio titulo="Aún no hay días que cuenten en este periodo" accion={<OpenPeriodPicker />}>Los 2 últimos días todavía reciben {palabras(cuenta.accountType).muchas}.</Vacio>
      ) : level !== 'campanas' ? (
        <TablaNivel v={v} level={level} tipo={cuenta.accountType} cuenta={{ id: accountId, name: nombre, simulated: cuenta.simulated }} revisar={sp.revisar} />
      ) : (
        <Campanas tenantId={user.tenantId} v={v} cuenta={{ id: accountId, name: nombre, simulated: cuenta.simulated }} tipo={cuenta.accountType} base={base} revisar={sp.revisar} pausadas={sp.pausadas === '1'} hrefPausadas={(ver) => de('campanas', ver ? 'pausadas=1' : '')} con={(ruta) => withPeriod(`${base}${ruta}`, hasPeriod(sp) ? pq : null)} pq={pq} now={now} />
      )}
    </Pantalla>
  );
}

type CampanasProps = { tenantId: string; v: PerfView; cuenta: { id: string; name: string; simulated: boolean }; tipo: TipoCuenta; base: string; revisar: string | undefined; pausadas: boolean; hrefPausadas: (ver: boolean) => string; con: (ruta: string) => string; pq: ReturnType<typeof periodQuery>; now: Date };

async function Campanas({ tenantId, v, cuenta, tipo, base, revisar, pausadas, hrefPausadas, con, pq, now }: CampanasProps) {
  const p = palabras(tipo);
  const rango = { from: v.from, to: v.to };
  const [why, hoy, terminos] = await Promise.all([
    whyData(tenantId, cuenta.id, 'conversiones', 30, now, pq).catch(cae('periodo anterior')),
    campanasHoy(tenantId, cuenta.id).catch(cae('campañas de hoy')),
    terminosPeriodo(tenantId, cuenta.id, rango, now).catch(cae('búsquedas'))
  ]);
  const estado = new Map((hoy ?? []).map((c) => [c.id, c]));
  const completo = v.coverage?.complete !== false;
  const comparable = Boolean(why?.status === 'ready' && why.view && why.prev);
  const antes = new Map((why?.prev?.byCampaign ?? []).map((c) => [c.nativeId, c.m?.conversions ?? 0]));
  const ingresos = new Map((why?.cur.byCampaign ?? []).map((c) => [c.nativeId, c.m?.value ?? 0]));
  const hayIngresos = tipo === 'tienda' && [...ingresos.values()].some((x) => x > 0);
  const total = comparable && why?.status === 'ready' ? { antes: why.cur.prevTotals?.m?.conversions ?? 0, ahora: why.cur.totals.m?.conversions ?? 0 } : null;
  const filas = [...v.rows].sort((a, b) => Number(b.cost ?? 0) - Number(a.cost ?? 0));
  const visibles = completo ? filas : filas.filter((f) => estado.get(f.id)?.activa);
  const paradas = (hoy ?? []).filter((c) => !c.activa && !visibles.some((f) => f.id === c.id));
  const cifra = (x: unknown): number | null => (typeof x === 'number' ? x : null);

  return (
    <>
      {!completo && <Aviso titulo="Faltan días por descargar.">Hay {num(v.coverage!.coveredDays)} de {num(v.coverage!.expectedDays)}. Sin todos no se suman cifras.</Aviso>}
      {revisar === 'presupuesto' && <Aviso titulo="Búsquedas perdidas por presupuesto.">Antes de pedir más, comprueba la medición y el {p.coste.toLowerCase()}. <Link href={`${base}/planificacion?vista=dinero`} className="font-medium text-brand underline underline-offset-4">Ver escenarios</Link></Aviso>}
      {visibles.length === 0 ? (
        <Vacio titulo="Ninguna campaña se ha visto en este periodo" accion={paradas.length ? <Link href={hrefPausadas(true)} className={enlace}>Ver las {num(paradas.length)} en pausa</Link> : undefined}>Puede que estén en pausa o que la cuenta no tenga campañas.</Vacio>
      ) : (
        <Tabla etiqueta="Campañas" columnas={[{ texto: 'Campaña' }, { texto: 'Gasto', derecha: true }, { texto: p.Muchas, derecha: true }, ...(hayIngresos ? [{ texto: 'Ingresos', derecha: true }] : []), { texto: 'Sale en…', derecha: true }, { texto: 'En una frase', ancho: 'w-2/5' }]}>
          {visibles.map((f) => {
            const canal = f.channel === null ? null : String(f.channel);
            const ahora = cifra(f.conversions);
            const a = comparable ? (antes.get(f.id) ?? 0) : null;
            const s = estado.get(f.id);
            const frase = ahora === null ? null : fraseCampana({ canal, gasto: cifra(f.cost) ?? 0, antes: a, ahora, is: cifra(f.is), perdidaPosicion: cifra(f.rankLost), perdidaPresupuesto: cifra(f.budgetLost) }, total, p);
            return (
              <tr key={f.id}>
                <th scope="row" className="font-semibold">
                  <Link href={con(`/datos?campana=${encodeURIComponent(f.id)}`)} className="underline-offset-4 hover:underline">{f.name}</Link>
                  <span className="block font-normal text-muted-foreground">{s && !s.activa ? 'en pausa ahora' : s?.alDia != null ? `${money(s.alDia, v.currency)} al día` : ''}</span>
                </th>
                <td className="text-right tabular-nums">{money(cifra(f.cost), v.currency)}</td>
                <td className={cn('text-right font-semibold whitespace-nowrap tabular-nums', frase?.tono === 'mal' && 'text-destructive')}>{ahora === null ? 'sin datos' : a === null ? num(ahora) : `${num(a)} → ${num(ahora)}`}</td>
                {hayIngresos && <td className="text-right tabular-nums">{completo ? money(ingresos.get(f.id) ?? 0, v.currency) : 'sin datos'}</td>}
                <td className="text-right whitespace-nowrap text-muted-foreground tabular-nums">{saleEn({ canal, is: cifra(f.is) })}</td>
                <td>{frase ? <>{frase.cabeza && <strong className={cn(frase.tono === 'bien' ? 'text-success' : frase.tono === 'mal' ? 'text-destructive' : '')}>{frase.cabeza} </strong>}{frase.resto}</> : 'Faltan días para poder decir algo.'}</td>
              </tr>
            );
          })}
          <tr className="border-t font-semibold">
            <th scope="row">Total</th>
            <td className="text-right tabular-nums">{completo ? money(cifra(v.totals?.cost), v.currency) : 'sin datos'}</td>
            <td className="text-right whitespace-nowrap tabular-nums">{!completo ? 'sin datos' : total ? `${num(total.antes)} → ${num(total.ahora)}` : num(cifra(v.totals?.conversions))}</td>
            {hayIngresos && <td className="text-right tabular-nums">{completo ? money([...ingresos.values()].reduce((s, x) => s + x, 0), v.currency) : 'sin datos'}</td>}
            <td />
            <td className="font-normal text-muted-foreground">{paradas.length > 0 && <>{plural(paradas.length, 'campaña')} en pausa · <Link href={hrefPausadas(!pausadas)} scroll={false} className="font-medium text-brand underline underline-offset-4">{pausadas ? 'ocultar' : 'mostrar'}</Link></>}</td>
          </tr>
        </Tabla>
      )}
      {pausadas && paradas.length > 0 && <Paradas lista={paradas} moneda={v.currency} />}
      {terminos ? <DosMundos t={terminos} p={p} moneda={v.currency} href={con('/busquedas')} hayBusqueda={visibles.some((f) => f.channel === 'SEARCH')} /> : <Fallo que="las búsquedas" href={con('/campanas')} />}
      {tipo === 'tienda' && !hayIngresos && (
        <Caja tono="duda" className="py-4 text-sm"><strong>Lo que falta para decidir bien:</strong> los ingresos por campaña. Brain aún no lee el importe de cada venta de esta cuenta.</Caja>
      )}
      <Fold title="Todas las cifras por campaña" summary="Clics, posición y cuotas, con descarga en CSV y «Preparar cambio» por fila.">
        <TablaNivel v={v} level="campanas" tipo={tipo} cuenta={cuenta} revisar={undefined} />
      </Fold>
    </>
  );
}

function Paradas({ lista, moneda }: { lista: CampanaEstado[]; moneda: string | null }) {
  return (
    <Caja>
      <h2 className="mb-2 font-semibold">En pausa</h2>
      <ul className="grid gap-x-8 text-sm sm:grid-cols-2">
        {lista.map((c) => <li key={c.id} className="flex justify-between gap-3 border-b py-2"><span>{c.nombre}</span><span className="text-muted-foreground tabular-nums">{c.alDia === null ? '' : `${money(c.alDia, moneda)} al día`}</span></li>)}
      </ul>
    </Caja>
  );
}

function DosMundos({ t, p, moneda, href, hayBusqueda }: { t: TerminosPeriodo; p: Palabras; moneda: string | null; href: string; hayBusqueda: boolean }) {
  if (!hayBusqueda) return null;
  const titulo = 'Búsqueda son dos mundos: con marca y sin marca';
  if (!t.marcas.length || !t.lista.length) {
    return (
      <Vacio titulo={titulo} accion={t.marcas.length ? undefined : <Link href="/dashboard/clientes" className={boton('secundario')}>Ir a las fichas de cliente</Link>}>
        {t.marcas.length ? 'Todavía no hay búsquedas descargadas de este periodo.' : 'La ficha del cliente no dice cuál es su marca, así que no se pueden separar.'}
      </Vacio>
    );
  }
  const con = t.lista.filter((x) => x.clase === 'marca');
  const sin = t.lista.filter((x) => x.clase !== 'marca');
  return (
    <section className="flex flex-col gap-3">
      <TituloSeccion nota={`La media de la campaña mezcla a quien ya busca «${t.marcas[0]}» con quien no conoce la marca.${t.cubierto ? '' : ' Faltan búsquedas por descargar: cifras parciales.'}`}>{titulo}</TituloSeccion>
      <div className="grid gap-4 lg:grid-cols-2">
        <Mundo titulo="Con el nombre de la marca" tono="text-warning-strong" lista={con} p={p} moneda={moneda} vacio="Nadie ha buscado la marca en este periodo.">Ya buscaban la marca por su nombre: el anuncio no los ha descubierto.</Mundo>
        <Mundo titulo="Sin el nombre de la marca" tono="text-brand" lista={sin} p={p} moneda={moneda} vacio="Todas las búsquedas llevan el nombre de la marca.">Aquí se juega el crecimiento. <Link href={href} className="font-medium text-brand underline underline-offset-4">Ver todas las búsquedas</Link></Mundo>
      </div>
    </section>
  );
}

function Mundo({ titulo, tono, lista, p, moneda, vacio, children }: { titulo: string; tono: string; lista: Termino[]; p: Palabras; moneda: string | null; vacio: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className={cn('font-semibold', tono)}>{titulo}</h3>
      {lista.length === 0 ? <p className="text-sm text-muted-foreground">{vacio}</p> : (
        <Tabla etiqueta={titulo} minimo="min-w-[420px]" columnas={[{ texto: 'Búsqueda' }, { texto: 'Gasto', derecha: true }, { texto: p.Muchas, derecha: true }, { texto: `Por ${p.una}`, derecha: true }]}>
          {lista.slice(0, 3).map((x) => (
            <tr key={x.norm}>
              <th scope="row" className="font-semibold">{x.texto}</th>
              <td className="text-right tabular-nums">{money(x.gasto, moneda)}</td>
              <td className="text-right tabular-nums">{num(x.resultados)}</td>
              <td className={cn('text-right font-semibold tabular-nums', x.resultados < 0.05 && 'text-destructive')}>{x.resultados < 0.05 ? `sin ${p.muchas}` : money(x.gasto / x.resultados, moneda)}</td>
            </tr>
          ))}
        </Tabla>
      )}
      <p className="text-sm text-muted-foreground">{children}</p>
    </div>
  );
}
