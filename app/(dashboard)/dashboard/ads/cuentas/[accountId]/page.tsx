import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requirePagePermission } from '@/lib/auth/permissions';
import { accountDetail } from '@/lib/ads/views';
import { auditView } from '@/lib/ads/audit-views';
import { motivoSinRitmo } from '@/lib/ads/cartera-rules';
import { cambioTexto, cuantas, factores, lectura, palabras, ritmoResultados, veredicto } from '@/lib/ads/cuenta-v2';
import { avanceDescarga } from '@/lib/ads/avance-descarga';
import { diasRecientes, hoyDeCuenta, mesResumen, origenResultados, terminosPeriodo } from '@/lib/ads/cuenta-v2-datos';
import { conDatosHasta, contraQue, day, money, month, num, pct } from '@/lib/ads/format';
import { adsDeepLink } from '@/lib/ads/links';
import { maturePeriodLabel } from '@/lib/ads/period-labels';
import { hasPeriod, periodQuery, withPeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
import { zonedParts } from '@/lib/ads/rules';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { deCuenta } from '@/lib/ads/tareas-v2';
import { whyData } from '@/lib/ads/why-data';
import { destinationHref, resolveLegacy } from '../../_navigation/destinations';
import { PeriodPicker } from '../../_ui/period-picker';
import { boton, Caja, ChipConfianza, Cifra, Cifras, Fallo, Pantalla, Titulo, TituloSeccion, Vacio } from '../../_ui/v2';
import { AnclasAnteriores } from './anclas-anteriores';
import { ResumenAnterior } from './resumen-anterior';
import { AunNoCuentan, BarraMes, BarraOrigen, enlace, FactoresLinea, FilaDuda, FilaTarea, PuestaAlDia, Tarjeta } from './resumen-piezas';

export const dynamic = 'force-dynamic';

type Q = { vista?: string } & RawPeriodQuery;
const cae = (que: string) => (e: unknown) => {
  console.error(`[ads] resumen · ${que}:`, e instanceof Error ? e.message : e);
  return null;
};

// Google Ads v2 · Resumen de la cuenta (ESPECIFICACION §5.9; Resumen.dc.html): cómo va, qué hacer primero y de dónde vienen
// los resultados. El veredicto sale del «¿por qué?» (whyData) y solo dice cifras; lo demás va como «Probable». El Resumen de
// antes sigue entero en `?vista=estado`. Solo lectura y solo datos guardados.
export default async function AdsAccountPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams?: Promise<Q> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) notFound();
  const sp = await searchParams;
  const base = `/dashboard/ads/cuentas/${accountId}`;
  if (sp?.vista) {
    const search = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (v === undefined ? [] : [[k, Array.isArray(v) ? v[0] : v]]))).toString();
    const viejo = resolveLegacy({ pathname: base, search });
    if (viejo.status === 'mapped') redirect(destinationHref(viejo.target, viejo.context));
    if (sp.vista === 'estado') return <ResumenAnterior params={params} searchParams={searchParams} />;
  }
  const pq = periodQuery(sp, 30);
  const now = new Date();
  const [d, why, tablero, audit] = await Promise.all([
    accountDetail(user.tenantId, accountId),
    whyData(user.tenantId, accountId, 'conversiones', 30, now, pq).catch(cae('por qué')),
    cargaTablero(user.tenantId).catch(cae('tareas')),
    auditView(user.tenantId, accountId, now).catch(cae('revisión completa'))
  ]);
  if (!d) notFound();
  const a = d.account;
  const nombre = a.name ?? a.customerIdLabel;
  const p = palabras(a.accountType);
  const ready = why?.status === 'ready' ? why : null;
  const hoy = zonedParts(now, a.timeZone || 'Europe/Madrid').date;
  const terminos = ready ? await terminosPeriodo(user.tenantId, accountId, ready.cur.period, now).catch(cae('búsquedas')) : null;
  const [origen, mes, lecturaHoy, recientes, avance] = await Promise.all([
    ready && !ready.cur.totals.daysGap ? origenResultados(user.tenantId, accountId, ready.cur.period, terminos).catch(cae('origen')) : null,
    mesResumen(user.tenantId, accountId, hoy).catch(cae('mes')),
    hoyDeCuenta(user.tenantId, a, now).catch(cae('hoy')),
    diasRecientes(user.tenantId, accountId, hoy).catch(cae('últimos días')),
    avanceDescarga(user.tenantId, accountId).catch(cae('avance de la descarga'))
  ]);
  // Cuenta recién añadida: sin las campañas del periodo no hay veredicto ni cifras que dar, y su sitio lo ocupa el avance.
  const poniendo = avance && !avance.terminado ? avance : null;
  const sinCifras = poniendo !== null && !poniendo.campanasListas;
  const con = (ruta: string) => withPeriod(`${base}${ruta}`, hasPeriod(sp) ? pq : null);
  const r = d.row;
  const google = adsDeepLink({ customerId: a.customerId });
  const target = r?.target ?? null;
  const pactado = target?.kind === 'acordado' ? target.value : null;

  return (
    <Pantalla>
      <AnclasAnteriores base={base} />
      <Titulo
        contexto={<>{nombre} · {p.tipo}{why ? ` · ${maturePeriodLabel(why.maturity)}` : ''}</>}
        acciones={
          <>
            <a href={google.url} target="_blank" rel="noreferrer noopener" className={boton('principal')} aria-describedby="comprobar-cuenta">Abrir en Google Ads</a>
            {why && <PeriodPicker period={why.maturity.requested} maturity={why.maturity} today={hoy} compare className="[&_span[role=status]]:sr-only" />}
          </>
        }
        bajada={google.deep ? undefined : <span id="comprobar-cuenta" className="text-sm">En Google Ads, comprueba que arriba pone {google.checkAccount}.</span>}
      >
        ¿Cómo va {nombre}?
      </Titulo>

      {pactado === null && !sinCifras && (
        <Caja className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <p>
            <strong>Sin objetivo fiable.</strong>{' '}
            {target ? `Mientras tanto, ${target.kind === 'linea_base' ? 'su media de 90 días' : 'un objetivo provisional'} (${money(target.value, a.currency)} por ${p.una}) sirve solo como orientación.` : 'Tampoco hay historia suficiente para dar una orientación.'}
          </p>
          <Link href={`${base}/objetivo`} className={boton('secundario')}>Objetivo rápido · 2 min</Link>
        </Caja>
      )}

      {!sinCifras && <Veredicto why={why} tipo={a.accountType} href={con('/porque')} reintentar={con('')} mes={mes} />}
      {ready && !sinCifras && <CifrasCuenta why={ready} tipo={a.accountType} pactado={pactado} ritmo={r ? { ratio: r.paceRatio, banda: r.paceBand, pendiente: r.pacePending || !r.paceComplete, pronto: r.paceEarly, modo: r.reference?.mode ?? null } : null} />}
      {poniendo && <PuestaAlDia avance={poniendo} base={base} />}

      <Tareas comprobada={d.coverage?.checked ?? false} poniendo={poniendo !== null} tablero={tablero?.tablero ?? null} accountId={accountId} base={base} />

      {origen && origen.total >= 0.05 && (
        <Caja className="flex flex-col gap-3">
          <TituloSeccion accion={<span className="text-sm text-muted-foreground">{cuantas(origen.total, p)} en el periodo</span>}>De dónde vienen {a.accountType === null ? 'las conversiones' : a.accountType === 'tienda' ? 'las ventas' : 'los leads'}</TituloSeccion>
          <BarraOrigen tramos={origen.tramos} />
          <p className="text-sm text-muted-foreground">
            {origen.sinMarcaPorque ? `No se separa lo que lleva el nombre de la marca. ${origen.sinMarcaPorque}` : origen.tramos.some((t) => t.clave === 'marca') ? 'Quien busca la marca ya la conocía. El trabajo de verdad está en lo que llega sin marca.' : null}{' '}
            <Link href={con('/campanas')} className="font-medium text-brand underline underline-offset-4">Ver campañas</Link>
          </p>
        </Caja>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <AunNoCuentan hoy={lecturaHoy} dias={recientes} today={hoy} moneda={a.currency} tipo={a.accountType} href={`${base}/datos?vista=horas&dia=${hoy}`} />
        <Tarjeta etiqueta={`Este mes · ${month(hoy)}`} valor={r && (r.spentMonth > 0 || mes?.enCurso) ? `${money(r.spentMonth, a.currency)} hasta hoy${mes?.enCurso ? ` · ${cuantas(mes.enCurso.resultados, p)} hasta el ${day(mes.enCurso.hasta)}` : ''}` : 'sin datos'} href={`${base}/mes`} accion="Ver el mes →">
          {r?.reference && <BarraMes gastado={r.spentMonth} previsto={r.reference.amount} modo={r.reference.mode} />}
          <p>{r && r.projection !== null && r.reference && !motivoSinRitmo(r) ? `Acabará en unos ${money(r.projection, a.currency)} (${r.reference.mode === 'acuerdo' ? 'pactado' : 'presupuestos diarios'}: ${money(r.reference.amount, a.currency)})${conDatosHasta(r.paceHasta)}.` : ((r && motivoSinRitmo(r)?.frase) ?? 'Todavía no se puede decir cómo acabará.')}</p>
        </Tarjeta>
        <Tarjeta etiqueta="Revisión quincenal" valor={!r?.lastReview ? (poniendo ? 'Cuando acabe la descarga' : 'Nunca se ha hecho') : r.reviewOverdue ? 'Toca hacerla' : `Al día · próxima el ${day(r.nextReview)}`} tono={!r?.lastReview && poniendo ? undefined : !r?.lastReview || r.reviewOverdue ? 'aviso' : 'bien'} href={`${base}/revision`} accion={(!r?.lastReview && poniendo) || (r && !r.reviewOverdue) ? 'Ver la revisión →' : 'Empezar la revisión →'}>
          <p>{r?.lastReview ? `Última: ${day(r.lastReview.at)}. ` : ''}4 preguntas, unos 15 minutos.</p>
          <p>
            Revisión completa de Brain:{' '}
            {audit?.audit
              ? <><Link href={`${base}/revision#comprobaciones`} className="font-medium text-brand underline underline-offset-4">{num(audit.counts.bien)} de {num(audit.items.length)} comprobaciones bien</Link>, el {day(audit.audit.createdAt)}{audit.counts.noComprobado > 0 && ` · ${num(audit.counts.noComprobado)} sin comprobar`}.</>
              : audit ? 'todavía no se ha hecho.' : 'no se ha podido cargar.'}
          </p>
        </Tarjeta>
        <Tarjeta etiqueta="Medición" {...MEDICION[r?.measurement ?? 'sin_evaluar'](p.muchas)}>
          {r?.measurementNote && r.measurement !== 'sana' && r.measurement !== 'rota' && <p>{r.measurementNote}</p>}
          {a.accountType === null && <p>Falta elegir el tipo de cuenta: contactos o tienda online.</p>}
        </Tarjeta>
      </div>

      <nav aria-label="Todo lo demás de la cuenta" className="flex flex-wrap items-center gap-x-5 text-sm">
        <span className="text-muted-foreground">Todo lo demás:</span>
        <Link href={withPeriod(`${base}?vista=estado`, hasPeriod(sp) ? pq : null)} className={enlace}>Resumen completo de antes</Link>
        <Link href={con('/datos')} className={enlace}>Datos por días y CSV</Link>
        <Link href={`${base}/integraciones`} className={enlace}>Integraciones</Link>
      </nav>
    </Pantalla>
  );
}

const MEDICION: Record<'rota' | 'sana' | 'sin_datos' | 'no_comprobado' | 'sin_evaluar', (que: string) => { valor: string; tono?: 'bien' | 'mal' | 'aviso' }> = {
  sana: (q) => ({ valor: `✓ Siguen llegando ${q} como siempre`, tono: 'bien' }),
  rota: () => ({ valor: '! Hay que comprobar la medición', tono: 'mal' }),
  sin_datos: () => ({ valor: 'Faltan datos para saberlo' }),
  no_comprobado: () => ({ valor: 'Sin comprobar' }),
  sin_evaluar: () => ({ valor: 'Sin comprobar' })
};

type Why = Awaited<ReturnType<typeof whyData>>;
type Tipo = 'contactos' | 'tienda' | null;

function Veredicto({ why, tipo, href, reintentar, mes }: { why: Why; tipo: Tipo; href: string; reintentar: string; mes: Awaited<ReturnType<typeof mesResumen>> | null }) {
  if (!why) return <Fallo que="las cifras de la cuenta" href={reintentar} />;
  const p = palabras(tipo);
  if (why.status === 'pending') return <Vacio titulo="Aún no hay días que cuenten en este periodo">Los 2 últimos días todavía reciben {p.muchas}. Elige un periodo más largo.</Vacio>;
  const { cur, prev, view, gap } = why;
  if (gap || !cur.totals.m) return <Vacio titulo="Faltan días por descargar" accion={<Link href={href} className={enlace}>Ver qué días faltan →</Link>}>Con días sin datos, la comparación saldría falseada. Brain los descarga solo.</Vacio>;
  const antes = view ? (cur.prevTotals?.m?.conversions ?? null) : null;
  const nombres = new Map([...(prev?.byCampaign ?? []), ...(cur.byCampaign ?? [])].map((c) => [c.nativeId, c.name]));
  const de = (v: typeof cur | null, id: string) => v?.byCampaign?.find((c) => c.nativeId === id)?.m?.conversions ?? 0;
  const campanas = prev ? [...nombres].map(([id, nombre]) => ({ id, nombre, antes: de(prev, id), ahora: de(cur, id) })) : [];
  const frase = veredicto(antes, cur.totals.m.conversions, campanas, tipo);
  const l = view ? lectura(view, p) : null;
  const ritmo = ritmoResultados(mes?.enCurso ?? null);
  return (
    <Caja aria-label="Veredicto" className="flex flex-col gap-4">
      <div>
        <ChipConfianza valor="confirmado">Confirmado con datos</ChipConfianza>
        <p className="mt-2 text-xl font-semibold text-pretty">{frase}</p>
      </div>
      {l && (
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-base">
          <ChipConfianza valor={l.confianza} />
          <span className="min-w-0 flex-1 basis-60">
            {l.texto}
            {ritmo !== null && mes?.previstos != null && ` Para este mes, Brain esperaba ${num(mes.previstos, 0)} ${p.muchas} y el ritmo apunta a ${num(ritmo, 0)}.`}
          </span>
        </p>
      )}
      {view && <FactoresLinea factores={factores(view.chain, p, cur.currency)} />}
      <Link href={href} className={`${enlace} self-start`}>Ver el porqué completo →</Link>
    </Caja>
  );
}

function CifrasCuenta({ why, tipo, pactado, ritmo }: { why: Extract<NonNullable<Why>, { status: 'ready' }>; tipo: Tipo; pactado: number | null; ritmo: { ratio: number | null; banda: number; pendiente: boolean; pronto: boolean; modo: 'acuerdo' | 'presupuestos' | null } | null }) {
  const p = palabras(tipo);
  const { cur } = why;
  // Con días sin descargar una suma sería parcial: hueco, no cifra.
  const m = cur.totals.daysGap > 0 ? null : cur.totals.m;
  const b = why.view ? (cur.prevTotals?.m ?? null) : null;
  const eur = (v: number) => money(v, cur.currency);
  const desvio = ritmo && ritmo.ratio !== null && !ritmo.pendiente ? ritmo.ratio - 1 : null;
  const enRitmo = desvio !== null && Math.abs(desvio) <= ritmo!.banda;
  const signo = desvio !== null ? `${desvio > 0 ? '+' : desvio < 0 ? '−' : ''}${pct(Math.abs(desvio))}` : '';
  const tono = (antes: number | null | undefined, ahora: number | null | undefined, subirEsBueno: boolean, fmt: (v: number) => string = (v) => num(v)) => (antes == null || ahora == null || fmt(antes) === fmt(ahora) ? 'neutro' : ahora > antes === subirEsBueno ? 'bien' : 'mal');
  return (
    <Cifras>
      <Cifra etiqueta="Gasto" valor={m ? eur(m.cost) : 'sin datos'} sinDato={!m} tono={desvio === null ? 'neutro' : enRitmo ? 'bien' : 'mal'} nota={desvio === null ? (ritmo?.pronto ? 'Mes: aún es pronto' : 'Ritmo del mes sin confirmar') : enRitmo ? `● Mes en ritmo (${signo})` : `Mes ${desvio > 0 ? 'por encima' : 'por debajo'} de ${contraQue(ritmo!.modo)} (${signo})`} />
      <Cifra etiqueta={p.Muchas} valor={m ? num(m.conversions) : 'sin datos'} sinDato={!m} tono={tono(b?.conversions, m?.conversions, true)} nota={b && m ? cambioTexto(b.conversions, m.conversions, undefined, b.conversions >= 10) : undefined} />
      <Cifra etiqueta={p.coste} valor={m?.cpl == null ? (m ? `sin ${p.muchas}` : 'sin datos') : eur(m.cpl)} sinDato={m?.cpl == null}
        tono={pactado !== null && m?.cpl != null ? (m.cpl <= pactado ? 'bien' : 'mal') : tono(b?.cpl, m?.cpl, false, eur)}
        nota={pactado !== null ? `objetivo pactado ${eur(pactado)}` : b?.cpl != null ? `antes ${eur(b.cpl)}` : undefined} />
      {tipo === 'tienda' ? (
        m && m.value > 0 ? (
          <Cifra etiqueta="Ingresos por anuncios" valor={eur(m.value)} nota={m.cost > 0 ? `${num(m.value / m.cost, 1)} veces lo gastado` : undefined} />
        ) : (
          <Cifra etiqueta="Ingresos por anuncios" valor="sin datos" sinDato nota="Brain aún no lee el importe de cada venta" />
        )
      ) : (
        <Cifra etiqueta={p.porClic} valor={m?.convRate == null ? 'sin datos' : num(m.convRate * 100)} sinDato={m?.convRate == null} tono={tono(b?.convRate == null ? null : b.convRate * 100, m?.convRate == null ? null : m.convRate * 100, true)} nota={b?.convRate != null ? `antes ${num(b.convRate * 100)}` : undefined} />
      )}
    </Cifras>
  );
}

function Tareas({ comprobada, poniendo, tablero, accountId, base }: { comprobada: boolean; poniendo: boolean; tablero: Awaited<ReturnType<typeof cargaTablero>>['tablero'] | null; accountId: string; base: string }) {
  if (!tablero) return <Fallo que="las tareas" href={base} />;
  const hacer = deCuenta(tablero.hacer, accountId);
  const duda = deCuenta(tablero.duda, accountId);
  const a = (avisoIds: string[]) => `${base}/tareas?aviso=${avisoIds[0]}`;
  return (
    <section className="flex flex-col gap-2.5">
      <TituloSeccion accion={hacer.length > 0 ? <Link href={`${base}/tareas`} className={enlace}>{hacer.length === 1 ? 'Ver la tarea →' : `Ver las ${num(hacer.length)} tareas →`}</Link> : undefined}>Lo primero que hay que hacer</TituloSeccion>
      {hacer.length > 0 ? (
        <ol className="flex flex-col gap-2.5">{hacer.slice(0, 3).map((t, i) => <FilaTarea key={t.id} t={t} n={i + 1} href={a(t.avisoIds)} />)}</ol>
      ) : !comprobada && poniendo ? (
        <Vacio titulo="Aún no hay tareas">Brain comprobará la cuenta cuando acabe la descarga.</Vacio>
      ) : (
        <Vacio titulo={comprobada ? 'Hoy no hay tareas en esta cuenta' : 'Sin comprobar: no se sabe si hay algo que hacer'}>{comprobada ? 'Brain la ha comprobado y no ha visto nada que hacer.' : 'Brain no ha podido comprobar esta cuenta. Que no salgan tareas no quiere decir que esté bien.'}</Vacio>
      )}
      {duda.length > 0 && <FilaDuda t={duda[0]} mas={duda.length - 1} href={a(duda[0].avisoIds)} />}
    </section>
  );
}
