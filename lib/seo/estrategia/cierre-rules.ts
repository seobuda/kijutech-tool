// Estrategia SEO · cierre y lectura (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §3). Reglas PURAS: cuánto se hizo, qué
// se puede decir de cada apuesta y con qué palabras. Describe lo observado; nunca afirma una causa. Con dudas, «no concluyente».
import type { ReadReport, StrategyFigure, StrategyForecast, Verdict } from '@/lib/seo/estrategia/contrato';
import { NOT_MEASURABLE } from '@/lib/core/measure-rules';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { doneAnswer, MIN_JUDGED } from '@/lib/seo/estrategia/seguimiento-rules';

/** Por debajo de este trabajo hecho no se juzga el resultado. */
export const DONE_MIN = 60;
/** El contenido nuevo no se da por fallido antes de 12 semanas publicado. */
export const CONTENT_DAYS = 84;
const CONTENT = new Set(['contenido_nuevo', 'pagina_zona', 'pagina_demanda', 'nueva_pagina_tema', 'nueva_landing_servicio']);
export const isNewContent = (technique: string) => CONTENT.has(technique);

export const VERDICT_LABEL: Record<Verdict, string> = { funciono: 'Funcionó', no_funciono: 'No funcionó', no_concluyente: 'No concluyente', no_se_hizo: 'No se hizo', no_medible: 'No se puede medir' };

/** «2.402» y no «2402»: en es-ES el punto de los miles solo sale desde cinco cifras, salvo con `always`. */
export const nf = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
export const plural = (n: number, one: string, many: string) => `${nf(n)} ${n === 1 ? one : many}`;

/** Suma meses sin saltarse el final de mes (31 ago + 6 = 28 feb). */
export function addMonths(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
  last.setUTCDate(Math.min(d, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}
/** La lectura toca a los seis meses del INICIO; en una estrategia más larga, al terminar. */
export const readDate = (startsOn: string, endsOn: string): string => {
  const six = addMonths(startsOn, 6);
  return six > endsOn ? six : endsOn;
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export type Item = { status: string; hours: number; week: string; done: boolean; doneOn: string | null; /** Motivo de haberlo saltado. */ skip: string | null; topic?: { keyword: string | null; url: string | null; key: string | null } };
/** Motivo que pone el cierre a lo que no dio tiempo: era trabajo previsto y no se hizo. */
export const CLOSED_SKIP = 'La estrategia terminó antes de hacerlo';
/** ¿Era trabajo que había que hacer? Lo saltado lo decide el seguimiento (doneAnswer): el mismo criterio en los dos sitios. */
const expectedWork = (i: Item) => i.done || i.status !== 'saltado' || i.skip === CLOSED_SKIP || doneAnswer([{ dueWeek: i.week, status: i.status, skipReason: i.skip }], i.week).items > 0;
/** Trabajo hecho, por horas. En una apuesta retirada cuenta también lo que ya tocaba al retirarla. */
export function workDone(items: Item[], withdrawnOn: string | null = null): { planned: number; done: number; pct: number } {
  const due = items.filter((i) => i.done || (withdrawnOn ? i.week <= withdrawnOn && (expectedWork(i) || /^Apuesta retirada/.test(i.skip ?? '')) : expectedWork(i)));
  const weight = (i: Item) => (i.hours > 0 ? i.hours : 1);
  const total = due.reduce((a, i) => a + weight(i), 0);
  const done = due.filter((i) => i.done);
  return { planned: due.length, done: done.length, pct: total ? Math.round((done.reduce((a, i) => a + weight(i), 0) / total) * 100) : 0 };
}
/** Horas previstas. Las de lo retirado o ya innecesario no se suman: pasaron a otra apuesta o a Arreglos. */
export const plannedHours = (items: Item[]) => items.filter(expectedWork).reduce((a, i) => a + i.hours, 0);

/** Horas reales: solo si casi todo lo hecho tiene tiempo apuntado; a medias engañaría. */
export function realHours(tasks: { minutes: number | null }[]): number | null {
  const known = tasks.filter((t) => t.minutes != null);
  if (!tasks.length || known.length / tasks.length < 0.8) return null;
  return Math.round((known.reduce((a, t) => a + t.minutes!, 0) / 60) * 10) / 10;
}

/** Cifras de partida con su valor final. Sin dato en cualquiera de los dos lados se queda en nulo. */
export function pairFigures(start: StrategyFigure[], now: StrategyFigure[] | null): { start: StrategyFigure; end: number | null }[] {
  return start.map((s) => ({ start: s, end: now?.find((n) => n.key === s.key)?.value ?? null }));
}

export type PageRow = { impressions: number; clicks: number; position: number | null };
/** Con menos apariciones al mes no se da por visible una página (igual que en el seguimiento). */
export const MIN_IMPRESSIONS = 10;
export const totals = (rows: PageRow[]) => ({ seen: rows.filter((r) => r.impressions > 0).length, impressions: rows.reduce((a, r) => a + r.impressions, 0), clicks: rows.reduce((a, r) => a + r.clicks, 0) });
/** Días que tienen que pasar desde el trabajo para comparar: una ventana entera ya posterior. */
export const SIGNAL_DAYS = 28;
/**
 * Páginas trabajadas de una apuesta. Las nuevas valen por lo que tienen hoy. Las que ya existían, solo comparadas: `ready` son
 * las que ya tienen una ventana entera después del trabajo; `before` y `after`, sus dos ventanas iguales (nulo = sin datos).
 */
export type SignalPages = { fresh: PageRow[] | null; ready: { before: PageRow; after: PageRow }[]; recent: number; unknown: number };
export const SOON = 'Aún es pronto para ver señales.';
/** Primeras señales: lo que se ve, sin valorar ni atribuir. El tráfico de antes del trabajo nunca se da como señal. */
export function closingSignal(i: { done: number; technique: string; pages: SignalPages; own: string | null; ownReady: boolean }): string {
  if (!i.done) return 'Sin trabajo terminado: aún no hay señales.';
  if (NOT_MEASURABLE.has(i.technique)) return i.own ? (i.ownReady ? i.own : SOON) : 'Su efecto en visitas no se puede medir.';
  const { fresh, ready, recent, unknown } = i.pages;
  const amount = (t: { impressions: number; clicks: number }) => `${plural(t.impressions, 'aparición', 'apariciones')} y ${plural(t.clicks, 'visita', 'visitas')}`;
  const out: string[] = [];
  if (fresh?.length) {
    const t = totals(fresh);
    out.push(!t.seen ? (fresh.length === 1 ? 'La página nueva todavía no sale en Google.' : `Ninguna de las ${nf(fresh.length)} páginas nuevas sale todavía en Google.`) : `${nf(t.seen)} de ${plural(fresh.length, 'página nueva sale', 'páginas nuevas salen')} en Google: ${amount(t)} en 28 días.`);
  }
  if (ready.length) {
    out.push(`${ready.length === 1 ? 'En la página mejorada' : `En ${nf(ready.length)} páginas mejoradas`}, en los 28 días antes del trabajo, ${amount(totals(ready.map((r) => r.before)))}; en los últimos 28, ${amount(totals(ready.map((r) => r.after)))}. También influyen la temporada y los cambios de Google.`);
    if (recent) out.push(recent === 1 ? 'Otra es reciente.' : `Otras ${nf(recent)} son recientes.`);
  } else if (recent) out.push(out.length ? 'En las páginas que ya existían aún es pronto.' : SOON);
  else if (unknown && !out.length) out.push('Aún sin datos de Google para comparar estas páginas.');
  return out.join(' ') || 'Aún sin datos de Google de estas páginas.';
}

/** Lo previsto para una apuesta que ha durado varios trimestres: la suma, porque el trabajo que se cuenta es el de todos. Medidas distintas no se suman. */
export function sumForecasts(list: StrategyForecast[]): StrategyForecast {
  const [first] = list;
  if (list.length < 2) return first;
  const same = list.every((e) => e.metric === first.metric && e.unit === first.unit && e.low != null && e.high != null);
  const add = (k: 'low' | 'mid' | 'high') => (same && list.every((e) => e[k] != null) ? Math.round(list.reduce((a, e) => a + e[k]!, 0) * 10) / 10 : null);
  const [low, mid, high] = [add('low'), add('mid'), add('high')];
  return { ...first, low, mid, high, text: same ? `En ${list.length} trimestres: entre ${nf(low!)} y ${nf(high!)} ${first.unit}.` : 'Cada trimestre se previó en una medida distinta: no se pueden sumar.', assumptions: [...new Set(list.flatMap((e) => e.assumptions))] };
}
/** La parte de una previsión que queda cuando el resto de sus temas pasó al trimestre siguiente. */
const shareOf = (e: StrategyForecast, part: number): StrategyForecast => (part >= 1 ? e : { ...e, low: e.low == null ? null : Math.floor(e.low * part), mid: e.mid == null ? null : Math.round(e.mid * part), high: e.high == null ? null : Math.ceil(e.high * part) });

/** ¿El mismo tema? Por la búsqueda normalizada o por la página; si no hay ninguna de las dos (ficha, enlaces), por la clave del tema. Nunca por el título. */
export function sameTopic(a: Item['topic'], b: Item['topic']): boolean {
  if (!a || !b) return false;
  if ((a.keyword && b.keyword && keywordKey(a.keyword) === keywordKey(b.keyword)) || (a.url && a.url === b.url)) return true;
  return !a.keyword && !a.url && !b.keyword && !b.url && Boolean(a.key) && a.key === b.key;
}
/**
 * Una apuesta de varios trimestres (del primero al último): lo que quedó sin hacer y reaparece después cuenta solo la última
 * vez, y la previsión de su trimestre baja en la misma proporción. Un tema cambiado por otro, o sin nada con que
 * reconocerlo, no se da por el mismo: cuenta en los dos.
 */
export function joinQuarters(quarters: { items: Item[]; expect: StrategyForecast }[]): { items: Item[]; expected: StrategyForecast } {
  const used = new Set<Item>();
  const kept = quarters.map(({ items, expect }, q) => {
    const mine = items.filter((i) => {
      if (i.done || !expectedWork(i)) return true;
      const again = quarters.slice(q + 1).flatMap((x) => x.items).find((x) => !used.has(x) && sameTopic(i.topic, x.topic));
      if (again) used.add(again);
      return !again;
    });
    return { items: mine, expect: shareOf(expect, items.length ? mine.length / items.length : 1), empty: items.length > 0 && !mine.length };
  });
  return { items: kept.flatMap((k) => k.items), expected: sumForecasts(kept.filter((k) => !k.empty).map((k) => k.expect)) };
}

/** Lo real en la misma medida que la previsión. Nulo si no se puede comparar igual con igual. `before` y `after`, por página. */
export function realFor(e: StrategyForecast, i: { fresh: boolean; done: number; before: PageRow[] | null; after: PageRow[] | null }): number | null {
  if (e.mode === 'propio') return e.unit === 'webs' ? null : i.done;
  if (!i.after) return null;
  if (e.mode === 'clics') return i.fresh ? totals(i.after).clicks : i.before ? totals(i.after).clicks - totals(i.before).clicks : null;
  if (i.fresh) return i.after.filter((r) => r.impressions >= MIN_IMPRESSIONS).length;
  if (!i.before) return null;
  return i.after.filter((r, n) => r.impressions >= MIN_IMPRESSIONS && r.position != null && i.before![n]?.position != null && r.position <= i.before![n].position! - 0.5).length;
}

/** Medición de una intervención en su punto de control. `days` = a cuántos días del cambio. */
export type Measure = { verdict: string; days: number; confounded: boolean };
export type Judge = {
  technique: string;
  work: { planned: number; done: number; pct: number };
  measures: Measure[];
  expected: StrategyForecast;
  real: number | null;
  /** Días desde que se terminó la mitad del trabajo. */
  matureDays: number | null;
  /** Dato propio de ficha o enlaces («en el mapa, 3 de 8 búsquedas…»). */
  own: string | null;
  withdrawnReason?: string | null;
};
/** Dónde cae lo real frente al rango previsto (en todas las previsiones, más es mejor). */
export function againstForecast(e: StrategyForecast, real: number | null): 'por_encima' | 'dentro' | 'por_debajo' | null {
  if (real == null || e.low == null || e.high == null) return null;
  return real > e.high ? 'por_encima' : real < e.low ? 'por_debajo' : 'dentro';
}
const FORECAST_TEXT = { por_encima: 'por encima de lo previsto', dentro: 'dentro de lo previsto', por_debajo: 'por debajo de lo previsto' } as const;

/** Veredicto de una apuesta. Orden: se hizo → se puede medir → medición por página → previsión (solo contenido nuevo). */
export function judgeBet(i: Judge): { verdict: Verdict; text: string } {
  const { work, measures } = i;
  if (work.pct < DONE_MIN) return { verdict: 'no_se_hizo', text: `Se terminó el ${work.pct} % del trabajo: no da para juzgar el resultado.${i.withdrawnReason ? ` Se retiró: ${i.withdrawnReason}` : ''}` };
  if (NOT_MEASURABLE.has(i.technique)) return { verdict: 'no_medible', text: `Su efecto en visitas no se puede medir.${i.own ? ` ${i.own}` : ''}` };
  const fresh = isNewContent(i.technique);
  // En páginas nuevas, una medición mala antes de las 12 semanas no cuenta.
  const clean = measures.filter((m) => !m.confounded && (!fresh || m.verdict === 'funciono' || m.days >= CONTENT_DAYS));
  const good = clean.filter((m) => m.verdict === 'funciono').length;
  const bad = clean.filter((m) => m.verdict === 'no_funciono').length;
  const sure = good + bad;
  const vs = againstForecast(i.expected, i.real);
  // Igual que el seguimiento: al menos dos que digan lo mismo, y la mitad de lo medido.
  const enough = (n: number) => n >= MIN_JUDGED && n * 2 >= clean.length;
  const tail = vs ? ` El conjunto quedó ${FORECAST_TEXT[vs]}.` : '';
  // Hace falta juicio sobre un tercio de lo hecho y que dos tercios de lo juzgado apunten al mismo lado.
  if (sure >= MIN_JUDGED && sure / Math.max(1, work.done) >= 1 / 3) {
    // Dos datos que se contradicen no son un éxito.
    if (enough(good) && good / sure >= 2 / 3 && vs === 'por_debajo' && i.real! <= 0) return { verdict: 'no_concluyente', text: `Los cambios medidos van mejor que el resto de la web, pero de lo previsto no se ve nada.` };
    if (enough(good) && good / sure >= 2 / 3) return { verdict: 'funciono', text: `Mejoraron más que el resto de la web ${good} de ${plural(clean.length, 'cambio medido', 'cambios medidos')}.${tail}` };
    if (enough(bad) && bad / sure >= 2 / 3) return { verdict: 'no_funciono', text: `Quedaron peor que el resto de la web ${bad} de ${plural(clean.length, 'cambio medido', 'cambios medidos')}.${tail}` };
    return { verdict: 'no_concluyente', text: `Resultados repartidos: de ${clean.length} cambios medidos, ${good} mejor y ${bad} peor que el resto de la web.${tail}` };
  }
  // Páginas nuevas: no tienen «antes», así que se comparan con lo previsto. En páginas que ya existían sería atribuir de más.
  if (fresh && vs) {
    // Una sola página tampoco decide: hacen falta dos terminadas y, si se cuentan páginas, dos que digan lo mismo.
    const counted = i.expected.mode !== 'clics';
    const few = (n: number) => work.done < MIN_JUDGED || (counted && n < MIN_JUDGED);
    const FEW = { verdict: 'no_concluyente' as const, text: 'Hacen falta al menos dos páginas nuevas que digan lo mismo.' };
    if (vs !== 'por_debajo' && i.real! > 0 && few(i.real!)) return FEW;
    if (vs !== 'por_debajo' && i.real! > 0) return { verdict: 'funciono', text: `Las páginas nuevas quedaron ${FORECAST_TEXT[vs]}.` };
    if (i.matureDays == null || i.matureDays < CONTENT_DAYS) return { verdict: 'no_concluyente', text: 'Llevan menos de 12 semanas publicadas: aún es pronto.' };
    if (few(work.done - i.real!)) return FEW;
    // Cerca del mínimo queda la duda; sin nada, o por debajo de la mitad, no.
    if (i.real! <= 0) return { verdict: 'no_funciono', text: 'Las páginas nuevas siguen sin dar señales en Google.' };
    if (i.real! < i.expected.low! / 2) return { verdict: 'no_funciono', text: 'Las páginas nuevas no llegaron ni a la mitad del mínimo previsto.' };
    return { verdict: 'no_concluyente', text: 'Las páginas nuevas quedaron algo por debajo de lo previsto.' };
  }
  if (sure === 1) return { verdict: 'no_concluyente', text: `Solo un cambio medido con resultado claro: hacen falta al menos dos.${tail}` };
  return { verdict: 'no_concluyente', text: `Pocos datos para separar el efecto del resto de la web.${tail}` };
}

export function readSummary(bets: ReadReport['bets']): string {
  if (!bets.length) return 'Lectura a los seis meses: sin apuestas que leer.';
  const count = new Map<Verdict, number>();
  for (const b of bets) count.set(b.verdict, (count.get(b.verdict) ?? 0) + 1);
  return `Lectura a los seis meses: ${[...count].map(([v, n]) => `${n} ${VERDICT_LABEL[v].toLowerCase()}`).join(', ')}.`;
}
