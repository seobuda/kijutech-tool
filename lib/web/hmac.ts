// Módulo Web · firma de las peticiones al conector de WordPress (11 dic 2026; docs/web/DISENO-AGENTE-WEB.md §Conector).
// Reglas puras, sin base de datos ni red: las prueba tests/web-hmac.test.ts y el plugin PHP hace EXACTAMENTE lo mismo
// (integrations/wordpress-connector/kijutech-connector/includes/class-auth.php). Si cambias una, cambia la otra.
//
// Cadena firmada (una línea por campo, separadas por «\n»):
//   MÉTODO en mayúsculas · ruta REST (p. ej. «/kijutech/v1/pagina/12/esquema», sin dominio ni consulta) ·
//   sha256 en hex del cuerpo (cadena vacía si no hay) · marca de tiempo en segundos · nonce (16-64 caracteres [A-Za-z0-9_-])
// Firma = HMAC-SHA256 en hex con el secreto de la web. Ventana: 5 minutos. Cada nonce vale una sola vez.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';

export const SIGNATURE_WINDOW_S = 300;
export const HEADER_KEY = 'X-Kiju-Key';
export const HEADER_TS = 'X-Kiju-Timestamp';
export const HEADER_NONCE = 'X-Kiju-Nonce';
export const HEADER_SIG = 'X-Kiju-Signature';
const NONCE_RE = /^[A-Za-z0-9_-]{16,64}$/;
const ROUTE_RE = /^\/kijutech\/v1\/[a-z0-9/_-]{1,120}$/;

export function sha256Hex(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

export function canonicalString(method: string, route: string, body: string, timestamp: number, nonce: string): string {
  return [method.toUpperCase(), route, sha256Hex(body), String(Math.trunc(timestamp)), nonce].join('\n');
}

export function sign(secret: string, method: string, route: string, body: string, timestamp: number, nonce: string): string {
  return createHmac('sha256', secret).update(canonicalString(method, route, body, timestamp, nonce), 'utf8').digest('hex');
}

/** Cabeceras de una petición firmada. `nonce` y `now` se pueden fijar en las pruebas. */
export function signedHeaders(input: { keyId: string; secret: string; method: string; route: string; body: string; now?: number; nonce?: string }): Record<string, string> {
  const ts = Math.trunc((input.now ?? Date.now()) / 1000);
  const nonce = input.nonce ?? randomNonce();
  return {
    [HEADER_KEY]: input.keyId,
    [HEADER_TS]: String(ts),
    [HEADER_NONCE]: nonce,
    [HEADER_SIG]: sign(input.secret, input.method, input.route, input.body, ts, nonce)
  };
}

export function randomNonce(): string {
  return randomBytes(24).toString('base64url');
}

export type VerifyResult = { ok: true } | { ok: false; reason: 'cabeceras' | 'ruta' | 'clave' | 'caducada' | 'nonce_repetido' | 'firma' };

/**
 * Verificación (la usa el simulador del conector; el plugin hace lo mismo en PHP). `seenNonce` devuelve true si el nonce
 * ya se usó (y lo apunta si no): así una petición capturada no se puede repetir dentro de la ventana.
 */
export function verifySignature(input: {
  headers: Record<string, string | undefined>;
  method: string;
  route: string;
  body: string;
  keyId: string;
  secret: string;
  nowMs?: number;
  seenNonce: (nonce: string) => boolean;
}): VerifyResult {
  const h = (k: string) => input.headers[k] ?? input.headers[k.toLowerCase()];
  const key = h(HEADER_KEY);
  const ts = Number(h(HEADER_TS));
  const nonce = h(HEADER_NONCE) ?? '';
  const sig = h(HEADER_SIG) ?? '';
  if (!key || !Number.isFinite(ts) || !NONCE_RE.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) return { ok: false, reason: 'cabeceras' };
  if (!ROUTE_RE.test(input.route)) return { ok: false, reason: 'ruta' };
  if (key !== input.keyId) return { ok: false, reason: 'clave' };
  const now = Math.trunc((input.nowMs ?? Date.now()) / 1000);
  if (Math.abs(now - ts) > SIGNATURE_WINDOW_S) return { ok: false, reason: 'caducada' };
  const expected = Buffer.from(sign(input.secret, input.method, input.route, input.body, ts, nonce), 'hex');
  const given = Buffer.from(sig, 'hex');
  // La firma se comprueba ANTES de gastar el nonce: una petición falsa no puede quemar nonces ajenos.
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false, reason: 'firma' };
  if (input.seenNonce(nonce)) return { ok: false, reason: 'nonce_repetido' };
  return { ok: true };
}

/** Secreto nuevo para una web: 32 bytes en hex (se enseña una sola vez y se guarda cifrado). */
export function newConnectorSecret(): { keyId: string; secret: string } {
  return { keyId: `kiju_${randomBytes(8).toString('hex')}`, secret: randomBytes(32).toString('hex') };
}
