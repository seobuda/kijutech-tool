// Google Ads · explicación plegable y accesible (U26 de la revisión del 29 nov). Sustituye a las explicaciones que solo
// salían al pasar el ratón (`title`): un <details> nativo se abre con el dedo, con el teclado (Tab + Intro) y lo lee un
// lector de pantalla. Sin estado: sirve en componentes de servidor y de cliente.
import type { ReactNode } from 'react';

export function Explain({ label = 'por qué', children, className = '' }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <details className={`text-xs text-muted-foreground ${className}`}>
      <summary className="cursor-pointer list-none underline decoration-dotted underline-offset-2 hover:text-foreground [&::-webkit-details-marker]:hidden">{label}</summary>
      <div className="mt-0.5 max-w-72 text-left whitespace-normal">{children}</div>
    </details>
  );
}
