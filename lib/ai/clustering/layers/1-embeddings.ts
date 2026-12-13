import { DEFAULT_EMBEDDING_MODEL } from '@/lib/ai/provider-meta';
import type { KeywordInput, PipelineConfig } from '../types';

const BATCH_SIZE = 100;
// Tiempo máximo por petición de embeddings (I11): antes no tenían y una petición colgada paraba el clustering.
const EMBED_TIMEOUT_MS = 60_000;

// La columna `embedding` en BD es vector(1536) fijo (tamaño de OpenAI).
// Voyage (1024) devuelve menos dimensiones — se rellena con ceros hasta
// 1536 para poder guardarlo en la misma columna. Gemini (gemini-embedding-001)
// soporta Matryoshka Representation Learning y se le pide 1536 nativamente
// (ver embedTextsGeminiPartial), así que para Gemini este padding es un no-op.
// Añadir dimensiones en cero no cambia el producto escalar ni la norma
// de un vector, así que la similitud coseno entre dos vectores del MISMO
// proveedor se preserva exactamente. Lo que este padding NO resuelve es
// comparar vectores de proveedores distintos entre sí — son espacios
// vectoriales diferentes, ese estilo de comparación no tiene sentido
// semántico independientemente del padding. Esto solo da resultados
// fiables si un proyecto usa siempre el mismo proveedor de embeddings.
const TARGET_DIMENSIONS = 1536;

function padToTargetDimensions(vector: number[]): number[] {
  if (vector.length >= TARGET_DIMENSIONS) {
    return vector.slice(0, TARGET_DIMENSIONS);
  }
  return [...vector, ...new Array(TARGET_DIMENSIONS - vector.length).fill(0)];
}

async function embedBatchVoyage(
  texts: string[],
  apiKey: string,
  model: string
): Promise<number[][]> {
  const res = await fetch('https://api.voyageai.com/v1/embeddings', {
    method: 'POST',
    signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ input: texts, model }),
  });
  if (!res.ok) {
    throw new Error(`Voyage AI embeddings error (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  return data.data.map((d: { embedding: number[] }) => d.embedding);
}

async function embedBatchOpenAI(
  texts: string[],
  apiKey: string,
  model: string
): Promise<number[][]> {
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ input: texts, model }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI embeddings error (${res.status}): ${await res.text()}`);
  }
  const data = await res.json();
  return data.data.map((d: { embedding: number[] }) => d.embedding);
}

// --- Gemini: ritmo y reintento ante el límite (13 dic 2026) ------------------------------------------------------------
// La capa gratuita de Gemini cuenta cada texto como una petición (unas 100 por minuto; sin verificar). Antes se lanzaban
// las 100 de cada tanda a la vez y las tandas seguidas: con 300 textos saltaba el límite POR MINUTO (429) aunque el día
// estuviera casi sin gastar, y un solo 429 tiraba todo el cálculo. Ahora:
//   - como mucho GEMINI_CONCURRENCY a la vez y una salida cada GEMINI_GAP_MS (≈ 85 por minuto), compartido por todo el
//     proceso (en globalThis: un solo ritmo aunque el módulo se empaquete dos veces);
//   - ante un 429 por minuto se espera lo que diga Gemini (retryDelay, entre 5 y 65 s) y se reintenta ese texto, sin
//     perder lo ya calculado;
//   - todo dentro de un PLAZO por llamada (reloj de pared; por defecto 240 s): ni las esperas ni la cola pasan de él.
//     Las búsquedas interactivas piden un plazo corto y caen en seguida a su respaldo (por palabras);
//   - el límite DIARIO no se espera: falla en seguida y el mensaje lo dice primero (Ads guarda 200 caracteres).
export const GEMINI_GAP_MS = 700;
const GEMINI_CONCURRENCY = 4;
const GEMINI_MAX_RETRIES = 4;
export const DEFAULT_EMBED_DEADLINE_MS = 240_000;

/** Opciones de una llamada: `deadline` = instante (ms) a partir del cual no se espera ni se lanza nada más. */
export type EmbedOptions = { deadline?: number };

const GS = globalThis as unknown as { __kijuGeminiNextSlot?: number };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type GeminiLimit = { kind: 'minuto' | 'diario' | 'otro'; retryMs: number | null; quota: string | null };

/** Lee el cuerpo de un 429 de Gemini: qué límite saltó y cuánto pide esperar. */
export function classifyGemini429(body: string): GeminiLimit {
  const quota = body.match(/"quotaId"\s*:\s*"([^"]+)"/)?.[1] ?? body.match(/"quotaMetric"\s*:\s*"([^"]+)"/)?.[1] ?? null;
  const delay = body.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/)?.[1];
  const retryMs = delay ? Math.round(Number(delay) * 1000) : null;
  const kind = /PerDay|per.?day|daily/i.test(body) ? 'diario' : /PerMinute|per.?minute/i.test(body) || retryMs !== null ? 'minuto' : 'otro';
  return { kind, retryMs, quota };
}

export class GeminiRateLimitError extends Error {
  constructor(public limit: GeminiLimit, body: string, why = '') {
    const what = limit.kind === 'diario' ? 'límite diario' : limit.kind === 'minuto' ? 'límite por minuto' : 'límite';
    super(`Gemini embeddings error (429, ${what}${limit.quota ? `, ${limit.quota}` : ''})${why ? ` ${why}` : ''}: ${body.replace(/\s+/g, ' ').slice(0, 600)}`);
  }
}

/** Plazo agotado sin haber recibido un 429 (ritmo + volumen): el mensaje lo dice para no confundirlo con la cuota. */
export class EmbedDeadlineError extends Error {
  constructor(done: number, total: number) {
    super(`Embeddings: plazo agotado (rate limit propio) con ${done} de ${total} textos`);
  }
}

type GeminiDeps = { fetch: typeof fetch; sleep: (ms: number) => Promise<void>; gapMs: number; now: () => number };
const realGeminiDeps = (): GeminiDeps => ({ fetch: globalThis.fetch, sleep, gapMs: GEMINI_GAP_MS, now: Date.now });

/**
 * Uno a uno (Gemini no tiene lote equivalente en esta API), a ritmo, con reintento ante el límite por minuto y dentro
 * del plazo. Devuelve lo calculado (null en lo que no dio tiempo) y el primer error; nunca lanza.
 */
export async function embedTextsGeminiPartial(texts: string[], apiKey: string, model: string, opts: EmbedOptions = {}, deps: GeminiDeps = realGeminiDeps()): Promise<{ vectors: (number[] | null)[]; error: Error | null }> {
  const vectors: (number[] | null)[] = new Array(texts.length).fill(null);
  const deadline = opts.deadline ?? deps.now() + DEFAULT_EMBED_DEADLINE_MS;
  let next = 0;
  let failure: Error | null = null;
  let done = 0;
  const one = async (text: string): Promise<number[]> => {
    for (let attempt = 0; ; attempt++) {
      if (failure) throw failure;
      // Turno en el ritmo compartido; si llega después del plazo, no se espera.
      const now = deps.now();
      const at = deps.gapMs > 0 ? Math.max(now, GS.__kijuGeminiNextSlot ?? 0) : now;
      if (at > deadline) throw new EmbedDeadlineError(done, texts.length);
      if (deps.gapMs > 0) GS.__kijuGeminiNextSlot = at + deps.gapMs;
      if (at > now) await deps.sleep(at - now);
      if (failure) throw failure;
      const res = await deps.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${apiKey}`, {
        method: 'POST',
        signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: { parts: [{ text }] }, outputDimensionality: TARGET_DIMENSIONS })
      });
      if (res.ok) {
        const data = await res.json();
        return data.embedding.values as number[];
      }
      const body = await res.text();
      if (res.status !== 429) throw new Error(`Gemini embeddings error (${res.status}): ${body.slice(0, 600)}`);
      const limit = classifyGemini429(body);
      if (limit.kind === 'diario') throw new GeminiRateLimitError(limit, body);
      const wait = Math.min(65_000, Math.max(5_000, (limit.retryMs ?? 60_000) + 1_000));
      if (attempt >= GEMINI_MAX_RETRIES) throw new GeminiRateLimitError(limit, body, `tras ${attempt} reintentos`);
      if (deps.now() + wait > deadline) throw new GeminiRateLimitError(limit, body, 'sin tiempo para esperar dentro del plazo');
      // Todos los hilos se paran: el límite es de la clave, no de esta petición.
      if (deps.gapMs > 0) GS.__kijuGeminiNextSlot = Math.max(GS.__kijuGeminiNextSlot ?? 0, deps.now() + wait);
      await deps.sleep(wait);
    }
  };
  const worker = async () => {
    while (!failure && next < texts.length) {
      const i = next++;
      try {
        vectors[i] = await one(texts[i]);
        done++;
      } catch (e) {
        failure ??= e instanceof Error ? e : new Error(String(e));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(GEMINI_CONCURRENCY, texts.length) }, worker));
  return { vectors, error: failure };
}

/** Como la parcial, pero todo o nada: lanza el primer error. */
export async function embedTextsGemini(texts: string[], apiKey: string, model: string, opts: EmbedOptions = {}, deps?: GeminiDeps): Promise<number[][]> {
  const r = await embedTextsGeminiPartial(texts, apiKey, model, opts, deps);
  if (r.error) throw r.error;
  return r.vectors as number[][];
}


// `provider` aquí es el proveedor de EMBEDDINGS ya resuelto por
// getEmbeddingConfig() (lib/ai/gateway.ts) — puede ser 'voyage' explícito
// (elegido en la subsección de embeddings de la UI) o 'anthropic' cuando
// el tenant no configuró un proveedor de embeddings propio (fallback:
// mismo proveedor que el chat, y Anthropic no tiene API de embeddings
// propia, así que ese fallback también usa Voyage).
function getEmbedBatchFn(provider: string) {
  if (provider === 'deepseek') {
    throw new Error(
      'DeepSeek no tiene API de embeddings propia. Configura un proveedor de embeddings específico (OpenAI, Gemini o Voyage AI) en IA & Modelos.'
    );
  }

  const embedBatch =
    provider === 'anthropic' || provider === 'voyage'
      ? embedBatchVoyage
      : provider === 'openai'
        ? embedBatchOpenAI
        : null;

  if (!embedBatch) {
    throw new Error(`Proveedor de embeddings desconocido: ${provider}`);
  }

  return embedBatch;
}

// Vectoriza textos arbitrarios (no necesariamente keywords sueltas) —
// la usan tanto embedKeywords() de abajo como lib/ai/clustering/feedback/
// (capture.ts vectoriza "título: keyword1, keyword2..." de un cluster
// confirmado, retrieval.ts vectoriza el mismo tipo de texto para
// comparar). Ya devuelve los vectores con el padding a 1536 aplicado.
export async function embedTexts(
  texts: string[],
  provider: string,
  apiKey: string,
  model: string = DEFAULT_EMBEDDING_MODEL[provider] ?? '',
  opts: EmbedOptions = {}
): Promise<number[][]> {
  const r = await embedTextsPartial(texts, provider, apiKey, model, opts);
  if (r.error) throw r.error;
  return r.vectors as number[][];
}

/**
 * Parcial (13 dic 2026): devuelve lo que dio tiempo a calcular dentro del plazo (null en el resto) y el primer error,
 * para guardar el avance y completar el resto en la pasada siguiente. Nunca lanza por el proveedor (sí si no existe).
 */
export async function embedTextsPartial(
  texts: string[],
  provider: string,
  apiKey: string,
  model: string = DEFAULT_EMBEDDING_MODEL[provider] ?? '',
  opts: EmbedOptions = {}
): Promise<{ vectors: (number[] | null)[]; error: Error | null }> {
  if (provider === 'gemini') {
    const r = await embedTextsGeminiPartial(texts, apiKey, model, opts);
    return { vectors: r.vectors.map((v) => (v ? padToTargetDimensions(v) : null)), error: r.error };
  }
  const embedBatch = getEmbedBatchFn(provider);
  const vectors: (number[] | null)[] = new Array(texts.length).fill(null);
  const deadline = opts.deadline ?? Date.now() + DEFAULT_EMBED_DEADLINE_MS;
  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    if (Date.now() > deadline) return { vectors, error: new EmbedDeadlineError(i, texts.length) };
    try {
      const embeddings = await embedBatch(texts.slice(i, i + BATCH_SIZE), apiKey, model);
      embeddings.forEach((e, j) => (vectors[i + j] = padToTargetDimensions(e)));
    } catch (e) {
      return { vectors, error: e instanceof Error ? e : new Error(String(e)) };
    }
  }
  return { vectors, error: null };
}

export async function embedKeywords(
  keywords: KeywordInput[],
  provider: string,
  apiKey: string,
  model: string,
  _config: PipelineConfig
): Promise<Array<{ keyword: KeywordInput; embedding: number[] }>> {
  const embeddings = await embedTexts(
    keywords.map((k) => k.keyword),
    provider,
    apiKey,
    model
  );

  return keywords.map((keyword, idx) => ({ keyword, embedding: embeddings[idx] }));
}
