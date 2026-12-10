import 'server-only';

// Módulo Google Ads · IA de planificación (paso 10; directiva de optimización de IA de CLAUDE.md e investigación 6).
//
//  - Sintonía término → anuncio → landing (LAN-02): es SIMILITUD, no razonamiento → embeddings (capa `embedTexts` de
//    lib/ai, no un módulo), una vez por semana, solo lo nuevo, con su fila en ai_jobs («ads_sintonia_embeddings») y dentro
//    del tope mensual de IA de Ads. No se pide a ningún modelo que «explique» los peores casos: el código ya dice cuál de
//    las tres similitudes falla y qué hacer (ahorro frente a la propuesta Hk de la investigación).
//  - Redactor de anuncios anclado (ANU-05): SOLO bajo petición de una persona y como borrador. Sonnet 5.5 redacta
//    (`ads_redactor_anuncios`, prompt sembrado por migración con examen); el código comprueba después longitudes, vetos del
//    sector y anclaje (cada cifra o promesa debe estar en la ficha o en la landing). Sin segundo modelo de juez: el anclaje
//    por código basta para un borrador que revisa una persona (ahorro frente a «So → C → So»).
//  - Modo simulado: similitud por trigramas y borrador determinista. Cero gasto.
import { createHash } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiJobs, aiPromptEvals, aiPrompts } from '@/lib/db/schema';
import { callAI, getEmbeddingConfig, getPrompt, resolveActiveProvider } from '@/lib/ai/gateway';
import { embedTexts } from '@/lib/ai/clustering/layers/1-embeddings';
import { assertBudget } from '@/lib/ai/budget';
import { evalState } from '@/lib/ai/prompt-evals';
import { adsAiSpentThisMonth, extractJsonObject, trigramSimilarity } from '@/lib/ads/term-ai';
import { normTerm } from '@/lib/ads/term-rules';
import { textIssues } from '@/lib/ads/plan-rules';

export const DRAFTER_PROMPT = 'ads_redactor_anuncios';
export const DRAFTER_MODEL = 'claude-sonnet-5-5';
const EMBED_USD_PER_1K = 0.00018;
const FALLBACK_USD_PER_1K = { input: 0.003, output: 0.015 };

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

// --- Sintonía (LAN-02) -------------------------------------------------------------------------------------------------

export type TuningPair = { term: string; adGroupNativeId: string; campaignNativeId: string; cost: number; adText: string | null; landingText: string | null; url: string | null };
export type TuningResult = { rows: { term: string; adGroupNativeId: string; campaignNativeId: string; cost: number; termAd: number | null; termLanding: number | null; adLanding: number | null; url: string | null }[]; error: string | null; ref: string | null };

/** Tres similitudes por término (con su anuncio y su página). Simulado: trigramas, gratis. Real: embeddings con tope. */
export async function tuningSimilarities(tenantId: string, simulated: boolean, pairs: TuningPair[], capUsd: number, now = new Date()): Promise<TuningResult> {
  const out: TuningResult = { rows: [], error: null, ref: null };
  if (!pairs.length) return out;
  let sim: (a: string, b: string) => number;
  if (simulated) {
    sim = trigramSimilarity;
    out.ref = 'simulado';
  } else {
    if ((await adsAiSpentThisMonth(tenantId, now)) >= capUsd) return { ...out, error: 'tope de IA de Google Ads del mes alcanzado' };
    let cfg: { provider: string; model: string; apiKey: string };
    try {
      await assertBudget(tenantId); // tope duro de gasto (G4)
      const { keyMode } = await resolveActiveProvider(tenantId);
      cfg = await getEmbeddingConfig(tenantId, keyMode === 'byok' ? 'byok' : 'platform');
    } catch (e) {
      return { ...out, error: e instanceof Error ? e.message.slice(0, 200) : 'sin embeddings' };
    }
    const texts = [...new Set(pairs.flatMap((p) => [p.term, p.adText, p.landingText]).filter((x): x is string => Boolean(x)).map((x) => x.slice(0, 600)))];
    const chars = texts.reduce((s, x) => s + x.length, 0);
    const [job] = await db.insert(aiJobs).values({ tenantId, function: 'ads_sintonia_embeddings', status: 'processing', provider: cfg.provider.slice(0, 20), model: cfg.model.slice(0, 100), input: { texts: texts.length } }).returning({ id: aiJobs.id });
    try {
      const vecs = await embedTexts(texts, cfg.provider, cfg.apiKey, cfg.model);
      const idx = new Map(texts.map((t, i) => [t, vecs[i]]));
      sim = (a, b) => {
        const va = idx.get(a.slice(0, 600));
        const vb = idx.get(b.slice(0, 600));
        return va && vb ? cosine(va, vb) : 0;
      };
      const tokens = Math.ceil(chars / 4);
      await db.update(aiJobs).set({ status: 'completed', inputTokens: tokens, outputTokens: 0, estimatedCost: ((tokens / 1000) * EMBED_USD_PER_1K).toFixed(6), completedAt: new Date() }).where(eq(aiJobs.id, job.id));
      out.ref = `${cfg.provider}/${cfg.model}`.slice(0, 64);
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 200) : 'error de embeddings';
      await db.update(aiJobs).set({ status: 'failed', error: msg, completedAt: new Date() }).where(eq(aiJobs.id, job.id));
      return { ...out, error: msg };
    }
  }
  const r = (x: number) => Math.round(x * 1000) / 1000;
  out.rows = pairs.map((p) => ({
    term: p.term,
    adGroupNativeId: p.adGroupNativeId,
    campaignNativeId: p.campaignNativeId,
    cost: p.cost,
    url: p.url,
    termAd: p.adText ? r(sim(p.term, p.adText)) : null,
    termLanding: p.landingText ? r(sim(p.term, p.landingText)) : null,
    adLanding: p.adText && p.landingText ? r(sim(p.adText, p.landingText)) : null
  }));
  return out;
}

// --- Redactor de anuncios (ANU-05) --------------------------------------------------------------------------------------

export type DraftGate = { mode: 'simulado' | 'real' | 'apagado'; reason: string | null };

export async function drafterGate(tenantId: string, simulated: boolean, capUsd: number, now = new Date()): Promise<DraftGate> {
  if (simulated) return { mode: 'simulado', reason: null };
  const [p] = await db.select({ version: aiPrompts.version, active: aiPrompts.isActive }).from(aiPrompts).where(eq(aiPrompts.key, DRAFTER_PROMPT)).limit(1);
  if (!p || !p.active) return { mode: 'apagado', reason: 'el prompt del redactor no está activo' };
  const runs = await db.select().from(aiPromptEvals).where(eq(aiPromptEvals.promptKey, DRAFTER_PROMPT)).orderBy(desc(aiPromptEvals.startedAt)).limit(10);
  const state = evalState(p.version, runs);
  if (state !== 'aprobado') return { mode: 'apagado', reason: `el examen del redactor no está aprobado (${state}): pásalo en IA → Prompts` };
  const last = runs.find((r) => !r.draft && r.status === 'ok');
  const checks = ((last?.result as { cases?: { checks?: { name: string; pass: boolean }[] }[] } | null)?.cases ?? []).flatMap((c) => c.checks ?? []);
  if (checks.some((c) => c.name.startsWith('crítico') && !c.pass)) return { mode: 'apagado', reason: 'el examen del redactor falló una comprobación crítica' };
  const spent = await adsAiSpentThisMonth(tenantId, now);
  if (spent >= capUsd) return { mode: 'apagado', reason: `tope de IA de Google Ads del mes alcanzado (${spent.toFixed(2)} de ${capUsd.toFixed(2)} $)` };
  return { mode: 'real', reason: null };
}

export type DraftInput = { fichaText: string; landingText: string; groupText: string; sector: string | null; sources: string };
export type DraftLine = { text: string; issues: string[] };
export type Draft = { headlines: DraftLine[]; descriptions: DraftLine[]; model: string; costUsd: number | null };

const bound = (s: string, n: number) => s.replace(/<<<|>>>/g, '').slice(0, n);
/** Palabras que hacen de una frase una afirmación comprobable (cifras, precios, plazos, garantías). */
const CLAIM = /(\d|€|%|\bgratis\b|\bgarantiz|\banos de\b|\bexperiencia\b|\bdescuento\b|\bofert|\bpremi|\bcertific)/;

/** Comprueba un borrador por código: longitudes, vetos del sector y anclaje en la ficha o la landing. */
export function checkDraft(raw: { headlines: string[]; descriptions: string[] }, input: { sector: string | null; sources: string }): { headlines: DraftLine[]; descriptions: DraftLine[] } {
  const src = normTerm(input.sources);
  const anchored = (t: string) => {
    const n = normTerm(t);
    if (!CLAIM.test(n)) return true;
    // Cada número y cada palabra «de promesa» tiene que estar en las fuentes.
    const tokens = n.split(' ').filter((w) => /\d/.test(w) || CLAIM.test(w));
    return tokens.every((w) => src.includes(w.replace(/[€%]/g, '')));
  };
  const line = (t: string, max: number): DraftLine => {
    const issues: string[] = [];
    if (t.length > max) issues.push(`${t.length} caracteres (máximo ${max})`);
    issues.push(...textIssues(t, input.sector));
    if (!anchored(t)) issues.push('afirma algo que no está en la ficha ni en la página');
    return { text: t, issues };
  };
  return {
    headlines: raw.headlines.slice(0, 15).map((t) => line(String(t), 30)),
    descriptions: raw.descriptions.slice(0, 4).map((t) => line(String(t), 90))
  };
}

export function parseDraft(content: string): { headlines: string[]; descriptions: string[] } | null {
  const o = extractJsonObject(content);
  if (!o || !Array.isArray(o.titulares) || !Array.isArray(o.descripciones)) return null;
  const clean = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim();
  return { headlines: (o.titulares as unknown[]).map(clean).filter(Boolean), descriptions: (o.descripciones as unknown[]).map(clean).filter(Boolean) };
}

/** Borrador simulado: frases sacadas de la ficha y de la página, sin inventar nada. */
export function simDraft(input: DraftInput): { headlines: string[]; descriptions: string[] } {
  const words = input.groupText.split('\n')[0]?.replace(/^Grupo:\s*/, '') ?? 'Servicio';
  const city = input.fichaText.match(/Zona: ([^\n,]+)/)?.[1]?.trim() ?? '';
  const brand = input.fichaText.match(/Marca: ([^\n,]+)/)?.[1]?.trim() ?? '';
  const h = [words, city ? `${words.split(' ')[0]} en ${city}` : words, brand, 'Pide presupuesto', 'Llámanos hoy'].map((x) => x.slice(0, 30)).filter(Boolean);
  return { headlines: [...new Set(h)], descriptions: [`${words} en ${city || 'tu zona'}.`.slice(0, 90), `${brand || 'Nuestro equipo'} te atiende. Pide información sin compromiso.`.slice(0, 90)] };
}

export async function draftAd(tenantId: string, gate: DraftGate, input: DraftInput): Promise<Draft | { error: string }> {
  if (gate.mode === 'apagado') return { error: gate.reason ?? 'el redactor no está disponible' };
  if (gate.mode === 'simulado') {
    const raw = simDraft(input);
    return { ...checkDraft(raw, input), model: 'simulado', costUsd: 0 };
  }
  const prompt = await getPrompt(DRAFTER_PROMPT);
  if (!prompt) return { error: 'el prompt del redactor no está activo' };
  const user = prompt.user_prompt_template.replace(/\{(ficha|landing|grupo)\}/g, (_m, k: string) => ({ ficha: `<<<DATO NO FIABLE\n${bound(input.fichaText, 1500)}\nFIN>>>`, landing: `<<<DATO NO FIABLE\n${bound(input.landingText, 2500)}\nFIN>>>`, grupo: `<<<DATO NO FIABLE\n${bound(input.groupText, 800)}\nFIN>>>` })[k] ?? '');
  try {
    const res = await callAI({ tenantId, function: 'ads_redactor_anuncios', promptKey: DRAFTER_PROMPT, model: DRAFTER_MODEL, preferredProvider: 'anthropic', requireProvider: 'anthropic', noFallback: true, maxTokens: 2500, timeoutMs: 120_000, messages: [{ role: 'system', content: prompt.system_prompt }, { role: 'user', content: user }] });
    const [j] = await db.select({ c: aiJobs.estimatedCost }).from(aiJobs).where(eq(aiJobs.id, res.jobId)).limit(1);
    let cost = j?.c === null || j?.c === undefined ? null : Number(j.c);
    if (cost === null) {
      cost = (res.input_tokens / 1000) * FALLBACK_USD_PER_1K.input + (res.output_tokens / 1000) * FALLBACK_USD_PER_1K.output;
      await db.update(aiJobs).set({ estimatedCost: cost.toFixed(6) }).where(eq(aiJobs.id, res.jobId));
    }
    const raw = parseDraft(res.content);
    if (!raw) return { error: 'la respuesta del redactor no es el JSON pedido' };
    return { ...checkDraft(raw, input), model: res.model || DRAFTER_MODEL, costUsd: cost };
  } catch {
    return { error: 'el redactor no respondió (detalle en el registro de IA)' };
  }
}

/** Huella corta de un texto (para no volver a pedir lo mismo). */
export const textHash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);
