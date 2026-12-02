// Rediseño Ads (E2, docs/ads/REDISENO-ADS.md §3-§4): tarjeta de cifra. Etiqueta pequeña con icono y ayuda, valor grande,
// variación frente al periodo anterior coloreada según si es BUENA o MALA (no según si sube) y mini gráfico. Con objetivo
// (CPL máximo del acuerdo), una línea «objetivo X» y el valor coloreado frente a él. Sin dato: «—» en gris, nunca un 0.
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { delta, deltaText, formatMetric, TONE_TEXT, type MetricKind, type Tone } from '@/lib/ads/metric-rules';
import { InfoTip } from '../info-tip';
import { Sparkline } from './sparkline';

export function MetricCard({
  label,
  icon,
  help,
  kind,
  value,
  prev,
  upIsGood,
  minBase = 0,
  series,
  currency,
  target,
  targetTone,
  note,
  className
}: {
  label: string;
  icon?: React.ReactNode;
  help?: React.ReactNode;
  kind: MetricKind;
  value: number | null | undefined;
  /** Valor del periodo anterior (para la variación). */
  prev?: number | null;
  upIsGood: boolean | null;
  /** Base mínima del periodo anterior para comparar (con muy poco, la variación es ruido). */
  minBase?: number;
  /** Serie diaria del periodo (mini gráfico). */
  series?: (number | null)[];
  currency?: string | null;
  /** Objetivo con su texto («objetivo 12 €»). */
  target?: string;
  /** Color del valor frente al objetivo. */
  targetTone?: Tone;
  /** Línea pequeña debajo (p. ej. «19 en 30 días»). */
  note?: React.ReactNode;
  className?: string;
}) {
  const d = prev !== undefined ? delta(value, prev, upIsGood, minBase) : null;
  const shown = formatMetric(kind, value, currency);
  const valueTone = targetTone && targetTone !== 'none' ? TONE_TEXT[targetTone] : value == null ? 'text-muted-foreground' : '';
  return (
    <div className={cn('flex min-w-[150px] flex-1 flex-col gap-1 px-4 py-3', className)}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon && <span className="[&_svg]:size-3.5">{icon}</span>}
        <span className="truncate">{label}</span>
        {help && <InfoTip label={`Qué es ${label}`}>{help}</InfoTip>}
      </div>
      <p className={cn('text-[28px] font-semibold leading-tight tabular-nums tracking-tight', valueTone)}>{shown}</p>
      <div className="flex min-h-4 flex-wrap items-center gap-x-2 text-xs">
        {d ? (
          <span className={cn('inline-flex items-center gap-0.5 font-medium', TONE_TEXT[d.tone])} title="Frente al periodo anterior">
            {d.arrow === 'up' ? <ArrowUpRight className="size-3.5" aria-hidden /> : d.arrow === 'down' ? <ArrowDownRight className="size-3.5" aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
            {deltaText(d)}
          </span>
        ) : prev !== undefined && value != null ? (
          <span className="text-muted-foreground">sin comparación</span>
        ) : null}
        {target && <span className="text-muted-foreground">{target}</span>}
      </div>
      {series && <Sparkline values={series} label={`${label} por día`} />}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/** Fila de tarjetas dentro de un panel, separadas por líneas finas (como una sola pieza). */
export function MetricStrip({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap divide-x divide-border/70 overflow-hidden rounded-xl border bg-card', className)}>{children}</div>;
}
