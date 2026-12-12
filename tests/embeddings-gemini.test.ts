// Embeddings de Gemini (13 dic 2026): ritmo y reintento ante el límite. Antes se lanzaban 100 peticiones a la vez y un
// solo 429 tiraba el cálculo entero (Ads: sintonía y términos). Sin red: fetch y esperas falsos.
import { describe, expect, it } from 'vitest';
import { classifyGemini429, embedTextsGemini, GeminiRateLimitError } from '@/lib/ai/clustering/layers/1-embeddings';

const perMinute = JSON.stringify({
  error: {
    code: 429,
    message: 'Quota exceeded for metric: generativelanguage.googleapis.com/embed_content_free_tier_requests, limit: 100',
    status: 'RESOURCE_EXHAUSTED',
    details: [
      { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaMetric: 'generativelanguage.googleapis.com/embed_content_free_tier_requests', quotaId: 'EmbedContentRequestsPerMinutePerProjectPerModel-FreeTier' }] },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' }
    ]
  }
});
const perDay = perMinute.replace('PerMinute', 'PerDay').replace('37s', '3600s');

const ok = (v: number) => new Response(JSON.stringify({ embedding: { values: [v] } }), { status: 200 });
const tooMany = (body: string) => new Response(body, { status: 429 });

function fakeDeps(script: (call: number, text: string) => Response) {
  let calls = 0;
  const waits: number[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  return {
    waits,
    get calls() {
      return calls;
    },
    get maxInFlight() {
      return maxInFlight;
    },
    deps: {
      gapMs: 0,
      sleep: async (ms: number) => {
        waits.push(ms);
      },
      fetch: (async (_url: string, init: RequestInit) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await Promise.resolve();
        const text = JSON.parse(String(init.body)).content.parts[0].text as string;
        const r = script(calls++, text);
        inFlight--;
        return r;
      }) as unknown as typeof fetch
    }
  };
}

describe('embeddings de Gemini: ritmo y límite', () => {
  it('distingue el límite por minuto del diario y lee cuánto pide esperar', () => {
    expect(classifyGemini429(perMinute)).toEqual({ kind: 'minuto', retryMs: 37_000, quota: 'EmbedContentRequestsPerMinutePerProjectPerModel-FreeTier' });
    expect(classifyGemini429(perDay).kind).toBe('diario');
    expect(classifyGemini429('{"error":{"code":429}}')).toEqual({ kind: 'otro', retryMs: null, quota: null });
  });

  it('nunca lanza más de 4 a la vez y devuelve los vectores en su orden', async () => {
    const f = fakeDeps((_c, t) => ok(Number(t)));
    const texts = Array.from({ length: 30 }, (_, i) => String(i));
    const vecs = await embedTextsGemini(texts, 'k', 'm', f.deps);
    expect(vecs.map((v) => v[0])).toEqual(texts.map(Number));
    expect(f.maxInFlight).toBeLessThanOrEqual(4);
  });

  it('ante un 429 por minuto espera lo que pide Gemini y reintenta sin perder lo calculado', async () => {
    const f = fakeDeps((c, t) => (c === 3 ? tooMany(perMinute) : ok(Number(t))));
    const vecs = await embedTextsGemini(['1', '2', '3', '4', '5', '6'], 'k', 'm', f.deps);
    expect(vecs.map((v) => v[0])).toEqual([1, 2, 3, 4, 5, 6]);
    expect(f.waits).toEqual([38_000]);
  });

  it('el límite diario no se espera: falla en seguida y el mensaje lo dice al principio', async () => {
    const f = fakeDeps(() => tooMany(perDay));
    const err = await embedTextsGemini(['a', 'b'], 'k', 'm', f.deps).catch((e) => e);
    expect(err).toBeInstanceOf(GeminiRateLimitError);
    expect(String(err.message).slice(0, 200)).toMatch(/^Gemini embeddings error \(429, límite diario, EmbedContentRequestsPerDay/);
    expect(f.waits).toEqual([]);
  });

  it('si el límite por minuto no cede, se rinde tras sus reintentos (con 429 en el mensaje, para quien reintente después)', async () => {
    const f = fakeDeps(() => tooMany(perMinute));
    const err = await embedTextsGemini(['a'], 'k', 'm', f.deps).catch((e) => e);
    expect(String(err.message)).toMatch(/\(429, límite por minuto/);
    expect(f.waits.length).toBe(4);
  });

  it('otros errores (clave mala) no se reintentan', async () => {
    const f = fakeDeps(() => new Response('{"error":"API key not valid"}', { status: 400 }));
    const err = await embedTextsGemini(['a', 'b', 'c'], 'k', 'm', f.deps).catch((e) => e);
    expect(String(err.message)).toMatch(/\(400\)/);
    expect(f.waits).toEqual([]);
  });
});
