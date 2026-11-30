import 'server-only';

// Módulo Google Ads · «Conectar con Google» (OAuth propio de Ads; 30 nov 2026, diseño «Conexión OAuth y bloqueo de
// escrituras» con los cambios de la auditoría). Piezas sin red: dirección de vuelta, estado firmado, PKCE, la dirección
// de consentimiento de Google y la traducción de los errores para Enric y Eury. El canje del código y la revocación están
// en client.ts (único archivo de Ads que habla con el servidor de tokens de Google).
//
//  - Cliente OAuth PROPIO de Ads (G1): nunca el de Integraciones (lib/agentes). Sin `include_granted_scopes` (un token de
//    Ads no debe arrastrar permisos de otras integraciones ni al revés).
//  - Permisos pedidos: Google Ads + `openid email` (para saber qué correo se conectó, M3).
//  - Estado firmado con AUTH_SECRET SIN valor de reserva (M1): sin la variable, no se puede conectar. Ligado a la cuenta y
//    a la persona, caduca a los 10 min.
//  - PKCE (S256) con el verificador en una cookie httpOnly (SameSite=Lax, solo en la ruta de vuelta, 10 min) (M2).
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ADWORDS_SCOPE } from '@/lib/ads/client';

export const ADS_OAUTH_CALLBACK_PATH = '/api/ads/google/callback';
export const ADS_OAUTH_COOKIE = 'ads_oauth_pkce';
export const ADS_OAUTH_SCOPES = [ADWORDS_SCOPE, 'openid', 'email'];
const STATE_MAX_AGE_MS = 10 * 60_000;
const STATE_LABEL = 'ads-oauth-v1';

export class AdsOAuthError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = 'AdsOAuthError';
  }
}

/** Dirección base pública (BASE_URL) y si sirve para conectar: https público, o 127.0.0.1/localhost para probar. */
export function baseUrlStatus(raw = process.env.BASE_URL): { base: string; ok: boolean; local: boolean; reason: string | null } {
  const base = String(raw || 'http://127.0.0.1:3000').replace(/\/$/, '');
  try {
    const u = new URL(base);
    const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    if (local) return { base, ok: true, local: true, reason: 'Estás en el ordenador local (127.0.0.1): sirve para probar, pero Google solo acepta esta dirección si la añades tal cual en el cliente OAuth. Sin verificar.' };
    if (u.protocol !== 'https:') return { base, ok: false, local: false, reason: 'La dirección de la herramienta (BASE_URL) no es https: Google no acepta una vuelta sin cifrar en un servidor público.' };
    return { base, ok: true, local: false, reason: null };
  } catch {
    return { base, ok: false, local: false, reason: 'La dirección de la herramienta (BASE_URL) no es válida.' };
  }
}

export function adsRedirectUri(raw = process.env.BASE_URL): string {
  return `${baseUrlStatus(raw).base}${ADS_OAUTH_CALLBACK_PATH}`;
}

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new AdsOAuthError('sin-secreto');
  return s;
}

/** Estado firmado: cuenta + persona + hora + aleatorio. */
export function signAdsState(tenantId: string, userId: number, now = Date.now()): string {
  const payload = `${tenantId}.${userId}.${now}.${randomBytes(8).toString('hex')}`;
  const sig = createHmac('sha256', secret()).update(`${STATE_LABEL}:${payload}`).digest('base64url');
  return `${Buffer.from(payload).toString('base64url')}.${sig}`;
}

export function verifyAdsState(state: string, now = Date.now()): { tenantId: string; userId: number } | null {
  const [b64, sig] = String(state ?? '').split('.');
  if (!b64 || !sig) return null;
  const payload = Buffer.from(b64, 'base64url').toString();
  const expected = createHmac('sha256', secret()).update(`${STATE_LABEL}:${payload}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [tenantId, userId, ts] = payload.split('.');
  const age = now - Number(ts);
  if (!tenantId || !userId || !Number.isFinite(age) || age < 0 || age > STATE_MAX_AGE_MS) return null;
  return { tenantId, userId: Number(userId) };
}

/** PKCE: verificador aleatorio y su reto S256. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** Dirección del consentimiento de Google (el navegador va allí; la herramienta no la llama). */
export function adsAuthUrl(clientId: string, state: string, challenge: string, opts: { loginHint?: string | null; redirectUri?: string } = {}): string {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: opts.redirectUri ?? adsRedirectUri(),
    response_type: 'code',
    scope: ADS_OAUTH_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256'
  });
  if (opts.loginHint) q.set('login_hint', opts.loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Cookie del verificador PKCE (solo en la ruta de vuelta, httpOnly, 10 min). */
export function pkceCookie(verifier: string, secure: boolean): string {
  return `${ADS_OAUTH_COOKIE}=${verifier}; Path=${ADS_OAUTH_CALLBACK_PATH}; HttpOnly; SameSite=Lax; Max-Age=600${secure ? '; Secure' : ''}`;
}
export function clearPkceCookie(secure: boolean): string {
  return `${ADS_OAUTH_COOKIE}=; Path=${ADS_OAUTH_CALLBACK_PATH}; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}
export function readCookie(header: string | null, name: string): string | null {
  for (const part of String(header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=') || null;
  }
  return null;
}

/** ¿El permiso concedido incluye Google Ads? (la persona pudo desmarcar la casilla: M3). */
export function grantedAdwords(scopes: string[]): boolean {
  return scopes.includes(ADWORDS_SCOPE);
}

/**
 * Mensajes para la pantalla, sin jerga. La clave viaja en `?google=<código>` de la vuelta: nunca un texto libre de Google.
 */
export const OAUTH_MESSAGES: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: 'Conectado con Google. Ahora elige abajo las cuentas de los clientes y pulsa «Guardar conexión».' },
  'ok-cambio': { ok: true, text: 'Conectado con el correo nuevo. Revisa abajo las cuentas: las que el correo anterior veía y este no, dejan de descargarse.' },
  cancelado: { ok: false, text: 'Has cancelado en la pantalla de Google: no ha cambiado nada.' },
  access_denied: { ok: false, text: 'Google dice que no diste permiso (o que tu correo no puede usar esta app). Vuelve a pulsar «Conectar con Google» y acepta.' },
  redirect_uri_mismatch: { ok: false, text: 'Google no reconoce la dirección de vuelta: copia la «URI de redirección» de esta página y pégala tal cual en el cliente OAuth de Google Cloud.' },
  admin_policy_enforced: { ok: false, text: 'El administrador de Google Workspace bloquea esta app. En la consola de administración de Google: Seguridad → Acceso a datos y control de API → Aplicaciones de terceros → «Confiar» en el ID de cliente de esta app.' },
  org_internal: { ok: false, text: 'La app de Google Cloud es de tipo «Interno» y ese correo no es de la organización. Entra con un correo de la agencia o cambia el tipo a «Externo» (y publícala).' },
  invalid_client: { ok: false, text: 'Google no reconoce el cliente OAuth: revisa el ID de cliente y el secreto (Ajustes → Conexión).' },
  invalid_grant: { ok: false, text: 'El código de Google ha caducado o ya se usó: vuelve a pulsar «Conectar con Google».' },
  'sin-permiso-ads': { ok: false, text: 'No marcaste la casilla de Google Ads en la pantalla de Google: vuelve a conectar y déjala marcada (sin ella la herramienta no puede leer nada).' },
  'sin-token': { ok: false, text: 'Google no ha dado el permiso permanente (refresh token). Quita el acceso de la app en myaccount.google.com → Seguridad → Apps con acceso, y vuelve a conectar.' },
  'sin-correo': { ok: false, text: 'Google no ha dicho qué correo se conectó. Vuelve a conectar y acepta compartir el correo.' },
  'estado-no-valido': { ok: false, text: 'La conexión ha caducado (más de 10 minutos) o se abrió desde otra sesión. Vuelve a pulsar «Conectar con Google».' },
  'sin-pkce': { ok: false, text: 'Falta la comprobación de seguridad del navegador (cookie). Vuelve a pulsar «Conectar con Google» desde esta misma ventana.' },
  'falta-cliente': { ok: false, text: 'Antes de conectar, guarda el ID de cliente y el secreto del cliente OAuth de Google Ads (paso 1 de la guía).' },
  'sin-secreto': { ok: false, text: 'Falta la clave interna del servidor (AUTH_SECRET): la conexión no se puede firmar. Avisa a quien mantiene la herramienta.' },
  'base-url': { ok: false, text: 'La dirección pública de la herramienta no es https: Google no aceptará la vuelta. Avisa a quien mantiene la herramienta.' },
  red: { ok: false, text: 'No se pudo hablar con Google en este momento. Inténtalo en unos minutos.' },
  error: { ok: false, text: 'No se pudo completar la conexión. El detalle está en el registro de errores.' }
};

/** Código de la vuelta (`?google=`) para un error de Google o propio. Cualquier otro → «error». */
export function oauthErrorCode(raw: string | null | undefined): string {
  const c = String(raw ?? '').trim();
  return Object.hasOwn(OAUTH_MESSAGES, c) ? c : 'error';
}

/** ¿La petición viene de una página del propio panel? (Sec-Fetch-Site o, si falta, Origin igual a BASE_URL). */
export function sameOrigin(req: Request, base: string): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = req.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(base).origin;
  } catch {
    return false;
  }
}
