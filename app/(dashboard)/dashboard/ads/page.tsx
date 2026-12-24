import Link from 'next/link';
import { redirect } from 'next/navigation';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { avisoSinAyer, cuentasSinPonerAlDia } from '@/lib/ads/hoy-cartera';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { rangosDe, recuentoAno } from '@/lib/ads/ano-pasado';
import { haceUnAno } from '@/lib/ads/ano-pasado-datos';
import { bajadaCartera } from '@/lib/ads/cartera-aviso';
import { hoyDeCartera } from '@/lib/ads/cuenta-v2-datos';
import { diaCorto, textoHoyCartera } from '@/lib/ads/dias-frescos';
import { zonedParts } from '@/lib/ads/rules';
import { carteraPeriod, carteraPeriodOf } from '@/lib/ads/cartera-periodo';
import { direccionesDe, respondidosHoy } from '@/lib/ads/tarea-contexto';
import { day, fullDay, plural } from '@/lib/ads/format';
import { hechasDe, type Tarea } from '@/lib/ads/tareas-v2';
import { destinationHref, resolveLegacy } from './_navigation/destinations';
import { AccountIdCopy } from './account-id-copy';
import { abrirDe } from './_mi-dia/abrir';
import { cargaDecisiones, DecisionesPlegadas, hayDecisiones } from './_mi-dia/decisiones';
import { AvisoBajadaDia } from './cuentas/_lista/aviso-bajada';
import { InfoTip } from './info-tip';
import { AbreAncla, TareaAviso, TareaRespuestas } from './_ui/tarea-respuestas';
import { TareaVista } from './_ui/tarea';
import { Aviso, boton, Caja, ChipConfianza, Pantalla, Titulo, TituloSeccion, Vacio } from './_ui/v2';

export const dynamic = 'force-dynamic';

/** PROVISIONAL (§11.3, lo decide Enric): tareas a la vista; las demás, en un plegado con su número. */
const A_LA_VISTA = 7;
type Consulta = Partial<Record<'mio' | 'vista' | 'detalle' | 'pa' | 'pv', string>>;

const aislada = <T,>(que: string, p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    console.error(`[ads] Mi día: ${que}`, e instanceof Error ? e.message : e);
    return null;
  });

// Google Ads v2 · Mi día (ESPECIFICACION 5.1). Una lista de tareas ordenada, la primera abierta. Todo sale de `cargaTablero`,
// lo mismo que cuenta el menú. Sin llamadas a Google. Lo que tenía la pantalla anterior va plegado al final.
export default async function MiDiaPage({ searchParams }: { searchParams?: Promise<Consulta> }) {
  const user = await requirePagePermission('view');
  const sp = (await searchParams) ?? {};
  const [isAdmin, canEdit] = await Promise.all([checkPermission('admin').then((r) => r.ok), checkPermission('edit').then((r) => r.ok)]);
  // Enlaces antiguos `?vista=`: a su pantalla. «Técnico» es de administración; a los demás les deja en Mi día, como antes.
  if (sp.vista) {
    const search = `?${new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === 'string'))}`;
    const r = resolveLegacy({ pathname: '/dashboard/ads', search });
    if (r.status === 'mapped' && r.target.id !== 'dia' && (r.target.id !== 'equipo' || isAdmin)) redirect(destinationHref(r.target, r.context));
  }
  const mio = sp.mio === '1';
  const carga = await cargaTablero(user.tenantId, mio ? user.id : undefined);
  const { full, view, mine, tablero } = carga;
  const { coverage, accounts } = full;
  const now = new Date();
  const cabecera = (bajada: string, derecha?: React.ReactNode, hoy?: string | null) => (
    <Titulo contexto={<><span className="font-semibold text-brand">{hoy ? diaCorto(zonedParts(now, 'Europe/Madrid').date) : fullDay(now)}</span>{hoy && ` · ${hoy}`}</>} bajada={bajada} acciones={derecha}>Mi día</Titulo>
  );

  const opciones = { isAdmin, canEdit, mio, pa: sp.pa, pv: sp.pv };
  const { hacer, duda, espera } = tablero;
  const hayTareas = tablero.hacer.length + tablero.duda.length + tablero.espera.length > 0;
  // Con la descarga apagada, lo que ya había por hacer sigue por hacer: se enseña con aviso. Solo sin tareas sale el vacío.
  if (!coverage.configured || !accounts.length || (!coverage.syncEnabled && !hayTareas)) {
    const [titulo, texto, href, cta] = !coverage.configured
      ? ['Google Ads aún no está conectado', 'Cuando se conecte, aquí saldrán las tareas de cada cuenta.', '/dashboard/ads/ajustes/conexion', 'Conectar con Google']
      : !coverage.syncEnabled
        ? ['La descarga está apagada', 'Mientras esté apagada, Brain no comprueba ninguna cuenta.', '/dashboard/ads/ajustes', 'Activar la descarga']
        : ['Aún no hay cuentas', 'La primera descarga tarda unos minutos.', '/dashboard/ads/ajustes/conexion', 'Revisar la conexión'];
    // Lo que espera a una persona no depende de la descarga: una petición de ayuda o una tarea por aprobar se ve igual.
    const d = await cargaDecisiones(user, carga, opciones);
    const pedidas = isAdmin ? [] : (d.requests ?? []).filter((r) => !r.closed);
    return (
      <Pantalla>
        {cabecera('Aquí verás qué hacer hoy, por orden.')}
        <Vacio titulo={titulo} accion={isAdmin ? <Link href={href} className={boton('principal')}>{cta}</Link> : undefined}>
          {texto} {!isAdmin && 'Lo hace tu responsable.'}
        </Vacio>
        {pedidas.length > 0 && (
          <Caja id="esperando" className="scroll-mt-24">
            <TituloSeccion>Esperando respuesta · {pedidas.length}</TituloSeccion>
            <ul className="mt-2 divide-y text-sm">{pedidas.map((r) => <Pedida key={r.id} r={r} />)}</ul>
          </Caja>
        )}
        {hayDecisiones(d) && <DecisionesPlegadas d={d} c={carga} o={opciones} />}
      </Pantalla>
    );
  }

  const sinAyer = coverage.syncEnabled ? avisoSinAyer(full.freshness, now) : null;
  // El atraso se dice una sola vez, arriba: hasta qué día hay datos, cuántas cuentas se han comprobado y cuáles faltan.
  const comprobadas = coverage.checked < coverage.total && hacer.length > 0 ? `${coverage.checked} de ${plural(coverage.total, 'cuenta')}` : null;
  const faltan = cuentasSinPonerAlDia(accounts, coverage.accounts, coverage.syncEnabled ? full.freshness.completeUntil : null);
  const primera = hacer[0];
  const seguidas = accounts.filter((a) => a.tracked);
  const lecturas = new Map(coverage.accounts.map((c) => [c.accountId, c.sources.find((s) => s.source === 'latido')]));
  const [respondidos, cifras, decisiones, direcciones, hoy] = await Promise.all([
    aislada('progreso', respondidosHoy(user.tenantId, mio ? user.id : undefined)),
    aislada('cifras de 30 días', carteraPeriod(user.tenantId, carteraPeriodOf({ p: '30' }, now), seguidas.map((a) => ({ id: a.id, currency: a.currency, timeZone: a.timeZone })), now)),
    cargaDecisiones(user, carga, opciones),
    aislada('dirección de la página', direccionesDe(user.tenantId, primera?.avisoIds ?? [])),
    // Una lectura atrasada no entra: la línea dice una sola hora para todas.
    aislada('hoy en la cartera', hoyDeCartera(user.tenantId, seguidas.map((a) => {
      const l = lecturas.get(a.id);
      return { id: a.id, currency: a.currency, accountType: a.accountType, timeZone: a.timeZone, lecturaAt: l?.health === 'sana' ? l.lastOkAt : null };
    }), now))
  ]);
  const bajada = cifras ? bajadaCartera(Object.values(cifras.periods)) : null;
  const ano = bajada && cifras ? await aislada('hace un año', haceUnAno(user.tenantId, rangosDe(cifras.periods, bajada.ids)).then((m) => recuentoAno(bajada.ids, m))) : null;
  const minutos = hacer.reduce((s, t) => s + t.minutos, 0);
  const pedidas = (decisiones.requests ?? []).filter((r) => !r.closed);
  const pedida = (t: Tarea) => pedidas.some((r) => r.kind === 'hallazgo' && t.avisoIds.includes(r.source));
  const cuenta = primera?.accountId ? accounts.find((a) => a.id === primera.accountId) : undefined;
  const abrir = primera ? abrirDe(primera, direcciones ?? {}, cuenta?.customerId) : null;
  const hechas = respondidos && hechasDe(respondidos, accounts, hacer);
  const total = (hechas ?? 0) + hacer.length;
  const avisos = new Map([...view.waiting, ...view.following].map((f) => [f.id, f]));

  return (
    <Pantalla>
      <AbreAncla />
      {cabecera(
        hacer.length ? `${plural(hacer.length, 'tarea')}, ${hacer.length === 1 ? 'por la que empezar.' : 'por orden: antes la medición y lo que está parado, al final los ahorros pequeños.'}` : 'Ninguna tarea pendiente ahora mismo.',
        <div className="flex flex-wrap items-end gap-4">
          <Link href={mio ? '/dashboard/ads' : '/dashboard/ads?mio=1'} className={boton(mio ? 'secundario' : 'borde')}>{mio ? 'Ver las de todos' : 'Solo lo mío'}</Link>
          {hechas !== null && total > 0 && (
            <div className="w-72 max-w-full text-sm whitespace-nowrap">
              <p className="flex justify-between gap-3">
                <span className="text-muted-foreground">{mio ? 'Tu progreso de hoy' : 'Progreso de hoy'}</span>
                <span><strong className="tabular-nums">{hechas} de {total}</strong>{minutos > 0 && <span className="text-muted-foreground"> · unos {minutos} min</span>}</span>
              </p>
              <progress value={hechas} max={total} aria-label="Tareas respondidas hoy" className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full accent-brand" />
            </div>
          )}
        </div>,
        hoy && textoHoyCartera(hoy, seguidas.map((a) => a.currency))
      )}

      {coverage.mode === 'sim' && <Aviso titulo="SIMULADO.">Cuentas y cifras inventadas; no generan avisos.</Aviso>}
      {!coverage.syncEnabled && <Aviso titulo="La descarga está apagada.">Brain no comprueba nada nuevo: estas tareas son de la última comprobación. {isAdmin ? <Link href="/dashboard/ads/ajustes" className="font-medium text-brand underline underline-offset-2">Activar la descarga</Link> : 'La activa tu responsable.'}</Aviso>}
      {(sinAyer || comprobadas) && (
        <Aviso titulo={sinAyer?.titulo ?? `Hoy Brain ha comprobado ${comprobadas}.`}>
          {sinAyer?.texto}{sinAyer && comprobadas && ` Brain ha comprobado ${comprobadas}.`}{comprobadas && ' De las demás no sabe si están bien.'}
          {faltan.length > 0 && (
            <details className="mt-1">
              <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-brand underline underline-offset-2">Ver cuáles</summary>
              <ul className="space-y-1">
                {faltan.map((c) => <li key={c.id}><Link href={`/dashboard/ads/cuentas/${c.id}`} className="font-medium underline underline-offset-2">{c.nombre}</Link> <span className="text-muted-foreground">· {c.motivo}</span></li>)}
              </ul>
            </details>
          )}
        </Aviso>
      )}
      {mine && (
        <p role="status" className="text-sm text-muted-foreground">
          <strong className="text-foreground">Solo lo tuyo{mine.name ? ` (${mine.name})` : ''}.</strong>{' '}
          {mine.target ? 'Las tareas cuyo aviso te toca.' : 'Tu usuario no tiene ficha de equipo, así que no te toca ningún aviso. Pídela en Operaciones → Equipo.'}
        </p>
      )}
      {bajada && <AvisoBajadaDia bajada={bajada} ano={ano} />}

      <TareaAviso />

      {hacer.length > 0 ? (
        <section aria-label="Tareas de hoy" className="space-y-3">
          <div className="flex items-center gap-1">
            <TituloSeccion>Empieza por aquí</TituloSeccion>
            <InfoTip label="Qué significa cada etiqueta">
              <span className="block"><ChipConfianza valor="confirmado" /> Brain lo ha comprobado con datos</span>
              <span className="mt-1.5 block"><ChipConfianza valor="probable" /> hay indicios, falta una prueba</span>
              <span className="mt-1.5 block"><ChipConfianza valor="por_comprobar" /> míralo tú antes de tocar nada</span>
            </InfoTip>
          </div>
          <TareaVista
            t={primera}
            modo="foco"
            numero={1}
            acciones={
              <div className="space-y-2">
                {canEdit ? (
                  <TareaRespuestas key={primera.id} t={primera} abrir={abrir} esAdmin={isAdmin} conAyuda={!pedida(primera)} />
                ) : (
                  <p className="text-sm text-muted-foreground">Solo puedes mirar: responder necesita permiso de edición.</p>
                )}
                {pedida(primera) && <p className="text-sm text-info">Ya has pedido ayuda con esta tarea. La tiene tu responsable.</p>}
                {abrir?.comprobar && <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">En Google Ads, comprueba que estás en la cuenta <AccountIdCopy label={abrir.comprobar} /></p>}
              </div>
            }
          />
          {hacer.slice(1, A_LA_VISTA).map((t, i) => <TareaVista key={t.id} t={t} modo="fila" esResponsable={isAdmin} numero={i + 2} />)}
          {hacer.length > A_LA_VISTA && (
            <details className="group">
              <summary className={boton('borde')}>Ver las otras {hacer.length - A_LA_VISTA} tareas</summary>
              <div className="mt-3 space-y-3">{hacer.slice(A_LA_VISTA).map((t, i) => <TareaVista key={t.id} t={t} modo="fila" esResponsable={isAdmin} numero={i + 1 + A_LA_VISTA} />)}</div>
            </details>
          )}
        </section>
      ) : (
        <Vacio titulo={mio ? 'No tienes tareas ahora' : 'No hay tareas ahora'} accion={<Link href="/dashboard/ads/cuentas" className={boton('secundario')}>Ver las cuentas</Link>}>
          {view.evaluatedAt ? `Brain ha comprobado ${coverage.checked} de ${plural(coverage.total, 'cuenta')}.` : 'Brain aún no ha revisado las cuentas: lo hace solo tras cada descarga.'}
          {duda.length > 0 && ' Quedan avisos en duda, justo debajo.'}
        </Vacio>
      )}

      {duda.length > 0 && (
        <Caja tono="duda">
          <TituloSeccion nota="No cuentan como tareas hasta que alguien las compruebe. Si son falsas alarmas, Brain aprende.">En duda: Brain no está seguro</TituloSeccion>
          <div className="mt-2 divide-y">{duda.slice(0, A_LA_VISTA).map((t) => <TareaVista key={t.id} t={t} modo="duda" />)}</div>
          {duda.length > A_LA_VISTA && (
            <details className="mt-2">
              <summary className={boton('borde')}>Ver los otros {duda.length - A_LA_VISTA}</summary>
              <div className="divide-y">{duda.slice(A_LA_VISTA).map((t) => <TareaVista key={t.id} t={t} modo="duda" />)}</div>
            </details>
          )}
        </Caja>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Caja id="esperando" className="scroll-mt-24">
          <TituloSeccion>Esperando respuesta · {espera.length + (isAdmin ? 0 : pedidas.length)}</TituloSeccion>
          {espera.length + (isAdmin ? 0 : pedidas.length) === 0 ? (
            <p className="mt-1.5 text-sm text-muted-foreground">Aquí verás lo que has preguntado al cliente o a tu responsable, con quién lo tiene y desde cuándo.</p>
          ) : (
            <ul className="mt-2 max-h-96 divide-y overflow-y-auto text-sm">
              {!isAdmin && pedidas.map((r) => <Pedida key={r.id} r={r} />)}
              {espera.map((t) => {
                const f = t.avisoIds.map((id) => avisos.get(id)).find(Boolean);
                const u = f?.responses[f.responses.length - 1];
                return (
                  <li key={t.id} className="py-2.5">
                    <Link href={`/dashboard/ads/hallazgos/${t.avisoIds[0]}`} className="font-medium hover:underline">{t.titulo}</Link>
                    <p className="text-muted-foreground">{[t.ambito, u?.label, u && `desde el ${day(u.at)}`, u?.user, f?.silencedUntil && `vuelve el ${day(f.silencedUntil)}`].filter(Boolean).join(' · ')}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </Caja>
        <Caja>
          <TituloSeccion>¿Has terminado?</TituloSeccion>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Practica 10 minutos con un caso inventado, sin riesgo.{' '}
            <Link href="/dashboard/ads/practicar" className="font-medium text-brand underline underline-offset-2">Abrir un caso</Link>
          </p>
        </Caja>
      </div>

      <DecisionesPlegadas d={decisiones} c={carga} o={opciones} />
    </Pantalla>
  );
}

function Pedida({ r }: { r: NonNullable<Awaited<ReturnType<typeof cargaDecisiones>>['requests']>[number] }) {
  return (
    <li className="py-2.5">
      <Link href={r.kind === 'hallazgo' ? `/dashboard/ads/hallazgos/${r.source}` : `/dashboard/ads/cuentas/${r.account}`} className="font-medium hover:underline">{r.title}</Link>
      <p className="text-muted-foreground">{r.name} · lo tiene tu responsable · desde el {day(r.created)}</p>
    </li>
  );
}
