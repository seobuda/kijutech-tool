// Módulo Google Ads · tanda 6, punto 6.1 (docs/ads/REVISION-FABLE-TANDA5.md §3 y §6): la vista previa antes de encender los
// avisos. Reglas puras (sin base de datos ni red; se prueban en tests/ads-previa.test.ts):
//  - «Qué te habría llegado»: con la repetición de 90 días ya guardada (lib/ads/replay.ts) y el reparto de «Avisos y
//    tareas» (lib/ads/avisos-rules.ts `resolveRecipients`), cuántas interrupciones, correos y avisos del parte le habrían
//    llegado a cada persona y por cada regla, al mes.
//  - «Qué habrías perdido»: con la lista entera de episodios de dos repeticiones (umbral de hoy y umbral propuesto), qué
//    avisos desaparecen, cuáles llegan más tarde, cuáles bajan de interrupción al parte, cuántos de los perdidos estaban
//    marcados «era real», y qué casos de oro dejaría de ver (o callaría, si eran falsas alarmas).
// Nada de esto avisa, crea hallazgos ni cambia umbrales.
import { addDays, daysBetween } from '@/lib/ads/rules';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';
import type { Resolution } from '@/lib/ads/avisos-rules';

// --- «Qué te habría llegado» ----------------------------------------------------------------------------------------------

export type DeliveryCount = { interrupciones: number; correos: number; parte: number };
export type PersonPreview = {
  target: string;
  name: string;
  /** En los días repetidos (90) y al mes (÷ días × 30). */
  total: DeliveryCount;
  perMonth: DeliveryCount;
  /** Avisos que le llegan solo porque nadie más podía recibirlos (regla dura: al dueño). */
  fellBack: number;
  byKind: { kind: FindingKind; label: string; counts: DeliveryCount }[];
};
export type KindPreview = {
  kind: FindingKind;
  label: string;
  n: number;
  interrupciones: number;
  parte: number;
  /** Interrupciones por cuenta y mes de la regla (todas las cuentas juntas). */
  perAccountMonth: number;
  /** Quién lo recibe y por dónde (nombres), según el reparto guardado. */
  recipients: string[];
  /** Cuentas en las que no hay destinatario válido y cae al dueño. */
  fellBackAccounts: number;
  problems: string[];
};
/** `muted`: avisos de tipos en «Nada» (solo en Hoy, a propósito): no son «perdidos». */
export type DeliveryPreview = { days: number; accounts: number; people: PersonPreview[]; kinds: KindPreview[]; lost: number; muted?: number };

type ReplayLike = { accountId: string; days: number; error?: string; rules: Partial<Record<FindingKind, { interrupciones: number; parte: number }>> };

const zero = (): DeliveryCount => ({ interrupciones: 0, correos: 0, parte: 0 });
const channelWords = (c: { telegram: boolean; email: boolean }) => (c.telegram && c.email ? 'Telegram y correo' : c.telegram ? 'Telegram' : c.email ? 'correo' : '');

/**
 * Reparte la repetición guardada con el reparto de «Avisos y tareas». Igual que la vista previa de la última semana: una
 * interrupción cuenta en Telegram y en correo según los canales de cada persona; un aviso del parte, en su parte. Antes
 * del tope de interrupciones al día (el tope agrupa, no quita: nada se pierde). `lost`: episodios sin ningún destinatario
 * (ni siquiera el dueño: falta configurar la conexión de ClickUp).
 */
export function previewDeliveries(accounts: ReplayLike[], resolve: (kind: FindingKind, accountId: string) => Resolution): DeliveryPreview {
  const ok = accounts.filter((a) => !a.error && a.days > 0);
  const days = ok.reduce((m, a) => Math.max(m, a.days), 0);
  const people = new Map<string, PersonPreview & { kinds: Map<FindingKind, DeliveryCount> }>();
  const kinds = new Map<FindingKind, KindPreview & { names: Set<string>; probs: Set<string>; checkedDays: number }>();
  let lost = 0;
  let muted = 0;
  const person = (target: string, name: string) => {
    if (!people.has(target)) people.set(target, { target, name, total: zero(), perMonth: zero(), fellBack: 0, byKind: [], kinds: new Map() });
    return people.get(target)!;
  };
  for (const a of ok) {
    for (const [kind, t] of Object.entries(a.rules) as [FindingKind, { interrupciones: number; parte: number }][]) {
      if (!t || !(kind in KIND_INFO)) continue;
      const k =
        kinds.get(kind) ??
        (kinds.set(kind, { kind, label: KIND_INFO[kind].label, n: KIND_INFO[kind].n, interrupciones: 0, parte: 0, perAccountMonth: 0, recipients: [], fellBackAccounts: 0, problems: [], names: new Set(), probs: new Set(), checkedDays: 0 }), kinds.get(kind)!);
      k.interrupciones += t.interrupciones;
      k.parte += t.parte;
      k.checkedDays += a.days;
      const res = resolve(kind, a.accountId);
      if (res.fellBack) k.fellBackAccounts++;
      for (const p of res.problems) k.probs.add(p);
      if (!res.recipients.length) {
        if (res.muted) muted += t.interrupciones + t.parte;
        else lost += t.interrupciones + t.parte;
        continue;
      }
      for (const r of res.recipients) {
        k.names.add(`${r.name} (${channelWords(r.channels)})`);
        const p = person(r.target, r.name);
        const c = p.kinds.get(kind) ?? (p.kinds.set(kind, zero()), p.kinds.get(kind)!);
        const add = (key: keyof DeliveryCount, n: number) => {
          p.total[key] += n;
          c[key] += n;
        };
        if (r.channels.telegram) add('interrupciones', t.interrupciones);
        if (r.channels.email) add('correos', t.interrupciones);
        add('parte', t.parte);
        if (res.fellBack) p.fellBack += t.interrupciones + t.parte;
      }
    }
  }
  const month = (v: number) => (days ? (v / days) * 30 : 0);
  return {
    days,
    accounts: ok.length,
    lost,
    muted,
    people: [...people.values()]
      .map(({ kinds: ks, ...p }) => ({
        ...p,
        perMonth: { interrupciones: month(p.total.interrupciones), correos: month(p.total.correos), parte: month(p.total.parte) },
        byKind: [...ks]
          .filter(([, c]) => c.interrupciones + c.correos + c.parte > 0)
          .sort((x, y) => KIND_INFO[x[0]].n - KIND_INFO[y[0]].n)
          .map(([kind, counts]) => ({ kind, label: KIND_INFO[kind].label, counts }))
      }))
      .sort((x, y) => y.total.interrupciones + y.total.correos + y.total.parte - (x.total.interrupciones + x.total.correos + x.total.parte) || x.name.localeCompare(y.name)),
    kinds: [...kinds.values()]
      .map(({ names, probs, checkedDays, ...k }) => ({ ...k, perAccountMonth: checkedDays ? (k.interrupciones / checkedDays) * 30 : 0, recipients: [...names].sort(), problems: [...probs].sort() }))
      .sort((x, y) => x.n - y.n)
  };
}

// --- «Qué habrías perdido» ------------------------------------------------------------------------------------------------

export type EpisodeLite = { id: string; kind: FindingKind; causeKey: string; day: string; channel: string; escalated: boolean; title: string; accountId: string; accountName: string };
/** Un episodio con el umbral nuevo que empieza hasta 14 días después cuenta como «llega más tarde», no como perdido. */
export const DELAY_MATCH_DAYS = 14;

export type EpisodeComparison = {
  base: number;
  /** Mismo día y mismo canal. */
  kept: number;
  delayed: { episode: EpisodeLite; days: number }[];
  /** Mismo día (o más tarde), pero al parte en vez de interrumpir. */
  downgraded: EpisodeLite[];
  lost: EpisodeLite[];
  /** Con el umbral nuevo y no con el de hoy (raro si el cambio es «más callado»). */
  added: EpisodeLite[];
};

/**
 * Canal efectivo de un episodio: «interrupción» si él mismo escaló (una escalada de su cuenta y causa desde su día y antes
 * de que empiece el siguiente episodio de la misma causa; revisor de la tanda 6: sin ese tope, la escalada de un episodio
 * posterior contaba para el anterior).
 */
function firstChannel(eps: EpisodeLite[], e: EpisodeLite): string {
  const same = (x: EpisodeLite) => x.causeKey === e.causeKey && x.accountId === e.accountId;
  const next = eps.filter((x) => same(x) && !x.escalated && x.day > e.day).reduce<string | null>((m, x) => (m === null || x.day < m ? x.day : m), null);
  return eps.some((x) => same(x) && x.escalated && x.day >= e.day && (next === null || x.day < next)) ? 'interrupcion' : e.channel;
}

/**
 * Compara los episodios de dos repeticiones (umbral de hoy frente al propuesto). Un episodio se casa con el primero libre de
 * la misma cuenta y causa que empiece ese día o hasta 14 días después. Las escaladas del parte a interrupción cuentan como
 * interrupción del episodio.
 */
export function compareEpisodes(base: EpisodeLite[], proposed: EpisodeLite[]): EpisodeComparison {
  const b = base.filter((e) => !e.escalated).sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : x.id.localeCompare(y.id)));
  const p = proposed.filter((e) => !e.escalated).sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : x.id.localeCompare(y.id)));
  const used = new Set<number>();
  const out: EpisodeComparison = { base: b.length, kept: 0, delayed: [], downgraded: [], lost: [], added: [] };
  for (const e of b) {
    const i = p.findIndex((x, j) => !used.has(j) && x.accountId === e.accountId && x.causeKey === e.causeKey && x.day >= e.day && daysBetween(e.day, x.day) <= DELAY_MATCH_DAYS);
    if (i < 0) {
      out.lost.push(e);
      continue;
    }
    used.add(i);
    const m = p[i];
    const was = firstChannel(base, e);
    const now = firstChannel(proposed, m);
    if (was === 'interrupcion' && now !== 'interrupcion') out.downgraded.push(e);
    if (m.day === e.day) {
      if (!(was === 'interrupcion' && now !== 'interrupcion')) out.kept++;
    } else out.delayed.push({ episode: e, days: daysBetween(e.day, m.day) });
  }
  out.added = p.filter((_, j) => !used.has(j));
  return out;
}

// --- Casos de oro ----------------------------------------------------------------------------------------------------------

export type GoldenLite = { id: string; title: string; caseType: 'acierto' | 'falsa_alarma' | 'se_escapo'; accountId: string | null; accountName: string | null; expectedKind: string | null; occurredOn: string };
/** Ventana alrededor del día del caso en la que un episodio de su tipo y su cuenta cuenta como «lo ve». */
export const GOLDEN_BEFORE_DAYS = 3;
export const GOLDEN_AFTER_DAYS = 7;
export type GoldenSeen = 'lo_ve' | 'no_lo_ve' | 'fuera' | 'sin_datos';

/** ¿La repetición (de `from` a `to`) ve el caso? Sin cuenta o tipo, «sin datos»; fuera de los días repetidos, «fuera». */
export function goldenSeen(g: GoldenLite, episodes: EpisodeLite[], from: string, to: string): GoldenSeen {
  if (!g.accountId || !g.expectedKind) return 'sin_datos';
  if (g.occurredOn < from || g.occurredOn > to) return 'fuera';
  const lo = addDays(g.occurredOn, -GOLDEN_BEFORE_DAYS);
  const hi = addDays(g.occurredOn, GOLDEN_AFTER_DAYS);
  return episodes.some((e) => !e.escalated && e.accountId === g.accountId && e.kind === g.expectedKind && e.day >= lo && e.day <= hi) ? 'lo_ve' : 'no_lo_ve';
}

export type GoldenRow = GoldenLite & { today: GoldenSeen; proposed: GoldenSeen; verdict: 'pierde' | 'gana' | 'calla_falsa' | 'igual' | 'sin_datos'; text: string };

/** Cada caso de oro del tipo con el umbral de hoy y con el propuesto, y qué supone el cambio. */
export function goldenRows(cases: GoldenLite[], kind: FindingKind, base: EpisodeLite[], proposed: EpisodeLite[], from: string, to: string): GoldenRow[] {
  return cases
    .filter((g) => g.expectedKind === kind)
    .map((g) => {
      const today = goldenSeen(g, base, from, to);
      const prop = goldenSeen(g, proposed, from, to);
      if (today === 'sin_datos' || today === 'fuera') {
        return { ...g, today, proposed: prop, verdict: 'sin_datos' as const, text: today === 'fuera' ? 'Fuera de los 90 días repetidos: no se puede comprobar.' : 'Sin cuenta o sin tipo de aviso: no se puede comprobar.' };
      }
      const real = g.caseType !== 'falsa_alarma';
      if (real && today === 'lo_ve' && prop === 'no_lo_ve') return { ...g, today, proposed: prop, verdict: 'pierde' as const, text: 'Hoy lo vería y con el cambio NO: lo perderías.' };
      if (real && today === 'no_lo_ve' && prop === 'lo_ve') return { ...g, today, proposed: prop, verdict: 'gana' as const, text: 'Hoy no lo vería y con el cambio sí.' };
      if (!real && today === 'lo_ve' && prop === 'no_lo_ve') return { ...g, today, proposed: prop, verdict: 'calla_falsa' as const, text: 'Era falsa alarma: con el cambio ya no saltaría.' };
      const word = today === 'lo_ve' ? (real ? 'Lo ve con los dos umbrales.' : 'Falsa alarma que sigue saltando con el cambio.') : real ? 'No lo ve con ninguno de los dos umbrales (se escapa igual).' : 'Falsa alarma que no salta con ninguno.';
      return { ...g, today, proposed: prop, verdict: 'igual' as const, text: word };
    });
}

// --- Resumen en una frase -------------------------------------------------------------------------------------------------

/**
 * `tone` (Fable, veredicto final §1.2, hueco 1): «peligro» si se pierde algo que era real (o un caso de oro); «no_se_sabe» si
 * se pierden avisos sin marcar (no se sabe si eran reales: el visto verde engañaba); «bien» solo si no se pierde nada sin
 * saber qué era. `danger` se mantiene (= «peligro»).
 */
export type WhatIfSummary = { lostReal: number; lostFalse: number; lostUnknown: number; avgDelay: number | null; text: string; danger: boolean; tone: 'peligro' | 'no_se_sabe' | 'bien' };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** La frase que se lee primero: cuántos avisos se pierden (y cuántos eran reales), cuántos llegan tarde y los casos de oro. */
export function whatIfSummary(c: EpisodeComparison, marks: Record<string, 'real' | 'falsa'>, golden: GoldenRow[], days: number, coverage: { accounts: number; errors: number } = { accounts: 1, errors: 0 }): WhatIfSummary {
  const s = whatIfCore(c, marks, golden, days);
  // Revisor de la tanda 6: las cuentas que no se pudieron repetir se dicen (no son «cero avisos»).
  return coverage.errors > 0 ? { ...s, text: `${s.text} Ojo: ${coverage.errors} de ${coverage.accounts + coverage.errors} cuentas no se pudieron repetir y no cuentan.` } : s;
}

function whatIfCore(c: EpisodeComparison, marks: Record<string, 'real' | 'falsa'>, golden: GoldenRow[], days: number): WhatIfSummary {
  const lostReal = c.lost.filter((e) => marks[e.id] === 'real').length;
  const lostFalse = c.lost.filter((e) => marks[e.id] === 'falsa').length;
  const lostUnknown = c.lost.length - lostReal - lostFalse;
  const avgDelay = c.delayed.length ? c.delayed.reduce((s, d) => s + d.days, 0) / c.delayed.length : null;
  const goldLost = golden.filter((g) => g.verdict === 'pierde').length;
  if (!c.base) {
    return { lostReal, lostFalse, lostUnknown, avgDelay, danger: goldLost > 0, tone: goldLost > 0 ? 'peligro' : 'bien', text: `En ${days} días esta regla no habría saltado ni una vez con el umbral de hoy: con estos datos el cambio no se puede medir.${goldLost ? ` Pero perderías ${plural(goldLost, 'caso de oro', 'casos de oro')}.` : ''}` };
  }
  const parts = [
    `De ${plural(c.base, 'aviso', 'avisos')} en ${days} días, con el cambio habrías perdido ${c.lost.length}`,
    c.lost.length ? ` (${lostReal} «era real», ${lostFalse} «falsa» y ${lostUnknown} sin marcar)` : '',
    c.delayed.length ? `; ${plural(c.delayed.length, 'llegaría', 'llegarían')} unos ${String(Math.round(avgDelay! * 10) / 10).replace('.', ',')} días más tarde de media` : '',
    c.downgraded.length ? `; ${plural(c.downgraded.length, 'pasaría', 'pasarían')} de interrumpir al parte` : '',
    `. Te seguirían llegando igual ${c.kept}.`
  ];
  const gold = golden.length
    ? ` Casos de oro de esta regla: ${golden.filter((g) => g.verdict !== 'sin_datos').length} comprobables; ${goldLost ? `perderías ${goldLost}` : 'no perderías ninguno'}${golden.some((g) => g.verdict === 'calla_falsa') ? ` y callarías ${golden.filter((g) => g.verdict === 'calla_falsa').length} falsa${golden.filter((g) => g.verdict === 'calla_falsa').length === 1 ? '' : 's'} alarma${golden.filter((g) => g.verdict === 'calla_falsa').length === 1 ? '' : 's'}` : ''}.`
    : ' No hay casos de oro de esta regla: guarda alguno para saber qué se escaparía.';
  const tone = lostReal > 0 || goldLost > 0 ? 'peligro' : lostUnknown > 0 ? 'no_se_sabe' : 'bien';
  const unknown = tone === 'no_se_sabe' ? ' No se sabe si los sin marcar eran reales: no apruebes el cambio solo con esto.' : '';
  return { lostReal, lostFalse, lostUnknown, avgDelay, danger: tone === 'peligro', tone, text: parts.join('') + gold + unknown };
}

/**
 * Hueco 1 (Fable): las respuestas reales de Hoy como marcas. Un episodio perdido es «real» si hay un hallazgo de la misma
 * cuenta y causa, con respuesta útil, empezado entre un día antes y tres después de su día; «falsa» si su respuesta es
 * «Falsa alarma». La marca de la calibración manda si existe.
 */
export function marksWithAnswers(lost: EpisodeLite[], calib: Record<string, 'real' | 'falsa'>, answers: { accountId: string; causeKey: string; day: string; cls: string }[]): Record<string, 'real' | 'falsa'> {
  const out: Record<string, 'real' | 'falsa'> = { ...calib };
  for (const e of lost) {
    if (out[e.id]) continue;
    const lo = addDays(e.day, -1);
    const hi = addDays(e.day, 3);
    const near = answers.filter((a) => a.accountId === e.accountId && a.causeKey === e.causeKey && a.day >= lo && a.day <= hi);
    if (near.some((a) => a.cls === 'util')) out[e.id] = 'real';
    else if (near.some((a) => a.cls === 'ruido')) out[e.id] = 'falsa';
  }
  return out;
}
