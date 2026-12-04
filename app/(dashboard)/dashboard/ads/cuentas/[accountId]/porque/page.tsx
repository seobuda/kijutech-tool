import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowDownRight, ArrowUpRight, CircleAlert, Lightbulb } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PageContainer } from '@/components/ui/page';
import { requirePagePermission } from '@/lib/auth/permissions';
import { whyData } from '@/lib/ads/why-data';
import { whyDimensions, type WhyDim } from '@/lib/ads/why-dims';
import { day as fmtDay } from '@/lib/ads/format';
import { datosHref, parsePeriod } from '@/lib/ads/datos';
import { periodParams, periodQuery, withPeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
import { PeriodPicker } from '../../../_ui/period-picker';
import { WHY_METRICS, type WhyMetric } from '@/lib/ads/why-rules';
import { formatMetric } from '@/lib/ads/metric-rules';
import { NONE } from '@/lib/ads/format';
import { Panel } from '../../../_ui/panel';

export const dynamic = 'force-dynamic';

// Rediseño Ads · E4 (docs/ads/REDISENO-ADS.md §9): el «¿por qué?» de una cifra de resultado. No es una pestaña: se llega
// desde el enlace «¿Por qué?» de la cifra con la pregunta ya hecha. Usa solo lo que ya descargamos (campaña × día): la
// cadena de causas (lib/ads/why-rules.ts, sobre la descomposición del motor) y qué campañas sumaron o restaron.
// Solo lectura: permiso «view» como el Resumen.
const METRIC_LABEL: Record<WhyMetric, string> = { conversiones: 'Conversiones', cpl: 'CPL' };

export default async function AdsWhyPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ m?: string } & RawPeriodQuery> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) notFound();
  const sp = await searchParams;
  const metric: WhyMetric = WHY_METRICS.includes(sp.m as WhyMetric) ? (sp.m as WhyMetric) : 'conversiones';
  // Selector de fechas (4 dic 2026): el mismo de las demás pantallas. La comparación es la razón de ser de esta página,
  // así que `comparar=0` no se aplica aquí.
  const pq = { ...periodQuery(sp, 30), comparar: undefined };
  const data = await whyData(user.tenantId, accountId, metric, 30, new Date(), pq);
  if (!data) notFound();
  const { cur, prev, gap, view, periodLabel, tooRecent } = data;
  // Bloque 3 (3 dic): también por dispositivo y red y por palabra clave (si hay datos de los dos periodos). Un fallo aquí
  // no tumba la página: se enseña lo de campañas.
  const dims = view
    ? await whyDimensions(user.tenantId, accountId, metric, { from: cur.period.from, to: cur.period.to }, { from: cur.period.prevFrom, to: cur.period.prevTo }, cur.currency).catch((e) => {
        console.error('[ads] ¿por qué? por dispositivo y palabra:', e instanceof Error ? e.message : e);
        return null;
      })
    : null;
  // El selector enseña lo pedido; las fechas que de verdad se comparan (sin los 2 últimos días) las dice el titular.
  const asked = parsePeriod(pq, cur.today);
  const href = (m: WhyMetric) => withPeriod(`/dashboard/ads/cuentas/${accountId}/porque?m=${m}`, periodParams(asked));

  return (
    <PageContainer className="space-y-4">
      <h2 className="text-lg font-semibold">{view?.question ?? `¿Qué ha movido ${metric === 'cpl' ? 'el CPL' : 'las conversiones'} en ${periodLabel}?`}</h2>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <nav aria-label="Cifra" className="flex gap-1">
          {WHY_METRICS.map((m) => (
            <Link key={m} href={href(m)} aria-current={m === metric ? 'page' : undefined} className={cn('rounded-md border px-2.5 py-1', m === metric ? 'border-brand bg-brand/10 font-medium' : 'hover:bg-muted')}>
              {METRIC_LABEL[m]}
            </Link>
          ))}
        </nav>
      </div>
      <PeriodPicker
        period={tooRecent ? { ...asked, compare: true } : { ...asked, from: cur.period.from, to: cur.period.to, days: cur.period.days, prevFrom: cur.period.prevFrom, prevTo: cur.period.prevTo, compare: true }}
        today={cur.today}
        compare={false}
        note={tooRecent ? 'demasiado reciente para explicarlo' : `frente a ${fmtDay(cur.period.prevFrom)} → ${fmtDay(cur.period.prevTo)} · sin los 2 últimos días, que aún reciben conversiones`}
      />

      {!view ? (
        <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
          {tooRecent
            ? 'El periodo elegido solo tiene días de los 2 últimos, que aún reciben conversiones: todavía no se puede explicar qué ha cambiado. Elige un periodo más largo o vuelve en un par de días. '
            : gap
            ? 'Hay días sin datos o en curso en uno de los dos periodos: la comparación saldría falseada. '
            : 'No hay cifras de los dos periodos para comparar. '}
          <Link href={datosHref(accountId, tooRecent ? { from: asked.from, to: asked.to } : { from: cur.period.from, to: cur.period.to })} className="text-brand hover:underline">
            Ver los días en Datos
          </Link>
        </p>
      ) : (
        <>
          <Panel title="Lo que ha pasado" help="El resultado y la cadena de cifras que lo producen. Solo se marca un eslabón si su cambio es mayor que el ruido normal para estos volúmenes.">
            <p className="mb-3 text-base font-medium">{view.headline}</p>
            <ol className="divide-y rounded-lg border">
              {view.chain.map((l, i) => (
                <li key={l.key} className={cn('grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]', i === 0 && 'bg-muted/40 font-medium')}>
                  <span>
                    {i > 0 && <span className="text-muted-foreground">× </span>}
                    {l.label}
                    <span className="block text-xs font-normal text-muted-foreground">{l.help}</span>
                  </span>
                  <span className="hidden tabular-nums text-muted-foreground sm:block">{formatMetric(l.kind, l.before, cur.currency)}</span>
                  <span className="hidden tabular-nums sm:block">{formatMetric(l.kind, l.after, cur.currency)}</span>
                  <span className={cn('text-right tabular-nums', l.significant ? 'font-medium' : 'text-muted-foreground')}>
                    {l.change ?? NONE}
                    {i > 0 && <span className="block text-xs font-normal">{l.significant ? 'pesa en el cambio' : 'dentro de lo normal'}</span>}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-muted-foreground">Columnas: antes · ahora · cambio (en puntos para los porcentajes).</p>
          </Panel>

          <Panel title="Por qué" icon={<Lightbulb />} help="Escrito por reglas a partir de la cadena de arriba, sin IA: si una causa no supera el ruido, se dice.">
            <ul className="space-y-2 text-sm leading-snug">
              {view.reading.map((t, i) => (
                <li key={i} className={cn(i === 0 && 'font-medium')}>
                  {t}
                </li>
              ))}
            </ul>
            {/* Revisor (E4): las conversiones de los últimos días aún pueden llegar (retraso de atribución). */}
            <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Se dejan fuera los 2 últimos días: sus conversiones aún pueden llegar (retraso de atribución) y parecerían una caída que no es.
            </p>
            {view.caveat && (
              <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {view.caveat}
              </p>
            )}
          </Panel>

          {prev ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Movers title="Lo que más ayudó" icon={<ArrowUpRight className="text-success" />} rows={view.helped} accountId={accountId} period={cur.period} empty="Ninguna campaña mejora de forma visible." />
              <Movers title="Lo que más restó" icon={<ArrowDownRight className="text-destructive" />} rows={view.hurt} accountId={accountId} period={cur.period} empty="Ninguna campaña empeora de forma visible." />
            </div>
          ) : (
            <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">No se ha podido leer el periodo anterior por campaña: falta el reparto entre campañas.</p>
          )}
          {dims && (
            <div className="grid gap-4 md:grid-cols-2">
              <DimPanel title="Por dispositivo y red" dim={dims.segment} help="Móvil, ordenador y tableta en la Búsqueda de Google y sus socios. Lo que más cambió entre los dos periodos." />
              <DimPanel title="Por palabra clave" dim={dims.keyword} help="Las palabras clave que más sumaron o restaron entre los dos periodos." />
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
}

// Revisor (bloque 2): Datos con el MISMO periodo que el análisis (sin los 2 días inmaduros), para no tener dos cifras.
function Movers({ title, icon, rows, accountId, period, empty }: { title: string; icon: React.ReactNode; rows: { id: string; name: string; text: string }[]; accountId: string; period: { from: string; to: string }; empty: string }) {
  return (
    <Panel title={title} icon={icon} help="Por campaña, frente al periodo anterior. Abre la campaña en Datos para ver sus días.">
      {rows.length ? (
        <ul className="divide-y text-sm">
          {rows.map((r) => (
            <li key={r.id} className="py-2">
              <Link href={datosHref(accountId, { from: period.from, to: period.to, campaign: r.id, compare: true })} className="font-medium text-brand hover:underline">
                {r.name}
              </Link>
              <span className="block text-xs tabular-nums text-muted-foreground">{r.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </Panel>
  );
}

function DimPanel({ title, dim, help }: { title: string; dim: WhyDim; help: string }) {
  return (
    <Panel title={title} help={help}>
      {!dim.available ? (
        <p className="text-sm text-muted-foreground">
          {!dim.since
            ? 'Todavía no hay datos: se descargan una vez al día, en la pasada de mediodía.'
            : dim.readyOn
              ? `Hay datos desde el ${fmtDay(dim.since)}: con este periodo se podrá comparar hacia el ${fmtDay(dim.readyOn)}. Con menos días puede estar ya.`
              : 'La última descarga se quedó atrás: se compara cuando se ponga al día (pasada de mediodía).'}
        </p>
      ) : dim.helped.length + dim.hurt.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nada cambia de forma visible.</p>
      ) : (
        <ul className="divide-y text-sm">
          {[...dim.helped.map((r) => ({ r, up: true })), ...dim.hurt.map((r) => ({ r, up: false }))].map(({ r, up }) => (
            <li key={r.id} className="flex items-start gap-2 py-2">
              {up ? <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-success" aria-label="ayudó" /> : <ArrowDownRight className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="restó" />}
              <span className="min-w-0">
                <span className="font-medium">{r.name}</span>
                <span className="block text-xs tabular-nums text-muted-foreground">{r.text}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
