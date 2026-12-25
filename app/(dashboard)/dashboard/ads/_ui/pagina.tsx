// Google Ads · contenedor de página con el ancho del módulo. Sustituye aquí al `PageContainer` general (más ancho y con otro margen),
// que dejaba las pantallas sin alinear con la cabecera. Conserva su espacio vertical. Sin estado: vale en servidor y en cliente.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ANCHO_ADS, LECTURA_ADS } from './ancho';

/** `dentro`: la página va montada dentro de otra, que ya pone el ancho y los márgenes. */
export function PaginaAds({ children, className, lectura, dentro }: { children: ReactNode; className?: string; lectura?: boolean; dentro?: boolean }) {
  if (dentro) return <div className={className}>{children}</div>;
  if (!lectura) return <div className={cn(ANCHO_ADS, 'py-6 lg:py-8', className)}>{children}</div>;
  return (
    <div className={cn(ANCHO_ADS, 'py-6 lg:py-8')}>
      <div className={cn(LECTURA_ADS, className)}>{children}</div>
    </div>
  );
}
