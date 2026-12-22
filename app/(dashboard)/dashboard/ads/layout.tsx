import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { accountViewsCached } from '@/lib/ads/views';
import { day } from '@/lib/ads/format';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { IMMATURE_DAYS } from '@/lib/ads/periodo';
import { AdsNavShell } from './_navigation/nav-shell';
import type { NavAccount } from './_navigation/types';

// Google Ads v2 · marco del módulo: menú lateral con dos modos (ESPECIFICACION §3). Cada página sigue comprobando su permiso;
// aquí solo se decide qué entradas se enseñan. Al navegador va lo mínimo de cada cuenta, nunca notas ni campos internos.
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
  // Último día maduro de la agencia: ayer menos los días que aún reciben leads (R2).
  const matureDay = day(addDays(zonedParts(new Date(), 'Europe/Madrid').date, -(IMMATURE_DAYS + 1)));
  return <AdsNavShell accounts={nav} isAdmin={isAdmin} matureDay={matureDay}>{children}</AdsNavShell>;
}
