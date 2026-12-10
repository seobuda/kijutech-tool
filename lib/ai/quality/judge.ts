import 'server-only';
// Calidad de la IA (agencia autónoma, fase 2; docs/DISENO-AGENCIA-AUTONOMA.md §4.2 y «Auditoría» M8, M4). Núcleo IA.
// Juez de entregables con rúbrica: comprobaciones por código primero; si falla una obligatoria, nota 0 SIN llamar a la
// IA. Si no, el juez (otro modelo de Anthropic, nunca el que lo escribió, y sin IA de reserva) evalúa los criterios de IA.
// Puerta explícita (M4): con «Agencia: juez de calidad» apagada no se revisa nada.
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiJobs, aiQualityReviews, aiRubrics, type AiQualityReview, type AiRubric } from '@/lib/db/schema';
import { readSwitch } from '@/lib/core/capabilities';
import { reportError } from '@/lib/core/errors';
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { isBudgetError } from '@/lib/ai/budget';
import { deliverableType, type DeliverableType } from '@/lib/ai/quality/registry';
import {
  agreement,
  chooseJudge,
  effectiveMode,
  isCalibrated,
  isIndependent,
  parseJudgeOutput,
  validateCriteria,
  weightedScore,
  type CriterionResult,
  type RubricCriterion,
  neutralizeUntrusted,
  type RubricMode
} from '@/lib/ai/quality/rules';

export const QUALITY_SWITCH = 'agencia_calidad';
export const JUDGE_PROMPT = 'ai_quality_judge';
export const QUALITY_DEFAULTS = { samplePct: 10, dailyUsd: 1, mechanic: false } as const;

export type QualitySettings = { on: boolean; samplePct: number; dailyUsd: number; mechanic: boolean };

export async function qualitySettings(tenantId: string): Promise<QualitySettings> {
  const sw = await readSwitch(tenantId, QUALITY_SWITCH);
  const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return {
    on: sw.on,
    samplePct: n(sw.cfg.samplePct, QUALITY_DEFAULTS.samplePct),
    dailyUsd: n(sw.cfg.dailyUsd, QUALITY_DEFAULTS.dailyUsd),
    mechanic: sw.cfg.mechanic === true
  };
}

// --- Rúbricas ----------------------------------------------------------------------------------------------------------

export async function activeRubric(tenantId: string, typeKey: string): Promise<AiRubric | null> {
  const [r] = await db
    .select()
    .from(aiRubrics)
    .where(and(eq(aiRubrics.tenantId, tenantId), eq(aiRubrics.deliverableType, typeKey), eq(aiRubrics.status, 'activa')))
    .limit(1);
  return r ?? null;
}

export async function rubricHistory(tenantId: string, typeKey: string, limit = 10): Promise<AiRubric[]> {
  return db.select().from(aiRubrics).where(and(eq(aiRubrics.tenantId, tenantId), eq(aiRubrics.deliverableType, typeKey))).orderBy(desc(aiRubrics.version)).limit(limit);
}

export const criteriaOf = (r: Pick<AiRubric, 'criteria'> | null, t: DeliverableType): RubricCriterion[] => {
  if (!r) return t.defaultCriteria;
  const v = validateCriteria(r.criteria);
  return v.ok ? v.criteria : t.defaultCriteria;
};

export type RubricInput = { criteria: unknown; passScore: number; mode: RubricMode; samplePct: number; judgeProvider?: string | null; judgeModel?: string | null; title?: string | null; activate: boolean };

/**
 * Guarda una versión nueva (nunca edita la anterior). `activate` = la deja activa (retira la que hubiera); si no, queda
 * como borrador (guardar separado de activar, Regla de UX mínima).
 */
export async function saveRubric(tenantId: string, userId: number, typeKey: string, input: RubricInput): Promise<{ ok: true; id: string; version: number } | { ok: false; error: string }> {
  const t = deliverableType(typeKey);
  if (!t) return { ok: false, error: 'Tipo de entregable desconocido.' };
  const v = validateCriteria(input.criteria);
  if (!v.ok) return v;
  if (!(['apagado', 'sombra', 'previo', 'muestreo', 'ambos'] as string[]).includes(input.mode)) return { ok: false, error: 'Modo no válido.' };
  if (!(input.passScore > 0 && input.passScore <= 1)) return { ok: false, error: 'La nota para aprobar va de 0,01 a 1.' };
  if (!Number.isInteger(input.samplePct) || input.samplePct < 0 || input.samplePct > 100) return { ok: false, error: 'La muestra va de 0 a 100 %.' };
  const judgeModel = input.judgeModel?.trim() || null;
  if (judgeModel && !/^claude-[a-z0-9-]+$/.test(judgeModel)) return { ok: false, error: 'El modelo del juez debe ser de Anthropic (claude-…).' };
  const judgeProvider = input.judgeProvider?.trim() || null;
  if (judgeProvider && !['anthropic', 'openai', 'gemini', 'deepseek'].includes(judgeProvider)) return { ok: false, error: 'Proveedor del juez no válido.' };
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`ai_rubric:${tenantId}:${typeKey}`}))`);
    const [last] = await tx
      .select({ version: aiRubrics.version })
      .from(aiRubrics)
      .where(and(eq(aiRubrics.tenantId, tenantId), eq(aiRubrics.deliverableType, typeKey)))
      .orderBy(desc(aiRubrics.version))
      .limit(1);
    const version = (last?.version ?? 0) + 1;
    if (input.activate) {
      await tx
        .update(aiRubrics)
        .set({ status: 'retirada' })
        .where(and(eq(aiRubrics.tenantId, tenantId), eq(aiRubrics.deliverableType, typeKey), eq(aiRubrics.status, 'activa')));
    }
    const [row] = await tx
      .insert(aiRubrics)
      .values({
        tenantId,
        deliverableType: typeKey,
        version,
        title: input.title?.trim().slice(0, 200) || null,
        criteria: v.criteria,
        passScore: input.passScore.toFixed(3),
        judgeProvider: judgeProvider === 'anthropic' ? null : judgeProvider,
        judgeModel,
        samplePct: input.samplePct,
        mode: input.mode,
        status: input.activate ? 'activa' : 'borrador',
        createdBy: userId
      })
      .returning({ id: aiRubrics.id });
    return { ok: true as const, id: row.id, version };
  });
}

/** Activa un borrador ya guardado (retira la activa). */
export async function activateRubric(tenantId: string, rubricId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(aiRubrics).where(and(eq(aiRubrics.tenantId, tenantId), eq(aiRubrics.id, rubricId))).limit(1);
    if (!r || r.status === 'activa') return Boolean(r);
    await tx.update(aiRubrics).set({ status: 'retirada' }).where(and(eq(aiRubrics.tenantId, tenantId), eq(aiRubrics.deliverableType, r.deliverableType), eq(aiRubrics.status, 'activa')));
    await tx.update(aiRubrics).set({ status: 'activa' }).where(eq(aiRubrics.id, r.id));
    return true;
  });
}

// --- Calibración (M8) ----------------------------------------------------------------------------------------------------

export async function typeCalibration(tenantId: string, typeKey: string, days = 90): Promise<{ n: number; agree: number; pct: number | null; calibrated: boolean }> {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db
    .select({ refId: aiQualityReviews.refId, passed: aiQualityReviews.passed, humanOutcome: aiQualityReviews.humanOutcome, judgeDisputed: aiQualityReviews.judgeDisputed, independent: aiQualityReviews.independent })
    .from(aiQualityReviews)
    .where(and(eq(aiQualityReviews.tenantId, tenantId), eq(aiQualityReviews.deliverableType, typeKey), eq(aiQualityReviews.status, 'hecha'), gte(aiQualityReviews.createdAt, since)))
    .orderBy(desc(aiQualityReviews.createdAt));
  // Un caso por elemento: el mismo entregable revisado en varios modos (previo, muestra, a mano) cuenta una vez.
  const byRef = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!byRef.has(r.refId)) byRef.set(r.refId, r);
  const a = agreement([...byRef.values()]);
  return { ...a, calibrated: isCalibrated(a) };
}

/** Modo que cuenta de verdad para un tipo: el de su rúbrica activa, pero en sombra mientras el juez no esté calibrado. */
export async function typeEffectiveMode(tenantId: string, typeKey: string): Promise<{ rubric: AiRubric | null; mode: RubricMode; calibrated: boolean }> {
  const rubric = await activeRubric(tenantId, typeKey);
  if (!rubric) return { rubric: null, mode: 'apagado', calibrated: false };
  const cal = await typeCalibration(tenantId, typeKey);
  return { rubric, mode: effectiveMode(rubric.mode as RubricMode, cal.calibrated), calibrated: cal.calibrated };
}

// --- Juez ----------------------------------------------------------------------------------------------------------------

/** Gasto del juez hoy (hora de Madrid). */
export async function judgeSpentToday(tenantId: string): Promise<number> {
  const [r] = (await db.execute(sql`
    SELECT coalesce(sum(coalesce(estimated_cost::float, (coalesce(input_tokens,0) * 0.005 + coalesce(output_tokens,0) * 0.025) / 1000.0)), 0)::float AS usd
    FROM ai_jobs
    WHERE tenant_id = ${tenantId} AND function IN ('ai_quality_judge', 'ai_quality_mechanic')
      AND (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid')::date = (now() AT TIME ZONE 'Europe/Madrid')::date`)) as unknown as { usd: number }[];
  return Number(r?.usd ?? 0);
}

const fillTemplate = (tpl: string, vals: Record<string, string>) => tpl.replace(/\{(tipo|criterios|contexto|entregable)\}/g, (_m, k: string) => vals[k] ?? '');
const neutralize = neutralizeUntrusted;

export type JudgeCall = (args: { tenantId: string; provider: string; model: string | null; system: string; user: string }) => Promise<{ content: string; model: string; jobId: string | null }>;

/** Llamada real al juez: sin IA de reserva (el juez nunca cambia de modelo en silencio, M8). */
export const realJudgeCall: JudgeCall = async ({ tenantId, provider, model, system, user }) => {
  const res = await callAI({
    tenantId,
    function: 'ai_quality_judge',
    promptKey: JUDGE_PROMPT,
    preferredProvider: provider,
    requireProvider: provider,
    noFallback: true,
    ...(model ? { model } : {}),
    maxTokens: 3000,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  });
  return { content: res.content, model: res.model, jobId: res.jobId };
};

const G = globalThis as unknown as { __kijuJudgeCall?: JudgeCall };
/** Solo para pruebas: sustituye la llamada a la IA del juez (nunca IA real en pruebas). */
export function _setJudgeCall(fn: JudgeCall | null): void {
  G.__kijuJudgeCall = fn ?? undefined;
}
const judgeCall = (): JudgeCall => G.__kijuJudgeCall ?? realJudgeCall;

export type ReviewMode = 'previo' | 'muestreo' | 'manual';

/**
 * Revisa un entregable y guarda la revisión (una por elemento y modo; «manual» se repite sobre la misma fila). Devuelve
 * null si la calidad está apagada, el tipo no existe o el elemento ya no está.
 */
export async function reviewDeliverable(tenantId: string, typeKey: string, refId: string, mode: ReviewMode): Promise<AiQualityReview | null> {
  const settings = await qualitySettings(tenantId);
  if (!settings.on) return null; // M4: puerta explícita
  const t = deliverableType(typeKey);
  if (!t) return null;
  const loaded = await t.load(tenantId, refId);
  if (!loaded || !loaded.content.trim()) return null;
  const rubric = await activeRubric(tenantId, typeKey);
  const criteria = criteriaOf(rubric, t);
  const passScore = rubric ? Number(rubric.passScore) : 0.7;

  // 1. Código primero.
  const checks = t.codeChecks?.(loaded.content, loaded.context) ?? [];
  const results: CriterionResult[] = [];
  for (const c of criteria.filter((x) => x.kind === 'codigo')) {
    const ch = checks.find((k) => k.name === c.key);
    results.push({ key: c.key, label: c.label, kind: 'codigo', weight: c.weight, must: Boolean(c.must), pass: ch ? ch.pass : false, reason: ch ? ch.detail : 'Sin comprobación por código para este criterio.' });
  }
  const iaCriteria = criteria.filter((x) => x.kind === 'ia');
  const mustCodeFailed = results.some((r) => r.must && !r.pass);
  const base = {
    tenantId,
    deliverableType: typeKey,
    refId: refId.slice(0, 64),
    mode,
    agentKey: loaded.agentKey,
    producerModel: loaded.producerModel,
    promptKey: loaded.promptKey,
    promptVersion: loaded.promptVersion,
    rubricId: rubric?.id ?? null,
    codeChecks: checks,
    humanOutcome: loaded.humanOutcome
  };

  let judgeModel: string | null = null;
  let feedback = '';
  let aiJobId: string | null = null;
  let status: 'hecha' | 'error' | 'omitida' = 'hecha';
  let error: string | null = null;

  if (!mustCodeFailed && iaCriteria.length) {
    if ((await judgeSpentToday(tenantId)) >= settings.dailyUsd) {
      status = 'omitida';
      error = `Tope diario del juez alcanzado (${settings.dailyUsd} $).`;
    } else {
      const prompt = await getPrompt(JUDGE_PROMPT);
      if (!prompt) {
        status = 'error';
        error = 'Falta el prompt del juez (ai_quality_judge) o está desactivado.';
      } else {
        const choice = chooseJudge(loaded.producerModel, rubric);
        const user = fillTemplate(prompt.user_prompt_template, {
          tipo: t.label,
          criterios: iaCriteria.map((c) => `- ${c.key}: ${c.label}`).join('\n'),
          contexto: neutralize(loaded.context).slice(0, 8000) || '(sin contexto)',
          entregable: neutralize(loaded.content).slice(0, 30_000)
        });
        try {
          const res = await judgeCall()({ tenantId, provider: choice.provider, model: choice.model, system: prompt.system_prompt, user });
          judgeModel = res.model;
          aiJobId = res.jobId;
          const parsed = parseJudgeOutput(res.content, criteria);
          if (!parsed) {
            status = 'error';
            error = 'La respuesta del juez no es un JSON válido.';
          } else {
            feedback = parsed.comment;
            for (const c of iaCriteria) {
              const r = parsed.results.get(c.key) ?? { pass: false, reason: 'El juez no lo evaluó.' };
              results.push({ key: c.key, label: c.label, kind: 'ia', weight: c.weight, must: Boolean(c.must), pass: r.pass, reason: r.reason });
            }
          }
        } catch (e) {
          status = 'error';
          error = isBudgetError(e) ? e.message : e instanceof Error ? e.message.slice(0, 500) : 'error del juez';
          if (!isBudgetError(e)) reportError({ error: e, source: 'ia', area: 'juez de calidad', tenantId, context: { tipo: typeKey } });
        }
      }
    }
  }

  const complete = status === 'hecha';
  const score = complete ? weightedScore(results) : null;
  if (mustCodeFailed) feedback = results.filter((r) => r.must && !r.pass).map((r) => `${r.label}: ${r.reason}`).join(' · ').slice(0, 500);
  let cost: string | null = null;
  if (aiJobId) {
    const [j] = await db.select({ c: aiJobs.estimatedCost }).from(aiJobs).where(eq(aiJobs.id, aiJobId)).limit(1);
    cost = j?.c ?? null;
  }
  const values = {
    ...base,
    judgeModel,
    independent: judgeModel ? isIndependent(loaded.producerModel, judgeModel) : !iaCriteria.length || mustCodeFailed,
    criteria: results,
    score: score !== null ? score.toFixed(3) : null,
    passed: complete ? score! >= passScore : null,
    feedback: feedback || null,
    costUsd: cost,
    aiJobId,
    status,
    error,
    judgeDisputed: false,
    createdAt: new Date()
  };
  const [row] = await db
    .insert(aiQualityReviews)
    .values(values)
    .onConflictDoUpdate({ target: [aiQualityReviews.tenantId, aiQualityReviews.deliverableType, aiQualityReviews.refId, aiQualityReviews.mode], set: values })
    .returning();
  return row;
}

/** «El juez se equivoca» (calibración): marca la revisión; cuenta como desacuerdo. */
export async function disputeReview(tenantId: string, reviewId: string, disputed: boolean): Promise<boolean> {
  const r = await db
    .update(aiQualityReviews)
    .set({ judgeDisputed: disputed })
    .where(and(eq(aiQualityReviews.tenantId, tenantId), eq(aiQualityReviews.id, reviewId)))
    .returning({ id: aiQualityReviews.id });
  return r.length > 0;
}

export async function listReviews(tenantId: string, opts: { typeKey?: string; limit?: number } = {}): Promise<AiQualityReview[]> {
  const conds = [eq(aiQualityReviews.tenantId, tenantId)];
  if (opts.typeKey) conds.push(eq(aiQualityReviews.deliverableType, opts.typeKey));
  return db.select().from(aiQualityReviews).where(and(...conds)).orderBy(desc(aiQualityReviews.createdAt)).limit(opts.limit ?? 30);
}

/** Rellena la decisión humana de las revisiones recientes cuyo elemento ya se decidió. */
export async function refreshHumanOutcomes(tenantId: string, limit = 100): Promise<number> {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await db
    .select({ id: aiQualityReviews.id, type: aiQualityReviews.deliverableType, refId: aiQualityReviews.refId })
    .from(aiQualityReviews)
    .where(and(eq(aiQualityReviews.tenantId, tenantId), sql`${aiQualityReviews.humanOutcome} IS NULL`, gte(aiQualityReviews.createdAt, since)))
    .limit(limit);
  let n = 0;
  for (const r of rows) {
    const t = deliverableType(r.type);
    if (!t) continue;
    const l = await t.load(tenantId, r.refId).catch(() => null);
    if (l?.humanOutcome) {
      await db.update(aiQualityReviews).set({ humanOutcome: l.humanOutcome }).where(eq(aiQualityReviews.id, r.id));
      n++;
    }
  }
  return n;
}
