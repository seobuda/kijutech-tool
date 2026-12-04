// Google Ads · una cifra en una línea (4 dic 2026): etiqueta, valor y variación frente al periodo anterior, para las
// tarjetas pequeñas (la franja de Hoy). Mismas reglas que la tarjeta de cifra (_ui/metric-card.tsx y
// lib/ads/metric-rules.ts): solo los resultados se colorean, el ruido dice «dentro de lo normal», sin dato es «—» y con
// días sin datos o en curso no se compara. El color nunca va solo (flecha y texto).
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { delta, deltaText, formatMetric, TONE_TEXT, type MetricDef } from '@/lib/ads/metric-rules';

export function FigureRow({
  def,
  value,
  prev,
  withheld,
  base,
  currency,
  valueText
}: {
  def: MetricDef;
  value: number | null | undefined;
  /** undefined = no se compara. */
  prev?: number | null;
  withheld?: boolean;
  base?: number | null;
  currency?: string | null;
  /** Texto propio del valor («sin leads · 800 € gastados»). */
  valueText?: string;
}) {
  const d = prev !== undefined ? delta(def, value, prev, { withheld, base }) : null;
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-sm text-muted-foreground">{def.label}</dt>
      <dd className="text-right">
        <span className={cn('text-base font-semibold tabular-nums', value == null && !valueText && 'text-muted-foreground')}>{valueText ?? formatMetric(def.kind, value, currency)}</span>
        <span className="ml-2 text-xs">
          {d ? (
            d.normal ? (
              <span className="text-muted-foreground">{deltaText(d)} · dentro de lo normal</span>
            ) : (
              <span className={cn('inline-flex items-center gap-0.5 font-medium', TONE_TEXT[d.tone])}>
                {d.arrow === 'up' ? <ArrowUpRight className="size-3.5" aria-hidden /> : d.arrow === 'down' ? <ArrowDownRight className="size-3.5" aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
                {deltaText(d)}
                <span className="sr-only"> frente al periodo anterior</span>
              </span>
            )
          ) : prev !== undefined && value != null ? (
            <span className="text-muted-foreground">sin comparación</span>
          ) : null}
        </span>
      </dd>
    </div>
  );
}
