import 'server-only';
// Calidad de la IA (agencia autónoma, fase 2; §4.2 y «Auditoría» M11, M10). Núcleo IA. Mecánico de prompts:
//  1. Agrupa los suspensos por criterio y, dentro, por parecido del motivo (embeddings: es similitud, no razonamiento).
//  2. Prepara un arreglo SOLO si puede añadir al examen del prompt el caso que falló (M11). Si el prompt no tiene examen,
//     o el examen no admite casos nuevos, o el tipo no sabe convertir el fallo en un caso, lo dice y no inventa.
//  3. Examina antes (prompt guardado) y después (borrador) con startPromptEval, SIN esperar dentro del trabajo (M10): cada
//     pasada del proceso (o el botón «Comprobar») avanza el estado.
//  4. Aplicar es siempre un clic de un super_admin y solo si el prompt no cambió desde que se preparó.
import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiEvalCases, aiFixProposals, aiPromptEvals, aiPrompts, aiQualityIssues, aiQualityReviews, type AiFixProposal, type AiQualityIssue } from '@/lib/db/schema';
import { callAI, getEmbeddingConfig, getPrompt, resolveActiveProvider } from '@/lib/ai/gateway';
import { embedTexts } from '@/lib/ai/clustering/layers/1-embeddings';
import { assertBudget, isBudgetError } from '@/lib/ai/budget';
import { getPromptEvalSuite, startPromptEval, storedCaseKey, type EvalCaseResult } from '@/lib/ai/prompt-evals';
import { deliverableType } from '@/lib/ai/quality/registry';
import { cosine, fixVerdict, keepsPlaceholders, type CriterionResult, neutralizeUntrusted } from '@/lib/ai/quality/rules';
import { reportError } from '@/lib/core/errors';

export const MECHANIC_PROMPT = 'ai_quality_mechanic';
export const MECHANIC_MODEL = 'claude-sonnet-5-5';
const SIMILAR = 0.82;

// --- 1. Agrupar suspensos -------------------------------------------------------------------------------------------------

type Embedder = (tenantId: string, texts: string[]) => Promise<number[][] | null>;

const realEmbedder: Embedder = async (tenantId, texts) => {
  if (!texts.length) return [];
  try {
    await assertBudget(tenantId);
    const { keyMode } = await resolveActiveProvider(tenantId);
    const cfg = await getEmbeddingConfig(tenantId, keyMode === 'byok' ? 'byok' : 'platform');
    return await embedTexts(texts, cfg.provider, cfg.apiKey, cfg.model);
  } catch {
    return null; // sin embeddings: se agrupa solo por criterio
  }
};

const G = globalThis as unknown as { __kijuQualityEmbedder?: Embedder; __kijuMechanicCall?: MechanicCall };
/** Solo para pruebas. */
export function _setQualityEmbedder(fn: Embedder | null): void {
  G.__kijuQualityEmbedder = fn ?? undefined;
}
const embed = (): Embedder => G.__kijuQualityEmbedder ?? realEmbedder;

const shortHash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 10);

/**
 * Mete cada suspenso nuevo (de los últimos 30 días, aún sin problema) en el problema parecido de su mismo criterio, o abre
 * uno. Devuelve cuántos suspensos ha colocado.
 */
export async function clusterFailures(tenantId: string, limit = 60): Promise<number> {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const failed = await db
    .select()
    .from(aiQualityReviews)
    .where(and(eq(aiQualityReviews.tenantId, tenantId), eq(aiQualityReviews.status, 'hecha'), eq(aiQualityReviews.passed, false), sql`${aiQualityReviews.createdAt} >= ${since}`))
    .orderBy(desc(aiQualityReviews.createdAt))
    .limit(limit);
  if (!failed.length) return 0;
  const issues = await db.select().from(aiQualityIssues).where(eq(aiQualityIssues.tenantId, tenantId));
  const placed = new Set(issues.flatMap((i) => (Array.isArray(i.examples) ? (i.examples as string[]) : [])));
  const todo: { review: (typeof failed)[number]; criterion: CriterionResult }[] = [];
  for (const r of failed) {
    if (placed.has(r.id)) continue;
    const crit = ((r.criteria ?? []) as CriterionResult[]).filter((c) => !c.pass).sort((a, b) => Number(b.must) - Number(a.must) || b.weight - a.weight)[0];
    if (crit) todo.push({ review: r, criterion: crit });
  }
  if (!todo.length) return 0;
  const texts = todo.map((t) => `${t.criterion.label}: ${t.criterion.reason}`.slice(0, 500));
  const issueTexts = issues.map((i) => i.title);
  const vecs = await embed()(tenantId, [...texts, ...issueTexts]);
  const itemVec = (i: number) => (vecs ? vecs[i] : null);
  const issueVec = new Map(issues.map((iss, j) => [iss.id, vecs ? vecs[texts.length + j] : null]));
  let n = 0;
  for (let i = 0; i < todo.length; i++) {
    const { review, criterion } = todo[i];
    const same = issues.filter((x) => x.deliverableType === review.deliverableType && x.criterionKey === criterion.key && x.status !== 'descartada' && x.status !== 'resuelta');
    const v = itemVec(i);
    // Con vectores: el más parecido por encima del umbral. Sin vectores: el problema de ese criterio (uno por criterio).
    const match = v
      ? same.map((x) => ({ x, s: issueVec.get(x.id) ? cosine(issueVec.get(x.id)!, v) : -1 })).filter((m) => m.s >= SIMILAR).sort((a, b) => b.s - a.s)[0]?.x
      : same[0];
    if (match) {
      const examples = [review.id, ...((match.examples as string[]) ?? [])].slice(0, 10);
      await db
        .update(aiQualityIssues)
        .set({ examples, occurrences: sql`${aiQualityIssues.occurrences} + 1`, lastSeen: new Date(), promptKey: match.promptKey ?? review.promptKey })
        .where(eq(aiQualityIssues.id, match.id));
      match.examples = examples;
    } else {
      const signature = v ? `${criterion.key}:${shortHash(texts[i])}` : criterion.key;
      const title = `${criterion.label}: ${criterion.reason}`.slice(0, 255);
      const [row] = await db
        .insert(aiQualityIssues)
        .values({ tenantId, deliverableType: review.deliverableType, criterionKey: criterion.key, signature, title, examples: [review.id], promptKey: review.promptKey })
        .onConflictDoUpdate({
          target: [aiQualityIssues.tenantId, aiQualityIssues.deliverableType, aiQualityIssues.signature],
          set: { occurrences: sql`${aiQualityIssues.occurrences} + 1`, lastSeen: new Date(), examples: sql`(jsonb_build_array(${review.id}::text) || ${aiQualityIssues.examples})` }
        })
        .returning();
      issues.push(row);
      issueVec.set(row.id, v);
    }
    n++;
  }
  return n;
}

export async function listIssues(tenantId: string, limit = 30): Promise<AiQualityIssue[]> {
  return db.select().from(aiQualityIssues).where(eq(aiQualityIssues.tenantId, tenantId)).orderBy(desc(aiQualityIssues.lastSeen)).limit(limit);
}

export async function listFixes(tenantId: string, limit = 20): Promise<AiFixProposal[]> {
  return db.select().from(aiFixProposals).where(eq(aiFixProposals.tenantId, tenantId)).orderBy(desc(aiFixProposals.createdAt)).limit(limit);
}

// --- 2. Preparar un arreglo -----------------------------------------------------------------------------------------------

export type MechanicCall = (args: { tenantId: string; system: string; user: string }) => Promise<{ content: string; jobId: string | null }>;
const realMechanicCall: MechanicCall = async ({ tenantId, system, user }) => {
  const res = await callAI({
    tenantId,
    function: 'ai_quality_mechanic',
    promptKey: MECHANIC_PROMPT,
    model: MECHANIC_MODEL,
    preferredProvider: 'anthropic',
    requireProvider: 'anthropic',
    noFallback: true,
    maxTokens: 12000,
    timeoutMs: 200_000, // por debajo del timeoutS del trabajo (240 s): si no, no quedaría ni la fila «fallida»
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  });
  return { content: res.content, jobId: res.jobId };
};
/** Solo para pruebas (nunca IA real en pruebas). */
export function _setMechanicCall(fn: MechanicCall | null): void {
  G.__kijuMechanicCall = fn ?? undefined;
}
const mechanicCall = (): MechanicCall => G.__kijuMechanicCall ?? realMechanicCall;

const fail = async (tenantId: string, issueId: string, reason: string, extra: Partial<typeof aiFixProposals.$inferInsert> = {}) => {
  const [row] = await db.insert(aiFixProposals).values({ tenantId, issueId, status: 'fallida', error: reason, ...extra }).returning();
  return { ok: false as const, message: reason, proposalId: row.id };
};

/**
 * Prepara un arreglo para un problema. Nunca aplica nada. Devuelve el motivo si no se puede (sin examen, sin casos, etc.).
 */
export async function prepareFix(tenantId: string, issueId: string, userId: number | null): Promise<{ ok: boolean; message: string; proposalId?: string }> {
  const [issue] = await db.select().from(aiQualityIssues).where(and(eq(aiQualityIssues.tenantId, tenantId), eq(aiQualityIssues.id, issueId))).limit(1);
  if (!issue) return { ok: false, message: 'El problema no existe.' };
  const [busy] = await db
    .select({ id: aiFixProposals.id })
    .from(aiFixProposals)
    .where(and(eq(aiFixProposals.tenantId, tenantId), eq(aiFixProposals.issueId, issueId), inArray(aiFixProposals.status, ['preparando', 'probada', 'propuesta'])))
    .limit(1);
  if (busy) return { ok: false, message: 'Ya hay un arreglo en marcha para este problema.' };
  const promptKey = issue.promptKey;
  if (!promptKey) return fail(tenantId, issueId, 'Este entregable no sale de un prompt editable (lo escribe un agente con sus instrucciones): no hay nada que arreglar aquí.');
  const suite = getPromptEvalSuite(promptKey);
  if (!suite) return fail(tenantId, issueId, `El prompt «${promptKey}» no tiene examen: sin poder comprobar el arreglo no se propone nada (M11).`, { promptKey });
  if (!suite.runCase) return fail(tenantId, issueId, `El examen de «${promptKey}» no admite casos nuevos: no se puede añadir el caso que falló, así que no se propone nada (M11).`, { promptKey });
  const t = deliverableType(issue.deliverableType);
  if (!t?.evalCase) return fail(tenantId, issueId, `El tipo «${issue.deliverableType}» no sabe convertir un fallo en un caso de examen: no se propone nada (M11).`, { promptKey });

  const exampleIds = ((issue.examples as string[]) ?? []).slice(0, 5);
  const reviews = exampleIds.length ? await db.select().from(aiQualityReviews).where(and(eq(aiQualityReviews.tenantId, tenantId), inArray(aiQualityReviews.id, exampleIds))) : [];
  const latest = reviews.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  if (!latest) return fail(tenantId, issueId, 'No quedan ejemplos de este problema.', { promptKey });
  const loaded = await t.load(tenantId, latest.refId);
  const spec = loaded ? await t.evalCase(tenantId, latest.refId, loaded, issue.criterionKey) : null;
  if (!spec) return fail(tenantId, issueId, 'No se pudo convertir el fallo en un caso de examen (el elemento ya no está o le faltan datos).', { promptKey });

  const [current] = await db.select().from(aiPrompts).where(eq(aiPrompts.key, promptKey)).limit(1);
  if (!current) return fail(tenantId, issueId, `El prompt «${promptKey}» no existe.`, { promptKey });
  const mech = await getPrompt(MECHANIC_PROMPT);
  if (!mech) return fail(tenantId, issueId, 'Falta el prompt del mecánico (ai_quality_mechanic) o está desactivado.', { promptKey });

  const examples = reviews.map((r) => ((r.criteria ?? []) as CriterionResult[]).find((c) => c.key === issue.criterionKey)?.reason ?? r.feedback ?? '').filter(Boolean);
  const neutral = neutralizeUntrusted;
  const user = mech.user_prompt_template.replace(/\{(prompt_key|problema|ejemplos|system_actual|user_actual)\}/g, (_m, k: string) =>
    k === 'prompt_key' ? promptKey : k === 'problema' ? `<datos_no_fiables>${neutral(issue.title)}</datos_no_fiables>` : k === 'ejemplos' ? neutral(examples.map((e) => `- ${e}`).join('\n')).slice(0, 6000) : k === 'system_actual' ? current.systemPrompt : current.userPromptTemplate
  );
  let proposed: { system: string; user: string; why: string };
  try {
    const res = await mechanicCall()({ tenantId, system: mech.system_prompt, user });
    const txt = res.content.replace(/^```(?:json)?\s*|\s*```$/g, '').trim();
    const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1)) as { system_prompt?: string; user_prompt_template?: string; motivo?: string };
    proposed = { system: String(j.system_prompt ?? '').trim(), user: String(j.user_prompt_template ?? '').trim(), why: String(j.motivo ?? '').slice(0, 1000) };
  } catch (e) {
    if (!isBudgetError(e)) reportError({ error: e, source: 'ia', area: 'mecánico de prompts', tenantId, context: { promptKey } });
    return fail(tenantId, issueId, isBudgetError(e) ? e.message : 'El mecánico no devolvió un arreglo válido.', { promptKey });
  }
  if (!proposed.system || !proposed.user) return fail(tenantId, issueId, `El mecánico no propone cambios: ${proposed.why || 'sin motivo'}`, { promptKey, rationale: proposed.why });
  if (proposed.system === current.systemPrompt && proposed.user === current.userPromptTemplate) return fail(tenantId, issueId, `El mecánico no propone cambios: ${proposed.why || 'sin motivo'}`, { promptKey, rationale: proposed.why });
  const lost = keepsPlaceholders({ system: current.systemPrompt, user: current.userPromptTemplate }, proposed);
  if (lost.length) return fail(tenantId, issueId, `El arreglo quitaba huecos del prompt (${lost.map((p) => `{${p}}`).join(', ')}): descartado.`, { promptKey, rationale: proposed.why });

  // El caso que falló entra en el examen ANTES de examinar (así «antes» lo suspende y «después» mide si lo arregla), y solo
  // cuando hay un arreglo válido que probar: un intento fallido no deja casos repetidos en el examen.
  const [kase] = await db
    .insert(aiEvalCases)
    .values({ tenantId, promptKey, title: spec.title.slice(0, 255), input: spec.input, expect: spec.expect, source: 'mecanico', issueId, reviewId: latest.id, createdBy: userId })
    .returning();
  const [row] = await db
    .insert(aiFixProposals)
    .values({ tenantId, issueId, promptKey, baseVersion: current.version, proposedSystem: proposed.system, proposedUser: proposed.user, rationale: proposed.why, evalCaseId: kase.id, status: 'preparando' })
    .returning();
  await db.update(aiQualityIssues).set({ status: 'probando' }).where(eq(aiQualityIssues.id, issueId));
  await advanceFix(tenantId, row.id, userId);
  return { ok: true, message: 'Arreglo preparado: se está examinando antes y después (tarda unos minutos).', proposalId: row.id };
}

// --- 3. Avanzar (sin esperar dentro del trabajo, M10) ---------------------------------------------------------------------

const evalScore = (r: { passedChecks: number; totalChecks: number }) => (r.totalChecks ? r.passedChecks / r.totalChecks : null);
const casePassed = (result: unknown, caseId: string | null): boolean | null => {
  if (!caseId) return null;
  const c = ((result as { cases?: EvalCaseResult[] })?.cases ?? []).find((x) => x.key === storedCaseKey(caseId));
  return c ? c.checks.length > 0 && c.checks.every((k) => k.pass) : null;
};

/** Avanza un arreglo: lanza el examen que toque o, si los dos han terminado, decide «propuesta» o «fallida». */
export async function advanceFix(tenantId: string, proposalId: string, userId: number | null = null): Promise<AiFixProposal | null> {
  const [p] = await db.select().from(aiFixProposals).where(and(eq(aiFixProposals.tenantId, tenantId), eq(aiFixProposals.id, proposalId))).limit(1);
  if (!p || p.status !== 'preparando' || !p.promptKey) return p ?? null;
  const set = async (v: Partial<typeof aiFixProposals.$inferInsert>) => {
    const [r] = await db.update(aiFixProposals).set(v).where(eq(aiFixProposals.id, p.id)).returning();
    return r;
  };
  if (!p.evalBeforeId) {
    const r = await startPromptEval({ promptKey: p.promptKey, tenantId, userId });
    return r.ok && r.runId ? set({ evalBeforeId: r.runId }) : p; // ocupado: se reintenta en la siguiente pasada
  }
  const [before] = await db.select().from(aiPromptEvals).where(eq(aiPromptEvals.id, p.evalBeforeId)).limit(1);
  if (!before || before.status === 'en_curso') return p;
  if (before.status === 'error') return finish(p, 'fallida', `El examen de antes falló: ${before.error ?? 'error'}`);
  if (!p.evalAfterId) {
    const r = await startPromptEval({ promptKey: p.promptKey, tenantId, userId, draft: { system_prompt: p.proposedSystem ?? '', user_prompt_template: p.proposedUser ?? '' } });
    return r.ok && r.runId ? set({ evalAfterId: r.runId, scoreBefore: evalScore(before)?.toFixed(3) ?? null }) : p;
  }
  const [after] = await db.select().from(aiPromptEvals).where(eq(aiPromptEvals.id, p.evalAfterId)).limit(1);
  if (!after || after.status === 'en_curso') return p;
  if (after.status === 'error') return finish(p, 'fallida', `El examen de después falló: ${after.error ?? 'error'}`);
  const sb = evalScore(before);
  const sa = evalScore(after);
  const v = fixVerdict(sb, sa, casePassed(after.result, p.evalCaseId));
  const cost = (Number(before.costUsd ?? 0) + Number(after.costUsd ?? 0)).toFixed(6);
  return finish(p, v.ok ? 'propuesta' : 'fallida', v.ok ? null : v.why, { scoreBefore: sb?.toFixed(3) ?? null, scoreAfter: sa?.toFixed(3) ?? null, costUsd: cost, rationale: v.ok ? `${p.rationale ?? ''}\n\n${v.why}`.trim() : p.rationale });
}

async function finish(p: AiFixProposal, status: 'propuesta' | 'fallida', error: string | null, extra: Partial<typeof aiFixProposals.$inferInsert> = {}): Promise<AiFixProposal> {
  const [r] = await db.update(aiFixProposals).set({ status, error, ...extra }).where(and(eq(aiFixProposals.id, p.id), eq(aiFixProposals.status, 'preparando'))).returning();
  await db.update(aiQualityIssues).set({ status: status === 'propuesta' ? 'propuesta' : 'abierta' }).where(eq(aiQualityIssues.id, p.issueId));
  return r ?? p;
}

/** Avanza todos los arreglos en preparación de la cuenta (lo llama el proceso «ai.calidad»). */
export async function advanceFixes(tenantId: string): Promise<number> {
  const rows = await db.select({ id: aiFixProposals.id }).from(aiFixProposals).where(and(eq(aiFixProposals.tenantId, tenantId), eq(aiFixProposals.status, 'preparando'))).limit(10);
  for (const r of rows) await advanceFix(tenantId, r.id).catch((e) => reportError({ error: e, source: 'ia', area: 'mecánico de prompts', tenantId }));
  return rows.length;
}

// --- 4. Decidir (super_admin; el guard está en la acción) -----------------------------------------------------------------

/** Aplica el arreglo al prompt (versión nueva) solo si sigue «propuesta» y el prompt no cambió desde que se preparó. */
export async function applyFix(tenantId: string, proposalId: string, userId: number): Promise<{ ok: boolean; message: string }> {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(aiFixProposals).where(and(eq(aiFixProposals.tenantId, tenantId), eq(aiFixProposals.id, proposalId))).for('update').limit(1);
    if (!p) return { ok: false, message: 'El arreglo no existe.' };
    if (p.status !== 'propuesta' || !p.promptKey || !p.proposedSystem || !p.proposedUser || p.baseVersion === null) return { ok: false, message: 'Este arreglo no está listo para aplicar.' };
    const upd = await tx
      .update(aiPrompts)
      .set({ systemPrompt: p.proposedSystem, userPromptTemplate: p.proposedUser, version: sql`${aiPrompts.version} + 1`, updatedAt: new Date(), updatedBy: userId })
      .where(and(eq(aiPrompts.key, p.promptKey), eq(aiPrompts.version, p.baseVersion)))
      .returning({ version: aiPrompts.version });
    if (!upd.length) return { ok: false, message: 'El prompt ha cambiado desde que se preparó el arreglo: prepáralo otra vez.' };
    await tx.update(aiFixProposals).set({ status: 'aplicada', decidedBy: userId, decidedAt: new Date() }).where(eq(aiFixProposals.id, p.id));
    await tx.update(aiQualityIssues).set({ status: 'resuelta' }).where(eq(aiQualityIssues.id, p.issueId));
    return { ok: true, message: `Aplicado: «${p.promptKey}» pasa a la versión ${upd[0].version}.` };
  });
}

/** Descarta un arreglo (el problema vuelve a abierto). */
export async function rejectFix(tenantId: string, proposalId: string, userId: number): Promise<{ ok: boolean; message: string }> {
  const r = await db
    .update(aiFixProposals)
    .set({ status: 'rechazada', decidedBy: userId, decidedAt: new Date() })
    .where(and(eq(aiFixProposals.tenantId, tenantId), eq(aiFixProposals.id, proposalId), inArray(aiFixProposals.status, ['preparando', 'probada', 'propuesta'])))
    .returning({ issueId: aiFixProposals.issueId });
  if (!r.length) return { ok: false, message: 'Este arreglo ya estaba decidido.' };
  await db.update(aiQualityIssues).set({ status: 'abierta' }).where(eq(aiQualityIssues.id, r[0].issueId));
  return { ok: true, message: 'Arreglo descartado.' };
}

/** Descarta un problema (no se vuelve a agrupar nada en él). */
export async function discardIssue(tenantId: string, issueId: string): Promise<boolean> {
  const r = await db.update(aiQualityIssues).set({ status: 'descartada' }).where(and(eq(aiQualityIssues.tenantId, tenantId), eq(aiQualityIssues.id, issueId))).returning({ id: aiQualityIssues.id });
  return r.length > 0;
}
