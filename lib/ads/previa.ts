import 'server-only';

// Módulo Google Ads · tanda 6, punto 6.1: la vista previa antes de encender los avisos (Ajustes → «Vista previa de los
// avisos»). Dos mitades (docs/ads/REVISION-FABLE-TANDA5.md §3 y §6):
//  - «Qué te habría llegado»: la repetición de 90 días ya guardada, repartida con el reparto de «Avisos y tareas»: por
//    persona y por regla, interrupciones, correos y avisos del parte. Sin repetir nada (lee la última repetición).
//  - «Qué habrías perdido»: para un cambio de umbral (la propuesta de Aprendizaje o un paso hacia «más callado»), se repite
//    esa regla 90 días con el umbral de hoy y con el nuevo, y se comparan los episodios uno a uno con las marcas «era real»
//    y los casos de oro. Bajo demanda (botón), sin red ni cupo: solo lee lo ya descargado. No cambia ningún umbral.
// Funciones internas: quien llama ya comprobó el permiso admin.
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';
import { REPLAY_DAYS, REPLAYABLE, replayDefs, replayEpisodes, replayHistory } from '@/lib/ads/replay';
import { loadCalibration, loadMarks } from '@/lib/ads/calibration-store';
import { routingContext } from '@/lib/ads/avisos';
import { listOpenProposals } from '@/lib/ads/avisos-store';
import { getSettingsRow, listAccounts } from '@/lib/ads/store';
import { thresholdsOf } from '@/lib/ads/findings';
import { THRESHOLD_LIMITS, type Thresholds } from '@/lib/ads/thresholds';
import { KNOBS, loadAnswerFacts, proposeThreshold, ruleLabel, SUB_RULES, usefulByKind } from '@/lib/ads/usefulness';
import { listGoldenCases } from '@/lib/ads/signals';
import { teamDirectory } from '@/lib/core/capabilities';
import { addDays, zonedParts } from '@/lib/ads/rules';
import type { Resolution } from '@/lib/ads/avisos-rules';
import { compareEpisodes, goldenRows, marksWithAnswers, previewDeliveries, whatIfSummary, type DeliveryPreview, type EpisodeLite, type GoldenLite, type GoldenRow, type WhatIfSummary } from '@/lib/ads/previa-rules';

/** Una regla cuyo umbral se puede probar: la propuesta de Aprendizaje si la hay; si no, un paso hacia «más callado». */
export type KnobOption = { kind: FindingKind; rule: string; label: string; n: number; key: keyof Thresholds; keyLabel: string; from: number; to: number; min: number; max: number; source: 'propuesta' | 'paso'; text: string };

export type PreviewView = {
  simulated: boolean;
  shadow: boolean;
  hasDirectory: boolean;
  calibration: { at: string; by: string; mode: 'sim' | 'real'; days: number; accounts: number } | null;
  delivery: DeliveryPreview | null;
  knobs: KnobOption[];
  golden: { total: number; usable: number };
  /** A10 (plan §2.2): propuestas de tarea abiertas y las que llevan más de 24 h sin decidir. */
  proposals: { open: number; stale: number };
};

/** Las reglas que se pueden repetir y tienen un umbral que las hace más calladas, con el cambio a probar. */
/** Reglas de un tipo (tanda 6, R3): las de SUB_RULES o, si el tipo es una sola regla, el propio tipo. */
export const rulesOf = (kind: FindingKind): string[] => SUB_RULES[kind] ?? [kind];

export function knobOptions(t: Thresholds, proposals: Partial<Record<FindingKind, { key: string; to: number } | null>>): KnobOption[] {
  const out: KnobOption[] = [];
  // Por regla (como la propuesta de Aprendizaje desde la tanda 6): un tipo con varias reglas da una fila por cada una.
  for (const kind of Object.keys(KIND_INFO) as FindingKind[]) {
    if (!REPLAYABLE[kind]) continue;
    const rules = rulesOf(kind);
    for (const rule of rules) {
      const knob = KNOBS[rule];
      if (!knob) continue;
      const lim = THRESHOLD_LIMITS[knob.key];
      const label = rules.length > 1 ? `${KIND_INFO[kind].label} · ${ruleLabel(rule)}` : KIND_INFO[kind].label;
      const p = proposals[kind];
      if (p && p.key === knob.key) {
        out.push({ kind, rule, label, n: KIND_INFO[kind].n, key: knob.key, keyLabel: lim.label, from: t[knob.key], to: p.to, min: lim.min, max: lim.max, source: 'propuesta', text: `Propuesta de Aprendizaje (avisos marcados como ruido): ${knob.why}.` });
        continue;
      }
      const step = proposeThreshold(rule, t).proposal;
      out.push({ kind, rule, label, n: KIND_INFO[kind].n, key: knob.key, keyLabel: lim.label, from: t[knob.key], to: step?.to ?? t[knob.key], min: lim.min, max: lim.max, source: 'paso', text: step ? `Un paso más callado: ${knob.why}.` : 'Ya está en su límite: elige otro valor para probarlo.' });
    }
  }
  return out.sort((a, b) => a.n - b.n);
}

/** Lo que enseña la vista previa (sin repetir nada: usa la última repetición guardada). */
export async function previewView(tenantId: string, now: Date = new Date()): Promise<PreviewView> {
  const [settings, cal] = await Promise.all([getSettingsRow(tenantId), loadCalibration(tenantId)]);
  const simulated = settings?.authMode === 'sim';
  const t = thresholdsOf(settings);
  const hasDirectory = Boolean(teamDirectory());
  let delivery: DeliveryPreview | null = null;
  if (cal) {
    const ctx = await routingContext(tenantId);
    const clientOf = new Map((await listAccounts(tenantId)).map((a) => [a.id, a.clientId]));
    // Destinatarios por regla y cliente (el gestor es del cliente): se resuelve una vez por pareja.
    const memo = new Map<string, Resolution>();
    const pairs = new Set<string>();
    for (const a of cal.accounts) for (const k of Object.keys(a.rules)) pairs.add(`${k}|${clientOf.get(a.accountId) ?? ''}`);
    for (const p of pairs) {
      const [kind, clientId] = p.split('|');
      memo.set(p, await ctx.resolve({ kind, clientId: clientId || null }));
    }
    delivery = previewDeliveries(cal.accounts, (kind, accountId) => memo.get(`${kind}|${clientOf.get(accountId) ?? ''}`)!);
  }
  const useful = await usefulByKind(tenantId, now).catch((e) => {
    console.error('[ads] vista previa: tasa de útiles', e instanceof Error ? e.message : e);
    return null;
  });
  const proposals: Partial<Record<FindingKind, { key: string; to: number } | null>> = {};
  for (const [k, u] of Object.entries(useful ?? {})) proposals[k as FindingKind] = u?.proposal ? { key: u.proposal.key, to: u.proposal.to } : null;
  const golden = await listGoldenCases(tenantId, { limit: 500 });
  const open = await listOpenProposals(tenantId).catch(() => []);
  const stale = open.filter((p) => p.status === 'pendiente' && now.getTime() - new Date(p.createdAt).getTime() > 24 * 3_600_000).length;
  return {
    simulated,
    shadow: !settings?.alertsEnabled,
    hasDirectory,
    calibration: cal ? { at: cal.at, by: cal.by, mode: cal.mode, days: cal.days, accounts: cal.accounts.length } : null,
    delivery,
    knobs: knobOptions(t, proposals),
    golden: { total: golden.length, usable: golden.filter((g) => g.accountId && g.expectedKind).length },
    proposals: { open: open.length, stale }
  };
}

export class PreviewError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

export type WhatIfResult = {
  kind: FindingKind;
  label: string;
  keyLabel: string;
  from: number;
  to: number;
  days: number;
  accounts: number;
  errors: number;
  simulated: boolean;
  summary: WhatIfSummary;
  base: number;
  kept: number;
  /** Como mucho 10 de cada (los más recientes). */
  lost: { day: string; account: string; title: string; mark: 'real' | 'falsa' | null }[];
  delayed: { day: string; account: string; title: string; days: number }[];
  downgraded: { day: string; account: string; title: string }[];
  added: number;
  perAccount: { name: string; base: number; lost: number; delayed: number }[];
  golden: GoldenRow[];
};

/** Como mucho tantas cuentas por cálculo (la pantalla lo pide a mano; con 25 cuentas sobra). */
export const WHAT_IF_MAX_ACCOUNTS = 40;
const running = new Set<string>();

/**
 * «Qué habrías perdido» con `kind` a `to`: repite esa regla 90 días en cada cuenta seguida con el umbral de hoy y con el
 * nuevo, y compara. Solo la regla del cambio (la precedencia con las demás no se aplica: es una aproximación y se dice).
 * Uno a la vez por agencia. Sin red, sin cupo y sin cambiar nada.
 */
export async function computeWhatIf(tenantId: string, kind: FindingKind, rule: string, to: number, now: Date = new Date()): Promise<WhatIfResult> {
  // La regla tiene que ser de ese tipo (tanda 6: los umbrales van por regla).
  const knob = rulesOf(kind).includes(rule) ? KNOBS[rule] : undefined;
  if (!knob || !REPLAYABLE[kind]) throw new PreviewError('Esa regla no tiene un umbral que se pueda probar con la repetición.');
  const lim = THRESHOLD_LIMITS[knob.key];
  if (!Number.isFinite(to) || to < lim.min || to > lim.max) throw new PreviewError(`El valor tiene que estar entre ${lim.min} y ${lim.max}.`.replace(/\./g, ','));
  const settings = await getSettingsRow(tenantId);
  if (!settings || settings.authMode === 'none') throw new PreviewError('Primero conecta Google Ads (o el modo simulado) en Ajustes.');
  if (running.has(tenantId)) throw new PreviewError('Ya hay un cálculo en marcha: espera a que termine.');
  running.add(tenantId);
  try {
    const simulated = settings.authMode === 'sim';
    const t = thresholdsOf(settings);
    const tNew: Thresholds = { ...t, [knob.key]: to };
    const accounts = (await listAccounts(tenantId, { simulated, trackedOnly: true })).slice(0, WHAT_IF_MAX_ACCOUNTS);
    const base: EpisodeLite[] = [];
    const prop: EpisodeLite[] = [];
    let errors = 0;
    let days = 0;
    let from = '';
    let toDay = '';
    for (const acc of accounts) {
      const tz = acc.timeZone || 'Europe/Madrid';
      const changeDayOf = (d: Date) => zonedParts(d, tz).date;
      const name = acc.name ?? acc.customerId;
      try {
        const { h, today } = await replayHistory(tenantId, acc, now, t);
        const defs = replayDefs(changeDayOf).filter((d) => d.kind === kind);
        const f = addDays(today, -REPLAY_DAYS);
        const l = addDays(today, -1);
        const a = await replayEpisodes(h, defs, f, l, changeDayOf);
        const b = await replayEpisodes({ ...h, t: tNew }, defs, f, l, changeDayOf);
        days = Math.max(days, a.replay.days);
        from = !from || f < from ? f : from;
        toDay = !toDay || l > toDay ? l : toDay;
        base.push(...a.episodes.map((e) => ({ ...e, accountId: acc.id, accountName: name })));
        prop.push(...b.episodes.map((e) => ({ ...e, accountId: acc.id, accountName: name })));
      } catch (e) {
        errors++;
        console.error('[ads] vista previa (qué habrías perdido):', acc.id, e instanceof Error ? e.message : e);
      }
      await new Promise((r) => setTimeout(r, 0));
    }
    // Revisor de la tanda 6: sin ninguna cuenta repetida no hay dato; no se dice «no habría saltado nunca».
    if (!accounts.length) throw new PreviewError('No hay cuentas seguidas que repetir: activa el seguimiento de alguna cuenta en Ajustes.');
    if (accounts.length - errors === 0 || !days) throw new PreviewError('No se pudo repetir ninguna cuenta (sin datos suficientes): no hay nada que comparar. El detalle está en el registro.');
    // Hueco 1 (Fable): las marcas de la calibración (3 ejemplos por regla) y, para los demás, las respuestas reales de Hoy.
    const calibMarks = await loadMarks(tenantId);
    const answers = await loadAnswerFacts(tenantId, simulated, new Date(now.getTime() - (REPLAY_DAYS + 20) * 86_400_000)).catch(() => []);
    const golden: GoldenLite[] = (await listGoldenCases(tenantId, { limit: 500 })).map((g) => ({ id: g.id, title: g.title, caseType: g.caseType, accountId: g.accountId, accountName: g.accountName, expectedKind: g.expectedKind, occurredOn: g.occurredOn }));
    const cmp = compareEpisodes(base, prop);
    const marks = marksWithAnswers(cmp.lost, calibMarks, answers);
    const gold = goldenRows(golden, kind, base, prop, from || addDays(zonedParts(now, 'Europe/Madrid').date, -REPLAY_DAYS), toDay || zonedParts(now, 'Europe/Madrid').date);
    const recent = <T extends { day: string }>(xs: T[]) => [...xs].sort((x, y) => (x.day < y.day ? 1 : -1)).slice(0, 10);
    const perAccount = accounts
      .map((a) => {
        const name = a.name ?? a.customerId;
        return { name, base: base.filter((e) => !e.escalated && e.accountId === a.id).length, lost: cmp.lost.filter((e) => e.accountId === a.id).length, delayed: cmp.delayed.filter((d) => d.episode.accountId === a.id).length };
      })
      .filter((x) => x.base > 0);
    return {
      kind,
      label: KIND_INFO[kind].label,
      keyLabel: lim.label,
      from: t[knob.key],
      to,
      days,
      accounts: accounts.length - errors,
      errors,
      simulated,
      summary: whatIfSummary(cmp, marks, gold, days, { accounts: accounts.length - errors, errors }),
      base: cmp.base,
      kept: cmp.kept,
      lost: recent(cmp.lost).map((e) => ({ day: e.day, account: e.accountName, title: e.title, mark: marks[e.id] ?? null })),
      delayed: recent(cmp.delayed.map((d) => ({ ...d.episode, days: d.days }))).map((e) => ({ day: e.day, account: e.accountName, title: e.title, days: e.days })),
      downgraded: recent(cmp.downgraded).map((e) => ({ day: e.day, account: e.accountName, title: e.title })),
      added: cmp.added.length,
      perAccount,
      golden: gold
    };
  } finally {
    running.delete(tenantId);
  }
}
