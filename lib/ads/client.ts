import 'server-only';

// Módulo Google Ads · cliente de la API. ÚNICO archivo que habla con googleads.googleapis.com y, para Ads, con
// oauth2.googleapis.com (barreras en tests/arquitectura-guardrails.test.ts). Lectura con `searchStream` (consultas GAQL) y
// `customers:listAccessibleCustomers`. Desde el 29 nov 2026 (paquete C) hay UNA vía de escritura acotada, `runMutate`, con
// lista blanca (write-rules.ts); desde el 30 nov además exige una PRUEBA de confirmación humana (ver «Escritura acotada»).
//
//  - Todo sale por un único envoltorio de `fetch` (`adsFetch`) con la lista exacta de destinos permitidos: searchStream,
//    listAccessibleCustomers (GET), mutate (solo con la prueba) y oauth2.googleapis.com (token y revocación). Cualquier
//    otra dirección se rechaza aquí mismo (I1 de la auditoría del 30 nov).
//  - Autenticación: (a) conexión «Conectar con Google» (OAuth: refresh token del correo conectado, guardado cifrado; el
//    token de acceso vive en memoria hasta 60 s antes de caducar y la función que lo pide NO se exporta), o (b) cuenta de
//    servicio (JWT RS256 firmado con node:crypto), que queda como alternativa en «Avanzado». Cabeceras: Authorization,
//    login-customer-id (la MCC por la que se entra a ESA cuenta, con rutas alternativas: I6) y developer-token si está.
//  - Cupo: cada consulta suma una operación al día del Pacífico en ads_api_usage, con su clase (lote 3A).
//  - Errores: `AdsApiError` con un mensaje en español y el código literal de Google (sin secretos).
//  - Modo simulado (credencial «SIM»): responde sim.ts y nunca sale a internet (también el «Conectar con Google» simulado).
import { createHash, createSign } from 'node:crypto';
import { pacificDay, retryDelayMs, type ServiceAccountKey } from '@/lib/ads/rules';
import { SimApiFailure, simAccessibleCustomers, simLoginDenied, simMutate, simPermissionDenied, simQuery, SIM_MCC, SIM_OAUTH_EMAIL } from '@/lib/ads/sim';
import { checkMutateOperations, opsHash, type MutateOperation } from '@/lib/ads/write-rules';
import type { AdsQuery, ApiRow } from '@/lib/ads/queries';
import { admitUsage, getUsage, markOAuthStatus, recordDeferred, recordUsageError, rememberLoginRoute } from '@/lib/ads/store';
import { classCap, KIND_CLASS, kindForQuery, rejectionMessage, type QuotaClass, type QuotaKind } from '@/lib/ads/quota';
import { claimPass, clearCut, currentCut, cutIsOpen, cutMessage, tripCut, type CutPass } from '@/lib/ads/quota-breaker';
import { consumeConfirmation } from '@/lib/ads/write-ticket';
import { checkTrialBatch, trialReceipt, exactTrialChecks } from '@/lib/ads/trial-channel';
import { fixtureReceipt } from '@/lib/ads/execution/trial-fixtures';
import { reportError } from '@/lib/core/errors';
import { telegramOutbound } from '@/lib/core/capabilities';

const API_HOST = 'https://googleads.googleapis.com';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const OAUTH_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
/** Permiso de Google Ads (no tiene versión de solo lectura: por eso las escrituras van con billete). */
export const ADWORDS_SCOPE = 'https://www.googleapis.com/auth/adwords';

// --- Conexión OAuth: los secretos viven en un WeakMap privado de este archivo ------------------------------------------
// Quien tiene la conexión solo ve el correo; el client secret y el refresh token no se pueden leer desde fuera.

class OAuthHandle {
  constructor(readonly email: string | null) {}
}
const OAUTH_SECRETS = new WeakMap<OAuthHandle, { clientId: string; clientSecret: string; refreshToken: string; sim: boolean }>();
export type AdsOAuthHandle = OAuthHandle;

/** Lo llama settings.ts al descifrar la conexión: devuelve un asa opaca (solo el correo es legible). */
export function oauthHandle(c: { clientId: string; clientSecret: string; refreshToken: string; email: string | null; sim?: boolean }): AdsOAuthHandle {
  const h = new OAuthHandle(c.email);
  OAUTH_SECRETS.set(h, { clientId: c.clientId, clientSecret: c.clientSecret, refreshToken: c.refreshToken, sim: Boolean(c.sim) });
  return h;
}

export type AdsConnection = {
  tenantId: string;
  /** 'oauth' = «Conectar con Google»; 'service_account' = clave JSON (Avanzado); 'sim' = modo simulado. */
  mode: 'service_account' | 'oauth' | 'sim';
  mccId: string;
  apiVersion: string;
  key: ServiceAccountKey | null;
  developerToken: string | null;
  dailyOpsBudget: number;
  /** Conexión OAuth (también en simulado si se «conectó» con el correo simulado). */
  oauth?: AdsOAuthHandle | null;
  /** Rutas de acceso por cuenta: [preferida, …alternativas] (login-customer-id). */
  loginRoutes?: Map<string, string[]>;
};

export type AdsErrorCode = 'auth' | 'auth_revocada' | 'permiso' | 'token_desarrollador' | 'proyecto' | 'cupo_dia' | 'cupo_propio' | 'ritmo' | 'consulta' | 'red' | 'bloqueada' | 'desconocido';

export class AdsApiError extends Error {
  constructor(
    public readonly code: AdsErrorCode,
    public readonly userMessage: string,
    public readonly googleCode: string | null = null,
    public readonly retryAfterMs: number | null = null
  ) {
    super(googleCode ? `${userMessage} [${googleCode}]` : userMessage);
    this.name = 'AdsApiError';
  }
  get retryable(): boolean {
    return this.code === 'ritmo' || this.code === 'red';
  }
}

// --- Envoltorio único de fetch (I1) ------------------------------------------------------------------------------------

const ALLOWED: { method: 'GET' | 'POST'; re: RegExp; kind: 'leer' | 'listar' | 'escribir' | 'oauth' }[] = [
  { method: 'POST', re: /^https:\/\/googleads\.googleapis\.com\/v\d{2}\/customers\/\d{10}\/googleAds:searchStream$/, kind: 'leer' },
  { method: 'GET', re: /^https:\/\/googleads\.googleapis\.com\/v\d{2}\/customers:listAccessibleCustomers$/, kind: 'listar' },
  { method: 'POST', re: /^https:\/\/googleads\.googleapis\.com\/v\d{2}\/customers\/\d{10}\/googleAds:mutate$/, kind: 'escribir' },
  { method: 'POST', re: /^https:\/\/oauth2\.googleapis\.com\/(token|revoke)$/, kind: 'oauth' }
];

/** Destinos permitidos (para las pruebas). */
export const ADS_ALLOWED_DESTINATIONS = ALLOWED.map((a) => `${a.method} ${a.re.source}`);

async function adsFetch(url: string, init: RequestInit & { method: 'GET' | 'POST' }, proof?: WriteProof): Promise<Response> {
  const rule = ALLOWED.find((a) => a.method === init.method && a.re.test(url));
  if (!rule) throw new AdsApiError('bloqueada', 'La herramienta no deja salir esta petición a Google (destino no permitido).');
  if (rule.kind === 'escribir' && !(proof instanceof WriteProof && PROOFS.has(proof))) throw new AdsApiError('bloqueada', 'Escritura bloqueada: falta la confirmación de una persona.');
  return fetch(url, init);
}

// --- Token de acceso ---------------------------------------------------------------------------------------------------

const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** JWT firmado para pedir el token (sin `sub`: no hay delegación de dominio). Exportado para las pruebas. */
export function signServiceAccountJwt(key: ServiceAccountKey, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: key.privateKeyId }));
  const claims = b64url(JSON.stringify({ iss: key.clientEmail, scope: ADWORDS_SCOPE, aud: key.tokenUri, iat: nowSec, exp: nowSec + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(key.privateKey))}`;
}

// Fable (30 nov): los tokens de acceso viven en un Map PRIVADO del módulo (antes en globalThis, legible desde cualquier
// parte del proceso). Lo mismo los avisos ya enviados hoy.
const TOKENS = new Map<string, { token: string; expiresAt: number }>();
const tokens = () => TOKENS;
const WARNED = new Map<string, string>();

/** Olvida el token guardado (al cambiar la clave o la conexión). */
export function forgetAdsToken(key?: ServiceAccountKey | null): void {
  if (key) tokens().delete(`${key.clientEmail}:${key.privateKeyId}`);
  else tokens().clear();
}

/** R3: el tiempo máximo de cada petición vale también cuando el trabajo pasa su propia señal (antes solo sin señal). */
export function requestSignal(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const own = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, own]) : own;
}

async function serviceAccountToken(key: ServiceAccountKey, signal?: AbortSignal): Promise<string> {
  const cacheKey = `${key.clientEmail}:${key.privateKeyId}`;
  const hit = tokens().get(cacheKey);
  if (hit && hit.expiresAt - 60_000 > Date.now()) return hit.token;
  let res: Response;
  try {
    res = await adsFetch(key.tokenUri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signServiceAccountJwt(key) }).toString(),
      signal: requestSignal(signal, 20_000)
    });
  } catch (e) {
    if (e instanceof AdsApiError) throw e;
    throw new AdsApiError('red', 'No se pudo contactar con Google para pedir el token de acceso.');
  }
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) {
    // Nunca se incluye la petición (lleva la firma): solo el código de error de Google.
    const code = body.error ? `oauth.${body.error}` : `http.${res.status}`;
    throw new AdsApiError('auth', 'Google no acepta la clave de la cuenta de servicio: puede estar revocada o borrada, o el reloj del servidor estar desajustado.', code);
  }
  tokens().set(cacheKey, { token: body.access_token, expiresAt: Date.now() + Math.max(60, Number(body.expires_in ?? 3600)) * 1000 });
  return body.access_token;
}

/** Token de acceso de la conexión OAuth (NO se exporta: I1). `invalid_grant` → la conexión queda «caducada» y se avisa. */
async function oauthAccessToken(conn: AdsConnection, signal?: AbortSignal): Promise<string> {
  const h = conn.oauth;
  const s = h ? OAUTH_SECRETS.get(h) : undefined;
  if (!h || !s) throw new AdsApiError('auth', 'Falta la conexión con Google (Ajustes de Google Ads → Conexión → «Conectar con Google»).');
  const cacheKey = `oauth:${conn.tenantId}:${createHash('sha256').update(s.refreshToken).digest('hex').slice(0, 16)}`;
  const hit = tokens().get(cacheKey);
  if (hit && hit.expiresAt - 60_000 > Date.now()) return hit.token;
  let res: Response;
  try {
    res = await adsFetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: s.clientId, client_secret: s.clientSecret, refresh_token: s.refreshToken }).toString(),
      signal: requestSignal(signal, 20_000)
    });
  } catch (e) {
    if (e instanceof AdsApiError) throw e;
    throw new AdsApiError('red', 'No se pudo contactar con Google para renovar el acceso.');
  }
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; scope?: string; error?: string };
  if (!res.ok || !body.access_token) {
    const code = body.error ? `oauth.${body.error}` : `http.${res.status}`;
    if (body.error === 'invalid_grant') {
      const msg = `Google ya no acepta la conexión de ${h.email ?? 'la cuenta conectada'}: se quitó el permiso o caducó (si la app de Google Cloud está en modo «Prueba», el permiso dura 7 días). Pulsa «Reconectar» en Ajustes de Google Ads → Conexión.`;
      await markOAuthStatus(conn.tenantId, 'caducada', msg).catch(() => undefined);
      await warnOnce(conn.tenantId, 'oauth-caducada', `<b>Google Ads · la conexión con Google ha caducado</b>\n${esc(msg)}\nMientras tanto no se descarga nada.`);
      throw new AdsApiError('auth_revocada', msg, code);
    }
    throw new AdsApiError('auth', 'Google no acepta la conexión (cliente OAuth o permiso). Revisa Ajustes de Google Ads → Conexión.', code);
  }
  if (body.scope && !body.scope.split(/\s+/).includes(ADWORDS_SCOPE)) throw new AdsApiError('auth', 'La conexión con Google no incluye el permiso de Google Ads: vuelve a conectar y marca la casilla de Google Ads.', 'oauth.scope');
  tokens().set(cacheKey, { token: body.access_token, expiresAt: Date.now() + Math.max(60, Number(body.expires_in ?? 3600)) * 1000 });
  return body.access_token;
}

async function authorization(conn: AdsConnection, writeKey: ServiceAccountKey | null, signal?: AbortSignal): Promise<string> {
  if (writeKey) return serviceAccountToken(writeKey, signal);
  if (conn.mode === 'oauth') return oauthAccessToken(conn, signal);
  if (!conn.key) throw new AdsApiError('auth', 'Falta la clave de la cuenta de servicio.');
  return serviceAccountToken(conn.key, signal);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Un aviso urgente al dueño como mucho una vez al día por motivo (nunca con datos simulados). */
async function warnOnce(tenantId: string, what: string, html: string): Promise<void> {
  const day = pacificDay(new Date());
  const seen = WARNED;
  if (seen.get(`${tenantId}:${what}`) === day) return;
  seen.set(`${tenantId}:${what}`, day);
  await telegramOutbound()?.notifyOwner(tenantId, `ads:${what}:${day}`.slice(0, 200), html).catch(() => undefined);
}

// --- Conexión OAuth: canje del código, correo y revocación ---------------------------------------------------------------

export type OAuthExchange = { refreshToken: string | null; email: string | null; emailVerified: boolean; scopes: string[]; error: string | null };

/** Lee el correo del id_token (llega directo del punto de token de Google por TLS: no hace falta comprobar la firma). */
export function emailFromIdToken(idToken: string | undefined): { email: string | null; verified: boolean } {
  try {
    const payload = JSON.parse(Buffer.from(String(idToken ?? '').split('.')[1] ?? '', 'base64url').toString()) as { email?: unknown; email_verified?: unknown };
    const email = typeof payload.email === 'string' && /^[^@\s]+@[^@\s]+$/.test(payload.email) ? payload.email.toLowerCase().slice(0, 255) : null;
    return { email, verified: payload.email_verified === true || payload.email_verified === 'true' };
  } catch {
    return { email: null, verified: false };
  }
}

/** Cambia el código de la vuelta por el refresh token (con PKCE). En simulado no sale a internet (código «sim»). */
export async function exchangeOAuthCode(cfg: { clientId: string; clientSecret: string; redirectUri: string; sim: boolean }, code: string, verifier: string): Promise<OAuthExchange> {
  if (cfg.sim) {
    if (code !== 'sim') return { refreshToken: null, email: null, emailVerified: false, scopes: [], error: 'invalid_grant' };
    return { refreshToken: 'sim-refresh-token', email: SIM_OAUTH_EMAIL, emailVerified: true, scopes: [ADWORDS_SCOPE, 'openid', 'https://www.googleapis.com/auth/userinfo.email'], error: null };
  }
  let res: Response;
  try {
    res = await adsFetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: 'authorization_code', code_verifier: verifier }).toString(),
      signal: AbortSignal.timeout(20_000)
    });
  } catch {
    return { refreshToken: null, email: null, emailVerified: false, scopes: [], error: 'red' };
  }
  const j = (await res.json().catch(() => ({}))) as { refresh_token?: string; id_token?: string; scope?: string; error?: string };
  const { email, verified } = emailFromIdToken(j.id_token);
  return { refreshToken: j.refresh_token ?? null, email, emailVerified: verified, scopes: String(j.scope ?? '').split(/\s+/).filter(Boolean), error: j.error ?? (res.ok ? null : `http.${res.status}`) };
}

/** Revoca un refresh token en Google (al desconectar o al cambiar de correo: I8). En simulado no sale. */
export async function revokeOAuthToken(token: string, sim: boolean): Promise<boolean> {
  if (sim || !token) return true;
  try {
    const res = await adsFetch(OAUTH_REVOKE_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }).toString(), signal: AbortSignal.timeout(20_000) });
    return res.ok;
  } catch {
    return false;
  }
}

// --- Errores de la API ------------------------------------------------------------------------------------------------

type GoogleErrorBody = { error?: { code?: number; message?: string; status?: string; details?: { errors?: { errorCode?: Record<string, string>; message?: string; details?: { quotaErrorDetails?: { retryDelay?: unknown } } }[] }[] } };

/** Traduce la respuesta de error de Google a un `AdsApiError` en español con el código literal. Exportado para pruebas. */
export function translateApiError(status: number, raw: unknown): AdsApiError {
  const body = (Array.isArray(raw) ? raw[0] : raw) as GoogleErrorBody | undefined;
  const err = body?.error;
  const first = err?.details?.flatMap((d) => d.errors ?? [])[0];
  const codeEntry = first?.errorCode ? Object.entries(first.errorCode)[0] : null;
  const googleCode = codeEntry ? `${codeEntry[0]}.${codeEntry[1]}` : err?.status ? `status.${err.status}` : `http.${status}`;
  const value = codeEntry?.[1] ?? err?.status ?? '';
  const literal = (first?.message ?? err?.message ?? '').replace(/\s+/g, ' ').slice(0, 300);
  const withLiteral = (msg: string) => (literal ? `${msg} Google dice: «${literal}».` : msg);
  const retry = retryDelayMs(first?.details?.quotaErrorDetails?.retryDelay);
  if (/^DEVELOPER_TOKEN/.test(value)) return new AdsApiError('token_desarrollador', withLiteral('Google no deja leer esta cuenta con el nivel de acceso actual: si el acceso a la API (del proyecto de Google Cloud o del token de desarrollador) sigue en el nivel de prueba, solo se pueden leer cuentas de prueba. Hay que pedir el acceso Explorer o Basic (o poner un token aprobado en las opciones avanzadas de la conexión).'), googleCode);
  if (value === 'USER_PERMISSION_DENIED') return new AdsApiError('permiso', withLiteral('La conexión no tiene acceso a esa cuenta por esa MCC: comprueba que el correo conectado (o la cuenta de servicio) sigue teniendo acceso.'), googleCode);
  if (value === 'RESOURCE_EXHAUSTED' && codeEntry?.[0] === 'quotaError') return new AdsApiError('cupo_dia', 'Se ha agotado el cupo diario de la API de Google Ads; la descarga sigue cuando se reinicie (medianoche del Pacífico).', googleCode, retryDelayMs(first?.details?.quotaErrorDetails?.retryDelay, 4 * 3_600_000));
  if (value === 'RESOURCE_TEMPORARILY_EXHAUSTED' || status === 429) return new AdsApiError('ritmo', 'Google pide ir más despacio; se reintenta solo.', googleCode, retry);
  if (codeEntry?.[0] === 'authenticationError' || status === 401) return new AdsApiError('auth', withLiteral('Google no acepta la credencial conectada.'), googleCode);
  // 5 dic 2026: no es un problema del proyecto ni de la conexión. Google reserva algunas cifras (p. ej. el informe de
  // subastas) a los desarrolladores que autoriza uno a uno. Revisor: el texto no afirma nada del resto de consultas.
  if (value === 'METRIC_ACCESS_DENIED') return new AdsApiError('consulta', withLiteral('Google no da estas cifras a nuestro token de desarrollador: las reserva a quien autoriza caso por caso. No es un fallo de la conexión.'), googleCode);
  if (codeEntry?.[0] === 'authorizationError' || status === 403) return new AdsApiError('proyecto', withLiteral('El proyecto de Google Cloud no tiene permiso para la API de Google Ads (actívala en el proyecto o espera a que Google apruebe el acceso).'), googleCode);
  if (codeEntry?.[0] === 'queryError' || codeEntry?.[0] === 'requestError' || status === 400) return new AdsApiError('consulta', withLiteral('Google no entiende una consulta (puede que un campo haya cambiado de nombre en esta versión de la API).'), googleCode);
  if (status >= 500) return new AdsApiError('red', 'Google Ads no responde ahora mismo; se reintenta solo.', googleCode);
  return new AdsApiError('desconocido', withLiteral('Google Ads devolvió un error.'), googleCode);
}

// --- Consulta ---------------------------------------------------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Lote 3A: clase de cupo y tipo de trabajo de una consulta. Por defecto el tipo sale de la clave de la consulta y la clase,
 * del tipo; `kindCap` es el tope propio del tipo en el día (el histórico antiguo).
 */
export type QuotaOpts = { cls?: QuotaClass; kind?: QuotaKind; kindCap?: number | null };
/**
 * `loginCustomerId`: entrar por esa cuenta (el descubrimiento OAuth pregunta a cada gestora por sí misma).
 * `person`: lectura previa a un cambio que está confirmando una persona; no la frena el cortacircuitos del cupo.
 */
export type QueryOpts = { signal?: AbortSignal; now?: Date; loginCustomerId?: string; person?: boolean } & QuotaOpts;

/**
 * Cortacircuitos del cupo de Google (lib/ads/quota-breaker.ts), antes de contar la operación: con el corte abierto no se llama.
 * Devuelve cómo pedir el pase una vez contada (si el corte venció, solo una consulta hace de sonda). El modo simulado no lo usa.
 */
async function quotaGate(conn: AdsConnection, person: boolean): Promise<() => Promise<CutPass>> {
  if (conn.mode === 'sim') return async () => ({ until: null });
  const cut = await currentCut(conn.tenantId);
  if (person) return async () => ({ until: cut?.until ?? null });
  if (cut && cutIsOpen(cut)) throw new AdsApiError('cupo_dia', cutMessage(cut));
  return async () => {
    const pass = await claimPass(conn.tenantId, cut).catch(() => ({ until: null }));
    if (!pass) throw new AdsApiError('cupo_dia', cutMessage((await currentCut(conn.tenantId)) ?? cut!));
    return pass;
  };
}

/** Lo que ha dicho Google cierra o abre el corte. `error` null: respondió bien. Nunca tumba la consulta. */
async function settleQuota(conn: AdsConnection, pass: CutPass, error: AdsApiError | null): Promise<void> {
  if (conn.mode === 'sim') return;
  try {
    if (error?.code === 'cupo_dia') await tripCut(conn.tenantId, pass, error.retryAfterMs);
    // «Consulta mal formada» o «sin permiso» también prueban que hay cupo; un fallo de red no prueba nada.
    else if (!error || error.code === 'consulta' || error.code === 'permiso') await clearCut(conn.tenantId, pass);
  } catch (e) {
    console.error('[ads] cortacircuitos del cupo:', e instanceof Error ? e.message : e);
  }
}

/** Rutas de acceso (login-customer-id) a una cuenta, por orden: las guardadas, o la MCC (y la propia cuenta con OAuth). */
export function loginRoutesFor(conn: AdsConnection, customerId: string): string[] {
  const saved = conn.loginRoutes?.get(customerId);
  if (saved?.length) return saved;
  if (conn.mode === 'oauth') return [...new Set([conn.mccId, customerId].filter((x) => /^\d{10}$/.test(x)))];
  return [conn.mccId];
}

/** Una consulta GAQL a una cuenta (todas las filas). Cuenta una operación del cupo por intento, solo si cabe en su clase. */
export async function runQuery(conn: AdsConnection, customerId: string, query: AdsQuery, opts: QueryOpts = {}): Promise<ApiRow[]> {
  if (!/^\d{10}$/.test(customerId)) throw new AdsApiError('consulta', 'El id de la cuenta de Google Ads no es válido (10 dígitos).');
  if (opts.loginCustomerId !== undefined && !/^\d{10}$/.test(opts.loginCustomerId)) throw new AdsApiError('consulta', 'La MCC de acceso no es válida (10 dígitos).');
  const day = pacificDay(opts.now ?? new Date());
  const kind = opts.kind ?? kindForQuery(query.key);
  const cls = opts.cls ?? KIND_CLASS[kind];
  const kindCap = opts.kindCap ?? null;
  const routes = opts.loginCustomerId ? [opts.loginCustomerId] : loginRoutesFor(conn, customerId);
  const admit = async (): Promise<CutPass> => {
    const claim = await quotaGate(conn, opts.person === true).catch(async (e) => {
      await recordDeferred(conn.tenantId, day, kind).catch(() => undefined);
      throw e;
    });
    const used = await admitUsage(conn.tenantId, day, { cls, kind, cap: classCap(conn.dailyOpsBudget, cls), kindCap });
    if (used !== null) return claim();
    await recordDeferred(conn.tenantId, day, kind).catch(() => undefined);
    // ¿Lo frenó el tope del tipo o el techo de la clase? (solo se mira al rechazar, que es raro).
    const byKindCap = kindCap !== null && ((await getUsage(conn.tenantId, day).catch(() => null))?.byKind[cls]?.[kind] ?? 0) >= kindCap;
    throw new AdsApiError('cupo_propio', rejectionMessage(conn.dailyOpsBudget, cls, byKindCap ? { kind, cap: kindCap! } : null));
  };
  const callOnce = async (login: string): Promise<ApiRow[]> => {
    if (conn.mode === 'sim') {
      try {
        if (simLoginDenied(login)) throw simPermissionDenied();
        return simQuery(customerId, query, opts.now ?? new Date());
      } catch (e) {
        // Mejora D2: el simulador responde también errores con la forma de Google (campo no reconocido, sin permiso).
        if (e instanceof SimApiFailure) throw translateApiError(e.status, e.body);
        throw e;
      }
    }
    return callApi(conn, customerId, query, login, opts.signal);
  };
  // I6: si Google dice «sin permiso» por esa MCC, se prueba la ruta siguiente y se recuerda la que funcionó.
  const throughRoutes = async (): Promise<ApiRow[]> => {
    for (let i = 0; ; i++) {
      const pass = await admit();
      try {
        const rows = await callOnce(routes[i]);
        await settleQuota(conn, pass, null);
        if (i > 0 && !opts.loginCustomerId) {
          conn.loginRoutes?.set(customerId, [routes[i], ...routes.filter((r) => r !== routes[i])]);
          await rememberLoginRoute(conn.tenantId, customerId, routes[i], routes).catch(() => undefined);
        }
        return rows;
      } catch (e) {
        const err = e instanceof AdsApiError ? e : new AdsApiError('red', 'Fallo de red al hablar con Google Ads.');
        await settleQuota(conn, pass, err);
        await recordUsageError(conn.tenantId, day, err.message).catch(() => undefined);
        if (err.code === 'permiso' && i < routes.length - 1) continue;
        throw err;
      }
    }
  };
  for (let attempt = 1; ; attempt++) {
    try {
      return await throughRoutes();
    } catch (e) {
      const err = e instanceof AdsApiError ? e : new AdsApiError('red', 'Fallo de red al hablar con Google Ads.');
      if (!err.retryable || attempt >= 3 || opts.signal?.aborted) throw err;
      await sleep(err.retryAfterMs ?? Math.min(30_000, 2000 * 2 ** (attempt - 1)));
    }
  }
}

/**
 * Mejora D2: ¿Google rechazó la consulta por un nombre de campo que no existe en esta versión? [Códigos sin verificar en
 * v26: `queryError.UNRECOGNIZED_FIELD` es el documentado; se aceptan también los parecidos.] Exportado para pruebas.
 */
export function isUnrecognizedFieldError(e: unknown): boolean {
  return e instanceof AdsApiError && e.code === 'consulta' && /UNRECOGNIZED_FIELD|BAD_FIELD_NAME|INVALID_FIELD_NAME|UNRECOGNIZED_RESOURCE/.test(e.googleCode ?? '');
}

/**
 * Mejora D2: la misma consulta en varias variantes de nombre de campo (p. ej. `start_date` frente a `start_date_time`).
 * Prueba en orden y pasa a la siguiente SOLO si Google dice «campo no reconocido»; cualquier otro error sale tal cual.
 * Cada intento cuenta en el cupo como una consulta normal. Devuelve las filas y el índice de la variante que pasó.
 */
export async function runQueryVariants(conn: AdsConnection, customerId: string, variants: AdsQuery[], opts: QueryOpts = {}): Promise<{ rows: ApiRow[]; variant: number }> {
  if (!variants.length) throw new AdsApiError('consulta', 'No hay ninguna variante de la consulta.');
  let last: unknown = null;
  for (let i = 0; i < variants.length; i++) {
    try {
      return { rows: await runQuery(conn, customerId, variants[i], opts), variant: i };
    } catch (e) {
      if (!isUnrecognizedFieldError(e)) throw e;
      last = e;
    }
  }
  throw last;
}

function apiHeaders(token: string, conn: AdsConnection, login: string | null): Record<string, string> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  if (login) headers['login-customer-id'] = login;
  if (conn.developerToken) headers['developer-token'] = conn.developerToken;
  return headers;
}

async function callApi(conn: AdsConnection, customerId: string, query: AdsQuery, login: string, signal?: AbortSignal): Promise<ApiRow[]> {
  const token = await authorization(conn, null, signal);
  let res: Response;
  try {
    res = await adsFetch(`${API_HOST}/${conn.apiVersion}/customers/${customerId}/googleAds:searchStream`, {
      method: 'POST',
      headers: apiHeaders(token, conn, login),
      body: JSON.stringify({ query: query.gaql }),
      signal: requestSignal(signal, 120_000)
    });
  } catch (e) {
    if (e instanceof AdsApiError) throw e;
    throw new AdsApiError('red', 'No se pudo contactar con la API de Google Ads.');
  }
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    if (res.status === 401) forgetAdsToken(conn.key);
    throw translateApiError(res.status, body);
  }
  // searchStream devuelve una lista de lotes, cada uno con sus `results`.
  const batches = Array.isArray(body) ? body : body ? [body] : [];
  const rows: ApiRow[] = [];
  for (const b of batches as { results?: ApiRow[]; error?: unknown }[]) {
    if (b?.error) throw translateApiError(res.status, b);
    for (const r of b?.results ?? []) rows.push(r);
  }
  return rows;
}

/**
 * Cuentas a las que la conexión tiene acceso DIRECTO (`customers:listAccessibleCustomers`, GET, sin login-customer-id).
 * Una operación de la clase «descubrir». En simulado responde sim.ts.
 */
export async function listAccessibleCustomers(conn: AdsConnection, opts: { signal?: AbortSignal; now?: Date } = {}): Promise<string[]> {
  const day = pacificDay(opts.now ?? new Date());
  const claim = await quotaGate(conn, false);
  const used = await admitUsage(conn.tenantId, day, { cls: KIND_CLASS.descubrir, kind: 'descubrir', cap: classCap(conn.dailyOpsBudget, KIND_CLASS.descubrir), kindCap: null });
  if (used === null) throw new AdsApiError('cupo_propio', rejectionMessage(conn.dailyOpsBudget, KIND_CLASS.descubrir, null));
  if (conn.mode === 'sim') return simAccessibleCustomers();
  const pass = await claim();
  const token = await authorization(conn, null, opts.signal);
  let res: Response;
  try {
    res = await adsFetch(`${API_HOST}/${conn.apiVersion}/customers:listAccessibleCustomers`, { method: 'GET', headers: apiHeaders(token, conn, null), signal: requestSignal(opts.signal, 60_000) });
  } catch (e) {
    if (e instanceof AdsApiError) throw e;
    throw new AdsApiError('red', 'No se pudo contactar con la API de Google Ads.');
  }
  const body = (await res.json().catch(() => null)) as { resourceNames?: string[] } | null;
  if (!res.ok) {
    const err = translateApiError(res.status, body);
    await settleQuota(conn, pass, err);
    await recordUsageError(conn.tenantId, day, err.message).catch(() => undefined);
    throw err;
  }
  await settleQuota(conn, pass, null);
  return [...new Set((body?.resourceNames ?? []).map((r) => String(r).split('/').pop() ?? '').filter((x) => /^\d{10}$/.test(x)))];
}

/** La MCC simulada (para la pantalla de ajustes cuando la credencial es «SIM»). */
export const SIMULATED_MCC = SIM_MCC;

// --- Escritura acotada (paquete C; desde el 30 nov 2026, SOLO con confirmación humana) -----------------------------------
// La ÚNICA vía de escritura: UNA petición `googleAds:mutate` (todo o nada) con la lista blanca `checkMutateOperations` y,
// además, una PRUEBA de confirmación: un objeto que solo fabrica `consumeWriteTicket` (clase privada de este archivo,
// registrada en un WeakSet) tras gastar con un UPDATE atómico el billete que una persona creó en el panel al «Aplicar» y
// confirmó al «Confirmar». La prueba solo vale para esa cuenta y esas operaciones exactas (huella sha256) y para UNA
// escritura real. Un booleano, un objeto copiado o una prueba de otra cuenta no valen: se bloquea, se apunta en el
// registro de errores y se avisa a Enric por Telegram. La IA, el bot, el planificador y los avisos no pueden crear
// billetes (barrera estática). En modo simulado se exige igual (y nunca sale a internet).

class WriteProof {
  // Fable (30 nov): estado en campos #privados (no se pueden poner a mano desde fuera de la clase).
  #used = false;
  #validated = false;
  get used(): boolean {
    return this.#used;
  }
  get validated(): boolean {
    return this.#validated;
  }
  markValidated(): void {
    this.#validated = true;
  }
  markUsed(): void {
    this.#used = true;
  }
  constructor(
    readonly tenantId: string,
    readonly ticketId: string,
    readonly customerId: string,
    readonly hash: string,
    readonly userId: number
  ) {}
}
const PPC = new WeakMap<WriteProof,NonNullable<Parameters<typeof checkMutateOperations>[3]>>();
const PPC_VALIDATED = new WeakSet<WriteProof>();
const PROOFS = new WeakSet<WriteProof>();
const TRIALS = new WeakMap<WriteProof, unknown>();
const TRIAL_CREATE = new WeakSet<WriteProof>();
const FIXTURES = new WeakMap<WriteProof,'crear_prueba'|'retirar_prueba'>();
const TRIAL_VALIDATED = new WeakSet<WriteProof>();
export type AdsWriteProof = WriteProof;

async function blockedWrite(conn: AdsConnection, customerId: string, why: string): Promise<never> {
  reportError({ source: 'ads', area: 'escritura', tenantId: conn.tenantId, message: `Google Ads: intento de escritura BLOQUEADO en ${customerId} (${why})`, severity: 'critico' });
  if (conn.mode !== 'sim') await warnOnce(conn.tenantId, `escritura-bloqueada:${customerId}`, `<b>Google Ads · intento de escritura bloqueado</b>\nCuenta ${esc(customerId)}: ${esc(why)}. No se ha cambiado nada. Mira el registro de errores.`);
  throw new AdsApiError('bloqueada', `Escritura bloqueada: ${why}. No se ha cambiado nada en Google Ads.`);
}

/**
 * Gasta el billete (UNA vez, antes y fuera de los reintentos) y devuelve la prueba para `runMutate`. Solo vale si existe,
 * es de esta cuenta, de estas operaciones exactas, no ha caducado y no se ha usado.
 */
export async function consumeWriteTicket(conn: AdsConnection, ticketId: string, customerId: string, operations: MutateOperation[], inventory?:import('@/lib/ads/ppc-types').PpcInventory): Promise<AdsWriteProof> {
  const hash = opsHash(operations);
  const r = await consumeConfirmation(conn.tenantId, String(ticketId ?? ''), customerId, hash);
  if (!r) return blockedWrite(conn, customerId, 'no hay una confirmación válida de una persona para exactamente estos cambios (no existe, caducó, ya se usó o es para otros cambios)');
  const p = new WriteProof(conn.tenantId, String(ticketId), customerId, hash, r.userId);
  if(r.kind==='ppc'){
    if(!inventory||opsHash(inventory)!==r.context.inventoryHash||typeof r.context.resolved!=='string')
      throw new AdsApiError('bloqueada','Inventario de optimización distinto del confirmado.');
    PPC.set(p,structuredClone({inventory,input:r.context.input,resolved:r.context.resolved}));
  }
  PROOFS.add(p);
  if (r.kind === 'laboratorio'||r.kind==='alta_lab') TRIALS.set(p, r.context);
  if (r.kind==='alta_lab') TRIAL_CREATE.add(p);
  if(r.kind==='crear_prueba'||r.kind==='retirar_prueba'){
    TRIALS.set(p,r.context);
    FIXTURES.set(p,r.kind);
  }
  return p;
}

export type MutateResult = { results: { resourceName: string }[]; simulated: boolean };

export async function runMutate(
  conn: AdsConnection,
  writeKey: ServiceAccountKey | null,
  customerId: string,
  operations: MutateOperation[],
  proof: AdsWriteProof,
  opts: { validateOnly: boolean; signal?: AbortSignal; now?: Date; countUsage: (n: number) => Promise<number>; budget: number }
): Promise<MutateResult> {
  // Congelar la petición por valor antes de cualquier espera de cuota o de red.
  operations = structuredClone(operations);
  const validateOnly = opts.validateOnly;
  // El ensayo sobre anuncios originales nunca puede pasar al envío real.
  const ppc=PPC.get(proof);
  if(ppc && (typeof validateOnly!=='boolean'||(!validateOnly&&!PPC_VALIDATED.has(proof))))
    throw new AdsApiError('bloqueada','Primero valida el cambio en Google Ads.');
  if (!ppc && Array.isArray(operations) && operations.some(op => op && Object.hasOwn(op, 'adGroupAdOperation')) &&
      (validateOnly !== true || !TRIALS.has(proof) || TRIAL_CREATE.has(proof) || FIXTURES.has(proof)))
    throw new AdsApiError('bloqueada', 'Los anuncios solo admiten la validación del ensayo confirmado.');
  const fixture = FIXTURES.get(proof);
  const refused = checkMutateOperations(customerId, operations, fixture, ppc);
  if (refused) throw new AdsApiError('consulta', `Escritura no permitida por la herramienta: ${refused}.`);
  if (!(proof instanceof WriteProof) || !PROOFS.has(proof)) return blockedWrite(conn, customerId, 'sin la prueba de confirmación de una persona');
  if (proof.tenantId !== conn.tenantId || proof.customerId !== customerId) return blockedWrite(conn, customerId, 'la confirmación es de otra cuenta');
  if (proof.hash !== opsHash(operations)) return blockedWrite(conn, customerId, 'los cambios no son los que la persona confirmó');
  if (proof.used) return blockedWrite(conn, customerId, 'la confirmación ya se usó');
  const lab = TRIALS.has(proof);
  if (!lab && process.env.ADS_TRIAL_TENANT && process.env.ADS_TRIAL_TENANT===conn.tenantId)
    return blockedWrite(conn,customerId,'el laboratorio no admite escrituras sobre campañas originales');
  const checks=!ppc&&exactTrialChecks(customerId,operations);
  if (lab !== (checks||Boolean(fixture)||(!ppc&&Boolean(operations[0].campaignBudgetOperation))) ||
      (checks&&(validateOnly!==true||TRIAL_CREATE.has(proof))))
    return blockedWrite(conn, customerId, 'tipo de confirmación incorrecto');
  if (lab) {
    const reason = checkTrialBatch(customerId, operations, {
      trial:process.env.ADS_TRIAL_CUSTOMER, analysis:process.env.ADS_ANALYSIS_CUSTOMER
    }, TRIALS.get(proof), Date.now());
    const create=(TRIAL_CREATE.has(proof)||Boolean(fixture)) && TRIAL_VALIDATED.has(proof) && validateOnly===false;
    if (reason || (validateOnly!==true&&!create) || process.env.ADS_TRIAL_TENANT !== conn.tenantId ||
        process.env.BASE_URL !== 'http://127.0.0.1:3217') return blockedWrite(conn,customerId,reason ?? 'solo validación local');
  }
  if (validateOnly) {
    if (proof.validated) return blockedWrite(conn, customerId, 'la validación ya se hizo con esta confirmación');
    proof.markValidated();
  } else proof.markUsed(); // gastada ANTES del bucle de reintentos: nunca sirve para una segunda escritura
  if (conn.mode === 'service_account' && !writeKey) throw new AdsApiError('auth', 'Falta la clave de la cuenta de servicio de escritura (Ajustes de Google Ads → Escrituras → Avanzado).');
  const day = pacificDay(opts.now ?? new Date());
  for (let attempt = 1; ; attempt++) {
    // Cada operación cuenta en el cupo (la de validación también). `budget` lo pone quien llama.
    const used = await opts.countUsage(operations.length);
    if (used > opts.budget) throw new AdsApiError('cupo_propio', `Se ha llegado al tope propio de ${opts.budget} operaciones al día: la escritura no se ha hecho.`);
    // El cortacircuitos no frena lo que ha confirmado una persona: solo se apunta con qué corte salió.
    const pass: CutPass = { until: conn.mode === 'sim' ? null : ((await currentCut(conn.tenantId))?.until ?? null) };
    try {
      const results=conn.mode==='sim' ? (lab ? [] : simMutate(customerId,operations,validateOnly))
        : await callMutate(conn,writeKey,customerId,operations,validateOnly,proof,opts.signal);
      await settleQuota(conn, pass, null);
      if(ppc&&validateOnly) PPC_VALIDATED.add(proof);
      if(lab&&validateOnly) TRIAL_VALIDATED.add(proof);
      return {results,simulated:conn.mode==='sim'};
    } catch (e) {
      const err = e instanceof AdsApiError ? e : new AdsApiError('red', 'Fallo de red al hablar con Google Ads.');
      if (err.code === 'cupo_dia') await settleQuota(conn, pass, err);
      await recordUsageError(conn.tenantId, day, err.message).catch(() => undefined);
      const safeRetry = err.code === 'ritmo' || (validateOnly && err.code === 'red');
      if (lab || ppc || !safeRetry || attempt >= 3 || opts.signal?.aborted) throw err;
      await sleep(err.retryAfterMs ?? Math.min(30_000, 2000 * 2 ** (attempt - 1)));
    }
  }
}

async function callMutate(conn: AdsConnection, writeKey: ServiceAccountKey | null, customerId: string, mutateOperations: MutateOperation[], validateOnly: boolean, proof: WriteProof, signal?: AbortSignal): Promise<{ resourceName: string }[]> {
  const token = await authorization(conn, conn.mode === 'oauth' ? null : writeKey, signal);
  // El cupo y la renovación OAuth también consumen tiempo de la confirmación.
  if(TRIALS.has(proof) && checkTrialBatch(customerId,mutateOperations,{
    trial:process.env.ADS_TRIAL_CUSTOMER,analysis:process.env.ADS_ANALYSIS_CUSTOMER
  },TRIALS.get(proof),Date.now()))throw new AdsApiError('bloqueada','La comprobación de laboratorio ha caducado.');
  let res: Response;
  try {
    res = await adsFetch(
      `${API_HOST}/${conn.apiVersion}/customers/${customerId}/googleAds:mutate`,
      { method: 'POST', headers: apiHeaders(token, conn, loginRoutesFor(conn, customerId)[0] ?? null), body: JSON.stringify({ mutateOperations, partialFailure: false, validateOnly }), signal: requestSignal(signal, 60_000) },
      proof
    );
  } catch (e) {
    if (e instanceof AdsApiError) throw e;
    throw new AdsApiError('red', 'No se pudo contactar con la API de Google Ads para escribir.');
  }
  const body = (await res.json().catch(() => null)) as { mutateOperationResponses?: Record<string, { resourceName?: string } | undefined>[] } | null;
  if (!res.ok) {
    if (res.status === 401 && writeKey) forgetAdsToken(writeKey);
    throw translateApiError(res.status, body);
  }
  if(PPC.has(proof)&&(!body||typeof body!=='object'||Array.isArray(body)||'partialFailureError' in body||
    (!validateOnly&&(!Array.isArray(body.mutateOperationResponses)||body.mutateOperationResponses.length!==mutateOperations.length))))
    throw new AdsApiError('red','Respuesta de optimización incompleta.');
  if(TRIALS.has(proof)){
    if(FIXTURES.has(proof)&&!validateOnly){
      const {copy}=TRIALS.get(proof) as {copy:{campaign:string;group:string;fixture:{names:string[]}}};
      const names=fixtureReceipt(customerId,copy.campaign,copy.group,body);
      if(!names||(FIXTURES.get(proof)==='retirar_prueba'&&opsHash(names)!==opsHash(copy.fixture.names)))
        throw new AdsApiError('red','Recibo del ensayo no verificable.');
      return names.map(resourceName=>({resourceName}));
    }
    if(!body || typeof body!=='object'||Array.isArray(body)||'partialFailureError' in body||
       (!validateOnly&&!trialReceipt(customerId,body))) throw new AdsApiError('red','Respuesta de laboratorio no verificable.');
  }
  return parseMutateResponse(body);
}

/** Una respuesta por operación, en el mismo orden: `{ sharedSetResult: { resourceName } }`, etc. Exportado para pruebas. */
export function parseMutateResponse(body: { mutateOperationResponses?: Record<string, { resourceName?: string } | undefined>[] } | null): { resourceName: string }[] {
  return (body?.mutateOperationResponses ?? []).map((r) => {
    const first = Object.values(r ?? {}).find((v) => v && typeof v === 'object');
    return { resourceName: String(first?.resourceName ?? '') };
  });
}
