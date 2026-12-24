import 'server-only';

// Módulo Google Ads · paso 6: el diagnóstico con el porqué, en modo sombra (diseño «Paso diagnostico»). Sin llamadas a
// Google salvo la curva de madurez (1 operación de lectura por cuenta y semana). Por cada pasada (trabajo
// «ads.diagnostico», cada 2 h; solo hace algo con datos nuevos):
//   1. Foto de cada cuenta seguida: métricas con la cuota (ext), conversiones por acción, cambios, estados, calendario
//      (Google, festivos, cierres, negocio del cliente: ads_diag_events, el calendario del núcleo vía externalEvents() y,
//      en simulado, el de sim.ts), hallazgos abiertos de las otras reglas (hechos) y curva de madurez.
//   2. Detección en todas (PRO-02, PRO-03) → cuántas tienen anomalía hoy (PRO-09, causa común).
//   3. Árbol completo de cada una (lib/ads/diagnosis.ts) → ads_diagnoses (lo que habría avisado).
//   4. Interruptor (ads_settings.state.diagnosis.enabled, admin): apagado = SOMBRA, nada sale ni se ve en Hoy; encendido =
//      hallazgo 13 «caida_leads» con su ciclo de vida normal (findings.applyRuleResults).
//   5. Una vez por semana, la calibración con 90 días de histórico (propuesta de umbral, nunca automática).
import { addDays, daysBetween, sourceHealth, zonedParts, type SourceHealth } from '@/lib/ads/rules';
import { CONV_MATURE_HOUR, lastConvDay } from '@/lib/ads/cierre-rules';
import { calibrateDiagnosis, detect, diagnose, factConfidence, HARD_FACT_KINDS, lagCurve, type Calibration, type DiagEvent, type DiagInput, type Diagnosis } from '@/lib/ads/diagnosis';
import { DQ, parseConversionLag } from '@/lib/ads/diagnosis-queries';
import * as ds from '@/lib/ads/diagnosis-store';
import * as fs from '@/lib/ads/findings-store';
import { applyRuleResults, thresholdsOf } from '@/lib/ads/findings';
import { getSettingsRow, listAccounts, listSyncStates } from '@/lib/ads/store';
import { connectionFor } from '@/lib/ads/settings';
import { AdsApiError, runQuery } from '@/lib/ads/client';
import { reportError } from '@/lib/core/errors';
import type { FindingDraft, RuleResult } from '@/lib/ads/finding-rules';
import { fraseAno, veredictoAno } from '@/lib/ads/ano-pasado';
import { haceUnAno } from '@/lib/ads/ano-pasado-datos';
import { palabras } from '@/lib/ads/cuenta-v2';
import { isInflatedMeasurement } from '@/lib/ads/medicion-rama';
import type { AdsAccount, AdsSettingsRow, AdsSyncStateRow } from '@/lib/db/schema';
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';

const DEFAULT_TZ = 'Europe/Madrid';
/** Días de historia que se cargan: 90 de calibración + hasta 26 semanas de línea base + la semana. */
const HISTORY_DAYS = 290;
const LAG_EVERY_DAYS = 7;
const CALIBRATE_EVERY_DAYS = 7;

export type DiagnosisState = {
  enabled?: boolean;
  enabledAt?: string | null;
  enabledBy?: string | null;
  lastRunAt?: string | null;
  calibration?: Calibration | null;
};
export const diagnosisState = (row: AdsSettingsRow | null): DiagnosisState => ((row?.state as { diagnosis?: DiagnosisState } | undefined)?.diagnosis ?? {}) as DiagnosisState;

/** Fusiona solo las claves dadas dentro de state.diagnosis, en la base (sin pisar lo que otra pasada o el interruptor escribió). */
async function patchDiagnosisState(tenantId: string, patch: Partial<DiagnosisState>): Promise<void> {
  await db.execute(sql`UPDATE ads_settings SET state = jsonb_set(coalesce(state, '{}'::jsonb), '{diagnosis}', coalesce(state->'diagnosis', '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb), updated_at = now() WHERE tenant_id = ${tenantId}`);
}
/** ¿Está encendido el hallazgo 13 ahora mismo? (se relee en cada cuenta: el interruptor puede cambiar durante la pasada). */
async function enabledNow(tenantId: string): Promise<boolean> {
  return Boolean(diagnosisState(await getSettingsRow(tenantId)).enabled);
}

/** Enciende o apaga el hallazgo 13 (admin). Al apagarlo, los hallazgos 13 vivos se cierran: vuelve a la sombra. */
export async function setDiagnosisEnabled(tenantId: string, on: boolean, who: string): Promise<void> {
  await patchDiagnosisState(tenantId, { enabled: on, enabledAt: new Date().toISOString(), enabledBy: who });
  if (!on) {
    for (const f of await fs.listFindings(tenantId)) if (f.kind === 'caida_leads' && (f.status === 'abierto' || f.status === 'silenciado')) await fs.updateFinding(tenantId, f.id, { status: 'resuelto', resolvedAt: new Date() });
  }
}

/** Guarda la última calibración (con su propuesta; la aplica un administrador, APR-07). */
export async function saveCalibration(tenantId: string, calibration: Calibration): Promise<void> {
  await patchDiagnosisState(tenantId, { calibration });
}

const healthOf = (states: AdsSyncStateRow[], accountId: string, now: Date, hour: number): DiagInput['health'] => {
  const out: DiagInput['health'] = {};
  for (const src of ['metricas', 'estructura', 'cambios'] as const) {
    const st = states.find((s) => s.scopeKey === accountId && s.source === src);
    out[src] = sourceHealth(st ? { source: src, lastOkAt: st.lastOkAt, consecutiveFailures: st.consecutiveFailures, expectedEveryMinutes: st.expectedEveryMinutes } : null, now, { localHour: hour }).health as SourceHealth;
  }
  return out;
};

/** Curva de madurez de la cuenta: se pide a Google una vez por semana (1 operación de lectura). Sin ella, plana. */
async function refreshLag(tenantId: string, acc: AdsAccount, today: string, now: Date): Promise<void> {
  const rows = await ds.lagRows(acc.id);
  const fresh = rows.length && rows.every((r) => now.getTime() - r.computedAt.getTime() < LAG_EVERY_DAYS * 86_400_000);
  if (fresh) return;
  const { conn } = await connectionFor(tenantId);
  if (!conn) return;
  try {
    const api = await runQuery(conn, acc.customerId, DQ.conversionLag(addDays(today, -90), addDays(today, -1)), { now });
    await ds.saveLag(tenantId, acc.id, parseConversionLag(api), now);
  } catch (e) {
    // La consulta está sin verificar contra la v26: si Google la rechaza, la curva queda sin medir y se dice.
    if (!(e instanceof AdsApiError)) reportError({ source: 'ads', area: 'diagnostico', tenantId, message: 'Google Ads: error interno al pedir la curva de madurez', error: e, severity: 'aviso' });
    // Se anota el intento: no se vuelve a pedir hasta dentro de una semana (sin curva, se supone plana y se dice).
    await ds.saveLag(tenantId, acc.id, new Map([['__sin_medir__', {}]]), now).catch(() => undefined);
  }
}

/** Foto de una cuenta para el árbol. */
export async function buildDiagInput(tenantId: string, acc: AdsAccount, now: Date, settings: AdsSettingsRow | null, states: AdsSyncStateRow[]): Promise<DiagInput> {
  const tz = acc.timeZone || DEFAULT_TZ;
  const local = zonedParts(now, tz);
  const today = local.date;
  const from = addDays(today, -HISTORY_DAYS);
  const raw = await ds.loadDiagRaw(acc.id, from, (d) => zonedParts(d, tz).date);
  // Calendario (ads_diag_events, el del núcleo desde hace 60 días y, en simulado, el de sim.ts): lo comparte con las
  // alarmas de «parada» (mejora D4, ds.calendarFor).
  const events: DiagEvent[] = await ds.calendarFor(tenantId, acc, from, today, addDays(today, -60));
  const facts = (await fs.liveFindings(tenantId, acc.id))
    // Mejora D9: la medición inflada (contactos de más) no explica una caída de leads: no entra como hecho del árbol.
    .filter((f) => f.status === 'abierto' && f.kind !== 'caida_leads' && f.kind !== 'lote_terminos' && !isInflatedMeasurement(f))
    .map((f) => ({ kind: f.kind, title: f.title, campaignNativeId: ((f.evidence as { campaignNativeId?: string | null }).campaignNativeId ?? null) as string | null, since: zonedParts(f.episodeStartedAt, tz).date, confidence: factConfidence(f) }));
  const flagged = new Set<string>();
  for (const w of await ds.flaggedWindows(acc.id, addDays(today, -HISTORY_DAYS))) for (let d = w.from; d <= w.to && d < addDays(today, -7); d = addDays(d, 1)) flagged.add(d);
  const lag = (await ds.lagRows(acc.id)).map((r) => ({ action: r.conversionAction, F: lagCurve(r.buckets ?? {}) })).filter((x): x is { action: string; F: number[] } => x.F !== null);
  const goal = acc.clientId ? await fs.latestGoal(tenantId, acc.clientId) : null;
  return {
    accountId: acc.id,
    name: acc.name ?? acc.customerId,
    customerId: acc.customerId,
    currency: acc.currency,
    today,
    convThrough: lastConvDay(today, local.hour),
    ...raw,
    events,
    facts,
    lag,
    health: healthOf(states, acc.id, now, local.hour),
    cplTarget: goal?.cplMax ? Number(goal.cplMax) : null,
    flaggedDays: flagged,
    peers: null,
    t: thresholdsOf(settings)
  };
}

export type DiagnosisRunSummary = { accounts: number; anomalous: number; wouldAlert: number; findings: number; skipped?: string; calibrated?: boolean };

/**
 * Una pasada del diagnóstico para todas las cuentas seguidas del modo actual. `force`: rehace el de hoy aunque ya exista
 * (botón «Diagnosticar ahora»); sin él, solo las cuentas sin diagnóstico hoy o con «sin comprobar».
 */
export async function runDiagnosis(tenantId: string, opts: { now?: Date; force?: boolean; calibrate?: boolean } = {}): Promise<DiagnosisRunSummary> {
  const now = opts.now ?? new Date();
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return { accounts: 0, anomalous: 0, wouldAlert: 0, findings: 0, skipped: 'Google Ads no está configurado' };
  const sim = settings.authMode === 'sim';
  const state = diagnosisState(settings);
  const states = await listSyncStates(tenantId);
  const accounts = (await listAccounts(tenantId, { simulated: sim })).filter((a) => a.tracked);
  const calibrationDue = Boolean(opts.calibrate) || now.getTime() - (state.calibration?.at ? Date.parse(state.calibration.at) : 0) > CALIBRATE_EVERY_DAYS * 86_400_000;
  // ¿Qué cuentas hay que rehacer? Sin diagnóstico de hoy, «sin comprobar», o con métricas descargadas después del último, o a las 15:00.
  const plan: { acc: AdsAccount; today: string; prev: Awaited<ReturnType<typeof ds.diagnosisOn>>; redo: boolean }[] = [];
  for (const acc of accounts) {
    const tz = acc.timeZone || DEFAULT_TZ;
    const { date: today, hour } = zonedParts(now, tz);
    const prev = await ds.diagnosisOn(acc.id, today);
    const metricsAt = states.find((s) => s.scopeKey === acc.id && s.source === 'metricas')?.lastOkAt ?? null;
    // A las 15:00 las conversiones de ayer empiezan a contar: el diagnóstico de la mañana se rehace.
    const matured = Boolean(prev) && hour >= CONV_MATURE_HOUR && zonedParts(prev!.updatedAt, tz).hour < CONV_MATURE_HOUR;
    const redo = Boolean(opts.force) || !prev || matured || prev.status === 'no_comprobado' || Boolean(metricsAt && metricsAt > prev.updatedAt);
    plan.push({ acc, today, prev, redo });
  }
  const summary: DiagnosisRunSummary = { accounts: accounts.length, anomalous: 0, wouldAlert: 0, findings: 0 };
  // Nada que rehacer ni que calibrar: solo, con el interruptor encendido, el hallazgo 13 al día con lo ya diagnosticado.
  if (!plan.some((x) => x.redo) && !calibrationDue) {
    if (await enabledNow(tenantId)) for (const x of plan) if (x.prev && (await applyFinding(tenantId, x.acc, x.prev.diagnosis as unknown as Diagnosis, x.prev.id, now))) summary.findings++;
    await patchDiagnosisState(tenantId, { lastRunAt: now.toISOString() });
    return summary;
  }
  const inputs: { acc: AdsAccount; input: DiagInput; redo: boolean; prev: (typeof plan)[number]['prev'] }[] = [];
  for (const x of plan) {
    if (x.redo) await refreshLag(tenantId, x.acc, x.today, now);
    inputs.push({ acc: x.acc, input: await buildDiagInput(tenantId, x.acc, now, settings, states), redo: x.redo, prev: x.prev });
  }
  // PRO-09: anomalías del día en todas las cuentas (detección barata), antes del árbol de cada una.
  // Las que ya tienen un hecho duro propio (página caída, cuenta que no sirve…) no cuentan para la causa común.
  const anomalous = inputs.filter((x) => detect(x.input).anomaly && !x.input.facts.some((f) => HARD_FACT_KINDS.has(f.kind) || (f.kind === 'medicion_rota' && f.confidence !== 'media'))).length;
  summary.anomalous = anomalous;
  for (const { acc, input, redo, prev } of inputs) {
    if (!redo) {
      // Sin rehacer el árbol: con el interruptor encendido (releído ahora), el 13 se pone al día con el de hoy.
      if (prev && (await enabledNow(tenantId)) && (await applyFinding(tenantId, acc, prev.diagnosis as unknown as Diagnosis, prev.id, now))) summary.findings++;
      continue;
    }
    input.peers = { anomalous, total: inputs.length };
    const d = diagnose(input);
    // Cuenta en alta (7.3): las primeras 4 semanas solo interrupciones; lo demás va a la auditoría de entrada.
    if (!acc.simulated && now.getTime() - acc.firstSeenAt.getTime() < 28 * 86_400_000 && d.wouldAlert) {
      d.wouldAlert = false;
      d.reason = 'cuenta en alta: las primeras 4 semanas solo hay interrupciones (7.3)';
    }
    if (d.wouldAlert) summary.wouldAlert++;
    if (d.wouldAlert && d.kpi === 'leads') await anotaHaceUnAno(tenantId, acc, d);
    const id = await ds.upsertDiagnosis({ tenantId, accountId: acc.id, asOf: d.asOf, status: d.status, kpi: d.kpi, wouldAlert: d.wouldAlert, fyi: d.fyi, confidence: d.confidence, causeKind: d.causes[0]?.kind ?? null, title: d.title.slice(0, 300), exposure: d.exposure === null ? null : d.exposure.toFixed(2), currency: acc.currency, diagnosis: d as unknown as Record<string, unknown>, findingId: null });
    // El interruptor se relee en cada cuenta: si un administrador lo apaga durante la pasada, no se abre ningún 13.
    if (await enabledNow(tenantId)) {
      const fid = await applyFinding(tenantId, acc, d, id, now);
      if (fid) summary.findings++;
    }
  }
  await patchDiagnosisState(tenantId, { lastRunAt: now.toISOString() });
  // Calibración semanal (o a petición) con 90 días de histórico.
  if (inputs.length && calibrationDue) {
    await saveCalibration(tenantId, calibrateDiagnosis(inputs.map((x) => x.input), now));
    summary.calibrated = true;
  }
  return summary;
}

/** Lo que hizo la misma semana hace un año. Solo se anota: no toca causa, confianza, gravedad ni si se avisa. */
type ConAno = Diagnosis & { haceUnAno?: { frase: string; hayDatos: boolean } };
async function anotaHaceUnAno(tenantId: string, acc: AdsAccount, d: ConAno): Promise<void> {
  const { from, to } = d.window;
  const prevTo = addDays(from, -1);
  try {
    const c = (await haceUnAno(tenantId, new Map([[acc.id, { from, to, prevTo, prevFrom: addDays(prevTo, -daysBetween(from, to)) }]]))).get(acc.id);
    d.haceUnAno = { frase: fraseAno(c, palabras(acc.accountType)), hayDatos: veredictoAno(c) !== 'sin_datos' };
    d.observations = [...d.observations, d.haceUnAno.frase];
  } catch (e) {
    // El aviso de la caída sale igual, sin esta línea.
    reportError({ source: 'ads', area: 'diagnostico', tenantId, message: 'Google Ads: no se pudo leer lo de hace un año', error: e, severity: 'aviso' });
  }
}

/** Interruptor encendido: el diagnóstico pasa por el ciclo de vida normal de los hallazgos como el 13. */
async function applyFinding(tenantId: string, acc: AdsAccount, d: Diagnosis, diagnosisId: string, now: Date): Promise<string | null> {
  const result: RuleResult =
    d.status === 'no_comprobado'
      ? { outcome: 'no_comprobado', reason: d.reason, findings: [], dataThrough: null }
      : {
          outcome: d.wouldAlert ? 'hallazgo' : 'ok',
          reason: d.reason,
          dataThrough: d.window.to,
          findings: d.wouldAlert ? [draftOf(d, diagnosisId)] : []
        };
  await fs.upsertRuleRun(tenantId, acc.id, 'caida_leads', result.outcome, result.reason, result.dataThrough, now);
  await applyRuleResults(tenantId, acc, new Map([['caida_leads', result]]), now);
  if (!d.wouldAlert) return null;
  const live = (await fs.liveFindings(tenantId, acc.id)).find((f) => f.causeKey === d.causeKey.slice(0, 300));
  if (live) await ds.setDiagnosisFinding(tenantId, diagnosisId, live.id);
  return live?.id ?? null;
}

export function draftOf(d: ConAno, diagnosisId: string): FindingDraft {
  // Telegram y correo enseñan las cuatro primeras líneas: con datos, lo de hace un año va dentro de la primera; sin datos, en
  // una quinta que solo se ve en pantalla.
  const ano = d.haceUnAno;
  return {
    kind: 'caida_leads',
    scope: 'cuenta',
    campaignNativeId: null,
    causeKey: d.causeKey.slice(0, 300),
    channel: 'parte',
    recipient: 'gestor',
    severity: d.confidence === 'alta' ? 'alta' : 'media',
    fyi: d.fyi,
    title: d.title,
    lines: [`Qué pasa. ${d.lines.que}${ano?.hayDatos ? ` ${ano.frase}` : ''}`, `Por qué te lo digo ahora. ${d.lines.porQue}`, `Qué creo que es y qué he descartado. ${d.lines.creo}`, `Qué haría yo. ${d.lines.haria}`, ...(ano && !ano.hayDatos ? [ano.frase] : [])],
    data: { diagnosisId },
    exposure: d.exposure,
    confidence: (d.confidence === 'posible' ? 'baja' : (d.confidence ?? 'baja')) as FindingDraft['confidence']
  };
}
