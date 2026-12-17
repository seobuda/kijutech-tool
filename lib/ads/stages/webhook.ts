// Módulo Google Ads · Etapas de GoHighLevel — RECEPCIÓN DE EVENTOS (ADS-17-HOOK, 17 dic 2026).
//
// Lógica pura de la ruta POST /api/ads/ghl/events: lectura acotada del cuerpo, verificación de la firma, validación
// estricta y traducción a StageEvent. No toca la base de datos: quien guarda es `ingestStageEvent` (lib/ads/stages/store.ts,
// agente STORE), que la ruta inyecta. Aquí no se envía, activa ni modifica nada en GoHighLevel ni en Google Ads.
//
// ── CONTRATO PARA QUIEN CONFIGURE GOHIGHLEVEL ─────────────────────────────────────────────────────────────────────────
// La ruta está APAGADA por defecto: solo responde si el entorno tiene ADS_GHL_EVENTS_ENABLED=1 (si no, 404).
// Dirección: POST https://<dominio>/api/ads/ghl/events   ·   Content-Type: application/json   ·   cuerpo ≤ 64 KB.
// Hay DOS canales y se elige por la cabecera, nunca se prueba uno tras fallar el otro:
//
// 1) Webhook de Marketplace (app de GoHighLevel). Lleva la cabecera `X-GHL-Signature`: firma Ed25519 en base64 del
//    cuerpo EXACTO recibido, verificada con la clave pública oficial (DER SPKI en base64) publicada en
//    https://marketplace.gohighlevel.com/docs/webhook/WebhookIntegrationGuide/ . Se acepta la clave nueva siempre y la
//    antigua solo hasta el 21 dic 2026 07:30 UTC. Si `X-GHL-Signature` está presente y no cuadra → 401, aunque venga
//    también un `Authorization: Bearer` válido. La firma RSA antigua (`X-WH-Signature`) no se acepta.
//    Eventos: OpportunityCreate, OpportunityStageUpdate, OpportunityStatusUpdate (otros → 200 «ignored»). Campos usados:
//      type, locationId, id (oportunidad), pipelineId, pipelineStageId, status, contactId (opcional), webhookId (opcional,
//      se usa como eventId). El resto (nombre, importe, asignado, etc.) se descarta sin leerlo ni guardarlo.
//    `dateAdded` es la fecha de alta de la oportunidad, NO la del cambio de etapa: nunca se usa. Como el evento no trae
//    una fecha fiable del cambio, occurredAt = hora de recepción y timeSource = 'observed'.
//
// 2) Workflow del cliente (acción «Webhook» de un flujo de GoHighLevel). Cabecera `Authorization: Bearer <secreto>`,
//    secreto aleatorio PROPIO de cada cliente (32–256 caracteres [A-Za-z0-9_-]); lo comprueba el almacén contra el
//    cliente dueño de la subcuenta (locationId), así un cliente no puede escribir en otro. Cuerpo JSON mínimo y cerrado
//    (cualquier otra clave → 400):
//      { "locationId": "…", "pipelineId": "…", "stageId": "…", "opportunityId": "…", "eventId": "…",
//        "occurredAt": "2026-12-17T10:15:00Z", "status": "open|won|lost|abandoned",
//        "submissionId": "…" (opcional), "contactId": "…" (opcional) }
//    occurredAt es ISO 8601 con zona explícita (Z u ±hh:mm), no más de 5 min en el futuro ni más de 180 días atrás;
//    timeSource = 'exact'. Los id: 1–128 caracteres [A-Za-z0-9_.:-].
//
// Respuestas (nunca repiten nada del cuerpo): 200 { ok, duplicate?, ignored? } · 400 cuerpo inválido · 401 sin
// autenticación válida · 404 apagado · 413 demasiado grande · 415 no es JSON · 500 fallo interno (GoHighLevel reintenta).
// Los registros solo llevan el canal y el tipo de error: ni el cuerpo, ni cabeceras, ni secretos, ni datos de contacto.
//
// Reenvíos del canal firmado: la firma no lleva hora, así que un cuerpo firmado capturado se puede volver a mandar más
// tarde y seguirá siendo válido. Aquí no se puede distinguir; lo frena el almacén: con webhookId, por su clave; SIN
// webhookId, la oportunidad que ya tiene esa etapa y ese estado en el embudo da 'duplicate' en cualquier fecha (200
// { duplicate: true }, sin guardar). Se sigue sin usar `dateAdded` ni ninguna fecha del cuerpo.
//
// Sin verificar contra GoHighLevel real: que la firma cubra el cuerpo byte a byte tal como llega (así lo indica la guía),
// la lista exacta de campos de OpportunityStatusUpdate y si `webhookId` viene en los tres eventos.
import 'server-only';
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import type { StageEvent } from '@/lib/ads/stages/model';

export type StageAuth = { kind: 'signed' } | { kind: 'workflow'; secret: string };
export type StageIngestResult = 'accepted' | 'duplicate' | 'ignored' | 'unauthorized';
export type StageIngest = (event: StageEvent, auth: StageAuth) => Promise<StageIngestResult>;

export const STAGE_EVENTS_MAX_BYTES = 64 * 1024;
export const STAGE_EVENTS_ENV = 'ADS_GHL_EVENTS_ENABLED';
export const GHL_STAGE_EVENT_TYPES = ['OpportunityCreate', 'OpportunityStageUpdate', 'OpportunityStatusUpdate'] as const;
export const STAGE_STATUSES = ['open', 'won', 'lost', 'abandoned'] as const;

export type GhlSigningKey = { spkiBase64: string; validUntil: Date | null };

/** Claves públicas oficiales de GoHighLevel (Ed25519, DER SPKI en base64). La antigua caduca el 21 dic 2026 07:30 UTC. */
export const GHL_SIGNING_KEYS: readonly GhlSigningKey[] = [
  { spkiBase64: 'MCowBQYDK2VwAyEAzhX2Zu2n99HuGVhwjXS13e9gkypdaI/p6YN8XLpFLOY=', validUntil: null },
  { spkiBase64: 'MCowBQYDK2VwAyEAi2HR1srL4o18O8BRa7gVJY7G7bupbN3H9AwJrHCDiOg=', validUntil: new Date('2026-12-21T07:30:00Z') }
];

const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const SECRET_RE = /^[A-Za-z0-9_-]{32,256}$/;
const SIG_RE = /^[A-Za-z0-9+/]{86}==$/; // 64 bytes en base64 estándar
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const FUTURE_SKEW_MS = 5 * 60_000;
const MAX_AGE_MS = 180 * 24 * 3600_000;
const WORKFLOW_REQUIRED = ['locationId', 'pipelineId', 'stageId', 'opportunityId', 'eventId', 'occurredAt', 'status'] as const;
const WORKFLOW_OPTIONAL = ['submissionId', 'contactId'] as const;
const WORKFLOW_KEYS = new Set<string>([...WORKFLOW_REQUIRED, ...WORKFLOW_OPTIONAL]);

export function stageEventsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env[STAGE_EVENTS_ENV] === '1';
}

// ── Lectura acotada ──────────────────────────────────────────────────────────────────────────────────────────────────

export type ReadResult = { ok: true; bytes: Uint8Array } | { ok: false; reason: 'too_large' | 'empty' };

/** Lee el cuerpo como flujo y corta en cuanto pasa del límite (no se fía de Content-Length, aunque lo usa para cortar antes). */
export async function readLimited(request: Request, max = STAGE_EVENTS_MAX_BYTES): Promise<ReadResult> {
  const declared = request.headers.get('content-length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > max) return { ok: false, reason: 'too_large' };
  if (!request.body) return { ok: false, reason: 'empty' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return { ok: false, reason: 'too_large' };
    }
    chunks.push(value);
  }
  if (total === 0) return { ok: false, reason: 'empty' };
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) (bytes.set(c, off), (off += c.byteLength));
  return { ok: true, bytes };
}

// ── Firma Ed25519 ────────────────────────────────────────────────────────────────────────────────────────────────────

const keyCache = new Map<string, KeyObject | null>();
function publicKey(spkiBase64: string): KeyObject | null {
  if (!keyCache.has(spkiBase64)) {
    try {
      const k = createPublicKey({ key: Buffer.from(spkiBase64, 'base64'), format: 'der', type: 'spki' });
      keyCache.set(spkiBase64, k.asymmetricKeyType === 'ed25519' ? k : null);
    } catch {
      keyCache.set(spkiBase64, null);
    }
  }
  return keyCache.get(spkiBase64) ?? null;
}

/** true si la firma (base64) cuadra con el cuerpo exacto y alguna clave vigente a `now`. */
export function verifyGhlSignature(body: Uint8Array, signature: string, keys: readonly GhlSigningKey[], now: Date): boolean {
  const sig = signature.trim();
  if (!SIG_RE.test(sig)) return false;
  const sigBytes = Buffer.from(sig, 'base64');
  if (sigBytes.length !== 64) return false;
  for (const k of keys) {
    if (k.validUntil && now.getTime() >= k.validUntil.getTime()) continue;
    const key = publicKey(k.spkiBase64);
    if (!key) continue;
    try {
      if (verify(null, body, key, sigBytes)) return true;
    } catch {
      // clave o firma mal formadas: se trata como no válida
    }
  }
  return false;
}

// ── Validación ───────────────────────────────────────────────────────────────────────────────────────────────────────

type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const id = (v: unknown): string | null => (typeof v === 'string' && ID_RE.test(v) ? v : null);
const status = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  return (STAGE_STATUSES as readonly string[]).includes(s) ? s : null;
};

/** Evento firmado de Marketplace → StageEvent ('ignored' si el tipo no es de oportunidades). */
export function parseMarketplaceEvent(raw: unknown, now: Date): Parsed<StageEvent | 'ignored'> {
  if (!isObj(raw)) return { ok: false, reason: 'no_objeto' };
  if (typeof raw.type !== 'string') return { ok: false, reason: 'tipo' };
  if (!(GHL_STAGE_EVENT_TYPES as readonly string[]).includes(raw.type)) return { ok: true, value: 'ignored' };
  const locationId = id(raw.locationId);
  const opportunityId = id(raw.id);
  const pipelineId = id(raw.pipelineId);
  const stageId = id(raw.pipelineStageId);
  const st = status(raw.status);
  if (!locationId || !opportunityId || !pipelineId || !stageId || !st) return { ok: false, reason: 'campos' };
  let contactId: string | null = null;
  if (raw.contactId !== undefined && raw.contactId !== null && raw.contactId !== '') {
    contactId = id(raw.contactId);
    if (!contactId) return { ok: false, reason: 'contacto' };
  }
  let eventId: string | null = null;
  if (raw.webhookId !== undefined && raw.webhookId !== null) {
    eventId = id(raw.webhookId);
    if (!eventId) return { ok: false, reason: 'evento' };
  }
  // dateAdded = alta de la oportunidad, no fecha de etapa: se ignora a propósito.
  return {
    ok: true,
    value: { locationId, pipelineId, stageId, opportunityId, contactId, submissionId: null, status: st, occurredAt: now.toISOString(), timeSource: 'observed', eventId }
  };
}

/** Evento del workflow del cliente (JSON cerrado, fecha explícita) → StageEvent. */
export function parseWorkflowEvent(raw: unknown, now: Date): Parsed<StageEvent> {
  if (!isObj(raw)) return { ok: false, reason: 'no_objeto' };
  for (const k of Object.keys(raw)) if (!WORKFLOW_KEYS.has(k)) return { ok: false, reason: 'clave_desconocida' };
  const locationId = id(raw.locationId);
  const pipelineId = id(raw.pipelineId);
  const stageId = id(raw.stageId);
  const opportunityId = id(raw.opportunityId);
  const eventId = id(raw.eventId);
  const st = status(raw.status);
  if (!locationId || !pipelineId || !stageId || !opportunityId || !eventId || !st) return { ok: false, reason: 'campos' };
  if (typeof raw.occurredAt !== 'string' || !ISO_RE.test(raw.occurredAt)) return { ok: false, reason: 'fecha' };
  const t = Date.parse(raw.occurredAt);
  if (!Number.isFinite(t) || t > now.getTime() + FUTURE_SKEW_MS || t < now.getTime() - MAX_AGE_MS) return { ok: false, reason: 'fecha' };
  const opt = (v: unknown): string | null | false => (v === undefined || v === null ? null : (id(v) ?? false));
  const submissionId = opt(raw.submissionId);
  const contactId = opt(raw.contactId);
  if (submissionId === false || contactId === false) return { ok: false, reason: 'campos' };
  return {
    ok: true,
    value: { locationId, pipelineId, stageId, opportunityId, contactId, submissionId, status: st, occurredAt: new Date(t).toISOString(), timeSource: 'exact', eventId }
  };
}

// ── Manejador ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type StageHandlerOptions = {
  ingest: StageIngest;
  now?: () => Date;
  keys?: readonly GhlSigningKey[];
  env?: Record<string, string | undefined>;
  log?: (msg: string) => void;
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Atiende un POST de eventos de etapa. Nunca devuelve ni registra datos del cuerpo. */
export async function handleStageEventRequest(request: Request, opts: StageHandlerOptions): Promise<Response> {
  const log = opts.log ?? ((m: string) => console.warn(`[ads-etapas] ${m}`));
  if (!stageEventsEnabled(opts.env)) return new Response('Not found', { status: 404 });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const ctype = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (ctype !== 'application/json') return json(415, { ok: false });

  // El canal se decide ANTES de leer y por la cabecera: si hay firma, solo cuenta la firma.
  const signature = request.headers.get('x-ghl-signature');
  const authz = request.headers.get('authorization');
  let channel: 'signed' | 'workflow';
  let secret = '';
  if (signature !== null) channel = 'signed';
  else {
    const m = authz ? /^Bearer ([^\s]+)$/.exec(authz.trim()) : null;
    if (!m || !SECRET_RE.test(m[1])) return json(401, { ok: false });
    channel = 'workflow';
    secret = m[1];
  }

  const read = await readLimited(request);
  if (!read.ok) return read.reason === 'too_large' ? json(413, { ok: false }) : json(400, { ok: false });

  const now = (opts.now ?? (() => new Date()))();
  if (channel === 'signed' && !verifyGhlSignature(read.bytes, signature!, opts.keys ?? GHL_SIGNING_KEYS, now)) {
    log('firma no válida');
    return json(401, { ok: false });
  }

  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(read.bytes));
  } catch {
    return json(400, { ok: false });
  }

  let event: StageEvent;
  let auth: StageAuth;
  if (channel === 'signed') {
    const p = parseMarketplaceEvent(raw, now);
    if (!p.ok) {
      log(`evento firmado inválido (${p.reason})`);
      return json(400, { ok: false });
    }
    if (p.value === 'ignored') return json(200, { ok: true, ignored: true });
    event = p.value;
    auth = { kind: 'signed' };
  } else {
    const p = parseWorkflowEvent(raw, now);
    if (!p.ok) {
      log(`evento de workflow inválido (${p.reason})`);
      return json(400, { ok: false });
    }
    event = p.value;
    auth = { kind: 'workflow', secret };
  }

  try {
    const res = await opts.ingest(event, auth);
    if (res === 'unauthorized') return json(401, { ok: false });
    if (res === 'duplicate') return json(200, { ok: true, duplicate: true });
    if (res === 'ignored') return json(200, { ok: true, ignored: true });
    return json(200, { ok: true });
  } catch (e) {
    // Solo el tipo de error: el mensaje de la base de datos podría llevar valores del evento.
    log(`fallo al guardar (${channel}): ${e instanceof Error ? e.name : 'desconocido'}`);
    return json(500, { ok: false });
  }
}
