// Google Ads · sección con la explicación detrás de un «(?)» (1 dic 2026, petición de Enric). Mismas props que `Section`
// de components/ui/page (que no se toca: es compartido con el resto del panel); `description` pasa a la ayuda junto al
// título en vez de ocupar una línea entera. `summary` es la excepción: una línea corta que sí se ve (un dato, no una
// explicación). Sin estado: sirve en servidor y en cliente.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { InfoTip } from './info-tip';
import { PageHeader as BasePageHeader } from '@/components/ui/page';
import type React from 'react';

export function Section({
  title,
  description,
  summary,
  actions,
  className,
  children
}: {
  title?: ReactNode;
  description?: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('rounded-xl border bg-card shadow-xs', className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div className="min-w-0">
            {title && (
              // El «(?)» va al lado del título, no dentro: así el lector de pantalla no lo lee como parte del encabezado.
              <div className="flex items-center gap-1.5">
                <h2 className="text-[15px] font-semibold">{title}</h2>
                {description && <InfoTip label="Para qué sirve esta sección">{description}</InfoTip>}
              </div>
            )}
            {summary && <p className="mt-0.5 text-sm text-muted-foreground">{summary}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

/** Cabecera de página de Ads: la explicación de la pantalla va en el «(?)» junto al título (misma petición). */
export function PageHeader({ title, description, ...rest }: React.ComponentProps<typeof BasePageHeader>) {
  return (
    <BasePageHeader
      {...rest}
      title={
        description ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{title}</span>
            <InfoTip label="Para qué sirve esta pantalla" className="size-6">
              {description}
            </InfoTip>
          </span>
        ) : (
          title
        )
      }
    />
  );
}
