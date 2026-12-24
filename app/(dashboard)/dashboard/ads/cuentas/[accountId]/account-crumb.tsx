'use client';

// Google Ads · última miga de la cuenta (piloto, P2). La pinta la cabecera persistente (layout): en móvil es la única miga
// visible, así que nombra siempre la cuenta y, fuera del Resumen, la pestaña («Clínica Sol · Términos»). Va en su propio
// archivo porque es de cliente y la cabecera es de servidor.
// Supervisión F4: Next no vuelve a pedir el layout al cambiar de sub-pestaña, así que en una sesión larga la frescura y
// «Sin comprobar» de la cabecera se quedarían viejas. Al cambiar de sub-pestaña, si han pasado más de 10 minutos desde la
// última carga, se refresca una vez. Sin temporizadores.
import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CrumbLabel } from '@/components/app-shell/crumb-label';

/** Las etiquetas de las sub-pestañas (las mismas que `label:` en ads-tabs.tsx; una prueba lo comprueba). */
export const TAB_LABEL: Record<string, string> = { optimizacion: 'Optimización', rendimiento: 'Rendimiento', datos: 'Datos', terminos: 'Términos', planificacion: 'Técnicas y ensayos', mes: 'Mes', acuerdo: 'Acuerdo', tareas: 'Qué hacer', porque: 'Por qué cambia', campanas: 'Campañas', busquedas: 'Búsquedas', informe: 'Informe', revision: 'Revisión', objetivo: 'Objetivo', tecnicas: 'Técnicas y ensayos', integraciones: 'Integraciones' };
const STALE_MS = 10 * 60_000;

/** «{cuenta} · {pestaña}» a partir de la ruta (solo «{cuenta}» en el Resumen). Puro, para las pruebas. */
export function accountCrumbLabel(name: string, pathname: string): string {
  const m = pathname.match(/\/dashboard\/ads\/cuentas\/[^/]+\/([^/?#]+)/);
  const tab = m ? TAB_LABEL[m[1]] : undefined;
  return tab ? `${name} · ${tab}` : name;
}

export function AccountCrumb({ name }: { name: string }) {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const loadedAt = useRef<number | null>(null);
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (loadedAt.current === null) loadedAt.current = Date.now();
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (Date.now() - loadedAt.current > STALE_MS) {
      loadedAt.current = Date.now();
      router.refresh();
    }
  }, [pathname, router]);
  return <CrumbLabel label={accountCrumbLabel(name, pathname)} account={name} />;
}
