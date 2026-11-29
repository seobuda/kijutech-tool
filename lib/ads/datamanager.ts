import 'server-only';

// Módulo Google Ads · cliente de la Data Manager API (paso 9, MED-10; docs/ads/DISENO-TECNICO-ADS.md «Paso leads», L.8).
// ÚNICO archivo que habla con datamanager.googleapis.com (barrera en tests/arquitectura-guardrails.test.ts). Es otra API
// distinta de la de Google Ads: solo sirve para subir conversiones de leads (no puede cambiar campañas, pujas ni
// presupuestos).
//  - Credencial APARTE (auditoría Opus, punto 1): una cuenta de servicio solo para esto, con acceso a las cuentas autorizadas
//    y no a la MCC. La de lectura de Google Ads no se reutiliza. Se guarda cifrada en ads_lead_settings.
//  - `loginAccount` = la propia cuenta que opera (no la MCC): una subida nunca puede caer en otra cuenta.
//  - Idempotencia: cada evento lleva un `transactionId` determinista (hash de enlace + tipo). Un envío cuya respuesta se
//    pierde queda «desconocido» y NO se reenvía solo.
//  - Nunca se registran cuerpos de petición o respuesta (llevan identificadores de clic): solo el código y el mensaje.
//  - Modo simulado: responde aquí mismo, nunca sale a internet.
// Forma de la petición según la documentación de oct-nov 2026, SIN PROBAR (§9.3): el primer envío real de cada acción va
// con `validateOnly`.
import { createHash, createSign } from 'node:crypto';
import type { ServiceAccountKey } from '@/lib/ads/rules';

const API = 'https://datamanager.googleapis.com/v1';
const SCOPE = 'https://www.googleapis.com/auth/datamanager';

export type DmConnection = { mode: 'service_account' | 'sim'; key: ServiceAccountKey | null };
export type DmEvent = { transactionId: string; gclid: string | null; gbraid: string | null; wbraid: string | null; eventAt: Date; value: number; currency: string; adUserData: 'granted'; adPersonalization: 'granted' | 'denied' | 'unknown' };
export type DmBatch = { customerId: string; conversionActionId: string; events: DmEvent[]; validateOnly: boolean };
export type DmResult = { ok: true; requestId: string; simulated: boolean } | { ok: false; error: string; unknownOutcome: boolean };

export class DataManagerError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'DataManagerError';
  }
}

/** Identificador de transacción determinista (enlace + tipo): Google descarta los repetidos. */
export function transactionIdFor(linkId: string, kind: string): string {
  return `kj-${createHash('sha256').update(`${linkId}:${kind}`).digest('hex').slice(0, 40)}`;
}

/** Cuerpo de `events:ingest` (exportado para las pruebas: así se comprueba que no lleva correo ni teléfono). */
export function ingestBody(b: DmBatch): Record<string, unknown> {
  if (!/^\d{10}$/.test(b.customerId)) throw new DataManagerError('Id de cuenta no válido.');
  if (!/^\d{1,20}$/.test(b.conversionActionId)) throw new DataManagerError('Id de acción no válido.');
  const account = { accountType: 'GOOGLE_ADS', accountId: b.customerId };
  return {
    destinations: [{ operatingAccount: account, loginAccount: account, productDestinationId: b.conversionActionId }],
    events: b.events.map((e) => ({
      transactionId: e.transactionId,
      eventTimestamp: e.eventAt.toISOString(),
      adIdentifiers: { ...(e.gclid ? { gclid: e.gclid } : {}), ...(e.gbraid ? { gbraid: e.gbraid } : {}), ...(e.wbraid ? { wbraid: e.wbraid } : {}) },
      conversionValue: e.value,
      currency: e.currency,
      eventSource: 'WEB',
      consent: { adUserData: 'CONSENT_GRANTED', adPersonalization: e.adPersonalization === 'granted' ? 'CONSENT_GRANTED' : e.adPersonalization === 'denied' ? 'CONSENT_DENIED' : 'CONSENT_STATUS_UNSPECIFIED' }
    })),
    validateOnly: b.validateOnly
  };
}

const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const G = globalThis as unknown as { __kijuDmTokens?: Map<string, { token: string; expiresAt: number }> };

async function accessToken(key: ServiceAccountKey): Promise<string> {
  const cacheKey = `${key.clientEmail}:${key.privateKeyId}`;
  const cache = (G.__kijuDmTokens ??= new Map());
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt - 60_000 > Date.now()) return hit.token;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: key.privateKeyId }));
  const claims = b64url(JSON.stringify({ iss: key.clientEmail, scope: SCOPE, aud: key.tokenUri, iat: now, exp: now + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const jwt = `${header}.${claims}.${b64url(signer.sign(key.privateKey))}`;
  const res = await fetch(key.tokenUri, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }), signal: AbortSignal.timeout(20_000), cache: 'no-store' });
  if (!res.ok) throw new DataManagerError(`Google no aceptó la credencial de la Data Manager API (${res.status}).`);
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new DataManagerError('Google no devolvió un token para la Data Manager API.');
  cache.set(cacheKey, { token: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000 });
  return j.access_token;
}

/** Sube un lote de UNA cuenta y UNA acción. Un fallo de red tras enviar se devuelve como resultado desconocido. */
export async function ingestEvents(conn: DmConnection, b: DmBatch): Promise<DmResult> {
  const body = ingestBody(b);
  if (!b.events.length) return { ok: false, error: 'Lote vacío.', unknownOutcome: false };
  if (b.events.length > 2000) return { ok: false, error: 'Lote demasiado grande (máximo 2000).', unknownOutcome: false };
  if (conn.mode === 'sim') return { ok: true, requestId: `sim-${createHash('sha256').update(JSON.stringify(b.events.map((e) => e.transactionId))).digest('hex').slice(0, 16)}`, simulated: true };
  if (!conn.key) return { ok: false, error: 'Falta la credencial de la Data Manager API.', unknownOutcome: false };
  let token: string;
  try {
    token = await accessToken(conn.key);
  } catch (e) {
    return { ok: false, error: e instanceof DataManagerError ? e.userMessage : 'No se pudo conseguir el token.', unknownOutcome: false };
  }
  let res: Response;
  try {
    res = await fetch(`${API}/events:ingest`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000), cache: 'no-store' });
  } catch {
    // La petición pudo llegar: no se sabe si Google la aceptó. No se reenvía sola.
    return { ok: false, error: 'Sin respuesta de Google (tiempo agotado o red).', unknownOutcome: true };
  }
  if (!res.ok) {
    let msg = `Google respondió ${res.status}`;
    try {
      const j = (await res.json()) as { error?: { status?: string; message?: string } };
      if (j.error?.status) msg += ` (${j.error.status})`;
    } catch {
      /* sin cuerpo legible */
    }
    return { ok: false, error: msg, unknownOutcome: res.status >= 500 };
  }
  const j = (await res.json().catch(() => ({}))) as { requestId?: string };
  return j.requestId ? { ok: true, requestId: String(j.requestId).slice(0, 200), simulated: false } : { ok: false, error: 'Google no devolvió el identificador de la petición.', unknownOutcome: true };
}

/** Estado de una petición enviada (`requestStatus:retrieve`). En simulado: siempre «procesada». */
export async function requestStatus(conn: DmConnection, requestId: string): Promise<{ done: boolean; failed: number; error: string | null }> {
  if (conn.mode === 'sim' || requestId.startsWith('sim-')) return { done: true, failed: 0, error: null };
  if (!conn.key) return { done: false, failed: 0, error: 'Falta la credencial.' };
  const token = await accessToken(conn.key);
  const res = await fetch(`${API}/requestStatus:retrieve?requestId=${encodeURIComponent(requestId)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000), cache: 'no-store' });
  if (!res.ok) return { done: false, failed: 0, error: `Google respondió ${res.status}` };
  const j = (await res.json().catch(() => ({}))) as { requestStatusPerDestination?: { requestStatus?: string; errorInfo?: { errorCounts?: { recordCount?: string }[] } }[] };
  const d = j.requestStatusPerDestination ?? [];
  const done = d.length > 0 && d.every((x) => x.requestStatus && x.requestStatus !== 'PROCESSING' && x.requestStatus !== 'REQUEST_STATUS_UNKNOWN');
  const failed = d.reduce((s, x) => s + (x.errorInfo?.errorCounts ?? []).reduce((a, c) => a + Number(c.recordCount ?? 0), 0), 0);
  return { done, failed, error: d.some((x) => x.requestStatus === 'FAILURE') ? 'Google marcó la petición como fallida.' : null };
}
