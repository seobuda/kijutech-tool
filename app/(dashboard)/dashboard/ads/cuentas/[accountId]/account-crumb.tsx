'use client';

// Google Ads · última miga de la cuenta (piloto, P2). La pinta la cabecera persistente (layout): en móvil es la única miga
// visible, así que nombra siempre la cuenta y, fuera del Resumen, la pestaña («Clínica Sol · Términos»). Va en su propio
// archivo porque es de cliente y la cabecera es de servidor.
import { usePathname } from 'next/navigation';
import { CrumbLabel } from '@/components/app-shell/crumb-label';

const TAB_LABEL: Record<string, string> = { datos: 'Datos', terminos: 'Términos', planificacion: 'Planificación', mes: 'Mes e informe', acuerdo: 'Acuerdo' };

/** «{cuenta} · {pestaña}» a partir de la ruta (solo «{cuenta}» en el Resumen). Puro, para las pruebas. */
export function accountCrumbLabel(name: string, pathname: string): string {
  const m = pathname.match(/\/dashboard\/ads\/cuentas\/[^/]+\/([^/?#]+)/);
  const tab = m ? TAB_LABEL[m[1]] : undefined;
  return tab ? `${name} · ${tab}` : name;
}

export function AccountCrumb({ name }: { name: string }) {
  const pathname = usePathname() ?? '';
  return <CrumbLabel label={accountCrumbLabel(name, pathname)} />;
}
