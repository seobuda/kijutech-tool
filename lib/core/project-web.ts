import 'server-only';

// Núcleo · la web de un proyecto, para cualquier módulo (antes vivía en SEO; 30 dic 2026).
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, projectAssets } from '@/lib/db/schema';

/** La web del alcance del proyecto (la marcada como principal o la primera). */
export async function projectWebUrl(tenantId: string, projectId: string): Promise<string | null> {
  const rows = await db
    .select({ kind: clientAssets.kind, value: clientAssets.value, isPrimary: clientAssets.isPrimary })
    .from(projectAssets)
    .innerJoin(clientAssets, eq(clientAssets.id, projectAssets.clientAssetId))
    .where(and(eq(projectAssets.projectId, projectId), eq(clientAssets.tenantId, tenantId), inArray(clientAssets.kind, ['web', 'tienda', 'dominio'])));
  const sorted = rows.filter((r) => r.value?.trim()).sort((a, b) => Number(b.kind === 'web') - Number(a.kind === 'web') || Number(b.isPrimary) - Number(a.isPrimary));
  const v = sorted[0]?.value?.trim();
  if (!v) return null;
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}
