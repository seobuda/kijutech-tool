import 'server-only';
// Google Ads · pantallas con id para las pruebas «pantallas-*» tras el despliegue (3 dic 2026). SOLO en la cuenta de pruebas
// (la pasa el núcleo): una cuenta simulada vacía, sin seguir ni vincular (no descarga nada ni sale a Google), y las pestañas
// de su ficha. Las pantallas se pintan con sus estados vacíos: si alguna revienta, el despliegue vuelve atrás.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts } from '@/lib/db/schema';

export const SMOKE_CUSTOMER_ID = '0000000001';
// Tanda 2 del piloto PA-PRES-01 (3 dic 2026): también las vistas que no son la de por defecto de Términos, Mes e informe
// y Planificación (`?vista=`), para que el despliegue las abra todas.
export const ACCOUNT_TABS = [
  '',
  '/rendimiento',
  '/datos',
  '/terminos',
  '/terminos?vista=explorar',
  '/terminos?vista=listas',
  '/planificacion', // dirección antigua de «Técnicas y ensayos»: debe seguir abriendo
  '/planificacion?vista=dinero',
  '/tecnicas',
  '/tecnicas?vista=dinero',
  '/tecnicas?vista=cliente',
  '/tecnicas?vista=resultados',
  '/tecnicas?vista=ajustes',
  '/mes',
  '/mes?vista=informe',
  '/acuerdo',
  '/porque'
];

export async function adsSmokeRoutes(simTenantId: string): Promise<string[]> {
  let [a] = await db.select({ id: adsAccounts.id }).from(adsAccounts).where(and(eq(adsAccounts.tenantId, simTenantId), eq(adsAccounts.customerId, SMOKE_CUSTOMER_ID))).limit(1);
  if (!a) {
    [a] = await db
      .insert(adsAccounts)
      .values({ tenantId: simTenantId, customerId: SMOKE_CUSTOMER_ID, name: 'Cuenta de pruebas (vacía)', simulated: true, tracked: false })
      .onConflictDoNothing()
      .returning({ id: adsAccounts.id });
    if (!a) [a] = await db.select({ id: adsAccounts.id }).from(adsAccounts).where(and(eq(adsAccounts.tenantId, simTenantId), eq(adsAccounts.customerId, SMOKE_CUSTOMER_ID))).limit(1);
  }
  return a ? ACCOUNT_TABS.map((t) => `/dashboard/ads/cuentas/${a.id}${t}`) : [];
}
