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
import { day, money, num } from '@/lib/ads/format';
import { addDays } from '@/lib/ads/rules';
import { METRICS, TONE_TEXT } from '@/lib/ads/metric-rules';
import { periodName, periodParams, withPeriod } from '@/lib/ads/periodo';
import { HEALTH_HELP } from '@/lib/ads/glossary';
import { accountMovers, healthSummary, paceSummary, type AccountMover, type CarteraFigures, type CurrencyTotal, type PaceState } from '@/lib/ads/cartera-rules';
import { MetricCard, MetricStrip } from '../_ui/metric-card';
import { Panel, SectionLabel } from '../_ui/panel';
import { HealthAttention, HealthSplit } from '../_ui/health-split';

type SeriesKey = 'cost' | 'conversions' | 'cpl' | 'convRate' | 'clicks' | 'cpc' | 'ctr' | 'impressions';

/** La tira de cifras de una moneda: totales del periodo frente al anterior. */
// Tanda 2: «las monedas no se suman» se dice una vez, al pie de la tabla; la tira ya no lo repite por moneda.
export function CarteraStrip({ t, compare, immature }: { t: CurrencyTotal; compare: boolean; /** Solo cifras sin la regla de madurez: la serie llega a los 2 últimos días, que aún reciben conversiones. */ immature: boolean }) {
  const c = t.cur;
  const p = t.prev;
  const prev = (v: number | null | undefined) => (compare ? (v ?? null) : undefined);
  const series = (k: SeriesKey) => t.series.map((d) => (d.m ? (d.m[k] ?? null) : null));
  const cut = immature ? Math.max(0, t.series.length - 2) : undefined;
  const missing = t.accounts - t.withData;
  // Dos motivos distintos: un día que aún no ha madurado no es una descarga que falta.
  const reasons = [
    t.pendingAccounts > 0 ? `${t.pendingAccounts} sin días maduros` : null,
    t.gapAccounts > 0 ? `${t.gapAccounts} con días sin datos` : null
  ]
    .filter(Boolean)
    .join(' · ');
  const partial = c !== null && (missing > 0 || t.gapAccounts > 0);
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">
        <strong className="font-semibold text-foreground">{t.currency}</strong> · {partial ? `Total parcial · ${t.withData} de ` : ''}
        {t.accounts} cuenta{t.accounts === 1 ? '' : 's'}
        {partial ? ' con cifras' : ''}
        {reasons ? (
          <span className={t.gapAccounts > 0 ? 'text-warning-strong' : undefined}>
            {' '}
            · {compare && t.gap && c ? 'sin comparación: ' : ''}
            {reasons}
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
      ) : t.pendingAccounts > 0 && t.pendingAccounts === t.accounts ? (
        <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">Sin días maduros en este periodo para las cuentas en {t.currency}.</p>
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
const PACE_DOT: Record<PaceState, string> = { dentro: 'bg-success', encima: 'bg-warning-strong', debajo: 'bg-warning-strong', sin_afirmar: 'bg-muted-foreground/80' };
const PACE_MARK: Record<PaceState, string> = { dentro: '✓', encima: '▲', debajo: '▼', sin_afirmar: '?' };

export function CarteraPanel({ rows, figures, period, today }: { rows: PortfolioRow[]; /** null: no se pudieron leer las cifras del periodo. */ figures: CarteraFigures | null; period: Period; today: string }) {
  const pq = periodParams(period);
  const health = healthSummary(rows);
  const pace = paceSummary(rows);
  const movers = figures ? accountMovers(rows.map((r) => ({ id: r.accountId, name: r.name })), figures.periods) : null;
  // Los 2 últimos días aún pueden recibir conversiones: punteados solo si las cifras llegan hasta ellos. Las que siguen la
  // regla de madurez ya no los incluyen, aunque el periodo pedido sí.
  const immature = !figures?.maturity && period.to >= addDays(today, -2);
  const account = (id: string) => withPeriod(`/dashboard/ads/cuentas/${id}`, pq);
  return (
    <section aria-label="Panel de la cartera" className="space-y-4">
      {/* El título de la página y el selector ya lo dicen: el rótulo se queda solo para lectores de pantalla. */}
      <SectionLabel className="sr-only">Panel de la cartera · {periodName(period)}</SectionLabel>
      {figures ? (
        figures.totals.length ? (
          figures.totals.map((t) => <CarteraStrip key={t.currency} t={t} compare={period.compare} immature={immature} />)
        ) : (
          <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">Aún no hay cuentas con cifras.</p>
        )
      ) : (
        <p role="status" className="rounded-xl border bg-card px-4 py-3 text-sm text-warning-strong">
          No se pudieron leer las cifras del periodo. Recarga la página.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel
          title="Salud de las cuentas"
          icon={<HeartPulse />}
          help={`Estado de hoy, no del periodo. ${HEALTH_HELP}`}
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
          help="Mayor cambio de conversiones frente al periodo anterior. Con menos de 10 antes, en unidades. Sin las cuentas que no se pueden comparar."
        >
          {!movers ? (
            <p className="text-sm text-muted-foreground">No se pudo cargar.</p>
          ) : !period.compare ? (
            <p className="text-sm text-muted-foreground">Comparación quitada: actívala en el selector de fechas.</p>
          ) : movers.comparable === 0 ? (
            <p className="text-sm text-muted-foreground">Ninguna cuenta comparable en este periodo.</p>
          ) : movers.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin cambios de conversiones.</p>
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
              {movers.skipped} cuenta{movers.skipped === 1 ? '' : 's'} sin comparar.
            </p>
          )}
        </Panel>

        <Panel
          title="Ritmo del mes"
          icon={<Gauge />}
          help="Proyección frente al presupuesto pactado o los presupuestos diarios. Incluye días que aún no cuentan. «Sin afirmar»: falta referencia o cobertura, es principio de mes o cambió el presupuesto."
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
              <p className="text-sm text-muted-foreground">
                {pace.counts.sin_afirmar === 0
                  ? 'Ninguna cuenta se sale de la banda este mes.'
                  : pace.counts.dentro === 0
                    ? 'No hay datos suficientes para valorar el ritmo del mes.'
                    : 'Las cuentas con datos suficientes están dentro de la banda.'}
              </p>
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
                {pace.out.slice(0, 5).some((o) => o.hasta) && <li className="text-xs text-muted-foreground">Previsiones con datos hasta el {day(pace.out.slice(0, 5).map((o) => o.hasta ?? '').sort().pop())}.</li>}
              </ol>
            )}
          </div>
        </Panel>
      </div>
    </section>
  );
}
