import 'server-only';

// Cuenta DEMO (SEO v2, 26 dic 2026): datos inventados para probar sin gastar. Dos llaves: el identificador de la cuenta y la
// variable SEO_DEMO=1, que producción no tiene. Una cuenta real nunca es DEMO, aunque la variable esté puesta.
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { tenants } from '@/lib/db/schema';

export const DEMO_SLUG = 'demo-seo-v2';
export const demoEnabled = () => process.env.SEO_DEMO === '1';

const cache = new Map<string, boolean>();
export async function isDemoTenant(tenantId: string): Promise<boolean> {
  const hit = cache.get(tenantId);
  if (hit !== undefined) return hit;
  const [t] = await db.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const is = t?.slug === DEMO_SLUG;
  if (t) cache.set(tenantId, is);
  return is;
}
export async function demoMode(tenantId: string): Promise<'real' | 'demo' | 'bloqueada'> {
  if (!(await isDemoTenant(tenantId))) return 'real';
  return demoEnabled() ? 'demo' : 'bloqueada';
}
