import { DEFAULT_EMBEDDING_MODEL } from '@/lib/ai/provider-meta';
import type { KeywordInput, PipelineConfig } from '../types';

const BATCH_SIZE = 100;
// Tiempo máximo por petición de embeddings (I11): antes no tenían y una petición colgada paraba el clustering.
const EMBED_TIMEOUT_MS = 60_000;

// La columna `embedding` en BD es vector(1536) fijo (tamaño de OpenAI).
// Voyage (1024) devuelve menos dimensiones — se rellena con ceros hasta
// 1536 para poder guardarlo en la misma columna. Gemini (gemini-embedding-001)
// soporta Matryoshka Representation Learning y se le pide 1536 nativamente
// (ver embedBatchGemini), así que para Gemini este padding es un no-op.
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
//     proceso (una búsqueda suelta espera como mucho unos segundos detrás de un cálculo grande);
//   - ante un 429 por minuto se espera lo que diga Gemini (retryDelay, entre 5 y 65 s) y se reintenta ese texto, sin
//     perder lo ya calculado, hasta GEMINI_MAX_WAIT_MS de esperas en total por llamada;
//   - el límite DIARIO no se espera: falla en seguida y el mensaje lo dice primero (Ads guarda 200 caracteres).
export const GEMINI_GAP_MS = 700;
const GEMINI_CONCURRENCY = 4;
const GEMINI_MAX_RETRIES = 4;
const GEMINI_MAX_WAIT_MS = 240_000;
let geminiNextSlot = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Reserva la siguiente salida (ritmo compartido por todo el proceso). */
async function geminiSlot(gapMs: number): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, geminiNextSlot);
  geminiNextSlot = at + gapMs;
  if (at > now) await sleep(at - now);
}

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
  constructor(public limit: GeminiLimit, body: string) {
    const what = limit.kind === 'diario' ? 'límite diario' : limit.kind === 'minuto' ? 'límite por minuto' : 'límite';
    super(`Gemini embeddings error (429, ${what}${limit.quota ? `, ${limit.quota}` : ''}): ${body.replace(/\s+/g, ' ').slice(0, 600)}`);
  }
}

type GeminiDeps = { fetch: typeof fetch; sleep: (ms: number) => Promise<void>; gapMs: number };
const realGeminiDeps = (): GeminiDeps => ({ fetch: globalThis.fetch, sleep, gapMs: GEMINI_GAP_MS });

/** Uno a uno (Gemini no tiene lote equivalente en esta API), a ritmo, con reintento ante el límite por minuto. */
export async function embedTextsGemini(texts: string[], apiKey: string, model: string, deps: GeminiDeps = realGeminiDeps()): Promise<number[][]> {
  const out: number[][] = new Array(texts.length);
  let waited = 0;
  let next = 0;
  let failure: Error | null = null;
  const one = async (text: string): Promise<number[]> => {
    for (let attempt = 0; ; attempt++) {
      if (failure) throw failure;
      await (deps.gapMs > 0 ? geminiSlot(deps.gapMs) : Promise.resolve());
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
      const wait = Math.min(65_000, Math.max(5_000, (limit.retryMs ?? 60_000) + 1_000));
      if (limit.kind === 'diario' || attempt >= GEMINI_MAX_RETRIES || waited + wait > GEMINI_MAX_WAIT_MS) throw new GeminiRateLimitError(limit, body);
      waited += wait;
      // Todos los hilos se paran: el límite es de la clave, no de esta petición.
      geminiNextSlot = Math.max(geminiNextSlot, Date.now() + wait);
      await deps.sleep(wait);
    }
  };
  const worker = async () => {
    while (!failure && next < texts.length) {
      const i = next++;
      try {
        out[i] = await one(texts[i]);
      } catch (e) {
        failure ??= e instanceof Error ? e : new Error(String(e));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(GEMINI_CONCURRENCY, texts.length) }, worker));
  if (failure) throw failure;
  return out;
}

async function embedBatchGemini(texts: string[], apiKey: string, model: string): Promise<number[][]> {
  return embedTextsGemini(texts, apiKey, model);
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
        : provider === 'gemini'
          ? embedBatchGemini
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
  model: string = DEFAULT_EMBEDDING_MODEL[provider] ?? ''
): Promise<number[][]> {
  const embedBatch = getEmbedBatchFn(provider);
  const results: number[][] = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const embeddings = await embedBatch(batch, apiKey, model);
    embeddings.forEach((e) => results.push(padToTargetDimensions(e)));
  }

  return results;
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
