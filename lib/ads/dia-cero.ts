import 'server-only';
import { countedFailures } from '@/lib/ads/compat-info';

// Módulo Google Ads · tanda 6, punto 6.3: el ensayo del día 0 (Ajustes → «Día de la cuenta real»). Lee lo que la
// herramienta ya sabe (conexión, sonda, cupo, cobertura, calibración, interruptores, fichas) y se lo pasa a las reglas puras
// de lib/ads/dia-cero-rules.ts. Las marcas de los pasos que solo puede comprobar una persona se guardan en
// `ads_settings.state.diaCero` (o `diaCeroSim` en modo simulado, para que el ensayo no deje marcas en la cuenta real), con
// una sola sentencia por marca (jsonb_set), sin migración. Funciones internas: quien llama ya comprobó el permiso admin.
// Sin red: no llama a Google ni a ClickUp (el gestor sale de la caché de la fuente de trabajo).
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { addDays, pacificDay, zonedParts } from '@/lib/ads/rules';
import { coverageRows, getSettingsRow, listAccounts, listSyncStates } from '@/lib/ads/store';
import { latestGoal } from '@/lib/ads/findings-store';
import { readCompat } from '@/lib/ads/compat';
import { quotaView } from '@/lib/ads/quota-view';
import { loadCalibration } from '@/lib/ads/calibration-store';
import { accountLoad } from '@/lib/ads/replay';
import { diagnosisState } from '@/lib/ads/diagnostics';
import { getWriteSettings } from '@/lib/ads/write-store';
import { holidayRegionFor } from '@/lib/ads/diagnosis-store';
import { routingContext } from '@/lib/ads/avisos';
import { columnPeople, missingParts } from '@/lib/ads/avisos-rules';
import { teamDirectory } from '@/lib/core/capabilities';
import { usefulnessView } from '@/lib/ads/usefulness';
import { DEEP_LINK_VERIFIED } from '@/lib/ads/links';
import { ALL_STEP_IDS, dayZeroSteps, dayZeroSummary, MANUAL_STEP_IDS, purgeEnabledOf, type DayZeroFacts, type DayZeroStep, type DayZeroSummary } from '@/lib/ads/dia-cero-rules';

type Marks = Record<string, { at: string; by: string }>;
const stateKey = (simulated: boolean) => (simulated ? 'diaCeroSim' : 'diaCero');

/** Las marcas guardadas del modo actual (solo pasos conocidos y con forma válida). */
export function readMarks(state: unknown, simulated: boolean): Marks {
  const raw = (state as Record<string, unknown> | null | undefined)?.[stateKey(simulated)];
  const out: Marks = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const m = v as { at?: unknown; by?: unknown };
    if (ALL_STEP_IDS.includes(k) && typeof m?.at === 'string' && typeof m?.by === 'string') out[k] = { at: m.at, by: m.by };
  }
  return out;
}

/** «BASE_URL» → solo el servidor (https://herramienta.ejemplo → herramienta.ejemplo), o null si no es una dirección. */
export function baseUrlHost(v: string | null | undefined): string | null {
  try {
    const u = new URL(String(v ?? '').trim());
    return /^https?:$/.test(u.protocol) && u.host ? u.host : null;
  } catch {
    return null;
  }
}

/** Lo que la herramienta sabe hoy para la lista del día 0. Cada parte que falla se queda en «pendiente», no rompe la pantalla. */
export async function dayZeroFacts(tenantId: string, now: Date = new Date()): Promise<DayZeroFacts> {
  const row = await getSettingsRow(tenantId);
  const simulated = row?.authMode === 'sim';
  const all = (await listAccounts(tenantId)).filter((a) => a.simulated === simulated);
  const tracked = all.filter((a) => a.tracked);
  const ctx = await routingContext(tenantId).catch(() => null);
  const trackedFacts: DayZeroFacts['tracked'] = [];
  for (const a of tracked.slice(0, 60)) {
    const goal = a.clientId ? await latestGoal(tenantId, a.clientId).catch(() => null) : null;
    const gestor = simulated || !ctx ? null : Boolean((await ctx.options(a.clientId))?.defaults.assigneeId);
    const region = simulated ? { region: null, source: '' } : await holidayRegionFor(tenantId, a);
    trackedFacts.push({ name: a.name ?? a.customerId, hasClient: Boolean(a.clientId), hasGestor: gestor, hasCpl: Boolean(goal?.cplMax), region: region.region, regionFromFicha: Boolean(region.region) && /ficha/.test(region.source) });
  }
  const dir = teamDirectory();
  const people = ctx && dir ? columnPeople([...ctx.people.values()], process.env.OPS_TEST_EMAIL).map((p) => ({ name: p.name, missing: missingParts(p) })) : null;
  const write = await getWriteSettings(tenantId).catch(() => null);
  const st = (row?.state ?? {}) as { lastTest?: { at?: string; ok?: boolean; message?: string; mode?: unknown }; purgeChanged?: { at?: unknown; by?: unknown } };
  const compat = readCompat(row?.state);
  const results = compat?.results ?? [];
  const quota = await quotaView(tenantId, now).catch(() => null);
  const yesterday = addDays(pacificDay(now), -1);
  const states = await listSyncStates(tenantId).catch(() => []);
  const okIn = (src: string) => tracked.filter((a) => states.some((s) => s.accountId === a.id && s.source === src && s.lastOkAt)).length;
  const coverage: DayZeroFacts['coverage'] = [];
  for (const a of tracked.slice(0, 60)) {
    const today = zonedParts(now, a.timeZone || 'Europe/Madrid').date;
    const rows = await coverageRows(a.id, addDays(today, -14), addDays(today, -1)).catch(() => []);
    if (rows.length) coverage.push({ name: a.name ?? a.customerId, incomplete: rows.filter((r) => !r.complete).length, days: rows.length });
  }
  const cal = await loadCalibration(tenantId).catch(() => null);
  const calOk = (cal?.accounts ?? []).filter((a) => !a.error);
  // Lote final: respuestas de Hoy por tipo (sombra) para «cuándo se enciende cada cosa». Si falla, esos pasos quedan pendientes.
  const useful = await usefulnessView(tenantId, now).catch(() => null);
  const yRow = quota?.days.find((d) => d.day === yesterday);
  return {
    simulated,
    authMode: (row?.authMode as DayZeroFacts['authMode']) ?? 'none',
    hasCredentials: Boolean(row?.credentialsEncrypted) || simulated || Boolean(row?.connectionKind === 'oauth' && row.oauthEmail),
    connectionKind: simulated ? 'sim' : row?.connectionKind === 'oauth' && row.oauthEmail ? 'oauth' : row?.credentialsEncrypted ? 'service_account' : 'none',
    oauthEmail: row?.connectionKind === 'oauth' ? (row.oauthEmail ?? null) : null,
    hasDeveloperToken: Boolean(row?.developerTokenEncrypted),
    baseUrlHost: baseUrlHost(process.env.BASE_URL),
    lastTest:
      st.lastTest && typeof st.lastTest.at === 'string'
        ? { at: st.lastTest.at, ok: Boolean(st.lastTest.ok), message: String(st.lastTest.message ?? '').slice(0, 300), mode: st.lastTest.mode === 'sim' || st.lastTest.mode === 'service_account' || st.lastTest.mode === 'oauth' ? st.lastTest.mode : null }
        : null,
    accounts: { total: all.length, tracked: tracked.length, missingCurrencyOrTz: all.filter((a) => !a.currency || !a.timeZone).length },
    tracked: trackedFacts,
    agencyDomains: (row?.agencyEmailDomains ?? []).length,
    agencyEmails: (row?.agencyUserEmails ?? []).length,
    switches: {
      alertsEnabled: Boolean(row?.alertsEnabled),
      writesEnabled: Boolean(write?.writesEnabled),
      negativesEnabled: Boolean(write?.negativesEnabled),
      pauseEnabled: Boolean(write?.pauseEnabled),
      diagnosisEnabled: Boolean(diagnosisState(row).enabled),
      autoTasks: (ctx?.cfg.tasks ?? []).filter((t) => t.mode === 'automatica').length,
      opsBudget: row?.dailyOpsBudget ?? 2500
    },
    people,
    compat: compat
      ? {
          at: compat.at,
          mode: compat.mode,
          complete: compat.complete,
          inProgress: Boolean(compat.inProgress),
          critical: results.filter((r) => r.critical).length,
          criticalFailed: results.filter((r) => r.critical && r.ok === false).map((r) => r.id),
          failed: countedFailures(results).filter((r) => !r.critical).map((r) => r.id),
          passedNoRows: results.filter((r) => r.ok === true && !r.rows).length,
          datesVariant: compat.preferred?.campaign_dates ?? null
        }
      : null,
    firstPass: { withStructure: okIn('estructura'), withMetrics: okIn('metricas') },
    usage: {
      todayOps: quota?.forecast.used ?? 0,
      todayTop: (quota?.classes ?? [])
        .flatMap((c) => c.kinds)
        .sort((a, b) => b.n - a.n)
        .slice(0, 4)
        .map((k) => ({ label: k.label, n: k.n })),
      yesterdayOps: yRow?.operations ?? null,
      // Fable D1: sin la clase «fondo» (histórico y sonda), que es lo que cuesta el día normal.
      todayRegimeOps: (quota?.classes ?? []).filter((c) => c.cls !== 'fondo').reduce((s, c) => s + c.used, 0),
      yesterdayRegimeOps: yRow ? yRow.vigilancia + yRow.diaria : null
    },
    historyPending: quota?.historyPending ?? 0,
    coverage,
    calibration: cal ? { at: cal.at, mode: cal.mode, accounts: calOk.length, withinTarget: calOk.filter((a) => accountLoad(a).ok).length } : null,
    marks: readMarks(row?.state, simulated),
    purge: { enabled: purgeEnabledOf(row?.state), at: typeof st.purgeChanged?.at === 'string' ? st.purgeChanged.at : null, by: typeof st.purgeChanged?.by === 'string' ? st.purgeChanged.by : null },
    deepLinkVerified: DEEP_LINK_VERIFIED,
    routing: ctx ? { routedKinds: [...new Set(ctx.cfg.routes.map((r) => r.kind))], taskModes: Object.fromEntries(ctx.cfg.tasks.map((t) => [t.kind, t.mode])) } : null,
    shadow: useful ? useful.kinds.map((k) => ({ kind: k.kind, label: k.label, n: k.n, decided: k.decided, useful: k.useful, noise: k.ruido, sinRespuesta: k.sinRespuesta })) : null
  };
}

export type DayZeroView = { simulated: boolean; steps: DayZeroStep[]; summary: DayZeroSummary; generatedAt: string };

/** Lo que enseña Ajustes → «Día de la cuenta real». */
export async function dayZeroView(tenantId: string, now: Date = new Date()): Promise<DayZeroView> {
  const facts = await dayZeroFacts(tenantId, now);
  const steps = dayZeroSteps(facts);
  return { simulated: facts.simulated, steps, summary: dayZeroSummary(steps), generatedAt: now.toISOString() };
}

export class DayZeroError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

/**
 * Marca (o desmarca) un paso que solo puede comprobar una persona. Una sola sentencia: `jsonb_set` dentro de la clave del
 * modo actual (no pisa otras marcas ni otras claves del estado). Los pasos que calcula la herramienta no se marcan.
 */
export async function markDayZeroStep(tenantId: string, stepId: string, done: boolean, by: string, now: Date = new Date()): Promise<void> {
  if (!MANUAL_STEP_IDS.includes(stepId)) throw new DayZeroError('Ese paso lo comprueba la herramienta sola: no se marca a mano.');
  const row = await getSettingsRow(tenantId);
  if (!row || row.authMode === 'none') throw new DayZeroError('Primero conecta Google Ads (o el modo simulado) en Ajustes.');
  const key = stateKey(row.authMode === 'sim');
  if (done) {
    const mark = JSON.stringify({ at: now.toISOString(), by: by.slice(0, 120) });
    await db.execute(sql`UPDATE ads_settings SET state = jsonb_set(jsonb_set(coalesce(state, '{}'::jsonb), ${`{${key}}`}::text[], coalesce(state->${key}, '{}'::jsonb)), ${`{${key},${stepId}}`}::text[], ${mark}::jsonb), updated_at = now() WHERE tenant_id = ${tenantId}`);
  } else {
    await db.execute(sql`UPDATE ads_settings SET state = coalesce(state, '{}'::jsonb) #- ${`{${key},${stepId}}`}::text[], updated_at = now() WHERE tenant_id = ${tenantId}`);
  }
}

/**
 * Lote final (R11 de la tanda 6): enciende o apaga las dos purgas semanales (políticas por grupo y día y entregas de avisos).
 * Apagadas por defecto: borran filas y eso es decisión de Enric. Solo guarda el interruptor y quién y cuándo (una sentencia,
 * sin pisar otras claves del estado); la limpieza semanal lo relee cada vez (lib/ads/register.ts).
 */
export async function setPurgeEnabled(tenantId: string, on: boolean, by: string, now: Date = new Date()): Promise<void> {
  const row = await getSettingsRow(tenantId);
  if (!row) throw new DayZeroError('Primero conecta Google Ads (o el modo simulado) en Ajustes.');
  const patch = JSON.stringify({ purgeEnabled: on, purgeChanged: { at: now.toISOString(), by: by.slice(0, 120) } });
  await db.execute(sql`UPDATE ads_settings SET state = coalesce(state, '{}'::jsonb) || ${patch}::jsonb, updated_at = now() WHERE tenant_id = ${tenantId}`);
}

/** ¿Purga la limpieza semanal? Se relee en cada pasada (si no hay fila o falla la lectura, no se purga). */
export async function adsPurgeOn(tenantId: string): Promise<boolean> {
  try {
    return purgeEnabledOf((await getSettingsRow(tenantId))?.state);
  } catch {
    return false;
  }
}
