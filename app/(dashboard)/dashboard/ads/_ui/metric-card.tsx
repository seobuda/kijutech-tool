// Rediseño Ads (E2 v2, docs/ads/REDISENO-ADS.md §3 y §9): tarjeta de cifra. Etiqueta pequeña con ayuda, valor grande,
// variación frente al periodo anterior y mini gráfico. Solo los resultados se colorean (y frente al objetivo); el
// diagnóstico va neutro. Una variación por debajo del umbral de ruido dice «dentro de lo normal». El color nunca es la
// única señal (flecha y texto). Para el CPL, quien llama pasa el texto y el tono de lib/ads/cpl-display.ts
// («sin leads · 800 € gastados» es lo peor, no un «—» gris).
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { delta, deltaText, formatMetric, TONE_TEXT, type MetricDef, type Tone } from '@/lib/ads/metric-rules';
import { InfoTip } from '../info-tip';
import { Sparkline } from './sparkline';

export function MetricCard({
  def,
  value,
  prev,
  withheld,
  base,
  series,
  immatureFrom,
  currency,
  valueText,
  valueTone,
  target,
  note,
  why,
  className
}: {
  def: MetricDef;
  value: number | null | undefined;
  /** Valor del periodo anterior (para la variación); undefined = no se compara. */
  prev?: number | null;
  /** El periodo tiene días sin datos o en curso: no se compara (lib/ads/datos.ts). */
  withheld?: boolean;
  /** Base para decidir si la comparación tiene sentido (p. ej. clics del periodo anterior para una tasa). */
  base?: number | null;
  series?: (number | null)[];
  /** Índice desde el que la serie aún no es madura (conversiones que faltan por llegar): se dibuja punteada. */
  immatureFrom?: number;
  currency?: string | null;
  /** Texto propio del valor (CPL sin leads, «no comprobado»). */
  valueText?: string;
  /** Tono del valor (frente al objetivo). */
  valueTone?: Tone;
  /** Objetivo («objetivo 12 €»). */
  target?: string;
  note?: React.ReactNode;
  /** Enlace al «¿por qué?» de esta cifra (E4): la pregunta ya rellena, no una pestaña. */
  why?: string;
  className?: string;
}) {
  const d = prev !== undefined ? delta(def, value, prev, { withheld, base }) : null;
  const shown = valueText ?? formatMetric(def.kind, value, currency);
  const vt = valueTone && valueTone !== 'none' ? TONE_TEXT[valueTone] : value == null && !valueText ? 'text-muted-foreground' : '';
  return (
    <div className={cn('flex min-w-[150px] flex-col gap-1 px-4 py-3', className)}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <span className="truncate">{def.label}</span>
        <InfoTip label={`Qué es ${def.label}`}>{def.help}</InfoTip>
      </div>
      <p className={cn('text-[26px] font-semibold leading-tight tabular-nums tracking-tight', vt)}>{shown}</p>
      <div className="flex min-h-4 flex-wrap items-center gap-x-2 text-xs">
        {d ? (
          d.normal ? (
            <span className="text-muted-foreground">
              {deltaText(d)} · dentro de lo normal
            </span>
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
        {target && <span className="text-muted-foreground">{target}</span>}
        {why && (value != null || valueText) && (
          <Link href={why} className="font-medium text-brand hover:underline">
            ¿Por qué?<span className="sr-only"> ha cambiado {def.label}</span>
          </Link>
        )}
      </div>
      {series && <Sparkline values={series} immatureFrom={immatureFrom} label={def.label} />}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/**
 * Tira de tarjetas como una sola pieza: rejilla que se adapta al ancho de su contenedor (consultas de contenedor), sin los
 * separadores rotos de un flex-wrap.
 */
export function MetricStrip({ children, className, cols = 6 }: { children: React.ReactNode; className?: string; /** Tarjetas de la tira: 6 (2 · 3 · 6 por fila) u 8 (2 · 4 · 8, sin huecos). */ cols?: 6 | 8 }) {
  return (
    <div className={cn('@container rounded-xl border bg-card', className)}>
      <div className={cn('grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border/70 [&>*]:bg-card', cols === 8 ? '@xl:grid-cols-4 @7xl:grid-cols-8' : '@md:grid-cols-3 @3xl:grid-cols-6')}>{children}</div>
    </div>
  );
}
