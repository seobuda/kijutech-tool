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
/** Saltado porque algo falló o nadie lo aprobó a tiempo, no por decisión: sigue contando como no hecho. */
export const failedSkip = (s: Pick<SlotFact, 'status' | 'skipReason'>) => s.status === 'saltado' && /^No se (pudo|aprobó a tiempo)/i.test(s.skipReason ?? '');

/** Compara lo hecho con lo que ya debería estarlo según el calendario (semanas terminadas). */
export function doneAnswer(slots: SlotFact[], today: string): Answer3['done'] {
  const mine = slots.filter((s) => s.status !== 'saltado' || failedSkip(s));
  const items = mine.length;
  const doneItems = mine.filter((s) => s.status === 'hecho').length;
  const due = mine.filter((s) => addDays(s.dueWeek, 7) <= today).length;
  const donePct = due ? Math.min(100, Math.round((doneItems / due) * 100)) : doneItems ? 100 : 0;
  const base = { donePct, doneItems, items };
  if (!items) {
    const why = slots.at(-1)?.skipReason?.replace(/\.$/, '');
    return { state: 'sin_empezar', ...base, text: slots.length ? `Se han saltado todos sus trabajos (${slots.length})${why ? `. El último: ${why}` : ''}.` : 'No tiene ningún trabajo.' };
  }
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
export const MIN_IMPRESSIONS = 10;
/** Con un solo trabajo no se juzga una apuesta: hacen falta dos medidos, y dos que digan lo mismo. */
export const MIN_JUDGED = 2;

/** ¿Suben las veces que sale? Mismo mínimo que `signalOf`: de 2 a 3 no es una subida, son pocos datos (nulo). */
export const risesEnough = (before: number, now: number): boolean | null => (Math.max(before, now) < MIN_IMPRESSIONS ? null : now >= MIN_IMPRESSIONS && now * 10 >= before * 11);

/** ¿Se nota ya este trabajo? Nulo = no hay con qué saberlo. */
export function signalOf(w: WorkFact): boolean | null {
  if (!w.hasPages) return null;
  if (w.isNew) return w.impressions >= MIN_IMPRESSIONS;
  if (w.impressions < MIN_IMPRESSIONS && w.impressionsBefore < MIN_IMPRESSIONS) return null;
  if (w.positionBefore === null) return w.impressions >= MIN_IMPRESSIONS;
  return (w.position !== null && w.position <= w.positionBefore - 0.5) || w.impressions * 10 >= w.impressionsBefore * 11;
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
  /** Final de la estrategia, con su prórroga. */
  endsOn: string;
  today: string;
  meanwhile: string;
};
/** `trigger`: motivo para plantearse un cambio. El trabajo hecho y los descartes los mira cambio-rules. */
export type ResultOutput = { signal: Answer3['signal']; result: Answer3['result']; trigger: 'senales' | 'resultado' | null };
/** Lo que explica el motivo: la señal que no llega o el resultado malo. */
export const problemOf = (a: Pick<Answer3, 'signal' | 'result'>, trigger: ResultOutput['trigger']) => (trigger === 'senales' ? a.signal.text : a.result.text);

const pages = (n: number) => (n === 1 ? '1 trabajo' : `${n} trabajos`);
/** Días del trabajo a su medición decisiva: la primera de 28, 56 o 90 que cumple el plazo de lectura (lo nuevo, nunca antes de 12 semanas). */
const readAfter = (w: Pick<WorkFact, 'isNew'>, readDays: number) => [28, 56, 90].find((d) => d >= Math.max(Math.min(readDays, 90), w.isNew ? NEW_CONTENT_WEEKS * 7 : 0)) ?? 90;

/** Primeras señales y resultado, cada uno con su respuesta. */
export function resultAnswer(i: ResultInput): ResultOutput {
  const signal = (state: Answer3['signal']['state'], text: string, checkOn: string | null = null): Answer3['signal'] => ({ state, text, checkOn, meanwhile: ['pronto', 'sin_senal', 'sin_juzgar'].includes(state) ? i.meanwhile : null });
  const result = (state: Answer3['result']['state'], text: string, checkOn: string | null = null): Answer3['result'] => ({ state, text, checkOn, meanwhile: null });
  const both = (state: 'sin_juzgar' | 'no_medible', text: string): ResultOutput => ({ signal: signal(state, text), result: result(state, text), trigger: null });
  if (!i.works.length) return both('sin_juzgar', 'Aún no hay trabajo terminado que mirar.');
  if (i.kind === 'ninguna') return both('no_medible', 'Es una mejora de base: no se puede medir su efecto en visitas.');
  const works = [...i.works].sort((a, b) => a.doneOn.localeCompare(b.doneOn));
  const age = (w: WorkFact) => daysBetween(w.doneOn, i.today);
  const { first, giveUp } = deadlines(i.byWeeks, i.kind === 'paginas' && works.some((w) => w.isNew));

  /** Próxima vez que se miran las señales que no llegan: lo primero que toque, y como tarde al final de la estrategia, cuando se decide si sigue. */
  const nextLook = (...days: (string | null)[]) => [...days, i.endsOn].filter((d): d is string => d !== null && d > i.today).sort()[0] ?? null;

  // Ficha y enlaces: su propio dato, también sin Search Console. Nunca se dice que traigan visitas.
  if (i.kind !== 'paginas') {
    const own = result('no_medible', i.kind === 'mapa' ? 'No se mide en visitas: se mira su puesto en el mapa.' : 'No se mide en visitas: se miran las webs que enlazan.');
    const say = (s: Answer3['signal'], trigger: ResultOutput['trigger'] = null): ResultOutput => ({ signal: s, result: own, trigger });
    if (!i.own) return say(signal('sin_juzgar', `Faltan dos lecturas de ${i.kind === 'mapa' ? 'el mapa' : 'los enlaces'} para comparar.`));
    const oldest = works[0];
    const better = i.own.lowerBetter ? i.own.after < i.own.before : i.own.after > i.own.before;
    const change = `${i.own.label}: de ${nf(i.own.before)} a ${nf(i.own.after)}${i.own.unit ? ` ${i.own.unit}` : ''}.`;
    if (better) return say(signal('buena_senal', change));
    if (age(oldest) < first * 7) return say(signal('pronto', `Aún es pronto. ${change}`, addDays(oldest.doneOn, first * 7)));
    const late = age(oldest) >= giveUp * 7;
    return say(signal('sin_senal', `Sin mejora por ahora. ${change}`, late ? null : nextLook(addDays(oldest.doneOn, giveUp * 7))), late ? 'senales' : null);
  }
  if (i.data.state !== 'bien') return both('sin_juzgar', 'No se juzga sin datos fiables de Google.');

  // Resultado medido: solo entre los trabajos con su plazo de lectura cumplido, y nunca con uno solo. Los demás ni suman ni restan.
  const judged = works.filter((w) => w.measured && w.measured.days >= Math.min(i.readDays, 90) && (!w.isNew || age(w) >= NEW_CONTENT_WEEKS * 7));
  const good = judged.filter((w) => w.measured!.verdict === 'funciono').length;
  const bad = judged.filter((w) => w.measured!.verdict === 'no_funciono').length;
  const res = ((): Answer3['result'] => {
    if (judged.length >= MIN_JUDGED) {
      if (good >= MIN_JUDGED && good > bad && good * 2 >= judged.length) return result('funciona', `Medido: mejora en ${good} de ${pages(judged.length)}, frente al resto de la web.`);
      if (bad >= MIN_JUDGED && bad > good && bad * 2 >= judged.length) return result('no_funciona', `Medido: empeora en ${bad} de ${pages(judged.length)}, frente al resto de la web.`);
      return result('no_concluyente', good || bad ? `Medido: de ${pages(judged.length)}, mejora en ${good} y empeora en ${bad}. No se puede decir si funciona.` : `Medido en ${pages(judged.length)}: sin un cambio claro.`);
    }
    // Hacen falta dos medidos: la fecha es la del segundo que cumple su plazo.
    const on = works.map((w) => addDays(w.doneOn, readAfter(w, i.readDays))).sort()[MIN_JUDGED - 1];
    if (!on) return result('pronto', 'Hacen falta dos trabajos terminados para medirlo.');
    return on > i.today ? result('pronto', `Aún es pronto: se medirá hacia el ${shortDay(on)}.`, on) : result('sin_juzgar', 'Ya toca medirlo y aún no hay medición suficiente.');
  })();

  const seen = works.filter((w) => signalOf(w) === true);
  const ripe = works.filter((w) => age(w) >= first * 7 && signalOf(w) !== null);
  const looked = new Set([...seen, ...ripe]).size;
  const recent = works.length - ripe.length;
  const more = recent ? ` ${recent === 1 ? 'Otro es reciente' : `Otros ${recent} son recientes`}.` : '';
  let late = false;
  const sig = ((): Answer3['signal'] => {
    if (seen.length && seen.length * 2 >= looked) return signal('buena_senal', `Se nota en Google en ${seen.length} de ${pages(looked)}.${more}`);
    if (!ripe.length) {
      const young = works.find((w) => age(w) < first * 7);
      if (!young) return signal('pocos_datos', 'Hay muy pocos datos en Google para ver señales.');
      return signal('pronto', `Aún es pronto: se sabrá hacia el ${shortDay(addDays(young.doneOn, first * 7))}.`, addDays(young.doneOn, first * 7));
    }
    const expired = ripe.filter((w) => age(w) >= giveUp * 7);
    late = expired.length >= Math.min(MIN_JUDGED, works.length) && expired.filter((w) => signalOf(w) === false).length * 2 > expired.length;
    return signal('sin_senal', `${pages(ripe.filter((w) => signalOf(w) === false).length)} sin señales en Google.${more}`, late ? null : nextLook(res.checkOn, ...works.flatMap((w) => [addDays(w.doneOn, first * 7), addDays(w.doneOn, giveUp * 7)])));
  })();
  // Un resultado ya medido pesa más que las primeras señales.
  const settled = res.state === 'funciona' || (good > 0 && good >= bad && judged.length >= MIN_JUDGED);
  return { signal: sig, result: res, trigger: res.state === 'no_funciona' ? 'resultado' : late && !settled ? 'senales' : null };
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
    if (!d.items) out.push({ kind: 'ejecucion', key: `ejecucion:${b.lineId}`, severity: 'aviso', title: `Se ha quedado sin trabajo: ${b.title}`, detail: `${d.text} Cámbiale los temas o retírala.`, lineId: b.lineId });
    if (b.trigger) out.push({ kind: 'resultado', key: `resultado:${b.lineId}`, severity: 'aviso', title: `${b.trigger === 'resultado' ? 'No funciona' : 'Sin señales a tiempo'}: ${b.title}`, detail: problemOf(b.answers, b.trigger), lineId: b.lineId });
  }
  const late = i.needs.filter((n) => n.dueOn && n.dueOn < i.today);
  if (late.length) out.push({ kind: 'cliente', key: 'cliente:necesidades', severity: 'aviso', title: late.length === 1 ? 'El cliente nos debe algo' : `El cliente nos debe ${late.length} cosas`, detail: late.map((n) => `${n.title} (desde el ${shortDay(n.dueOn!)})`).join('. '), lineId: null });
  return out;
}

/** Al relevo: ¿necesita más tiempo? Sigue con su punto de partida si está hecha en parte y aún no se puede juzgar. */
export function needsMoreTime(a: Answer3, trigger: ResultOutput['trigger']): boolean {
  if (!a.done.doneItems || trigger || a.done.state === 'no_se_hace') return false;
  if (['pronto', 'sin_senal'].includes(a.signal.state) && a.result.state !== 'funciona') return true;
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
