// Google Ads · reparto de la salud de la cartera (4 dic 2026): cuántas cuentas hay en cada nivel (mal, sin comprobar,
// vigilar, bien) en una barra apilada con su leyenda. Lo usan el panel de la Cartera y la franja de Hoy. El color nunca va
// solo: cada tramo lleva su número y su palabra, y la barra, su texto alternativo. Presentación pura, sin estado.
import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { HealthLevel } from '@/lib/ads/cartera-health';
import { HEALTH_LEVELS, HEALTH_WORD, type HealthSummary } from '@/lib/ads/cartera-rules';

/** Punto de color de cada nivel de salud (también lo usa la tabla de la Cartera). */
export const HEALTH_DOT: Record<HealthLevel, string> = { mal: 'bg-destructive', sin_comprobar: 'bg-muted-foreground/80', vigilar: 'bg-warning-strong', bien: 'bg-success' };

export function HealthSplit({ summary, className }: { summary: HealthSummary; className?: string }) {
  const { counts, pct, total } = summary;
  const label = `Salud de ${total} cuenta${total === 1 ? '' : 's'}: ${HEALTH_LEVELS.map((l) => `${counts[l]} ${HEALTH_WORD[l]}`).join(', ')}`;
  return (
    <div className={cn('space-y-2', className)}>
      <div role="img" aria-label={label} className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
        {HEALTH_LEVELS.map((l) => (pct[l] > 0 ? <span key={l} className={cn('h-full', HEALTH_DOT[l])} style={{ width: `${pct[l]}%` }} /> : null))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {HEALTH_LEVELS.map((l) => (
          <li key={l} className="flex items-center gap-1.5">
            <span className={cn('size-2.5 rounded-full', HEALTH_DOT[l])} aria-hidden />
            <span className="font-semibold tabular-nums">{counts[l]}</span>
            <span className="text-muted-foreground">{HEALTH_WORD[l]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Las cuentas que necesitan atención, las peores primero, con su nivel en palabra y sus motivos. */
export function HealthAttention({ summary, max = 5, href, moreHint }: { summary: HealthSummary; max?: number; href: (accountId: string) => string; /** Qué hacer para ver el resto («ordena la tabla por «Salud»»). */ moreHint?: string }) {
  const { ranked } = summary;
  if (ranked.length === 0) return <p className="text-sm text-muted-foreground">Ninguna: todas las cuentas están bien.</p>;
  return (
    <ol className="space-y-1.5 text-sm">
      {ranked.slice(0, max).map(({ r, h }) => (
        <li key={r.accountId} className="flex flex-wrap items-baseline gap-x-2">
          <span className={cn('size-2 shrink-0 translate-y-[-1px] rounded-full', HEALTH_DOT[h.level])} aria-hidden />
          <Link href={href(r.accountId)} className="inline-flex min-h-6 items-center font-medium underline-offset-2 hover:underline">
            {r.name}
          </Link>
          <span className="text-xs text-muted-foreground">
            {h.label}
            {h.reasons.length ? ` · ${h.reasons.slice(0, 3).join('; ')}` : ''}
          </span>
        </li>
      ))}
      {ranked.length > max && (
        <li className="text-xs text-muted-foreground">
          y {ranked.length - max} más{moreHint ? `: ${moreHint}` : ''}.
        </li>
      )}
    </ol>
  );
}
