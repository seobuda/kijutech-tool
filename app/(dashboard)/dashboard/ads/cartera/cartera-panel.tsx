// Google Ads · Cartera · «panel de la cartera» (4 dic 2026, petición de Enric: el mismo lenguaje visual que el panel de la
// cuenta). Responde a «¿cómo va la cartera en este periodo?»:
//  - Tira de cifras del periodo frente al anterior (una tira por moneda: las monedas no se suman), con mini gráfico diario.
//  - Tres tarjetas: «Salud de las cuentas» (estado de hoy), «Qué cuentas han cambiado más» (del periodo) y «Ritmo del mes»
//    (del mes en curso). Cada una con su ayuda «(?)» y su pie.
// Presentación pura (sin consultas): la página hace las lecturas y el permiso. Las reglas, en lib/ads/cartera-rules.ts.
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, Gauge, HeartPulse, Minus, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PortfolioRow } from '@/lib/ads/views';
import type { Period } from '@/lib/ads/datos';
import { money, num } from '@/lib/ads/format';
import { addDays } from '@/lib/ads/rules';
import { METRICS, TONE_TEXT } from '@/lib/ads/metric-rules';
import { periodName, periodParams, periodPhrase, withPeriod } from '@/lib/ads/periodo';
import { accountMovers, healthSummary, paceSummary, type AccountMover, type CarteraFigures, type CurrencyTotal, type PaceState } from '@/lib/ads/cartera-rules';
import { MetricCard, MetricStrip } from '../_ui/metric-card';
import { Panel, SectionLabel } from '../_ui/panel';
import { HealthAttention, HealthSplit } from '../_ui/health-split';

type SeriesKey = 'cost' | 'conversions' | 'cpl' | 'convRate' | 'clicks' | 'cpc' | 'ctr' | 'impressions';

/** La tira de cifras de una moneda: totales del periodo frente al anterior. */
export function CarteraStrip({ t, compare, many, immature }: { t: CurrencyTotal; compare: boolean; /** Hay más de una moneda en la cartera. */ many: boolean; /** El periodo acaba ayer o después: los 2 últimos días aún reciben conversiones. */ immature: boolean }) {
  const c = t.cur;
  const p = t.prev;
  const prev = (v: number | null | undefined) => (compare ? (v ?? null) : undefined);
  const series = (k: SeriesKey) => t.series.map((d) => (d.m ? (d.m[k] ?? null) : null));
  const cut = immature ? Math.max(0, t.series.length - 2) : undefined;
  const missing = t.accounts - t.withData;
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">
        <strong className="font-semibold text-foreground">{t.currency}</strong> · suma de {t.accounts} cuenta{t.accounts === 1 ? '' : 's'}
        {missing > 0 ? ` (${missing} sin cifras en el periodo: no cuenta${missing === 1 ? '' : 'n'} como 0)` : ''}
        {many ? ' · las monedas no se suman entre sí: una tira por moneda' : ''}
        {compare && t.gap && c ? (
          <span className="text-warning-strong">
            {' '}
            · sin comparación: {t.gapAccounts} cuenta{t.gapAccounts === 1 ? '' : 's'} con días sin datos o en curso en alguno de los dos periodos
          </span>
        ) : null}
      </p>
      {c ? (
        <MetricStrip cols={8}>
          <MetricCard def={METRICS.cost} value={c.cost} prev={prev(p?.cost)} withheld={t.gap} series={series('cost')} currency={t.currency} />
          <MetricCard def={METRICS.conversions} value={c.conversions} prev={prev(p?.conversions)} withheld={t.gap} series={series('conversions')} immatureFrom={cut} />
          <MetricCard def={METRICS.cpl} value={c.cpl} prev={prev(p?.cpl)} base={p?.conversions ?? null} withheld={t.gap} series={series('cpl')} immatureFrom={cut} currency={t.currency} />
          <MetricCard def={METRICS.convRate} value={c.convRate} prev={prev(p?.convRate)} base={p?.clicks ?? null} withheld={t.gap} series={series('convRate')} immatureFrom={cut} />
          <MetricCard def={METRICS.clicks} value={c.clicks} prev={prev(p?.clicks)} withheld={t.gap} series={series('clicks')} />
          <MetricCard def={METRICS.cpc} value={c.cpc} prev={prev(p?.cpc)} withheld={t.gap} series={series('cpc')} currency={t.currency} />
          <MetricCard def={METRICS.ctr} value={c.ctr} prev={prev(p?.ctr)} withheld={t.gap} series={series('ctr')} />
          <MetricCard def={METRICS.impressions} value={c.impressions} prev={prev(p?.impressions)} withheld={t.gap} series={series('impressions')} />
        </MetricStrip>
      ) : (
        <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">Aún no hay cifras de este periodo para las cuentas en {t.currency}: faltan días por descargar.</p>
      )}
    </div>
  );
}

function MoverChange({ m }: { m: AccountMover }) {
  const c = m.change;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs tabular-nums', m.tone === 'good' || m.tone === 'bad' ? cn('font-medium', TONE_TEXT[m.tone]) : 'text-muted-foreground')}>
      {c.arrow === 'up' ? <ArrowUpRight className="size-3.5" aria-hidden /> : c.arrow === 'down' ? <ArrowDownRight className="size-3.5" aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
      {c.text}
      <span className="sr-only"> de conversiones frente al periodo anterior</span>
    </span>
  );
}

const PACE_WORD: Record<PaceState, string> = { dentro: 'dentro de la banda', encima: 'por encima', debajo: 'por debajo', sin_afirmar: 'sin afirmar' };
const PACE_DOT: Record<PaceState, string> = { dentro: 'bg-success', encima: 'bg-warning-strong', debajo: 'bg-warning-strong', sin_afirmar: 'bg-muted-foreground/40' };
const PACE_MARK: Record<PaceState, string> = { dentro: '✓', encima: '▲', debajo: '▼', sin_afirmar: '?' };

export function CarteraPanel({ rows, figures, period, today }: { rows: PortfolioRow[]; /** null: no se pudieron leer las cifras del periodo. */ figures: CarteraFigures | null; period: Period; today: string }) {
  const pq = periodParams(period);
  const health = healthSummary(rows);
  const pace = paceSummary(rows);
  const movers = figures ? accountMovers(rows.map((r) => ({ id: r.accountId, name: r.name })), figures.periods) : null;
  const many = (figures?.totals.length ?? 0) > 1;
  // Los 2 últimos días aún pueden recibir conversiones: punteados solo si el periodo llega hasta ellos.
  const immature = period.to >= addDays(today, -2);
  const account = (id: string) => withPeriod(`/dashboard/ads/cuentas/${id}`, pq);
  return (
    <section aria-label="Panel de la cartera" className="space-y-4">
      <SectionLabel>Panel de la cartera · {periodName(period)}</SectionLabel>
      {figures ? (
        figures.totals.length ? (
          figures.totals.map((t) => <CarteraStrip key={t.currency} t={t} compare={period.compare} many={many} immature={immature} />)
        ) : (
          <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">Aún no hay cuentas con cifras.</p>
        )
      ) : (
        <p role="status" className="rounded-xl border bg-card px-4 py-3 text-sm text-warning-strong">
          No se han podido leer las cifras de {periodPhrase(period)}. La salud, el ritmo y la tabla siguen abajo; prueba a recargar la página.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          title="Salud de las cuentas"
          icon={<HeartPulse />}
          help="Cómo está HOY cada cuenta (no depende del periodo elegido). «Mal»: pierde dinero o no mide. «Sin comprobar»: faltan datos al día, y eso no es «bien». «Vigilar»: hay algo por decidir, el ritmo se sale o la revisión está vencida. Debajo, las que necesitan atención, las peores primero, con su motivo."
          footer={{ href: '#cuentas', label: 'Ver la salud de cada cuenta' }}
        >
          <HealthSplit summary={health} />
          <section aria-label="Necesitan atención" className="mt-3 border-t pt-3">
            <h4 className="mb-1.5 text-xs font-semibold">Necesitan atención</h4>
            <HealthAttention summary={health} href={account} moreHint="ordena la tabla por «Salud»" />
          </section>
        </Panel>

        <Panel
          title="Qué cuentas han cambiado más"
          icon={<TrendingUp />}
          help="Las cuentas con el mayor cambio de conversiones (en unidades) frente al periodo anterior de la misma duración. Con menos de 10 conversiones antes, el cambio va en unidades y no en porcentaje (de 1 a 2 sería «+100 %»). No entran las cuentas con días sin datos o en curso. Cada una abre su «¿por qué?» con este periodo."
          footer={{ href: '#cuentas', label: 'Ver las cifras de cada cuenta' }}
        >
          {!movers ? (
            <p className="text-sm text-muted-foreground">No se pudo cargar.</p>
          ) : !period.compare ? (
            <p className="text-sm text-muted-foreground">La comparación está quitada. Pulsa «Comparar con el periodo anterior» arriba para ver qué cuentas han cambiado.</p>
          ) : movers.comparable === 0 ? (
            <p className="text-sm text-muted-foreground">Ninguna cuenta se puede comparar: todas tienen días sin datos o en curso en alguno de los dos periodos.</p>
          ) : movers.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Ninguna cuenta ha cambiado de conversiones frente al periodo anterior.</p>
          ) : (
            <ol className="divide-y text-sm">
              {movers.items.map((m) => (
                <li key={m.accountId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
                  <Link href={withPeriod(`/dashboard/ads/cuentas/${m.accountId}/porque?m=conversiones`, pq)} className="min-w-0 font-medium underline-offset-2 hover:underline">
                    {m.name}
                    <span className="sr-only">: ver por qué han cambiado las conversiones</span>
                  </Link>
                  <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                    {num(m.before, 1)} → <span className="font-semibold text-foreground">{num(m.after, 1)}</span> conv. <MoverChange m={m} />
                  </span>
                </li>
              ))}
            </ol>
          )}
          {movers && period.compare && movers.skipped > 0 && movers.comparable > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              {movers.skipped} cuenta{movers.skipped === 1 ? '' : 's'} sin comparar (días sin datos o en curso).
            </p>
          )}
        </Panel>

        <Panel
          title="Ritmo del mes"
          icon={<Gauge />}
          help="Proyección del gasto a fin de mes frente al presupuesto acordado o, sin acuerdo, la suma de presupuestos diarios. Es del MES EN CURSO, no del periodo elegido arriba. «Sin afirmar»: sin presupuesto de referencia, faltan días completos o el presupuesto se acaba de cambiar. La banda es la de Ajustes (más ancha a principios de mes)."
          footer={{ href: '#cuentas', label: 'Ver el ritmo de cada cuenta' }}
        >
          <ul className="space-y-1 text-sm">
            {(['dentro', 'encima', 'debajo', 'sin_afirmar'] as const).map((s) => (
              <li key={s} className="flex items-center gap-2">
                <span className={cn('size-2.5 rounded-full', PACE_DOT[s])} aria-hidden />
                <span className="w-4 text-center text-xs text-muted-foreground" aria-hidden>
                  {PACE_MARK[s]}
                </span>
                <span className="font-semibold tabular-nums">{pace.counts[s]}</span>
                <span className="text-muted-foreground">{PACE_WORD[s]}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 border-t pt-3">
            {pace.out.length === 0 ? (
              <p className="text-sm text-muted-foreground">Ninguna cuenta se sale de la banda este mes.</p>
            ) : (
              <ol className="space-y-1.5 text-sm">
                {pace.out.slice(0, 5).map((o) => (
                  <li key={o.accountId}>
                    <Link href={account(o.accountId)} className="font-medium underline-offset-2 hover:underline">
                      {o.name}
                    </Link>{' '}
                    <span className="font-medium text-warning-strong tabular-nums">
                      {o.deviation} <span className="font-normal">({PACE_WORD[o.state]})</span>
                    </span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      proyección {money(o.projection, o.currency)} frente a {money(o.reference.amount, o.currency)} ({o.reference.mode === 'acuerdo' ? 'acordado' : 'presupuestos diarios'})
                    </span>
                  </li>
                ))}
                {pace.out.length > 5 && <li className="text-xs text-muted-foreground">y {pace.out.length - 5} más: ordena la tabla por «Ritmo».</li>}
              </ol>
            )}
          </div>
        </Panel>
      </div>
    </section>
  );
}
