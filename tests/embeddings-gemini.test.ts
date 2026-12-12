// Embeddings de Gemini (13 dic 2026): ritmo y reintento ante el límite. Antes se lanzaban 100 peticiones a la vez y un
// solo 429 tiraba el cálculo entero (Ads: sintonía y términos). Sin red: fetch y esperas falsos.
import { describe, expect, it } from 'vitest';
import { classifyGemini429, EmbedDeadlineError, embedTextsGemini, embedTextsGeminiPartial, GeminiRateLimitError } from '@/lib/ai/clustering/layers/1-embeddings';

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

function fakeDeps(script: (call: number, text: string) => Response, gapMs = 0) {
  let calls = 0;
  let clock = 1_000_000;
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
    get clock() {
      return clock;
    },
    deps: {
      gapMs,
      now: () => clock,
      sleep: async (ms: number) => {
        waits.push(ms);
        clock += ms;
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
    const vecs = await embedTextsGemini(texts, 'k', 'm', {}, f.deps);
    expect(vecs.map((v) => v[0])).toEqual(texts.map(Number));
    expect(f.maxInFlight).toBeLessThanOrEqual(4);
  });

  it('ante un 429 por minuto espera lo que pide Gemini y reintenta sin perder lo calculado', async () => {
    const f = fakeDeps((c, t) => (c === 3 ? tooMany(perMinute) : ok(Number(t))));
    const vecs = await embedTextsGemini(['1', '2', '3', '4', '5', '6'], 'k', 'm', {}, f.deps);
    expect(vecs.map((v) => v[0])).toEqual([1, 2, 3, 4, 5, 6]);
    expect(f.waits).toEqual([38_000]);
  });

  it('el límite diario no se espera: falla en seguida y el mensaje lo dice al principio', async () => {
    const f = fakeDeps(() => tooMany(perDay));
    const err = await embedTextsGemini(['a', 'b'], 'k', 'm', {}, f.deps).catch((e) => e);
    expect(err).toBeInstanceOf(GeminiRateLimitError);
    expect(String(err.message).slice(0, 200)).toMatch(/^Gemini embeddings error \(429, límite diario, EmbedContentRequestsPerDay/);
    expect(f.waits).toEqual([]);
  });

  it('si el límite por minuto no cede, se rinde tras sus reintentos (con 429 en el mensaje, para quien reintente después)', async () => {
    const f = fakeDeps(() => tooMany(perMinute));
    const err = await embedTextsGemini(['a'], 'k', 'm', {}, f.deps).catch((e) => e);
    expect(String(err.message)).toMatch(/\(429, límite por minuto/);
    expect(f.waits.length).toBe(4);
  });

  it('otros errores (clave mala) no se reintentan', async () => {
    const f = fakeDeps(() => new Response('{"error":"API key not valid"}', { status: 400 }));
    const err = await embedTextsGemini(['a', 'b', 'c'], 'k', 'm', {}, f.deps).catch((e) => e);
    expect(String(err.message)).toMatch(/\(400\)/);
    expect(f.waits).toEqual([]);
  });

  it('el plazo es de reloj de pared: con un 429 que pide más de lo que queda, no espera', async () => {
    const f = fakeDeps(() => tooMany(perMinute));
    const err = await embedTextsGemini(['a'], 'k', 'm', { deadline: 1_000_000 + 10_000 }, f.deps).catch((e) => e);
    expect(String(err.message)).toMatch(/sin tiempo para esperar/);
    expect(f.waits).toEqual([]);
  });

  it('ritmo: una salida cada gapMs; lo que no cabe en el plazo vuelve como null, con lo calculado', async () => {
    (globalThis as { __kijuGeminiNextSlot?: number }).__kijuGeminiNextSlot = 0;
    const f = fakeDeps((_c, t) => ok(Number(t)), 1_000);
    const texts = Array.from({ length: 10 }, (_, i) => String(i));
    const r = await embedTextsGeminiPartial(texts, 'k', 'm', { deadline: 1_000_000 + 4_500 }, f.deps);
    const got = r.vectors.filter(Boolean).length;
    expect(got).toBe(5); // salidas en 0, 1, 2, 3 y 4 s; la de 5 s ya pasa del plazo
    expect(r.vectors.slice(0, 5).map((v) => v?.[0])).toEqual([0, 1, 2, 3, 4]);
    expect(r.error).toBeInstanceOf(EmbedDeadlineError);
    expect(String(r.error?.message)).toMatch(/rate limit/); // el mapa de SEO lo trata como límite, no como avería
    (globalThis as { __kijuGeminiNextSlot?: number }).__kijuGeminiNextSlot = 0;
  });
});
