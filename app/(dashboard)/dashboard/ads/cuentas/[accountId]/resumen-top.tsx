// Rediseño Ads · E3 (docs/ads/REDISENO-ADS.md §9): parte superior del Resumen de la cuenta, para entender la cuenta en 10
// segundos. (1) «En pocas palabras»: lo que va bien, lo que falla y qué hacer, por reglas (lib/ads/brief-rules.ts, sin IA).
// (2) Tira de 8 cifras (desde el 4 dic, con clics y CPC medio) de los últimos 30 días cerrados frente a los 30 anteriores, con mini gráfico; solo los resultados se
// colorean (lib/ads/metric-rules.ts). (3) El gráfico diario de Datos (se reutiliza), con los días con cambios marcados.
// Presentación pura: recibe los datos ya calculados (la página hace las consultas y el permiso).
import Link from 'next/link';
import { ArrowRight, CheckCircle2, CircleAlert, Lightbulb } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AccountDetail } from '@/lib/ads/views';
import type { DatosView } from '@/lib/ads/datos-views';
import { cplCell, cplText } from '@/lib/ads/cpl-display';
import { money } from '@/lib/ads/format';
import { METRICS, targetTone } from '@/lib/ads/metric-rules';
import { periodBrief, type BriefLine } from '@/lib/ads/brief-rules';
import { datosHref, type Period } from '@/lib/ads/datos';
import { periodParams, withPeriod } from '@/lib/ads/periodo';
import { dayRange } from '@/lib/ads/format';
import { PeriodPicker } from '../../_ui/period-picker';
import { MetricCard, MetricStrip } from '../../_ui/metric-card';
import { WatchPanel } from './watch-panel';
import { Panel } from '../../_ui/panel';
import { DailyChart, type ChartDay } from './datos/datos-ui';

const LINE_ICON: Record<BriefLine['kind'], React.ReactNode> = {
  bien: <CheckCircle2 className="size-4 text-success" aria-label="Va bien" />,
  mal: <CircleAlert className="size-4 text-destructive" aria-label="Falla" />,
  accion: <ArrowRight className="size-4 text-brand" aria-label="Qué hacer" />,
  nota: <Lightbulb className="size-4 text-muted-foreground" aria-label="Nota" />
};

export function ResumenTop({ d, v, period: asked, today }: { d: AccountDetail; v: DatosView | null; /** El periodo pedido (selector de fechas, 4 dic 2026): vale aunque las cifras no se hayan podido leer. */ period: Period; today: string }) {
  const per = v?.period ?? asked;
  const usual = per.key === '30';
  const a = d.account;
  const r = d.row;
  const cur = v?.currency ?? a.currency;
  const t = v?.totals.m ?? null;
  const p = v?.prevTotals?.m ?? null;
  // Con días sin datos o en curso en cualquiera de los dos periodos no se compara NINGUNA cifra (revisor: antes solo las
  // sumables), ni en las tarjetas ni en las frases.
  const gap = Boolean(v && (v.totals.daysGap > 0 || (v.prevTotals?.daysGap ?? 0) > 0));
  const withheld = (_k: string) => gap;
  const series = (k: 'cost' | 'conversions' | 'cpl' | 'convRate' | 'ctr' | 'share' | 'clicks' | 'cpc') => v?.days.map((x) => (x.m ? (x.m[k] ?? null) : null)) ?? [];
  // Los 2 últimos días aún pueden recibir conversiones (retraso): se dibujan punteados.
  const immature = v ? Math.max(0, v.days.length - 2) : undefined;
  const live = d.findings.filter((f) => f.status === 'abierto');
  const top = live[0] ?? null;
  const openCount = live.length + d.findings.filter(f=>f.status==='silenciado').length;
  const target = r?.target ?? null;
  const brief = periodBrief({
    currency: cur,
    cur: { cost: t?.cost ?? null, conversions: t?.conversions ?? null, cpl: t?.cpl ?? null, ctr: t?.ctr ?? null, cpc: t?.cpc ?? null, share: t?.share ?? null, budgetLost: t?.budgetLost ?? null, rankLost: t?.rankLost ?? null },
    prev: p ? { cost: p.cost, conversions: p.conversions, cpl: p.cpl, ctr: p.ctr, cpc: p.cpc } : null,
    target: target ? { value: target.value, kind: target.kind } : null,
    topFinding: top ? { title: top.title, href: `/dashboard/ads/hallazgos/${top.id}` } : null,
    measurementOk: r ? (r.measurement === 'rota' ? false : r.measurement === 'sana' ? true : null) : null,
    withheld: gap
  });
  // CPL: el texto y el tono de siempre («sin leads · 800 € gastados» es lo peor), frente al objetivo.
  // Misma ventana que la tira (30 días cerrados de Datos), conservando si la cuenta está comprobada (revisor).
  const cplDisplay = r && t ? cplText(cplCell({ checked: r.checked, cpl30: t.cpl, cost30: t.cost, conv30: t.conversions, target: r.target }), (x) => money(x, cur)) : null;
  const cplTone = cplDisplay?.tone === 'danger' ? 'bad' : target ? targetTone(t?.cpl ?? null, target.value, 'max') : 'none';
  const chart: ChartDay[] = (v?.days ?? []).map((x, i) => {
    const prev = v?.prevDays?.[i] ?? null;
    return { day: x.day, v: x.m, prevDay: prev?.day ?? null, p: prev?.m ?? null, marked: x.events.length > 0 || x.changes.length > 0 };
  });
  // E4: el «¿por qué?» de las cifras de resultado, con la pregunta ya hecha (no es una pestaña).
  const whyHref = (m: 'conversiones' | 'cpl') => withPeriod(`/dashboard/ads/cuentas/${a.id}/porque?m=${m}&p=30`, periodParams(per));
  const period = v ? (v.period.preset ? `${v.period.days} días cerrados frente a los ${v.period.days} anteriores` : `${dayRange(v.period.from, v.period.to)} frente a ${v.period.days === 1 ? 'el día anterior' : `los ${v.period.days} días anteriores`}`) : null;

  const reviewLinks = {
    ranking: [withPeriod(`/dashboard/ads/cuentas/${a.id}/rendimiento?nivel=palabras&revisar=ranking`, periodParams(per)), 'Revisar pujas y calidad'],
    presupuesto: [withPeriod(`/dashboard/ads/cuentas/${a.id}/rendimiento?revisar=presupuesto`, periodParams(per)), 'Revisar presupuesto'],
    conversiones: [whyHref('conversiones'), 'Investigar conversiones'],
    cpl: [whyHref('cpl'), 'Investigar el coste por lead'],
    medicion: ['#medicion', 'Comprobar medición']
  } as const;
  return (
    <div className="space-y-4">
      {/* Selector de fechas (4 dic 2026): manda en la tira de cifras, el gráfico y las tarjetas del panel de debajo. */}
      <PeriodPicker period={per} today={today} compare={false} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      {v ? (
      <Panel
        title="En pocas palabras"
        help="Lo que va bien, lo que falla y qué hacer, calculado con las cifras de la cuenta (sin inventar nada: si falta un dato, no se afirma)."
        action={period && <span className="text-xs text-muted-foreground">{period}</span>}
      >
        <ul className="space-y-2">
          {brief.map((l, i) => (
            <li key={i} className={cn('flex items-start gap-2 text-sm leading-snug', l.kind === 'accion' && 'font-medium')}>
              <span className="mt-0.5 shrink-0">{LINE_ICON[l.kind]}</span>
              {l.href ? (
                <Link href={l.href} className="text-brand hover:underline">
                  {l.text}
                </Link>
              ) : (
                <span>{l.text}{l.review && <Link className="mt-1 block w-fit rounded-md border px-2 py-1.5 font-medium text-brand hover:bg-muted" href={reviewLinks[l.review][0]}>{reviewLinks[l.review][1]} →</Link>}</span>
              )}
            </li>
          ))}
        </ul>
        {openCount > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            {openCount} {openCount===1?'hallazgo abierto':'hallazgos abiertos'} ·{' '}
            <Link href="#hallazgos" className="text-brand hover:underline">
              Revisar hallazgos
            </Link>
          </p>
        )}
      </Panel>
      ) : (
        <p className="self-start rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">No se pudieron leer las cifras del periodo. Recarga la página.</p>
      )}
      {/* 3 dic (Enric): la vigilancia, arriba y a la vista (antes, el plegado «Reglas» al final). */}
      <WatchPanel rules={d.rules} />
      </div>

      {v && t ? (
        <MetricStrip cols={8}>
          <MetricCard def={METRICS.cost} value={t.cost} prev={p?.cost ?? null} withheld={withheld('cost')} series={series('cost')} currency={cur} />
          <MetricCard def={METRICS.conversions} value={t.conversions} prev={p?.conversions ?? null} withheld={withheld('conversions')} series={series('conversions')} immatureFrom={immature} why={whyHref('conversiones')} />
          <MetricCard
            def={METRICS.cpl}
            value={t.cpl}
            prev={p?.cpl ?? null}
            base={p?.conversions ?? null}
            withheld={withheld('cpl')}
            series={series('cpl')}
            immatureFrom={immature}
            currency={cur}
            why={whyHref('cpl')}
            valueText={t.cpl == null && cplDisplay ? cplDisplay.text : undefined}
            valueTone={cplTone}
            target={target ? `${target.kind === 'linea_base' ? 'línea base' : target.kind === 'provisional' ? 'objetivo provisional' : 'objetivo'} ${money(target.value, cur)}` : 'sin objetivo'}
          />
          <MetricCard def={METRICS.convRate} value={t.convRate} prev={p?.convRate ?? null} base={p?.clicks ?? null} withheld={withheld('convRate')} series={series('convRate')} immatureFrom={immature} />
          {/* 4 dic (panel de la cuenta): clics y CPC medio, de diagnóstico (neutros, sin color). */}
          <MetricCard def={METRICS.clicks} value={t.clicks} prev={p?.clicks ?? null} withheld={withheld('clicks')} series={series('clicks')} />
          <MetricCard def={METRICS.cpc} value={t.cpc} prev={p?.cpc ?? null} withheld={withheld('cpc')} series={series('cpc')} currency={cur} />
          <MetricCard def={METRICS.ctr} value={t.ctr} prev={p?.ctr ?? null} withheld={withheld('ctr')} series={series('ctr')} />
          <MetricCard def={METRICS.impressionShare} value={t.share} prev={p?.share ?? null} withheld={withheld('share')} note={t.budgetLost != null || t.rankLost != null ? 'ver «Sale en» más abajo' : undefined} />
        </MetricStrip>
      ) : (
        <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">Aún no hay cifras {usual ? 'de los últimos 30 días' : 'del periodo elegido'} para esta cuenta.</p>
      )}

      {v && chart.some((c) => c.v) && (
        <Panel
          title="Día a día"
          help="Elige la cifra arriba. La línea fina es el mismo día del periodo anterior; los puntos marcados son días con cambios en la cuenta o festivos."
          footer={{ href: datosHref(a.id, per.key === 'custom' ? { from: per.from, to: per.to } : { preset: per.preset ?? (per.key as 'mes' | 'mes_pasado') }), label: 'Abrir en Datos' }}
        >
          <DailyChart days={chart} currency={cur} compare />
        </Panel>
      )}
    </div>
  );
}
