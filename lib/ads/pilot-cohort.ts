import { isStage, MIN_COVERAGE, QUALITY_MIN_MARKED } from '@/lib/ads/lead-rules';

export type CohortLead = { day: string; campaign: string | null; stage: string };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function cohort(leads: CohortLead[], campaigns: string[], from: string, to: string, spend: number | null) {
  const out = { total: 0, marked: 0, qualified: 0, sales: 0, cpq: null as number | null, cps: null as number | null, limited: true };
  if (!Array.isArray(leads) || !Array.isArray(campaigns) || !DATE.test(from) || !DATE.test(to) || from > to) return out;
  const only = new Set(campaigns);
  for (const l of leads) {
    if (!l || typeof l.day !== 'string' || !DATE.test(l.day) || l.day < from || l.day > to) continue;
    if (only.size > 0 && (l.campaign === null || !only.has(l.campaign))) continue;
    out.total++;
    if (!isStage(l.stage) || l.stage === 'nuevo') continue;
    out.marked++;
    if (l.stage === 'cualificado' || l.stage === 'venta') out.qualified++;
    if (l.stage === 'venta') out.sales++;
  }
  out.limited = out.marked < QUALITY_MIN_MARKED || out.total === 0 || out.marked / out.total < MIN_COVERAGE;
  if (out.limited || typeof spend !== 'number' || !Number.isFinite(spend) || spend < 0) return out;
  if (out.qualified > 0) out.cpq = r2(spend / out.qualified);
  if (out.sales > 0) out.cps = r2(spend / out.sales);
  return out;
}
