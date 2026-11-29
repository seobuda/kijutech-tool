import 'server-only';

// Módulo Google Ads · cliente de la API. ÚNICO archivo que habla con googleads.googleapis.com (barrera en
// tests/arquitectura-guardrails.test.ts). Lectura con `searchStream` (consultas GAQL). Desde el 29 nov 2026 (paquete C,
// aprobado por Enric) hay UNA vía de escritura acotada, `runMutate`, con lista blanca (write-rules.ts) y su propia
// credencial: ver el bloque «Escritura acotada» al final.
//
//  - Autenticación con cuenta de servicio: JWT RS256 firmado con node:crypto (sin dependencias), cambiado por un token de
//    acceso que se guarda en memoria hasta 60 s antes de caducar. Cabeceras: Authorization, login-customer-id (la MCC) y
//    developer-token si está guardado (diseño §1).
//  - Cupo: cada consulta suma una operación al día del Pacífico en ads_api_usage. Lote 3A (R1, R8): cada consulta lleva
//    una clase (vigilancia 100 %, diaria 85 %, fondo 60 % del tope propio, lib/ads/quota.ts) y solo sale si cabe en el
//    techo de su clase; un rechazo no cuenta. R3: cada petición tiene su propio tiempo máximo aunque el trabajo pase su señal.
//  - Errores: `AdsApiError` con un mensaje en español y el código literal de Google (sin secretos). RESOURCE_EXHAUSTED
//    (cupo del día) no se reintenta; RESOURCE_TEMPORARILY_EXHAUSTED, 429 y 5xx sí, con la espera que trae el error.
//  - Modo simulado (credencial «SIM»): responde sim.ts y nunca sale a internet.
import { createSign } from 'node:crypto';
import { pacificDay, retryDelayMs, type ServiceAccountKey } from '@/lib/ads/rules';
import { SimApiFailure, simMutate, simQuery, SIM_MCC } from '@/lib/ads/sim';
import { checkMutateOperations, type MutateOperation } from '@/lib/ads/write-rules';
import type { AdsQuery, ApiRow } from '@/lib/ads/queries';
import { admitUsage, getUsage, recordDeferred, recordUsageError } from '@/lib/ads/store';
import { classCap, KIND_CLASS, kindForQuery, rejectionMessage, type QuotaClass, type QuotaKind } from '@/lib/ads/quota';

const API_HOST = 'https://googleads.googleapis.com';
const SCOPE = 'https://www.googleapis.com/auth/adwords';

export type AdsConnection = {
  tenantId: string;
  mode: 'service_account' | 'sim';
  mccId: string;
  apiVersion: string;
  key: ServiceAccountKey | null;
  developerToken: string | null;
  dailyOpsBudget: number;
};

export type AdsErrorCode = 'auth' | 'permiso' | 'token_desarrollador' | 'proyecto' | 'cupo_dia' | 'cupo_propio' | 'ritmo' | 'consulta' | 'red' | 'desconocido';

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

// --- Token de la cuenta de servicio ---------------------------------------------------------------------------------

const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** JWT firmado para pedir el token (sin `sub`: no hay delegación de dominio). Exportado para las pruebas. */
export function signServiceAccountJwt(key: ServiceAccountKey, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: key.privateKeyId }));
  const claims = b64url(JSON.stringify({ iss: key.clientEmail, scope: SCOPE, aud: key.tokenUri, iat: nowSec, exp: nowSec + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(key.privateKey))}`;
}

const G = globalThis as unknown as { __kijuAdsTokens?: Map<string, { token: string; expiresAt: number }> };
const tokens = () => (G.__kijuAdsTokens ??= new Map());

/** Olvida el token guardado (al cambiar la clave). */
export function forgetAdsToken(key?: ServiceAccountKey | null): void {
  if (key) tokens().delete(`${key.clientEmail}:${key.privateKeyId}`);
  else tokens().clear();
}

/** R3: el tiempo máximo de cada petición vale también cuando el trabajo pasa su propia señal (antes solo sin señal). */
export function requestSignal(signal: AbortSignal | undefined, ms: number): AbortSignal {
  const own = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, own]) : own;
}

async function accessToken(key: ServiceAccountKey, signal?: AbortSignal): Promise<string> {
  const cacheKey = `${key.clientEmail}:${key.privateKeyId}`;
  const hit = tokens().get(cacheKey);
  if (hit && hit.expiresAt - 60_000 > Date.now()) return hit.token;
  let res: Response;
  try {
    res = await fetch(key.tokenUri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signServiceAccountJwt(key) }).toString(),
      signal: requestSignal(signal, 20_000)
    });
  } catch {
    throw new AdsApiError('red', 'No se pudo contactar con Google para pedir el token de acceso.');
  }
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) {
    // Nunca se incluye la petición (lleva la firma): solo el código de error de Google.
    const code = body.error ? `oauth.${body.error}` : `http.${res.status}`;
    throw new AdsApiError('auth', 'Google no acepta la clave de la cuenta de servicio: puede estar revocada o borrada, o el reloj del servidor estar desajustado.', code);
  }
  tokens().set(cacheKey, { token: body.access_token, expiresAt: Date.now() + Math.max(60, Number(body.expires_in ?? 3600)) * 1000 });
  return body.access_token;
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
  if (/^DEVELOPER_TOKEN/.test(value)) return new AdsApiError('token_desarrollador', withLiteral('Google pide un token de desarrollador válido (Ajustes de Google Ads → token de desarrollador).'), googleCode);
  if (value === 'USER_PERMISSION_DENIED') return new AdsApiError('permiso', withLiteral('La cuenta de servicio no tiene acceso a esa cuenta: comprueba que está añadida a la MCC y que el id de la MCC es el correcto.'), googleCode);
  if (value === 'RESOURCE_EXHAUSTED' && codeEntry?.[0] === 'quotaError') return new AdsApiError('cupo_dia', 'Se ha agotado el cupo diario de la API de Google Ads; la descarga sigue cuando se reinicie (medianoche del Pacífico).', googleCode);
  if (value === 'RESOURCE_TEMPORARILY_EXHAUSTED' || status === 429) return new AdsApiError('ritmo', 'Google pide ir más despacio; se reintenta solo.', googleCode, retry);
  if (codeEntry?.[0] === 'authenticationError' || status === 401) return new AdsApiError('auth', withLiteral('Google no acepta la credencial de la cuenta de servicio.'), googleCode);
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
export type QueryOpts = { signal?: AbortSignal; now?: Date } & QuotaOpts;

/** Una consulta GAQL a una cuenta (todas las filas). Cuenta una operación del cupo por intento, solo si cabe en su clase. */
export async function runQuery(conn: AdsConnection, customerId: string, query: AdsQuery, opts: QueryOpts = {}): Promise<ApiRow[]> {
  if (!/^\d{10}$/.test(customerId)) throw new AdsApiError('consulta', 'El id de la cuenta de Google Ads no es válido (10 dígitos).');
  const day = pacificDay(opts.now ?? new Date());
  const kind = opts.kind ?? kindForQuery(query.key);
  const cls = opts.cls ?? KIND_CLASS[kind];
  const kindCap = opts.kindCap ?? null;
  for (let attempt = 1; ; attempt++) {
    const used = await admitUsage(conn.tenantId, day, { cls, kind, cap: classCap(conn.dailyOpsBudget, cls), kindCap });
    if (used === null) {
      await recordDeferred(conn.tenantId, day, kind).catch(() => undefined);
      // ¿Lo frenó el tope del tipo o el techo de la clase? (solo se mira al rechazar, que es raro).
      const byKindCap = kindCap !== null && ((await getUsage(conn.tenantId, day).catch(() => null))?.byKind[cls]?.[kind] ?? 0) >= kindCap;
      throw new AdsApiError('cupo_propio', rejectionMessage(conn.dailyOpsBudget, cls, byKindCap ? { kind, cap: kindCap! } : null));
    }
    try {
      if (conn.mode === 'sim') {
        try {
          return simQuery(customerId, query, opts.now ?? new Date());
        } catch (e) {
          // Mejora D2: el simulador responde también errores con la forma de Google (campo no reconocido).
          if (e instanceof SimApiFailure) throw translateApiError(e.status, e.body);
          throw e;
        }
      }
      return await callApi(conn, customerId, query, opts.signal);
    } catch (e) {
      const err = e instanceof AdsApiError ? e : new AdsApiError('red', 'Fallo de red al hablar con Google Ads.');
      await recordUsageError(conn.tenantId, day, err.message).catch(() => undefined);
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

async function callApi(conn: AdsConnection, customerId: string, query: AdsQuery, signal?: AbortSignal): Promise<ApiRow[]> {
  if (!conn.key) throw new AdsApiError('auth', 'Falta la clave de la cuenta de servicio.');
  const token = await accessToken(conn.key, signal);
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'login-customer-id': conn.mccId };
  if (conn.developerToken) headers['developer-token'] = conn.developerToken;
  let res: Response;
  try {
    res = await fetch(`${API_HOST}/${conn.apiVersion}/customers/${customerId}/googleAds:searchStream`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ query: query.gaql }),
      signal: requestSignal(signal, 120_000)
    });
  } catch {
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

/** La MCC simulada (para la pantalla de ajustes cuando la credencial es «SIM»). */
export const SIMULATED_MCC = SIM_MCC;

// --- Escritura acotada (paquete C, decisiones 9 y 10a; diseño «Paso escritura») ----------------------------------------
// La ÚNICA vía de escritura: UNA petición `googleAds:mutate` (todo o nada, también entre lista, vínculo y negativas, con ids
// temporales). Antes de salir, `checkMutateOperations` (lista blanca de write-rules.ts) rechaza cualquier operación o
// campo fuera de lo aprobado: listas «[Kijutech]» de negativas, sus negativas, su vínculo a una campaña y el estado
// (pausar/reanudar) de una campaña. Nunca pujas, presupuestos, anuncios, conversiones ni accesos.
// Siempre `partialFailure: false`. Quien llama hace primero `validateOnly: true` y solo después la real.
// La credencial es la de ESCRITURA (otra cuenta de servicio): la de lectura nunca se sube de rol. En modo simulado nunca
// sale a internet. Solo se reintenta lo que Google dice que no hizo (ritmo); un fallo de red en la real NO se reintenta
// (no se sabe si se aplicó: quien llama la deja «incierta»).

export type MutateResult = { results: { resourceName: string }[]; simulated: boolean };

export async function runMutate(
  conn: AdsConnection,
  writeKey: ServiceAccountKey | null,
  customerId: string,
  operations: MutateOperation[],
  opts: { validateOnly: boolean; signal?: AbortSignal; now?: Date; countUsage: (n: number) => Promise<number>; budget: number }
): Promise<MutateResult> {
  const refused = checkMutateOperations(customerId, operations);
  if (refused) throw new AdsApiError('consulta', `Escritura no permitida por la herramienta: ${refused}.`);
  const day = pacificDay(opts.now ?? new Date());
  for (let attempt = 1; ; attempt++) {
    // Cada operación cuenta en el cupo (la de validación también). `budget` lo pone quien llama (la pausa y la
    // reanudación tienen una reserva por encima del tope de la descarga: E.11 I6).
    const used = await opts.countUsage(operations.length);
    if (used > opts.budget) throw new AdsApiError('cupo_propio', `Se ha llegado al tope propio de ${opts.budget} operaciones al día: la escritura no se ha hecho.`);
    try {
      if (conn.mode === 'sim') return { results: simMutate(customerId, operations, opts.validateOnly), simulated: true };
      return { results: await callMutate(conn, writeKey, customerId, operations, opts.validateOnly, opts.signal), simulated: false };
    } catch (e) {
      const err = e instanceof AdsApiError ? e : new AdsApiError('red', 'Fallo de red al hablar con Google Ads.');
      await recordUsageError(conn.tenantId, day, err.message).catch(() => undefined);
      const safeRetry = err.code === 'ritmo' || (opts.validateOnly && err.code === 'red');
      if (!safeRetry || attempt >= 3 || opts.signal?.aborted) throw err;
      await sleep(err.retryAfterMs ?? Math.min(30_000, 2000 * 2 ** (attempt - 1)));
    }
  }
}

async function callMutate(conn: AdsConnection, writeKey: ServiceAccountKey | null, customerId: string, mutateOperations: MutateOperation[], validateOnly: boolean, signal?: AbortSignal): Promise<{ resourceName: string }[]> {
  if (!writeKey) throw new AdsApiError('auth', 'Falta la clave de la cuenta de servicio de escritura (Ajustes de Google Ads → Escrituras).');
  const token = await accessToken(writeKey, signal);
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'login-customer-id': conn.mccId };
  if (conn.developerToken) headers['developer-token'] = conn.developerToken;
  let res: Response;
  try {
    res = await fetch(`${API_HOST}/${conn.apiVersion}/customers/${customerId}/googleAds:mutate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mutateOperations, partialFailure: false, validateOnly }),
      signal: requestSignal(signal, 60_000)
    });
  } catch {
    throw new AdsApiError('red', 'No se pudo contactar con la API de Google Ads para escribir.');
  }
  const body = (await res.json().catch(() => null)) as { mutateOperationResponses?: Record<string, { resourceName?: string } | undefined>[] } | null;
  if (!res.ok) {
    if (res.status === 401) forgetAdsToken(writeKey);
    throw translateApiError(res.status, body);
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
