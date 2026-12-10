import 'server-only';
// Calidad de la IA (agencia autónoma, fase 2): el proceso periódico «ai.calidad» de la cola del núcleo (M10: uno a la
// vez, un solo intento, tiempo máximo explícito). Cada hora: rellena las decisiones humanas, revisa una muestra
// determinista de cada tipo con rúbrica encendida (respetando el tope diario del juez) y, con el mecánico encendido,
// agrupa suspensos y avanza los arreglos (sin esperar dentro del trabajo).
// M4: puerta explícita (apagado no revisa nada) y alta PEREZOSA de la programación: no existe hasta que alguien activa una
// rúbrica o prepara un arreglo, así que con todo apagado no hay ni trabajos vacíos.
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiQualityReviews } from '@/lib/db/schema';
import { enqueueJob, ensureScheduleIfMissing, registerJobKind, registerProcess, type JobContext } from '@/lib/core/jobs';
import { deliverableTypes } from '@/lib/ai/quality/registry';
import { judgeSpentToday, qualitySettings, refreshHumanOutcomes, reviewDeliverable, typeEffectiveMode } from '@/lib/ai/quality/judge';
import { advanceFixes, clusterFailures, listFixes, listIssues, prepareFix } from '@/lib/ai/quality/mechanic';
import { previewsIn, sampled, samplesIn } from '@/lib/ai/quality/rules';

export const QUALITY_JOB = 'ai.calidad_muestreo';
export const QUALITY_PROCESS = 'ai.calidad';
export const QUALITY_PREVIEW_JOB = 'ai.calidad_previo';
const MAX_REVIEWS_PER_RUN = 10;
const MECHANIC_MIN_OCCURRENCES = 3;

export function registerQualityJobs(): void {
  registerJobKind({
    kind: QUALITY_JOB,
    timeoutS: 240,
    maxConcurrent: 1,
    maxAttempts: 1,
    run: async (ctx) => runQualityTick(ctx.tenantId, ctx)
  });
  // Revisión previa de un elemento que entra en una aprobación (etapa «ia» de la fase 1). En sombra solo anota.
  registerJobKind({
    kind: QUALITY_PREVIEW_JOB,
    timeoutS: 120,
    maxConcurrent: 1,
    maxAttempts: 1,
    run: async (ctx, payload) => {
      const typeKey = String(payload.typeKey ?? '');
      const refId = String(payload.refId ?? '');
      const r = typeKey && refId ? await reviewDeliverable(ctx.tenantId, typeKey, refId, 'previo') : null;
      return { reviewed: Boolean(r), status: r?.status ?? null };
    }
  });
  registerProcess({ key: QUALITY_PROCESS, scopeType: 'cuenta', label: 'Calidad de la IA (juez por muestreo y mecánico)', defaultEveryMinutes: 60, enqueue: () => ({ kind: QUALITY_JOB, priority: 7 }) });
}

/**
 * Pide la revisión previa de un elemento que entra en una aprobación (lo llama Operaciones al asignarlo). Puerta explícita
 * (M4): con la calidad apagada, o sin rúbrica que revise antes de aprobar, no hace nada. Nunca lanza.
 */
export async function requestPreviewReview(tenantId: string, typeKey: string, refId: string): Promise<boolean> {
  try {
    if (!(await qualitySettings(tenantId)).on) return false;
    const eff = await typeEffectiveMode(tenantId, typeKey);
    if (!eff.rubric || !previewsIn(eff.mode)) return false;
    await enqueueJob({ tenantId, kind: QUALITY_PREVIEW_JOB, payload: { typeKey, refId }, priority: 4, dedupeKey: `ai.calidad_previo:${typeKey}:${refId}`.slice(0, 200) });
    return true;
  } catch {
    return false;
  }
}

/** Alta perezosa del proceso (al activar una rúbrica o preparar un arreglo). */
export async function ensureQualitySchedule(tenantId: string): Promise<void> {
  await ensureScheduleIfMissing(tenantId, QUALITY_PROCESS, tenantId, 60);
}

export type QualityTick = { skipped?: string; outcomes?: number; reviewed?: number; clustered?: number; fixes?: number; prepared?: number };

export async function runQualityTick(tenantId: string, ctx?: Pick<JobContext, 'signal' | 'heartbeat'>): Promise<QualityTick> {
  const s = await qualitySettings(tenantId);
  if (!s.on) return { skipped: 'Agencia: juez de calidad apagada' };
  const out: QualityTick = { outcomes: await refreshHumanOutcomes(tenantId), reviewed: 0 };
  const since = new Date(Date.now() - 26 * 3_600_000);
  for (const t of deliverableTypes()) {
    if (ctx?.signal.aborted || out.reviewed! >= MAX_REVIEWS_PER_RUN) break;
    const eff = await typeEffectiveMode(tenantId, t.key);
    if (!eff.rubric || !samplesIn(eff.mode)) continue;
    const pct = eff.rubric.samplePct;
    const ids = (await t.recent(tenantId, since, 100)).filter((id) => sampled(id, pct));
    if (!ids.length) continue;
    const done = await db
      .select({ refId: aiQualityReviews.refId })
      .from(aiQualityReviews)
      .where(and(eq(aiQualityReviews.tenantId, tenantId), eq(aiQualityReviews.deliverableType, t.key), eq(aiQualityReviews.mode, 'muestreo'), eq(aiQualityReviews.status, 'hecha'), inArray(aiQualityReviews.refId, ids.map((i) => i.slice(0, 64)))));
    const seen = new Set(done.map((d) => d.refId));
    for (const id of ids) {
      if (ctx?.signal.aborted || out.reviewed! >= MAX_REVIEWS_PER_RUN) break;
      if (seen.has(id.slice(0, 64))) continue;
      if ((await judgeSpentToday(tenantId)) >= s.dailyUsd) return { ...out, skipped: 'tope diario del juez' };
      await reviewDeliverable(tenantId, t.key, id, 'muestreo');
      out.reviewed!++;
      await ctx?.heartbeat();
    }
  }
  if (s.mechanic && !ctx?.signal.aborted) {
    out.clustered = await clusterFailures(tenantId);
    out.fixes = await advanceFixes(tenantId);
    // Uno por pasada como mucho, solo problemas repetidos y sin pasarse del tope del juez.
    if ((await judgeSpentToday(tenantId)) < s.dailyUsd) {
      // Un problema con un intento en los últimos 7 días (también fallido: «sin examen») no se vuelve a intentar solo.
      const weekAgo = Date.now() - 7 * 86_400_000;
      const fixes = await listFixes(tenantId, 200);
      const tried = new Set(fixes.filter((f) => f.createdAt.getTime() >= weekAgo).map((f) => f.issueId));
      // Cada arreglo lanza dos exámenes del prompt (que no cuentan en el tope del juez): como mucho uno automático al día.
      const autoToday = fixes.some((f) => f.createdAt.getTime() >= Date.now() - 86_400_000 && f.evalCaseId);
      const cand = autoToday ? undefined : (await listIssues(tenantId, 50)).find((i) => i.status === 'abierta' && i.occurrences >= MECHANIC_MIN_OCCURRENCES && i.promptKey && !tried.has(i.id));
      if (cand) {
        const r = await prepareFix(tenantId, cand.id, null);
        out.prepared = r.ok ? 1 : 0;
      }
    }
  }
  return out;
}
