// Google Ads · plegado con resumen (piloto PA-PRES-01; antes vivía dentro de cuentas/[accountId]/page.tsx). Lo que se
// consulta de vez en cuando va cerrado, y cerrado se lee su `summary` (cuántos, qué hay): nunca un título mudo. Sin
// estado: sirve en servidor y en cliente. `data-plegado` deja que las pruebas cuenten los plegados de cada bloque.
import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Fold({
  id,
  title,
  summary,
  children,
  block,
  className,
  initiallyOpen
}: {
  id?: string;
  title: ReactNode;
  /** Lo que se lee con el plegado cerrado. Obligatorio. */
  summary: ReactNode;
  children: ReactNode;
  /** Si el plegado es un bloque de primer nivel de la vista (y no la evidencia dentro de otro bloque). */
  block?: boolean;
  className?: string;
  initiallyOpen?: boolean;
}) {
  return (
    <details open={initiallyOpen} id={id} data-plegado="" data-bloque={block ? (id ?? '') : undefined} className={cn('group scroll-mt-32 rounded-xl border bg-card shadow-xs', className)}>
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-5 py-3 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-[15px] font-semibold">{title}</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">{summary}</span>
        </span>
        <ChevronDown className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t p-5">{children}</div>
    </details>
  );
}
