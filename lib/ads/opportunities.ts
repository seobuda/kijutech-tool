import type { PlanItemView } from '@/lib/ads/plan-views';
import { PPC_IDS } from '@/lib/ads/ppc-types';

export type Opportunity = { item: PlanItemView; reason: string | null };

type Measurement = 'ok' | 'unknown' | 'broken';

function blockReason(f: PlanItemView, measurement: Measurement): string | null {
  if (measurement === 'broken' || f.measurementIssue) return 'Revisa la medición antes de cambiar la campaña.';
  if (measurement === 'unknown') return 'No se ha podido verificar la medición.';
  if (f.changedSincePlan) return 'Hay cambios posteriores al análisis. Comprueba el historial y rehace la revisión.';
  if (f.blockedUntil) return 'En espera hasta ' + f.blockedUntil.slice(0,10);
  if (!f.operations?.some(op=>op.practiceHref && PPC_IDS.some(n=>n===op.id))) return 'Requiere revisión manual.';
  return null;
}

export function opportunities(
  items: PlanItemView[],
  measurement: 'ok' | 'unknown' | 'broken',
): Opportunity[] {
  const ready: Opportunity[] = [];
  const blocked: Opportunity[] = [];
  for (const item of items) {
    if (item.kind !== 'propuesta' || item.status !== 'mal' || item.response || item.appliedAt) continue;
    const reason = blockReason(item, measurement);
    (reason === null ? ready : blocked).push({ item, reason });
  }
  return [...ready, ...blocked];
}

type SpendRow = Record<string, unknown>;

// Filas con gasto positivo y exactamente cero conversiones, por coste descendente.
// No muta la entrada; orden estable ante empates.
export function spendWithoutConversions<T extends SpendRow>(rows: readonly T[]): T[] {
  return rows
    .filter(
      (r): r is T & { cost: number } =>
        typeof r.cost === 'number' &&
        Number.isFinite(r.cost) &&
        r.cost > 0 &&
        r.conversions === 0,
    )
    .map((r, i) => ({ r, i }))
    .sort((a, b) => b.r.cost - a.r.cost || a.i - b.i)
    .map(({ r }) => r);
}
