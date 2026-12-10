// Reglas puras de «vídeo → borrador de conocimiento» (Operaciones, 10 dic 2026). Sin base de datos ni red: las usan el
// proceso (kb-videos.ts), las pantallas y las pruebas.
//
// PRECIOS NO VERIFICADOS: los de abajo son los de lista que se conocían al escribirlo (Gemini Flash para transcribir el
// vídeo y Claude Haiku para ordenar la transcripción). Sirven para ESTIMAR antes de lanzar y para el tope por ejecución;
// el coste real de cada llamada queda en ai_jobs con la tabla de precios de IA (ai_model_pricing) si tiene el modelo.
import { cleanDraft, looksLikeSecret, type KbDraft } from '@/lib/core/knowledge-rules';

export const KB_VIDEO_STATUSES = ['pendiente', 'procesando', 'hecho', 'error', 'omitido'] as const;
export type KbVideoStatus = (typeof KB_VIDEO_STATUSES)[number];
export const KB_VIDEO_STATUS_LABEL: Record<KbVideoStatus, string> = {
  pendiente: 'En cola',
  procesando: 'Convirtiendo',
  hecho: 'Convertido en borrador',
  error: 'Falló (se reintenta)',
  omitido: 'No se puede convertir'
};

/** Intentos automáticos como mucho; después solo se reintenta con el botón. */
export const KB_VIDEO_MAX_ATTEMPTS = 3;
/** Un trabajo «procesando» de hace más de esto se cortó (reinicio a mitad): se puede volver a reclamar. */
export const KB_VIDEO_STALE_MS = 30 * 60_000;
/** Etiqueta que la importación de ClickUp pone a lo que tiene vídeos o archivos alojados en ClickUp. */
export const KB_VIDEO_TAG = 'vídeo en clickup';

// Hasta este tamaño el vídeo va en la misma petición a Gemini (límite de ~20 MB por petición, y el base64 suma un 33 %);
// por encima se sube con la Files API de Gemini y se borra al terminar.
export const KB_VIDEO_INLINE_MAX_BYTES = 14 * 1024 * 1024;

/** Precios y supuestos de la estimación (NO VERIFICADOS; USD). */
export const KB_VIDEO_PRICING = {
  verified: false,
  // Gemini Flash: entrada de vídeo/imagen/texto, entrada de audio y salida, por millón de tokens.
  geminiInputPerM: 0.3,
  geminiAudioPerM: 1.0,
  geminiOutputPerM: 2.5,
  // Tokens por segundo de vídeo a resolución normal (1 fotograma por segundo) y de su audio.
  videoTokensPerSec: 258,
  audioTokensPerSec: 32,
  // Salida: transcripción con notas de pantalla (unas 400 palabras-token por minuto, a lo alto).
  outputTokensPerMin: 400,
  // Ordenar la transcripción con Haiku: un céntimo de margen por vídeo cubre de sobra lo medido en otras funciones.
  structurePerVideo: 0.002,
  // Sin tamaño ni duración conocidos se supone un vídeo de 8 minutos.
  defaultMinutes: 8,
  // Del tamaño a la duración: se supone poco peso por minuto (≈0,5 Mbps) para no quedarse corto en el tope.
  bytesPerMinute: 4 * 1024 * 1024
} as const;

const GEMINI_VIDEO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/mov',
  qt: 'video/mov',
  mpeg: 'video/mpeg',
  mpg: 'video/mpg',
  avi: 'video/avi',
  wmv: 'video/wmv',
  flv: 'video/x-flv',
  '3gp': 'video/3gpp'
};
const MIME_ALIASES: Record<string, string> = { 'video/quicktime': 'video/mov', 'video/x-m4v': 'video/mp4', 'video/x-msvideo': 'video/avi', 'video/x-ms-wmv': 'video/wmv' };

export type VideoFileInfo = { title: string; url: string; extension: string; mimeType: string; bytes: number | null };

/** Tipo de vídeo que acepta Gemini para ese adjunto, o null si no es un vídeo admitido. */
export function geminiVideoMime(f: { extension: string; mimeType: string; title?: string }): string | null {
  const mime = (f.mimeType || '').split(';')[0].trim().toLowerCase();
  if (MIME_ALIASES[mime]) return MIME_ALIASES[mime];
  if (Object.values(GEMINI_VIDEO_MIME).includes(mime)) return mime;
  const ext = (f.extension || (f.title ?? '').split('.').pop() || '').toLowerCase().replace(/^\./, '');
  return GEMINI_VIDEO_MIME[ext] ?? null;
}

/** El vídeo de la tarea: el primer adjunto de vídeo admitido (en un tutorial suele haber uno). */
export function pickVideo<T extends VideoFileInfo>(files: T[]): (T & { geminiMime: string }) | null {
  for (const f of files) {
    const m = geminiVideoMime(f);
    if (m) return { ...f, geminiMime: m };
  }
  return null;
}

/** Duración estimada (segundos) a partir del tamaño, o la supuesta si no se sabe. */
export function estimateSeconds(bytes: number | null | undefined, durationSec?: number | null): number {
  if (durationSec && durationSec > 0) return Math.round(durationSec);
  if (bytes && bytes > 0) return Math.max(30, Math.round((bytes / KB_VIDEO_PRICING.bytesPerMinute) * 60));
  return KB_VIDEO_PRICING.defaultMinutes * 60;
}

/** Coste estimado (USD) de convertir un vídeo de esa duración: transcribir (vídeo + audio + salida) y ordenar. */
export function estimateVideoCostUsd(seconds: number): number {
  const p = KB_VIDEO_PRICING;
  const input = (seconds * p.videoTokensPerSec * p.geminiInputPerM + seconds * p.audioTokensPerSec * p.geminiAudioPerM) / 1e6;
  const output = ((seconds / 60) * p.outputTokensPerMin * p.geminiOutputPerM) / 1e6;
  return input + output + p.structurePerVideo;
}

/** Coste de transcribir según lo que cobró Gemini (usageMetadata). Con precio de la tabla, se usa ese (plano). */
export function geminiUsageCost(
  usage: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; promptTokensDetails?: { modality?: string; tokenCount?: number }[] } | null | undefined,
  tablePricing?: { inputCostPer1k: string | number; outputCostPer1k: string | number } | null
): { cost: number; inputTokens: number; outputTokens: number; audioSeconds: number | null } {
  const inputTokens = Number(usage?.promptTokenCount ?? 0);
  const outputTokens = Number(usage?.candidatesTokenCount ?? 0) + Number(usage?.thoughtsTokenCount ?? 0);
  const audio = (usage?.promptTokensDetails ?? []).filter((d) => String(d.modality).toUpperCase() === 'AUDIO').reduce((n, d) => n + Number(d.tokenCount ?? 0), 0);
  const audioSeconds = audio > 0 ? Math.round(audio / KB_VIDEO_PRICING.audioTokensPerSec) : null;
  if (tablePricing) {
    return { cost: (inputTokens / 1000) * Number(tablePricing.inputCostPer1k) + (outputTokens / 1000) * Number(tablePricing.outputCostPer1k), inputTokens, outputTokens, audioSeconds };
  }
  const p = KB_VIDEO_PRICING;
  const cost = ((inputTokens - audio) * p.geminiInputPerM + audio * p.geminiAudioPerM + outputTokens * p.geminiOutputPerM) / 1e6;
  return { cost, inputTokens, outputTokens, audioSeconds };
}

/** Duración de un MP4/MOV leída de su cabecera (átomo «mvhd»), sin ffmpeg. null si no se encuentra. */
export function mp4DurationSec(buf: Uint8Array): number | null {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  let from = 0;
  for (let n = 0; n < 4; n++) {
    const i = b.indexOf('mvhd', from, 'latin1');
    if (i < 4 || i + 32 > b.length) return null;
    from = i + 4;
    const version = b[i + 4];
    let timescale: number;
    let duration: number;
    if (version === 0) {
      timescale = b.readUInt32BE(i + 16);
      duration = b.readUInt32BE(i + 20);
    } else if (version === 1) {
      if (i + 36 > b.length) return null;
      timescale = b.readUInt32BE(i + 24);
      duration = Number(b.readBigUInt64BE(i + 28));
    } else continue;
    if (timescale > 0 && duration > 0) {
      const s = duration / timescale;
      if (s > 0 && s < 24 * 3600) return Math.round(s);
    }
  }
  return null;
}

/** Quita direcciones web de un mensaje de error (una URL firmada de ClickUp o una de Google con clave no se registra). */
export function scrubUrls(msg: string): string {
  return String(msg ?? '')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[enlace]')
    .replace(/key=[A-Za-z0-9_-]+/g, 'key=[oculta]')
    .slice(0, 500);
}

/**
 * ¿La transcripción deja ver una contraseña o clave? Además de la regla escrita de la base («contraseña: valor»), la
 * forma hablada («la contraseña es …») y claves con forma conocida (OpenAI, Google, GitHub, JWT, Slack…).
 */
export function transcriptHasSecret(text: string): boolean {
  const t = String(text ?? '');
  if (looksLikeSecret(t)) return true;
  const withoutUrls = t.replace(/https?:\/\/[^\s<>()"']+/gi, ' ');
  if (/\b(contrase[ñn]a|password|passwd|clave de acceso|clave del? (wordpress|wp|hosting|ftp|correo|cpanel|admin)|pin)\b[^.\n]{0,25}?\b(es|son|era|ser[áa]|pon|escribe|:)\s+["«]?[^\s"»,.]{4,}/i.test(withoutUrls)) {
    // «[credencial omitida]» es lo que Gemini escribe en su lugar: eso no es una clave.
    return !/\b(es|son|era|:)\s+\[credencial omitida\]/i.test(withoutUrls);
  }
  return /\b(sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/.test(withoutUrls);
}

/** Lo que devuelve el prompt ops_kb_video_entrada, convertido en un borrador de la base (validado con cleanDraft). */
export function buildVideoDraft(raw: unknown, categoryKeys: string[]): KbDraft | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const title = String(o.titulo ?? '').trim();
  if (!title) return null;
  const steps = (Array.isArray(o.pasos) ? o.pasos : [])
    .map((s) => String(s ?? '').trim().replace(/^\d+[.)]\s*/, ''))
    .filter(Boolean)
    .slice(0, 40);
  const who = String(o.a_quien_aplica ?? '').trim().slice(0, 500);
  const note = String(o.nota_para_enric ?? '').trim();
  const parts: string[] = [];
  if (who) parts.push(`**A quién aplica:** ${who}`);
  if (steps.length) parts.push(`## Pasos\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`);
  else parts.push('> ⚠️ La IA no ha encontrado pasos claros en el vídeo: revisa la transcripción (texto original) y el vídeo.');
  parts.push('> Borrador generado a partir de la transcripción del vídeo de ClickUp. Compruébalo con el vídeo antes de publicarlo.');
  return cleanDraft(
    {
      titulo: title,
      problema: o.resumen,
      solucion: parts.join('\n\n'),
      categoria: o.departamento,
      etiquetas: o.etiquetas,
      enlaces: [],
      nota_para_enric: note
    },
    categoryKeys
  );
}

/** Rellena la plantilla del prompt en una sola pasada (un texto del vídeo no puede colarse en otro hueco). */
export function fillVideoTemplate(tpl: string, vals: { categorias: string; titulo_original: string; transcripcion: string }): string {
  return tpl.replace(/\{(categorias|titulo_original|transcripcion)\}/g, (_m, k: keyof typeof vals) => vals[k] ?? '');
}

/** ¿Esta entrada puede pasar por el proceso? (importada de ClickUp y sin publicar ni archivar). */
export function canConvertArticle(a: { sourceType: string; sourceId: string | null; status: string }): boolean {
  return a.sourceType === 'clickup' && Boolean(a.sourceId) && a.status !== 'publicada' && a.status !== 'archivada';
}

export const fmtUsd = (n: number) => `${n < 0.1 ? n.toFixed(3) : n.toFixed(2)} $`;
