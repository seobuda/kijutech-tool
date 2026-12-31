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
export const BUDGET_DEFAULTS = { hardMonthlyUsd: 150, hardDailyUsd: 12 } as const;

/**
 * Estimación para una llamada sin coste guardado. Prudente a propósito: con tokens, al precio del modelo más caro de
 * la lista de respaldo (Opus: 0,005 $ / 0,025 $ por 1.000); sin tokens pero completada (voz, imagen), un céntimo.
 */
export const UNPRICED_USD_PER_1K = { input: 0.005, output: 0.025 } as const;
export const UNPRICED_CALL_USD = 0.01;

/**
 * Llamadas EN CURSO (tanda 2, decisión (b) del informe de la noche del 11 dic): una fila de ai_jobs en «processing» o
 * «pending», sin coste ni tokens todavía, creada en los últimos INFLIGHT_WINDOW_MIN minutos (el gateway corta una
 * llamada a los 15 min como mucho; una fila más vieja en «processing» es un proceso muerto y no se cuenta). Cuenta con el
 * coste típico ALTO de la cuenta: el percentil 90 del estimated_cost que ya se anotó en sus llamadas con precio de los
 * últimos 7 días, nunca menos de UNPRICED_CALL_USD. Sin historial, DEFAULT_CALL_USD (una llamada de Opus de ~10.000
 * tokens de entrada y ~2.000 de salida: 0,05 + 0,05 $) y se relee en la llamada siguiente para aprender el coste real.
 */
export const INFLIGHT_WINDOW_MIN = 15;
export const DEFAULT_CALL_USD = 0.1;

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

export type Spend = {
  dayUsd: number;
  monthUsd: number;
  /** Llamadas sin coste guardado que se han estimado (completadas o en curso). */
  estimatedCalls: number;
  /** Llamadas en curso contadas con perCallUsd (ya sumadas en dayUsd y monthUsd). */
  inFlightCalls: number;
  /** Coste prudente de UNA llamada de esta cuenta (ver INFLIGHT_WINDOW_MIN). */
  perCallUsd: number;
  /** true si perCallUsd sale del historial; false si es DEFAULT_CALL_USD (cuenta sin llamadas con precio). */
  perCallFromHistory: boolean;
};

/** Gasto de IA del día y del mes en hora de Madrid, con el coste NULL estimado y las llamadas en curso. */
export async function getSpend(tenantId: string): Promise<Spend> {
  const at = GC.__kijuBudgetClock?.() ?? null;
  const nowSql = at ? sql`${at.toISOString()}::timestamptz` : sql`now()`;
  // Las fechas de ai_jobs son timestamp sin zona en UTC (defaultNow del contenedor), como en el resto de la consulta.
  const nowUtc = sql`(${nowSql} AT TIME ZONE 'UTC')`;
  const rows = (await db.execute(sql`
    WITH per_call AS (
      SELECT percentile_cont(0.9) WITHIN GROUP (ORDER BY estimated_cost::float) AS p90
      FROM ai_jobs
      WHERE tenant_id = ${tenantId}
        AND estimated_cost IS NOT NULL AND estimated_cost > 0
        AND created_at >= ${nowUtc} - interval '7 days'
        AND created_at <= ${nowUtc}
    ),
    j AS (
      SELECT (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid') AS local_at, estimated_cost,
             (estimated_cost IS NULL AND coalesce(input_tokens, 0) + coalesce(output_tokens, 0) = 0
               AND status IN ('processing', 'pending')
               AND created_at >= ${nowUtc} - make_interval(mins => ${INFLIGHT_WINDOW_MIN})) AS in_flight,
             CASE
               WHEN estimated_cost IS NOT NULL THEN estimated_cost::float
               WHEN coalesce(input_tokens, 0) + coalesce(output_tokens, 0) > 0
                 THEN coalesce(input_tokens, 0) / 1000.0 * ${UNPRICED_USD_PER_1K.input} + coalesce(output_tokens, 0) / 1000.0 * ${UNPRICED_USD_PER_1K.output}
               WHEN status = 'completed' THEN ${UNPRICED_CALL_USD}
               WHEN status IN ('processing', 'pending')
                 AND created_at >= ${nowUtc} - make_interval(mins => ${INFLIGHT_WINDOW_MIN})
                 THEN greatest(${UNPRICED_CALL_USD}, coalesce((SELECT p90 FROM per_call), ${DEFAULT_CALL_USD}))
               ELSE 0
             END AS usd
      FROM ai_jobs
      WHERE tenant_id = ${tenantId}
        AND (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid') >= date_trunc('month', ${nowSql} AT TIME ZONE 'Europe/Madrid')
    )
    SELECT coalesce(sum(usd), 0)::float AS month_usd,
           coalesce(sum(usd) FILTER (WHERE local_at::date = (${nowSql} AT TIME ZONE 'Europe/Madrid')::date), 0)::float AS day_usd,
           count(*) FILTER (WHERE estimated_cost IS NULL AND usd > 0)::int AS estimated,
           count(*) FILTER (WHERE in_flight)::int AS in_flight,
           (SELECT p90 FROM per_call)::float AS p90
    FROM j`)) as unknown as { month_usd: number; day_usd: number; estimated: number; in_flight: number; p90: number | null }[];
  const r = rows[0];
  const p90 = r?.p90 === null || r?.p90 === undefined ? null : Number(r.p90);
  return {
    dayUsd: Number(r?.day_usd ?? 0),
    monthUsd: Number(r?.month_usd ?? 0),
    estimatedCalls: Number(r?.estimated ?? 0),
    inFlightCalls: Number(r?.in_flight ?? 0),
    perCallUsd: perCallEstimate(p90),
    perCallFromHistory: p90 !== null && Number.isFinite(p90)
  };
}

/** Coste prudente de una llamada a partir del p90 del historial (pura). */
export function perCallEstimate(p90: number | null): number {
  if (p90 === null || !Number.isFinite(p90)) return DEFAULT_CALL_USD;
  return Math.max(UNPRICED_CALL_USD, p90);
}

// Caché corta por cuenta: el interruptor y el gasto se leen como mucho cada 30-60 s (cerca del tope, cada 10 s), para no
// añadir consultas a cada llamada de un bucle de embeddings.
// Ráfagas (tanda 2): cada llamada admitida por assertBudget suma su coste prudente (perCallUsd) a `localUsd`, encima del
// gasto leído. Si gasto leído + localUsd llega al tope, NO se corta con la estimación: se relee la base en ese momento
// (que ya incluye las llamadas en curso) y se decide con el dato real. Así una ráfaga dentro de los 60 s se para en el
// tope más, como mucho, una llamada, y una estimación alta nunca corta por sí sola.
type CacheEntry = {
  at: number;
  on: boolean;
  caps: BudgetCaps;
  spend: { dayUsd: number; monthUsd: number } | null;
  spendAt: number;
  localUsd: number;
  perCallUsd: number;
  perCallSettled: boolean; // ya no hace falta releer para aprender el coste por llamada
};
const G = globalThis as unknown as { __kijuBudgetCache?: Map<string, CacheEntry> };
const cache = (G.__kijuBudgetCache ??= new Map());
const SWITCH_TTL_MS = 30_000;
const SPEND_TTL_MS = 60_000;
const NEAR_TTL_MS = 10_000;

/** Solo para pruebas: olvida lo leído. */
export function _resetBudgetCache(): void {
  cache.clear();
}

const withLocal = (e: CacheEntry) => ({ dayUsd: e.spend!.dayUsd + e.localUsd, monthUsd: e.spend!.monthUsd + e.localUsd });

/**
 * ¿Hay que releer el gasto de la base ya? (pura, exportada para pruebas). Sí si no hay dato, si caducó, si hay llamadas
 * admitidas con un coste por llamada que aún no sale del historial (cuenta nueva: se aprende tras la primera), o si el
 * gasto leído más lo estimado en local llega a un tope (se confirma con el dato real antes de cortar).
 */
export function needsSpendRead(
  e: Pick<CacheEntry, 'spend' | 'spendAt' | 'localUsd' | 'perCallSettled' | 'caps'>,
  now: number
): boolean {
  if (!e.spend) return true;
  const est = { dayUsd: e.spend.dayUsd + e.localUsd, monthUsd: e.spend.monthUsd + e.localUsd };
  const ratio = Math.max(est.dayUsd / e.caps.dailyUsd, est.monthUsd / e.caps.monthlyUsd);
  const ttl = ratio >= 0.9 ? NEAR_TTL_MS : SPEND_TTL_MS;
  if (now - e.spendAt > ttl) return true;
  if (e.localUsd > 0 && !e.perCallSettled) return true;
  if (e.localUsd > 0 && !budgetVerdict(est, e.caps).ok) return true;
  return false;
}

/**
 * Igual que assertBudget, pero devuelve el veredicto en vez de lanzar. Nunca lanza por un fallo de lectura.
 * `admit: true` (lo usa assertBudget) suma a la caché local el coste prudente de la llamada que se deja pasar.
 */
export async function checkBudget(tenantId: string, opts: { admit?: boolean } = {}): Promise<BudgetVerdict> {
  const now = Date.now();
  let e = cache.get(tenantId);
  if (!e || now - e.at > SWITCH_TTL_MS) {
    const sw = await readSwitch(tenantId, BUDGET_SWITCH);
    e = {
      at: now,
      on: sw.on,
      caps: capsFromCfg(sw.cfg),
      spend: e?.spend ?? null,
      spendAt: e?.spendAt ?? 0,
      localUsd: e?.localUsd ?? 0,
      perCallUsd: e?.perCallUsd ?? DEFAULT_CALL_USD,
      perCallSettled: e?.perCallSettled ?? false
    };
    if (!sw.on) {
      e.spend = null;
      e.localUsd = 0;
    }
    cache.set(tenantId, e);
  }
  if (!e.on) return { ok: true };
  if (needsSpendRead(e, now)) {
    try {
      const s = await getSpend(tenantId);
      e.spend = { dayUsd: s.dayUsd, monthUsd: s.monthUsd };
      e.spendAt = now;
      const hadLocal = e.localUsd > 0;
      e.localUsd = 0; // lo admitido ya está en la base (completado o en curso)
      e.perCallUsd = s.perCallUsd;
      e.perCallSettled = s.perCallFromHistory || hadLocal; // se relee para aprender una sola vez
    } catch {
      // Sin poder leer el gasto no se corta (fallar en abierto aquí no gasta más que hoy, que no hay tope).
      return { ok: true };
    }
  }
  const v = budgetVerdict(withLocal(e), e.caps);
  if (v.ok && opts.admit) e.localUsd += e.perCallUsd;
  return v;
}

/**
 * Llamar JUSTO ANTES de cualquier petición a un proveedor de IA. Apagado: no hace nada. Encendido y en el tope: lanza
 * AIBudgetError (que no debe disparar la IA de reserva ni reintentos). Encendido y con margen: anota en la caché local el
 * coste prudente de esta llamada (ráfagas).
 */
export async function assertBudget(tenantId: string): Promise<void> {
  const v = await checkBudget(tenantId, { admit: true });
  if (!v.ok) throw new AIBudgetError(v.reason, v.scope, v.spentUsd, v.capUsd);
}
