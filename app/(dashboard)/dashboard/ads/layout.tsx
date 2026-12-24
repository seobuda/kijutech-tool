import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { accountViewsCached } from '@/lib/ads/views';
import { AdsNavShell } from './_navigation/nav-shell';
import type { NavAccount } from './_navigation/types';

// Google Ads v2 · marco del módulo. El menú es la columna global de Brain; aquí solo van la línea de datos o, en una cuenta, su barra y sus
// pestañas. Cada página sigue comprobando su permiso: aquí solo se decide qué pestañas se enseñan. Al navegador va lo mínimo de cada cuenta, nunca notas ni campos internos.
export default async function AdsLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePagePermission('view');
  const [isAdmin, accounts] = await Promise.all([
    checkPermission('admin').then((r) => r.ok),
    accountViewsCached(user.tenantId).catch((e) => {
      console.error('[ads] menú: cuentas', e instanceof Error ? e.message : e);
      return null;
    })
  ]);
  const nav: NavAccount[] | null = accounts?.filter((a) => a.tracked).map((a) => ({ id: a.id, name: a.name ?? a.customerIdLabel, customerIdLabel: a.customerIdLabel, accountType: a.accountType, simulated: a.simulated })) ?? null;
  return <AdsNavShell accounts={nav} isAdmin={isAdmin}>{children}</AdsNavShell>;
}
