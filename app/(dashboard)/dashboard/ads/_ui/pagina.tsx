// Google Ads · contenedor de página con el ancho del módulo. Sustituye aquí al `PageContainer` general (más ancho y con otro margen),
// que dejaba las pantallas sin alinear con la cabecera. Conserva su espacio vertical. Sin estado: vale en servidor y en cliente.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ANCHO_ADS, LECTURA_ADS } from './ancho';

export function PaginaAds({ children, className, lectura }: { children: ReactNode; className?: string; lectura?: boolean }) {
  if (!lectura) return <div className={cn(ANCHO_ADS, 'py-6 lg:py-8', className)}>{children}</div>;
  return (
    <div className={cn(ANCHO_ADS, 'py-6 lg:py-8')}>
      <div className={cn(LECTURA_ADS, className)}>{children}</div>
    </div>
  );
}
