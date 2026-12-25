import 'server-only';

// Módulo Google Ads · evaluación de los hallazgos del paso 2 (diseño §6.2-6.5). Sin llamadas a Google: todo sale de lo
// guardado por la descarga. Por cada cuenta:
//   1. Foto de la cuenta (lo descargado) y salud de sus fuentes (MED-00).
//   2. Cada regla con su comprobación previa (fuentes sanas y ventana cubierta). Las «horarias» (interrupciones y rechazo)
//      van en cada evaluación; las «diarias» (medición, ritmo, pausado, cambio ajeno) solo cuando sus fuentes traen datos
//      nuevos (métricas o cambios, cada 6 h y a las 06:30), al cambiar de día o si la última vez no se pudieron comprobar.
//   3. Resultado de cada regla en ads_rule_runs (la cabecera de Hoy cuenta los «sin comprobar»).
//   4. Ciclo de vida (§6.3): un hallazgo solo se resuelve si su regla se evaluó con fuentes sanas y ya no lo ve; con «no
//      comprobado» se queda como estaba («sin comprobar desde…»). Una causa = un hallazgo vivo (índice único); cada
//      aparición nueva es un episodio. Precedencia (§6.2): lo de rango inferior sobre la misma cuenta o campaña no se
//      emite mientras haya uno superior. Un descarte vigente («el cliente lo quiere así», «no es un problema») no vuelve a
//      abrir esa causa. Un silencio vencido vuelve a «abierto» (vencido) si la regla lo sigue viendo.
//   5. De medianoche a la descarga de las 06:30 ayer aún no está: se conserva la última evaluación (lib/ads/espera-ayer.ts).
import { addDays, CORE_SOURCES, SOURCES, sourceHealth, zonedParts, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { applyPrecedence, mergeThresholds, runRule, ruleAccountCannotServe, ruleSourceHealth, silenceBroken, type AccountInput, type FindingDraft, type FindingKind, type RuleResult } from '@/lib/ads/finding-rules';
import * as fs from '@/lib/ads/findings-store';
import { getSettingsRow, listAccounts, listSyncStates } from '@/lib/ads/store';
import { recentRegressions } from '@/lib/ads/audit-store';
import { allRuleDefs } from '@/lib/ads/signal-rules';
import { loadCalls, loadClosures, loadCrm, loadLeadForms } from '@/lib/ads/signals';
import { calendarFor } from '@/lib/ads/diagnosis-store';
import { commonCauseEligible, commonCauseGroups, commonCauseKey, commonCauseThreshold } from '@/lib/ads/avisos-rules';
import { holdForCommonCause, proposalFindingIds, releaseCommonCause, setProposalCause } from '@/lib/ads/avisos-store';
import { KIND_INFO } from '@/lib/ads/finding-rules';
import { CONV_MATURE_HOUR, lastConvDay } from '@/lib/ads/cierre-rules';
import { esperandoAyer, trasEsperar } from '@/lib/ads/espera-ayer';
import { isFormOnlyFinding } from '@/lib/ads/form-finding-applicability';
import type { AdsAccount, AdsSettingsRow, AdsSyncStateRow } from '@/lib/db/schema';

const DEFAULT_TZ = 'Europe/Madrid';
/** Horas de margen del dato horario: la última hora «buena» es la del último latido menos esto [verificar el retraso real]. */
export const HOURLY_LAG_HOURS = 2;
/** Días de histórico diario que leen las reglas. */
export const HISTORY_DAYS = 210;

export type EvalMode = 'auto' | 'todas';
export type EvalSummary = { accountId: string; evaluated: string[]; outcomes: Record<string, string>; opened: number; updated: number; resolved: number; suppressed: number; /** Reglas que conservan su evaluación anterior porque ayer aún no se ha descargado. */ conservadas?: string[] };

type State = AdsSettingsRow['state'] & { thresholds?: Record<string, number> };
export const thresholdsOf = (row: AdsSettingsRow | null) => mergeThresholds((row?.state as State | undefined)?.thresholds);

/** Salud de cada fuente de una cuenta en este momento (con la hora local, por el latido y las páginas). */
function healthOf(states: AdsSyncStateRow[], accountId: string, now: Date, localHour: number): { health: Partial<Record<AdsSource, SourceHealth>>; detail: AccountInput['sourceDetail'] } {
  const by = new Map(states.filter((s) => s.scopeKey === accountId).map((s) => [s.source, s]));
  const health: Partial<Record<AdsSource, SourceHealth>> = {};
  const detail: NonNullable<AccountInput['sourceDetail']> = {};
  for (const src of SOURCES) {
    const st = by.get(src);
    const h = sourceHealth(st ? { source: src, lastOkAt: st.lastOkAt, consecutiveFailures: st.consecutiveFailures, expectedEveryMinutes: st.expectedEveryMinutes } : null, now, { localHour });
    health[src] = h.health;
    detail[src] = { lastOkAt: st?.lastOkAt?.toISOString() ?? null, lastError: st?.lastError ?? null, critical: h.critical };
  }
  return { health, detail };
}

/** Foto completa de una cuenta para las reglas. */
export async function buildAccountInput(tenantId: string, acc: AdsAccount, now: Date, settings: AdsSettingsRow | null, states?: AdsSyncStateRow[]): Promise<AccountInput> {
  const tz = acc.timeZone || DEFAULT_TZ;
  const local = zonedParts(now, tz);
  const today = local.date;
  // 210 días: la cuenta con pocas conversiones se compara con sus 26 semanas anteriores a la racha (`accountSilence`).
  // 32 días de cambios (no 30): la desbocada del mes mira desde el día 1, y el día 31 a 30 días se queda una hora corto.
  const raw = await fs.loadAccountRaw(acc.id, addDays(today, -HISTORY_DAYS), addDays(today, -29), new Date(now.getTime() - 32 * 86_400_000));
  const st = states ?? (await listSyncStates(tenantId));
  const { health, detail } = healthOf(st, acc.id, now, local.hour);
  // Última hora del día cuyo dato horario se da por bueno: la del último latido de hoy menos el margen.
  const lat = st.find((s) => s.scopeKey === acc.id && s.source === 'latido');
  let hourlyThrough: number | null = null;
  if (lat?.lastOkAt) {
    const p = zonedParts(lat.lastOkAt, tz);
    if (p.date === today && p.hour - HOURLY_LAG_HOURS >= 0) hourlyThrough = p.hour - HOURLY_LAG_HOURS;
  }
  const goal = acc.clientId ? await fs.latestGoal(tenantId, acc.clientId) : null;
  const t = thresholdsOf(settings);
  // Paso 3: lo que reapareció de la auditoría de higiene en los días que mira el hallazgo 11 (evidencia dentro de él).
  const regressions = await recentRegressions(acc.id, new Date(now.getTime() - t.cambioDias * 86_400_000));
  // Paso 5: leads del CRM (del núcleo; simulados en las cuentas simuladas), llamadas, formularios de Google y cierres.
  const [crm, calls, leadForms, closures] = await Promise.all([loadCrm(tenantId, acc, now), loadCalls(acc.id), loadLeadForms(acc.id), loadClosures(tenantId, acc.id, today)]);
  // Mejora D4: festivos del calendario del diagnóstico (el mismo, sin otro aparte) de las semanas que miran las alarmas.
  // Si el calendario falla, las alarmas siguen sin festivos (como antes): no se deja de vigilar por él.
  const holidays = (await calendarFor(tenantId, acc, addDays(today, -35), today).catch(() => [])).filter((e) => e.kind === 'festivo').map((e) => ({ day: e.day, endDay: e.endDay, title: e.title }));
  return {
    accountId: acc.id,
    name: acc.name ?? acc.customerId,
    status: acc.status,
    currency: acc.currency,
    accountType: acc.accountType ?? null,
    today,
    hour: local.hour,
    now,
    convThrough: lastConvDay(today, local.hour),
    ...raw,
    hourlyDays: new Set(raw.hourly.map((h) => h.day)),
    hourlyThrough,
    goal: goal ? { kind: goal.kind as 'provisional' | 'acordado', cplMax: goal.cplMax ? Number(goal.cplMax) : null, budgetUsual: goal.budgetUsual ? Number(goal.budgetUsual) : null } : null,
    health,
    sourceDetail: detail,
    firstSeenAt: acc.firstSeenAt,
    auditRegressions: regressions.map((r) => ({ control: r.control, title: r.title, actor: r.actor, at: r.at })),
    crm,
    calls,
    leadForms,
    closures,
    holidays,
    t
  };
}

/**
 * ¿Toca la evaluación de esta regla diaria? Nunca evaluada, «sin comprobar» la última vez, día nuevo (tras las 06:00), las
 * 15:00 (las conversiones de ayer empiezan a contar), o
 * alguna de sus fuentes trajo datos después de la última evaluación (si no, una evaluación encolada por otra fuente,
 * p. ej. las páginas, la dejaría calculada con los datos de ayer todo el día).
 */
export function dailyDue(last: Pick<fs.RuleRunRow, 'outcome' | 'evaluatedAt'> | undefined, now: Date, tz: string, sourcesOkAt: Date | null): boolean {
  if (!last) return true;
  if (last.outcome === 'no_comprobado') return true;
  if (sourcesOkAt && sourcesOkAt > last.evaluatedAt) return true;
  const l = zonedParts(last.evaluatedAt, tz);
  const n = zonedParts(now, tz);
  if (l.date !== n.date) return true;
  return (l.hour < 6 && n.hour >= 6) || (l.hour < CONV_MATURE_HOUR && n.hour >= CONV_MATURE_HOUR);
}

/** Aplica el resultado de las reglas evaluadas a los hallazgos de la cuenta (ciclo de vida, §6.3). `parciales`: reglas cuyas
 *  causas sin mirar solo esperan los datos de ayer; sus hallazgos no se resuelven ni pasan a «sin comprobar». */
export async function applyRuleResults(tenantId: string, acc: AdsAccount | null, results: Map<FindingKind, RuleResult>, now: Date, parciales: ReadonlySet<FindingKind> = new Set()): Promise<Pick<EvalSummary, 'opened' | 'updated' | 'resolved' | 'suppressed'>> {
  const accountId = acc?.id ?? null;
  const allLive = await fs.liveFindings(tenantId, accountId);
  const stats = { opened: 0, updated: 0, resolved: 0, suppressed: 0 };
  // La racha sin conversiones termina con la primera conversión, aunque la regla ya no pueda probar nada (con poco volumen
  // su causa queda «sin comprobar»): se cierra aquí y la siguiente racha es otro episodio, que vuelve a avisar.
  const recovered = allLive.filter((f) => silenceBroken((f.evidence as { data?: unknown }).data, results.get(f.kind as FindingKind)?.lastConversionDay));
  for (const f of recovered) {
    await fs.updateFinding(tenantId, f.id, { status: 'resuelto', resolvedAt: now, lastCheckedAt: now });
    stats.resolved++;
  }
  const live = allLive.filter((f) => !recovered.includes(f));
  const campaignIds = accountId ? await fs.campaignInternalIds(accountId) : new Map<string, string>();
  const drafts = [...results.values()].flatMap((r) => r.findings);
  // D1 · R9: en una tienda, los hallazgos vivos que tratan SOLO del formulario se resuelven («no_aplica_por_tipo») aunque
  // su regla no se haya evaluado o haya salido «sin comprobar», salvo que haya ahora un borrador de la misma causa.
  // Mientras tanto no cuentan como superiores en la precedencia.
  const draftCauses = new Set(drafts.map((d) => d.causeKey));
  const notApplicable = acc?.accountType === 'tienda' && accountId ? live.filter((f) => isFormOnlyFinding(f, accountId) && !draftCauses.has(f.causeKey)) : [];
  const notApplicableIds = new Set(notApplicable.map((f) => f.id));
  // Los superiores ya abiertos (de reglas que esta vez no se evaluaron) también mandan.
  // (Los de reglas evaluadas ahora no cuentan: su estado de hoy son los borradores.)
  const openHigher = live.filter((f) => f.status === 'abierto' && !results.has(f.kind as FindingKind) && !notApplicableIds.has(f.id)).map((f) => ({ kind: f.kind as FindingKind, scope: f.scope, campaignNativeId: ((f.evidence as { campaignNativeId?: string }).campaignNativeId ?? null) as string | null, causeKey: f.causeKey, channel: f.channel, title: f.title, data: (f.evidence as { data?: Record<string, unknown> }).data }));
  const { emit, suppressed } = applyPrecedence(drafts, openHigher);
  await adoptAbsorbed(tenantId, drafts, live, notApplicableIds);
  const byCause = new Map(live.map((f) => [f.causeKey, f]));

  const touch = async (f: fs.FindingRow, d: FindingDraft, extra: Record<string, unknown> = {}) => {
    const expired = f.status === 'silenciado' && f.silencedUntil && f.silencedUntil < now;
    const prevEv = (f.evidence ?? {}) as { reopened?: unknown; accountTypeHistory?: unknown };
    await fs.updateFinding(tenantId, f.id, {
      title: d.title.slice(0, 300),
      // U3: el rastro de reaperturas («quién y cuándo») sobrevive al refresco de la evidencia; D1 · R9: también el
      // historial de adaptaciones por tipo de cuenta.
      evidence: {
        ...evidenceOf(d),
        ...extra,
        ...(expired ? { vencido: true } : {}),
        ...(Array.isArray(prevEv.reopened) ? { reopened: prevEv.reopened } : {}),
        ...(Array.isArray(prevEv.accountTypeHistory) ? { accountTypeHistory: prevEv.accountTypeHistory } : {})
      },
      exposure: d.exposure === null ? null : d.exposure.toFixed(2),
      severity: d.severity,
      channel: d.channel,
      confidence: d.confidence,
      lastSeenAt: now,
      lastCheckedAt: now,
      uncheckedSince: null,
      ...(expired ? { status: 'abierto' } : {})
    });
    stats.updated++;
  };

  for (const d of emit) {
    const f = byCause.get(d.causeKey);
    const related = suppressed.filter((s) => s.by === d.causeKey).map((s) => s.draft.title);
    if (f) {
      await touch(f, d, related.length ? { related } : {});
      continue;
    }
    if (await fs.activeDiscard(tenantId, d.causeKey, now)) continue;
    if (d.absorbs && (await fs.allDiscardedSince(tenantId, d.absorbs.keys, now, d.absorbs.since))) continue;
    const id = await fs.insertFinding({
      tenantId,
      accountId,
      campaignId: d.campaignNativeId ? (campaignIds.get(d.campaignNativeId) ?? null) : null,
      scope: d.scope,
      kind: d.kind,
      causeKey: d.causeKey.slice(0, 300),
      episodeStartedAt: now,
      channel: d.channel,
      recipient: d.recipient,
      severity: d.severity,
      title: d.title.slice(0, 300),
      evidence: { ...evidenceOf(d), ...(related.length ? { related } : {}) },
      exposure: d.exposure === null ? null : d.exposure.toFixed(2),
      currency: acc?.currency ?? null,
      confidence: d.confidence,
      status: 'abierto',
      firstSeenAt: now,
      lastSeenAt: now,
      lastCheckedAt: now
    });
    if (id) stats.opened++;
  }
  // Los suprimidos por precedencia que ya tenían hallazgo vivo: siguen vivos (no se resuelven por estar tapados).
  for (const s of suppressed) {
    stats.suppressed++;
    const f = byCause.get(s.draft.causeKey);
    if (f) await fs.updateFinding(tenantId, f.id, { lastSeenAt: now, lastCheckedAt: now, uncheckedSince: null });
  }
  // Resolver: solo lo de reglas evaluadas con resultado firme («ok» o «hallazgo») que ya no aparece.
  const seen = new Set(drafts.map((d) => d.causeKey));
  // D1 · R9: los de formulario en una tienda, con escritura condicionada a que la fila siga como se leyó.
  if (accountId) {
    for (const f of notApplicable) if (await fs.resolveFindingIfUnchanged(tenantId, accountId, f, now)) stats.resolved++;
  }
  for (const f of live) {
    if (notApplicableIds.has(f.id)) continue;
    const r = results.get(f.kind as FindingKind);
    if (!r) continue;
    if (r.outcome === 'no_comprobado' || r.uncheckedCauses?.includes(f.causeKey)) {
      if (!f.uncheckedSince && !parciales.has(f.kind as FindingKind)) await fs.updateFinding(tenantId, f.id, { uncheckedSince: now });
      continue;
    }
    if (!seen.has(f.causeKey)) {
      await fs.updateFinding(tenantId, f.id, { status: 'resuelto', resolvedAt: now, lastCheckedAt: now });
      stats.resolved++;
    }
  }
  // D1 · R9: en una tienda, los avisos vivos que siguen hablando del formulario (CRM, medición mixta, suprimidos cuyo texto
  // no se refrescó) se adaptan sobre la fila recargada, para no pisar lo escrito arriba. Solo presentación: no cierra nada
  // (los exclusivos de formulario con borrador vigente quedan como están) y no cuenta en `resolved`.
  if (acc?.accountType === 'tienda' && accountId) {
    for (const f of await fs.liveFindings(tenantId, accountId)) {
      if (!isFormOnlyFinding(f, accountId)) await fs.adaptFindingForStoreIfUnchanged(tenantId, accountId, f, now);
    }
  }
  return stats;
}

/**
 * Una racha = una tarea: si un hallazgo sustituye a otros (`absorbs`) y el suyo aún no existe, la fila viva de uno de ellos
 * pasa a ser la suya (mismo id, episodio, tarea y respuestas); mejor la que ya tiene tarea y, si no, la más antigua. Las
 * demás se resuelven solas (su causa ya no aparece). Un silencio se conserva solo si se pidió sobre todas ellas y con el
 * problema nuevo ya en marcha. Cambia `live` en el sitio.
 */
async function adoptAbsorbed(tenantId: string, drafts: FindingDraft[], live: fs.FindingRow[], skip: ReadonlySet<string>): Promise<void> {
  for (const d of drafts) {
    if (!d.absorbs || live.some((f) => f.causeKey === d.causeKey)) continue;
    const cand = live.filter((f) => d.absorbs!.keys.includes(f.causeKey) && !skip.has(f.id));
    if (!cand.length) continue;
    const since = d.absorbs.since;
    const ids = cand.map((f) => f.id);
    const tasks = await proposalFindingIds(tenantId, ids);
    const answers = await fs.responsesFor(tenantId, ids);
    const silencedNow = (f: fs.FindingRow) => f.status === 'silenciado' && answers.some((r) => r.findingId === f.id && r.createdAt.toISOString().slice(0, 10) >= since);
    const allSilenced = d.absorbs.keys.every((k) => cand.some((f) => f.causeKey === k && silencedNow(f)));
    const [f] = [...cand].sort((x, y) => Number(tasks.has(y.id)) - Number(tasks.has(x.id)) || Number(silencedNow(y)) - Number(silencedNow(x)) || x.episodeStartedAt.getTime() - y.episodeStartedAt.getTime());
    const ev = (f.evidence ?? {}) as { data?: Record<string, unknown> };
    const patch = {
      causeKey: d.causeKey,
      evidence: { ...ev, data: { ...ev.data, silence: d.data.silence, from: d.data.from } },
      // Lo que solo estaba en el parte aún no ha interrumpido a nadie.
      ...(f.channel === 'interrupcion' ? {} : { notifyState: null, notifiedAt: null }),
      ...(f.status === 'silenciado' && !allSilenced ? { status: 'abierto', silencedUntil: null } : {})
    };
    await fs.updateFinding(tenantId, f.id, patch);
    await setProposalCause(tenantId, f.id, d.causeKey);
    live[live.indexOf(f)] = { ...f, ...patch };
  }
}

function evidenceOf(d: FindingDraft): Record<string, unknown> {
  return { lines: d.lines, data: d.data, fyi: d.fyi, campaignNativeId: d.campaignNativeId };
}

/**
 * Evalúa una cuenta. `auto`: las reglas horarias siempre y las diarias si tocan; `todas`: todas. Las cuentas que ya no se
 * siguen porque Google las suspendió o canceló solo pasan por la regla 1 (estado de la cuenta).
 */
export async function evaluateAccount(tenantId: string, accountId: string, opts: { mode?: EvalMode; now?: Date } = {}): Promise<EvalSummary | { skipped: string }> {
  const now = opts.now ?? new Date();
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return { skipped: 'Google Ads no está configurado' };
  const acc = (await listAccounts(tenantId)).find((a) => a.id === accountId);
  if (!acc) return { skipped: 'esa cuenta ya no existe' };
  if (acc.simulated !== (settings.authMode === 'sim')) return { skipped: 'cuenta de otro modo (simulado o real)' };
  const states = await listSyncStates(tenantId);
  const input = await buildAccountInput(tenantId, acc, now, settings, states);
  const tz = acc.timeZone || DEFAULT_TZ;
  const runs = new Map((await fs.listRuleRuns(tenantId, acc.id)).map((r) => [r.rule, r]));
  const results = new Map<FindingKind, RuleResult>();
  const conservadas: string[] = [];
  const parciales = new Set<FindingKind>();

  if (!acc.tracked) {
    // Solo el estado de la cuenta (una cuenta que Google suspende deja de seguirse en «descubrir»). Lo demás de una cuenta
    // que ya no se sigue se cierra: nadie lo va a comprobar (revisor, 28 nov).
    results.set('cuenta_no_sirve', ruleAccountCannotServe(input));
    await fs.closeAccountFindings(tenantId, acc.id, now, 'cuenta_no_sirve');
  } else {
    results.set('fuente_sin_datos', ruleSourceHealth(input));
    const changeDayOf = (d: Date) => zonedParts(d, tz).date;
    const espera = esperandoAyer(input, tz);
    for (const def of allRuleDefs(changeDayOf)) {
      if (opts.mode !== 'todas' && def.cadence === 'diaria') {
        const okAt = states.filter((s) => s.scopeKey === acc.id && def.sources.includes(s.source as AdsSource) && s.lastOkAt).map((s) => s.lastOkAt!.getTime());
        if (!dailyDue(runs.get(def.kind), now, tz, okAt.length ? new Date(Math.max(...okAt)) : null)) continue;
      }
      const r = runRule(def, input);
      const que = espera ? trasEsperar(r, runs.get(def.kind), input.today, tz) : 'normal';
      if (que === 'conservar') {
        conservadas.push(def.kind);
        continue;
      }
      if (que === 'parcial') parciales.add(def.kind);
      results.set(def.kind, r);
    }
  }
  for (const [kind, r] of results) await fs.upsertRuleRun(tenantId, acc.id, kind, r.outcome, r.reason, r.dataThrough, now);
  const stats = await applyRuleResults(tenantId, acc, results, now, parciales);
  return { accountId: acc.id, evaluated: [...results.keys()], outcomes: Object.fromEntries([...results].map(([k, v]) => [k, v.outcome])), ...stats, ...(conservadas.length ? { conservadas } : {}) };
}

/**
 * Lo de toda la agencia (hallazgo 15 de ámbito «agencia»): si la lista de cuentas de la MCC no se descarga (credencial
 * caída, acceso retirado), es una sola causa para todas las cuentas.
 */
export async function evaluateAgency(tenantId: string, now: Date = new Date()): Promise<void> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none' || !settings.syncEnabled) return;
  const st = (await listSyncStates(tenantId)).find((s) => s.scopeKey === '' && s.source === 'descubrir');
  const h = sourceHealth(st ? { source: 'descubrir', lastOkAt: st.lastOkAt, consecutiveFailures: st.consecutiveFailures, expectedEveryMinutes: st.expectedEveryMinutes } : null, now);
  const result: RuleResult =
    h.health === 'sana' || h.health === 'sin_datos'
      ? { outcome: 'ok', reason: h.health === 'sin_datos' ? 'la MCC aún no se ha descargado' : null, findings: [], dataThrough: null }
      : {
          outcome: 'hallazgo',
          reason: null,
          dataThrough: null,
          findings: [
            {
              kind: 'fuente_sin_datos',
              scope: 'agencia',
              campaignNativeId: null,
              causeKey: 'fuente:mcc',
              channel: 'interrupcion',
              recipient: 'tecnico',
              severity: 'alta',
              fyi: false,
              title: 'La lista de cuentas de la MCC no se descarga: la vigilancia de todas las cuentas está ciega',
              lines: [`Estado: ${h.health === 'caida' ? 'caída' : 'atrasada'}.`, st?.lastError ? `Último error de Google: ${st.lastError.slice(0, 200)}` : 'Sin error guardado.', 'Abre Google Ads → Ajustes → «Probar conexión»: el mensaje dice si es la clave, el acceso a la MCC o el cupo.'],
              data: { health: h.health },
              exposure: null,
              confidence: 'alta'
            }
          ]
        };
  await fs.upsertRuleRun(tenantId, null, 'fuente_sin_datos', result.outcome, result.reason, null, now);
  await applyRuleResults(tenantId, null, new Map([['fuente_sin_datos', result]]), now);
}

/**
 * B4 (revisión de la tanda 3) · la regla 15 («nuestra fuente sin datos») de cada cuenta seguida del modo actual, desde el
 * planificador y sin la cola: la evaluación completa solo se encola al terminar una descarga, así que si los procesos de
 * una cuenta quedan pausados o dejan de encolarse nadie la evaluaría y el aviso técnico no llegaría. Barata: solo lee el
 * estado de las descargas (sin red, sin cupo y sin la foto entera de la cuenta) y solo toca los hallazgos de la regla 15.
 */
export async function evaluateSourceHealth(tenantId: string, now: Date = new Date()): Promise<{ accounts: number; findings: number }> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none' || !settings.syncEnabled) return { accounts: 0, findings: 0 };
  const states = await listSyncStates(tenantId);
  let accounts = 0;
  let findings = 0;
  for (const acc of await listAccounts(tenantId, { simulated: settings.authMode === 'sim', trackedOnly: true })) {
    const local = zonedParts(now, acc.timeZone || DEFAULT_TZ);
    const { health, detail } = healthOf(states, acc.id, now, local.hour);
    const r = ruleSourceHealth({ accountId: acc.id, name: acc.name ?? acc.customerId, today: local.date, now, firstSeenAt: acc.firstSeenAt, health, sourceDetail: detail });
    await fs.upsertRuleRun(tenantId, acc.id, 'fuente_sin_datos', r.outcome, r.reason, r.dataThrough, now);
    await applyRuleResults(tenantId, acc, new Map([['fuente_sin_datos', r]]), now);
    accounts++;
    findings += r.findings.length;
  }
  return { accounts, findings };
}

/** Todas las cuentas que tocan (las seguidas del modo actual y las que Google suspendió con gasto reciente). */
export async function evaluateAll(tenantId: string, opts: { mode?: EvalMode; now?: Date } = {}): Promise<EvalSummary[]> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return [];
  const sim = settings.authMode === 'sim';
  const out: EvalSummary[] = [];
  await evaluateAgency(tenantId, opts.now);
  for (const a of await listAccounts(tenantId, { simulated: sim })) {
    if (!a.tracked && !['SUSPENDED', 'CANCELED', 'CLOSED'].includes(a.status ?? '')) continue;
    if (!a.tracked && !(await recentlySpent(tenantId, a.id, opts.now ?? new Date()))) continue;
    const r = await evaluateAccount(tenantId, a.id, opts);
    if ('accountId' in r) out.push(r);
  }
  await evaluateCommonCause(tenantId, opts.now);
  return out;
}

/**
 * G8 (requisito de A6, plan del 29 nov): causa común entre cuentas. Si 3 o más cuentas (o el 20 % de las seguidas, lo que
 * sea mayor) abren el mismo tipo de hallazgo de entrega o de medición en 6 horas, se abre UN hallazgo de agencia («N cuentas
 * a la vez: causa común probable») y los individuales quedan como evidencia suya: siguen en Hoy, pero no interrumpen por
 * separado (`notifyState` «comun» si aún no habían salido). E4: solo se juntan los que empiezan hasta 24 h después de
 * abrirse, no cuentan las cuentas vistas hace menos de 48 h y a las 48 h se cierra. Se cierra cuando bajan del umbral, y entonces
 * los que sigan abiertos vuelven a avisar por su cuenta.
 * Sin red: lo llama la evaluación de todas las cuentas y, cada 30 s, la tarea de avisos (las cuentas se evalúan sueltas).
 */
export async function evaluateCommonCause(tenantId: string, now: Date = new Date()): Promise<{ open: string[] }> {
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return { open: [] };
  const sim = settings.authMode === 'sim';
  const accounts = (await listAccounts(tenantId, { simulated: sim, trackedOnly: true })).filter((a) => a.simulated === sim);
  const ids = new Set(accounts.map((a) => a.id));
  const names = new Map(accounts.map((a) => [a.id, a.name ?? a.customerId]));
  const all = await fs.listFindings(tenantId);
  const live = all.filter((f) => f.status === 'abierto' && f.accountId && ids.has(f.accountId) && commonCauseEligible(f));
  const agency = all.filter((f) => f.accountId === null && f.causeKey.startsWith('comun:'));
  const openSince = new Map(agency.filter((f) => f.status === 'abierto' || f.status === 'silenciado').map((f) => [f.kind, f.episodeStartedAt]));
  // E4: las cuentas con menos de 48 h desde que se vieron no cuentan (abren de golpe sus hallazgos viejos).
  const groups = commonCauseGroups(live, accounts.length, now, openSince, new Map(accounts.map((a) => [a.id, a.firstSeenAt ?? null])));
  const kinds = new Set([...openSince.keys(), ...groups.keys()]);
  for (const kind of kinds) {
    const members = groups.get(kind) ?? [];
    const accs = [...new Set(members.map((m) => m.accountId as string))];
    const label = KIND_INFO[kind as FindingKind]?.label ?? kind;
    const result: RuleResult = members.length
      ? {
          outcome: 'hallazgo',
          reason: null,
          dataThrough: null,
          findings: [
            {
              kind: kind as FindingKind,
              scope: 'agencia',
              campaignNativeId: null,
              causeKey: commonCauseKey(kind),
              channel: 'interrupcion',
              recipient: 'gestor',
              severity: 'alta',
              fyi: false,
              // E4 (revisión de la tanda 3): no tranquiliza de más. Cuando muchas cuentas de una agencia caen a la vez, lo
              // primero a descartar es la facturación compartida, después un proveedor común y después Google.
              title: `${accs.length} cuentas con «${label}» a la vez: causa común probable`,
              lines: [
                `${accs.length} cuentas lo han abierto en menos de 6 horas (umbral: ${commonCauseThreshold(accounts.length)} de ${accounts.length}): ${accs.slice(0, 10).map((a) => names.get(a) ?? a).join(', ')}${accs.length > 10 ? '…' : ''}.`,
                '1) Si pagáis vosotros varias de estas cuentas, mira primero la facturación (perfil de pagos o tarjeta de la agencia).',
                '2) Mira el panel de estado de Google Ads.',
                '3) Si comparten web, formulario o centralita, pruébalo. Cada cuenta sigue en Hoy con su detalle.'
              ],
              data: { members: members.map((m) => m.id), accounts: accs },
              exposure: null,
              confidence: 'media'
            }
          ]
        }
      : { outcome: 'ok', reason: null, findings: [], dataThrough: null };
    // (Los únicos hallazgos de agencia de estos tipos son los comunes: `applyRuleResults` resuelve el que ya no se ve.)
    await applyRuleResults(tenantId, null, new Map([[kind as FindingKind, result]]), now);
    // Los individuales que aún no habían avisado esperan al común («comun», parche atómico); si el común se cierra, los
    // que sigan abiertos vuelven a la cola y avisan por su cuenta (revisor de la tanda 3B: nunca se quedan sin aviso).
    if (members.length) await holdForCommonCause(tenantId, members.map((m) => m.id), commonCauseKey(kind));
    else await releaseCommonCause(tenantId, kind);
  }
  return { open: [...groups.keys()] };
}

async function recentlySpent(tenantId: string, accountId: string, now: Date): Promise<boolean> {
  const from = addDays(now.toISOString().slice(0, 10), -14);
  const rows = await fs.dailyTotalsByAccount([accountId], from, now.toISOString().slice(0, 10), tenantId);
  return rows.some((r) => r.cost > 0);
}

/** Fuentes que mira la cabecera (para la pantalla). */
export const HEADER_SOURCES: AdsSource[] = CORE_SOURCES;
