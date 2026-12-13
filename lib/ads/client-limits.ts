import 'server-only';
// Director de cuenta (M3; docs/DISENO-DIRECTOR-CUENTA.md, auditoría G2): los límites de Google Ads ACORDADOS de un cliente,
// estructurados, para que Estrategia los compruebe por código sin leer tablas de Ads. Solo lectura. Sin acuerdo
// («provisional»), los importes van a null: el Director no puede fijar un presupuesto que el cliente no ha acordado.
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsDailyCampaign } from '@/lib/db/schema';
import type { ClientAdsLimits } from '@/lib/core/capabilities';
import { latestGoal } from '@/lib/ads/findings-store';

const num = (v: string | null | undefined) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

export async function adsClientLimits(tenantId: string, clientId: string): Promise<ClientAdsLimits | null> {
  const accounts = await db
    .select({ id: adsAccounts.id, currency: adsAccounts.currency })
    .from(adsAccounts)
    .where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.clientId, clientId), eq(adsAccounts.simulated, false)));
  const goal = await latestGoal(tenantId, clientId);
  if (!accounts.length && !goal) return null;
  const agreed = goal?.kind === 'acordado';
  let spend30d: number | null = null;
  if (accounts.length) {
    const from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const [r] = await db
      .select({ cost: sql<string>`coalesce(sum(${adsDailyCampaign.cost}), 0)` })
      .from(adsDailyCampaign)
      .where(and(inArray(adsDailyCampaign.accountId, accounts.map((a) => a.id)), gte(adsDailyCampaign.day, from)));
    spend30d = num(r?.cost);
  }
  return {
    budgetMin: agreed ? num(goal?.budgetMin) : null,
    budgetUsual: agreed ? num(goal?.budgetUsual) : null,
    budgetMax: agreed ? num(goal?.budgetMax) : null,
    cplMax: agreed ? num(goal?.cplMax) : null,
    currency: accounts.find((a) => a.currency)?.currency ?? null,
    agreed,
    spend30d
  };
}
