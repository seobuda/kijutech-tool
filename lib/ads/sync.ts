import 'server-only';

// Módulo Google Ads · descarga (paso 1; diseño §4). SOLO LECTURA de Google Ads.
//
//  - descubrir: cuentas bajo la MCC, alta o actualización y vínculo con la ficha del cliente (client_assets google_ads).
//  - estructura (diaria): cuenta, campañas, presupuestos, estrategias de cartera, programación, acciones de conversión,
//    políticas por grupo de anuncios, palabras rechazadas, URL de destino con gasto; versiones de configuración.
//  - métricas (cada 6 h, 10 días): campaña × día, conversiones por acción, CONSULTA DE CONTROL y cobertura por día
//    (cero frente a «sin dato», R5 G1) y foto de estado del día.
//  - cambios (cada 6 h): change_event desde el cursor menos 1 día, LIMIT 10.000 con continuación.
//  - latido (cada hora, 07:00-23:00 de la cuenta): hoy por horas (R5 G3).
//  - histórico: tramos de 90 días hacia atrás hasta `history_months`, sin parar en un tramo vacío.
// Cada fuente deja su estado en ads_sync_state (MED-00).
//
// Lote 3A «Cupo y descarga» (29 nov 2026; plan R1, R2, R5, R7 y N4):
//  - cada consulta lleva su clase de cupo (lib/ads/quota.ts); el histórico de los últimos 14 meses baja como «diaria» y el
//    antiguo como «fondo», con su propio tope de operaciones al día (aplazable: sigue cuando se reinicie el cupo);
//  - métricas en 3 pasadas por reloj de Madrid (06:30, 13:00 y 19:00) en vez de cada 6 h;
//  - lo diario pesado (auditoría, términos, señales, planificación y repaso) arranca en la ventana tras el reinicio del cupo;
//  - repaso semanal de conversiones tardías (días −45 a −11; una vez al mes, −90 a −46);
//  - consultas críticas con versión mínima de respaldo (sin cuotas ni conversiones por fecha de conversión);
//  - la sonda de compatibilidad es un trabajo propio (lib/ads/compat.ts), no va dentro de «descubrir».
import { addDays, classifyActor, coverageVerdict, gaqlDateTime, historyChunks, localToUtc, normalizeCustomerId, normalizeLandingUrl, pacificDay, SERVICE_HOURS, structureNeedsRetry, zonedParts, type AdsSource } from '@/lib/ads/rules';
import { maturePeriod } from '@/lib/ads/periodo';
import {
  CAMPAIGN_DATES_VARIANTS,
  followableAccounts,
  mergeBiddingStatus,
  mergeCampaignExtras,
  parseAdPolicies,
  parseBiddingStatus,
  parseCampaignDates,
  parseCampaignShareWindow,
  parseCampaignTargets,
  parseAdSchedules,
  parseBiddingStrategies,
  parseBudgets,
  parseCampaignDaily,
  parseCampaignHourly,
  parseCampaignStatus,
  parseCampaigns,
  parseChangeEvents,
  parseConversionActions,
  parseConversionDaily,
  parseCustomer,
  parseCustomerClients,
  parseCustomerDaily,
  parseLandingPages,
  Q,
  STRUCTURE_RESOURCE_TYPES,
  type AdsQuery,
  type ApiRow,
  type CriticalKey,
  type CriticalVariant
} from '@/lib/ads/queries';
import { AdsApiError, runQuery, runQueryVariants, type AdsConnection, type QuotaOpts } from '@/lib/ads/client';
import { discoverOAuthAccounts, isOAuthConn } from '@/lib/ads/oauth-discovery';
import { maybeProbeAfterDiscover, preferredDatesVariant, PROBE_JOB } from '@/lib/ads/compat';
import { BACKFILL_OPS_PER_DAY, DEFAULT_HISTORY_OPS_PER_DAY, firstRunInQuotaWindow, historyToEnqueue, QUOTA_WINDOW, quotaDayBounds, RECENT_HISTORY_DAYS } from '@/lib/ads/quota';
import { esCuentaNueva, quedaUrgente, type CursorMetricas } from '@/lib/ads/backfill-rules';
import { lastHourWithImpressions, pushLagSample } from '@/lib/ads/hourly-lag';
import { DQX, parseDetailDaily, parseDetailWindow, parseSegmentDaily } from '@/lib/ads/detail-queries';
import { effectiveDetailSince } from '@/lib/ads/perf-rules';
import * as detailStore from '@/lib/ads/detail-store';
import { connectionFor } from '@/lib/ads/settings';
import { checkLandings } from '@/lib/ads/landing';
import { syncSignals } from '@/lib/ads/signals';
import * as store from '@/lib/ads/store';
import { hasPolicyDay, updateCampaignStates } from '@/lib/ads/estado-store';
import { reportError } from '@/lib/core/errors';
import { disableSchedule, enqueueJob, ensureScheduleIfMissing, listSchedulesForScope, pauseSchedule, stableOffsetMinutes } from '@/lib/core/jobs';
import type { AdsAccount } from '@/lib/db/schema';
import type { CampaignInfo } from '@/lib/ads/queries';

export const ADS_JOB = {
  descubrir: 'ads.descubrir',
  estructura: 'ads.estructura',
  sincronizar: 'ads.sincronizar',
  cambios: 'ads.cambios',
  latido: 'ads.latido',
  // 24 dic 2026: estado de la cuenta, campañas y anuncios rechazados cada 3 horas (08:00-20:00 de la cuenta; lib/ads/cierre.ts).
  estado: 'ads.estado',
  historico: 'ads.historico',
  // Bloque 3 (3 dic): grupos, palabras y anuncios de 90 días bajo petición (relleno hacia atrás, de fondo).
  detalle90: 'ads.detalle_90',
  // Relleno de fondo (24 dic): meses anteriores de búsquedas y palabras, y lo que le falta a una cuenta nueva (backfill.ts).
  relleno: 'ads.relleno',
  // Paso 2: evaluación de las reglas (encolada al terminar métricas, latido y páginas) y comprobación de páginas de destino.
  evaluar: 'ads.evaluar',
  landing: 'ads.landing',
  // Paso 3: auditoría de higiene de entrada y su vigilancia diaria (lib/ads/audit.ts).
  auditar: 'ads.auditar',
  // Paso 4: lote de términos (descarga, cierre por historial, hallazgo 9 y lote; lib/ads/terms.ts).
  terminos: 'ads.terminos',
  // Paso 5: detalle de llamadas y formularios de Google (lib/ads/signals.ts).
  senales: 'ads.senales',
  // Paso 10 y final: planificación, aprendizaje y referencia del sector (lib/ads/plan.ts).
  planificar: 'ads.planificar',
  // Paso 6: diagnóstico con el porqué en modo sombra (lib/ads/diagnostics.ts), de toda la agencia a la vez.
  diagnostico: 'ads.diagnostico',
  // Lote 3A: repaso semanal de conversiones tardías (R5) y sonda de compatibilidad como trabajo propio (N4).
  repaso: 'ads.repaso',
  sonda: PROBE_JOB
} as const;

/** Procesos periódicos por cuenta de Ads (scopeType «cuenta», scopeId = id de ads_accounts) y su frecuencia. */
/** `clock`: el proceso no va por la cola periódica sino por reloj (métricas: 06:30, 13:00 y 19:00 de Madrid, lote 3A);
 *  su programación periódica, si existía, se apaga «por el sistema». `window`: su primera ejecución cae en la ventana
 *  que sigue al reinicio del cupo (09:15-12:15 de Madrid), nunca junto a la descarga de la mañana (R2). */
export const ACCOUNT_PROCESSES: { key: string; every: number; label: string; clock?: boolean; window?: boolean }[] = [
  { key: ADS_JOB.estructura, every: 1440, label: 'Google Ads: estructura, configuración, políticas y URL (diaria)' },
  { key: ADS_JOB.sincronizar, every: 360, clock: true, label: 'Google Ads: métricas de 10 días, cobertura y foto de estado (cierre de ayer, 06:30, 13:00 y 19:00)' },
  { key: ADS_JOB.cambios, every: 360, label: 'Google Ads: historial de cambios' },
  { key: ADS_JOB.latido, every: 60, label: 'Google Ads: latido horario (07:00-23:00 de la cuenta)' },
  { key: ADS_JOB.landing, every: 60, label: 'Google Ads: páginas de destino con gasto (07:00-23:00 de la cuenta)' },
  { key: ADS_JOB.auditar, every: 1440, window: true, label: 'Google Ads: auditoría de higiene (la de entrada y su vigilancia diaria)' },
  { key: ADS_JOB.terminos, every: 1440, window: true, label: 'Google Ads: términos de búsqueda, hallazgo 9 y lote de términos (según el nivel)' },
  { key: ADS_JOB.senales, every: 1440, window: true, label: 'Google Ads: detalle de llamadas y formularios de Google (paso 5, diaria)' },
  { key: ADS_JOB.planificar, every: 1440, window: true, label: 'Google Ads: planificación, nivel de calidad diario, simulaciones y aprendizaje (revisión según el nivel)' },
  { key: ADS_JOB.repaso, every: 10080, window: true, label: 'Google Ads: repaso semanal de conversiones tardías (días −45 a −11; una vez al mes, −90 a −46)' }
];

/** `noFollowUp`: no encolar la estructura tras un cambio estructural (la descarga completa ya la hace en la misma pasada;
 *  así un trabajador en marcha no la repite con su propio reloj mientras se descarga con uno fijo, paso 5). */
export type SyncCtx = { progress?:(step:import('@/lib/ads/refresh-steps').RefreshStep)=>Promise<void>; now?: Date; signal?: AbortSignal; heartbeat?: () => Promise<void>; noFollowUp?: boolean; quota?: QuotaOpts };

/** Opciones de runQuery con la clase de cupo que traiga el contexto (lote 3A). */
const qopts = (ctx: SyncCtx) => ({ now: ctx.now, signal: ctx.signal, ...(ctx.quota ?? {}) });

/** Lote 3A: tope de operaciones al día del histórico antiguo (ads_settings.state.historyOpsPerDay). */
export function historyOpsPerDay(state: Record<string, unknown>): number {
  const n = Number(state.historyOpsPerDay);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : DEFAULT_HISTORY_OPS_PER_DAY;
}

/**
 * Lote 3A (R7): consulta crítica con su versión mínima de respaldo. Prueba primero la completa (o la mínima si la completa
 * ya falló hoy, para no gastar una operación por pasada); pasa a la otra solo si Google dice «campo no reconocido». Con la
 * mínima, lo que no trae queda en null («sin dato») y se anota: en `ads_settings.state.minimalQueries` (lo enseña la
 * sonda en Ajustes) y en el cursor de la fuente de la cuenta. Cero operaciones de más cuando todo va bien.
 */
async function criticalRows(tenantId: string, acc: AdsAccount, conn: AdsConnection, key: CriticalKey, build: (v: CriticalVariant) => AdsQuery, ctx: SyncCtx, state: Record<string, unknown>): Promise<{ rows: ApiRow[]; minimal: boolean }> {
  const day = pacificDay(ctx.now ?? new Date());
  const flags = { ...((state.minimalQueries ?? {}) as Record<string, string>) };
  const order: CriticalVariant[] = flags[key] === day ? ['min', 'full'] : ['full', 'min'];
  const r = await runQueryVariants(conn, acc.customerId, order.map(build), qopts(ctx));
  const used = order[r.variant];
  const source: AdsSource = key === 'campaign_hourly' ? 'latido' : 'metricas';
  // La marca va por clave y de forma atómica (dos cuentas a la vez no se pisan; revisor, 29 nov).
  if (used === 'min' && flags[key] !== day) {
    await store.setMinimalQueryFlag(tenantId, key, day);
    state.minimalQueries = { ...flags, [key]: day };
  } else if (used === 'full' && flags[key]) {
    await store.setMinimalQueryFlag(tenantId, key, null);
    delete flags[key];
    state.minimalQueries = flags;
  }
  await store.mergeSyncCursor(tenantId, acc.id, source, { [`minimal_${key}`]: used === 'min' ? day : null });
  return { rows: r.rows, minimal: used === 'min' };
}

const DEFAULT_TZ = 'Europe/Madrid';
const tzOf = (a: AdsAccount) => a.timeZone || DEFAULT_TZ;

async function needConn(tenantId: string): Promise<{ conn: AdsConnection; agency: { domains: string[]; emails: string[] }; historyMonths: number; state: Record<string, unknown> }> {
  const { conn, reason, row } = await connectionFor(tenantId);
  if (!conn) throw new AdsApiError('auth', reason ?? 'Google Ads no está configurado.');
  return { conn, agency: { domains: row?.agencyEmailDomains ?? [], emails: row?.agencyUserEmails ?? [] }, historyMonths: row?.historyMonths ?? 37, state: (row?.state ?? {}) as Record<string, unknown> };
}

/**
 * Mejora D2: una consulta con campos dudosos, aislada. Si Google la rechaza (o falla la red tras los reintentos), devuelve
 * el error literal y la fuente sigue sana con lo demás; el cupo agotado sí corta (lo gestiona `tracked`), y un error
 * interno también (es un fallo del código, no de Google).
 */
async function isolated<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (!(e instanceof AdsApiError) || e.code === 'cupo_dia' || e.code === 'cupo_propio') throw e;
    return { ok: false, error: e.message };
  }
}

/** La versión de configuración de una campaña: sin el error de la consulta aislada (no es un cambio de la campaña). */
const campaignSnapshot = ({ datesError: _skip, targetsUnknown: _skip2, ...c }: CampaignInfo) => c;

async function needAccount(tenantId: string, accountId: string): Promise<AdsAccount> {
  const a = await store.getAccount(tenantId, accountId);
  if (!a) throw new Error('Esa cuenta de Google Ads ya no existe.');
  return a;
}

/**
 * Envoltorio de cada fuente: anota éxito o fallo en ads_sync_state. El cupo agotado no es un fallo del proceso (se para
 * hasta mañana y MED-00 lo dice). Un error interno va al registro central (área ads); los de Google los
 * avisa el hallazgo 15 (paso 2).
 */
async function tracked<T>(tenantId: string, accountId: string | null, source: AdsSource, fn: () => Promise<T>): Promise<T | { skipped: string }> {
  try {
    return await fn();
  } catch (e) {
    // Lo que se guarda (y ve un lector en la pantalla) es solo el mensaje en español de Google Ads; un error interno
    // (base de datos, código) se guarda con un texto genérico y el detalle va al registro de errores (revisor, 28 nov).
    const msg = e instanceof AdsApiError ? e.message : 'Error interno de la descarga (detalle en el registro de errores).';
    if (!(e instanceof AdsApiError)) reportError({ source: 'ads', area: source, tenantId, message: `Google Ads: error interno en la descarga de ${source}`, error: e, severity: 'error' });
    // El cupo agotado no es un fallo de la fuente: no suma fallos seguidos (si no, todo saldría «caído»).
    if (e instanceof AdsApiError && (e.code === 'cupo_dia' || e.code === 'cupo_propio')) {
      await store.markSyncNote(tenantId, accountId, source, msg);
      return { skipped: msg };
    }
    // Paso 2: los fallos repetidos de Google ya no van al registro de errores: los avisa el hallazgo 15 («nuestra fuente
    // está sin datos») para no avisar dos veces de la misma causa (diseño §5).
    await store.markSyncFail(tenantId, accountId, source, msg);
    throw e;
  }
}

// --- Descubrir cuentas y vincular con la ficha ------------------------------------------------------------------------

export async function discoverAccounts(tenantId: string, ctx: SyncCtx = {}): Promise<{ found: number; added: number; linked: number } | { skipped: string }> {
  return tracked(tenantId, null, 'descubrir', async () => {
    const { conn } = await needConn(tenantId);
    // 30 nov 2026: con «Conectar con Google» se refresca lo que ve el correo (y la ruta de cada cuenta) sin dar de alta
    // nada: las cuentas las elige una persona en «Elegir cuentas» (lib/ads/oauth-discovery.ts).
    if (isOAuthConn(conn)) {
      const r = await discoverOAuthAccounts(tenantId, { signal: ctx.signal, conn });
      await syncSchedules(tenantId);
      return { found: r.visible, added: 0, linked: conn.mode === 'sim' ? 0 : await linkAccountsToClients(tenantId) };
    }
    const all = parseCustomerClients(await runQuery(conn, conn.mccId, Q.customerClients(), qopts(ctx)));
    const list = followableAccounts(all).filter((c) => c.customerId !== conn.mccId);
    let added = 0;
    for (const c of list) {
      const r = await store.upsertAccount(tenantId, { customerId: c.customerId, name: c.name, currency: c.currency, timeZone: c.timeZone, status: c.status, isTest: c.test, simulated: conn.mode === 'sim' });
      if (r.created) added++;
    }
    const linked = conn.mode === 'sim' ? 0 : await linkAccountsToClients(tenantId);
    await store.markSyncOk(tenantId, null, 'descubrir');
    await syncSchedules(tenantId);
    // Mejora D2: con la primera cuenta (o tras cambiar la versión de la API), la sonda de compatibilidad. Lote 3A (N4): ya
    // no corre aquí dentro (65 consultas en un trabajo de 180 s): se encola como trabajo propio. Nunca tumba el descubrimiento.
    await maybeProbeAfterDiscover(tenantId, conn, list.length);
    return { found: list.length, added, linked };
  });
}

/**
 * Vínculo con la ficha (R5 menor 9): el id de cada activo «Google Ads» se normaliza a 10 dígitos; si dos fichas reclaman
 * la misma cuenta no se vincula y se anota; el vínculo manual se respeta; las cuentas simuladas nunca se vinculan.
 */
export async function linkAccountsToClients(tenantId: string): Promise<number> {
  const claims = new Map<string, Map<string, string>>();
  for (const a of await store.googleAdsAssets(tenantId)) {
    const id = normalizeCustomerId(a.value);
    if (!id) continue;
    (claims.get(id) ?? claims.set(id, new Map()).get(id)!).set(a.clientId, a.clientName);
  }
  let linked = 0;
  for (const acc of await store.listAccounts(tenantId, { simulated: false })) {
    if (acc.linkedBy === 'manual') continue;
    const who = claims.get(acc.customerId);
    if (who && who.size === 1) {
      const [clientId] = [...who.keys()];
      if (acc.clientId !== clientId || acc.linkedBy !== 'ficha' || acc.linkNote) await store.updateAccount(tenantId, acc.id, { clientId, linkedBy: 'ficha', linkNote: null });
      linked++;
    } else if (who && who.size > 1) {
      await store.updateAccount(tenantId, acc.id, { clientId: null, linkedBy: null, linkNote: `La reclaman varias fichas: ${[...who.values()].join(', ')}. Deja el id solo en la correcta o vincúlala a mano.` });
    } else if (acc.linkedBy === 'ficha' || acc.linkNote) {
      await store.updateAccount(tenantId, acc.id, { clientId: null, linkedBy: null, linkNote: null });
    }
  }
  return linked;
}

/**
 * Procesos de la cola: la MCC (descubrir) y, por cada cuenta seguida, estructura, métricas, cambios y latido. Las cuentas
 * que se dejan de seguir (o con la descarga apagada) se apagan «por el sistema»; las nuevas encolan su histórico.
 *
 * Cuenta nueva (24 dic): el primer día no espera a los horarios. Estructura y cambios salen en minutos, y las búsquedas y la
 * auditoría tienen una pasada suelta en la primera media hora; su programación diaria sigue en la ventana de siempre. Si no hay
 * cupo, cada consulta se rechaza por su clase y lo recoge esa programación: la vigilancia de las demás cuentas no lo nota.
 */
export async function syncSchedules(tenantId: string): Promise<void> {
  const row = await store.getSettingsRow(tenantId);
  const on = Boolean(row?.syncEnabled && row.authMode !== 'none' && (row.mccCustomerId || row.connectionKind === 'oauth'));
  const simulatedMode = row?.authMode === 'sim';
  if (on) await ensureScheduleIfMissing(tenantId, ADS_JOB.descubrir, '', 1440, new Date());
  else await disableSchedule(tenantId, ADS_JOB.descubrir, '', true);
  // Paso 6: el diagnóstico es de toda la agencia (PRO-09 mira todas las cuentas a la vez): un proceso con scopeId «».
  if (on) await ensureScheduleIfMissing(tenantId, ADS_JOB.diagnostico, '', 120, new Date());
  else await disableSchedule(tenantId, ADS_JOB.diagnostico, '', true);
  let usageToday: Awaited<ReturnType<typeof store.getUsage>> | undefined;
  const now = new Date();
  const late: { id: string; okAt: number }[] = [];
  let relleno: 'ya' | 'nueva' | 'fondo' | null = null;
  for (const acc of await store.listAccounts(tenantId)) {
    // En modo simulado solo se siguen las simuladas; con la credencial real, nunca las simuladas.
    const follow = on && acc.tracked && acc.simulated === simulatedMode;
    const existing = new Map((await listSchedulesForScope(tenantId, acc.id)).map((s) => [s.processKey, s]));
    for (const p of ACCOUNT_PROCESSES) {
      const s = existing.get(p.key);
      // Lote 3A: las métricas van por reloj (register.ts); la programación periódica que hubiera se apaga.
      if (!follow || p.clock) {
        if (s?.enabled) await disableSchedule(tenantId, p.key, acc.id, true);
        continue;
      }
      const alta = !existing.has(ADS_JOB.estructura);
      const first = alta && !p.window ? new Date(Date.now() + (1 + stableOffsetMinutes(`${p.key}:${acc.id}`, 5)) * 60_000) : p.window ? firstRunInQuotaWindow(new Date(), stableOffsetMinutes(`${p.key}:${acc.id}`, QUOTA_WINDOW.lengthMinutes)) : new Date(Date.now() + stableOffsetMinutes(`${p.key}:${acc.id}`, Math.min(p.every, 60)) * 60_000);
      if (!s) await ensureScheduleIfMissing(tenantId, p.key, acc.id, p.every, first);
      else if (!s.enabled && s.lastStatus === 'apagado') await pauseSchedule(tenantId, p.key, acc.id, { enabled: true });
    }
    if (follow) {
      // Lote 3A (revisor): una cuenta recién seguida no espera a la próxima pasada por reloj para tener sus métricas.
      const est = existing.get(ADS_JOB.estructura);
      if (!est || (!est.enabled && est.lastStatus === 'apagado')) {
        await enqueueJob({ tenantId, kind: ADS_JOB.sincronizar, payload: { accountId: acc.id }, scopeType: 'cuenta', scopeId: acc.id, priority: 5, dedupeKey: `${ADS_JOB.sincronizar}:${acc.id}:alta` });
      }
      // Cuenta nueva de verdad (nunca tuvo procesos): marca de alta y primera pasada de búsquedas y auditoría sin esperar a mañana.
      if (!est) {
        await store.mergeSyncCursor(tenantId, acc.id, 'metricas', { alta: { desde: now.toISOString() } });
        for (const [kind, minutos] of [[ADS_JOB.terminos, 5], [ADS_JOB.auditar, 20]] as const) {
          const runAt = new Date(now.getTime() + (minutos + stableOffsetMinutes(`${kind}:${acc.id}`, 10)) * 60_000);
          await enqueueJob({ tenantId, kind, payload: { accountId: acc.id, alta: 1 }, scopeType: 'cuenta', scopeId: acc.id, priority: 5, runAt, dedupeKey: `${kind}:${acc.id}:alta` });
        }
      }
      // Estructura perdida: solo si su proceso está en marcha (una pausa a mano se respeta) y no hay otra en la cola.
      if (est?.enabled && !(est.pausedUntil && est.pausedUntil > now)) {
        const st = await store.getSyncState(tenantId, acc.id, 'estructura');
        if (structureNeedsRetry(st, now) && !(await store.hasOpenJob(tenantId, ADS_JOB.estructura, acc.id))) late.push({ id: acc.id, okAt: st?.lastOkAt?.getTime() ?? 0 });
      }
      const h = await store.getSyncState(tenantId, acc.id, 'historico');
      const cur = (h?.cursor ?? {}) as { done?: boolean; months?: number; nextTo?: string; oldest?: string };
      // Con el tope del histórico antiguo ya gastado hoy, lo antiguo no se encola cada hora para que lo rechacen (revisor, 29 nov).
      // Lo reciente sale siempre: es la línea base de una cuenta nueva.
      const oldDone = ((usageToday ??= await store.getUsage(tenantId, pacificDay())).byKind.fondo?.historico ?? 0) >= historyOpsPerDay((row?.state ?? {}) as Record<string, unknown>);
      const tramo = historyToEnqueue(cur, { today: zonedParts(now, tzOf(acc)).date, months: row?.historyMonths ?? 37, oldCapSpent: oldDone });
      if (tramo) await enqueueHistory(tenantId, acc.id, tramo === 'reciente' ? 6 : 8);
      // Relleno de fondo: un solo trabajo para toda la agencia (abajo), si a alguna cuenta le queda algo.
      const m = (await store.getSyncState(tenantId, acc.id, 'metricas'))?.cursor as CursorMetricas | undefined;
      if (!est) relleno = relleno === 'ya' ? 'ya' : 'nueva';
      else if (esCuentaNueva(m, now) && quedaUrgente(m?.relleno)) relleno = 'ya';
      else if (!m?.relleno?.hecho) relleno ??= 'fondo';
    }
  }
  // El tope diario del relleno solo frena lo de fondo, no lo que le falta a una cuenta nueva. A las recién dadas de alta se les
  // deja un cuarto de hora para su primera descarga, de la que depende.
  if (relleno && !(relleno === 'fondo' && ((usageToday?.byKind.fondo?.relleno ?? 0) >= BACKFILL_OPS_PER_DAY)) && !(await store.hasOpenJob(tenantId, ADS_JOB.relleno, ''))) {
    await enqueueJob({ tenantId, kind: ADS_JOB.relleno, payload: {}, scopeType: 'cuenta', scopeId: '', priority: relleno === 'fondo' ? 9 : 6, runAt: new Date(now.getTime() + (relleno === 'nueva' ? 15 * 60_000 : 0)), dedupeKey: ADS_JOB.relleno });
  }
  // La más atrasada primero y por delante de lo demás: al reiniciarse el cupo sale antes que lo diario (09:15-12:15).
  for (const [i, { id }] of late.sort((x, y) => x.okAt - y.okAt).entries()) {
    await enqueueJob({ tenantId, kind: ADS_JOB.estructura, payload: { accountId: id }, scopeType: 'cuenta', scopeId: id, priority: 2, runAt: new Date(now.getTime() + i), dedupeKey: `${ADS_JOB.estructura}:${id}:repesca` });
  }
}

export async function enqueueHistory(tenantId: string, accountId: string, priority = 8): Promise<void> {
  // Una sola cadena del histórico por cuenta (la continuación lleva otra clave): si hay una abierta, no se encola otra.
  if (await store.hasOpenJob(tenantId, ADS_JOB.historico, accountId)) return;
  await enqueueJob({ tenantId, kind: ADS_JOB.historico, payload: { accountId }, scopeType: 'cuenta', scopeId: accountId, priority, dedupeKey: `${ADS_JOB.historico}:${accountId}` });
}

/** Encola ya la descarga de todas las cuentas seguidas («Descargar ahora» y la de las 06:30). */
export async function enqueueAccountSyncs(tenantId: string, kinds: string[] = [ADS_JOB.estructura, ADS_JOB.sincronizar, ADS_JOB.cambios, ADS_JOB.latido], tag = 'ahora'): Promise<number> {
  const row = await store.getSettingsRow(tenantId);
  const simulatedMode = row?.authMode === 'sim';
  let n = 0;
  for (const acc of await store.listAccounts(tenantId, { trackedOnly: true })) {
    if (acc.simulated !== simulatedMode) continue;
    for (const kind of kinds) {
      // E8 (P1-2): lo que pide una persona («Descargar ahora», tag «ahora») lleva `manual` en el trabajo para que no gaste
      // de la reserva de vigilancia: el registro de trabajos (lib/ads/register.ts, `manualQuota`) lo descarga con la clase
      // diaria en métricas, cambios y latido.
      const r = await enqueueJob({ tenantId, kind, payload: { accountId: acc.id, ...(tag === 'ahora' ? { manual: true } : {}) }, scopeType: 'cuenta', scopeId: acc.id, priority: 5, dedupeKey: `${kind}:${acc.id}:${tag}` });
      if (r.created) n++;
    }
  }
  return n;
}

// --- Estructura (diaria) ----------------------------------------------------------------------------------------------

export async function syncStructure(tenantId: string, accountId: string, ctx: SyncCtx = {}) {
  return tracked(tenantId, accountId, 'estructura', async () => {
    const { conn, state } = await needConn(tenantId);
    const acc = await needAccount(tenantId, accountId);
    const cid = acc.customerId;
    const run = (q: Parameters<typeof runQuery>[2]) => runQuery(conn, cid, q, qopts(ctx));
    const now = ctx.now ?? new Date();

    const customer = parseCustomer(await run(Q.customer()));
    if (customer) {
      await store.updateAccount(tenantId, accountId, { name: customer.name, currency: customer.currency, timeZone: customer.timeZone, status: customer.status, autoTagging: customer.autoTagging });
      await store.saveConfigVersion(tenantId, accountId, 'cuenta', cid, { ...customer });
    }
    const tz = customer?.timeZone || tzOf(acc);
    const today = zonedParts(now, tz).date;

    const strategies = parseBiddingStrategies(await run(Q.biddingStrategies()));
    for (const s of strategies) await store.saveConfigVersion(tenantId, accountId, 'estrategia', s.nativeId, { ...s });
    const budgets = parseBudgets(await run(Q.budgets()));
    await store.upsertBudgets(tenantId, accountId, budgets);
    for (const b of budgets) await store.saveConfigVersion(tenantId, accountId, 'presupuesto', b.nativeId, { ...b });
    const schedules = parseAdSchedules(await run(Q.adSchedules()));
    // Mejora D2: la consulta de campañas solo lleva campos seguros; fechas y objetivos van aparte, cada una con su error.
    const base = parseCampaigns(await run(Q.campaigns()));
    const preferred = preferredDatesVariant(state);
    const order = [preferred, ...CAMPAIGN_DATES_VARIANTS.filter((v) => v !== preferred)];
    const dates = await isolated(async () => parseCampaignDates((await runQueryVariants(conn, cid, order.map((v) => Q.campaignDates(v)), qopts(ctx))).rows));
    const targets = await isolated(async () => parseCampaignTargets(await run(Q.campaignTargets())));
    const previous = dates.ok && targets.ok ? undefined : await store.knownCampaignExtras(accountId);
    const campaigns = mergeCampaignExtras(base, { dates: dates.ok ? dates.data : null, datesError: dates.ok ? null : dates.error, targets: targets.ok ? targets.data : null }, previous);
    const ids = await store.upsertCampaigns(tenantId, accountId, campaigns, schedules, new Map(strategies.map((s) => [s.nativeId, { cpa: s.targetCpa, roas: s.targetRoas }])));
    for (const c of campaigns) await store.saveConfigVersion(tenantId, accountId, 'campana', c.nativeId, { ...campaignSnapshot(c), adSchedule: schedules.get(c.nativeId) ?? null });
    const actions = parseConversionActions(await run(Q.conversionActions()));
    await store.upsertConversionActions(tenantId, accountId, actions);
    for (const a of actions) await store.saveConfigVersion(tenantId, accountId, 'accion_conversion', a.resourceName, { ...a });
    await ctx.heartbeat?.();

    await ctx.progress?.('policies');
    const policies = parseAdPolicies(await run(Q.adPolicies()), await run(Q.keywordPolicies()));
    await store.upsertPolicyDaily(tenantId, accountId, today, policies, ids);

    // URL de destino con gasto en los 7 días cerrados (la campaña no tiene URL final: van por anuncio y expandidas).
    const from = addDays(today, -7);
    const to = addDays(today, -1);
    await ctx.progress?.('pages');
    const pages = parseLandingPages(await run(Q.landingPages(from, to)), await run(Q.expandedLandingPages(from, to)));
    const byUrl = new Map<string, { urlNormalized: string; url: string; origins: Set<string>; campaigns: Set<string>; cost: number; clicks: number }>();
    for (const p of pages) {
      const n = normalizeLandingUrl(p.url);
      if (!n) continue;
      const cur = byUrl.get(n) ?? byUrl.set(n, { urlNormalized: n, url: p.url, origins: new Set(), campaigns: new Set(), cost: 0, clicks: 0 }).get(n)!;
      cur.origins.add(p.origin);
      cur.campaigns.add(p.campaignNativeId);
      cur.cost += p.cost;
      cur.clicks += p.clicks;
    }
    await store.upsertLandingUrls(
      tenantId,
      accountId,
      [...byUrl.values()].map((u) => ({ urlNormalized: u.urlNormalized, url: u.url, origins: [...u.origins], campaignNativeIds: [...u.campaigns], cost7d: Math.round(u.cost * 100) / 100, clicks7d: u.clicks }))
    );
    await store.markSyncOk(tenantId, accountId, 'estructura', { lastDataDate: today });
    return { campaigns: campaigns.length, budgets: budgets.length, actions: actions.length, adGroups: policies.length, urls: byUrl.size };
  });
}

// --- Métricas, conversiones y cobertura -------------------------------------------------------------------------------

/** Tres consultas (campaña × día, conversiones por acción y control) y la cobertura de cada día del tramo. Las dos primeras,
 *  con su versión mínima de respaldo (lote 3A, R7). */
async function pullRange(tenantId: string, acc: AdsAccount, conn: AdsConnection, from: string, to: string, ctx: SyncCtx, state: Record<string, unknown>): Promise<{ rows: number; complete: string[] }> {
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(conn, acc.customerId, q, qopts(ctx));
  const dailyRes = await criticalRows(tenantId, acc, conn, 'campaign_daily', (v) => Q.campaignDaily(from, to, v), ctx, state);
  const daily = parseCampaignDaily(dailyRes.rows);
  const ids = await store.ensureCampaignStubs(tenantId, acc.id, daily);
  // Con la variante mínima, lo que no trae no pisa lo guardado (revisor, 29 nov): solo un día nuevo queda «sin dato».
  await store.upsertDailyCampaign(tenantId, acc.id, daily, ids, dailyRes.minimal);
  const convRes = await criticalRows(tenantId, acc, conn, 'conversion_daily', (v) => Q.conversionDaily(from, to, v), ctx, state);
  const conv = parseConversionDaily(convRes.rows);
  await store.ensureConversionActionStubs(tenantId, acc.id, conv.map((c) => c.conversionAction));
  await store.upsertDailyConversion(tenantId, acc.id, conv, ids, convRes.minimal);
  const control = parseCustomerDaily(await run(Q.customerDaily(from, to)));
  const syncedAt = ctx.now ?? new Date();
  const tz = tzOf(acc);
  const sums = new Map<string, { cost: number; impressions: number }>();
  for (const d of daily) {
    const s = sums.get(d.day) ?? sums.set(d.day, { cost: 0, impressions: 0 }).get(d.day)!;
    s.cost += d.cost;
    s.impressions += d.impressions;
  }
  const ctl = new Map(control.map((c) => [c.day, c]));
  const controlAnswered = control.length > 0;
  const coverage = [];
  const complete: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const rows = sums.get(day) ?? { cost: 0, impressions: 0 };
    rows.cost = Math.round(rows.cost * 100) / 100;
    // Sin fila de control ese día: solo cuenta como «cero» si el control respondió con filas para otros días de la ventana
    // (si vino vacío entero, no se distingue «sin impresiones» de «respuesta vacía»: el día queda sin comprobar).
    const real = ctl.get(day);
    const c = real ?? (controlAnswered ? { cost: 0, impressions: 0 } : null);
    const v = coverageVerdict({ day, timeZone: tz, syncedAt, control: c, rows });
    coverage.push({ day, complete: v.complete, controlCost: c?.cost ?? null, controlImpressions: c?.impressions ?? null, rowsCost: rows.cost, rowsImpressions: rows.impressions, note: v.note ?? (real ? null : 'sin fila de control: la cuenta no tuvo impresiones') });
    if (v.complete) complete.push(day);
  }
  await store.upsertCoverage(tenantId, acc.id, coverage);
  // Solo en los días comprobados (control cuadrado): una campaña con fila guardada que ya no sale ese día es 0 (Google
  // corrige días recientes). Si el control no cuadra, no se borra nada (revisor, 28 nov).
  await store.clearMissingDaily(acc.id, complete, new Set(daily.map((d) => `${d.nativeId}|${d.day}`)), ids);
  await store.clearMissingConversions(acc.id, complete, new Set(conv.map((c) => `${c.campaignNativeId}|${c.conversionAction}|${c.day}`)), ids);
  return { rows: daily.length, complete };
}

/** Lote 5A: hora local de la cuenta desde la que se hace la foto de la cuota (la pasada de las 13:00, con el día de ayer ya
 *  asentado). Si la cuenta aún no tiene ninguna foto, se hace en la primera pasada que llegue. */
export const SHARE_SNAPSHOT_FROM_HOUR = 12;

/**
 * Regla única de fechas (R2/D2): ventana madura de N días completos, sin los 2 últimos días cerrados (termina en hoy-3).
 * Con 7 y 30 días siempre debería existir; si no, es un fallo del código y no se piden fechas inventadas a Google.
 */
function matureWindow(days: 7 | 30, today: string) {
  const period = maturePeriod({ p: String(days) }, today).effective;
  if (!period) throw new Error(`Sin periodo maduro de ${days} días para ${today}`);
  return period;
}

/**
 * Lote 5A (D5): la cuota de impresiones de las ventanas maduras de 7 y 30 días (hasta hoy-3), tal y como la da Google (dos
 * operaciones al día por cuenta, clase de cupo «diaria», tipo «cuota»). La foto se guarda con el día de hoy y con las fechas
 * reales de su ventana; las fotos anteriores conservan las suyas. Una vez al día. Aislada: si Google rechaza la consulta, se queda
 * sin cupo o falla la red, se anota en el cursor de «métricas» y las pantallas agregan la cuota de los días (ponderada por
 * las elegibles). Un error interno sí sube (es un fallo del código).
 */
export async function snapshotShare(tenantId: string, acc: AdsAccount, conn: AdsConnection, today: string, ctx: SyncCtx = {}): Promise<{ saved: number } | { skipped: string }> {
  // «Una vez al día» se decide por el intento anotado en el cursor (revisor): una cuenta sin Búsqueda no deja filas y una
  // consulta rechazada tampoco; sin esto se repetiría en cada pasada.
  const tried = (((await store.getSyncState(tenantId, acc.id, 'metricas'))?.cursor ?? {}) as { share?: { day?: string } }).share?.day;
  if (tried === today) return { skipped: 'ya intentada hoy' };
  const last = await store.lastShareSnapshotDay(acc.id);
  if (last && zonedParts(ctx.now ?? new Date(), tzOf(acc)).hour < SHARE_SNAPSHOT_FROM_HOUR) return { skipped: 'se hace en la pasada de mediodía' };
  let saved = 0;
  let extraError: string | null = null;
  try {
    for (const days of [7, 30] as const) {
      const { from, to } = matureWindow(days, today);
      const rows = parseCampaignShareWindow(await runQuery(conn, acc.customerId, Q.campaignShareWindow(from, to, days), qopts(ctx)));
      // Las tres cuotas menos probadas, aparte: si fallan (o no cabe en el cupo), la cifra principal se guarda sin ellas.
      if (rows.length && !extraError) {
        try {
          const extra = new Map(parseCampaignShareWindow(await runQuery(conn, acc.customerId, Q.campaignShareExtra(from, to, days), qopts(ctx))).map((r) => [r.nativeId, r]));
          for (const r of rows) {
            const x = extra.get(r.nativeId);
            if (x) Object.assign(r, { absTop: x.absTop, exact: x.exact, clickShare: x.clickShare });
          }
        } catch (e) {
          if (!(e instanceof AdsApiError)) throw e;
          extraError = e.message.slice(0, 300);
        }
      }
      saved += await store.saveCampaignShare(tenantId, acc.id, today, days, from, to, rows);
    }
    await store.mergeSyncCursor(tenantId, acc.id, 'metricas', { share: { day: today, ok: true, error: null, extraError } });
    return { saved };
  } catch (e) {
    if (!(e instanceof AdsApiError)) throw e;
    await store.mergeSyncCursor(tenantId, acc.id, 'metricas', { share: { day: today, ok: false, error: e.message.slice(0, 300) } });
    return { skipped: e.message };
  }
}

/**
 * Rediseño E6: días que se piden la primera vez y, después, cada día (las conversiones tardías llegan en esos días).
 * R2 (cifras maduras): 32 hasta ayer = 30 días maduros + los 2 últimos, que aún reciben conversiones y no se comparan.
 */
export const DETAIL_FIRST_DAYS = 32;
export const DETAIL_REFRESH_DAYS = 4;
type DetailLevel = 'grupo' | 'palabra' | 'anuncio' | 'segmento';
/** Bloque 3 (3 dic): campaña × dispositivo × red, la primera vez 92 días (para comparar 30 días con los 30 anteriores ya). */
export const SEGMENT_FIRST_DAYS = 92;

/**
 * Rediseño E6: tramo que pide un nivel. Sin éxito previo, los últimos 32 días; con él, desde 3 días antes del último día
 * bueno (rellena los huecos si el nivel falló unos días) o los últimos 4, lo que empiece antes, y nunca más de 32.
 */
export function detailRange(today: string, lastOkTo: string | null | undefined): { from: string; to: string } {
  const to = addDays(today, -1);
  const floor = addDays(today, -DETAIL_FIRST_DAYS);
  if (!lastOkTo) return { from: floor, to };
  const refresh = addDays(today, -DETAIL_REFRESH_DAYS);
  const gap = addDays(lastOkTo, -3);
  const from = gap < refresh ? gap : refresh;
  return { from: from < floor ? floor : from, to };
}

/**
 * Rediseño E6 (docs/ads/REDISENO-ADS.md §9): rendimiento por grupo, palabra y anuncio, una vez al día por cuenta en la
 * pasada de mediodía (como la cuota; también la primera vez, para que la carga inicial de 32 días no caiga en la pasada de la
 * mañana). Cada nivel pide su tramo (detailRange) y recuerda su último día bueno. Las cuentas sin la marca
 * `matureWindowDays` = 32 vuelven a pedir los 32 días en los tres niveles hasta que los tres salgan bien en una misma
 * pasada (si alguno falla, se reintenta al día siguiente). Más la foto madura de 30 días (hasta hoy-3) de lo no sumable
 * por grupo y por palabra. Seis operaciones al día por cuenta, clase de cupo «diaria», tipo «detalle». TODO va aislado
 * (revisor E6): un error de Google se anota; un error interno (base de datos, traductor) se registra en el panel de errores
 * y también se anota; nunca tumba las métricas.
 */
export async function snapshotDetail(tenantId: string, acc: AdsAccount, conn: AdsConnection, today: string, ctx: SyncCtx = {}): Promise<{ saved: number; errors: Record<string, string> } | { skipped: string }> {
  // Una sola descarga de detalle por cuenta: la pasada normal y el relleno leen y reescriben la misma marca (`detail`).
  const turno = await detailStore.claimDetailTurn(tenantId, acc.id);
  if (!turno) return { skipped: DETAIL_BUSY };
  try {
    return await takeDetail(tenantId, acc, conn, today, ctx);
  } finally {
    await detailStore.releaseDetailTurn(tenantId, acc.id, turno).catch((e) => console.error('[ads] turno del detalle:', e instanceof Error ? e.message : e));
  }
}

async function takeDetail(tenantId: string, acc: AdsAccount, conn: AdsConnection, today: string, ctx: SyncCtx): Promise<{ saved: number; errors: Record<string, string> } | { skipped: string }> {
  const cursor = (((await store.getSyncState(tenantId, acc.id, 'metricas'))?.cursor ?? {}) as { detail?: { day?: string; since?: string | null; segmentSince?: string | null; matureWindowDays?: number; lastOk?: Partial<Record<DetailLevel, string>> } }).detail;
  if (!ctx.progress && cursor?.day === today) return { skipped: 'ya intentada hoy' };
  if (!ctx.progress && zonedParts(ctx.now ?? new Date(), tzOf(acc)).hour < SHARE_SNAPSHOT_FROM_HOUR) return { skipped: 'se hace en la pasada de mediodía' };
  const errors: Record<string, string> = {};
  const lastOk: Partial<Record<DetailLevel, string>> = { ...(cursor?.lastOk ?? {}) };
  let saved = 0;
  let since = cursor?.since ?? null;
  let segmentSince = cursor?.segmentSince ?? null;
  let matureWindowDays = cursor?.matureWindowDays;
  const needsMatureLoad = matureWindowDays !== DETAIL_FIRST_DAYS;
  const step = async (name: string, fn: () => Promise<number>): Promise<boolean> => {
    try {
      saved += await fn();
      return true;
    } catch (e) {
      if (e instanceof AdsApiError) errors[name] = e.message.slice(0, 300);
      else {
        errors[name] = 'error interno (ver el registro de errores)';
        reportError({ source: 'ads', area: 'metricas', tenantId, message: `Google Ads: error interno en grupos, palabras y anuncios (${name})`, error: e, severity: 'error' });
      }
      return false;
    }
  };
  const levels = [
    ['grupo', DQX.adGroupDaily],
    ['palabra', DQX.keywordDaily],
    ['anuncio', DQX.adDaily]
  ] as const;
  const okFroms: string[] = [];
  for (const [level, build] of levels) {
    await ctx.progress?.(level);
    const { from, to } = detailRange(today, needsMatureLoad ? null : lastOk[level]);
    const ok = await step(level, async () => {
      const { facts, entities } = parseDetailDaily(level, await runQuery(conn, acc.customerId, build(from, to), qopts(ctx)));
      await detailStore.upsertDetailEntities(tenantId, acc.id, entities);
      return detailStore.replaceDetailFacts(tenantId, acc.id, level, from, to, facts);
    });
    if (ok) {
      lastOk[level] = to;
      okFroms.push(from);
    }
  }
  // R2: la cobertura común y la marca solo avanzan si los tres niveles han salido bien en esta pasada. El segmento y las
  // ventanas llevan su propio estado y no la frenan.
  if (okFroms.length === levels.length) {
    const commonFrom = okFroms.reduce((a, b) => (a > b ? a : b));
    if (!since || commonFrom < since) since = commonFrom;
    matureWindowDays = DETAIL_FIRST_DAYS;
  }
  await ctx.progress?.('segments');
  // Bloque 3 (3 dic): campaña × dispositivo × red (una consulta), aislada como los demás niveles.
  {
    const r = lastOk.segmento ? detailRange(today, lastOk.segmento) : { from: addDays(today, -SEGMENT_FIRST_DAYS), to: addDays(today, -1) };
    const ok = await step('segmento', async () => detailStore.replaceSegmentFacts(tenantId, acc.id, r.from, r.to, parseSegmentDaily(await runQuery(conn, acc.customerId, DQX.segmentDaily(r.from, r.to), qopts(ctx)))));
    if (ok) {
      lastOk.segmento = r.to;
      // Revisor (bloque 3): desde cuándo cubre la descarga (no el primer día con impresiones, que puede ser posterior).
      if (!segmentSince || r.from < segmentSince) segmentSince = r.from;
    }
  }
  // La ventana se calcula dentro de cada paso: si faltara el periodo, el fallo queda aislado y anotado como los demás.
  await step('ventana_grupo', async () => {
    const { from, to } = matureWindow(30, today);
    return detailStore.saveDetailWindow(tenantId, acc.id, today, 30, from, to, parseDetailWindow('grupo', await runQuery(conn, acc.customerId, DQX.adGroupWindow(from, to, 30), qopts(ctx))));
  });
  await step('ventana_palabra', async () => {
    const { from, to } = matureWindow(30, today);
    return detailStore.saveDetailWindow(tenantId, acc.id, today, 30, from, to, parseDetailWindow('palabra', await runQuery(conn, acc.customerId, DQX.keywordWindow(from, to, 30), qopts(ctx))));
  });
  // `since`: desde cuándo hay cobertura común de grupo, palabra y anuncio. Sigue a null si la primera carga queda a medias,
  // aunque algún nivel ya tenga datos (su último día bueno está en `lastOk`).
  try {
    await store.mergeSyncCursor(tenantId, acc.id, 'metricas', { detail: { day: ctx.progress ? cursor?.day : today, ok: Object.keys(errors).length === 0, since, segmentSince, matureWindowDays, lastOk, errors } });
  } catch (e) {
    reportError({ source: 'ads', area: 'metricas', tenantId, message: 'Google Ads: no se pudo anotar la descarga de grupos, palabras y anuncios', error: e, severity: 'error' });
  }
  return { saved, errors };
}

export const DETAIL_BUSY = 'ya hay otra descarga de detalle de esta cuenta en marcha';

/** Bloque 3 (3 dic): días que cubre el relleno bajo petición (los 90 de Rendimiento y los 2 inmaduros del «¿por qué?»). */
export const DETAIL_BACKFILL_DAYS = 92;

/**
 * Relleno de grupos, palabras y anuncios hacia atrás hasta 92 días, bajo petición (botón de Rendimiento). Clase de cupo
 * «fondo» (no quita sitio a la vigilancia ni a lo diario). Pide solo lo que falta: de hoy − 92 al día antes de `since`.
 * Las piezas viejas solo se añaden si faltan (no pisan el nombre ni el estado de hoy). Si los tres niveles van bien,
 * `since` pasa a hoy − 92; si alguno falla, no se mueve y el error queda en el cursor.
 */
export async function backfillDetail(tenantId: string, accountId: string, ctx: SyncCtx = {}): Promise<{ done: boolean; reason?: string; saved?: number; errors?: Record<string, string> }> {
  // Revisor (bloque 3): sin `tracked`: un relleno opcional no cuenta como fallo de la fuente «métricas».
  const { conn } = await needConn(tenantId);
  const acc = await needAccount(tenantId, accountId);
  const today = zonedParts(ctx.now ?? new Date(), tzOf(acc)).date;
  const cursor = ((await store.getSyncState(tenantId, acc.id, 'metricas'))?.cursor ?? {}) as { detail?: { since?: string | null }; backfillSince?: string | null };
  const target = addDays(today, -DETAIL_BACKFILL_DAYS);
  const since = effectiveDetailSince(cursor);
  if (!since) return { done: false, reason: 'todavía no hay ninguna descarga de detalle: espera a la pasada de mediodía' };
  if (since <= target) return { done: true, reason: 'ya están los 90 días' };
  const to = addDays(since, -1);
  const opts = { ...qopts(ctx), cls: 'fondo' as const };
  const errors: Record<string, string> = {};
  let saved = 0;
  for (const [level, build] of [
    ['grupo', DQX.adGroupDaily],
    ['palabra', DQX.keywordDaily],
    ['anuncio', DQX.adDaily]
  ] as const) {
    try {
      const { facts, entities } = parseDetailDaily(level, await runQuery(conn, acc.customerId, build(target, to), opts));
      await detailStore.upsertDetailEntities(tenantId, acc.id, entities, { onlyMissing: true });
      saved += await detailStore.replaceDetailFacts(tenantId, acc.id, level, target, to, facts);
    } catch (e) {
      if (e instanceof AdsApiError) errors[level] = e.message.slice(0, 300);
      else {
        errors[level] = 'error interno (ver el registro de errores)';
        reportError({ source: 'ads', area: 'metricas', tenantId, message: `Google Ads: error interno en el relleno de 90 días (${level})`, error: e, severity: 'error' });
      }
    }
  }
  const ok = Object.keys(errors).length === 0;
  // Revisor (bloque 3): claves PROPIAS de primer nivel del cursor (mergeSyncCursor las mezcla de forma atómica); `detail`
  // es de la pasada de mediodía y no se toca (si no, una escritura pisaría a la otra).
  await store.mergeSyncCursor(tenantId, acc.id, 'metricas', { backfill: { at: new Date().toISOString(), ok, errors }, ...(ok ? { backfillSince: target } : {}) });
  return { done: ok, saved, errors };
}

/** Métricas de los últimos 10 días (Google corrige días recientes), cobertura y foto de estado del día. */
export async function syncMetrics(tenantId: string, accountId: string, ctx: SyncCtx = {}) {
  return tracked(tenantId, accountId, 'metricas', async () => {
    const { conn, state } = await needConn(tenantId);
    const acc = await needAccount(tenantId, accountId);
    const today = zonedParts(ctx.now ?? new Date(), tzOf(acc)).date;
    const r = await pullRange(tenantId, acc, conn, addDays(today, -9), today, ctx, state);
    // Mejora D2: el estado de Smart Bidding va aparte; si su campo falla, la foto de estado se guarda sin él.
    const bidding = await isolated(async () => parseBiddingStatus(await runQuery(conn, acc.customerId, Q.campaignBiddingStatus(), qopts(ctx))));
    const status = mergeBiddingStatus(parseCampaignStatus(await runQuery(conn, acc.customerId, Q.campaignStatus(), qopts(ctx))), bidding.ok ? bidding.data : null);
    const ids = await store.ensureCampaignStubs(tenantId, accountId, status);
    await store.upsertStatusDaily(tenantId, accountId, today, status, ids);
    // Lote 5A (D5): la foto diaria de la cuota de 7 y 30 días, aislada (nunca tumba las métricas).
    await snapshotShare(tenantId, acc, conn, today, ctx);
    // Rediseño E6: grupos, palabras y anuncios, aislado (nunca tumba las métricas; ni un error interno).
    const detail=await snapshotDetail(tenantId, acc, conn, today, ctx).catch((e) => reportError({ source: 'ads', area: 'metricas', tenantId, message: 'Google Ads: error interno en grupos, palabras y anuncios', error: e, severity: 'error' }));
    const lastComplete = r.complete.sort().pop() ?? null;
    // Lote 3A: la fuente se da por atrasada a las 16 h, no a las 12 (si falla el cierre, la noche deja un hueco de 11,5 h).
    await store.markSyncOk(tenantId, accountId, 'metricas', { lastDataDate: lastComplete, expectedEveryMinutes: METRICS_EXPECTED_MINUTES });
    const partial=!!ctx.progress && (!detail || !('errors' in detail) || Object.keys(detail.errors).length>0);
    return { rows: r.rows, completeDays: r.complete.length, campaignsWithStatus: status.length,...(partial?{partial:true}:{}) };
  });
}

/** Un tramo del histórico (90 días hacia atrás). Devuelve si ya terminó. */
export async function syncHistoryChunk(tenantId: string, accountId: string, ctx: SyncCtx = {}) {
  return tracked(tenantId, accountId, 'historico', async () => {
    const { conn, historyMonths, state: settingsState } = await needConn(tenantId);
    const acc = await needAccount(tenantId, accountId);
    const state = await store.getSyncState(tenantId, accountId, 'historico');
    let cursor = (state?.cursor ?? {}) as { nextTo?: string; done?: boolean; oldest?: string; chunks?: number; months?: number };
    // Si se sube «meses de histórico» después de terminar, se reabre desde donde se quedó (revisor, 28 nov).
    if (cursor.done && cursor.oldest && historyMonths > (cursor.months ?? 0)) cursor = { ...cursor, done: false, nextTo: addDays(cursor.oldest, -1) };
    if (cursor.done) return { done: true, chunks: cursor.chunks ?? 0 };
    const today = zonedParts(ctx.now ?? new Date(), tzOf(acc)).date;
    // Lo de los últimos 10 días lo trae la descarga de métricas; el histórico empieza justo antes.
    const latest = cursor.nextTo ?? addDays(today, -10);
    const chunks = historyChunks(addDays(today, -10), historyMonths);
    const oldest = chunks[chunks.length - 1].from;
    if (latest < oldest) {
      await store.markSyncOk(tenantId, accountId, 'historico', { cursor: { ...cursor, done: true, oldest, months: historyMonths } });
      return { done: true, chunks: cursor.chunks ?? 0 };
    }
    const from = addDays(latest, -89) < oldest ? oldest : addDays(latest, -89);
    // Lote 3A (R2): los 14 meses más recientes bajan al momento («diaria»: los necesitan las reglas y la línea base); el
    // resto, «de fondo» y con su tope de operaciones al día: si no cabe, se aplaza sin mover el cursor.
    const recent = latest > addDays(today, -10 - RECENT_HISTORY_DAYS);
    const quota: QuotaOpts = recent ? { kind: 'historico_reciente' } : { kind: 'historico', kindCap: historyOpsPerDay(settingsState) };
    const r = await pullRange(tenantId, acc, conn, from, latest, { ...ctx, quota }, settingsState);
    // No se para en un tramo vacío (un cliente de temporada puede tener meses parados): solo al llegar a history_months.
    const done = from <= oldest;
    const next = { nextTo: addDays(from, -1), done, oldest, chunks: (cursor.chunks ?? 0) + 1, months: historyMonths };
    await store.markSyncOk(tenantId, accountId, 'historico', { cursor: next, lastDataDate: from });
    return { done, chunks: next.chunks, rows: r.rows };
  });
}

// --- Repaso de conversiones tardías (lote 3A, R5) ---------------------------------------------------------------------

/** Lote 3A: con 3 pasadas al día, la fuente «métricas» se da por atrasada pasadas 16 h (2 × 480 min). */
export const METRICS_EXPECTED_MINUTES = 480;
/** Tramos del repaso: el semanal (−45 a −11) y el mensual (−90 a −46), este si aún no se hizo este mes. Puro. */
export function repasoRanges(today: string, deepDoneMonth: string | null): { weekly: { from: string; to: string }; deep: { from: string; to: string } | null; month: string } {
  const month = today.slice(0, 7);
  return { weekly: { from: addDays(today, -45), to: addDays(today, -11) }, deep: deepDoneMonth === month ? null : { from: addDays(today, -90), to: addDays(today, -46) }, month };
}

/**
 * Google atribuye la conversión al día del clic y la sigue corrigiendo durante la ventana de conversión (y las subidas del
 * CRM llegan días después). Las pasadas diarias piden 10 días y el histórico cada tramo una vez: sin esto, el cierre de mes
 * y el CPL de 30 días quedan por debajo de Google Ads. Vuelve a pedir los días −45 a −11 cada semana y, una vez al mes,
 * −90 a −46 (3 operaciones por tramo, clase «diaria»). Guarda en el cursor de «métricas» cuánto cambió (para saber si hay
 * que alargar la ventana). No toca la salud de la fuente: un fallo hace fallar el trabajo, no «métricas».
 */
export async function syncRepaso(tenantId: string, accountId: string, ctx: SyncCtx = {}) {
  const { conn, state } = await needConn(tenantId);
  const acc = await needAccount(tenantId, accountId);
  const today = zonedParts(ctx.now ?? new Date(), tzOf(acc)).date;
  const prev = ((await store.getSyncState(tenantId, accountId, 'metricas'))?.cursor ?? {}) as { repaso?: { deepMonth?: string | null } };
  const plan = repasoRanges(today, prev.repaso?.deepMonth ?? null);
  const q: SyncCtx = { ...ctx, quota: { kind: 'repaso' } };
  const out: { from: string; to: string; convBefore: number; convAfter: number; costBefore: number; costAfter: number }[] = [];
  let skipped: string | null = null;
  try {
    for (const range of [plan.weekly, ...(plan.deep ? [plan.deep] : [])]) {
      const before = await store.sumDaily(accountId, range.from, range.to);
      await pullRange(tenantId, acc, conn, range.from, range.to, q, state);
      const after = await store.sumDaily(accountId, range.from, range.to);
      out.push({ ...range, convBefore: before.conversions, convAfter: after.conversions, costBefore: before.cost, costAfter: after.cost });
      await ctx.heartbeat?.();
    }
  } catch (e) {
    if (!(e instanceof AdsApiError && (e.code === 'cupo_dia' || e.code === 'cupo_propio'))) throw e;
    skipped = e.message;
    // Aplazado por cupo: se vuelve a intentar en la ventana del próximo reinicio, no dentro de una semana (revisor, 29 nov).
    const runAt = firstRunInQuotaWindow(new Date((ctx.now ?? new Date()).getTime() + 4 * 3_600_000), stableOffsetMinutes(`${ADS_JOB.repaso}:${accountId}`, QUOTA_WINDOW.lengthMinutes));
    await enqueueJob({ tenantId, kind: ADS_JOB.repaso, payload: { accountId }, scopeType: 'cuenta', scopeId: accountId, priority: 7, runAt, dedupeKey: `${ADS_JOB.repaso}:${accountId}:aplazado` }).catch(() => undefined);
  }
  if (out.length) {
    const deepDone = Boolean(plan.deep) && out.length === 2;
    await store.mergeSyncCursor(tenantId, accountId, 'metricas', {
      repaso: { at: (ctx.now ?? new Date()).toISOString(), ranges: out, deepMonth: deepDone ? plan.month : (prev.repaso?.deepMonth ?? null) }
    });
  }
  const convDelta = Math.round(out.reduce((a, r) => a + r.convAfter - r.convBefore, 0) * 100) / 100;
  return skipped ? { skipped, ranges: out.length, convDelta } : { ranges: out.length, convDelta };
}

// --- Historial de cambios ---------------------------------------------------------------------------------------------

export async function syncChanges(tenantId: string, accountId: string, ctx: SyncCtx = {}) {
  return tracked(tenantId, accountId, 'cambios', async () => {
    const { conn, agency } = await needConn(tenantId);
    const acc = await needAccount(tenantId, accountId);
    const tz = tzOf(acc);
    const now = ctx.now ?? new Date();
    const state = await store.getSyncState(tenantId, accountId, 'cambios');
    const cursor = (state?.cursor ?? {}) as { lastLocal?: string };
    // La API solo da 30 días: se pide desde el cursor menos 1 día de solape, nunca más atrás de 29 días.
    const floor = gaqlDateTime(new Date(now.getTime() - 29 * 86_400_000), tz);
    const fromCursor = cursor.lastLocal ? gaqlDateTime(new Date((localToUtc(cursor.lastLocal, tz) ?? now).getTime() - 86_400_000), tz) : floor;
    let from = fromCursor < floor ? floor : fromCursor;
    const to = gaqlDateTime(now, tz);
    let inserted = 0;
    let lastLocal = cursor.lastLocal ?? null;
    let structural = false;
    for (let page = 0; page < 10; page++) {
      const rows = parseChangeEvents(await runQuery(conn, acc.customerId, Q.changeEvents(from, to), qopts(ctx)));
      const values = rows.flatMap((e) => {
        const at = localToUtc(e.changeAtLocal, tz);
        if (!at) return [];
        if (e.resourceType && STRUCTURE_RESOURCE_TYPES.has(e.resourceType)) structural = true;
        return [
          {
            tenantId,
            accountId,
            eventResourceName: e.eventResourceName.slice(0, 300),
            changeAt: at,
            changeAtLocal: e.changeAtLocal.slice(0, 32),
            userEmail: e.userEmail?.slice(0, 255) ?? null,
            clientType: e.clientType?.slice(0, 60) ?? null,
            actorClass: classifyActor(e.userEmail, e.clientType, agency),
            resourceType: e.resourceType?.slice(0, 60) ?? null,
            changedResource: e.changedResource?.slice(0, 300) ?? null,
            campaignNativeId: e.campaignNativeId,
            operation: e.operation?.slice(0, 20) ?? null,
            changedFields: e.changedFields.slice(0, 100),
            oldValue: e.oldValue,
            newValue: e.newValue
          }
        ];
      });
      inserted += await store.insertChangeEvents(values);
      const last = rows[rows.length - 1]?.changeAtLocal?.slice(0, 19);
      if (last && (!lastLocal || last > lastLocal)) lastLocal = last;
      // 10.000 filas: hay más; se sigue desde la última hora vista (la clave única deduplica el solape).
      if (rows.length < 10_000 || !last || last <= from) break;
      from = last;
    }
    if (structural && inserted > 0 && !ctx.noFollowUp) await enqueueJob({ tenantId, kind: ADS_JOB.estructura, payload: { accountId }, scopeType: 'cuenta', scopeId: accountId, priority: 6, dedupeKey: `${ADS_JOB.estructura}:${accountId}:cambio` });
    await store.markSyncOk(tenantId, accountId, 'cambios', { cursor: { lastLocal: lastLocal ?? to }, lastDataDate: (lastLocal ?? to).slice(0, 10) });
    return { inserted };
  });
}

// --- Latido horario ---------------------------------------------------------------------------------------------------

export async function syncHourly(tenantId: string, accountId: string, ctx: SyncCtx & { force?: boolean } = {}) {
  return tracked(tenantId, accountId, 'latido', async () => {
    const acc = await needAccount(tenantId, accountId);
    const local = zonedParts(ctx.now ?? new Date(), tzOf(acc));
    if (!ctx.force && (local.hour < SERVICE_HOURS.from || local.hour >= SERVICE_HOURS.to)) return { skipped: 'fuera del horario de servicio de la cuenta' };
    const { conn, state } = await needConn(tenantId);
    const rows = parseCampaignHourly((await criticalRows(tenantId, acc, conn, 'campaign_hourly', (v) => Q.campaignHourly(local.date, v), ctx, state)).rows);
    const ids = await store.ensureCampaignStubs(tenantId, accountId, rows);
    const n = await store.upsertHourly(tenantId, accountId, local.date, rows, ids);
    await store.purgeHourly(accountId, addDays(local.date, -60));
    // E9 (revisión de la tanda 3): cada latido guarda la hora de la consulta y la última hora de hoy con impresiones, para
    // medir el retraso real del dato horario (7 días; lo enseña Ajustes). Un fallo aquí no tumba el latido.
    await store
      .getSyncState(tenantId, accountId, 'latido')
      .then((st) => store.mergeSyncCursor(tenantId, accountId, 'latido', { lagSamples: pushLagSample((st?.cursor as { lagSamples?: unknown } | null)?.lagSamples, { now: ctx.now ?? new Date(), queryHour: local.hour, lastHour: lastHourWithImpressions(rows) }) }))
      .catch((e) => console.error('[ads] latido: muestra del retraso', e instanceof Error ? e.message : e));
    await store.markSyncOk(tenantId, accountId, 'latido', { lastDataDate: local.date });
    return { rows: n, hour: local.hour };
  });
}

// --- Cierre del día y estado cada 3 horas (24 dic 2026; los encola lib/ads/cierre.ts) ----------------------------------------

/**
 * Cierre de `day` (ayer) en cuanto acaba en el huso de la cuenta: las métricas de siempre, que lo dejan completo, y sus 24
 * horas (el último latido sale a las 22: la hora 22 quedaba a medias y la 23 no se guardaba). Las horas son un extra: si
 * fallan, el día sigue cerrado y no cuentan como fallo del latido.
 *
 * Sin cupo se repite UNA vez tras el reinicio, entero o solo las horas (`repesca`): el día ya está marcado como encolado y las
 * horas 22 y 23 no las pide nadie más. La repesca no pasa por `dueClose`, así que no la corta CLOSE_UNTIL_HOUR.
 */
export async function syncClose(tenantId: string, accountId: string, day: string, ctx: SyncCtx & { repesca?: 'todo' | 'horas' } = {}): Promise<Record<string, unknown>> {
  const aplazar = async (que: 'todo' | 'horas') => {
    if (ctx.repesca) return;
    const runAt = new Date(quotaDayBounds(ctx.now ?? new Date()).end.getTime() + (10 + stableOffsetMinutes(`${ADS_JOB.sincronizar}:${accountId}`, 15)) * 60_000);
    try {
      await enqueueJob({ tenantId, kind: ADS_JOB.sincronizar, payload: { accountId, cierre: day, repesca: que }, scopeType: 'cuenta', scopeId: accountId, priority: 4, maxAttempts: 2, runAt, dedupeKey: `${ADS_JOB.sincronizar}:${accountId}:cierre:${day}:aplazado` });
    } catch (e) {
      reportError({ source: 'ads', area: 'cierre', tenantId, message: 'Google Ads: no se pudo aplazar el cierre del día', error: e, severity: 'aviso' });
    }
  };
  const metrics: Record<string, unknown> = ctx.repesca === 'horas' ? {} : await syncMetrics(tenantId, accountId, ctx);
  if ('skipped' in metrics) {
    await aplazar('todo');
    return metrics;
  }
  try {
    const { conn, state } = await needConn(tenantId);
    const acc = await needAccount(tenantId, accountId);
    const rows = parseCampaignHourly((await criticalRows(tenantId, acc, conn, 'campaign_hourly', (v) => Q.campaignHourly(day, v), ctx, state)).rows);
    const ids = await store.ensureCampaignStubs(tenantId, accountId, rows);
    return { ...metrics, cierre: day, horas: await store.upsertHourly(tenantId, accountId, day, rows, ids) };
  } catch (e) {
    if (!(e instanceof AdsApiError)) reportError({ source: 'ads', area: 'latido', tenantId, message: 'Google Ads: error interno al guardar las horas de ayer', error: e, severity: 'aviso' });
    else if (e.code === 'cupo_dia' || e.code === 'cupo_propio') await aplazar('horas');
    return { ...metrics, cierre: day, horas: null };
  }
}

/**
 * Estado ligero: cuenta, campañas y anuncios rechazados (3 operaciones, clase vigilancia). No es la foto de estructura: no
 * mueve su marca de descarga ni toca presupuestos, pujas, fechas o versiones. Las palabras rechazadas solo se piden si aún no
 * hay foto de políticas de hoy: las reglas leen el último día guardado, y sin ellas las de ayer desaparecerían.
 */
export async function syncStatus(tenantId: string, accountId: string, ctx: SyncCtx = {}) {
  const { conn } = await needConn(tenantId);
  const acc = await needAccount(tenantId, accountId);
  const today = zonedParts(ctx.now ?? new Date(), tzOf(acc)).date;
  const run = (q: Parameters<typeof runQuery>[2]) => runQuery(conn, acc.customerId, q, qopts({ ...ctx, quota: { cls: 'vigilancia', kind: 'estado' } }));
  try {
    const customer = parseCustomer(await run(Q.customer()));
    if (customer?.status && customer.status !== acc.status) await store.updateAccount(tenantId, accountId, { status: customer.status });
    const status = parseCampaignStatus(await run(Q.campaignStatus()));
    const ids = await store.ensureCampaignStubs(tenantId, accountId, status);
    const changed = await updateCampaignStates(accountId, status);
    await store.upsertStatusDaily(tenantId, accountId, today, status, ids);
    const words = (await hasPolicyDay(accountId, today)) ? [] : await run(Q.keywordPolicies());
    const policies = parseAdPolicies(await run(Q.adPolicies()), words);
    await store.upsertPolicyDaily(tenantId, accountId, today, policies, ids);
    return { status: customer?.status ?? null, campaigns: status.length, changed, disapproved: policies.reduce((n, p) => n + p.adsDisapproved, 0) };
  } catch (e) {
    // Cupo agotado: no es un fallo; la pasada siguiente lo vuelve a mirar.
    if (e instanceof AdsApiError && (e.code === 'cupo_dia' || e.code === 'cupo_propio')) return { skipped: e.message };
    throw e;
  }
}

// --- Todo de una vez (pruebas y «Descargar ahora» en simulado) --------------------------------------------------------

/** Descarga completa de todas las cuentas seguidas, en este proceso. Para pruebas y verificación; la normal va por la cola. */
export async function runFullSync(tenantId: string, ctx: SyncCtx = {}): Promise<{ accounts: number; historyChunks: number; errors: string[] }> {
  const errors: string[] = [];
  const d = await discoverAccounts(tenantId, ctx).catch((e) => {
    errors.push(`descubrir: ${e instanceof Error ? e.message : e}`);
    return null;
  });
  if (!d) return { accounts: 0, historyChunks: 0, errors };
  const row = await store.getSettingsRow(tenantId);
  const simulatedMode = row?.authMode === 'sim';
  const accounts = (await store.listAccounts(tenantId, { trackedOnly: true })).filter((a) => a.simulated === simulatedMode);
  let historyChunksDone = 0;
  for (const a of accounts) {
    for (const [name, fn] of [
      ['estructura', () => syncStructure(tenantId, a.id, ctx)],
      ['metricas', () => syncMetrics(tenantId, a.id, ctx)],
      ['cambios', () => syncChanges(tenantId, a.id, { ...ctx, noFollowUp: true })],
      ['latido', () => syncHourly(tenantId, a.id, { ...ctx, force: true })],
      // Paso 2: páginas de destino (las simuladas nunca salen a internet).
      ['landing', () => checkLandings(tenantId, a.id, { force: true, now: ctx.now })],
      // Paso 5: llamadas y formularios de Google (y, en simulado, el cierre de ejemplo).
      ['senales', () => syncSignals(tenantId, a.id, ctx)]
    ] as const) {
      await (fn as () => Promise<unknown>)().catch((e) => errors.push(`${a.name ?? a.customerId} · ${name}: ${e instanceof Error ? e.message : e}`));
    }
    for (let i = 0; i < 30; i++) {
      const r = (await syncHistoryChunk(tenantId, a.id, ctx).catch((e) => {
        errors.push(`${a.name ?? a.customerId} · histórico: ${e instanceof Error ? e.message : e}`);
        return { done: true };
      })) as { done?: boolean; skipped?: string };
      historyChunksDone++;
      if (r.done || r.skipped) break;
    }
  }
  return { accounts: accounts.length, historyChunks: historyChunksDone, errors };
}
