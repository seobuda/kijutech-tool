// Tira de cifras del proyecto SEO (13 dic 2026, diseño §3.3). Misma anatomía que la tira del panel de Ads (etiqueta de 12 px,
// cifra de 24 px, comparación de 12 px), pero propia del SEO: un módulo no importa las piezas de otro (barreras de arquitectura).
// La comparación es honesta: con una base menor de 30 dice «sin comparación» en vez de un porcentaje engañoso.
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, CircleDashed, Minus } from 'lucide-react';
import { honestDelta } from '@/components/ui/kpi';
import { cn } from '@/lib/utils';

export type Figure = {
  label: string;
  /** null = no hay dato: se pinta «—» y el motivo en `state`. */
  value: string | null;
  now?: number | null;
  prev?: number | null;
  /** Texto bajo la cifra cuando no hay comparación (p. ej. «11 el mes anterior»). */
  sub?: string | null;
  /** Motivo de que no haya dato (p. ej. «sin Search Console»), en gris con icono. */
  state?: string | null;
  tone?: 'grave' | null;
  href?: string;
};

function Delta({ now, prev }: { now: number; prev: number | null | undefined }) {
  const d = honestDelta(now, prev);
  if (!d) return <span className="text-muted-foreground">sin comparación</span>;
  const Icon = d.pct === 0 ? Minus : d.pct > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex items-center gap-0.5 font-medium tabular-nums', d.good === null ? 'text-muted-foreground' : d.good ? 'text-success' : 'text-destructive')}>
      <Icon className="size-3.5" aria-hidden />
      {d.pct > 0 ? '+' : ''}
      {d.pct} %
    </span>
  );
}

export function FigureStrip({ figures }: { figures: Figure[] }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3 lg:grid-cols-5" data-tira-cifras>
      {figures.map((f) => {
        const body = (
          <>
            <span className="text-xs text-muted-foreground">{f.label}</span>
            <span className={cn('text-2xl font-semibold tabular-nums', f.value === null && 'text-muted-foreground', f.tone === 'grave' && 'text-destructive')}>{f.value ?? '—'}</span>
            <span className="text-xs">
              {f.value === null ? (
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <CircleDashed className="size-3.5" aria-hidden />
                  {f.state ?? 'sin datos'}
                </span>
              ) : f.now != null ? (
                <Delta now={f.now} prev={f.prev} />
              ) : (
                <span className="text-muted-foreground">{f.sub ?? ' '}</span>
              )}
            </span>
          </>
        );
        const cls = 'flex flex-col gap-1 bg-card px-4 py-3';
        return f.href ? (
          <Link key={f.label} href={f.href} className={cn(cls, 'transition-colors hover:bg-accent')}>
            {body}
          </Link>
        ) : (
          <div key={f.label} className={cls}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
