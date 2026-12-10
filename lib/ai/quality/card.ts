import 'server-only';
// Calidad de la IA (agencia autónoma, fase 2): ficha de calidad por agente. Solo cuentan las revisiones INDEPENDIENTES
// (el juez no es de la misma familia que el modelo que produjo). Núcleo IA, solo lectura.
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiQualityReviews } from '@/lib/db/schema';
import { agreement, detectDrift } from '@/lib/ai/quality/rules';

export type QualityCard = {
  agentKey: string;
  reviews: number;
  avgScore: number | null;
  passedPct: number | null;
  agreementPct: number | null;
  agreementN: number;
  humanApprovedPct: number | null;
  costPerReview: number | null;
  drift: boolean;
};

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** Fichas de todos los agentes con revisiones en los últimos `days` días (más la comparación de deriva a 35 días). */
export async function qualityCards(tenantId: string, days = 30): Promise<QualityCard[]> {
  const since = new Date(Date.now() - Math.max(days, 35) * 86_400_000);
  const rows = await db
    .select({
      agentKey: aiQualityReviews.agentKey,
      score: aiQualityReviews.score,
      passed: aiQualityReviews.passed,
      humanOutcome: aiQualityReviews.humanOutcome,
      judgeDisputed: aiQualityReviews.judgeDisputed,
      independent: aiQualityReviews.independent,
      costUsd: aiQualityReviews.costUsd,
      producerModel: aiQualityReviews.producerModel,
      promptVersion: aiQualityReviews.promptVersion,
      createdAt: aiQualityReviews.createdAt
    })
    .from(aiQualityReviews)
    .where(and(eq(aiQualityReviews.tenantId, tenantId), eq(aiQualityReviews.status, 'hecha'), gte(aiQualityReviews.createdAt, since), sql`${aiQualityReviews.agentKey} IS NOT NULL`));
  const byAgent = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = r.agentKey!;
    if (!byAgent.has(k)) byAgent.set(k, []);
    byAgent.get(k)!.push(r);
  }
  const now = Date.now();
  const inWindow = Date.now() - days * 86_400_000;
  const out: QualityCard[] = [];
  for (const [agentKey, all] of byAgent) {
    const list = all.filter((r) => r.independent && r.createdAt.getTime() >= inWindow);
    const scores = list.map((r) => Number(r.score)).filter((x) => Number.isFinite(x));
    const decided = list.filter((r) => r.humanOutcome);
    const a = agreement(list);
    const costs = list.map((r) => (r.costUsd !== null ? Number(r.costUsd) : null)).filter((x): x is number => x !== null);
    const last7 = all.filter((r) => r.independent && now - r.createdAt.getTime() <= 7 * 86_400_000);
    const prev28 = all.filter((r) => r.independent && now - r.createdAt.getTime() > 7 * 86_400_000 && now - r.createdAt.getTime() <= 35 * 86_400_000);
    const key = (r: (typeof rows)[number]) => `${r.producerModel ?? ''}|${r.promptVersion ?? ''}`;
    const changed = last7.length > 0 && prev28.length > 0 && last7.some((r) => !prev28.some((p) => key(p) === key(r)));
    out.push({
      agentKey,
      reviews: list.length,
      avgScore: avg(scores),
      passedPct: list.length ? list.filter((r) => r.passed).length / list.length : null,
      agreementPct: a.pct,
      agreementN: a.n,
      humanApprovedPct: decided.length ? decided.filter((r) => r.humanOutcome === 'aprobado').length / decided.length : null,
      costPerReview: costs.length ? costs.reduce((s, x) => s + x, 0) / list.length : null,
      drift: detectDrift(avg(last7.map((r) => Number(r.score))), avg(prev28.map((r) => Number(r.score))), changed)
    });
  }
  return out.sort((x, y) => y.reviews - x.reviews);
}
