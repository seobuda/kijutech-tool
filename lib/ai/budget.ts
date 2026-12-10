import 'server-only';
// Tope DURO de gasto de IA (agencia autónoma, auditoría G4, 11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.4 y
// «Auditoría»). Núcleo IA: lo respetan TODOS los puntos que llaman a un proveedor de IA (callAI, el motor de agentes,
// el resumen de conversaciones, la voz, la transcripción, las capas de clustering y todos los embeddings). Una barrera
// de pruebas (tests/agencia-presupuesto.test.ts) falla si un archivo llama a un proveedor sin pasar por aquí.
//
// - Interruptor `agencia_presupuesto` (Sistema → Automatizaciones; solo lo cambia quien lleva las operaciones). Lo lee
//   el núcleo con readSwitch, sin importar Operaciones. APAGADO (o sin lector registrado) = siempre deja pasar: el
//   comportamiento es idéntico al de antes.
// - Encendido: suma el gasto de ai_jobs del día y del mes (hora de Madrid) y, si llega a un tope, corta con
//   AIBudgetError. No avisa (eso lo hace la tarjeta «Vigía de gasto de IA», ai_budget): corta.
// - Coste NULL (modelo sin precio, voz sin duración…) NO suma cero: se estima (ver estimateJobUsd).
// - Sin exenciones en esta versión (decisión pendiente de Enric, §8 del diseño).
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { readSwitch } from '@/lib/core/capabilities';

export const BUDGET_SWITCH = 'agencia_presupuesto';
export const BUDGET_DEFAULTS = { hardMonthlyUsd: 120, hardDailyUsd: 8 } as const;

/**
 * Estimación para una llamada sin coste guardado. Prudente a propósito: con tokens, al precio del modelo más caro de
 * la lista de respaldo (Opus: 0,005 $ / 0,025 $ por 1.000); sin tokens pero completada (voz, imagen), un céntimo.
 */
export const UNPRICED_USD_PER_1K = { input: 0.005, output: 0.025 } as const;
export const UNPRICED_CALL_USD = 0.01;

export class AIBudgetError extends Error {
  constructor(
    message: string,
    readonly scope: 'dia' | 'mes',
    readonly spentUsd: number,
    readonly capUsd: number
  ) {
    super(message);
    this.name = 'AIBudgetError';
  }
}

export const isBudgetError = (e: unknown): e is AIBudgetError => e instanceof AIBudgetError || (e instanceof Error && e.name === 'AIBudgetError');

/** Coste que cuenta para el tope de una fila de ai_jobs (pura; la consulta SQL hace lo mismo). */
export function estimateJobUsd(row: { estimatedCost: number | string | null; inputTokens: number | null; outputTokens: number | null; status: string }): number {
  if (row.estimatedCost !== null && row.estimatedCost !== undefined && row.estimatedCost !== '') return Number(row.estimatedCost) || 0;
  const tin = row.inputTokens ?? 0;
  const tout = row.outputTokens ?? 0;
  if (tin + tout > 0) return (tin / 1000) * UNPRICED_USD_PER_1K.input + (tout / 1000) * UNPRICED_USD_PER_1K.output;
  return row.status === 'completed' ? UNPRICED_CALL_USD : 0;
}

export type BudgetCaps = { dailyUsd: number; monthlyUsd: number };
export type BudgetVerdict = { ok: true } | { ok: false; scope: 'dia' | 'mes'; spentUsd: number; capUsd: number; reason: string };

const usd = (n: number) => `${n.toFixed(2).replace('.', ',')} $`;

/** ¿Se puede gastar más? (pura). Llegar al tope ya corta (>=). */
export function budgetVerdict(spend: { dayUsd: number; monthUsd: number }, caps: BudgetCaps): BudgetVerdict {
  if (caps.dailyUsd > 0 && spend.dayUsd >= caps.dailyUsd)
    return {
      ok: false,
      scope: 'dia',
      spentUsd: spend.dayUsd,
      capUsd: caps.dailyUsd,
      reason: `Se ha llegado al tope duro de gasto de IA de hoy (${usd(spend.dayUsd)} de ${usd(caps.dailyUsd)}). La IA se para hasta mañana; quien lleva las operaciones puede subir el tope en Sistema → Automatizaciones.`
    };
  if (caps.monthlyUsd > 0 && spend.monthUsd >= caps.monthlyUsd)
    return {
      ok: false,
      scope: 'mes',
      spentUsd: spend.monthUsd,
      capUsd: caps.monthlyUsd,
      reason: `Se ha llegado al tope duro de gasto de IA del mes (${usd(spend.monthUsd)} de ${usd(caps.monthlyUsd)}). La IA se para hasta el mes que viene; quien lleva las operaciones puede subir el tope en Sistema → Automatizaciones.`
    };
  return { ok: true };
}

export function capsFromCfg(cfg: Record<string, unknown>): BudgetCaps {
  const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return { dailyUsd: n(cfg.hardDailyUsd, BUDGET_DEFAULTS.hardDailyUsd), monthlyUsd: n(cfg.hardMonthlyUsd, BUDGET_DEFAULTS.hardMonthlyUsd) };
}

// Reloj inyectable SOLO para pruebas (simulación de un mes, tests/simulacion-mes-agencia.test.ts): el gasto del día y
// del mes se suma con la fecha simulada. Sin reloj (siempre en producción), manda now() de la base, como siempre.
const GC = globalThis as unknown as { __kijuBudgetClock?: (() => Date) | null };
/** Solo para pruebas: fija (o quita, con null) el «ahora» con el que se suma el gasto. Olvida la caché. */
export function _setBudgetClock(fn: (() => Date) | null): void {
  GC.__kijuBudgetClock = fn;
  cache.clear();
}

/** Gasto de IA del día y del mes en hora de Madrid, con el coste NULL estimado. */
export async function getSpend(tenantId: string): Promise<{ dayUsd: number; monthUsd: number; estimatedCalls: number }> {
  const at = GC.__kijuBudgetClock?.() ?? null;
  const nowSql = at ? sql`${at.toISOString()}::timestamptz` : sql`now()`;
  const rows = (await db.execute(sql`
    WITH j AS (
      SELECT (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid') AS local_at, estimated_cost,
             CASE
               WHEN estimated_cost IS NOT NULL THEN estimated_cost::float
               WHEN coalesce(input_tokens, 0) + coalesce(output_tokens, 0) > 0
                 THEN coalesce(input_tokens, 0) / 1000.0 * ${UNPRICED_USD_PER_1K.input} + coalesce(output_tokens, 0) / 1000.0 * ${UNPRICED_USD_PER_1K.output}
               WHEN status = 'completed' THEN ${UNPRICED_CALL_USD}
               ELSE 0
             END AS usd
      FROM ai_jobs
      WHERE tenant_id = ${tenantId}
        AND (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid') >= date_trunc('month', ${nowSql} AT TIME ZONE 'Europe/Madrid')
    )
    SELECT coalesce(sum(usd), 0)::float AS month_usd,
           coalesce(sum(usd) FILTER (WHERE local_at::date = (${nowSql} AT TIME ZONE 'Europe/Madrid')::date), 0)::float AS day_usd,
           count(*) FILTER (WHERE estimated_cost IS NULL AND usd > 0)::int AS estimated
    FROM j`)) as unknown as { month_usd: number; day_usd: number; estimated: number }[];
  const r = rows[0];
  return { dayUsd: Number(r?.day_usd ?? 0), monthUsd: Number(r?.month_usd ?? 0), estimatedCalls: Number(r?.estimated ?? 0) };
}

// Caché corta por cuenta: el interruptor y el gasto se leen como mucho cada 30-60 s (cerca del tope, cada 10 s), para no
// añadir consultas a cada llamada de un bucle de embeddings.
type CacheEntry = { at: number; on: boolean; caps: BudgetCaps; spend: { dayUsd: number; monthUsd: number } | null; spendAt: number };
const G = globalThis as unknown as { __kijuBudgetCache?: Map<string, CacheEntry> };
const cache = (G.__kijuBudgetCache ??= new Map());
const SWITCH_TTL_MS = 30_000;
const SPEND_TTL_MS = 60_000;
const NEAR_TTL_MS = 10_000;

/** Solo para pruebas: olvida lo leído. */
export function _resetBudgetCache(): void {
  cache.clear();
}

/** Igual que assertBudget, pero devuelve el veredicto en vez de lanzar. Nunca lanza por un fallo de lectura. */
export async function checkBudget(tenantId: string): Promise<BudgetVerdict> {
  const now = Date.now();
  let e = cache.get(tenantId);
  if (!e || now - e.at > SWITCH_TTL_MS) {
    const sw = await readSwitch(tenantId, BUDGET_SWITCH);
    e = { at: now, on: sw.on, caps: capsFromCfg(sw.cfg), spend: e?.spend ?? null, spendAt: e?.spendAt ?? 0 };
    if (!sw.on) e.spend = null;
    cache.set(tenantId, e);
  }
  if (!e.on) return { ok: true };
  const ratio = e.spend ? Math.max(e.spend.dayUsd / e.caps.dailyUsd, e.spend.monthUsd / e.caps.monthlyUsd) : 0;
  const ttl = ratio >= 0.9 ? NEAR_TTL_MS : SPEND_TTL_MS;
  if (!e.spend || now - e.spendAt > ttl) {
    try {
      const s = await getSpend(tenantId);
      e.spend = { dayUsd: s.dayUsd, monthUsd: s.monthUsd };
      e.spendAt = now;
    } catch {
      // Sin poder leer el gasto no se corta (fallar en abierto aquí no gasta más que hoy, que no hay tope).
      return { ok: true };
    }
  }
  return budgetVerdict(e.spend!, e.caps);
}

/**
 * Llamar JUSTO ANTES de cualquier petición a un proveedor de IA. Apagado: no hace nada. Encendido y en el tope: lanza
 * AIBudgetError (que no debe disparar la IA de reserva ni reintentos).
 */
export async function assertBudget(tenantId: string): Promise<void> {
  const v = await checkBudget(tenantId);
  if (!v.ok) throw new AIBudgetError(v.reason, v.scope, v.spentUsd, v.capUsd);
}
