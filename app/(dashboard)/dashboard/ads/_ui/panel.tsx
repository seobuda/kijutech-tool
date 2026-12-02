// Rediseño Ads (E2, docs/ads/REDISENO-ADS.md §3): superficies comunes. Panel = tarjeta con título, acción y pie
// «Ver… →»; SectionLabel = rótulo de sección en mayúsculas pequeñas («RENDIMIENTO», «DIAGNÓSTICO»).
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InfoTip } from '../info-tip';

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h2 className={cn('mb-2 mt-6 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground first:mt-0', className)}>{children}</h2>;
}

export function Panel({
  title,
  icon,
  help,
  action,
  footer,
  className,
  bodyClassName,
  children
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  /** Ayuda «(?)» junto al título. */
  help?: React.ReactNode;
  /** Control a la derecha del título (selector, enlace). */
  action?: React.ReactNode;
  /** Pie: normalmente un enlace «Ver tabla completa». */
  footer?: { href: string; label: string } | React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  const foot =
    footer && typeof footer === 'object' && 'href' in (footer as object) ? (
      <Link href={(footer as { href: string }).href} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
        {(footer as { label: string }).label}
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    ) : (
      (footer as React.ReactNode)
    );
  return (
    <section className={cn('flex min-w-0 flex-col rounded-xl border bg-card', className)}>
      <header className="flex items-center justify-between gap-3 px-4 pb-2 pt-3.5">
        <div className="flex min-w-0 items-center gap-2">
          {icon && <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>}
          <h3 className="truncate text-sm font-semibold">{title}</h3>
          {help && <InfoTip>{help}</InfoTip>}
        </div>
        {action && <div className="shrink-0 text-sm">{action}</div>}
      </header>
      <div className={cn('min-w-0 flex-1 px-4 pb-4', bodyClassName)}>{children}</div>
      {foot && <footer className="border-t px-4 py-2.5">{foot}</footer>}
    </section>
  );
}
