import 'server-only';
// Calidad de la IA (agencia autónoma, fase 2): registro de TIPOS DE ENTREGABLE. Núcleo IA: cada módulo registra los
// suyos (Operaciones «email_reply», Agentes «agent_job_report» y «team_answer», SEO «seo_article») desde wireApp; este
// archivo no importa ningún módulo. El juez solo ve lo que devuelve load(): el módulo dueño lo limita al texto (§6.2).
import { and, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiJobs } from '@/lib/db/schema';
import type { ActionClass } from '@/lib/core/action-classes';
import type { EvalCheck } from '@/lib/ai/prompt-evals';
import type { HumanOutcome, RubricCriterion } from '@/lib/ai/quality/rules';

export type LoadedDeliverable = {
  content: string;
  context: string;
  agentKey: string | null;
  producerModel: string | null;
  promptKey: string | null;
  promptVersion: number | null;
  humanOutcome: HumanOutcome | null;
};

export type DeliverableType = {
  key: string;
  label: string;
  module: string;
  actionClass: ActionClass;
  defaultCriteria: RubricCriterion[];
  /** Comprobaciones por código: una por criterio de tipo «codigo» (name = clave del criterio). */
  codeChecks?(content: string, context: string): EvalCheck[];
  load(tenantId: string, refId: string): Promise<LoadedDeliverable | null>;
  /** Ids recientes para el muestreo. */
  recent(tenantId: string, since: Date, limit: number): Promise<string[]>;
  /**
   * M11: convierte un fallo en un caso para el examen de su prompt ({ title, input, expect } que entiende el `runCase`
   * del examen). Sin esto, el mecánico no propone arreglos para este tipo (lo dice y no inventa).
   */
  evalCase?(tenantId: string, refId: string, loaded: LoadedDeliverable, failedCriterion: string): Promise<{ title: string; input: Record<string, unknown>; expect: Record<string, unknown> } | null>;
};

const G = globalThis as unknown as { __kijuDeliverableTypes?: Map<string, DeliverableType> };
const types = (G.__kijuDeliverableTypes ??= new Map());

export function registerDeliverableType(t: DeliverableType): void {
  types.set(t.key, t);
}
export function deliverableTypes(): DeliverableType[] {
  return [...types.values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
}
export function deliverableType(key: string): DeliverableType | null {
  return types.get(key) ?? null;
}

/**
 * Modelo que produjo un entregable, buscado en ai_jobs: la llamada de esa función (o funciones que empiezan así) más
 * cercana al momento dado (como mucho 15 min antes o después). Solo proveedores de IA (no DataForSEO, que también anota
 * ahí). Es una aproximación: si no aparece, el productor queda desconocido y la revisión no cuenta como independiente.
 */
export async function producerModelNear(tenantId: string, fn: string | { prefix: string }, at: Date): Promise<string | null> {
  const from = new Date(at.getTime() - 15 * 60_000);
  const to = new Date(at.getTime() + 15 * 60_000);
  const fnCond = typeof fn === 'string' ? sql`${aiJobs.function} = ${fn}` : sql`${aiJobs.function} LIKE ${`${fn.prefix}%`}`;
  const [row] = await db
    .select({ model: aiJobs.model })
    .from(aiJobs)
    .where(and(sql`${aiJobs.tenantId} = ${tenantId}`, fnCond, gte(aiJobs.createdAt, from), lte(aiJobs.createdAt, to), inArray(aiJobs.provider, ['anthropic', 'openai', 'gemini', 'deepseek'])))
    .orderBy(sql`abs(extract(epoch from (${aiJobs.createdAt} - ${at.toISOString()}::timestamp)))`)
    .limit(1);
  return row?.model ?? null;
}
