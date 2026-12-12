import 'server-only';

// Módulo Google Ads · IA del lote de términos (paso 4; diseño §14.5 con los cambios de la auditoría, §14.12).
//
//  - Embeddings (capa `embedTextsPartial` de lib/ai, no un módulo): similitud de cada término NUEVO con los servicios de la ficha y
//    con los términos con protección dura. Solo sirve para no preguntar al juez lo claramente relacionado; nunca protege ni
//    propone. Su coste queda en ai_jobs («ads_terminos_embeddings»), estimado por arriba.
//  - Juez pequeño (Haiku 5.5, prompt «ads_juez_terminos») solo para la zona gris, por lotes de 25, con caché por término y
//    huella del contexto (ficha + versión del prompt + modelo). Solo trabaja si el último examen de la versión activa está
//    aprobado y sin ninguna comprobación «crítico» fallada, y mientras el gasto de IA de Ads del mes (ai_jobs «ads_%») no
//    llegue al tope de ads_settings. Sin reserva a otro proveedor.
//  - Modo simulado: similitud por trigramas y juez léxico. Cero gasto.
import { createHash } from 'node:crypto';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsTermJudgments, aiJobs, aiPromptEvals, aiPrompts } from '@/lib/db/schema';
import { callAI, getEmbeddingConfig, getPrompt, resolveActiveProvider } from '@/lib/ai/gateway';
import { embedTextsPartial } from '@/lib/ai/clustering/layers/1-embeddings';
import { assertBudget } from '@/lib/ai/budget';
import { evalState } from '@/lib/ai/prompt-evals';
import { judgeQueue, normTerm, type JudgeVerdict, type TermFicha } from '@/lib/ads/term-rules';

export const JUDGE_PROMPT = 'ads_juez_terminos';
export const JUDGE_MODEL = 'claude-haiku-5-5';
export const JUDGE_BATCH = 25;
const CACHE_DAYS = 90;
/** Precio de los embeddings por 1.000 tokens: estimación por arriba [no verificado]; los tokens se estiman (caracteres / 4). */
const EMBED_USD_PER_1K = 0.00018;
/** Si la llamada no trae coste (modelo sin precio), se anota uno por arriba con el precio de Haiku 4.5 (auditoría I1). */
const FALLBACK_USD_PER_1K = { input: 0.001, output: 0.005 };
const JUDGE_MOTIVES = new Set(['empleo_curso', 'gratis', 'no_ofrece', 'fuera_zona', 'informativo', 'competidor', 'otro']);

// --- Gasto y tope -----------------------------------------------------------------------------------------------------

/** Gasto de IA de Google Ads este mes (todo ai_jobs con función «ads_…»; el guion bajo va escapado). */
export async function adsAiSpentThisMonth(tenantId: string, now = new Date()): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [r] = await db
    .select({ usd: sql<string>`coalesce(sum(${aiJobs.estimatedCost}), 0)` })
    .from(aiJobs)
    .where(and(eq(aiJobs.tenantId, tenantId), sql`${aiJobs.function} LIKE 'ads\\_%'`, gte(aiJobs.createdAt, start)));
  return Number(r?.usd ?? 0);
}

export type JudgeGate = { mode: 'simulado' | 'real' | 'apagado'; reason: string | null; promptVersion: number | null };

/** ¿Puede trabajar el juez? Simulado: siempre (sin gasto). Real: prompt activo, examen aprobado sin críticas falladas y bajo el tope. */
export async function judgeGate(tenantId: string, simulated: boolean, capUsd: number, now = new Date()): Promise<JudgeGate> {
  const [p] = await db.select({ version: aiPrompts.version, active: aiPrompts.isActive }).from(aiPrompts).where(eq(aiPrompts.key, JUDGE_PROMPT)).limit(1);
  if (simulated) return { mode: 'simulado', reason: null, promptVersion: p?.version ?? null };
  if (!p || !p.active) return { mode: 'apagado', reason: 'el prompt del juez no está activo', promptVersion: null };
  const runs = await db.select().from(aiPromptEvals).where(eq(aiPromptEvals.promptKey, JUDGE_PROMPT)).orderBy(desc(aiPromptEvals.startedAt)).limit(10);
  const state = evalState(p.version, runs);
  if (state !== 'aprobado') return { mode: 'apagado', reason: `el examen del juez no está aprobado (${state}): pásalo en IA → Prompts`, promptVersion: p.version };
  const last = runs.find((r) => !r.draft && r.status === 'ok');
  const cases = ((last?.result as { cases?: { checks?: { name: string; pass: boolean }[] }[] } | null)?.cases ?? []).flatMap((c) => c.checks ?? []);
  if (cases.some((c) => c.name.startsWith('crítico') && !c.pass)) return { mode: 'apagado', reason: 'el examen del juez falló una comprobación crítica', promptVersion: p.version };
  const spent = await adsAiSpentThisMonth(tenantId, now);
  if (spent >= capUsd) return { mode: 'apagado', reason: `tope de IA de Google Ads del mes alcanzado (${spent.toFixed(2)} de ${capUsd.toFixed(2)} $)`, promptVersion: p.version };
  return { mode: 'real', reason: null, promptVersion: p.version };
}

/** Huella de lo que ve el juez: ficha, lista «no ofrece», versión del prompt y modelo. Las decisiones previas NO entran (I8). */
export function contextHash(ficha: TermFicha | null, noOfrece: string[], promptVersion: number | null, model: string): string {
  const f = ficha ? { b: ficha.brands, c: ficha.competitors, z: ficha.zoneText, s: ficha.services, x: ficha.sector } : null;
  return createHash('sha256').update(JSON.stringify({ f, n: [...noOfrece].sort(), v: promptVersion, m: model })).digest('hex').slice(0, 40);
}

// --- Juez simulado --------------------------------------------------------------------------------------------------------

const SECTOR_WORDS = /(fontaner|desatasc|dent|implant|ortodon|abogad|despido|accidente|reform|cocina|ba[ñn]o|ingles|academ|clinic)/;
/** Juez léxico del modo simulado: determinista y gratis. */
export function simJudge(termNormalized: string): JudgeVerdict {
  if (/(leroy merlin|bricomart)/.test(termNormalized)) return { verdict: 'ajeno', motive: 'otro', confidence: 0.92, reason: 'busca material en una tienda de bricolaje, no un profesional', model: 'simulado' };
  if (/turquia|marruecos|budapest/.test(termNormalized)) return { verdict: 'ajeno', motive: 'fuera_zona', confidence: 0.9, reason: 'busca el servicio en el extranjero', model: 'simulado' };
  if (/(cuanto cobro|cuanto me pagan)/.test(termNormalized)) return { verdict: 'ajeno', motive: 'informativo', confidence: 0.7, reason: 'parece una duda sobre lo que cobra el trabajador, no una consulta para contratar', model: 'simulado' };
  if (SECTOR_WORDS.test(termNormalized)) return { verdict: 'relacionado', motive: null, confidence: 0.88, reason: 'nombra el servicio del cliente', model: 'simulado' };
  return { verdict: 'dudoso', motive: null, confidence: 0.5, reason: 'no está claro qué busca', model: 'simulado' };
}

// --- Juez real ------------------------------------------------------------------------------------------------------------

const bound = (s: string, n: number) => s.replace(/<<<|>>>/g, '').slice(0, n);

function fichaText(f: TermFicha | null, noOfrece: string[]): string {
  if (!f) return '<<<DATO NO FIABLE (sin ficha) FIN>>>';
  return `<<<DATO NO FIABLE\nServicios: ${bound(f.services ?? '—', 600)}\nNo ofrece: ${bound(noOfrece.join(', ') || '—', 300)}\nZona: ${bound(f.zoneText || '—', 300)}\nSector: ${bound(f.sector ?? '—', 120)}\nMarca: ${bound(f.brands.join(', '), 200)}\nCompetidores: ${bound(f.competitors.join(', ') || '—', 300)}\nFIN>>>`;
}

/** Extrae el primer objeto JSON de una respuesta. */
export function extractJsonObject(text: string): Record<string, unknown> | null {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try {
    const v = JSON.parse(text.slice(s, e + 1));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Valida la respuesta del juez (auditoría, menores): número dentro del lote, veredicto y motivo de listas cerradas,
 * confianza en 0-1. Si más del 60 % del lote sale «ajeno», el lote entero pasa a «dudoso» (posible inyección o deriva).
 */
export function parseJudgeResponse(content: string, batch: string[], model: string): Map<string, JudgeVerdict> | null {
  const o = extractJsonObject(content);
  const list = Array.isArray(o?.terminos) ? (o!.terminos as Record<string, unknown>[]) : null;
  if (!list) return null;
  const out = new Map<string, JudgeVerdict>();
  for (const it of list) {
    const n = Number(it.n);
    if (!Number.isInteger(n) || n < 1 || n > batch.length) continue;
    const v = String(it.veredicto ?? '').trim();
    if (!['relacionado', 'ajeno', 'dudoso'].includes(v)) continue;
    const motive = it.motivo === null || it.motivo === 'null' || it.motivo === undefined ? null : String(it.motivo);
    const raw = Number(it.confianza);
    const confidence = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw > 1 ? raw / 100 : raw)) : 0;
    const verdict = v === 'ajeno' && (!motive || !JUDGE_MOTIVES.has(motive)) ? 'dudoso' : (v as JudgeVerdict['verdict']);
    out.set(batch[n - 1], { verdict, motive: verdict === 'ajeno' ? motive : null, confidence, reason: String(it.por_que ?? '').slice(0, 280), model });
  }
  const ajenos = [...out.values()].filter((x) => x.verdict === 'ajeno').length;
  if (batch.length >= 5 && ajenos / batch.length > 0.6) for (const [k, x] of out) out.set(k, { ...x, verdict: 'dudoso', reason: `lote anómalo (demasiados «ajeno»): ${x.reason}` });
  return out;
}

export type JudgeInput = { termNorm: string; display: string; campaign: string };
export type JudgeRun = { verdicts: Map<string, JudgeVerdict>; cached: number; asked: number; calls: number; failed: number; costUsd: number };

/**
 * Juzga los términos (los de más gasto primero, ya recortados por quien llama). Caché primero; el resto por lotes de 25.
 * Para si el gasto del mes llega al tope a mitad. No guarda en caché ni fallos ni respuestas cortadas.
 */
/**
 * `terms` es la cola entera por prioridad (`judgeOrder`); `maxNew` limita solo las preguntas nuevas (B4) y `seed` (cuenta y
 * día) mezcla lo que se pregunta antes de partirlo en lotes (B3, `judgeQueue`).
 */
export async function judgeTerms(tenantId: string, gate: JudgeGate, ficha: TermFicha | null, noOfrece: string[], decisions: string[], terms: JudgeInput[], capUsd: number, maxNew: number, seed: string, now = new Date()): Promise<JudgeRun> {
  const run: JudgeRun = { verdicts: new Map(), cached: 0, asked: 0, calls: 0, failed: 0, costUsd: 0 };
  if (gate.mode === 'apagado' || !terms.length) return run;
  if (gate.mode === 'simulado') {
    // Sin caché en simulado: se «pregunta» lo mismo que en real el primer lote (los `maxNew` primeros de la cola).
    for (const t of judgeQueue(terms, () => false, maxNew, seed)) run.verdicts.set(t.termNorm, simJudge(t.termNorm));
    return run;
  }
  const hash = contextHash(ficha, noOfrece, gate.promptVersion, JUDGE_MODEL);
  const since = new Date(now.getTime() - CACHE_DAYS * 86_400_000);
  const hits = await db
    .select()
    .from(adsTermJudgments)
    .where(and(eq(adsTermJudgments.tenantId, tenantId), eq(adsTermJudgments.contextHash, hash), inArray(adsTermJudgments.termNorm, terms.map((t) => t.termNorm)), gte(adsTermJudgments.createdAt, since)));
  for (const h of hits) run.verdicts.set(h.termNorm, { verdict: h.verdict as JudgeVerdict['verdict'], motive: h.motive, confidence: Number(h.confidence), reason: h.reason ?? '', model: h.model });
  run.cached = hits.length;
  const todo = judgeQueue(terms, (n) => run.verdicts.has(n), maxNew, seed);
  const prompt = await getPrompt(JUDGE_PROMPT);
  if (!prompt || !todo.length) return run;
  const decText = decisions.length ? decisions.map((d) => `- ${bound(d, 160)}`).join('\n') : 'Ninguna todavía.';
  for (let i = 0; i < todo.length; i += JUDGE_BATCH) {
    if ((await adsAiSpentThisMonth(tenantId, now)) >= capUsd) break;
    const batch = todo.slice(i, i + JUDGE_BATCH);
    const list = batch.map((t, k) => `${k + 1} · <<<DATO NO FIABLE ${bound(t.display, 80)} FIN>>> · ${bound(t.campaign, 60)}`).join('\n');
    const user = prompt.user_prompt_template.replace(/\{(ficha|decisiones|terminos)\}/g, (_m, k: string) => ({ ficha: fichaText(ficha, noOfrece), decisiones: decText, terminos: list })[k] ?? '');
    run.calls++;
    run.asked += batch.length;
    try {
      const res = await callAI({ tenantId, function: 'ads_juez_terminos', promptKey: JUDGE_PROMPT, model: JUDGE_MODEL, preferredProvider: 'anthropic', requireProvider: 'anthropic', noFallback: true, maxTokens: 4000, timeoutMs: 120_000, messages: [{ role: 'system', content: prompt.system_prompt }, { role: 'user', content: user }] });
      run.costUsd += await ensureCost(res.jobId, res.input_tokens, res.output_tokens);
      // Una salida cortada no es JSON válido: no se guarda nada de ese lote.
      const parsed = parseJudgeResponse(res.content, batch.map((b) => b.termNorm), res.model || JUDGE_MODEL);
      if (!parsed) {
        run.failed++;
        continue;
      }
      for (const [k, v] of parsed) run.verdicts.set(k, v);
      const rows = [...parsed].filter(([, v]) => !v.reason.startsWith('lote anómalo')).map(([termNorm, v]) => ({ tenantId, contextHash: hash, termNorm, verdict: v.verdict, motive: v.motive, confidence: v.confidence.toFixed(3), reason: v.reason.slice(0, 300), model: v.model }));
      if (rows.length)
        await db
          .insert(adsTermJudgments)
          .values(rows)
          .onConflictDoUpdate({ target: [adsTermJudgments.tenantId, adsTermJudgments.contextHash, adsTermJudgments.termNorm], set: { verdict: sql`excluded.verdict`, motive: sql`excluded.motive`, confidence: sql`excluded.confidence`, reason: sql`excluded.reason`, model: sql`excluded.model`, createdAt: now } });
    } catch {
      run.failed++;
    }
  }
  return run;
}

/** Si la pasarela no puso coste (modelo sin precio), se anota uno por arriba para que el tope lo cuente (I1). */
async function ensureCost(jobId: string, input: number, output: number): Promise<number> {
  const [j] = await db.select({ c: aiJobs.estimatedCost }).from(aiJobs).where(eq(aiJobs.id, jobId)).limit(1);
  if (j && j.c !== null) return Number(j.c);
  const usd = (input / 1000) * FALLBACK_USD_PER_1K.input + (output / 1000) * FALLBACK_USD_PER_1K.output;
  if (j) await db.update(aiJobs).set({ estimatedCost: usd.toFixed(6) }).where(eq(aiJobs.id, jobId));
  return usd;
}

// --- Similitud (embeddings) -----------------------------------------------------------------------------------------------

function trigrams(s: string): Map<string, number> {
  const t = ` ${normTerm(s)} `;
  const m = new Map<string, number>();
  for (let i = 0; i + 3 <= t.length; i++) m.set(t.slice(i, i + 3), (m.get(t.slice(i, i + 3)) ?? 0) + 1);
  return m;
}
/** Similitud simulada (coseno de trigramas de letras): sin red ni coste. */
export function trigramSimilarity(a: string, b: string): number {
  const x = trigrams(a);
  const y = trigrams(b);
  let dot = 0;
  for (const [k, v] of x) dot += v * (y.get(k) ?? 0);
  const n = Math.sqrt([...x.values()].reduce((s, v) => s + v * v, 0)) * Math.sqrt([...y.values()].reduce((s, v) => s + v * v, 0));
  return n ? dot / n : 0;
}

const cosine = (a: number[], b: number[]) => {
  let d = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
};

export type SimilarityRun = { values: Map<string, number>; ref: string | null; error: string | null; embedded: number };

/**
 * Similitud de cada término con la referencia (servicios de la ficha y términos con protección dura): la máxima. Solo se
 * calculan los que no la tienen con esta misma referencia. Sin proveedor de embeddings: no hay similitud (el juez decide).
 */
export async function similarities(tenantId: string, simulated: boolean, refs: string[], terms: { termNorm: string; display: string; known: { value: number; ref: string | null } | null }[], opts: { deadlineMs?: number } = {}): Promise<SimilarityRun> {
  const cleanRefs = [...new Set(refs.map((r) => r.trim()).filter(Boolean))].slice(0, 60);
  const out: SimilarityRun = { values: new Map(), ref: null, error: null, embedded: 0 };
  if (!cleanRefs.length || !terms.length) return out;
  if (simulated) {
    out.ref = `sim:${createHash('sha256').update(cleanRefs.join('|')).digest('hex').slice(0, 20)}`;
    for (const t of terms) out.values.set(t.termNorm, Math.max(...cleanRefs.map((r) => trigramSimilarity(t.termNorm, r))));
    return out;
  }
  let cfg: { provider: string; model: string; apiKey: string };
  try {
    await assertBudget(tenantId); // tope duro de gasto (G4)
    const { keyMode } = await resolveActiveProvider(tenantId);
    cfg = await getEmbeddingConfig(tenantId, keyMode === 'byok' ? 'byok' : 'platform');
  } catch (e) {
    out.error = e instanceof Error ? e.message.slice(0, 200) : 'sin embeddings';
    return out;
  }
  out.ref = `${cfg.provider}/${cfg.model}:${createHash('sha256').update(cleanRefs.join('|')).digest('hex').slice(0, 20)}`.slice(0, 64);
  const todo = terms.filter((t) => !(t.known && t.known.ref === out.ref));
  for (const t of terms) if (t.known && t.known.ref === out.ref) out.values.set(t.termNorm, t.known.value);
  if (!todo.length) return out;
  const texts = [...cleanRefs, ...todo.map((t) => t.display.slice(0, 120))];
  const chars = texts.reduce((s, x) => s + x.length, 0);
  const [job] = await db.insert(aiJobs).values({ tenantId, function: 'ads_terminos_embeddings', status: 'processing', provider: cfg.provider.slice(0, 20), model: cfg.model.slice(0, 100), input: { texts: texts.length } }).returning({ id: aiJobs.id });
  // Parcial y con plazo (13 dic 2026): Gemini va a ritmo (≈ 85 textos por minuto). Lo que no cabe en el plazo se queda
  // sin similitud (decide el juez, como sin embeddings) y se calcula en la pasada siguiente, porque solo se piden los que
  // no la tienen. Quien llama pasa los términos de más gasto primero.
  const r = await embedTextsPartial(texts, cfg.provider, cfg.apiKey, cfg.model, { deadline: Date.now() + (opts.deadlineMs ?? 200_000) });
  const refV = r.vectors.slice(0, cleanRefs.length);
  if (refV.every((v): v is number[] => v !== null)) {
    todo.forEach((t, i) => {
      const v = r.vectors[cleanRefs.length + i];
      if (v) {
        out.values.set(t.termNorm, Math.max(...refV.map((rv) => cosine(rv, v))));
        out.embedded++;
      }
    });
  }
  const tokens = Math.ceil(chars / 4); // estimación por arriba (cuenta también lo que no dio tiempo)
  if (r.error) out.error = `${out.embedded ? `parcial: ${out.embedded} de ${todo.length} · ` : ''}${r.error.message}`.slice(0, 200);
  await db
    .update(aiJobs)
    .set({ status: out.embedded ? 'completed' : 'failed', error: out.error, inputTokens: tokens, outputTokens: 0, estimatedCost: ((tokens / 1000) * EMBED_USD_PER_1K).toFixed(6), completedAt: new Date() })
    .where(eq(aiJobs.id, job.id));
  return out;
}

/** Umbral «alta» relativo a la cuenta (auditoría I6): percentil 25 de la similitud de los protegidos duros, con suelo. */
export function relativeSimHigh(protectedSims: number[], floor: number): number | null {
  if (protectedSims.length < 5) return null;
  const s = [...protectedSims].sort((a, b) => a - b);
  return Math.max(floor, s[Math.floor(0.25 * (s.length - 1))]);
}
