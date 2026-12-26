// Estrategia SEO · cierre y lectura (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §3). Reglas PURAS: cuánto se hizo, qué
// se puede decir de cada apuesta y con qué palabras. Describe lo observado; nunca afirma una causa. Con dudas, «no concluyente».
import type { ReadReport, StrategyFigure, StrategyForecast, Verdict } from '@/lib/seo/estrategia/contrato';
import { NOT_MEASURABLE } from '@/lib/core/measure-rules';

/** Por debajo de este trabajo hecho no se juzga el resultado. */
export const DONE_MIN = 60;
/** El contenido nuevo no se da por fallido antes de 12 semanas publicado. */
export const CONTENT_DAYS = 84;
const CONTENT = new Set(['contenido_nuevo', 'pagina_zona', 'pagina_demanda', 'nueva_pagina_tema', 'nueva_landing_servicio']);
export const isNewContent = (technique: string) => CONTENT.has(technique);

export const VERDICT_LABEL: Record<Verdict, string> = { funciono: 'Funcionó', no_funciono: 'No funcionó', no_concluyente: 'No concluyente', no_se_hizo: 'No se hizo', no_medible: 'No se puede medir' };

const nf = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });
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

export type Item = { status: string; hours: number; week: string; done: boolean; doneOn: string | null };
/** Trabajo hecho, por horas. En una apuesta retirada solo cuenta lo que tocaba antes de retirarla. */
export function workDone(items: Item[], withdrawnOn: string | null = null): { planned: number; done: number; pct: number } {
  const due = items.filter((i) => i.done || !withdrawnOn || i.week <= withdrawnOn);
  const weight = (i: Item) => (i.hours > 0 ? i.hours : 1);
  const total = due.reduce((a, i) => a + weight(i), 0);
  const done = due.filter((i) => i.done);
  return { planned: due.length, done: done.length, pct: total ? Math.round((done.reduce((a, i) => a + weight(i), 0) / total) * 100) : 0 };
}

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

export type PageStats = { pages: number; seen: number; impressions: number; clicks: number } | null;
/** Primeras señales al cerrar: lo que se ve, sin valorar. */
export function closingSignal(i: { done: number; planned: number; technique: string; stats: PageStats; own: string | null }): string {
  if (!i.done) return 'Sin trabajo terminado: aún no hay señales.';
  if (NOT_MEASURABLE.has(i.technique)) return i.own ?? 'Su efecto en visitas no se puede medir.';
  if (!i.stats || !i.stats.pages) return 'Aún sin datos de Google de estas páginas.';
  if (!i.stats.seen) return i.stats.pages === 1 ? 'La página trabajada todavía no sale en Google.' : `Ninguna de las ${nf(i.stats.pages)} páginas trabajadas sale todavía en Google.`;
  return `${nf(i.stats.seen)} de ${plural(i.stats.pages, 'página sale', 'páginas salen')} en Google: ${plural(i.stats.impressions, 'aparición', 'apariciones')} y ${plural(i.stats.clicks, 'visita', 'visitas')} en 28 días.`;
}

export type PageRow = { impressions: number; clicks: number; position: number | null };
/** Con menos apariciones al mes no se da por visible una página (igual que en el seguimiento). */
export const MIN_IMPRESSIONS = 10;
export const totals = (rows: PageRow[]) => ({ seen: rows.filter((r) => r.impressions > 0).length, impressions: rows.reduce((a, r) => a + r.impressions, 0), clicks: rows.reduce((a, r) => a + r.clicks, 0) });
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
  const clean = measures.filter((m) => !m.confounded);
  const good = clean.filter((m) => m.verdict === 'funciono').length;
  const bad = clean.filter((m) => m.verdict === 'no_funciono' && (!fresh || m.days >= CONTENT_DAYS)).length;
  const sure = good + bad;
  const vs = againstForecast(i.expected, i.real);
  const tail = vs ? ` El conjunto quedó ${FORECAST_TEXT[vs]}.` : '';
  // Hace falta juicio sobre un tercio de lo hecho y que dos tercios de lo juzgado apunten al mismo lado.
  if (sure && sure / Math.max(1, work.done) >= 1 / 3) {
    // Dos datos que se contradicen no son un éxito.
    if (good / sure >= 2 / 3 && vs === 'por_debajo' && i.real! <= 0) return { verdict: 'no_concluyente', text: `Los cambios medidos van mejor que el resto de la web, pero de lo previsto no se ve nada.` };
    if (good / sure >= 2 / 3) return { verdict: 'funciono', text: `Mejoraron más que el resto de la web ${good} de ${plural(sure, 'cambio medido', 'cambios medidos')}.${tail}` };
    if (bad / sure >= 2 / 3) return { verdict: 'no_funciono', text: `Quedaron peor que el resto de la web ${bad} de ${plural(sure, 'cambio medido', 'cambios medidos')}.${tail}` };
    return { verdict: 'no_concluyente', text: `Resultados repartidos: ${good} mejor y ${bad} peor que el resto de la web.${tail}` };
  }
  // Páginas nuevas: no tienen «antes», así que se comparan con lo previsto. En páginas que ya existían sería atribuir de más.
  if (fresh && vs) {
    if (vs !== 'por_debajo' && i.real! > 0) return { verdict: 'funciono', text: `Las páginas nuevas quedaron ${FORECAST_TEXT[vs]}.` };
    if (i.matureDays == null || i.matureDays < CONTENT_DAYS) return { verdict: 'no_concluyente', text: 'Llevan menos de 12 semanas publicadas: aún es pronto.' };
    // Cerca del mínimo queda la duda; sin nada, o por debajo de la mitad, no.
    if (i.real! <= 0) return { verdict: 'no_funciono', text: 'Las páginas nuevas siguen sin dar señales en Google.' };
    if (i.real! < i.expected.low! / 2) return { verdict: 'no_funciono', text: 'Las páginas nuevas no llegaron ni a la mitad del mínimo previsto.' };
    return { verdict: 'no_concluyente', text: 'Las páginas nuevas quedaron algo por debajo de lo previsto.' };
  }
  return { verdict: 'no_concluyente', text: `Pocos datos para separar el efecto del resto de la web.${tail}` };
}

export function readSummary(bets: ReadReport['bets']): string {
  if (!bets.length) return 'Lectura a los seis meses: sin apuestas que leer.';
  const count = new Map<Verdict, number>();
  for (const b of bets) count.set(b.verdict, (count.get(b.verdict) ?? 0) + 1);
  return `Lectura a los seis meses: ${[...count].map(([v, n]) => `${n} ${VERDICT_LABEL[v].toLowerCase()}`).join(', ')}.`;
}
