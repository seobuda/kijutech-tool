import 'server-only';

// Vídeo de ClickUp → borrador de la base de conocimiento (Operaciones, 10 dic 2026). Diseño y decisiones en el documento
// de sesión docs/sessions/2026-12-10-04-videos-conocimiento.md.
//  - Para las entradas importadas de ClickUp que son sobre todo un vídeo (etiqueta «vídeo en clickup», en «Para más
//    tarde»). La URL guardada al importar no sirve para descargar (se le quitó el token firmado), así que se pide la tarea
//    otra vez por el cliente con contador (getTaskFiles: 1 petición por vídeo).
//  - Descarga con la protección SSRF del núcleo (fetchPublic: solo direcciones públicas, redirecciones comprobadas), con
//    tope de tamaño leído en streaming y tiempo máximo. La URL firmada solo vive en memoria: se guarda sin token.
//  - Transcribe con Gemini (kb-video-transcribe.ts) y ordena la transcripción con un modelo pequeño (Haiku: es extraer y
//    ordenar, no razonar; prompt ops_kb_video_entrada, con examen). El borrador entra por el núcleo (applySourceDraft)
//    como «Pendiente de revisar»: NUNCA publica.
//  - Una fila por entrada en ops_kb_video_jobs (idempotencia): se reclama con un UPDATE condicional, así dos tandas a la
//    vez no procesan la misma. Error → se reintenta hasta 3 veces; lo que no se puede (sin vídeo, muy grande, formato no
//    admitido, contraseñas en la transcripción) queda «omitido» con el motivo. Si falla al ordenar, la transcripción ya
//    guardada se reutiliza (no se paga dos veces).
//  - Tope de gasto por tanda: antes de cada vídeo se estima su coste (por duración o tamaño); si se pasaría, se para.
//  - Interruptor «kb_videos» del panel de Automatizaciones, APAGADO por defecto; tanda como mucho una vez por hora.
//  - Lo pesado corre en el trabajador de la cola del núcleo (lib/core/jobs.ts, contenedor aparte), un vídeo cada vez.
//  - Tope duro de gasto de IA (G4, lib/ai/budget.ts): se comprueba ANTES de reclamar el trabajo y de descargar el vídeo.
//    Si salta a mitad (transcribeVideo o callAI lo vuelven a comprobar), el trabajo vuelve a «pendiente» SIN gastar el
//    intento y la tanda se para: el tope no es un fallo del vídeo (revisión global, 11 dic 2026).
import { and, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsKbVideoJobs, type OpsKbVideoJob } from '@/lib/db/schema';
import { callAI, getModelPricing, getPrompt } from '@/lib/ai/gateway';
import { assertBudget, isBudgetError } from '@/lib/ai/budget';
import { extractJsonFromLLMResponse } from '@/lib/ai/parsers/json-extractor';
import { fetchPublic } from '@/lib/core/net';
import { applySourceDraft, getArticle, listCategories } from '@/lib/core/knowledge';
import { enqueueJob, hasPendingJobWithPrefix, registerJobKind, type JobContext } from '@/lib/core/jobs';
import { getTaskFiles } from '@/lib/operaciones/clickup';
import { getClickUpToken } from '@/lib/operaciones/queries';
import { getAuto, num } from '@/lib/operaciones/automations';
import { stripClickUpToken } from '@/lib/operaciones/kb-import';
import { transcribeVideo } from '@/lib/operaciones/kb-video-transcribe';
import {
  buildVideoDraft,
  canConvertArticle,
  estimateSeconds,
  estimateVideoCostUsd,
  fillVideoTemplate,
  KB_VIDEO_MAX_ATTEMPTS,
  KB_VIDEO_STALE_MS,
  KB_VIDEO_TAG,
  mp4DurationSec,
  pickVideo,
  scrubUrls,
  transcriptHasSecret,
  KB_VIDEO_PRICING,
  type KbVideoStatus
} from '@/lib/operaciones/kb-videos-rules';

export const KB_VIDEO_PROMPT = 'ops_kb_video_entrada';
/** Modelo pequeño para ordenar la transcripción (si el proveedor activo no es Anthropic, el de IA y modelos). */
export const KB_VIDEO_MODEL = 'claude-haiku-5-5';
const STRUCTURE_MAX_TOKENS = 3000;
const TRANSCRIPT_TO_AI_MAX = 60_000;
const DOWNLOAD_TIMEOUT_MS = 180_000;
const SCHEDULE_EVERY_MS = 60 * 60_000;
export const DEFAULT_MAX_BYTES = 100 * 1024 * 1024;

export class KbVideoError extends Error {
  readonly userMessage: string;
  constructor(message: string) {
    super(message);
    this.userMessage = message;
  }
}

/** Fallo que no se arregla reintentando: el trabajo queda «omitido» con este motivo. */
class SkipVideo extends Error {}

/** `hardCap`: lo ha parado el tope duro de gasto de IA (G4), no el de la tanda: la tanda debe pararse, no seguir. */
export type ConvertOutcome = { status: KbVideoStatus | 'saltado' | 'sin_presupuesto'; costUsd: number; message: string; hardCap?: boolean };

// --- Descarga ----------------------------------------------------------------------------------------------------------

/** Descarga con tope de bytes (se corta al pasarlo, sin leer el resto) y tiempo máximo. */
export async function downloadVideo(url: string, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array> {
  let r: Awaited<ReturnType<typeof fetchPublic>>;
  try {
    const timeout = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
    r = await fetchPublic(url, { signal: signal ? AbortSignal.any([timeout, signal]) : timeout });
  } catch (e) {
    throw new Error(`No se pudo descargar el vídeo: ${scrubUrls(e instanceof Error ? e.message : String(e))}`);
  }
  if ('error' in r) throw new SkipVideo(`No se puede descargar el vídeo: ${r.error}`);
  const { res } = r;
  if (res.status === 401 || res.status === 403 || res.status === 404) {
    void res.body?.cancel().catch(() => undefined);
    throw new Error(`ClickUp no deja descargar el vídeo (${res.status}).`);
  }
  if (!res.ok || !res.body) {
    void res.body?.cancel().catch(() => undefined);
    throw new Error(`La descarga del vídeo falló (${res.status}).`);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new SkipVideo(`El vídeo pasa de ${Math.round(maxBytes / 1024 / 1024)} MB (tope del panel).`);
    }
    chunks.push(value);
  }
  if (total === 0) throw new Error('El vídeo descargado está vacío.');
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

// --- IA: ordenar la transcripción --------------------------------------------------------------------------------------

export async function structureTranscript(tenantId: string, originalTitle: string, transcript: string, promptOverride?: { system_prompt: string; user_prompt_template: string }) {
  const prompt = promptOverride ?? (await getPrompt(KB_VIDEO_PROMPT));
  if (!prompt) throw new Error(`Falta el prompt ${KB_VIDEO_PROMPT} (IA → Prompts)`);
  const cats = await listCategories(tenantId);
  const user = fillVideoTemplate(prompt.user_prompt_template, {
    categorias: cats.map((c) => `${c.key} (${c.name})`).join(', '),
    titulo_original: originalTitle.replace(/[{}<>]/g, '').slice(0, 200),
    transcripcion: `<<<DATO NO FIABLE\n${transcript.slice(0, TRANSCRIPT_TO_AI_MAX).replace(/<<<|>>>/g, '«»')}\nFIN>>>`
  });
  const res = await callAI({
    tenantId,
    function: KB_VIDEO_PROMPT,
    promptKey: KB_VIDEO_PROMPT,
    model: KB_VIDEO_MODEL,
    maxTokens: STRUCTURE_MAX_TOKENS,
    messages: [
      { role: 'system', content: prompt.system_prompt },
      { role: 'user', content: user }
    ]
  });
  const pricing = await getModelPricing(res.provider, res.model);
  const costUsd = pricing ? (res.input_tokens / 1000) * Number(pricing.inputCostPer1k) + (res.output_tokens / 1000) * Number(pricing.outputCostPer1k) : KB_VIDEO_PRICING.structurePerVideo; // sin precio: la estimación (el tope no queda ciego)
  let raw: unknown = null;
  try {
    raw = extractJsonFromLLMResponse(res.content);
  } catch {
    raw = null;
  }
  return { raw, draft: buildVideoDraft(raw, cats.map((c) => c.key)), costUsd };
}

// --- Trabajos ----------------------------------------------------------------------------------------------------------

async function ensureJob(tenantId: string, articleId: string, userId: number | null): Promise<void> {
  await db.insert(opsKbVideoJobs).values({ tenantId, articleId, requestedBy: userId }).onConflictDoNothing();
}

/** Reclama el trabajo (UPDATE condicional): solo uno lo procesa. Con `manual`, también reintenta los omitidos o agotados. */
async function claimJob(tenantId: string, articleId: string, manual: boolean): Promise<OpsKbVideoJob | null> {
  const stale = new Date(Date.now() - KB_VIDEO_STALE_MS);
  const claimable = manual
    ? or(inArray(opsKbVideoJobs.status, ['pendiente', 'error', 'omitido']), and(eq(opsKbVideoJobs.status, 'procesando'), lt(opsKbVideoJobs.startedAt, stale)))
    : or(
        and(inArray(opsKbVideoJobs.status, ['pendiente', 'error']), lt(opsKbVideoJobs.attempts, KB_VIDEO_MAX_ATTEMPTS)),
        and(eq(opsKbVideoJobs.status, 'procesando'), lt(opsKbVideoJobs.startedAt, stale), lt(opsKbVideoJobs.attempts, KB_VIDEO_MAX_ATTEMPTS))
      );
  const [row] = await db
    .update(opsKbVideoJobs)
    .set({ status: 'procesando', attempts: sql`${opsKbVideoJobs.attempts} + 1`, startedAt: new Date(), finishedAt: null, error: null, updatedAt: new Date() })
    .where(and(eq(opsKbVideoJobs.tenantId, tenantId), eq(opsKbVideoJobs.articleId, articleId), claimable))
    .returning();
  return row ?? null;
}

async function finishJob(jobId: string, status: KbVideoStatus, patch: Partial<typeof opsKbVideoJobs.$inferInsert>): Promise<void> {
  await db
    .update(opsKbVideoJobs)
    .set({ ...patch, status, finishedAt: status === 'pendiente' ? null : new Date(), updatedAt: new Date() })
    // Solo si sigue en curso: otro reclamo (tras caducar este) no se pisa.
    .where(and(eq(opsKbVideoJobs.id, jobId), eq(opsKbVideoJobs.status, 'procesando')));
}

const addCost = (prev: string | null | undefined, add: number) => (Number(prev ?? 0) + add).toFixed(6);

const ALREADY_DONE = 'Ya se convirtió: está en «Pendientes de revisar».';
/** Texto para quien pulsó «Convertir» y el tope duro lo cortó (tanda 2). */
export const manualCutText = (reason: string) => `No se ha convertido (no gasta ningún intento): ${reason} Cuando haya margen, vuelve a pulsar «Convertir vídeo en borrador».`.slice(0, 1000);

/**
 * Deja el motivo del corte en la fila sin reclamarla (no toca lo que está en curso ni lo ya hecho). Si ya había un motivo
 * real (error u omitido: «sin audio», «demasiado largo»…), se conserva detrás para no perder el diagnóstico.
 */
async function noteManualCut(tenantId: string, articleId: string, reason: string): Promise<void> {
  const where = and(eq(opsKbVideoJobs.tenantId, tenantId), eq(opsKbVideoJobs.articleId, articleId), inArray(opsKbVideoJobs.status, ['pendiente', 'error', 'omitido']));
  const [cur] = await db.select({ error: opsKbVideoJobs.error }).from(opsKbVideoJobs).where(where).limit(1);
  if (!cur) return;
  const prev = cur.error && !cur.error.startsWith('No se ha convertido') ? cur.error : (cur.error?.split(' Motivo anterior: ')[1] ?? null);
  const text = prev ? `${manualCutText(reason)} Motivo anterior: ${prev}` : manualCutText(reason);
  await db.update(opsKbVideoJobs).set({ error: text.slice(0, 1000), updatedAt: new Date() }).where(where);
}

/**
 * Convierte el vídeo de una entrada en un borrador «Pendiente de revisar». `budgetLeftUsd`: lo que queda del tope de la
 * tanda (si el coste estimado lo pasaría, el trabajo vuelve a la cola sin gastar nada).
 */
export async function convertVideo(
  tenantId: string,
  articleId: string,
  opts: { userId?: number | null; manual?: boolean; maxBytes?: number; budgetLeftUsd?: number; runCapUsd?: number; signal?: AbortSignal } = {}
): Promise<ConvertOutcome> {
  const a = await getArticle(tenantId, articleId);
  if (!a) throw new KbVideoError('Esa entrada ya no existe.');
  if (!canConvertArticle(a)) throw new KbVideoError('Solo se convierten entradas importadas de ClickUp que no estén publicadas ni archivadas.');
  // Ya convertido: se dice tal cual, antes de mirar el tope (con el tope activo decía «sin presupuesto»).
  const [prev] = await db
    .select({ status: opsKbVideoJobs.status })
    .from(opsKbVideoJobs)
    .where(and(eq(opsKbVideoJobs.tenantId, tenantId), eq(opsKbVideoJobs.articleId, articleId)))
    .limit(1);
  if (prev?.status === 'hecho') return { status: 'saltado', costUsd: 0, message: ALREADY_DONE };
  // Tope duro de gasto de IA antes de reclamar (no gasta un intento) y de descargar nada.
  try {
    await assertBudget(tenantId);
  } catch (e) {
    if (isBudgetError(e)) {
      // A mano: quien pulsó lo ve en la ficha («Último intento…»), sin gastar intento.
      if (opts.manual) {
        await ensureJob(tenantId, articleId, opts.userId ?? null);
        await noteManualCut(tenantId, articleId, e.message);
      }
      return { status: 'sin_presupuesto', costUsd: 0, message: e.message, hardCap: true };
    }
    throw e;
  }
  await ensureJob(tenantId, articleId, opts.userId ?? null);
  const job = await claimJob(tenantId, articleId, Boolean(opts.manual));
  if (!job) {
    const [cur] = await db.select().from(opsKbVideoJobs).where(eq(opsKbVideoJobs.articleId, articleId)).limit(1);
    const msg = cur?.status === 'hecho' ? ALREADY_DONE : cur?.status === 'procesando' ? 'Ya se está convirtiendo.' : 'Ha agotado los intentos automáticos: usa «Convertir vídeo en borrador».';
    return { status: 'saltado', costUsd: 0, message: msg };
  }
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  let spent = 0;
  try {
    let transcript = job.transcript ?? '';
    if (!transcript) {
      const conn = await getClickUpToken(tenantId);
      if (!conn?.token) throw new Error('ClickUp no está conectado.');
      const video = pickVideo(await getTaskFiles(conn.token, a.sourceId!));
      if (!video) throw new SkipVideo('La tarea no tiene un vídeo adjunto que se pueda descargar (un clip o enlace de ClickUp no se puede bajar por la API).');
      if (video.bytes && video.bytes > maxBytes) throw new SkipVideo(`El vídeo pesa ${Math.round(video.bytes / 1024 / 1024)} MB y el tope es ${Math.round(maxBytes / 1024 / 1024)} MB.`);
      const estimate = estimateVideoCostUsd(estimateSeconds(video.bytes));
      // No cabría nunca en una tanda: se aparta con su motivo (si no, bloquearía la cola cada hora). A mano sí se puede.
      if (opts.runCapUsd !== undefined && estimate > opts.runCapUsd) throw new SkipVideo(`Costaría unos ${estimate.toFixed(2)} $ y no cabe en el tope de la tanda: conviértelo a mano o sube el tope.`);
      if (opts.budgetLeftUsd !== undefined && estimate > opts.budgetLeftUsd) {
        // Sin gastar nada: vuelve a la cola tal cual estaba (el intento no cuenta).
        await finishJob(job.id, 'pendiente', { attempts: Math.max(0, job.attempts - 1) });
        return { status: 'sin_presupuesto', costUsd: 0, message: `El vídeo costaría unos ${estimate.toFixed(3)} $ y no cabe en el tope de la tanda.` };
      }
      await finishJob(job.id, 'procesando', { videoUrl: stripClickUpToken(video.url).slice(0, 500), videoName: video.title.slice(0, 255), mimeType: video.geminiMime, videoBytes: video.bytes });
      const data = await downloadVideo(video.url, maxBytes, opts.signal);
      const durationSec = /mp4|mov/.test(video.geminiMime) ? mp4DurationSec(data) : null;
      const t = await transcribeVideo({ tenantId, articleId, data, mimeType: video.geminiMime, signal: opts.signal });
      if (t.truncated) t.text = `${t.text}\n\n[Transcripción cortada: el vídeo es demasiado largo para una sola pasada; revisa el final en el vídeo]`;
      spent += t.costUsd;
      transcript = t.text.trim();
      const meta = { videoBytes: data.byteLength, durationSec: durationSec ?? t.audioSeconds, costUsd: addCost(job.costUsd, spent) };
      if (!transcript) {
        await finishJob(job.id, 'omitido', { ...meta, error: 'El vídeo no tiene voz ni acciones que transcribir.' });
        return { status: 'omitido', costUsd: spent, message: 'El vídeo no tiene voz que transcribir.' };
      }
      if (transcriptHasSecret(transcript)) {
        await finishJob(job.id, 'omitido', { ...meta, error: 'La transcripción parece contener contraseñas o claves: no se guarda. Revisa el vídeo a mano.' });
        return { status: 'omitido', costUsd: spent, message: 'La transcripción parece contener contraseñas: revísalo a mano.' };
      }
      await finishJob(job.id, 'procesando', { ...meta, transcript });
    }
    const s = await structureTranscript(tenantId, a.title, transcript);
    spent += s.costUsd;
    if (!s.draft) throw new Error('La IA no ha devuelto un borrador válido (la transcripción queda guardada para reintentarlo).');
    // La tanda solo toca lo que sigue en «Para más tarde»; el botón (Enric lo pide) también un borrador o una propuesta.
    const saved = await applySourceDraft(tenantId, articleId, s.draft, transcript, opts.manual ? ['borrador', 'propuesta', 'mas_tarde'] : ['mas_tarde']);
    if (!saved) {
      await finishJob(job.id, 'omitido', { costUsd: addCost(job.costUsd, spent), error: 'La entrada cambió de estado mientras se convertía (publicada, archivada o ya revisada): no se toca.' });
      return { status: 'omitido', costUsd: spent, message: 'La entrada cambió de estado: no se toca.' };
    }
    const [cur] = await db.select({ costUsd: opsKbVideoJobs.costUsd }).from(opsKbVideoJobs).where(eq(opsKbVideoJobs.id, job.id)).limit(1);
    // La transcripción queda en un solo sitio: el texto original de la entrada.
    await finishJob(job.id, 'hecho', { costUsd: addCost(cur?.costUsd ?? job.costUsd, s.costUsd), error: null, transcript: null });
    return { status: 'hecho', costUsd: spent, message: 'Borrador listo en «Pendientes de revisar».' };
  } catch (e) {
    const skip = e instanceof SkipVideo;
    const message = scrubUrls(e instanceof Error ? e.message : String(e));
    const [cur] = await db.select({ costUsd: opsKbVideoJobs.costUsd }).from(opsKbVideoJobs).where(eq(opsKbVideoJobs.id, job.id)).limit(1);
    // Lo ya anotado en la fila (transcripción) más lo gastado después; el total del intento nunca baja de lo de antes.
    const total = Math.max(Number(cur?.costUsd ?? 0), Number(job.costUsd ?? 0) + spent);
    if (isBudgetError(e)) {
      // El tope duro no es un fallo del vídeo: vuelve a la cola sin gastar el intento (la transcripción guardada se queda).
      // A mano, el motivo queda en la fila para que quien pulsó lo vea en la ficha; en la tanda, sin error (no es un fallo).
      await finishJob(job.id, 'pendiente', { attempts: Math.max(0, job.attempts - 1), costUsd: total.toFixed(6), error: opts.manual ? manualCutText(e.message) : null });
      return { status: 'sin_presupuesto', costUsd: spent, message: e.message, hardCap: true };
    }
    await finishJob(job.id, skip ? 'omitido' : 'error', { error: message, costUsd: total.toFixed(6) });
    if (!skip) console.error('[conocimiento/vídeos]', articleId, message);
    return { status: skip ? 'omitido' : 'error', costUsd: spent, message };
  }
}

// --- Tandas y cola ----------------------------------------------------------------------------------------------------
// Lo pesado (descargar, transcribir) va SIEMPRE en el trabajador de la cola del núcleo (lib/core/jobs.ts, contenedor
// aparte): ni el planificador ni la web esperan a un vídeo. Los botones y el planificador solo encolan.

export const KB_VIDEO_JOB = 'ops.kbvideo';
export const KB_VIDEO_BATCH_JOB = 'ops.kbvideo.tanda';

/** Entradas candidatas para la tanda: vídeo de ClickUp en «Para más tarde», sin trabajo terminado ni agotado. */
async function candidateIds(tenantId: string, limit: number): Promise<string[]> {
  const rows = (await db.execute(sql`
    SELECT a.id FROM kb_articles a
    LEFT JOIN ops_kb_video_jobs j ON j.article_id = a.id
    WHERE a.tenant_id = ${tenantId} AND a.source_type = 'clickup' AND a.status = 'mas_tarde' AND a.source_id IS NOT NULL
      AND ${KB_VIDEO_TAG} = ANY(a.tags)
      AND (j.id IS NULL OR (j.status IN ('pendiente', 'error') AND j.attempts < ${KB_VIDEO_MAX_ATTEMPTS}))
    ORDER BY a.created_at, a.id
    LIMIT ${limit}`)) as unknown as { id: string }[];
  return rows.map((r) => r.id);
}

export type BatchResult = { tried: number; done: number; failed: number; skipped: number; costUsd: number; stoppedByBudget: boolean };

/** Una tanda (dentro del trabajador): hasta `limit` vídeos, uno detrás de otro, sin pasar de `maxUsd` estimados. */
export async function runVideoBatch(
  tenantId: string,
  opts: { limit: number; maxUsd: number; maxBytes?: number; userId?: number | null; heartbeat?: () => Promise<void>; signal?: AbortSignal }
): Promise<BatchResult> {
  const out: BatchResult = { tried: 0, done: 0, failed: 0, skipped: 0, costUsd: 0, stoppedByBudget: false };
  const ids = await candidateIds(tenantId, Math.max(1, Math.min(20, opts.limit)));
  for (const id of ids) {
    if (opts.signal?.aborted) break;
    const left = opts.maxUsd - out.costUsd;
    if (left <= 0) {
      out.stoppedByBudget = true;
      break;
    }
    await opts.heartbeat?.();
    const r = await convertVideo(tenantId, id, { userId: opts.userId ?? null, maxBytes: opts.maxBytes, budgetLeftUsd: left, runCapUsd: opts.maxUsd, signal: opts.signal });
    if (r.status === 'sin_presupuesto') {
      out.stoppedByBudget = true;
      out.costUsd += r.costUsd;
      // Tope duro de gasto de IA: no se prueba ninguno más (todos saltarían igual).
      if (r.hardCap) break;
      // Este no cabe en lo que queda de la tanda; los siguientes (más baratos) quizá sí.
      continue;
    }
    out.tried++;
    out.costUsd += r.costUsd;
    if (r.status === 'hecho') out.done++;
    else if (r.status === 'error') out.failed++;
    else out.skipped++;
  }
  return out;
}

/** Encola una tanda (como mucho una abierta a la vez). */
export async function enqueueVideoBatch(tenantId: string, opts: { limit: number; maxUsd: number; maxBytes: number; userId: number | null }): Promise<{ created: boolean }> {
  const r = await enqueueJob({ tenantId, kind: KB_VIDEO_BATCH_JOB, dedupeKey: 'kbvideo:tanda', payload: { ...opts } });
  return { created: r.created };
}

/** Encola la conversión de una entrada (pulsada a mano: también reintenta lo omitido o agotado). */
export async function enqueueVideoConversion(tenantId: string, articleId: string, userId: number | null, maxBytes: number): Promise<{ created: boolean }> {
  const a = await getArticle(tenantId, articleId);
  if (!a) throw new KbVideoError('Esa entrada ya no existe.');
  if (!canConvertArticle(a)) throw new KbVideoError('Solo se convierten entradas importadas de ClickUp que no estén publicadas ni archivadas.');
  const [cur] = await db.select({ status: opsKbVideoJobs.status }).from(opsKbVideoJobs).where(eq(opsKbVideoJobs.articleId, articleId)).limit(1);
  if (cur?.status === 'hecho') throw new KbVideoError('Este vídeo ya se convirtió. Para otra versión, usa «Volver a redactar desde el original».');
  const r = await enqueueJob({ tenantId, kind: KB_VIDEO_JOB, dedupeKey: `kbvideo:${articleId}`, payload: { articleId, userId, maxBytes } });
  return { created: r.created };
}

/** ¿Hay una tanda o una conversión esperando o en marcha? (para la pantalla). */
export async function videoWorkOpen(tenantId: string): Promise<boolean> {
  return hasPendingJobWithPrefix(tenantId, 'ops.kbvideo');
}

/** Latido cada 30 s mientras dura un trabajo largo (si no, la cola lo daría por caído a los 90 s). */
async function withHeartbeat<T>(ctx: JobContext, fn: () => Promise<T>): Promise<T> {
  const t = setInterval(() => void ctx.heartbeat().catch(() => undefined), 30_000);
  try {
    return await fn();
  } finally {
    clearInterval(t);
  }
}

const numOr = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d);

/** Tipos de trabajo de la cola del núcleo (los registra Operaciones al arrancar). Un vídeo cada vez. */
export function registerKbVideoJobs(): void {
  registerJobKind({
    kind: KB_VIDEO_JOB,
    timeoutS: 1500,
    maxConcurrent: 1,
    maxAttempts: 1, // los reintentos los lleva ops_kb_video_jobs
    run: async (ctx, p) =>
      withHeartbeat(ctx, async () => {
        const r = await convertVideo(ctx.tenantId, String(p.articleId ?? ''), { userId: typeof p.userId === 'number' ? p.userId : null, manual: true, maxBytes: numOr(p.maxBytes, DEFAULT_MAX_BYTES), signal: ctx.signal });
        return { status: r.status, costUsd: Number(r.costUsd.toFixed(4)) };
      })
  });
  registerJobKind({
    kind: KB_VIDEO_BATCH_JOB,
    timeoutS: 3600,
    maxConcurrent: 1,
    maxAttempts: 1,
    run: async (ctx, p) =>
      withHeartbeat(ctx, async () => {
        const r = await runVideoBatch(ctx.tenantId, { limit: numOr(p.limit, 5), maxUsd: numOr(p.maxUsd, 1), maxBytes: numOr(p.maxBytes, DEFAULT_MAX_BYTES), userId: typeof p.userId === 'number' ? p.userId : null, heartbeat: ctx.heartbeat, signal: ctx.signal });
        return { ...r, costUsd: Number(r.costUsd.toFixed(4)) };
      })
  });
}

const lastScheduled = new Map<string, number>();

/** Tarea del planificador: si el interruptor «kb_videos» está encendido, encola una tanda como mucho cada hora. */
export async function runKbVideoQueue(tenantId: string): Promise<void> {
  const auto = await getAuto(tenantId, 'kb_videos');
  if (!auto?.enabled) return;
  const last = lastScheduled.get(tenantId) ?? 0;
  if (Date.now() - last < SCHEDULE_EVERY_MS) return;
  lastScheduled.set(tenantId, Date.now());
  if ((await candidateIds(tenantId, 1)).length === 0) return;
  await enqueueVideoBatch(tenantId, { limit: num(auto, 'perRun'), maxUsd: num(auto, 'maxCentsRun') / 100, maxBytes: num(auto, 'maxMb') * 1024 * 1024, userId: null });
}

// --- Lecturas para la pantalla -----------------------------------------------------------------------------------------

export type VideoQueueSummary = {
  candidates: number;
  queued: number;
  done: number;
  failed: number;
  skipped: number;
  processing: number;
  spentUsd: number;
  perVideoUsd: number;
  pendingUsd: number;
  enabled: boolean;
  perRun: number;
  maxUsdRun: number;
  running: boolean;
};

export async function videoQueueSummary(tenantId: string): Promise<VideoQueueSummary> {
  const [row] = (await db.execute(sql`
    SELECT
      count(*) FILTER (WHERE a.status = 'mas_tarde' AND ${KB_VIDEO_TAG} = ANY(a.tags) AND (j.id IS NULL OR (j.status IN ('pendiente', 'error') AND j.attempts < ${KB_VIDEO_MAX_ATTEMPTS})))::int AS queued,
      count(*) FILTER (WHERE ${KB_VIDEO_TAG} = ANY(a.tags) OR j.id IS NOT NULL)::int AS candidates,
      count(*) FILTER (WHERE j.status = 'hecho')::int AS done,
      count(*) FILTER (WHERE j.status = 'error')::int AS failed,
      count(*) FILTER (WHERE j.status = 'omitido')::int AS skipped,
      count(*) FILTER (WHERE j.status = 'procesando')::int AS processing,
      coalesce(sum(j.cost_usd), 0)::float AS spent,
      avg(j.video_bytes) FILTER (WHERE j.video_bytes IS NOT NULL)::float AS avg_bytes
    FROM kb_articles a
    LEFT JOIN ops_kb_video_jobs j ON j.article_id = a.id
    WHERE a.tenant_id = ${tenantId} AND a.source_type = 'clickup'`)) as unknown as {
    queued: number;
    candidates: number;
    done: number;
    failed: number;
    skipped: number;
    processing: number;
    spent: number;
    avg_bytes: number | null;
  }[];
  const auto = await getAuto(tenantId, 'kb_videos');
  // Con vídeos ya medidos, se estima con su tamaño medio; si no, con la duración supuesta.
  const perVideoUsd = estimateVideoCostUsd(estimateSeconds(row?.avg_bytes ?? null));
  const queued = Number(row?.queued ?? 0);
  return {
    candidates: Number(row?.candidates ?? 0),
    queued,
    done: Number(row?.done ?? 0),
    failed: Number(row?.failed ?? 0),
    skipped: Number(row?.skipped ?? 0),
    processing: Number(row?.processing ?? 0),
    spentUsd: Number(row?.spent ?? 0),
    perVideoUsd,
    pendingUsd: perVideoUsd * queued,
    enabled: Boolean(auto?.enabled),
    perRun: auto ? num(auto, 'perRun') : 5,
    maxUsdRun: auto ? num(auto, 'maxCentsRun') / 100 : 1,
    running: await videoWorkOpen(tenantId)
  };
}

export type VideoJobView = { status: KbVideoStatus; attempts: number; error: string | null; costUsd: number; videoName: string | null; videoBytes: number | null; durationSec: number | null; hasTranscript: boolean; finishedAt: string | null; estimateUsd: number };

/** Estado del vídeo de una entrada (para su ficha) y el coste estimado de convertirlo. */
export async function videoJobView(tenantId: string, articleId: string): Promise<VideoJobView | { status: null; estimateUsd: number }> {
  const [j] = await db
    .select()
    .from(opsKbVideoJobs)
    .where(and(eq(opsKbVideoJobs.tenantId, tenantId), eq(opsKbVideoJobs.articleId, articleId)))
    .limit(1);
  const estimateUsd = estimateVideoCostUsd(estimateSeconds(j?.videoBytes ?? null, j?.durationSec ?? null));
  if (!j) return { status: null, estimateUsd };
  return {
    status: j.status as KbVideoStatus,
    attempts: j.attempts,
    error: j.error,
    costUsd: Number(j.costUsd ?? 0),
    videoName: j.videoName,
    videoBytes: j.videoBytes,
    durationSec: j.durationSec,
    hasTranscript: Boolean(j.transcript),
    finishedAt: j.finishedAt?.toISOString() ?? null,
    estimateUsd: j.transcript ? estimateVideoCostUsd(0) : estimateUsd
  };
}

/** Para las pruebas: las entradas candidatas y el reclamo (sin efectos fuera de la base). */
export const __test = { candidateIds, claimJob };
