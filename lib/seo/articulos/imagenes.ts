import 'server-only';

// SEO v2 · imágenes de los artículos (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md D5).
// - Proveedor intercambiable. Sin proveedor o con tope 0 no se genera nada de pago.
// - El gasto se reserva ANTES de pedir la imagen, con un candado por proyecto: dos trabajos a la vez no superan el tope.
//   Se apunta en el libro común (seo_data_spend): borrar un artículo no libera tope.
// - Cada imagen se reclama antes de generarla: dos clics son un solo pago.
import { deflateSync } from 'node:zlib';
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoArticleImages, seoArticles, seoDataSpend, seoProjectSettings } from '@/lib/db/schema';
import { demoMode } from '@/lib/core/demo';
import { resolveActiveProvider } from '@/lib/ai/gateway';
import { assertBudget, checkBudget } from '@/lib/ai/budget';
import { refundDataSpend } from '@/lib/seo/gasto';

export const IMAGE_OPERATION = 'seo.imagen';
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export class ImageError extends Error {
  /** `charged`: el proveedor pudo cobrarla; entonces la reserva no se devuelve. */
  constructor(message: string, public charged = false) {
    super(message);
  }
}
export type ImageResult = { mime: string; data: Buffer; width: number; height: number; costUsd: number };
export type ImageProvider = {
  key: string;
  /** Lo que se reserva antes de pedirla. */
  costUsd: number;
  simulated: boolean;
  generate(input: { prompt: string; slot: string; tenantId: string }): Promise<ImageResult>;
};

const G = globalThis as unknown as { __kijuImageProviders?: Map<string, ImageProvider> };
const registry = () => {
  if (!G.__kijuImageProviders) G.__kijuImageProviders = new Map([simulado, gemini].map((p) => [p.key, p]));
  return G.__kijuImageProviders;
};
export function registerImageProvider(p: ImageProvider): void {
  registry().set(p.key, p);
}

// --- Bytes --------------------------------------------------------------------------------------------------------------

/** Tipo y tamaño leídos de los propios bytes; null si no es un PNG, JPEG o WebP reconocible. */
export function imageInfo(b: Buffer): { mime: string; width: number; height: number } | null {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a && b.toString('latin1', 12, 16) === 'IHDR') return { mime: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return { mime: 'image/webp', width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    if (kind === 'VP8 ') return { mime: 'image/webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const n = b.readUInt32LE(21);
      return { mime: 'image/webp', width: (n & 0x3fff) + 1, height: ((n >>> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) {
        i++;
        continue;
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { mime: 'image/jpeg', width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
/** Dibujo de relleno: franjas de un color que sale del texto. Se nota que no es una foto. */
export function placeholderPng(seed: string, width = 1200, height = 675): Buffer {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const base = [90 + (h & 63), 100 + ((h >>> 6) & 63), 120 + ((h >>> 12) & 63)];
  const palette = Buffer.from([...base, ...base.map((v) => v + 24), ...base.map((v) => v - 40)]);
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width + 1); // el primer byte de cada fila es el filtro (0)
    for (let x = 0; x < width; x++) raw[row + 1 + x] = x < 16 || y < 16 || x >= width - 16 || y >= height - 16 ? 2 : Math.floor((x + y) / 60) % 2;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 3, 0, 0, 0], 8); // 8 bits, con paleta
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('PLTE', palette), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// --- Proveedores ----------------------------------------------------------------------------------------------------------

const simulado: ImageProvider = {
  key: 'simulado',
  costUsd: 0,
  simulated: true,
  async generate({ prompt, slot, tenantId }) {
    if ((await demoMode(tenantId)) !== 'demo') throw new ImageError('Las imágenes simuladas solo existen en la cuenta DEMO.');
    return { mime: 'image/png', data: placeholderPng(`${slot}:${prompt}`), width: 1200, height: 675, costUsd: 0 };
  }
};

/**
 * Gemini. Comprobado el 26 dic 2026 en la documentación oficial de Google, sin llamarlo nunca de verdad:
 * - Formato: aistudio.google.com/docs/image-generation?generate-content=true (generateContent v1, imageConfig, inlineData).
 * - Precio: aistudio.google.com/docs/pricing (0,067 $ por imagen de 1K; la entrada, 0,50 $ por millón de tokens, no llega a
 *   0,001 $). - Retirada: aistudio.google.com/docs/deprecations (sin fecha para este modelo).
 */
export const GEMINI_IMAGE_MODEL = 'gemini-3.1-flash-image';
export const GEMINI_IMAGE_USD = 0.068;
type GeminiImageBody = { candidates?: { content?: { parts?: { thought?: boolean; inlineData?: { mimeType?: string; data?: string } }[] } }[] };
export function geminiImageBytes(body: GeminiImageBody | null): Buffer | null {
  const part = body?.candidates?.[0]?.content?.parts?.find((p) => !p.thought && p.inlineData?.data);
  return part?.inlineData?.data ? Buffer.from(part.inlineData.data, 'base64') : null;
}
const gemini: ImageProvider = {
  key: 'gemini',
  costUsd: GEMINI_IMAGE_USD,
  simulated: false,
  async generate({ prompt, tenantId }) {
    if ((await demoMode(tenantId)) !== 'real') throw new ImageError('La cuenta DEMO no usa servicios de pago.');
    const cfg = await resolveActiveProvider(tenantId, 'gemini').catch(() => null);
    if (!cfg) throw new ImageError('No hay clave de Gemini activa en IA y modelos.');
    await assertBudget(tenantId).catch(() => {
      throw new ImageError('La cuenta ha llegado a su tope de gasto de IA.');
    });
    let res: Response;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1/models/${GEMINI_IMAGE_MODEL}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '16:9', imageSize: '1K' } } }),
        signal: AbortSignal.timeout(90_000)
      });
    } catch {
      throw new ImageError('Gemini no respondió a tiempo.', true);
    }
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined); // sin el cuerpo: podría repetir la petición
      throw new ImageError(`Gemini respondió ${res.status}.`);
    }
    const data = geminiImageBytes((await res.json().catch(() => null)) as GeminiImageBody | null);
    const info = data && imageInfo(data);
    if (!data || !info) throw new ImageError('Gemini no devolvió una imagen válida.', true);
    return { ...info, data, costUsd: GEMINI_IMAGE_USD };
  }
};

export type ImagePermit = { ok: true; provider: ImageProvider; budgetUsd: number } | { ok: false; reason: string };
/** Qué proveedor puede usar un proyecto ahora mismo. El simulado, solo en la DEMO; la DEMO, solo el simulado. */
export async function imageProviderFor(tenantId: string, s: { imageProvider: string; imageBudgetUsd: string | number } | null | undefined): Promise<ImagePermit> {
  if (!s || s.imageProvider === 'ninguno') return { ok: false, reason: 'Sin proveedor de imágenes.' };
  const provider = registry().get(s.imageProvider);
  if (!provider) return { ok: false, reason: 'Proveedor de imágenes desconocido.' };
  const mode = await demoMode(tenantId);
  if (provider.simulated !== (mode === 'demo')) return { ok: false, reason: provider.simulated ? 'Las imágenes simuladas solo existen en la cuenta DEMO.' : 'La cuenta DEMO no usa servicios de pago.' };
  if (mode === 'bloqueada') return { ok: false, reason: 'La cuenta DEMO está apagada aquí.' };
  const budgetUsd = Number(s.imageBudgetUsd);
  if (!provider.simulated && !(budgetUsd > 0)) return { ok: false, reason: 'El tope de imágenes es 0 $.' };
  return { ok: true, provider, budgetUsd };
}

// --- Gasto ----------------------------------------------------------------------------------------------------------------

const ofImages = (projectId: string, now = new Date()) =>
  and(eq(seoDataSpend.projectId, projectId), gte(seoDataSpend.createdAt, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))), sql`left(${seoDataSpend.operation}, ${IMAGE_OPERATION.length}) = ${IMAGE_OPERATION}`);
export async function imageSpentThisMonth(projectId: string): Promise<number> {
  const [r] = await db.select({ usd: sql<string>`coalesce(sum(${seoDataSpend.costUsd}), 0)` }).from(seoDataSpend).where(ofImages(projectId));
  return Number(r?.usd ?? 0);
}
/** Reserva atómica. El tope se relee dentro del candado: bajarlo a 0 corta al momento. */
export async function reserveImageSpend(tenantId: string, projectId: string, provider: string, usd: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`seo_imagen:${projectId}`}))`);
    const [s] = await tx.select({ cap: seoProjectSettings.imageBudgetUsd }).from(seoProjectSettings).where(and(eq(seoProjectSettings.projectId, projectId), eq(seoProjectSettings.tenantId, tenantId))).limit(1);
    const [r] = await tx.select({ usd: sql<string>`coalesce(sum(${seoDataSpend.costUsd}), 0)` }).from(seoDataSpend).where(ofImages(projectId));
    if (Number(r?.usd ?? 0) + usd > Number(s?.cap ?? 0) + 1e-9) return false;
    // Misma fila que recordDataSpend, pero en esta transacción: tiene que entrar antes de soltar el candado.
    await tx.insert(seoDataSpend).values({ tenantId, projectId, provider: provider.slice(0, 30), operation: IMAGE_OPERATION, costUsd: usd.toFixed(4) });
    return true;
  });
}

// --- Generar --------------------------------------------------------------------------------------------------------------

/** Una imagen «generando» de hace más de 10 min se cortó. No se repite sola: quizá ya se pagó. */
export async function expireImages(tenantId: string): Promise<void> {
  await db
    .update(seoArticleImages)
    .set({ status: 'fallida', error: 'Se cortó a medias: vuelve a pedirla.', updatedAt: new Date() })
    .where(and(eq(seoArticleImages.tenantId, tenantId), eq(seoArticleImages.status, 'generando'), sql`${seoArticleImages.updatedAt} < ${new Date(Date.now() - 600_000).toISOString()}::timestamp`));
}

/** `retry`: lo pide una persona, y vale también para una fallida o para cambiar una que ya está. */
export async function generateImage(tenantId: string, imageId: string, opts: { retry?: boolean } = {}): Promise<{ ok: boolean; error?: string }> {
  const [row] = await db
    .select({ im: { id: seoArticleImages.id, slot: seoArticleImages.slot, prompt: seoArticleImages.prompt }, projectId: seoArticles.projectId, decision: seoArticles.decision, settings: seoProjectSettings })
    .from(seoArticleImages)
    .innerJoin(seoArticles, and(eq(seoArticles.id, seoArticleImages.articleId), eq(seoArticles.tenantId, tenantId)))
    .leftJoin(seoProjectSettings, eq(seoProjectSettings.projectId, seoArticles.projectId))
    .where(and(eq(seoArticleImages.id, imageId), eq(seoArticleImages.tenantId, tenantId)))
    .limit(1);
  if (!row || row.decision !== 'aprobada') return { ok: false, error: 'Imagen no encontrada' };
  const permit = await imageProviderFor(tenantId, row.settings);
  if (!permit.ok) return { ok: false, error: permit.reason };
  const { provider } = permit;
  const claimed = await db
    .update(seoArticleImages)
    .set({ status: 'generando', error: null, updatedAt: new Date() })
    .where(and(eq(seoArticleImages.id, imageId), eq(seoArticleImages.tenantId, tenantId), inArray(seoArticleImages.status, opts.retry ? ['pendiente', 'fallida', 'lista'] : ['pendiente'])))
    .returning({ id: seoArticleImages.id });
  if (!claimed.length) return { ok: false, error: 'Esa imagen ya se está generando o ya está lista.' };
  const mine = and(eq(seoArticleImages.id, imageId), eq(seoArticleImages.status, 'generando'));
  // Al fallar, la versión anterior (si la había) sigue valiendo.
  const release = async (error: string, status: 'pendiente' | 'fallida') => {
    await db.update(seoArticleImages).set({ status: sql`CASE WHEN ${seoArticleImages.data} IS NOT NULL THEN 'lista' ELSE ${status} END`, error: error.slice(0, 300), updatedAt: new Date() }).where(mine);
    return { ok: false, error };
  };
  const paid = provider.costUsd > 0;
  let reserved = false;
  try {
    if (paid) {
      const global = await checkBudget(tenantId);
      if (!global.ok) return await release('La cuenta ha llegado a su tope de gasto de IA.', 'pendiente');
      reserved = await reserveImageSpend(tenantId, row.projectId, provider.key, provider.costUsd);
      if (!reserved) return await release('Se ha llegado al tope de imágenes de este mes.', 'pendiente');
    }
    const r = await provider.generate({ prompt: row.im.prompt, slot: row.im.slot, tenantId });
    const info = imageInfo(r.data);
    if (!info || info.mime !== r.mime) throw new ImageError('Lo recibido no es una imagen válida.', true);
    if (r.data.length > MAX_IMAGE_BYTES) throw new ImageError('La imagen pesa más de 5 MB.', true);
    await db
      .update(seoArticleImages)
      .set({ status: 'lista', provider: provider.key, mime: info.mime, width: info.width, height: info.height, sizeBytes: r.data.length, data: r.data, costUsd: sql`${seoArticleImages.costUsd} + ${r.costUsd.toFixed(4)}::numeric`, simulated: provider.simulated, wpMediaId: null, error: null, updatedAt: new Date() })
      .where(mine);
    return { ok: true };
  } catch (e) {
    // Solo se devuelve la reserva si consta que no se cobró.
    if (reserved && e instanceof ImageError && !e.charged) await refundDataSpend(tenantId, row.projectId, provider.key, IMAGE_OPERATION, provider.costUsd).catch(() => undefined);
    if (!(e instanceof ImageError)) console.error('[seo] imagen de artículo:', e instanceof Error ? e.message : 'error');
    return release(e instanceof ImageError ? e.message : 'No se pudo generar la imagen.', 'fallida');
  }
}
