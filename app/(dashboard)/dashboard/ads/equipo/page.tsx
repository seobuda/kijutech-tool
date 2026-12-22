import Link from 'next/link';
import type { ReactNode } from 'react';
import { requirePagePermission } from '@/lib/auth/permissions';
import { calidad, cifrasEquipo, falsasAlarmas, pasanPorTi, porDondeEmpezar } from '@/lib/ads/equipo-v2';
import { hechoHoy } from '@/lib/ads/equipo-datos';
import { expertUsage } from '@/lib/ads/expert';
import { money, plural } from '@/lib/ads/format';
import { responseLabel } from '@/lib/ads/glossary';
import { medicionDatos } from '@/lib/ads/medicion-datos';
import { provisionales } from '@/lib/ads/objetivo-rapido';
import { exceptions } from '@/lib/ads/pilot-supervision';
import { agencyView } from '@/lib/ads/plan-views';
import { reviewInbox } from '@/lib/ads/review-requests';
import { addDays } from '@/lib/ads/rules';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { usefulnessView } from '@/lib/ads/usefulness';
import { Rentabilidad, UsoIA } from '../aprendizaje/bloques';
import { UsefulnessView } from '../aprendizaje/usefulness-view';
import { WeekSummary } from '../cartera/week-summary';
import { Fold } from '../fold';
import { TecnicoView } from '../hoy-views';
import { RequestInbox } from '../_piloto/request-inbox';
import { Aviso, Caja, Cifra, Cifras, Fallo, Pantalla, Tabla, Titulo, TituloSeccion, boton } from '../_ui/v2';

export const dynamic = 'force-dynamic';

const AQUI = '/dashboard/ads/equipo';
const MOTIVO = { urgente: 'Más de un día sin respuesta', motivo: 'Falta el motivo de la decisión', aplazada: 'Ya no se puede aplazar más', revision: 'Revisión de cuenta pendiente' } as const;
/** Cada lectura, aislada: si una falla, su bloque lo dice y el resto de la pantalla sigue. */
const aislada = <T,>(que: string, p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    console.error(`[ads] Equipo: ${que}`, e instanceof Error ? e.message : e);
    return null;
  });
const Fila = ({ children }: { children: ReactNode }) => <li className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">{children}</li>;

// Google Ads v2 · Equipo y avisos (Responsable.dc.html). Solo administración: el guard va antes que cualquier lectura.
export default async function EquipoPage() {
  const user = await requirePagePermission('admin');
  const t = await cargaTablero(user.tenantId);
  const { view, tablero, portfolio } = t;
  const sim = view.coverage.mode === 'sim';
  const [medicion, utiles, hechas, peticiones, agencia, ia, semana] = await Promise.all([
    aislada('medición', medicionDatos(user.tenantId)),
    aislada('calidad de los avisos', usefulnessView(user.tenantId)),
    aislada('hecho hoy', hechoHoy(user.tenantId, sim)),
    aislada('peticiones', reviewInbox(user, true)),
    aislada('rentabilidad', agencyView(user.tenantId, true)),
    aislada('uso de la IA', expertUsage(user.tenantId)),
    // Se llama como función: así una lectura fallida no tumba la página.
    aislada('resumen de la semana', WeekSummary({ tenantId: user.tenantId }))
  ]);
  const filas = portfolio?.rows ?? [];
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
  const c = cifrasEquipo(filas, addDays(hoy, -1));
  const N = ({ n }: { n: number }) => <>{n} <span className="text-base font-normal text-muted-foreground">de {c.total}</span></>;
  const paraTi = pasanPorTi(tablero.hacer);
  const abiertas = peticiones?.filter((p) => !p.closed).length ?? 0;
  const porMirar = portfolio ? exceptions([...view.urgent, ...view.overdue, ...view.decide.decisions, ...view.decide.below, ...view.lots, ...view.following, ...view.waiting], filas) : [];
  const masViejo = tablero.hacer.filter((x) => x.prioridad <= 2).reduce((m, x) => Math.max(m, x.dias), 0);
  const tabla = utiles ? calidad(utiles.kinds) : [];
  const falsas = utiles ? falsasAlarmas(utiles.kinds) : [];
  const mudos = tabla.filter((f) => f.sinRespuesta === f.total).length;
  const o = porDondeEmpezar(filas);
  const prov = provisionales(filas);
  const sinTipo = t.full.accounts.filter((a) => !a.accountType).length;
  const sinCliente = t.full.accounts.filter((a) => !a.clientId).length;
  const arreglos: { texto: string; href: string; enlace: string }[] = [
    ...(sinTipo ? [{ texto: `${plural(sinTipo, 'cuenta')} sin decir si ${sinTipo === 1 ? 'vende o busca' : 'venden o buscan'} contactos.`, href: '/dashboard/ads/alta', enlace: 'Elegir' }] : []),
    ...(sinCliente ? [{ texto: `${plural(sinCliente, 'cuenta')} sin cliente.`, href: '/dashboard/ads/alta', enlace: 'Vincular' }] : []),
    ...(prov ? [{ texto: `Los objetivos provisionales no sirven: ${prov.incumplen} de ${plural(prov.total, 'cuenta')} los incumplen.`, href: '#objetivos', enlace: 'Ver' }] : []),
    ...(medicion?.sinComprobar.length ? [{ texto: `${plural(medicion.sinComprobar.length, 'cuenta')} con la medición sin comprobar.`, href: '/dashboard/ads/medicion', enlace: 'Comprobar' }] : []),
    ...(view.technical.length ? [{ texto: `${plural(view.technical.length, 'descarga')} de datos sin funcionar.`, href: '#tecnico-detalle', enlace: 'Ver' }] : [])
  ];
  return (
    <Pantalla>
      <Titulo bajada="Vista del responsable. El junior no ve esta pantalla." acciones={<span className="rounded-md bg-info-soft px-2.5 py-1 text-xs font-semibold text-info">Solo responsable</span>}>Equipo y avisos</Titulo>
      {view.shadow && <Aviso titulo="Los avisos están apagados.">Brain los calcula, pero nadie recibe Telegram. <Link className="underline" href="/dashboard/ads/ajustes/avisos">Ajustes de avisos</Link></Aviso>}
      {portfolio ? (
        <Cifras>
          <Cifra etiqueta="Objetivos pactados" valor={<N n={c.objetivos} />} href="#objetivos" />
          <Cifra etiqueta="Medición confirmada" valor={medicion ? <N n={medicion.cuentas.bien} /> : 'Sin datos'} sinDato={!medicion} href="/dashboard/ads/medicion" />
          <Cifra etiqueta="Revisiones al día" valor={<N n={c.revisiones} />} />
          <Cifra etiqueta="Cuentas sin datos hoy" valor={<N n={c.sinDatos} />} nota="Les falta el día de ayer" href="#tecnico-detalle" />
        </Cifras>
      ) : (
        <Fallo que="las cuentas" href={AQUI} />
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Caja aria-label="Hoy pasará por ti">
          <TituloSeccion>Hoy pasará por ti · {plural(paraTi.length, 'tarea')}</TituloSeccion>
          {paraTi.length ? (
            <ul className="mt-1 divide-y">
              {paraTi.slice(0, 5).map((x) => (
                <Fila key={x.id}>
                  <span className="min-w-0 flex-1"><b>{x.ambito}</b><span className="block text-muted-foreground">{x.titulo}</span></span>
                  {x.nivel === 'responsable'
                    ? <Link className={boton('secundario')} href={x.accountId ? `/dashboard/ads/cuentas/${x.accountId}/tareas` : '/dashboard/ads'}>Responder</Link>
                    : <span className="text-muted-foreground">La prepara el junior</span>}
                </Fila>
              ))}
            </ul>
          ) : <p className="mt-2 text-sm text-muted-foreground">Ninguna tarea abierta necesita tu visto bueno.</p>}
          {paraTi.length > 5 && <Link className="text-sm underline" href="/dashboard/ads">Ver las {paraTi.length} en Mi día</Link>}
          {(peticiones === null || peticiones.length > 0) && <div className="mt-3 text-sm">{abiertas > 0 && <p className="mb-2 font-medium">{plural(abiertas, 'petición', 'peticiones')} del equipo sin contestar</p>}<RequestInbox rows={peticiones} admin /></div>}
        </Caja>
        <Caja aria-label="Lo que se ha hecho hoy">
          <TituloSeccion>Lo que ha hecho el equipo hoy</TituloSeccion>
          {hechas === null ? <div className="mt-3"><Fallo que="lo hecho hoy" href={AQUI} /></div> : hechas.length ? (
            <ul className="mt-1 max-h-72 divide-y overflow-auto">
              {hechas.map((h) => (
                <Fila key={h.id}>
                  <span className="min-w-0 flex-1"><b>{h.cuenta ?? 'Toda la agencia'}</b><Link className="block text-muted-foreground hover:underline" href={`/dashboard/ads/hallazgos/${h.findingId}`}>{h.titulo}</Link></span>
                  <span className="text-right">{responseLabel(h.respuesta)}<span className="block text-muted-foreground">{h.quien ?? 'Sin nombre'} · {h.hora.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })}</span></span>
                </Fila>
              ))}
            </ul>
          ) : (
            <div className="mt-3 rounded-lg border border-dashed border-input px-4 py-5 text-center">
              <p className="font-semibold">0 de {plural(tablero.hacer.length, 'tarea')}</p>
              <p className="text-sm text-muted-foreground">Aquí verás cada tarea contestada, por quién y a qué hora.</p>
            </div>
          )}
          {masViejo > 0 && <p className="mt-3 text-sm text-muted-foreground">Lo más urgente lleva hasta {plural(masViejo, 'día')} abierto. La meta está por decidir.</p>}
        </Caja>
      </div>

      <section aria-label="Calidad de los avisos" className="space-y-3">
        <TituloSeccion nota={`Un aviso que nadie contesta es ruido.${mudos ? ` ${mudos === 1 ? 'Uno no ha' : `${mudos} no han`} tenido ni una respuesta.` : ''}`}>Calidad de los avisos · últimos 90 días</TituloSeccion>
        {!utiles ? <Fallo que="la calidad de los avisos" href={AQUI} /> : tabla.length ? (
          <Tabla etiqueta="Calidad de los avisos" columnas={[{ texto: 'Aviso' }, { texto: 'Sin respuesta' }, { texto: 'Qué hace Brain con él' }, { texto: 'Acción' }]}>
            {tabla.map((f) => (
              <tr key={f.kind}>
                <th scope="row" className="font-semibold">{f.aviso}</th>
                <td className={f.sinRespuesta === f.total ? 'text-destructive tabular-nums' : 'tabular-nums'}>{f.sinRespuesta} de {f.total}</td>
                <td>{f.destino}</td>
                <td>{f.propuesta ? <a className={boton('principal')} href="#utiles">Decidir</a> : f.aplicado ? <span className="text-success">Aplicado</span> : <span className="text-muted-foreground">Nada pendiente</span>}</td>
              </tr>
            ))}
          </Tabla>
        ) : <p className="text-sm text-muted-foreground">Ningún aviso en los últimos 90 días.</p>}
        {utiles && (
          <p className="text-sm text-muted-foreground">
            {falsas.length ? <>Falsas alarmas, entre lo contestado: {falsas.map((f) => `${f.aviso.toLowerCase()}, ${f.ruido} de ${f.de}`).join(' · ')}.</> : 'Falsas alarmas por tipo de aviso: sin datos. Se miden al contestar cada tarea.'}
          </p>
        )}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Caja id="objetivos" aria-label="Objetivos: por dónde empezar" className="scroll-mt-24">
          <TituloSeccion nota={`Por gasto de los últimos 30 días.${o.cubren !== null ? ` Con los dos primeros queda cubierto el ${o.cubren} % del gasto.` : ''}`}>Objetivos: por dónde empezar</TituloSeccion>
          {o.clientes.length ? (
            <ul className="mt-1 divide-y">
              {o.clientes.slice(0, 5).map((x) => (
                <Fila key={x.clave}>
                  <Link className="min-w-0 flex-1 hover:underline" href={`/dashboard/ads/cuentas/${x.accountId}/objetivo`}><b>{x.nombre}</b>{x.cuentas > 1 && ` · un objetivo para sus ${x.cuentas} cuentas`}</Link>
                  <b className="tabular-nums">{money(x.gasto, o.moneda)}</b>
                </Fila>
              ))}
            </ul>
          ) : <p className="mt-2 text-sm text-muted-foreground">{filas.length ? 'Todas las cuentas con gasto tienen su objetivo pactado.' : 'Sin datos.'}</p>}
          {o.otraMoneda > 0 && <p className="mt-2 text-sm text-muted-foreground">{plural(o.otraMoneda, 'cuenta')} en otra moneda no {o.otraMoneda === 1 ? 'sale' : 'salen'} aquí.</p>}
        </Caja>
        <Caja aria-label="Arreglos pendientes en Brain">
          <TituloSeccion nota="No son de las cuentas: son datos que hoy confunden.">Arreglos pendientes en Brain</TituloSeccion>
          {arreglos.length ? (
            <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm">{arreglos.map((a) => <li key={a.texto}>{a.texto} <a className="underline" href={a.href}>{a.enlace}</a></li>)}</ol>
          ) : <p className="mt-2 text-sm text-muted-foreground">Nada pendiente.</p>}
        </Caja>
      </div>

      <Fold id="supervision" title="Por supervisar" summary={portfolio ? plural(porMirar.length, 'asunto') : 'Sin datos'}>
        {porMirar.length ? (
          <ul className="divide-y">
            {porMirar.map((e) => (
              <Fila key={e.findingId ?? e.accountId}>
                <span className="min-w-0 flex-1"><b>{e.account}</b> · {e.title}<span className="block text-muted-foreground">{MOTIVO[e.kind]}</span></span>
                <Link className="underline" href={e.findingId ? `/dashboard/ads/hallazgos/${e.findingId}` : `/dashboard/ads/cuentas/${e.accountId}/revision`}>{e.findingId ? 'Abrir' : 'Revisar cuenta'}</Link>
              </Fila>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{portfolio ? 'Nada por supervisar.' : 'No se pudo comprobar la cartera.'}</p>}
      </Fold>
      <Fold id="utiles" title="Avisos útiles y propuestas de umbral" summary={utiles ? `${utiles.totals.useful} de ${utiles.totals.decided} contestados sirvieron` : 'Sin datos'} initiallyOpen={tabla.some((f) => f.propuesta)}>
        {utiles ? <UsefulnessView view={utiles} isAdmin /> : <Fallo que="los avisos útiles" href={AQUI} />}
      </Fold>
      <Fold id="tecnico-detalle" title="Descargas y conexión con Google" summary={view.technical.length ? `${plural(view.technical.length, 'descarga')} sin funcionar` : 'Todo funciona'}>
        <div className="space-y-4"><TecnicoView coverage={view.coverage} technical={view.technical} ctx={{ canEdit: true, proposed: [], mio: false }} /></div>
      </Fold>
      {semana}
      <Fold id="ia" title="Preguntas a la IA" summary={ia ? `${plural(ia.month.total, 'pregunta')} este mes` : 'Sin datos'}><UsoIA expert={ia} /></Fold>
      {agencia?.profitability && <Fold id="rentabilidad" title="Horas y rentabilidad por cuenta" summary="Cuota del contrato frente a las horas del mes"><Rentabilidad filas={agencia.profitability} /></Fold>}
    </Pantalla>
  );
}
