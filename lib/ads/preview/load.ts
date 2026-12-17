import 'server-only';

// Módulo Google Ads · ensayo de cambios (ADS-17-EXECUI). Cargador del servidor: lee de lo GUARDADO (sin llamar a Google)
// la cuenta de ESA organización, sus campañas, presupuestos, la revisión abierta y los límites del acuerdo del cliente, y
// arma el contexto del ensayo. Quien llama ya comprobó el permiso. Toda consulta va filtrada por organización y cuenta.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsBudgets, adsCampaigns } from '@/lib/db/schema';
import { getAccount } from '@/lib/ads/store';
import * as ps from '@/lib/ads/plan-store';
import { CAP_LABEL } from '@/lib/ads/plan-rules';
import { adsClientLimits } from '@/lib/ads/client-limits';
import { buildRehearsal, type RawAccount, type RawProposal, type RehearsalContext } from '@/lib/ads/preview/build';
import { exampleAccount } from '@/lib/ads/preview/example';
import type { RehearsalSource } from '@/lib/ads/preview/contract';

const num = (v: string | null | undefined) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const strs = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

/** Contexto con los datos reales de la cuenta, o null si la cuenta no es de esta organización. */
export async function loadRealRehearsal(tenantId: string, accountId: string): Promise<RehearsalContext | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc || acc.tenantId !== tenantId) return null;
  const [camps, budgets, review] = await Promise.all([
    db.select().from(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, acc.id))),
    db.select().from(adsBudgets).where(and(eq(adsBudgets.tenantId, tenantId), eq(adsBudgets.accountId, acc.id))),
    ps.currentReview(tenantId, acc.id)
  ]);
  const items = review ? await ps.listItems(tenantId, review.id) : [];
  const limits = acc.clientId ? await adsClientLimits(tenantId, acc.clientId) : null;

  // Manos quietas: cualquier elemento de la revisión con «bloqueado hasta» deja quietas sus campañas.
  const locks = new Map<string, string>();
  const proposals: RawProposal[] = [];
  for (const it of items) {
    const ev = (it.evidence ?? {}) as Record<string, unknown>;
    const campsOf = strs(ev.campaignNativeIds);
    if (typeof ev.blockedUntil === 'string') for (const id of campsOf) if (!locks.has(id) || locks.get(id)! < ev.blockedUntil) locks.set(id, ev.blockedUntil);
    proposals.push({ id: it.id, capability: it.capability, capLabel: CAP_LABEL[it.capability] ?? it.capability, title: it.title, risk: it.risk, status: it.status, lines: strs(ev.lines), campaignNativeIds: campsOf });
  }

  const seen = camps.map((c) => c.lastSeenAt.getTime()).filter(Number.isFinite);
  const raw: RawAccount = {
    source: 'real',
    simulated: acc.simulated,
    scope: { tenantId, clientId: acc.clientId, accountId: acc.id, customerId: acc.customerId },
    currency: acc.currency,
    capturedAt: new Date(seen.length ? Math.max(...seen) : Date.now()).toISOString(),
    // Lo guardado no es una lectura en vivo: el motor lo degrada a «a mano».
    live: false,
    campaigns: camps.map((c) => ({
      nativeId: c.nativeId,
      name: c.name,
      status: c.status,
      channelType: c.channelType,
      biddingStrategyType: c.biddingStrategyType,
      portfolio: Boolean(c.biddingStrategyNativeId),
      budgetNativeId: c.budgetNativeId,
      targetCpa: num(c.targetCpa),
      schedule: (c.adSchedule ?? null)?.map((s) => ({ day: s.day, startHour: s.startHour, startMinute: s.startMinute, endHour: s.endHour, endMinute: s.endMinute })) ?? null,
      lockedUntil: locks.get(c.nativeId) ?? null
    })),
    budgets: budgets.map((b) => ({ nativeId: b.nativeId, amount: num(b.amount), period: b.period, shared: b.explicitlyShared || (b.referenceCount ?? 0) > 1 })),
    adGroups: [],
    proposals,
    limits: limits ? { agreed: limits.agreed, monthlyBudgetMax: limits.budgetMax, cplMax: limits.cplMax } : { agreed: false, monthlyBudgetMax: null, cplMax: null }
  };
  return buildRehearsal(raw);
}

/** Contexto de la fuente pedida. El ejemplo no lee nada de la base de datos. */
export async function loadRehearsal(tenantId: string, accountId: string, source: RehearsalSource, now: Date = new Date()): Promise<RehearsalContext | null> {
  if (source === 'ejemplo') return buildRehearsal(exampleAccount(now));
  if (source !== 'real') return null;
  return loadRealRehearsal(tenantId, accountId);
}
