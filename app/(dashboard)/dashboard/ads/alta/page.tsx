import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { requirePagePermission } from '@/lib/auth/permissions';
import { altaDatos } from '@/lib/ads/alta-datos';
import { avanceDescarga } from '@/lib/ads/avance-descarga';
import { PASO3, pasosAlta, type Paso as PasoN } from '@/lib/ads/alta-v2';
import { plural } from '@/lib/ads/format';
import { AltaView } from '../ajustes/cuentas/alta-view';
import { Fold } from '../fold';
import { ViewSelect } from '../_ui/view-select';
import { Caja, Pantalla, Titulo, Vacio, boton } from '../_ui/v2';
import { ElegirCliente, ElegirTipo, Seguir } from './formularios';

export const dynamic = 'force-dynamic';

function Paso({ p, toca, titulo, texto, lado, children }: { p: PasoN; toca: boolean; titulo: string; texto?: ReactNode; lado?: ReactNode; children?: ReactNode }) {
  return (
    <li>
      <Caja tono={toca ? 'foco' : 'normal'} aria-current={toca ? 'step' : undefined} className="flex gap-3.5 p-4">
        <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold', p.hecho ? 'bg-success-soft text-success' : toca ? 'bg-brand text-brand-foreground' : 'bg-secondary')}>
          {p.hecho ? <><span aria-hidden>✓</span><span className="sr-only">Hecho</span></> : p.n}
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><h2 className="font-semibold">{titulo}</h2>{texto && <div className="text-sm text-muted-foreground">{texto}</div>}</div>
            {lado}
          </div>
          {children}
        </div>
      </Caja>
    </li>
  );
}
const Cambiar = ({ children }: { children: ReactNode }) => <details><summary className="cursor-pointer text-sm underline">Cambiar</summary><div className="mt-3">{children}</div></details>;

// Google Ads v2 · Añadir una cuenta (Alta.dc.html). Solo administración: el guard va antes que cualquier lectura. La tabla de
// antes (alta en bloque) sigue entera, plegada al final. Nada escribe en Google Ads.
export default async function AltaPage({ searchParams }: { searchParams?: Promise<{ cuenta?: string | string[]; ver?: string | string[] }> }) {
  const user = await requirePagePermission('admin');
  const sp = (await searchParams) ?? {};
  const d = await altaDatos(user.tenantId, typeof sp.cuenta === 'string' ? sp.cuenta : null);
  const todas = sp.ver === 'todas';
  const pendientes = d.vista.rows.filter((r) => r.incomplete);
  const e = d.elegida;
  const base = e ? `/dashboard/ads/cuentas/${e.fila.accountId}` : '';
  const a = e ? pasosAlta(e.estado) : null;
  const paso3 = PASO3[e?.estado.tipo ?? 'sin_tipo'];
  const avance = e?.fila.tracked ? await avanceDescarga(user.tenantId, e.fila.accountId).catch((x) => {
    console.error('[ads] alta · avance de la descarga:', x instanceof Error ? x.message : x);
    return null;
  }) : null;
  const verAvance = avance && !avance.terminado ? <Link className="text-sm underline" href={base}>Ver el avance</Link> : null;
  const clientes = d.vista.clients.map((c) => ({ id: c.id, name: c.name })).sort((x, y) => x.name.localeCompare(y.name, 'es'));
  const propuesto = e?.fila.proposal.clientId ? { id: e.fila.proposal.clientId, motivo: e.fila.proposal.reason } : null;
  return (
    <Pantalla>
      <Titulo
        contexto={e ? [e.fila.name, e.fila.customerIdLabel, a!.toca === null ? 'alta completa' : 'alta sin terminar'].join(' · ') : undefined}
        bajada="Seis pasos, en este orden. Sin los tres primeros, Brain puede dar avisos equivocados."
        acciones={a && (
          <div className="w-48 text-sm">
            <p className="flex justify-between"><span className="text-muted-foreground">Progreso</span><b>{a.hechos} de 6</b></p>
            <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full bg-brand" style={{ width: `${(a.hechos / 6) * 100}%` }} /></div>
          </div>
        )}
      >
        Añadir una cuenta
      </Titulo>
      {d.vista.rows.length > 0 && (
        <ViewSelect label="Cuenta" value={e?.fila.accountId ?? ''} options={[...(e ? [] : [{ value: '', label: 'Elige una cuenta', href: '/dashboard/ads/alta' }]), ...d.vista.rows.map((r) => ({ value: r.accountId, label: r.name, href: `/dashboard/ads/alta?cuenta=${r.accountId}` }))]} />
      )}

      {!e || !a ? (
        d.vista.rows.length
          ? <Vacio titulo="Ninguna cuenta espera el alta">Todas tienen cliente y tipo. Elige una arriba para repasar sus seis pasos.</Vacio>
          : <Vacio titulo="Aún no hay cuentas" accion={<Link className={boton('principal')} href="/dashboard/ads/ajustes/conexion">Conexión con Google</Link>}>Las cuentas llegan solas desde Google cuando la conexión funciona.</Vacio>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <ol key={e.fila.accountId} className="space-y-3">
            <Paso p={a.pasos[0]} toca={a.toca === 1} titulo="¿De qué cliente es?" texto={e.estado.clientId ? <span className="text-success">{e.cliente ?? 'Vinculada'}</span> : undefined}>
              {e.estado.clientId
                ? <Cambiar><ElegirCliente key={e.estado.clientId} accountId={e.fila.accountId} clientes={clientes} actual={e.estado.clientId} propuesto={null} /></Cambiar>
                : e.fila.simulated ? <p className="text-sm text-muted-foreground">Es una cuenta simulada: no se vincula a un cliente real.</p>
                  : <ElegirCliente accountId={e.fila.accountId} clientes={clientes} actual={null} propuesto={propuesto} />}
            </Paso>
            <Paso p={a.pasos[1]} toca={a.toca === 2} titulo="¿Qué quiere conseguir con los anuncios?" texto={e.estado.tipo ? <span className="text-success">{e.estado.tipo === 'tienda' ? 'Vender en su tienda online' : 'Que le contacten'}</span> : 'De esto dependen las palabras que verás y los avisos que tienen sentido.'}>
              {e.estado.tipo ? <Cambiar><ElegirTipo key={e.estado.tipo} accountId={e.fila.accountId} actual={e.estado.tipo} /></Cambiar> : <ElegirTipo accountId={e.fila.accountId} actual={null} />}
            </Paso>
            <Paso p={a.pasos[2]} toca={a.toca === 3} titulo={paso3.titulo} texto={e.estado.mideBien === false ? <span className="text-destructive">Ahora no se cuenta bien. {e.medicion}</span> : e.estado.mideBien ? <span className="text-success">Se cuenta bien</span> : paso3.texto}>
              {!e.fila.tracked
                ? <><p className="text-sm">Brain todavía no descarga los datos de esta cuenta, así que no puede comprobarlo.</p><Seguir accountId={e.fila.accountId} /></>
                : <span className="flex flex-wrap items-center gap-3">{!e.estado.mideBien && <Link className={boton('secundario')} href={`${base}/integraciones`}>Comprobarlo</Link>}{verAvance}</span>}
            </Paso>
            <Paso p={a.pasos[3]} toca={a.toca === 4} titulo="Objetivo rápido" lado={<span className="text-sm text-info">Solo responsable</span>} texto={e.estado.objetivo === 'acordado' ? <span className="text-success">Pactado</span> : <>Tres preguntas al cliente para saber cuánto puede costar {e.estado.tipo === 'tienda' ? 'cada venta' : e.estado.tipo === 'contactos' ? 'cada contacto' : 'cada resultado'}. {e.estado.tipo && <Link className="underline" href={`${base}/objetivo`}>Ver cómo es</Link>}</>} />
            <Paso p={a.pasos[4]} toca={a.toca === 5} titulo="Reglas del cliente" texto="Lo que no se toca sin preguntar: zonas, servicios que no ofrece y campañas intocables.">
              {e.reglas.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{e.reglas.map((r) => <li key={r} className="whitespace-pre-line">{r}</li>)}</ul>}
              <p className="text-sm">Se guardan con el acuerdo del cliente. <Link className="underline" href={`${base}/objetivo#completo`}>{e.reglas.length ? 'Cambiarlas' : 'Escribirlas'} en el acuerdo completo</Link></p>
            </Paso>
            <Paso p={a.pasos[5]} toca={a.toca === 6} titulo="Primera revisión completa" texto={e.estado.revisada ? <span className="text-success">Hecha. <Link className="underline" href={`${base}/revision`}>Verla</Link></span> : e.fila.tracked ? 'La hace Brain sola. Cuando termine, verás el resultado en Revisión quincenal.' : 'La hace Brain sola en cuanto descargue los datos de la cuenta (paso 3).'}>{verAvance}</Paso>
          </ol>
          <aside className="space-y-4">
            <Caja className="p-4 text-sm"><h2 className="font-semibold">Por qué este orden</h2><p className="mt-1 text-muted-foreground">Si nadie dice que una cuenta es una tienda, Brain puede avisar de que «ya no tiene formulario». Con el paso 2 eso no ocurre.</p></Caja>
            <Caja tono="duda" className="p-4 text-sm">
              <h2 className="font-semibold">Cuentas esperando alta · {d.esperando.length}</h2>
              {d.esperando.length ? (
                <ul className="mt-1 max-h-72 space-y-1.5 overflow-auto">
                  {d.esperando.map((x) => <li key={x.id}><Link className="underline" aria-current={x.id === e.fila.accountId ? 'true' : undefined} href={`/dashboard/ads/alta?cuenta=${x.id}`}>{x.nombre}</Link> <span className="text-muted-foreground">· {x.empezada ? 'en curso' : 'sin empezar'}</span></li>)}
                </ul>
              ) : <p className="text-muted-foreground">Ninguna.</p>}
            </Caja>
          </aside>
        </div>
      )}

      {d.vista.rows.length > 0 && (
        <Fold id="varias" title="Completar varias cuentas a la vez" summary={`${plural(pendientes.length, 'ficha')} por completar: cliente, gestor, código postal y coste máximo`} initiallyOpen={todas}>
          <p className="mb-3 text-sm">
            {todas ? <Link className="underline" href="/dashboard/ads/alta#varias">Ver solo las que faltan</Link> : <Link className="underline" href="/dashboard/ads/alta?ver=todas#varias">Ver todas ({d.vista.rows.length})</Link>}
          </p>
          <AltaView key={todas ? 'todas' : 'pendientes'} view={d.vista} rows={todas ? d.vista.rows : pendientes} showingAll={todas} />
        </Fold>
      )}
    </Pantalla>
  );
}
