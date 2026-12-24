import 'server-only';

// Módulo Google Ads · ajustes (ads_settings): valores por defecto, vista segura para la pantalla (sin secretos), guardado
// con límites y credenciales. La clave de la cuenta de servicio y el token de desarrollador se guardan cifrados con
// lib/ai/encryption.ts y nunca salen del servidor: la pantalla solo recibe un booleano y una pista enmascarada.
//
// 30 nov 2026: conexión «Conectar con Google» (OAuth). El ID de cliente se guarda tal cual; el secreto del cliente y el
// refresh token, cifrados. Este archivo y client.ts son los ÚNICOS que leen esas columnas (barrera I1): aquí se cifran,
// se descifran para montar la conexión (un asa opaca de client.ts) y se revocan al desconectar.
import { decrypt, encrypt } from '@/lib/ai/encryption';
import { maskSecret } from '@/lib/auth/mask';
import { exchangeOAuthCode, forgetAdsToken, oauthHandle, revokeOAuthToken, type AdsConnection } from '@/lib/ads/client';
import { SIM_MCC } from '@/lib/ads/sim';
import { keyHint, normalizeCustomerId, parseServiceAccountKey, type ServiceAccountKey } from '@/lib/ads/rules';
import { clearOAuthDiscovery, countRealAccounts, getSettingsRow, hideSimulatedAccounts, loginRoutesMap, upsertSettings } from '@/lib/ads/store';
import { adsRedirectUri, baseUrlStatus, grantedAdwords, oauthErrorCode } from '@/lib/ads/oauth';
import { mergeThresholds, parseAlertDays, THRESHOLD_LIMITS, type Thresholds } from '@/lib/ads/finding-rules';
import { patchSettingsState } from '@/lib/ads/findings-store';
import type { AdsSettingsRow } from '@/lib/db/schema';
import { DEFAULT_HISTORY_OPS_PER_DAY, HISTORY_OPS_LIMITS } from '@/lib/ads/quota';

export class AdsSettingsError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsSettingsError';
  }
}

/** Tope propio: como mucho 13.500 (el nivel Basic de Google da 15.000 y el resto queda para reintentos, escrituras y desfases del día). */
export const LIMITS = { dailyOpsBudget: { min: 100, max: 13_500 }, historyMonths: { min: 1, max: 37 }, historyOpsPerDay: HISTORY_OPS_LIMITS };
const API_VERSIONS = /^v\d{2}$/;

export type PublicAdsSettings = {
  mccCustomerId: string | null;
  authMode: 'none' | 'service_account' | 'sim';
  hasCredentials: boolean;
  credentialsHint: string | null;
  credentialsAddedAt: string | null;
  hasDeveloperToken: boolean;
  apiVersion: string;
  apiVersionSunset: string | null;
  syncEnabled: boolean;
  dailyOpsBudget: number;
  historyMonths: number;
  /** Lote 3A: operaciones al día que puede gastar el histórico antiguo (más allá de los 14 meses recientes). */
  historyOpsPerDay: number;
  alertsEnabled: boolean;
  /** Paso 2: horario y días de los avisos, tope de interrupciones al día y umbrales de las reglas. */
  alertHours: string;
  alertDays: string;
  maxInterruptionsPerDay: number;
  thresholds: Thresholds;
  agencyEmailDomains: string[];
  agencyUserEmails: string[];
  lastTest: { at: string; ok: boolean; message: string; accounts?: number } | null;
  /** 30 nov 2026: cómo se conecta de verdad. 'oauth' = «Conectar con Google»; 'service_account' = clave JSON (Avanzado). */
  connectionKind: 'oauth' | 'service_account' | 'sim' | 'none';
  oauth: { hasClient: boolean; clientIdHint: string | null; connected: boolean; email: string | null; connectedAt: string | null; status: string | null; error: string | null };
  /** URI de redirección que hay que pegar en el cliente OAuth de Google Cloud, y si la dirección pública sirve. */
  redirectUri: string;
  baseUrl: { ok: boolean; local: boolean; reason: string | null };
  /** ¿Hay clave JSON de cuenta de servicio guardada? (alternativa de «Avanzado»). */
  hasServiceAccount: boolean;
};

const oauthConnected = (row: AdsSettingsRow | null) => row?.connectionKind === 'oauth' && Boolean(row.oauthRefreshTokenEncrypted && row.oauthEmail);

/** Lo que puede ver la pantalla: nunca el contenido cifrado. */
export function publicSettings(row: AdsSettingsRow | null): PublicAdsSettings {
  const bu = baseUrlStatus();
  const connected = oauthConnected(row);
  return {
    connectionKind: row?.authMode === 'sim' ? 'sim' : connected ? 'oauth' : row?.authMode === 'service_account' && row.credentialsEncrypted ? 'service_account' : 'none',
    oauth: {
      hasClient: Boolean(row?.oauthClientId && row.oauthClientSecretEncrypted),
      clientIdHint: row?.oauthClientId ? `${row.oauthClientId.slice(0, 8)}…${row.oauthClientId.slice(-26)}` : null,
      connected: connected || (row?.authMode === 'sim' && row.connectionKind === 'oauth'),
      email: row?.connectionKind === 'oauth' ? (row.oauthEmail ?? null) : null,
      connectedAt: row?.connectionKind === 'oauth' ? (row.oauthConnectedAt?.toISOString() ?? null) : null,
      status: row?.connectionKind === 'oauth' ? (row.oauthStatus ?? null) : null,
      error: row?.connectionKind === 'oauth' ? (row.oauthError ?? null) : null
    },
    redirectUri: adsRedirectUri(),
    baseUrl: { ok: bu.ok, local: bu.local, reason: bu.reason },
    hasServiceAccount: Boolean(row?.credentialsEncrypted),
    mccCustomerId: row?.mccCustomerId ?? null,
    authMode: (row?.authMode as PublicAdsSettings['authMode']) ?? 'none',
    hasCredentials: Boolean(row?.credentialsEncrypted) || row?.authMode === 'sim' || connected,
    credentialsHint: row?.authMode === 'sim' ? 'Modo simulado (SIM)' : (row?.credentialsHint ?? null),
    credentialsAddedAt: row?.credentialsAddedAt ? row.credentialsAddedAt.toISOString() : null,
    hasDeveloperToken: Boolean(row?.developerTokenEncrypted),
    apiVersion: row?.apiVersion ?? 'v26',
    apiVersionSunset: row?.apiVersionSunset ?? null,
    syncEnabled: row?.syncEnabled ?? false,
    dailyOpsBudget: row?.dailyOpsBudget ?? 2500,
    historyMonths: row?.historyMonths ?? 37,
    historyOpsPerDay: Number((row?.state as { historyOpsPerDay?: number } | undefined)?.historyOpsPerDay) || DEFAULT_HISTORY_OPS_PER_DAY,
    alertsEnabled: row?.alertsEnabled ?? false,
    alertHours: row?.alertHours ?? '09:00-19:00',
    alertDays: row?.alertDays ?? '1,2,3,4,5',
    maxInterruptionsPerDay: row?.maxInterruptionsPerDay ?? 2,
    thresholds: mergeThresholds((row?.state as { thresholds?: unknown } | undefined)?.thresholds),
    agencyEmailDomains: row?.agencyEmailDomains ?? [],
    agencyUserEmails: row?.agencyUserEmails ?? [],
    lastTest: row?.state?.lastTest ?? null
  };
}

export async function loadPublicSettings(tenantId: string): Promise<PublicAdsSettings> {
  return publicSettings(await getSettingsRow(tenantId));
}

/**
 * Guarda la credencial: «SIM» activa el modo simulado (solo si no hay cuentas reales descargadas); un JSON de cuenta de
 * servicio se valida, se cifra y oculta las cuentas simuladas que hubiera.
 */
export async function saveCredentials(tenantId: string, text: string, by: string): Promise<{ mode: 'sim' | 'service_account'; hint: string }> {
  const raw = String(text ?? '').trim();
  if (raw.toUpperCase() === 'SIM') {
    if ((await countRealAccounts(tenantId)) > 0) throw new AdsSettingsError('Ya hay cuentas reales descargadas: el modo simulado no se puede activar aquí (mezclaría cuentas inventadas con las de verdad).');
    if (oauthConnected(await getSettingsRow(tenantId))) throw new AdsSettingsError('Hay una conexión real con Google: desconéctala antes de pasar al modo simulado.');
    await upsertSettings(tenantId, { authMode: 'sim', credentialsEncrypted: null, credentialsIv: null, credentialsHint: null, credentialsAddedAt: new Date(), mccCustomerId: SIM_MCC, updatedBy: by });
    return { mode: 'sim', hint: 'Modo simulado (SIM)' };
  }
  const parsed = parseServiceAccountKey(raw);
  if (!parsed.ok) throw new AdsSettingsError(parsed.error);
  const { encrypted, iv } = encrypt(JSON.stringify(parsed.key));
  const hint = keyHint(parsed.key, maskSecret);
  const prev = await getSettingsRow(tenantId);
  await upsertSettings(tenantId, {
    authMode: 'service_account',
    credentialsEncrypted: encrypted,
    credentialsIv: iv,
    credentialsHint: hint,
    credentialsAddedAt: new Date(),
    // Si venía de simulado, la MCC simulada no vale.
    ...(prev?.mccCustomerId === SIM_MCC ? { mccCustomerId: null, syncEnabled: false } : {}),
    updatedBy: by
  });
  await hideSimulatedAccounts(tenantId);
  forgetAdsToken();
  return { mode: 'service_account', hint };
}

/**
 * Quita la clave JSON (o sale del modo simulado). Con una conexión real «Conectar con Google», esa sigue mandando: solo se
 * borra la clave alternativa.
 */
export async function removeCredentials(tenantId: string, by: string): Promise<void> {
  const row = await getSettingsRow(tenantId);
  if (row?.authMode !== 'sim' && oauthConnected(row)) {
    await upsertSettings(tenantId, { credentialsEncrypted: null, credentialsIv: null, credentialsHint: null, credentialsAddedAt: null, updatedBy: by });
  } else {
    await upsertSettings(tenantId, { authMode: 'none', credentialsEncrypted: null, credentialsIv: null, credentialsHint: null, credentialsAddedAt: null, syncEnabled: false, ...(row?.authMode === 'sim' ? { connectionKind: null, oauthEmail: null, oauthConnectedAt: null, oauthConnectedBy: null, oauthStatus: null, oauthError: null } : {}), updatedBy: by });
  }
  forgetAdsToken();
}

// --- Conexión «Conectar con Google» (OAuth; 30 nov 2026) ----------------------------------------------------------------

/** Paso 1 de la guía: el cliente OAuth PROPIO de Google Ads (tipo «Aplicación web»). El secreto va cifrado. Solo super_admin. */
export async function saveOAuthClient(tenantId: string, clientId: string, clientSecret: string, by: string): Promise<void> {
  const id = String(clientId ?? '').trim();
  const sec = String(clientSecret ?? '').trim();
  if (!/^[\w.-]{10,150}\.apps\.googleusercontent\.com$/.test(id)) throw new AdsSettingsError('El ID de cliente termina en «.apps.googleusercontent.com» (cópialo de Google Cloud → Credenciales).');
  if (!/^[\w-]{10,100}$/.test(sec)) throw new AdsSettingsError('El secreto del cliente no tiene el formato esperado (cópialo entero de Google Cloud).');
  const { encrypted, iv } = encrypt(sec);
  await upsertSettings(tenantId, { oauthClientId: id, oauthClientSecretEncrypted: encrypted, oauthClientSecretIv: iv, updatedBy: by });
}

/** Quita el cliente OAuth (solo si no hay una conexión activa: primero se desconecta). */
export async function removeOAuthClient(tenantId: string, by: string): Promise<void> {
  if (oauthConnected(await getSettingsRow(tenantId))) throw new AdsSettingsError('Primero desconecta Google (así se revoca el permiso).');
  await upsertSettings(tenantId, { oauthClientId: null, oauthClientSecretEncrypted: null, oauthClientSecretIv: null, updatedBy: by });
}

/** Lo que necesita la ruta «conectar»: el ID de cliente (público), si es simulado y el correo conectado ahora. */
export async function oauthStartInfo(tenantId: string): Promise<{ clientId: string | null; sim: boolean; currentEmail: string | null }> {
  const row = await getSettingsRow(tenantId);
  const sim = row?.authMode === 'sim';
  return { clientId: sim ? 'sim' : row?.oauthClientId && row.oauthClientSecretEncrypted ? row.oauthClientId : null, sim, currentEmail: row?.connectionKind === 'oauth' ? (row.oauthEmail ?? null) : null };
}

const decryptOr = (enc: string | null | undefined, iv: string | null | undefined): string | null => {
  if (!enc || !iv) return null;
  try {
    return decrypt(enc, iv);
  } catch {
    return null;
  }
};

/**
 * Vuelta de Google: cambia el código por el permiso permanente (con PKCE), comprueba que se marcó Google Ads y que hay
 * correo, y lo guarda cifrado. Devuelve el código del mensaje de la pantalla (`OAUTH_MESSAGES`).
 * I8: si el correo es OTRO, se revoca el permiso del anterior. Con el MISMO correo no se revoca nada: revocar un token
 * revoca todo el permiso de ese correo en esa app, también el que acaba de llegar.
 */
export async function completeOAuth(tenantId: string, user: { id: number; name: string | null; email: string }, code: string, verifier: string): Promise<{ code: string; previousEmail: string | null; email: string | null }> {
  const row = await getSettingsRow(tenantId);
  const sim = row?.authMode === 'sim';
  const clientId = sim ? 'sim' : (row?.oauthClientId ?? '');
  const clientSecret = sim ? 'sim' : (decryptOr(row?.oauthClientSecretEncrypted, row?.oauthClientSecretIv) ?? '');
  if (!sim && (!clientId || !clientSecret)) return { code: 'falta-cliente', previousEmail: null, email: null };
  const r = await exchangeOAuthCode({ clientId, clientSecret, redirectUri: adsRedirectUri(), sim }, code, verifier);
  if (r.error) return { code: oauthErrorCode(r.error), previousEmail: null, email: null };
  if (!grantedAdwords(r.scopes)) {
    if (r.refreshToken) await revokeOAuthToken(r.refreshToken, sim);
    return { code: 'sin-permiso-ads', previousEmail: null, email: null };
  }
  if (!r.refreshToken) return { code: 'sin-token', previousEmail: null, email: null };
  if (!r.email || !r.emailVerified) {
    await revokeOAuthToken(r.refreshToken, sim);
    return { code: 'sin-correo', previousEmail: null, email: null };
  }
  const previousEmail = row?.connectionKind === 'oauth' ? (row.oauthEmail ?? null) : null;
  const changed = Boolean(previousEmail && previousEmail.toLowerCase() !== r.email.toLowerCase());
  // El token anterior se revoca DESPUÉS de guardar el nuevo (si el guardado fallara, no se pierde la conexión).
  const prevToken = changed ? decryptOr(row?.oauthRefreshTokenEncrypted, row?.oauthRefreshTokenIv) : null;
  const { encrypted, iv } = encrypt(r.refreshToken);
  const by = (user.name || user.email).slice(0, 120);
  await upsertSettings(tenantId, {
    connectionKind: 'oauth',
    authMode: sim ? 'sim' : 'service_account',
    oauthRefreshTokenEncrypted: encrypted,
    oauthRefreshTokenIv: iv,
    oauthEmail: r.email,
    oauthConnectedAt: new Date(),
    oauthConnectedBy: user.id,
    oauthStatus: 'conectada',
    oauthError: null,
    ...(sim ? { mccCustomerId: SIM_MCC } : row?.mccCustomerId === SIM_MCC ? { mccCustomerId: null, syncEnabled: false } : {}),
    updatedBy: by
  });
  if (prevToken) await revokeOAuthToken(prevToken, sim);
  if (!sim) await hideSimulatedAccounts(tenantId);
  forgetAdsToken();
  return { code: changed ? 'ok-cambio' : 'ok', previousEmail, email: r.email };
}

/** «Desconectar»: revoca el permiso en Google (I8) y borra el token. La descarga se apaga si no queda otra credencial. */
export async function disconnectOAuth(tenantId: string, by: string): Promise<{ revoked: boolean }> {
  const row = await getSettingsRow(tenantId);
  if (row?.connectionKind !== 'oauth') return { revoked: true };
  const sim = row.authMode === 'sim';
  const token = decryptOr(row.oauthRefreshTokenEncrypted, row.oauthRefreshTokenIv);
  const revoked = token ? await revokeOAuthToken(token, sim) : true;
  const keepSa = !sim && Boolean(row.credentialsEncrypted);
  await upsertSettings(tenantId, {
    connectionKind: null,
    oauthRefreshTokenEncrypted: null,
    oauthRefreshTokenIv: null,
    oauthEmail: null,
    oauthConnectedAt: null,
    oauthConnectedBy: null,
    oauthStatus: null,
    oauthError: null,
    ...(sim ? {} : keepSa ? {} : { authMode: 'none', syncEnabled: false }),
    updatedBy: by
  });
  // Lo que veía ese correo deja de valer (con otro correo se vuelve a buscar). No son datos de clientes: es una lista de caché.
  await clearOAuthDiscovery(tenantId);
  forgetAdsToken();
  return { revoked };
}

export async function saveDeveloperToken(tenantId: string, token: string | null, by: string): Promise<void> {
  const t = String(token ?? '').trim();
  if (!t) {
    await upsertSettings(tenantId, { developerTokenEncrypted: null, developerTokenIv: null, updatedBy: by });
    return;
  }
  if (!/^[\w-]{10,64}$/.test(t)) throw new AdsSettingsError('El token de desarrollador no tiene el formato esperado (letras, números, - y _).');
  const { encrypted, iv } = encrypt(t);
  await upsertSettings(tenantId, { developerTokenEncrypted: encrypted, developerTokenIv: iv, updatedBy: by });
}

export type GeneralInput = { mccCustomerId?: string | null; apiVersion?: string; apiVersionSunset?: string | null; syncEnabled?: boolean; dailyOpsBudget?: number; historyMonths?: number; historyOpsPerDay?: number; agencyEmailDomains?: string[]; agencyUserEmails?: string[] };

export async function saveGeneral(tenantId: string, input: GeneralInput, by: string): Promise<void> {
  const row = await getSettingsRow(tenantId);
  const patch: Parameters<typeof upsertSettings>[1] = { updatedBy: by };
  if (input.mccCustomerId !== undefined) {
    if (row?.authMode === 'sim') patch.mccCustomerId = SIM_MCC;
    else if (!input.mccCustomerId) patch.mccCustomerId = null;
    else {
      const id = normalizeCustomerId(input.mccCustomerId);
      if (!id) throw new AdsSettingsError('El id de la MCC son 10 dígitos (por ejemplo 123-456-7890).');
      patch.mccCustomerId = id;
    }
  }
  if (input.apiVersion !== undefined) {
    if (!API_VERSIONS.test(input.apiVersion)) throw new AdsSettingsError('La versión de la API va como «v26».');
    patch.apiVersion = input.apiVersion;
  }
  if (input.apiVersionSunset !== undefined) {
    if (input.apiVersionSunset && !/^\d{4}-\d{2}-\d{2}$/.test(input.apiVersionSunset)) throw new AdsSettingsError('La fecha de retirada va como AAAA-MM-DD.');
    patch.apiVersionSunset = input.apiVersionSunset || null;
  }
  if (input.dailyOpsBudget !== undefined) {
    const n = Math.round(Number(input.dailyOpsBudget));
    if (!Number.isFinite(n) || n < LIMITS.dailyOpsBudget.min || n > LIMITS.dailyOpsBudget.max) throw new AdsSettingsError(`El tope diario de operaciones va de ${LIMITS.dailyOpsBudget.min} a ${LIMITS.dailyOpsBudget.max}.`);
    patch.dailyOpsBudget = n;
  }
  if (input.historyMonths !== undefined) {
    const n = Math.round(Number(input.historyMonths));
    if (!Number.isFinite(n) || n < LIMITS.historyMonths.min || n > LIMITS.historyMonths.max) throw new AdsSettingsError(`El histórico va de ${LIMITS.historyMonths.min} a ${LIMITS.historyMonths.max} meses (Google guarda 37).`);
    patch.historyMonths = n;
  }
  let historyOps: number | null = null;
  if (input.historyOpsPerDay !== undefined) {
    const n = Math.round(Number(input.historyOpsPerDay));
    const lim = LIMITS.historyOpsPerDay;
    if (!Number.isFinite(n) || n < lim.min || n > lim.max) throw new AdsSettingsError(`Las operaciones al día del histórico antiguo van de ${lim.min} a ${lim.max}.`);
    historyOps = n;
  }
  const cleanList = (list: string[] | undefined, re: RegExp, what: string) => {
    if (!list) return undefined;
    const out = [...new Set(list.map((x) => String(x).trim().toLowerCase().replace(/^@/, '')).filter(Boolean))].slice(0, 50);
    const bad = out.find((x) => !re.test(x));
    if (bad) throw new AdsSettingsError(`«${bad}» no parece un ${what} válido.`);
    return out;
  };
  const domains = cleanList(input.agencyEmailDomains, /^[a-z0-9.-]+\.[a-z]{2,}$/, 'dominio');
  if (domains) patch.agencyEmailDomains = domains;
  const emails = cleanList(input.agencyUserEmails, /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/, 'correo');
  if (emails) patch.agencyUserEmails = emails;
  if (input.syncEnabled !== undefined) {
    const mode = row?.authMode ?? 'none';
    const mcc = patch.mccCustomerId !== undefined ? patch.mccCustomerId : row?.mccCustomerId;
    if (input.syncEnabled && (mode === 'none' || (!mcc && !oauthConnected(row ?? null)))) throw new AdsSettingsError('Antes de activar la descarga, conecta con Google (o guarda la credencial y el id de la MCC) y prueba la conexión.');
    patch.syncEnabled = input.syncEnabled;
  }
  await upsertSettings(tenantId, patch);
  if (historyOps !== null) await patchSettingsState(tenantId, { historyOpsPerDay: historyOps });
}

// --- Paso 2: avisos y umbrales -----------------------------------------------------------------------------------------

export type AlertInput = { alertsEnabled?: boolean; alertHours?: string; alertDays?: number[] | string; maxInterruptionsPerDay?: number; thresholds?: Partial<Record<keyof Thresholds, number>> };
export const MAX_INTERRUPTIONS = { min: 0, max: 10 };

/**
 * Guarda horario, días, tope y umbrales (admin). Encender los avisos (`alertsEnabled`) saca la herramienta del modo
 * sombra; en modo simulado no se puede (las cuentas simuladas nunca avisan). Un umbral fuera de sus límites se rechaza.
 */
export async function saveAlertSettings(tenantId: string, input: AlertInput, by: string): Promise<void> {
  const row = await getSettingsRow(tenantId);
  if (!row) throw new AdsSettingsError('Conecta antes Google Ads (credencial o «SIM»).');
  const patch: Parameters<typeof upsertSettings>[1] = { updatedBy: by };
  // E3: encender (de falso a verdadero) va aparte, al final, con `switchAlertsOn` (transacción y lo acumulado a «sombra»).
  let switchOn = false;
  if (input.alertsEnabled !== undefined) {
    if (input.alertsEnabled && row.authMode === 'sim') throw new AdsSettingsError('En modo simulado los avisos no se encienden: las cuentas son inventadas.');
    if (input.alertsEnabled && !row.alertsEnabled) switchOn = true;
    else if (!input.alertsEnabled) patch.alertsEnabled = false;
  }
  if (input.alertHours !== undefined) {
    const m = String(input.alertHours).trim().match(/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/);
    const from = m ? Number(m[1]) * 60 + Number(m[2]) : -1;
    const to = m ? Number(m[3]) * 60 + Number(m[4]) : -1;
    if (!m || Number(m[2]) > 59 || Number(m[4]) > 59 || from < 0 || to > 24 * 60 || from >= to) throw new AdsSettingsError('El horario va como «09:00-19:00» (inicio antes que fin).');
    patch.alertHours = String(input.alertHours).trim();
  }
  if (input.alertDays !== undefined) {
    const raw = Array.isArray(input.alertDays) ? input.alertDays.join(',') : String(input.alertDays);
    const days = parseAlertDays(raw);
    if (!raw.trim() || raw.split(',').some((x) => !/^[1-7]$/.test(x.trim()))) throw new AdsSettingsError('Elige al menos un día (1 = lunes … 7 = domingo).');
    patch.alertDays = days.join(',');
  }
  if (input.maxInterruptionsPerDay !== undefined) {
    const v = Math.round(Number(input.maxInterruptionsPerDay));
    if (!Number.isFinite(v) || v < MAX_INTERRUPTIONS.min || v > MAX_INTERRUPTIONS.max) throw new AdsSettingsError(`El tope de interrupciones va de ${MAX_INTERRUPTIONS.min} a ${MAX_INTERRUPTIONS.max} al día.`);
    patch.maxInterruptionsPerDay = v;
  }
  let thresholds: Thresholds | null = null;
  if (input.thresholds && typeof input.thresholds === 'object') {
    thresholds = mergeThresholds((row.state as { thresholds?: unknown }).thresholds);
    for (const [k, v] of Object.entries(input.thresholds)) {
      if (!Object.hasOwn(THRESHOLD_LIMITS, k)) continue;
      const key = k as keyof Thresholds;
      const num = Number(v);
      const lim = THRESHOLD_LIMITS[key];
      if (!Number.isFinite(num) || num < lim.min || num > lim.max) throw new AdsSettingsError(`«${lim.label}» va de ${lim.min} a ${lim.max}.`);
      thresholds[key] = num;
    }
  }
  await upsertSettings(tenantId, patch);
  if (thresholds) await patchSettingsState(tenantId, { thresholds });
  // Import dinámico: encender.ts lee la vista previa y el reparto, que a su vez leen los ajustes (sin ciclo al cargar).
  if (switchOn) await (await import('@/lib/ads/encender')).switchAlertsOn(tenantId, by);
}

/** Los ajustes SIN ningún secreto cifrado (clave JSON, token de desarrollador, secreto del cliente y refresh token). */
export type SafeAdsSettingsRow = Omit<AdsSettingsRow, 'credentialsEncrypted' | 'credentialsIv' | 'developerTokenEncrypted' | 'developerTokenIv' | 'oauthClientSecretEncrypted' | 'oauthClientSecretIv' | 'oauthRefreshTokenEncrypted' | 'oauthRefreshTokenIv'>;
function safeRow(row: AdsSettingsRow | null): SafeAdsSettingsRow | null {
  if (!row) return null;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { credentialsEncrypted, credentialsIv, developerTokenEncrypted, developerTokenIv, oauthClientSecretEncrypted, oauthClientSecretIv, oauthRefreshTokenEncrypted, oauthRefreshTokenIv, ...rest } = row;
  return rest;
}

/**
 * Conexión lista para usar (descifra la clave). null + motivo si falta algo. Solo servidor. Fable (30 nov): la fila que
 * devuelve va sin secretos cifrados; la conexión lleva los suyos dentro de un asa opaca (client.ts).
 */
export async function connectionFor(tenantId: string): Promise<{ conn: AdsConnection | null; reason: string | null; row: SafeAdsSettingsRow | null }> {
  const r = await buildConnection(tenantId);
  return { conn: r.conn, reason: r.reason, row: safeRow(r.row) };
}

async function buildConnection(tenantId: string): Promise<{ conn: AdsConnection | null; reason: string | null; row: AdsSettingsRow | null }> {
  const row = await getSettingsRow(tenantId);
  if (!row || row.authMode === 'none') return { conn: null, reason: 'Falta la conexión con Google (Ajustes de Google Ads → Conexión).', row };
  const loginRoutes = await loginRoutesMap(tenantId);
  const base = { tenantId, apiVersion: row.apiVersion || 'v26', dailyOpsBudget: row.dailyOpsBudget, loginRoutes };
  if (row.authMode === 'sim') {
    const oauth = row.connectionKind === 'oauth' ? oauthHandle({ clientId: 'sim', clientSecret: 'sim', refreshToken: 'sim', email: row.oauthEmail ?? null, sim: true }) : null;
    return { conn: { ...base, mccId: row.mccCustomerId || SIM_MCC, mode: 'sim', key: null, developerToken: null, oauth }, reason: null, row };
  }
  const developerToken = decryptOr(row.developerTokenEncrypted, row.developerTokenIv);
  // 30 nov 2026: con «Conectar con Google» manda la conexión OAuth (la clave JSON queda de alternativa).
  // Si la conexión con Google caducó y hay clave JSON en «Avanzado», se sigue leyendo con ella hasta reconectar.
  if (row.connectionKind === 'oauth' && !(row.oauthStatus === 'caducada' && row.credentialsEncrypted && row.mccCustomerId)) {
    if (row.oauthStatus === 'caducada') return { conn: null, reason: row.oauthError || 'La conexión con Google ha caducado: pulsa «Reconectar» en Ajustes de Google Ads → Conexión.', row };
    const refreshToken = decryptOr(row.oauthRefreshTokenEncrypted, row.oauthRefreshTokenIv);
    const clientSecret = decryptOr(row.oauthClientSecretEncrypted, row.oauthClientSecretIv);
    if (!refreshToken || !row.oauthClientId || !clientSecret) return { conn: null, reason: 'Falta la conexión con Google o su cliente OAuth: vuelve a conectar (Ajustes de Google Ads → Conexión).', row };
    const oauth = oauthHandle({ clientId: row.oauthClientId, clientSecret, refreshToken, email: row.oauthEmail ?? null });
    return { conn: { ...base, mccId: row.mccCustomerId ?? '', mode: 'oauth', key: null, developerToken, oauth }, reason: null, row };
  }
  if (!row.mccCustomerId) return { conn: null, reason: 'Falta el id de la MCC (Ajustes de Google Ads → Conexión → Avanzado).', row };
  if (!row.credentialsEncrypted || !row.credentialsIv) return { conn: null, reason: 'Falta la conexión con Google (o la clave de la cuenta de servicio).', row };
  let key: ServiceAccountKey;
  try {
    key = JSON.parse(decrypt(row.credentialsEncrypted, row.credentialsIv)) as ServiceAccountKey;
  } catch {
    return { conn: null, reason: 'No se pudo leer la clave guardada: vuelve a pegarla.', row };
  }
  return { conn: { ...base, mccId: row.mccCustomerId, mode: 'service_account', key, developerToken }, reason: null, row };
}
