import 'server-only';

// Módulo Google Ads · MED-00: salud de nuestras propias fuentes (diseño §5). Saber cuándo el vigilante está ciego.
//  - `coverageSummary`: la cabecera de cobertura real («comprobadas X de Y cuentas; N sin datos desde…»).
//  - `sourceHealthFor`: lo que leerán las reglas del paso 2 antes de afirmar nada (si no está sana → «no comprobado»).
//  - `adsHealth`: comprobación para Salud del sistema (registerHealthCheck), con el cupo, la edad de la clave y la fecha
//    de retirada de la versión de la API (GOO-07).
import type { ModuleCheck } from '@/lib/core/capabilities';
import { addDays, CORE_SOURCES, daysBetween, pacificDay, SOURCE_LABEL, sourceHealth, windowCoverage, zonedParts, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { clientNames, coverageRows, getSettingsRow, getUsage, listAccounts, listSyncStates } from '@/lib/ads/store';
import { listRuleRuns, patchSettingsState } from '@/lib/ads/findings-store';
import { blindSummary, credentialScope, isHalfBlind, statusLine, updateBlindSince } from '@/lib/ads/avisos-rules';
import { enqueueJob } from '@/lib/core/jobs';
import type { AdsSyncStateRow } from '@/lib/db/schema';
import type { UsageByKind } from '@/lib/ads/quota';

export type SourceStatus = { source: AdsSource; label: string; health: SourceHealth; critical: boolean; ageMinutes: number | null; lastOkAt: string | null; lastError: string | null };
export type AccountCoverage = {
  accountId: string;
  customerId: string;
  name: string | null;
  simulated: boolean;
  clientName: string | null;
  checked: boolean;
  sources: SourceStatus[];
  problems: SourceStatus[];
};
export type CoverageSummary = {
  configured: boolean;
  mode: 'none' | 'service_account' | 'sim';
  syncEnabled: boolean;
  total: number;
  checked: number;
  accounts: AccountCoverage[];
  mcc: SourceStatus | null;
  usage: { operations: number; budget: number; errors: number; lastError: string | null; byKind?: UsageByKind };
  headline: string;
};

function statusOf(state: AdsSyncStateRow | undefined, source: AdsSource, now: Date, localHour: number): SourceStatus {
  const h = sourceHealth(state ? { source, lastOkAt: state.lastOkAt, consecutiveFailures: state.consecutiveFailures, expectedEveryMinutes: state.expectedEveryMinutes } : null, now, { localHour });
  return { source, label: SOURCE_LABEL[source], health: h.health, critical: h.critical, ageMinutes: h.ageMinutes, lastOkAt: state?.lastOkAt?.toISOString() ?? null, lastError: state?.lastError ?? null };
}

const fmtAge = (m: number | null) => (m === null ? 'nunca' : m < 120 ? `hace ${m} min` : m < 48 * 60 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`);

export async function coverageSummary(tenantId: string, now: Date = new Date()): Promise<CoverageSummary> {
  const settings = await getSettingsRow(tenantId);
  const mode = (settings?.authMode as CoverageSummary['mode']) ?? 'none';
  const simulatedMode = mode === 'sim';
  const states = await listSyncStates(tenantId);
  const by = new Map(states.map((s) => [`${s.scopeKey}|${s.source}`, s]));
  const accounts = (await listAccounts(tenantId, { trackedOnly: true })).filter((a) => a.simulated === simulatedMode);
  const names = await clientNames(tenantId, accounts.map((a) => a.clientId).filter((x): x is string => Boolean(x)));
  const rows: AccountCoverage[] = accounts.map((a) => {
    const localHour = zonedParts(now, a.timeZone || 'Europe/Madrid').hour;
    const sources = CORE_SOURCES.map((s) => statusOf(by.get(`${a.id}|${s}`), s, now, localHour));
    const problems = sources.filter((s) => s.health !== 'sana');
    return { accountId: a.id, customerId: a.customerId, name: a.name, simulated: a.simulated, clientName: a.clientId ? (names.get(a.clientId) ?? null) : null, checked: problems.length === 0, sources, problems };
  });
  const mcc = by.has('|descubrir') ? statusOf(by.get('|descubrir'), 'descubrir', now, 12) : null;
  const usage = await getUsage(tenantId, pacificDay(now));
  const checked = rows.filter((r) => r.checked).length;
  let headline: string;
  if (mode === 'none') headline = 'Google Ads aún no está conectado.';
  else if (!settings?.syncEnabled) headline = 'La descarga está apagada: no se comprueba ninguna cuenta.';
  else if (!rows.length) headline = 'Aún no hay cuentas descargadas de la MCC.';
  else {
    const missing = rows.filter((r) => !r.checked);
    const oldest = missing.flatMap((r) => r.problems).map((p) => p.lastOkAt).filter(Boolean).sort()[0];
    headline = `Comprobadas ${checked} de ${rows.length} cuentas${missing.length ? `; ${missing.length} sin datos al día${oldest ? ` (la más atrasada, desde ${new Date(oldest).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })})` : ''}` : ''}.`;
  }
  return { configured: mode !== 'none', mode, syncEnabled: Boolean(settings?.syncEnabled), total: rows.length, checked, accounts: rows, mcc, usage: { ...usage, budget: settings?.dailyOpsBudget ?? 2500 }, headline };
}

/**
 * Lo que leen las reglas (paso 2): ¿está sana esta fuente de esta cuenta y cubierta la ventana de días que necesitan?
 * Si no, la regla devuelve «no comprobado» y no afirma nada.
 */
export async function sourceHealthFor(tenantId: string, accountId: string, sources: AdsSource[], window?: { from: string; to: string }, now: Date = new Date()): Promise<{ ok: boolean; reason: string | null }> {
  const states = (await listSyncStates(tenantId)).filter((s) => s.scopeKey === accountId);
  const by = new Map(states.map((s) => [s.source, s]));
  for (const src of sources) {
    const st = statusOf(by.get(src), src, now, 12);
    if (st.health !== 'sana') return { ok: false, reason: `${st.label}: ${st.health} (último dato ${fmtAge(st.ageMinutes)})` };
  }
  if (window) {
    const cov = windowCoverage(await coverageRows(accountId, window.from, window.to), window.from, window.to);
    if (!cov.complete) return { ok: false, reason: `faltan días completos: ${cov.missing.slice(0, 5).join(', ')}${cov.missing.length > 5 ? '…' : ''}` };
  }
  return { ok: true, reason: null };
}

/** Comprobación para Salud del sistema (registerHealthCheck('ads', …)). Sin configurar o apagada: nada que comprobar. */
export async function adsHealth(tenantId: string): Promise<ModuleCheck[]> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none' || !settings.syncEnabled) return [];
  const now = new Date();
  const s = await coverageSummary(tenantId, now);
  const checks: ModuleCheck[] = [];
  const mccDown = s.mcc && s.mcc.health !== 'sana';
  const critical = s.accounts.flatMap((a) => a.problems.filter((p) => p.critical).map(() => a.name ?? a.customerId));
  const errorsText = [...new Set(s.accounts.flatMap((a) => a.problems.map((p) => p.lastError).filter((x): x is string => Boolean(x))))].slice(0, 2).join(' | ');
  // R6c (plan del 29 nov): media cartera o más sin comprobar, o un error de credencial, permiso o token, es «crítico» (con
  // sonido): una clave revocada a media mañana deja ciegas todas las cuentas y no puede llegar como aviso silencioso.
  // B2 (revisión de la tanda 3): con 2 o 3 cuentas, todas sin comprobar también es crítico (la fase que empieza); no cuenta
  // la cuenta que solo está «sin datos» (recién seguida, aún arrancando).
  const blind = s.accounts.filter((a) => a.problems.some((p) => p.health !== 'sin_datos')).length;
  const halfBlind = isHalfBlind(s.total, blind);
  // B2: «afecta a todas» solo si es la clave, el token o la MCC, o la mitad de las cuentas (mínimo 2); una cuenta suelta con
  // permiso denegado es lo normal cuando un cliente se desvincula de la MCC: aviso, con su nombre.
  const cred = credentialProblem(s);
  const credential = Boolean(cred?.global);
  const detached = cred && !cred.global ? cred.accounts : [];
  checks.push({
    key: 'ads',
    label: `Google Ads: descarga${s.mode === 'sim' ? ' (modo simulado)' : ''}`,
    status: mccDown || critical.length || halfBlind || credential ? 'critico' : s.checked < s.total ? 'aviso' : 'ok',
    detail: [
      mccDown ? `La lista de cuentas de la MCC no se descarga (${s.mcc?.lastError ?? s.mcc?.health}).` : '',
      s.headline,
      halfBlind && !mccDown ? (blind === s.total ? 'Ninguna cuenta se está comprobando.' : 'La mitad de las cuentas o más están sin comprobar.') : '',
      credential ? 'El último error es de credencial, permiso o token: afecta a todas las cuentas.' : '',
      detachedText(detached),
      critical.length ? `Historial de cambios atrasado más de 7 días en: ${critical.join(', ')} (pasados 30 días se pierde).` : '',
      errorsText ? `Último error: ${errorsText}` : ''
    ]
      .filter(Boolean)
      .join(' '),
    recommendation: mccDown || s.checked < s.total || credential ? 'Abre Google Ads → Ajustes y pulsa «Probar conexión»: el mensaje de Google dice si es la clave, el acceso a la MCC o el cupo.' : ''
  });
  const used = s.usage.operations / Math.max(1, s.usage.budget);
  // E8 (P1-3 de la revisión de la tanda 3): una operación de vigilancia aplazada hoy (latido, métricas o cambios) es el
  // fallo que las clases de cupo existen para evitar: la herramienta se queda ciega. Crítico aunque el total no llegue al 80 %.
  const watchDeferred = WATCH_KINDS.reduce((n, k) => n + (s.usage.byKind?.aplazadas?.[k] ?? 0), 0);
  if (used >= 0.8 || watchDeferred > 0)
    checks.push({
      key: 'ads-cupo',
      label: 'Google Ads: cupo de la API',
      status: used >= 1 || watchDeferred > 0 ? 'critico' : 'aviso',
      detail: `${s.usage.operations} de ${s.usage.budget} operaciones hoy (día del Pacífico).${watchDeferred ? ` ${watchDeferred} operación${watchDeferred === 1 ? '' : 'es'} de vigilancia (latido, métricas o cambios) aplazada${watchDeferred === 1 ? '' : 's'} por cupo: la vigilancia va con retraso.` : ''}`,
      recommendation: watchDeferred ? 'Mira en Ajustes de Google Ads qué gastó el cupo hoy (pulsar «Descargar ahora» varias veces lo gasta); si se repite, sube el tope o pide el acceso Basic.' : 'Si se repite, sube el tope en Ajustes de Google Ads o pide el acceso Basic (los pasos 3-4 lo necesitan).'
    });
  // 30 nov 2026: la conexión «Conectar con Google» caducada (Google ya no acepta el permiso) deja todo ciego.
  if (settings.connectionKind === 'oauth' && settings.oauthStatus === 'caducada')
    checks.push({ key: 'ads-oauth', label: 'Google Ads: conexión con Google', status: 'critico', detail: settings.oauthError ?? 'La conexión con Google ha caducado.', recommendation: 'Ajustes de Google Ads → Conexión → «Reconectar». Si pasa cada 7 días, la app de Google Cloud está en modo «Prueba»: publícala (o hazla «Interna» si el proyecto es del Workspace de la agencia).' });
  if (settings.authMode === 'service_account' && settings.connectionKind !== 'oauth' && settings.credentialsAddedAt) {
    const age = Math.floor((now.getTime() - settings.credentialsAddedAt.getTime()) / 86_400_000);
    if (age >= 300) checks.push({ key: 'ads-clave', label: 'Google Ads: clave de la cuenta de servicio', status: 'aviso', detail: `La clave tiene ${age} días.`, recommendation: 'Crea una clave nueva en Google Cloud, pégala en Ajustes de Google Ads y borra la antigua en la consola.' });
  }
  if (settings.apiVersionSunset) {
    const left = daysBetween(now.toISOString().slice(0, 10), settings.apiVersionSunset);
    if (left <= 60) checks.push({ key: 'ads-version', label: 'Google Ads: versión de la API', status: left <= 14 ? 'critico' : 'aviso', detail: `La versión ${settings.apiVersion} se retira el ${settings.apiVersionSunset} (${left} días).`, recommendation: 'Hay que probar la versión nueva y cambiarla en Ajustes antes de esa fecha (GOO-07).' });
  }
  return checks;
}

/** ¿Alguna fuente que está fallando ahora lo hace por credencial, permiso o token, y con qué alcance? (R6c y B2). */
function credentialProblem(s: CoverageSummary): { global: boolean; accounts: string[] } | null {
  return credentialScope({
    mccError: s.mcc && s.mcc.health !== 'sana' ? s.mcc.lastError : null,
    accounts: s.accounts.map((a) => ({ name: a.name ?? a.customerId, errors: a.problems.map((p) => p.lastError) })),
    total: s.total
  });
}

/** B2 · texto de Salud para las cuentas sueltas que ya no son accesibles desde la MCC. */
function detachedText(names: string[]): string {
  if (!names.length) return '';
  const one = names.length === 1;
  return `${one ? `La cuenta ${names[0]} ya no es accesible` : `Las cuentas ${names.join(', ')} ya no son accesibles`} desde la MCC (¿desvinculada${one ? '' : 's'}?): si es así, deja de seguirla${one ? '' : 's'} en Google Ads → Cuentas.`;
}

/**
 * R6c · ante un error de credencial, permiso o token, encola «descubrir» ya (como mucho una vez por hora): si la clave cayó,
 * la lista de la MCC lo confirma y abre el aviso de agencia sin esperar a la descarga diaria. Sin red ni coste si no hay error.
 */
export async function rediscoverOnCredentialError(tenantId: string, now: Date = new Date()): Promise<boolean> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode !== 'service_account' || !settings.syncEnabled) return false;
  const states = await listSyncStates(tenantId);
  // B2: la misma condición que Salud: una cuenta suelta desvinculada no hace volver a descubrir cada hora.
  const failing = states.filter((st) => st.consecutiveFailures > 0);
  if (!failing.length) return false;
  const tracked = await listAccounts(tenantId, { trackedOnly: true, simulated: false });
  const scope = credentialScope({
    mccError: failing.find((st) => st.scopeKey === '' && st.source === 'descubrir')?.lastError ?? null,
    accounts: tracked.map((a) => ({ name: a.name ?? a.customerId, errors: failing.filter((st) => st.scopeKey === a.id).map((st) => st.lastError) })),
    total: tracked.length
  });
  if (!scope?.global) return false;
  const st = (settings.state ?? {}) as Record<string, unknown>;
  const last = typeof st.avisosRedescubrir === 'string' ? Date.parse(st.avisosRedescubrir) : 0;
  if (last && now.getTime() - last < 3_600_000) return false;
  await patchSettingsState(tenantId, { avisosRedescubrir: now.toISOString() });
  // Mismo tipo y clave que «Probar conexión» (lib/ads/actions.ts): si ya hay uno abierto, no se crea otro.
  await enqueueJob({ tenantId, kind: 'ads.descubrir', scopeType: 'cuenta', scopeId: null, priority: 4, dedupeKey: 'ads.descubrir:ahora' });
  return true;
}

/**
 * R6d · una vez al día: desde cuándo lleva cada regla de cada cuenta seguida sin poder comprobarse (en `state.avisosCiegas`).
 * Devuelve el resumen de las que llevan más de 7 días.
 */
export async function trackBlindRules(tenantId: string, today: string): Promise<{ rules: number; accounts: number }> {
  const settings = await getSettingsRow(tenantId);
  if (!settings) return { rules: 0, accounts: 0 };
  const st = (settings.state ?? {}) as Record<string, unknown>;
  const prev = (st.avisosCiegas && typeof st.avisosCiegas === 'object' ? st.avisosCiegas : {}) as Record<string, string>;
  if (st.avisosCiegasDia === today) return blindSummary(prev, today);
  const sim = settings.authMode === 'sim';
  const tracked = new Set((await listAccounts(tenantId, { trackedOnly: true, simulated: sim })).map((a) => a.id));
  const runs = (await listRuleRuns(tenantId)).filter((r) => r.accountId && tracked.has(r.accountId) && r.rule !== 'fuente_sin_datos').map((r) => ({ key: `${r.accountId}|${r.rule}`, outcome: r.outcome }));
  const next = updateBlindSince(prev, runs, today);
  await patchSettingsState(tenantId, { avisosCiegas: next, avisosCiegasDia: today });
  return blindSummary(next, today);
}

/** Tipos de trabajo de vigilancia: si alguno se aplaza por cupo, la herramienta se queda ciega (B3). */
const WATCH_KINDS = ['latido', 'metricas', 'cambios'] as const;

/**
 * R6a · la primera línea fija del parte del dueño (cuentas comprobadas, datos completos hasta ayer y cupo).
 * B3 (revisión de la tanda 3): «comprobada» = fuentes sanas **y** el día de ayer completo (a las 09:00 una pasada de las
 * 06:30 fallida aún deja la fuente «sana», con 16 h de margen); y el cupo, el del día del Pacífico que acaba de cerrar.
 */
export async function parteStatusLine(tenantId: string, now: Date = new Date()): Promise<string> {
  const s = await coverageSummary(tenantId, now);
  if (!s.configured) return 'Google Ads aún no está conectado.';
  let complete = 0;
  let checked = 0;
  const tz = new Map((await listAccounts(tenantId)).map((x) => [x.id, x.timeZone]));
  for (const a of s.accounts) {
    const y = addDays(zonedParts(now, tz.get(a.accountId) || 'Europe/Madrid').date, -1);
    const ok = windowCoverage(await coverageRows(a.accountId, y, y), y, y).complete;
    if (ok) complete++;
    if (ok && a.checked) checked++;
  }
  const prev = await getUsage(tenantId, addDays(pacificDay(now), -1));
  const deferredWatch = WATCH_KINDS.reduce((n, k) => n + (prev.byKind.aplazadas?.[k] ?? 0), 0);
  return statusLine({ syncEnabled: s.syncEnabled, total: s.total, checked, completeYesterday: complete, opsPctYesterday: (100 * prev.operations) / Math.max(1, s.usage.budget), deferredWatch });
}
