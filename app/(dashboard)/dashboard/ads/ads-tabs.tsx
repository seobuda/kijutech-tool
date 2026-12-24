'use client';

// Google Ads · navegación propia del módulo (U16). Pestañas del módulo (Hoy · Cartera · Leads · Aprendizaje · Ajustes) y,
// dentro de una cuenta, sus sub-pestañas (Resumen · Datos · Términos · Planificación · Mes · Acuerdo). Solo enlaces: los permisos
// los sigue comprobando cada página en el servidor; «Ajustes» se enseña solo a un administrador porque su página lo exige.
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { SlidersHorizontal, BarChart3, BookOpenCheck, Briefcase, CalendarRange, Compass, Handshake, Inbox, LayoutDashboard, ListFilter, Settings2, Table2, UserRoundCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { hasPeriod, periodQuery, withPeriod } from '@/lib/ads/periodo';
import { TabRowFrame, useTabRow } from './view-tabs';

const BASE = '/dashboard/ads';
type Tab = { href: string; label: string; icon: typeof Inbox; active: (path: string) => boolean };
const under = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

// ADS-17-FRANJA (17 dic 2026): en móvil la fila se desplaza en horizontal; la activa se trae a la vista moviendo solo la
// fila (nunca la página) y un degradado en cada borde avisa de que hay más pestañas. Misma pieza que las vistas.
function Tabs({ tabs, label, small }: { tabs: Tab[]; label: string; small?: boolean }) {
  const path = usePathname() ?? '';
  const { rowRef, activeRef, edges } = useTabRow(path);
  return (
    <TabRowFrame edges={edges}>
      <nav ref={rowRef} aria-label={label} className="relative -mx-1 flex gap-1 overflow-x-auto overscroll-x-contain border-b px-1">
        {tabs.map((t) => {
          const active = t.active(path);
          return (
            <Link
              key={t.href}
              ref={active ? activeRef : undefined}
              href={t.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                '-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                small ? 'py-1.5 text-[13px]' : 'py-2 text-sm',
                active ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              <t.icon className="size-4" aria-hidden /> {t.label}
            </Link>
          );
        })}
      </nav>
    </TabRowFrame>
  );
}

/** Pestañas del módulo. Una cuenta y sus pantallas cuelgan de Cartera; un hallazgo, de Hoy. */
export function AdsModuleTabs({ isAdmin }: { isAdmin: boolean }) {
  const tabs: Tab[] = [
    { href: BASE, label: 'Hoy', icon: Inbox, active: (p) => p === BASE || under(p, `${BASE}/hallazgos`) },
    { href: `${BASE}/cartera`, label: 'Cartera', icon: Briefcase, active: (p) => under(p, `${BASE}/cartera`) || under(p, `${BASE}/cuentas`) },
    { href: `${BASE}/leads`, label: 'Leads', icon: UserRoundCheck, active: (p) => under(p, `${BASE}/leads`) },
    { href: `${BASE}/aprendizaje`, label: 'Aprendizaje', icon: BookOpenCheck, active: (p) => under(p, `${BASE}/aprendizaje`) }
  ];
  if (isAdmin) tabs.push({ href: `${BASE}/ajustes`, label: 'Ajustes', icon: Settings2, active: (p) => under(p, `${BASE}/ajustes`) });
  return <Tabs tabs={tabs} label="Secciones de Google Ads" />;
}

/** Sub-pestañas de una cuenta. «Resumen» es la ficha; el resto, sus pantallas propias. */
export function AdsAccountTabs({ accountId }: { accountId: string }) {
  const root = `${BASE}/cuentas/${accountId}`;
  // Selector de fechas (4 dic 2026): el periodo elegido viaja entre las pantallas que lo usan (Resumen, Rendimiento y
  // Datos). Sin periodo en la URL no se añade nada y cada pantalla abre con el suyo de partida.
  const search = useSearchParams();
  const raw = { p: search?.get('p') ?? undefined, desde: search?.get('desde') ?? undefined, hasta: search?.get('hasta') ?? undefined, comparar: search?.get('comparar') ?? undefined };
  const pq = hasPeriod(raw) ? periodQuery(raw) : null;
  const withDates = new Set(['Resumen', 'Optimización', 'Rendimiento', 'Datos']);
  const tabs: Tab[] = [
    // El «¿por qué?» de una cifra cuelga del Resumen (no es una pestaña, §9): mantiene «Resumen» marcado.
    { href: root, label: 'Resumen', icon: LayoutDashboard, active: (p) => p === root || under(p, `${root}/porque`) || under(p, `${root}/integraciones`) },
    { href: `${root}/optimizacion`, label: 'Optimización', icon: SlidersHorizontal, active: (p) => under(p, `${root}/optimizacion`) },
    // Rediseño E7: la mesa de trabajo por campaña, grupo, palabra clave y anuncio.
    { href: `${root}/rendimiento`, label: 'Rendimiento', icon: BarChart3, active: (p) => under(p, `${root}/rendimiento`) },
    { href: `${root}/datos`, label: 'Datos', icon: Table2, active: (p) => under(p, `${root}/datos`) },
    { href: `${root}/terminos`, label: 'Términos', icon: ListFilter, active: (p) => under(p, `${root}/terminos`) },
    { href: `${root}/tecnicas`, label: 'Técnicas y ensayos', icon: Compass, active: (p) => under(p, `${root}/tecnicas`) || under(p, `${root}/planificacion`) },
    { href: `${root}/mes`, label: 'Mes e informe', icon: CalendarRange, active: (p) => under(p, `${root}/mes`) },
    { href: `${root}/acuerdo`, label: 'Acuerdo', icon: Handshake, active: (p) => under(p, `${root}/acuerdo`) }
  ];
  return <Tabs tabs={pq ? tabs.map((t) => (withDates.has(t.label) ? { ...t, href: withPeriod(t.href, pq) } : t)) : tabs} label="Pantallas de la cuenta" small />;
}
