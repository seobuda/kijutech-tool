// Estrategia SEO · seguimiento (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md). PURO: tests/seo-estrategia-b.test.ts.
// Tres preguntas por apuesta, siempre separadas: ¿hay datos?, ¿se ha hecho?, ¿da resultado? El resultado se mira por tandas de
// trabajo ya hecho y desde la fecha de cada trabajo, nunca desde el inicio del trimestre.
import type { Answer3 } from '@/lib/seo/estrategia/contrato';

const DAY = 86_400_000;
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const shortDay = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const nf = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 });

/** Semana de la estrategia: la primera es la 1. Antes de empezar, 0. */
export const weekOf = (startsOn: string, today: string) => (today < startsOn ? 0 : Math.floor(daysBetween(startsOn, today) / 7) + 1);

// --- 1. ¿Hay datos? ----------------------------------------------------------------------------------------------------
/** Google suele ir 2 o 3 días por detrás; más de 5 ya es un retraso. */
export const MAX_DATA_LAG = 5;
export function dataAnswer(i: { connected: boolean; lastDate: string | null; today: string }): Answer3['data'] {
  if (!i.connected) return { state: 'faltan', text: 'Falta conectar Search Console.' };
  if (!i.lastDate) return { state: 'faltan', text: 'Search Console está conectado, pero aún no hay datos.' };
  if (daysBetween(i.lastDate, i.today) > MAX_DATA_LAG) return { state: 'tarde', text: `Los datos de Google se quedaron en el ${shortDay(i.lastDate)}.` };
  return { state: 'bien', text: `Datos de Google hasta el ${shortDay(i.lastDate)}.` };
}

// --- 2. ¿Se ha hecho? --------------------------------------------------------------------------------------------------
export type SlotFact = { dueWeek: string; status: string; skipReason: string | null };
export const EARLY_WEEK = 4;
export const EARLY_MIN = 25;
export const EXECUTION_WEEK = 6;
export const EXECUTION_MIN = 60;
/** Saltado porque algo falló, no por decisión de nadie: sigue contando como no hecho. */
const failedSkip = (s: SlotFact) => s.status === 'saltado' && /^No se pudo/i.test(s.skipReason ?? '');

/** Compara lo hecho con lo que ya debería estarlo según el calendario (semanas terminadas). */
export function doneAnswer(slots: SlotFact[], today: string): Answer3['done'] {
  const mine = slots.filter((s) => s.status !== 'saltado' || failedSkip(s));
  const items = mine.length;
  const doneItems = mine.filter((s) => s.status === 'hecho').length;
  const due = mine.filter((s) => addDays(s.dueWeek, 7) <= today).length;
  const donePct = due ? Math.min(100, Math.round((doneItems / due) * 100)) : doneItems ? 100 : 0;
  const base = { donePct, doneItems, items };
  if (!items) return { state: 'sin_empezar', ...base, text: 'No quedan trabajos en esta apuesta.' };
  if (doneItems === items) return { state: 'terminado', ...base, text: `Hecho todo: ${items} de ${items}.` };
  const first = mine.reduce((m, s) => (s.dueWeek < m ? s.dueWeek : m), mine[0].dueWeek);
  const week = weekOf(first, today);
  const count = `${doneItems} de ${due} que ya tocaban`;
  if (due && week >= EXECUTION_WEEK && donePct < EXECUTION_MIN) return { state: 'no_se_hace', ...base, text: `Hechos ${count}. El problema es que no se está haciendo.` };
  if (due && week >= EARLY_WEEK && donePct < EARLY_MIN) return { state: 'retraso', ...base, text: `Hechos ${count}. Va con retraso.` };
  if (!due && !doneItems) return { state: 'sin_empezar', ...base, text: first > today ? `Empieza el ${shortDay(first)}.` : 'Acaba de empezar.' };
  return { state: 'en_marcha', ...base, text: due ? `Hechos ${count}.` : `Hechos ${doneItems}, antes de tiempo.` };
}

// --- 3. ¿Da resultado? -------------------------------------------------------------------------------------------------
/** De dónde sale el resultado: páginas en Google, dato propio (mapa o enlaces) o nada que se pueda medir. */
export type MeasureKind = 'paginas' | 'mapa' | 'enlaces' | 'ninguna';
export type WorkFact = {
  doneOn: string;
  /** Página nueva: antes no salía en Google. */
  isNew: boolean;
  hasPages: boolean;
  /** Últimos 28 días con datos, y los 28 anteriores al trabajo. */
  impressions: number;
  position: number | null;
  impressionsBefore: number;
  positionBefore: number | null;
  /** Última medición del núcleo (28, 56 o 90 días). */
  measured: { days: number; verdict: string; effectPct: number | null } | null;
};
export type OwnFact = { label: string; unit: string; before: number; after: number; lowerBetter: boolean; asOf: string } | null;

export const FIRST_SIGNAL_WEEKS = 6;
export const NEW_CONTENT_WEEKS = 12;
const MIN_IMPRESSIONS = 10;

/** ¿Se nota ya este trabajo? Nulo = no hay con qué saberlo. */
export function signalOf(w: WorkFact): boolean | null {
  if (!w.hasPages) return null;
  if (w.isNew) return w.impressions >= MIN_IMPRESSIONS;
  if (w.impressions < MIN_IMPRESSIONS && w.impressionsBefore < MIN_IMPRESSIONS) return null;
  if (w.positionBefore === null) return w.impressions >= MIN_IMPRESSIONS;
  return (w.position !== null && w.position <= w.positionBefore - 0.5) || w.impressions >= w.impressionsBefore * 1.1;
}

/** Plazos de una apuesta: primeras señales (4 a 6 semanas) y cuándo se da por agotado (el doble; lo nuevo, nunca antes de 12). */
export function deadlines(byWeeks: number[], anyNew: boolean): { first: number; giveUp: number } {
  const first = Math.min(FIRST_SIGNAL_WEEKS, Math.max(4, byWeeks.length ? Math.min(...byWeeks) : FIRST_SIGNAL_WEEKS));
  return { first, giveUp: Math.max(first * 2, anyNew ? NEW_CONTENT_WEEKS : 0) };
}

export type ResultInput = {
  kind: MeasureKind;
  data: Answer3['data'];
  works: WorkFact[];
  own: OwnFact;
  /** Semanas en las que la propuesta esperaba ver algo, y días de lectura del resultado. */
  byWeeks: number[];
  readDays: number;
  today: string;
  meanwhile: string;
};
/** `trigger`: motivo para plantearse un cambio. El trabajo hecho y los descartes los mira cambio-rules. */
export type ResultOutput = { answer: Answer3['result']; trigger: 'senales' | 'resultado' | null };

const pages = (n: number) => (n === 1 ? '1 trabajo' : `${n} trabajos`);
export function resultAnswer(i: ResultInput): ResultOutput {
  const out = (state: Answer3['result']['state'], text: string, checkOn: string | null = null, trigger: ResultOutput['trigger'] = null): ResultOutput => ({ answer: { state, text, checkOn, meanwhile: state === 'pronto' || state === 'sin_senal' || state === 'sin_juzgar' ? i.meanwhile : null }, trigger });
  if (!i.works.length) return out('sin_juzgar', 'Aún no hay trabajo terminado que mirar.');
  if (i.kind === 'ninguna') return out('no_medible', 'Es una mejora de base: no se puede medir su efecto en visitas.');
  const works = [...i.works].sort((a, b) => a.doneOn.localeCompare(b.doneOn));
  const age = (w: WorkFact) => daysBetween(w.doneOn, i.today);
  const { first, giveUp } = deadlines(i.byWeeks, i.kind === 'paginas' && works.some((w) => w.isNew));
  const oldest = works[0];

  // Ficha y enlaces: su propio dato. Nunca se dice que traigan visitas.
  if (i.kind !== 'paginas') {
    const what = i.kind === 'mapa' ? 'el mapa' : 'los enlaces';
    if (!i.own) return out('no_medible', `Faltan dos lecturas de ${what} para comparar.`);
    const better = i.own.lowerBetter ? i.own.after < i.own.before : i.own.after > i.own.before;
    const change = `${i.own.label}: de ${nf(i.own.before)} a ${nf(i.own.after)}${i.own.unit ? ` ${i.own.unit}` : ''}.`;
    if (better) return out('buena_senal', change);
    if (age(oldest) < first * 7) return out('pronto', `Aún es pronto. ${change}`, addDays(oldest.doneOn, first * 7));
    const late = age(oldest) >= giveUp * 7;
    return out('sin_senal', `Sin mejora por ahora. ${change}`, late ? null : addDays(oldest.doneOn, giveUp * 7), late ? 'senales' : null);
  }

  if (i.data.state !== 'bien') return out('sin_juzgar', `No se juzga sin datos fiables. ${i.data.text}`);

  // Resultado medido: lo malo solo cuenta con su plazo cumplido.
  const good = works.filter((w) => w.measured?.verdict === 'funciono');
  const bad = works.filter((w) => w.measured?.verdict === 'no_funciono' && w.measured.days >= Math.min(i.readDays, 90) && (!w.isNew || age(w) >= NEW_CONTENT_WEEKS * 7));
  if (good.length && good.length >= bad.length) return out('funciona', `Medido: mejora en ${good.length} de ${pages(works.length)}, frente al resto de la web.`);
  if (bad.length && bad.length * 2 >= works.length) return out('no_funciona', `Medido: empeora en ${bad.length} de ${pages(works.length)}, frente al resto de la web.`, null, 'resultado');

  const seen = works.filter((w) => signalOf(w) === true);
  const ripe = works.filter((w) => age(w) >= first * 7 && signalOf(w) !== null);
  const looked = new Set([...seen, ...ripe]).size;
  const recent = works.length - ripe.length;
  const more = recent ? ` ${recent === 1 ? 'Otro es reciente' : `Otros ${recent} son recientes`}.` : '';
  if (seen.length && seen.length * 2 >= looked) return out('buena_senal', `Se nota en Google en ${seen.length} de ${pages(looked)}.${more}`);
  if (!ripe.length) {
    const young = works.find((w) => age(w) < first * 7);
    if (!young) return out('no_concluyente', 'Hay muy pocos datos en Google para decir si funciona.');
    return out('pronto', `Aún es pronto: se sabrá hacia el ${shortDay(addDays(young.doneOn, first * 7))}.`, addDays(young.doneOn, first * 7));
  }
  const expired = ripe.filter((w) => age(w) >= giveUp * 7);
  const late = expired.length > 0 && expired.filter((w) => signalOf(w) === false).length * 2 > expired.length;
  const next = ripe.find((w) => age(w) < giveUp * 7) ?? works.find((w) => age(w) < first * 7);
  const missing = ripe.filter((w) => signalOf(w) === false).length;
  return out('sin_senal', `${pages(missing)} sin señales en Google.${more}`, late || !next ? null : addDays(next.doneOn, giveUp * 7), late ? 'senales' : null);
}

// --- Avisos que salen de las tres respuestas ---------------------------------------------------------------------------
export type BetFact = { lineId: string; title: string; answers: Answer3; trigger: ResultOutput['trigger'] };
export type NeedFact = { title: string; dueOn: string | null; bet: string | null };
export type RuleAlert = { kind: 'datos' | 'ejecucion' | 'resultado' | 'cliente'; key: string; severity: 'info' | 'aviso' | 'grave'; title: string; detail: string; lineId: string | null };
export function alertsOf(i: { data: Answer3['data']; bets: BetFact[]; needs: NeedFact[]; today: string }): RuleAlert[] {
  const out: RuleAlert[] = [];
  if (i.data.state !== 'bien') out.push({ kind: 'datos', key: 'datos', severity: 'aviso', title: i.data.state === 'tarde' ? 'Los datos de Google llegan tarde' : 'Faltan datos de Google', detail: `${i.data.text} Mientras tanto, no se juzgan los resultados.`, lineId: null });
  for (const b of i.bets) {
    const d = b.answers.done;
    if (d.state === 'retraso' || d.state === 'no_se_hace') out.push({ kind: 'ejecucion', key: `ejecucion:${b.lineId}`, severity: d.state === 'no_se_hace' ? 'grave' : 'aviso', title: `${d.state === 'no_se_hace' ? 'No se está haciendo' : 'Va con retraso'}: ${b.title}`, detail: d.text, lineId: b.lineId });
    if (b.trigger) out.push({ kind: 'resultado', key: `resultado:${b.lineId}`, severity: 'aviso', title: `${b.trigger === 'resultado' ? 'No funciona' : 'Sin señales a tiempo'}: ${b.title}`, detail: b.answers.result.text, lineId: b.lineId });
  }
  const late = i.needs.filter((n) => n.dueOn && n.dueOn < i.today);
  if (late.length) out.push({ kind: 'cliente', key: 'cliente:necesidades', severity: 'aviso', title: late.length === 1 ? 'El cliente nos debe algo' : `El cliente nos debe ${late.length} cosas`, detail: late.map((n) => `${n.title} (desde el ${shortDay(n.dueOn!)})`).join('. '), lineId: null });
  return out;
}

/** Al relevo: ¿necesita más tiempo? Sigue con su punto de partida si está hecha en parte y aún no se puede juzgar. */
export function needsMoreTime(a: Answer3, trigger: ResultOutput['trigger']): boolean {
  if (!a.done.doneItems || trigger || a.done.state === 'no_se_hace') return false;
  if (['pronto', 'sin_senal'].includes(a.result.state)) return true;
  return a.done.state !== 'terminado' && a.result.state !== 'no_funciona';
}

// --- Relevo ------------------------------------------------------------------------------------------------------------
export const PROPOSE_DAYS = 14;
export const EXTENSION_DAYS = 28;
export type RelayInput = { today: string; endsOn: string; extendedUntil: string | null; next: 'pendiente' | 'cambios' | 'aprobada' | 'rechazada' | null; pendingWork: number };
export type RelayStep = { propose: boolean; extend: boolean; close: boolean; alert: { severity: 'aviso' | 'grave'; title: string; detail: string } | null };
/** Qué toca al acercarse el final. Una propuesta rechazada no se repite sola: la pide una persona. */
export function relayStep(i: RelayInput): RelayStep {
  const over = i.today > i.endsOn;
  const waiting = i.next === 'pendiente' || i.next === 'cambios' || i.next === null;
  const limit = i.extendedUntil && i.extendedUntil > i.endsOn ? i.extendedUntil : i.endsOn;
  // Con la siguiente aprobada, rechazada o sin trabajo pendiente no hay nada que alargar.
  const extend = over && !i.extendedUntil && waiting && i.pendingWork > 0 && i.today <= addDays(i.endsOn, EXTENSION_DAYS);
  const propose = !i.next && i.today >= addDays(i.endsOn, -PROPOSE_DAYS) && (extend || i.today <= limit);
  const close = over && !extend && (i.today > limit || i.next === 'aprobada');
  let alert: RelayStep['alert'] = null;
  if (i.next === 'aprobada') alert = null;
  else if (over) {
    const until = extend ? addDays(i.endsOn, EXTENSION_DAYS) : limit;
    alert = close ? { severity: 'grave', title: 'El trabajo de estrategia está parado', detail: 'La estrategia terminó y no hay otra aprobada. Se sigue solo con Arreglos.' } : { severity: 'grave', title: 'Falta decidir la estrategia siguiente', detail: `Lo aprobado sigue hasta el ${shortDay(until)}. Después se para.` };
  } else if (i.next === 'rechazada' && i.today >= addDays(i.endsOn, -PROPOSE_DAYS)) alert = { severity: 'aviso', title: 'No hay estrategia siguiente', detail: `La propuesta se rechazó y esta termina el ${shortDay(i.endsOn)}. Pide otra.` };
  else if ((i.next === 'pendiente' || i.next === 'cambios') && i.today >= addDays(i.endsOn, -7)) alert = { severity: 'aviso', title: 'La estrategia siguiente espera tu decisión', detail: `Esta termina el ${shortDay(i.endsOn)}.` };
  return { propose, extend, close, alert };
}
