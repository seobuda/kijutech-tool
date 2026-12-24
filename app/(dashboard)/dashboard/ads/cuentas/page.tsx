import { Suspense } from 'react';
import Link from 'next/link';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { rangosDe, recuentoAno } from '@/lib/ads/ano-pasado';
import { haceUnAno } from '@/lib/ads/ano-pasado-datos';
import { avanceDescarga } from '@/lib/ads/avance-descarga';
import { bajadaCartera, cambioConversiones } from '@/lib/ads/cartera-aviso';
import type { CarteraMaturity } from '@/lib/ads/cartera-maturity';
import { carteraPeriod, carteraPeriodOf } from '@/lib/ads/cartera-periodo';
import type { CarteraAccountPeriod } from '@/lib/ads/cartera-rules';
import { agrupaCuentas, filasCuentas, filtraCuentas, VER, verDe, type VerCuentas } from '@/lib/ads/cuentas-vista';
import { dayRange, money, num, plural } from '@/lib/ads/format';
import { matureComparisonLabel, maturePeriodLabel } from '@/lib/ads/period-labels';
import { hasPeriod, periodQuery, withPeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
import { hrefTarea } from '@/lib/ads/tarea-respuesta';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { Fold } from '../fold';
import { Aviso, boton, Cifra, Cifras, Fallo, Pantalla, Titulo, TituloSeccion, Vacio } from '../_ui/v2';
import { AvisoBajada } from './_lista/aviso-bajada';
import { TablaCuentas, type Fila } from './_lista/tabla-cuentas';
import { VistaCompleta } from './_lista/vista-completa';

export const dynamic = 'force-dynamic';

const RUTA = '/dashboard/ads/cuentas';
/** Filas a la vista por cliente; el resto, en «Ver los otros N». */
const POR_GRUPO = 4;
type Consulta = RawPeriodQuery & Partial<Record<'ver' | 'buscar' | 'q' | 'f' | 'n' | 'o' | 'd', string>>;
type Periodos = Record<string, CarteraAccountPeriod> | null;

/** El periodo sale de las cuentas, no de la fecha de la agencia: si no comparten uno, se dice. */
function rotulos(m: CarteraMaturity | undefined): { label: string; comparison: string | null; rango: string } {
  const comun = m?.commonEffective;
  const primera = comun ? [...m!.accounts.values()][0] : undefined;
  if (comun && primera) return { label: maturePeriodLabel(primera), comparison: matureComparisonLabel(primera) ?? 'sin comparar', rango: dayRange(comun.from, comun.to) };
  if (m?.status === 'pending') return { label: 'sin días maduros todavía', comparison: null, rango: 'Sin días maduros' };
  return { label: 'cada cuenta con sus fechas, sin los 2 últimos días', comparison: null, rango: 'Fechas por cuenta' };
}

// Google Ads v2 · Todas las cuentas (ESPECIFICACION 5.4). El estado sale de las tareas abiertas, nunca del objetivo
// provisional. Cifras maduras con las mismas consultas agrupadas que la Cartera. Sin llamadas a Google.
export default async function CuentasPage({ searchParams }: { searchParams?: Promise<Consulta> }) {
  const user = await requirePagePermission('view');
  const sp = (await searchParams) ?? {};
  const now = new Date();
  const [{ full, portfolio, tablero }, isAdmin] = await Promise.all([cargaTablero(user.tenantId), checkPermission('admin').then((r) => r.ok)]);
  const { coverage } = full;
  if (!portfolio || !portfolio.rows.length) {
    return (
      <Pantalla>
        <Titulo>Todas las cuentas</Titulo>
        {!portfolio ? (
          <Fallo que="las cuentas" href={RUTA} />
        ) : (
          <Vacio titulo="Aún no hay cuentas" accion={isAdmin ? <Link href="/dashboard/ads/ajustes/conexion" className={boton('principal')}>{coverage.configured ? 'Revisar la conexión' : 'Conectar con Google'}</Link> : <Link href="/dashboard/ads" className={boton('secundario')}>Volver a Mi día</Link>}>
            {coverage.configured ? 'Cuando la descarga traiga las cuentas, saldrán aquí.' : 'Google Ads aún no está conectado.'} {!isAdmin && 'Lo hace un administrador.'}
          </Vacio>
        )}
      </Pantalla>
    );
  }

  const { rows } = portfolio;
  const pq = periodQuery(sp, 30);
  const period = carteraPeriodOf(pq, now);
  const figures = await carteraPeriod(user.tenantId, period, rows.map((r) => ({ id: r.accountId, currency: r.currency, timeZone: r.timeZone })), now).catch((e) => {
    console.error('[ads] cuentas · cifras del periodo:', e instanceof Error ? e.message : e);
    return null;
  });
  const periodos: Periodos = figures?.periods ?? null;
  const rotulo = rotulos(figures?.maturity);
  const ver = verDe(sp.ver), buscar = (sp.buscar ?? '').slice(0, 80);
  const bajada = figures ? bajadaCartera(Object.values(figures.periods)) : null;
  // El avance se lee cuenta a cuenta: solo se pregunta por las que no tienen todo el periodo.
  const [ano, avances] = await Promise.all([
    bajada && figures ? haceUnAno(user.tenantId, rangosDe(figures.periods, bajada.ids)).then((m) => recuentoAno(bajada.ids, m)).catch((e) => {
      console.error('[ads] cuentas · hace un año:', e instanceof Error ? e.message : e);
      return null;
    }) : null,
    Promise.all(rows.filter((r) => (periodos ? !periodos[r.accountId]?.cur || periodos[r.accountId].gapCur > 0 : !r.lastComplete)).map(async (r) => ({
      id: r.accountId,
      avance: await avanceDescarga(user.tenantId, r.accountId).catch((e) => {
        console.error('[ads] cuentas · avance de la descarga:', e instanceof Error ? e.message : e);
        return null;
      })
    })))
  ]);
  const descargando = new Set(avances.filter((x) => x.avance && !x.avance.terminado && !x.avance.campanasListas).map((x) => x.id));
  const todas = filasCuentas(rows, tablero, new Map(full.accounts.map((a) => [a.id, a.accountType])), descargando);
  const filas = filtraCuentas(todas, ver, buscar);
  const { grupos, otras } = agrupaCuentas(filas);
  const [total, ...masMonedas] = figures?.totals ?? [];
  const pactados = rows.filter((r) => r.goalKind === 'acordado').length;
  const medidas = rows.filter((r) => r.measurement === 'sana').length;
  const enlace = (v: VerCuentas) => {
    const q = new URLSearchParams({ ...(v === 'cliente' ? {} : { ver: v }), ...(buscar ? { buscar } : {}) }).toString();
    return withPeriod(`${RUTA}${q ? `?${q}` : ''}`, hasPeriod(sp) ? pq : null);
  };

  return (
    <Pantalla>
      <Titulo
        bajada={`${plural(rows.length, 'cuenta')} · ${rotulo.label}`}
        acciones={
          <form action={RUTA} method="get" role="search" className="flex flex-wrap items-end gap-2">
            {ver !== 'cliente' && <input type="hidden" name="ver" value={ver} />}
            {hasPeriod(sp) && Object.entries(pq).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
            <label className="text-sm text-muted-foreground">
              Buscar cuenta
              <input type="search" name="buscar" defaultValue={buscar} maxLength={80} placeholder="Nombre, cliente o número" className="mt-1 block min-h-11 w-60 rounded-lg border border-input bg-background px-3 text-sm text-foreground" />
            </label>
            <button type="submit" className={boton('borde')}>Buscar</button>
          </form>
        }
      >
        Todas las cuentas
      </Titulo>
      {coverage.mode === 'sim' && <Aviso titulo="SIMULADO.">Cuentas y cifras inventadas; no generan avisos.</Aviso>}
      {bajada && <AvisoBajada bajada={bajada} ano={ano} nombres={new Map(rows.map((r) => [r.accountId, r.name]))} />}
      {figures ? (
        <Cifras>
          <Cifra etiqueta="Gasto" valor={total?.cur ? money(total.cur.cost, total.currency) : 'sin datos'} sinDato={!total?.cur} nota={notaTotal(total, masMonedas.map((m) => (m.cur ? money(m.cur.cost, m.currency) : m.currency)))} />
          <Cifra etiqueta="Leads y ventas" valor={total?.cur ? num(total.cur.conversions, 0) : 'sin datos'} sinDato={!total?.cur} nota={notaTotal(total, masMonedas.map((m) => (m.cur ? `${num(m.cur.conversions, 0)} en ${m.currency}` : m.currency)))} />
          <Cifra etiqueta="Objetivos pactados" valor={<>{pactados} <span className="text-base font-medium text-muted-foreground">de {rows.length}</span></>} />
          <Cifra etiqueta="Medición confirmada" valor={<>{medidas} <span className="text-base font-medium text-muted-foreground">de {rows.length}</span></>} href="/dashboard/ads/medicion" />
        </Cifras>
      ) : (
        <Fallo que="las cifras del periodo" href={enlace(ver)} />
      )}

      <div className="space-y-3">
        <nav aria-label="Filtrar las cuentas" className="flex flex-wrap gap-2">
          {VER.map(([k, texto]) => (
            <Link key={k} href={enlace(k)} aria-current={k === ver ? 'true' : undefined} className={boton(k === ver ? 'secundario' : 'borde', 'rounded-full')}>{k === 'todas' ? `Todas · ${rows.length}` : texto}</Link>
          ))}
        </nav>
        <p className="text-sm text-muted-foreground"><strong className="text-foreground">Cómo se decide el estado:</strong> por las tareas abiertas, no por colores frente al objetivo.</p>
      </div>

      {!filas.length ? (
        <Vacio titulo="Ninguna cuenta con ese filtro" accion={<Link href={RUTA} className={boton('secundario')}>Ver todas las cuentas</Link>}>
          {buscar ? `No hay cuentas que coincidan con «${buscar}».` : 'Prueba con otro filtro.'}
        </Vacio>
      ) : ver === 'todas' ? (
        <TablaCuentas etiqueta="Todas las cuentas" filas={filas} periodos={periodos} />
      ) : (
        <>
          {grupos.map((g) => <Grupo key={g.clientId} nombre={g.nombre} filas={g.filas} periodos={periodos} tarea={[...tablero.hacer, ...tablero.duda].find((t) => t.accountIds.length > 1 && t.accountIds.every((id) => g.filas.some((f) => f.r.accountId === id)))} />)}
          {otras.length > 0 && (
            <section className="space-y-3">
              <TituloSeccion>{grupos.length ? 'Otras cuentas' : 'Cuentas'} · {otras.length}</TituloSeccion>
              <TablaCuentas etiqueta="Otras cuentas" filas={otras} periodos={periodos} />
            </section>
          )}
        </>
      )}
      {isAdmin && <p className="text-sm text-muted-foreground">¿Falta alguna? <Link href="/dashboard/ads/alta" className="font-medium text-brand underline underline-offset-2">Añadir una cuenta</Link></p>}

      <Fold title="Vista completa" summary="Todas las columnas, otro periodo y el resumen de la semana" initiallyOpen={hasPeriod(sp) || Boolean(sp.q || sp.f || sp.n || sp.o || sp.d)}>
        <Suspense fallback={<p className="text-sm text-muted-foreground" aria-busy="true">Cargando la vista completa.</p>}>
          <VistaCompleta tenantId={user.tenantId} rows={rows} figures={figures} period={period} contexto={{ label: rotulo.label, comparison: rotulo.comparison }} rango={rotulo.rango} cobertura={coverage.headline} />
        </Suspense>
      </Fold>
    </Pantalla>
  );
}

function notaTotal(t: { accounts: number; withData: number } | undefined, otras: string[]): string | undefined {
  return [t && t.withData < t.accounts && `de ${t.withData} de ${t.accounts} cuentas`, otras.length > 0 && `y ${otras.join(', ')}`].filter(Boolean).join(' · ') || undefined;
}

function Grupo({ nombre, filas, periodos, tarea }: { nombre: string; filas: Fila[]; periodos: Periodos; tarea: Parameters<typeof hrefTarea>[0] | undefined }) {
  const cambios = filas.map((f) => cambioConversiones(periodos?.[f.r.accountId])).filter((x): x is number => x !== null);
  const bajan = cambios.filter((x) => x < 0).length;
  const resto = filas.slice(POR_GRUPO);
  return (
    <section className="space-y-3">
      <TituloSeccion
        nota={cambios.length ? `${bajan} de ${cambios.length} cuentas comparables bajan.${tarea ? ' Comparten una misma tarea.' : ''}` : 'Sin cuentas que se puedan comparar en este periodo.'}
        accion={tarea && <Link href={hrefTarea(tarea)} className={boton('secundario')}>Ver la tarea</Link>}
      >
        {nombre} · {filas.length} cuentas
      </TituloSeccion>
      <TablaCuentas etiqueta={`Cuentas de ${nombre}`} filas={filas.slice(0, POR_GRUPO)} periodos={periodos} />
      {resto.length > 0 && (
        <details>
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-brand underline underline-offset-2">Ver {resto.length === 1 ? 'la otra' : `las otras ${resto.length}`}</summary>
          <div className="mt-2"><TablaCuentas etiqueta={`Más cuentas de ${nombre}`} filas={resto} periodos={periodos} /></div>
        </details>
      )}
    </section>
  );
}
