import 'server-only';

// Transcripción de un vídeo tutorial con Gemini (Operaciones, 10 dic 2026), para «vídeo → borrador de conocimiento».
//  - Misma clave y mismo ajuste de modelo que la voz del Bloc (lib/operaciones/transcribe.ts): no hace falta otra cuenta.
//  - Sin ffmpeg (la imagen no lo tiene y el Dockerfile no se toca): Gemini acepta el vídeo tal cual (mp4, webm, mov…).
//    Hasta KB_VIDEO_INLINE_MAX_BYTES va en la misma petición; por encima se sube con la Files API (subida reanudable) y se
//    borra al terminar.
//  - Gemini ve la pantalla: además de lo que se dice, se le pide anotar entre corchetes lo que se hace en pantalla, que
//    en un tutorial es la mitad de la información. Resolución de vídeo baja (abarata) y sin «pensar».
//  - Cada llamada queda en ai_jobs (función kb_video_transcripcion) con su coste, sin el texto (la transcripción vive en un
//    solo sitio). La clave va en la cabecera x-goog-api-key, nunca en la URL.
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiJobs } from '@/lib/db/schema';
import { getModelPricing } from '@/lib/ai/gateway';
import { assertBudget } from '@/lib/ai/budget';
import { getTranscriptionModel } from '@/lib/operaciones/settings';
import { resolveGeminiKey } from '@/lib/operaciones/transcribe';
import { geminiUsageCost, KB_VIDEO_INLINE_MAX_BYTES, scrubUrls } from '@/lib/operaciones/kb-videos-rules';

const API = 'https://generativelanguage.googleapis.com';
const GENERATE_TIMEOUT_MS = 300_000;
const UPLOAD_TIMEOUT_MS = 300_000;
const ACTIVE_WAIT_MS = 300_000;
const MAX_OUTPUT_TOKENS = 16_384;
export const KB_VIDEO_TRANSCRIBE_FN = 'kb_video_transcripcion';

const INSTRUCTION =
  'Transcribe fielmente lo que se dice en este vídeo tutorial, en el idioma en que se hable (normalmente español), con ' +
  'puntuación normal y sin resumir. Cuando en pantalla se haga algo importante para seguir el tutorial (abrir un menú, ' +
  'pulsar un botón, rellenar un campo, cambiar de herramienta), añade una nota breve entre corchetes en ese punto, por ' +
  'ejemplo «[En pantalla: abre Ajustes → Enlaces permanentes]». Nunca escribas una contraseña, clave, token o código de ' +
  'acceso, ni dicho ni visto en pantalla: en su lugar escribe «[credencial omitida]». ' +
  'Sin títulos ni comentarios. Si no hay voz ni acciones que anotar, responde con una cadena vacía.';

export type VideoTranscript = { text: string; costUsd: number; audioSeconds: number | null; model: string; via: 'inline' | 'files'; truncated: boolean };

type GeminiPart = { text?: string; thought?: boolean };
type GeminiResponse = { candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[]; usageMetadata?: Parameters<typeof geminiUsageCost>[0] };

async function generate(apiKey: string, model: string, mediaPart: Record<string, unknown>, signal?: AbortSignal): Promise<GeminiResponse> {
  const send = (tuned: boolean) =>
    fetch(`${API}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      signal: signal ? AbortSignal.any([AbortSignal.timeout(GENERATE_TIMEOUT_MS), signal]) : AbortSignal.timeout(GENERATE_TIMEOUT_MS),
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: INSTRUCTION }, mediaPart] }],
        generationConfig: {
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          ...(tuned ? { mediaResolution: 'MEDIA_RESOLUTION_LOW', ...(/flash/i.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}) } : {})
        }
      })
    });
  let res = await send(true);
  // Si el modelo no acepta alguno de los ajustes (400), se repite sin ellos.
  if (res.status === 400) {
    const body = await res.clone().text();
    if (/thinking|media_?resolution|mediaResolution/i.test(body)) res = await send(false);
  }
  if (!res.ok) throw new Error(`Gemini (${res.status}): ${scrubUrls((await res.text()).slice(0, 400))}`);
  return (await res.json()) as GeminiResponse;
}

/** Sube el vídeo con la Files API de Gemini y espera a que esté listo. Devuelve su nombre (para borrarlo) y su URI. */
async function uploadFile(apiKey: string, data: Uint8Array, mimeType: string): Promise<{ name: string; uri: string }> {
  const start = await fetch(`${API}/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(data.byteLength),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json'
    },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({ file: { display_name: 'kb-video' } })
  });
  const uploadUrl = start.headers.get('x-goog-upload-url');
  if (!start.ok || !uploadUrl) throw new Error(`Gemini Files (${start.status}): no se pudo empezar la subida`);
  const up = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    body: new Blob([data as Uint8Array<ArrayBuffer>], { type: mimeType })
  });
  if (!up.ok) throw new Error(`Gemini Files (${up.status}): ${scrubUrls((await up.text()).slice(0, 300))}`);
  let file = ((await up.json()) as { file?: { name?: string; uri?: string; state?: string } }).file ?? {};
  if (!file.name || !file.uri) throw new Error('Gemini Files: respuesta sin archivo');
  const name = file.name;
  const until = Date.now() + ACTIVE_WAIT_MS;
  while (file.state && file.state !== 'ACTIVE') {
    if (file.state === 'FAILED') {
      await deleteFile(apiKey, name);
      throw new Error('Gemini no ha podido procesar el vídeo (formato o archivo dañado)');
    }
    if (Date.now() > until) {
      await deleteFile(apiKey, name);
      throw new Error('Gemini tarda demasiado en preparar el vídeo');
    }
    await new Promise((r) => setTimeout(r, 5_000));
    const r = await fetch(`${API}/v1beta/${name}`, { headers: { 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) break; // sin estado: se intenta generar igualmente
    file = (await r.json()) as { name?: string; uri?: string; state?: string };
  }
  return { name, uri: file.uri ?? '' };
}

async function deleteFile(apiKey: string, name: string): Promise<void> {
  await fetch(`${API}/v1beta/${name}`, { method: 'DELETE', headers: { 'x-goog-api-key': apiKey }, signal: AbortSignal.timeout(30_000) }).catch(() => undefined);
}

/** Transcribe un vídeo (con notas de lo que se hace en pantalla) y deja constancia en ai_jobs. */
export async function transcribeVideo(params: { tenantId: string; articleId: string; data: Uint8Array; mimeType: string; signal?: AbortSignal }): Promise<VideoTranscript> {
  const { tenantId, articleId, data, mimeType } = params;
  // Tope duro de gasto de IA (G4, «agencia_presupuesto»): antes de anotar el trabajo y de llamar a Gemini.
  await assertBudget(tenantId);
  const model = await getTranscriptionModel(tenantId);
  const via: VideoTranscript['via'] = data.byteLength <= KB_VIDEO_INLINE_MAX_BYTES ? 'inline' : 'files';
  const [job] = await db
    .insert(aiJobs)
    .values({ tenantId, function: KB_VIDEO_TRANSCRIBE_FN, status: 'processing', input: { articleId, mimeType, sizeBytes: data.byteLength, model, via } })
    .returning();
  let uploaded: { name: string; uri: string } | null = null;
  let apiKey = '';
  try {
    const key = await resolveGeminiKey(tenantId);
    apiKey = key.apiKey;
    let mediaPart: Record<string, unknown>;
    if (via === 'inline') mediaPart = { inline_data: { mime_type: mimeType, data: Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64') } };
    else {
      uploaded = await uploadFile(apiKey, data, mimeType);
      mediaPart = { file_data: { mime_type: mimeType, file_uri: uploaded.uri } };
    }
    const json = await generate(apiKey, model, mediaPart, params.signal);
    const text = (json.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought)
      .map((p) => p.text ?? '')
      .join('')
      .trim();
    const usage = geminiUsageCost(json.usageMetadata, await getModelPricing('gemini', model));
    await db
      .update(aiJobs)
      .set({
        status: 'completed',
        output: { chars: text.length },
        provider: 'gemini',
        model,
        keyModeUsed: key.keyMode,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        estimatedCost: usage.cost.toFixed(6),
        completedAt: new Date()
      })
      .where(eq(aiJobs.id, job.id));
    return { text, costUsd: usage.cost, audioSeconds: usage.audioSeconds, model, via, truncated: json.candidates?.[0]?.finishReason === 'MAX_TOKENS' };
  } catch (e) {
    const message = scrubUrls(e instanceof Error ? e.message : 'Error desconocido');
    await db.update(aiJobs).set({ status: 'failed', error: message, completedAt: new Date() }).where(eq(aiJobs.id, job.id));
    throw new Error(message);
  } finally {
    if (uploaded && apiKey) await deleteFile(apiKey, uploaded.name);
  }
}
