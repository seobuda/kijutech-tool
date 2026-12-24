import { z } from 'zod';
import { type MoneyState } from '@/lib/ads/ppc-money';
import { runQuery, type AdsConnection } from '@/lib/ads/client';
import { execq } from '@/lib/ads/queries';

type State = MoneyState & { name: string };
const fail = (m: string): never => { throw new Error(`Lectura de presupuestos bloqueada: ${m}`); };
const Micros = z.string().regex(/^(0|[1-9]\d*)$/).transform(Number).refine(Number.isSafeInteger);
const Id = z.string().regex(/^[1-9]\d{0,18}$/);
const Count = z.union([z.string().regex(/^\d+$/).transform(Number), z.number().int().nonnegative()]);

const BudgetRow = z.object({
  campaign: z.object({
    id: Id, resourceName: z.string(), name: z.string(), status: z.enum(['ENABLED', 'PAUSED']), campaignBudget: z.string(),
    biddingStrategyType: z.string(), biddingStrategy: z.string().optional(), biddingStrategySystemStatus: z.string().optional(),
    maximizeConversions: z.object({ targetCpaMicros: Micros.optional() }).optional(),
    targetCpa: z.object({ targetCpaMicros: Micros.optional() }).optional(),
  }),
  campaignBudget: z.object({ resourceName: z.string(), amountMicros: Micros, explicitlyShared: z.boolean(), referenceCount: Count, period: z.string() }),
});
const SpendRow = z.object({ metrics: z.object({ costMicros: Micros }) });
const ConvRow = z.object({ campaign: z.object({ id: Id }), metrics: z.object({ conversions: z.number().finite().nonnegative() }) });

const parse = <T>(schema: z.ZodType<T,z.ZodTypeDef,unknown>, rows: unknown, what: string): T[] => {
  if (!Array.isArray(rows)) return fail(`${what} sin filas válidas`);
  return rows.map(r => { const p = schema.safeParse(r); return p.success ? p.data : fail(`${what} con datos inválidos`); });
};

function remainingDays(today: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  if (!m) return fail('fecha de cuenta inválida');
  const y = +m[1], mo = +m[2], d = +m[3], dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) fail('fecha de cuenta inexistente');
  return new Date(Date.UTC(y, mo, 0)).getUTCDate() - d + 1;
}

export async function readMoney(conn: AdsConnection, customer: string, today: string): Promise<{ all: MoneyState[]; spent: number; days: number; conversions: Record<string, number> }> {
  if (typeof customer !== 'string' || !/^(?!0{10}$)\d{10}$/.test(customer)) fail('cliente inválido');
  const days = remainingDays(today);
  const budgets = parse(BudgetRow, await runQuery(conn, customer, execq('exec_snapshot_budgets',
    "SELECT campaign.id, campaign.resource_name, campaign.name, campaign.status, campaign.campaign_budget, campaign.bidding_strategy_type, campaign.bidding_strategy, campaign.bidding_strategy_system_status, campaign.maximize_conversions.target_cpa_micros, campaign.target_cpa.target_cpa_micros, campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared, campaign_budget.reference_count, campaign_budget.period FROM campaign WHERE campaign.status IN ('ENABLED','PAUSED') LIMIT 1001"), { person: true }), 'presupuestos');
  if (budgets.length > 1000) fail('demasiadas campañas para una lectura completa');
  const seen = new Set<string>();
  const all: State[] = budgets.map(({ campaign: c, campaignBudget: b }) => {
    if (seen.has(c.id)) fail('campaña duplicada');
    seen.add(c.id);
    if (c.resourceName !== `customers/${customer}/campaigns/${c.id}` || c.campaignBudget !== b.resourceName) fail('referencias incoherentes');
    const bm = new RegExp(`^customers/${customer}/campaignBudgets/([1-9]\\d{0,18})$`).exec(b.resourceName);
    if (!bm) return fail('presupuesto de otra cuenta');
    const daily = b.period === 'DAILY';
    const cpaMicros = c.targetCpa?.targetCpaMicros ?? c.maximizeConversions?.targetCpaMicros ?? 0;
    return {
      id: c.id, budgetId: bm[1], name: c.name,
      // No se puede proyectar gasto diario en campañas con un presupuesto total.
      daily: b.amountMicros / 1_000_000, status: c.status, dailyBudget:daily,
      shared: b.explicitlyShared || b.referenceCount !== 1, strategy: c.biddingStrategyType,
      learning: !c.biddingStrategySystemStatus || /LEARNING|UNKNOWN|UNSPECIFIED/.test(c.biddingStrategySystemStatus), portfolio: !!c.biddingStrategy,
      cpa: cpaMicros / 1_000_000,
    };
  });
  const spendRows = parse(SpendRow, await runQuery(conn, customer, execq('exec_snapshot_budgets',
    'SELECT metrics.cost_micros FROM customer WHERE segments.date DURING THIS_MONTH'), { person: true }), 'gasto');
  if (spendRows.length !== 1) fail('gasto mensual ambiguo');
  const spent = Math.ceil((spendRows[0]?.metrics.costMicros ?? 0) / 10_000) / 100;
  const convRows = parse(ConvRow, await runQuery(conn, customer, execq('exec_snapshot_budgets',
    "SELECT campaign.id, metrics.conversions FROM campaign WHERE campaign.status IN ('ENABLED','PAUSED') AND segments.date DURING LAST_30_DAYS"), { person: true }), 'conversiones');
  const conversions: Record<string, number> = {};
  for (const r of convRows) {
    if (!seen.has(r.campaign.id) || r.campaign.id in conversions) fail('conversiones duplicadas o de campaña desconocida');
    conversions[r.campaign.id] = r.metrics.conversions;
  }
  all.sort((a,b)=>a.id.localeCompare(b.id));
  return { all, spent, days, conversions };
}
