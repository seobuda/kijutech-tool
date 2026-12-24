import 'server-only';

// Módulo Google Ads · calibración: repetición de los últimos 90 días (mejora N1 de la revisión del plan, tanda 3, lote 3C).
// Es la puerta de salida antes de encender cualquier aviso con cuentas reales: para cada cuenta seguida y cada día de los
// últimos 90 se construye la foto de la cuenta «como si hoy fuera ese día» con lo YA descargado (sin llamar a Google: no
// gasta cupo), se pasan las reglas de los hallazgos tal como están hoy y se cuenta cuántas veces habría saltado cada una,
// con qué nivel y con qué ejemplos. No crea hallazgos ni avisa. El resultado va a `ads_calibration_runs` y las marcas a
// `ads_calibration_marks` (lote 5B, migración 0096; antes, `ads_settings.state`) y lo enseña Ajustes → «Calibración».
//
// Lo que NO se puede repetir hacia atrás (se dice en pantalla): lo que depende de datos en vivo (estado de la cuenta,
// página caída, rechazos, nuestras fuentes), del dato horario (solo hay 4 semanas guardadas) o de la IA (lote de términos)
// y el diagnóstico (tiene su propia calibración). Lo que se repite con límites: el estado de las campañas y los
// presupuestos se reconstruyen con el historial de cambios guardado; el CRM se lee 130 días; las llamadas, 70.
import { addDays, SOURCES, zonedParts, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { applyPrecedence, silenceBroken, budgetChangeDays, KIND_INFO, runRule, type AccountInput, type Channel, type ChangeIn, type FindingKind, type RuleDef, type RuleResult } from '@/lib/ads/finding-rules';
import { allRuleDefs } from '@/lib/ads/signal-rules';
import * as fs from '@/lib/ads/findings-store';
import { HISTORY_DAYS, thresholdsOf } from '@/lib/ads/findings';
import { getSettingsRow, listAccounts } from '@/lib/ads/store';
import { loadCalls, loadClosures, loadCrm, loadLeadForms } from '@/lib/ads/signals';
import { calendarFor } from '@/lib/ads/diagnosis-store';
import { createHash } from 'node:crypto';
import { enqueueJob } from '@/lib/core/jobs';
import { findExample, loadCalibration, loadMarks, saveCalibration, setMark } from '@/lib/ads/calibration-store';
import { usefulByKind, type KindUsefulness } from '@/lib/ads/usefulness';
import type { AdsAccount } from '@/lib/db/schema';

export const REPLAY_DAYS = 90;
/** Hora (UTC) de la evaluación repetida de cada día: media mañana en Madrid, cuando las reglas diarias ya corrieron. */
const REPLAY_HOUR_UTC = 9;
/** Trabajo de la cola (sin red: solo lee tablas) y tarea del planificador que lo encola una vez por semana. */
export const CALIBRATION_JOB = 'ads.calibrar';
export const ADS_CALIBRATION_TASK = 'ads calibracion';
const DEFAULT_TZ = 'Europe/Madrid';
const EXAMPLES_PER_RULE = 3;

/** Reglas que se repiten, con lo que hay que saber de cada una (límite de la repetición). */
export const REPLAYABLE: Partial<Record<FindingKind, string>> = {
  campana_parada_desbocada: 'Solo la parte diaria (caída de impresiones de ayer y gasto por encima del presupuesto). La parte por horas no se puede repetir: el dato horario solo se guarda 4 semanas.',
  medicion_rota: 'Cero e inflada, completas. La prueba del formulario y la etiqueta usan lo último guardado de la página, con su gasto de 7 días de hoy, y el historial de etiquetas solo guarda 45 días.',
  ritmo_gasto: 'Sin «presupuesto agotado antes de las 14:00», que necesita el dato horario.',
  pausado_aportaba: 'Con el historial de cambios guardado desde que se conectó la cuenta.',
  cambio_ajeno: 'Con el historial de cambios guardado; sin las reapariciones de la auditoría.',
  lead_no_llega: 'Con el CRM de los últimos 130 días: los primeros días repetidos no tienen 8 semanas de base.',
  llamadas: 'Con las llamadas de los últimos 70 días: los primeros días repetidos no tienen base.',
  lanzamiento: 'Completa.'
};
/** Reglas que no se pueden repetir hacia atrás y por qué. */
export const NOT_REPLAYABLE: Partial<Record<FindingKind, string>> = {
  fuente_sin_datos: 'Mira si nuestras descargas van al día ahora mismo: no tiene pasado que repetir.',
  cuenta_no_sirve: 'Depende del estado de la cuenta y del dato horario de hoy: no hay historial guardado.',
  landing_caida: 'Depende de comprobar la página en vivo: no se guarda el historial de cada comprobación.',
  rechazo_con_gasto: 'Solo se guarda la última foto de las políticas de anuncios.',
  termino_come_gasto: 'Lo decide el lote de términos con la IA: se mide en su propia pantalla.',
  lote_terminos: 'Es una rutina semanal, no una alarma.',
  caida_leads: 'El diagnóstico tiene su propia calibración semanal (pantalla Diagnóstico).'
};

// --- Tipos del resultado ------------------------------------------------------------------------------------------------

export type ReplayExample = { id: string; day: string; title: string; channel: Channel; level: string; confidence: string };
export type RuleTally = {
  /** Días con resultado firme («bien» o «hallazgo») y días «sin comprobar». */
  checked: number;
  unchecked: number;
  /** Días con al menos un hallazgo de esta regla. */
  findingDays: number;
  /** Veces que habría saltado (un hallazgo nuevo; los días siguientes del mismo hallazgo no cuentan) y por canal. */
  episodes: number;
  interrupciones: number;
  parte: number;
  /** Veces por rama y nivel (p. ej. «cero · alarma», «cero · sospecha», «dia»). */
  levels: Record<string, number>;
  /** Los últimos ejemplos (como mucho 3). */
  examples: ReplayExample[];
  /** Motivo del último «sin comprobar» (para explicar «sin datos»). */
  lastUnchecked: string | null;
};
export type AccountReplay = { accountId: string; name: string; from: string; to: string; days: number; rules: Partial<Record<FindingKind, RuleTally>>; error?: string };
export type CalibrationState = { at: string; by: string; mode: 'sim' | 'real'; days: number; accounts: AccountReplay[] };
export type CalibrationMark = 'real' | 'falsa';

// --- Foto «como si hoy fuera el día X» (puro) ---------------------------------------------------------------------------

const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;

/**
 * Estado de una campaña el día X: el actual salvo que el historial guardado tenga un cambio de estado posterior; entonces,
 * lo contrario de lo que dejó el primero de ellos (si la activaron después, estaba pausada; si la pausaron, activa).
 */
export function statusAt(c: { nativeId: string; status: string | null }, later: ChangeIn[]): string | null {
  const ch = later
    .filter((x) => x.campaignNativeId === c.nativeId && (x.resourceType ?? '').toUpperCase() === 'CAMPAIGN' && x.changedFields.some((f) => /(^|\.)status$/.test(f)))
    .sort((x, y) => x.changeAt.getTime() - y.changeAt.getTime())[0];
  const nv = (ch?.newValue as { campaign?: { status?: string } } | null | undefined)?.campaign?.status;
  if (!ch || !nv) return c.status;
  return nv === 'ENABLED' ? 'PAUSED' : 'ENABLED';
}

/**
 * La foto de la cuenta el día `day` a partir de la foto con todo el histórico (`h`): solo los días anteriores, el historial
 * de cambios de los 32 días previos, el estado de cada campaña de entonces, y sin lo que es «en vivo» (dato horario,
 * políticas, comprobaciones de la página). Las fuentes se dan por sanas: se repiten las reglas, no las descargas; los
 * días que falten siguen diciendo «sin comprobar» por su cobertura.
 */
export function inputAt(h: AccountInput, day: string, changeDayOf: (d: Date) => string): AccountInput {
  const now = new Date(`${day}T${String(REPLAY_HOUR_UTC).padStart(2, '0')}:00:00Z`);
  const from = addDays(day, -HISTORY_DAYS);
  const inWindow = (d: string) => d < day && d >= from;
  const changesSince = now.getTime() - 32 * 86_400_000;
  const later = h.changes.filter((c) => c.changeAt >= now);
  const campaigns = h.campaigns.map((c) => ({ ...c, status: statusAt(c, later) }));
  // Un presupuesto que cambió de importe después de ese día: su importe de entonces no se sabe (sin comprobar).
  const budgets = h.budgets.map((b) => {
    const ids = new Set(h.campaigns.filter((c) => c.budgetNativeId === b.nativeId).map((c) => c.nativeId));
    return budgetChangeDays({ changes: later }, b.nativeId, ids, changeDayOf).length ? { ...b, amount: null } : b;
  });
  const yesterday = addDays(day, -1);
  const crm = h.crm
    ? { ...h.crm, health: 'sana' as const, lastOkAt: now, lastError: null, completeThrough: h.crm.completeThrough && h.crm.completeThrough < yesterday ? h.crm.completeThrough : yesterday, days: h.crm.days.filter((d) => d.day < day) }
    : h.crm;
  const calls = h.calls ? { ...h.calls, to: h.calls.to && h.calls.to < yesterday ? h.calls.to : yesterday, rows: h.calls.rows.filter((r) => r.day < day) } : h.calls;
  const leadForms = h.leadForms ? { ...h.leadForms, rows: h.leadForms.rows.filter((r) => r.day < day) } : h.leadForms;
  return {
    ...h,
    today: day,
    hour: REPLAY_HOUR_UTC + 1,
    now,
    campaigns,
    budgets,
    daily: h.daily.filter((d) => inWindow(d.day)),
    covered: new Set([...h.covered].filter(inWindow)),
    hourly: [],
    hourlyDays: new Set(),
    hourlyThrough: null,
    policies: [],
    landing: h.landing.map((l) => ({ ...l, lastCheckAt: null, lastCheckStatus: null, lastCheckOk: null, consecutiveFailures: 0, formStatus: null, formFailures: 0, formChangedAt: l.formChangedAt && l.formChangedAt < now ? l.formChangedAt : null })),
    changes: h.changes.filter((c) => c.changeAt < now && c.changeAt.getTime() >= changesSince),
    conversions: h.conversions.filter((c) => inWindow(c.day)),
    health: { ...SANA },
    sourceDetail: undefined,
    auditRegressions: [],
    crm,
    calls,
    leadForms,
    bidding: (h.bidding ?? []).filter((b) => b.day < day)
  };
}

// --- Repetición de una cuenta (puro) ------------------------------------------------------------------------------------

/** Id corto y estable de un ejemplo (para las marcas): huella de la causa y el día. */
export function exampleId(causeKey: string, day: string): string {
  return createHash('sha256').update(`${causeKey}|${day}`).digest('base64url').slice(0, 16);
}

/**
 * «Bien» que en realidad es «sin datos para afirmar» de la regla entera (todas las series con pocas conversiones, o sin
 * acciones principales). Si solo algunas acciones van cortas y la cuenta entera sí se probó, el día cuenta como comprobado.
 */
const NO_DATA_OK = /^sin datos para afirmar: (menos de|la cuenta no tiene)/;

const emptyTally = (): RuleTally => ({ checked: 0, unchecked: 0, findingDays: 0, episodes: 0, interrupciones: 0, parte: 0, levels: {}, examples: [], lastUnchecked: null });

/** Rama y nivel de un borrador, para contar por separado (p. ej. «cero · sospecha»). */
export function levelOf(d: { channel: string; data: Record<string, unknown> }): string {
  const parts = [d.data.branch, d.data.level].filter((x): x is string => typeof x === 'string' && x.length > 0);
  return parts.length ? parts.join(' · ') : d.channel;
}

/**
 * Repite las reglas `defs` día a día de `from` a `to` (ambos incluidos) con la foto de `h`. Un hallazgo cuenta una vez
 * (cuando aparece); mientras su regla lo siga viendo o no pueda comprobarse, sigue vivo y no vuelve a contar; si su regla
 * lo deja de ver con resultado firme, se cierra y otra aparición cuenta de nuevo (como el ciclo de vida de findings.ts,
 * sin descartes ni silencios: se mide la regla, no al gestor). La precedencia se aplica igual que en la evaluación real.
 */
export function replayAccount(h: AccountInput, defs: RuleDef[], from: string, to: string, changeDayOf: (d: Date) => string): AccountReplay {
  const it = replaySteps(h, defs, from, to, changeDayOf);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** Días repetidos entre dos cesiones del bucle de eventos (menor de la tanda 3: 90 días seguidos lo bloqueaban). */
export const REPLAY_YIELD_DAYS = 7;
/**
 * La misma repetición, cediendo el bucle de eventos cada `REPLAY_YIELD_DAYS` días: con 25 cuentas, 90 días y 8 reglas,
 * las peticiones de la web y los avisos no esperan a que acabe una cuenta entera.
 */
export async function replayAccountYielding(h: AccountInput, defs: RuleDef[], from: string, to: string, changeDayOf: (d: Date) => string, every = REPLAY_YIELD_DAYS): Promise<AccountReplay> {
  const it = replaySteps(h, defs, from, to, changeDayOf);
  for (let n = 1; ; n++) {
    const r = it.next();
    if (r.done) return r.value;
    if (n % Math.max(1, every) === 0) await new Promise<void>((res) => setImmediate(res));
  }
}

/** El recorrido día a día de `replayAccount`, como generador: cede después de cada día repetido. `sink` (tanda 6, vista
 *  previa): recibe cada episodio nuevo y cada escalada a interrupción, para quien necesita la lista entera (no 3 ejemplos). */
function* replaySteps(h: AccountInput, defs: RuleDef[], from: string, to: string, changeDayOf: (d: Date) => string, sink?: (e: ReplayEpisode) => void): Generator<void, AccountReplay, void> {
  const rules: Partial<Record<FindingKind, RuleTally>> = {};
  for (const d of defs) rules[d.kind] = emptyTally();
  // Por causa viva: su regla y el canal con el que salió (B1: si escala del parte a interrupción, esa interrupción cuenta).
  const alive = new Map<string, { kind: FindingKind; channel: Channel; data: Record<string, unknown> }>();
  let days = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    days++;
    const a = inputAt(h, day, changeDayOf);
    const results = new Map<FindingKind, RuleResult>();
    for (const def of defs) results.set(def.kind, runRule(def, a));
    for (const [kind, r] of results) {
      const t = rules[kind]!;
      if (r.outcome === 'no_comprobado') {
        t.unchecked++;
        t.lastUnchecked = r.reason ? r.reason.slice(0, 120) : null;
      } else if (r.outcome === 'ok' && NO_DATA_OK.test(r.reason ?? '')) {
        // Revisor: «bien, pero sin datos para afirmar» no es un día comprobado (si no, una cuenta con pocas conversiones
        // daría 90 días «comprobados» y la regla saldría «lista» sin haber probado nada).
        t.unchecked++;
        t.lastUnchecked = (r.reason ?? '').slice(0, 120);
      } else t.checked++;
      if (r.findings.length) t.findingDays++;
    }
    const drafts = [...results.values()].flatMap((r) => r.findings);
    const { emit, suppressed } = applyPrecedence(drafts);
    // Como en findings.ts: una conversión termina la racha de la cuenta, y la racha sustituye a los de cada acción.
    for (const [cause, x] of [...alive]) if (silenceBroken(x.data, results.get(x.kind)?.lastConversionDay)) alive.delete(cause);
    for (const d of drafts) {
      const old = d.absorbs && !alive.has(d.causeKey) ? d.absorbs.keys.find((k) => alive.has(k)) : undefined;
      if (!old) continue;
      alive.set(d.causeKey, { ...alive.get(old)!, data: d.data });
      alive.delete(old);
    }
    for (const d of emit) {
      const prev = alive.get(d.causeKey);
      if (prev) prev.data = d.data;
      if (prev) {
        // B1 (revisión de la tanda 3): un hallazgo vivo que pasa del parte a interrupción (p. ej. sospecha → alarma de la
        // regla 12) interrumpe en la vida real (`touch` le cambia el canal y `pendingInterruptions` lo recoge): cuenta como
        // interrupción, sin ser un episodio nuevo.
        if (prev.channel === 'parte' && d.channel === 'interrupcion') {
          prev.channel = 'interrupcion';
          const t = rules[d.kind];
          if (!t) continue;
          t.interrupciones++;
          const level = levelOf(d);
          t.levels[level] = (t.levels[level] ?? 0) + 1;
          t.examples.push({ id: exampleId(d.causeKey, day), day, title: d.title.slice(0, 140), channel: d.channel, level, confidence: d.confidence });
          if (t.examples.length > EXAMPLES_PER_RULE) t.examples.shift();
          sink?.({ id: exampleId(d.causeKey, day), kind: d.kind, causeKey: d.causeKey, day, channel: d.channel, escalated: true, title: d.title.slice(0, 140) });
        }
        continue;
      }
      alive.set(d.causeKey, { kind: d.kind, channel: d.channel, data: d.data });
      const t = rules[d.kind];
      if (!t) continue;
      t.episodes++;
      if (d.channel === 'interrupcion') t.interrupciones++;
      else if (d.channel === 'parte') t.parte++;
      const level = levelOf(d);
      t.levels[level] = (t.levels[level] ?? 0) + 1;
      t.examples.push({ id: exampleId(d.causeKey, day), day, title: d.title.slice(0, 140), channel: d.channel, level, confidence: d.confidence });
      if (t.examples.length > EXAMPLES_PER_RULE) t.examples.shift();
      sink?.({ id: exampleId(d.causeKey, day), kind: d.kind, causeKey: d.causeKey, day, channel: d.channel, escalated: false, title: d.title.slice(0, 140) });
    }
    // Lo tapado por precedencia que ya estaba vivo sigue vivo (como en la evaluación real).
    const seen = new Set([...emit.map((d) => d.causeKey), ...suppressed.map((s) => s.draft.causeKey)]);
    for (const [cause, { kind }] of [...alive]) {
      const r = results.get(kind);
      if (!r || r.outcome === 'no_comprobado' || r.uncheckedCauses?.includes(cause)) continue;
      if (!seen.has(cause)) alive.delete(cause);
    }
    yield;
  }
  return { accountId: h.accountId, name: h.name, from, to, days, rules };
}

/** Un episodio de la repetición (tanda 6): cuando aparece, o cuando un episodio vivo escala del parte a interrupción. */
export type ReplayEpisode = { id: string; kind: FindingKind; causeKey: string; day: string; channel: Channel; escalated: boolean; title: string };

/**
 * Tanda 6 (vista previa «qué habrías perdido»): la misma repetición que `replayAccountYielding`, pero devolviendo además la
 * lista entera de episodios (no solo los 3 últimos ejemplos). Mismo recuento, mismo ciclo de vida.
 */
export async function replayEpisodes(h: AccountInput, defs: RuleDef[], from: string, to: string, changeDayOf: (d: Date) => string, every = REPLAY_YIELD_DAYS): Promise<{ replay: AccountReplay; episodes: ReplayEpisode[] }> {
  const episodes: ReplayEpisode[] = [];
  const it = replaySteps(h, defs, from, to, changeDayOf, (e) => episodes.push(e));
  for (let n = 1; ; n++) {
    const r = it.next();
    if (r.done) return { replay: r.value, episodes };
    if (n % Math.max(1, every) === 0) await new Promise<void>((res) => setImmediate(res));
  }
}

/** Las reglas que se repiten (las de la evaluación real, filtradas). */
export function replayDefs(changeDayOf: (d: Date) => string): RuleDef[] {
  return allRuleDefs(changeDayOf).filter((d) => d.kind in REPLAYABLE);
}

// --- Veredicto por regla y carga por cuenta (puro) ----------------------------------------------------------------------

export type Verdict = 'lista' | 'poca_prueba' | 'ruidosa' | 'sin_datos' | 'no_se_puede';
export type RuleVerdict = { kind: FindingKind; verdict: Verdict; text: string; episodes: number; interruptionsPerAccountMonth: number | null; partePerAccountWeek: number | null; checked: number; marks: { real: number; falsa: number }; /** Lo más que puede interrumpir con estos datos (95 %). */ upperBoundMonth: number | null };

/**
 * Interrupciones por cuenta y mes a partir de las que una regla es «demasiado ruidosa». E7 (revisión de la tanda 3): 0,34
 * (una por cuenta y trimestre, la condición de la semana 4 del encendido); con 1 por regla, ocho reglas «listas» sumaban
 * 7 al mes. El total por cuenta lo sigue vigilando `accountLoad` (< 1 al mes).
 */
export const NOISY_INTERRUPTIONS_MONTH = 0.34;
/** Hallazgos del parte por cuenta y semana a partir de los que una regla es «demasiado ruidosa» (objetivo total: < 4). */
export const NOISY_PARTE_WEEK = 1;
/** Días comprobados (sumando cuentas) por debajo de los que no hay datos para decir nada (E7: de 28 a 60). */
export const MIN_CHECKED_DAYS = 60;

const dec = (v: number) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');

/** Límite superior unilateral al 95 % de una cuenta de Poisson con k sucesos (0 → 3, la «regla del 3»). */
const POISSON_UPPER_95 = [3.0, 4.74, 6.3, 7.75, 9.15, 10.51, 11.84, 13.15, 14.44, 15.71, 16.96];
/**
 * E7: cota superior al 95 % de las interrupciones por cuenta y mes con `ints` saltos en `checked` días-cuenta. Con pocos
 * días la cota es alta: la repetición descarta reglas ruidosas, pero con 2 cuentas no demuestra que una regla sea
 * silenciosa (con 0 saltos hacen falta unos 265 días-cuenta para bajar de 0,34).
 */
export function interruptionUpperBound(ints: number, checked: number): number {
  if (checked <= 0) return Infinity;
  const k = Math.max(0, Math.round(ints));
  const upper = k < POISSON_UPPER_95.length ? POISSON_UPPER_95[k] : k + 1.96 * Math.sqrt(k) + 1;
  return upper / (checked / 30);
}

/** Recomendación para una regla con la repetición de todas las cuentas y las marcas «era real» / «falsa». */
export function ruleVerdict(kind: FindingKind, accounts: AccountReplay[], marks: Record<string, CalibrationMark>): RuleVerdict {
  const base = { kind, episodes: 0, interruptionsPerAccountMonth: null, partePerAccountWeek: null, checked: 0, marks: { real: 0, falsa: 0 }, upperBoundMonth: null };
  if (NOT_REPLAYABLE[kind]) return { ...base, verdict: 'no_se_puede', text: `No se puede repetir: ${NOT_REPLAYABLE[kind]}` };
  const ts = accounts.map((a) => a.rules[kind]).filter((t): t is RuleTally => Boolean(t));
  const checked = ts.reduce((s, t) => s + t.checked, 0);
  const episodes = ts.reduce((s, t) => s + t.episodes, 0);
  const ints = ts.reduce((s, t) => s + t.interrupciones, 0);
  const parte = ts.reduce((s, t) => s + t.parte, 0);
  const m = { real: 0, falsa: 0 };
  for (const t of ts) for (const ex of t.examples) if (marks[ex.id]) m[marks[ex.id]]++;
  if (checked < MIN_CHECKED_DAYS) {
    const why = ts.find((t) => t.lastUnchecked)?.lastUnchecked;
    return { ...base, checked, episodes, marks: m, verdict: 'sin_datos', text: `Sin datos: solo se pudo comprobar ${checked} día${checked === 1 ? '' : 's'} sumando todas las cuentas${why ? ` (último motivo: ${why})` : ''}. Hacen falta ${MIN_CHECKED_DAYS} para decir si es ruidosa.` };
  }
  const im = ints / (checked / 30);
  const pw = parte / (checked / 7);
  const ub = interruptionUpperBound(ints, checked);
  const nums = `${episodes} vez${episodes === 1 ? '' : 'es'} en ${checked} días-cuenta: ${dec(im)} interrupciones por cuenta y mes y ${dec(pw)} avisos del parte por cuenta y semana`;
  const bound = `Con estos datos, como mucho ${dec(ub)} interrupciones por cuenta y mes`;
  const falseMostly = m.falsa >= 2 && m.falsa >= m.real;
  const common = { ...base, checked, episodes, marks: m, interruptionsPerAccountMonth: im, partePerAccountWeek: pw, upperBoundMonth: ub };
  if (im >= NOISY_INTERRUPTIONS_MONTH || pw >= NOISY_PARTE_WEEK || falseMostly) {
    const why = [im >= NOISY_INTERRUPTIONS_MONTH ? `interrumpe ${dec(im)} veces por cuenta y mes (el límite por regla es una por trimestre, ${dec(NOISY_INTERRUPTIONS_MONTH)} al mes)` : '', pw >= NOISY_PARTE_WEEK ? `ocupa ${dec(pw)} avisos del parte por cuenta y semana` : '', falseMostly ? `${m.falsa} de ${m.real + m.falsa} ejemplos marcados eran falsas alarmas` : ''].filter(Boolean).join('; ');
    return { ...common, verdict: 'ruidosa', text: `Demasiado ruidosa: ${why}. ${nums}.` };
  }
  if (ub > NOISY_INTERRUPTIONS_MONTH) {
    return { ...common, verdict: 'poca_prueba', text: `Sin ruido, pero poca prueba: ${nums}. ${bound}, por encima del límite de ${dec(NOISY_INTERRUPTIONS_MONTH)}: hacen falta más cuentas o más días para decir que es silenciosa.` };
  }
  return {
    ...common,
    verdict: 'lista',
    text: episodes ? `Lista para encender: ${nums}. ${bound}. Marca los ejemplos como «era real» o «falsa» para confirmarlo.` : `Lista para encender, pero no habría saltado nunca en ${checked} días-cuenta: no hay prueba de que detecte algo (guarda un caso de oro si conoces uno). ${bound}.`
  };
}

export type AccountLoad = { accountId: string; name: string; interruptionsPerMonth: number; partePerWeek: number; ok: boolean };
/** Carga de una cuenta con todas las reglas repetidas: interrupciones al mes (< 1) y avisos del parte a la semana (< 4). */
export function accountLoad(a: AccountReplay): AccountLoad {
  const ts = Object.values(a.rules).filter((t): t is RuleTally => Boolean(t));
  const im = a.days ? ts.reduce((s, t) => s + t.interrupciones, 0) / (a.days / 30) : 0;
  const pw = a.days ? ts.reduce((s, t) => s + t.parte, 0) / (a.days / 7) : 0;
  return { accountId: a.accountId, name: a.name, interruptionsPerMonth: im, partePerWeek: pw, ok: im < 1 && pw < 4 };
}

// --- Con la base de datos -----------------------------------------------------------------------------------------------

// Lote 5B (tanda 5): la repetición y sus marcas se guardan en tablas propias (lib/ads/calibration-store.ts).

/** Foto con todo el histórico que necesita la repetición de una cuenta (90 días + 210 de base), sin dato horario. */
async function historyInput(tenantId: string, acc: AdsAccount, now: Date, t: AccountInput['t']): Promise<{ h: AccountInput; today: string }> {
  const tz = acc.timeZone || DEFAULT_TZ;
  const today = zonedParts(now, tz).date;
  const from = addDays(today, -REPLAY_DAYS);
  const raw = await fs.loadAccountRaw(acc.id, addDays(from, -HISTORY_DAYS), addDays(today, 1), new Date(Date.parse(`${from}T00:00:00Z`) - 32 * 86_400_000));
  const goal = acc.clientId ? await fs.latestGoal(tenantId, acc.clientId) : null;
  const [crm, calls, leadForms, closures] = await Promise.all([loadCrm(tenantId, acc, now), loadCalls(acc.id), loadLeadForms(acc.id), loadClosures(tenantId, acc.id, from)]);
  const holidays = (await calendarFor(tenantId, acc, addDays(from, -35), today).catch(() => [])).filter((e) => e.kind === 'festivo').map((e) => ({ day: e.day, endDay: e.endDay, title: e.title }));
  const h: AccountInput = {
    accountId: acc.id,
    name: acc.name ?? acc.customerId,
    status: acc.status,
    currency: acc.currency,
    accountType: acc.accountType ?? null,
    today,
    hour: 10,
    now,
    ...raw,
    hourlyDays: new Set(),
    hourlyThrough: null,
    goal: goal ? { kind: goal.kind as 'provisional' | 'acordado', cplMax: goal.cplMax ? Number(goal.cplMax) : null, budgetUsual: goal.budgetUsual ? Number(goal.budgetUsual) : null } : null,
    health: { ...SANA },
    firstSeenAt: acc.firstSeenAt,
    auditRegressions: [],
    crm,
    calls,
    leadForms,
    closures,
    holidays,
    t
  };
  return { h, today };
}

/** Tanda 6 (vista previa): la foto con todo el histórico de una cuenta, la misma que usa la repetición semanal. */
export async function replayHistory(tenantId: string, acc: AdsAccount, now: Date, t: AccountInput['t']): Promise<{ h: AccountInput; today: string }> {
  return historyInput(tenantId, acc, now, t);
}

/**
 * Repite los últimos 90 días de cada cuenta seguida del modo actual (simulado o real) y guarda el recuento. Sin red: solo
 * lee las tablas ya descargadas. No crea hallazgos ni avisa.
 */
export async function runCalibration(tenantId: string, opts: { now?: Date; by?: string } = {}): Promise<{ accounts: number; errors: number } | { skipped: string }> {
  const now = opts.now ?? new Date();
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return { skipped: 'Google Ads no está configurado' };
  const sim = settings.authMode === 'sim';
  const t = thresholdsOf(settings);
  const out: AccountReplay[] = [];
  let errors = 0;
  for (const acc of await listAccounts(tenantId, { simulated: sim, trackedOnly: true })) {
    const tz = acc.timeZone || DEFAULT_TZ;
    const changeDayOf = (d: Date) => zonedParts(d, tz).date;
    try {
      const { h, today } = await historyInput(tenantId, acc, now, t);
      out.push(await replayAccountYielding(h, replayDefs(changeDayOf), addDays(today, -REPLAY_DAYS), addDays(today, -1), changeDayOf));
    } catch (e) {
      errors++;
      console.error('[ads] calibración:', acc.id, e instanceof Error ? e.message : e);
      out.push({ accountId: acc.id, name: acc.name ?? acc.customerId, from: '', to: '', days: 0, rules: {}, error: 'No se pudo repetir esta cuenta (detalle en el registro).' });
    }
    // Una cuenta cada vez: deja respirar al resto del proceso.
    await new Promise((r) => setTimeout(r, 0));
  }
  const state: CalibrationState = { at: now.toISOString(), by: (opts.by ?? 'semanal').slice(0, 120), mode: sim ? 'sim' : 'real', days: REPLAY_DAYS, accounts: out };
  await saveCalibration(tenantId, state);
  return { accounts: out.length, errors };
}

/** Encola la repetición (botón «Repetir 90 días» y la tarea semanal). Un solo trabajo abierto a la vez. */
export async function enqueueCalibration(tenantId: string, by: string): Promise<{ created: boolean }> {
  const r = await enqueueJob({ tenantId, kind: CALIBRATION_JOB, payload: { by: by.slice(0, 120) }, scopeType: 'cuenta', scopeId: '', priority: 8, dedupeKey: `${CALIBRATION_JOB}:abierta` });
  return { created: r.created };
}

const G = globalThis as unknown as { __kijuAdsCalib?: Map<string, number> };
/**
 * Tarea del planificador: una vez por hora mira si toca la repetición semanal (lunes desde las 05:00 de Madrid, si la
 * última tiene más de 6 días). Sin red ni coste.
 */
export async function weeklyCalibration(tenantId: string, now: Date = new Date()): Promise<void> {
  const seen = (G.__kijuAdsCalib ??= new Map());
  const hour = Math.floor(now.getTime() / 3_600_000);
  if (seen.get(tenantId) === hour) return;
  seen.set(tenantId, hour);
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') return;
  const md = zonedParts(now, DEFAULT_TZ);
  if (new Date(`${md.date}T12:00:00Z`).getUTCDay() !== 1 || md.hour < 5) return;
  const last = await loadCalibration(tenantId);
  if (last && now.getTime() - Date.parse(last.at) < 6 * 86_400_000) return;
  await enqueueCalibration(tenantId, 'semanal');
}

/** Error con un mensaje para el usuario (el resto, genérico). */
export class CalibrationError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

/**
 * Marca un ejemplo como «era real» o «falsa» (null la quita). Se guarda aparte: repetir no borra las marcas. Lote 5B: una
 * sola sentencia por marca (insertar o actualizar, o borrar), sin leer y reescribir las demás.
 */
export async function markCalibrationExample(tenantId: string, id: string, mark: CalibrationMark | null, userId: number | null = null): Promise<void> {
  // Revisor: solo ids de ejemplos de la repetición guardada (nada de claves inventadas).
  const where = findExample(await loadCalibration(tenantId), id);
  if (!where) throw new CalibrationError('Ese ejemplo ya no está en la última repetición: recarga la página.');
  try {
    await setMark(tenantId, id, mark, where, userId);
  } catch (e) {
    // Revisor: la cuenta del ejemplo se borró después de la repetición (clave ajena de ads_accounts).
    if ((e as { code?: string; cause?: { code?: string } })?.code === '23503' || (e as { cause?: { code?: string } })?.cause?.code === '23503') throw new CalibrationError('La cuenta de ese ejemplo ya no existe: repite los 90 días.');
    throw e;
  }
}

export type CalibrationView = {
  state: Omit<CalibrationState, 'accounts'> | null;
  accounts: (AccountReplay & { load: AccountLoad })[];
  /** G7 (lote 5B): la tasa de avisos útiles de cada regla con las respuestas reales (null si no se pudo leer). */
  verdicts: (RuleVerdict & { label: string; n: number; limit: string | null; useful: KindUsefulness | null })[];
  marks: Record<string, CalibrationMark>;
  simulated: boolean;
};

/** Lo que enseña Ajustes → Calibración. */
export async function calibrationView(tenantId: string): Promise<CalibrationView> {
  const [settings, st, marks] = await Promise.all([getSettingsRow(tenantId), loadCalibration(tenantId), loadMarks(tenantId)]);
  // La tasa de útiles es un añadido: si falla, la calibración se enseña igual.
  const useful = await usefulByKind(tenantId).catch((e) => {
    console.error('[ads] tasa de avisos útiles (calibración):', e instanceof Error ? e.message : e);
    return null;
  });
  const accounts = (st?.accounts ?? []).map((a) => ({ ...a, load: accountLoad(a) }));
  const kinds = (Object.keys(KIND_INFO) as FindingKind[]).sort((x, y) => KIND_INFO[x].n - KIND_INFO[y].n);
  const verdicts = kinds.map((k) => ({ ...ruleVerdict(k, st?.accounts ?? [], marks), label: KIND_INFO[k].label, n: KIND_INFO[k].n, limit: REPLAYABLE[k] ?? null, useful: useful?.[k] ?? null }));
  return { state: st ? { at: st.at, by: st.by, mode: st.mode, days: st.days } : null, accounts, verdicts, marks, simulated: settings?.authMode === 'sim' };
}
