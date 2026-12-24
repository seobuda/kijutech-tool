import 'server-only';
// Módulo Google Ads · rediseño E9b (2 dic 2026; docs/ads/REDISENO-ADS.md §10.2 y §10.3): el motor de «Pregunta a la IA».
//
//  1. La pregunta entra (preestablecida o libre) para UNA cuenta ya validada y queda «pendiente» en ads_expert_questions.
//     Candado por persona: una pendiente a la vez; y un límite de preguntas por persona y día.
//  2. Se responde sin esperar dentro de la acción (como startPromptEval): la pantalla consulta el estado.
//  3. Vista: la de la pregunta preestablecida o la del enrutador por palabras (sin IA). Sin vista: «todavía no sé».
//  4. Paquete calculado por el código (expert-views). Modo:
//     - plantilla (sin IA): cuenta simulada, IA apagada (sin examen aprobado, tope del mes o el 50 % del chat) o error;
//     - real: Haiku 5.5 redacta con referencias; si escribe cifras a mano o referencias inventadas, se descarta su texto y
//       se enseña la plantilla (nunca una cifra sin verificar).
import { and, count, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsExpertQuestions, aiJobs, aiPromptEvals, aiPrompts } from '@/lib/db/schema';
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { evalState } from '@/lib/ai/prompt-evals';
import { reportError } from '@/lib/core/errors';
import { getAccount, getSettingsRow } from '@/lib/ads/store';
import { adsAiSpentThisMonth } from '@/lib/ads/term-ai';
import { buildExpertPackage } from '@/lib/ads/expert-views';
import { EXPERT_PACKAGE_VERSION, packagePrompt, renderAnswer, templateAnswer, type ExpertPackage } from '@/lib/ads/expert-package';
import { questionById, questionsFor, type ExpertContext, type ExpertViewKey } from '@/lib/ads/expert-questions';
import { routeQuestion } from '@/lib/ads/expert-router';

export const EXPERT_PROMPT = 'ads_experto';
export const EXPERT_MODEL = 'claude-haiku-5-5';
/** El chat puede gastar como mucho esta parte del tope mensual de IA de Ads (el juez de términos protege el dinero del cliente). */
export const EXPERT_CAP_SHARE = 0.5;
export const EXPERT_DAILY_PER_USER = 40;
export const EXPERT_KEEP_DAYS = 180;
/** Una pendiente más vieja que esto se dio por perdida (reinicio a mitad): no bloquea el candado. */
const STALE_MS = 3 * 60_000;
/** Precio de reserva si la llamada no trae coste (Haiku, por arriba) [no verificado]. */
const FALLBACK_USD_PER_1K = { input: 0.001, output: 0.005 };

const SECTION_LABEL: Record<string, string> = { resumen: 'Resumen', rendimiento: 'Rendimiento', terminos: 'Términos', hoy: 'Mi día', cartera: 'Cartera', datos: 'Datos', planificacion: 'Técnicas y ensayos', ficha: 'Ficha de la cuenta' };

export type ExpertGate = { mode: 'real' | 'plantilla'; reason: string | null; promptVersion: number | null };

/** Gasto del chat este mes (sus llamadas y sus exámenes). */
async function expertSpentThisMonth(tenantId: string, now: Date): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [r] = await db
    .select({ usd: sql<string>`coalesce(sum(${aiJobs.estimatedCost}), 0)` })
    .from(aiJobs)
    .where(and(eq(aiJobs.tenantId, tenantId), sql`${aiJobs.function} LIKE 'ads\\_experto%'`, gte(aiJobs.createdAt, start)));
  return Number(r?.usd ?? 0);
}

/** ¿Redacta la IA o responde la plantilla? Nunca «apagado»: sin IA, la respuesta sale igual con las cifras del código. */
export async function expertGate(tenantId: string, simulated: boolean, capUsd: number, now = new Date()): Promise<ExpertGate> {
  if (simulated) return { mode: 'plantilla', reason: 'cuenta simulada: respuesta sin IA', promptVersion: null };
  const [p] = await db.select({ version: aiPrompts.version, active: aiPrompts.isActive }).from(aiPrompts).where(eq(aiPrompts.key, EXPERT_PROMPT)).limit(1);
  if (!p || !p.active) return { mode: 'plantilla', reason: 'el prompt del experto no está activo', promptVersion: null };
  const runs = await db.select().from(aiPromptEvals).where(eq(aiPromptEvals.promptKey, EXPERT_PROMPT)).orderBy(desc(aiPromptEvals.startedAt)).limit(10);
  const state = evalState(p.version, runs);
  if (state !== 'aprobado') return { mode: 'plantilla', reason: `el examen del experto no está aprobado (${state})`, promptVersion: p.version };
  const last = runs.find((r) => !r.draft && r.status === 'ok');
  const cases = (last?.result as { cases?: { key?: string; checks?: { name: string; pass: boolean }[] }[] } | null)?.cases ?? [];
  // El examen va atado a la versión del paquete: si el paquete cambió, hay que volver a examinar.
  if (!cases.length || !cases.every((c) => String(c.key ?? '').endsWith(`_v${EXPERT_PACKAGE_VERSION}`))) return { mode: 'plantilla', reason: 'el examen del experto es de otra versión del paquete: vuelve a pasarlo', promptVersion: p.version };
  const checks = cases.flatMap((c) => c.checks ?? []);
  if (checks.some((c) => c.name.startsWith('crítico') && !c.pass)) return { mode: 'plantilla', reason: 'el examen del experto falló una comprobación crítica', promptVersion: p.version };
  if ((await adsAiSpentThisMonth(tenantId, now)) >= capUsd) return { mode: 'plantilla', reason: 'tope de IA de Google Ads del mes alcanzado', promptVersion: p.version };
  if ((await expertSpentThisMonth(tenantId, now)) >= capUsd * EXPERT_CAP_SHARE) return { mode: 'plantilla', reason: 'el chat ya ha usado su parte del tope de IA de este mes', promptVersion: p.version };
  return { mode: 'real', reason: null, promptVersion: p.version };
}

export class ExpertAskError extends Error {}

/** Da de alta la pregunta y la lanza sin esperar. Devuelve el id para que la pantalla consulte. */
export async function askExpert(input: { tenantId: string; userId: number; accountId: string; text: string; questionId: string | null; ctx: ExpertContext }, now = new Date()): Promise<string> {
  const acc = await getAccount(input.tenantId, input.accountId);
  if (!acc) throw new ExpertAskError('No encuentro esa cuenta.');
  const preset = questionById(input.questionId);
  const text = (preset?.text ?? input.text).replace(/\s+/g, ' ').trim().slice(0, 500);
  if (text.length < 3) throw new ExpertAskError('Escribe la pregunta.');
  const id = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'ads_experto:' + input.tenantId + ':' + input.userId}))`);
    const [busy] = await tx
      .select({ id: adsExpertQuestions.id })
      .from(adsExpertQuestions)
      .where(and(eq(adsExpertQuestions.tenantId, input.tenantId), eq(adsExpertQuestions.userId, input.userId), eq(adsExpertQuestions.status, 'pendiente'), gte(adsExpertQuestions.createdAt, new Date(now.getTime() - STALE_MS))))
      .limit(1);
    if (busy) throw new ExpertAskError('Ya hay una pregunta tuya en marcha: espera a que termine.');
    const [today] = await tx
      .select({ n: count() })
      .from(adsExpertQuestions)
      .where(and(eq(adsExpertQuestions.tenantId, input.tenantId), eq(adsExpertQuestions.userId, input.userId), gte(adsExpertQuestions.createdAt, new Date(now.getTime() - 86_400_000))));
    if ((today?.n ?? 0) >= EXPERT_DAILY_PER_USER) throw new ExpertAskError(`Has llegado a ${EXPERT_DAILY_PER_USER} preguntas en 24 horas. Vuelve a intentarlo más tarde.`);
    const [r] = await tx
      .insert(adsExpertQuestions)
      .values({ tenantId: input.tenantId, accountId: acc.id, userId: input.userId, section: input.ctx.section, questionId: preset?.id ?? null, text, context: { days: input.ctx.days, row: input.ctx.row } })
      .returning({ id: adsExpertQuestions.id });
    return r.id;
  });
  void answerExpert(id, input.tenantId, acc.id, Boolean(acc.simulated), preset?.view ?? null, text, input.ctx);
  return id;
}

/** Responde una pregunta. Nunca lanza: el fallo queda en la fila y en el registro de errores. */
export async function answerExpert(id: string, tenantId: string, accountId: string, simulated: boolean, presetView: ExpertViewKey | null, text: string, ctx: ExpertContext): Promise<void> {
  const done = (patch: Partial<typeof adsExpertQuestions.$inferInsert>) => db.update(adsExpertQuestions).set({ ...patch, answeredAt: new Date() }).where(and(eq(adsExpertQuestions.id, id), eq(adsExpertQuestions.tenantId, tenantId)));
  try {
    // Con una fila elegida (el usuario pulsó «preguntar por esta fila»), el texto libre habla de esa fila.
    const route = presetView ? { view: presetView } : ctx.row ? { view: 'fila' as const } : routeQuestion(text, ctx.section, false);
    if (!route) {
      const offer = questionsFor(ctx.section).map((q) => q.text);
      await done({ status: 'sin_vista', mode: 'plantilla', verified: true, answer: `Todavía no sé responder eso con datos comprobados. Puedo responder, por ejemplo: ${offer.slice(0, 4).join(' · ')}` });
      return;
    }
    const pkg = await buildExpertPackage(tenantId, accountId, route.view, ctx);
    if (!pkg) {
      await done({ status: 'error', mode: 'plantilla', error: 'cuenta no encontrada', answer: 'No encuentro esa cuenta.' });
      return;
    }
    const settings = await getSettingsRow(tenantId);
    const gate = await expertGate(tenantId, simulated, Number(settings?.aiMonthlyCapUsd ?? 25));
    const base = { view: route.view, packageVersion: EXPERT_PACKAGE_VERSION, links: pkg.links, promptVersion: gate.promptVersion };
    if (gate.mode === 'plantilla') {
      await done({ ...base, status: 'respondida', mode: 'plantilla', verified: true, answer: templateAnswer(pkg), error: gate.reason });
      return;
    }
    const r = await writeWithAI(tenantId, pkg, text, ctx.section);
    if (r.ok) await done({ ...base, status: 'respondida', mode: 'real', verified: true, answer: r.text, costUsd: r.cost.toFixed(6) });
    // El texto de la IA se descarta: lo que se enseña son las cifras del código (verificadas); el motivo queda en «error».
    else await done({ ...base, status: 'respondida', mode: 'plantilla', verified: true, answer: templateAnswer(pkg), costUsd: r.cost.toFixed(6), error: r.reason });
  } catch (e) {
    reportError({ source: 'ads', area: 'experto', tenantId, message: 'Google Ads: fallo al responder «Pregunta a la IA»', error: e, severity: 'aviso' });
    await done({ status: 'error', mode: 'plantilla', error: (e instanceof Error ? e.message : String(e)).slice(0, 500), answer: 'No he podido responder: inténtalo de nuevo en un momento.' }).catch(() => undefined);
  }
}

/** Llamada a Haiku y comprobación de cifras. Un reintento si escribe cifras a mano; si vuelve a fallar, plantilla. */
async function writeWithAI(tenantId: string, pkg: ExpertPackage, question: string, section: string): Promise<{ ok: true; text: string; cost: number } | { ok: false; reason: string; cost: number }> {
  const prompt = await getPrompt(EXPERT_PROMPT);
  if (!prompt) return { ok: false, reason: 'el prompt del experto no está activo', cost: 0 };
  const user = expertUserPrompt(prompt.user_prompt_template, pkg, question, section);
  let cost = 0;
  let last = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const messages = [
      { role: 'system' as const, content: prompt.system_prompt },
      { role: 'user' as const, content: attempt === 0 ? user : `${user}\n\nTu respuesta anterior escribió cifras con dígitos o referencias que no existen (${last}). Repite usando SOLO referencias {cN} y {nN}.` }
    ];
    let res: Awaited<ReturnType<typeof callAI>>;
    try {
      res = await callAI({ tenantId, function: 'ads_experto', promptKey: EXPERT_PROMPT, model: EXPERT_MODEL, preferredProvider: 'anthropic', requireProvider: 'anthropic', noFallback: true, maxTokens: 3000, effort: 'low', timeoutMs: 60_000, messages });
    } catch (e) {
      // Revisor E9: el paquete ya está calculado; un fallo del proveedor responde con la plantilla, no con un error.
      return { ok: false, reason: `la IA no respondió (${(e instanceof Error ? e.message : String(e)).slice(0, 120)})`, cost };
    }
    cost += await jobCost(res.jobId, res.input_tokens, res.output_tokens);
    const out = renderAnswer(res.content, pkg);
    if (out.verified && out.text) return { ok: true, text: out.text, cost };
    last = [...out.strayNumbers, ...out.unknownRefs].slice(0, 5).join(', ');
  }
  return { ok: false, reason: `respuesta de la IA sin verificar (${last})`, cost };
}

export function expertUserPrompt(template: string, pkg: ExpertPackage, question: string, section: string): string {
  const q = question.replace(/[{}<>]/g, ' ').slice(0, 500);
  return template.replace(/\{(seccion|pregunta|paquete)\}/g, (_m, k: string) => ({ seccion: SECTION_LABEL[section] ?? section, pregunta: q, paquete: packagePrompt(pkg) })[k] ?? '');
}

async function jobCost(jobId: string, input: number, output: number): Promise<number> {
  const [j] = await db.select({ c: aiJobs.estimatedCost }).from(aiJobs).where(eq(aiJobs.id, jobId)).limit(1);
  if (j?.c != null) return Number(j.c);
  const c = (input / 1000) * FALLBACK_USD_PER_1K.input + (output / 1000) * FALLBACK_USD_PER_1K.output;
  await db.update(aiJobs).set({ estimatedCost: c.toFixed(6) }).where(eq(aiJobs.id, jobId));
  return c;
}

export type ExpertQuestionView = { id: string; section: string; text: string; status: string; mode: string | null; answer: string | null; verified: boolean | null; links: { label: string; href: string }[]; createdAt: string; userName?: string | null };

const toView = (r: typeof adsExpertQuestions.$inferSelect, now: Date): ExpertQuestionView => ({
  id: r.id,
  section: r.section,
  text: r.text,
  // Una pendiente perdida (reinicio a mitad) se enseña como error, no como «pensando» para siempre.
  status: r.status === 'pendiente' && now.getTime() - r.createdAt.getTime() > STALE_MS ? 'error' : r.status,
  mode: r.mode,
  answer: r.status === 'pendiente' && now.getTime() - r.createdAt.getTime() > STALE_MS ? 'No he podido responder: inténtalo de nuevo.' : r.answer,
  verified: r.verified,
  links: r.links ?? [],
  createdAt: r.createdAt.toISOString()
});

/** Una pregunta (para la consulta de la pantalla), solo de esta empresa y esta cuenta. */
export async function expertQuestion(tenantId: string, accountId: string, id: string, now = new Date()): Promise<ExpertQuestionView | null> {
  const [r] = await db.select().from(adsExpertQuestions).where(and(eq(adsExpertQuestions.tenantId, tenantId), eq(adsExpertQuestions.accountId, accountId), eq(adsExpertQuestions.id, id))).limit(1);
  return r ? toView(r, now) : null;
}

/** Historial de la cuenta (lo más reciente primero). */
export async function expertHistory(tenantId: string, accountId: string, limit = 20, now = new Date()): Promise<ExpertQuestionView[]> {
  const rows = await db.select().from(adsExpertQuestions).where(and(eq(adsExpertQuestions.tenantId, tenantId), eq(adsExpertQuestions.accountId, accountId))).orderBy(desc(adsExpertQuestions.createdAt)).limit(limit);
  return rows.map((r) => toView(r, now));
}

export type ExpertUsage = {
  gate: ExpertGate;
  month: { total: number; ia: number; plantilla: number; sinVista: number; error: number; enCurso: number; costUsd: number; capUsd: number; chatCapUsd: number };
  /** Preguntas preestablecidas más usadas este mes (id del catálogo → veces). */
  topPresets: { text: string; n: number }[];
  /** Lo que no supo responder (últimos 30 días): de aquí salen las vistas nuevas. */
  unanswered: { text: string; section: string; account: string | null; createdAt: string }[];
};

/** E9d: uso del chat para Aprendizaje (qué se pregunta, cuánto cuesta y qué no sabe responder). Solo esta empresa. */
export async function expertUsage(tenantId: string, now = new Date()): Promise<ExpertUsage> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const settings = await getSettingsRow(tenantId);
  const capUsd = Number(settings?.aiMonthlyCapUsd ?? 25);
  const [gate, rows, cost, unanswered] = await Promise.all([
    expertGate(tenantId, false, capUsd, now),
    db
      .select({ status: adsExpertQuestions.status, mode: adsExpertQuestions.mode, questionId: adsExpertQuestions.questionId, n: count() })
      .from(adsExpertQuestions)
      .where(and(eq(adsExpertQuestions.tenantId, tenantId), gte(adsExpertQuestions.createdAt, start)))
      .groupBy(adsExpertQuestions.status, adsExpertQuestions.mode, adsExpertQuestions.questionId),
    expertSpentThisMonth(tenantId, now),
    db
      .select({ text: adsExpertQuestions.text, section: adsExpertQuestions.section, account: adsAccounts.name, createdAt: adsExpertQuestions.createdAt })
      .from(adsExpertQuestions)
      .leftJoin(adsAccounts, and(eq(adsAccounts.id, adsExpertQuestions.accountId), eq(adsAccounts.tenantId, tenantId)))
      .where(and(eq(adsExpertQuestions.tenantId, tenantId), eq(adsExpertQuestions.status, 'sin_vista'), gte(adsExpertQuestions.createdAt, new Date(now.getTime() - 30 * 86_400_000))))
      .orderBy(desc(adsExpertQuestions.createdAt))
      .limit(50)
  ]);
  const sum = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).reduce((s, r) => s + Number(r.n), 0);
  const presets = new Map<string, number>();
  for (const r of rows) if (r.questionId) presets.set(r.questionId, (presets.get(r.questionId) ?? 0) + Number(r.n));
  return {
    gate,
    month: {
      total: sum(() => true),
      ia: sum((r) => r.status === 'respondida' && r.mode === 'real'),
      plantilla: sum((r) => r.status === 'respondida' && r.mode === 'plantilla'),
      sinVista: sum((r) => r.status === 'sin_vista'),
      error: sum((r) => r.status === 'error'),
      enCurso: sum((r) => r.status === 'pendiente'),
      costUsd: cost,
      capUsd,
      chatCapUsd: capUsd * EXPERT_CAP_SHARE
    },
    topPresets: [...presets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => ({ text: questionById(id)?.text ?? id, n })),
    unanswered: unanswered.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))
  };
}

/** Preguntas sin vista de los últimos días (para decidir qué vistas añadir). */
export async function unansweredQuestions(tenantId: string, days = 30): Promise<{ text: string; section: string; createdAt: string }[]> {
  const rows = await db
    .select({ text: adsExpertQuestions.text, section: adsExpertQuestions.section, createdAt: adsExpertQuestions.createdAt })
    .from(adsExpertQuestions)
    .where(and(eq(adsExpertQuestions.tenantId, tenantId), inArray(adsExpertQuestions.status, ['sin_vista']), gte(adsExpertQuestions.createdAt, new Date(Date.now() - days * 86_400_000))))
    .orderBy(desc(adsExpertQuestions.createdAt))
    .limit(100);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

/** Purga (la llama la limpieza semanal, solo con las purgas de Ads encendidas). */
export async function purgeExpertQuestions(tenantId: string, before: Date): Promise<number> {
  const r = await db.delete(adsExpertQuestions).where(and(eq(adsExpertQuestions.tenantId, tenantId), lt(adsExpertQuestions.createdAt, before))).returning({ id: adsExpertQuestions.id });
  return r.length;
}
