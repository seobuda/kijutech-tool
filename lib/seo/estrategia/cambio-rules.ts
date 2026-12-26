// Estrategia SEO · cuándo proponer cambiar UNA apuesta (26 dic 2026). PURO: tests/seo-estrategia-b.test.ts.
// Solo con el trabajo hecho y el plazo agotado, y después de descartar las causas que no son de la apuesta. Lo que se ha mirado
// queda escrito, también cuando no se puede descartar del todo.
import { addDays, daysBetween, shortDay } from '@/lib/seo/estrategia/seguimiento-rules';

export const MIN_DONE_PCT = 60;
/** «Seguir igual» se respeta cuatro semanas. */
export const QUIET_DAYS = 28;
/** Con menos de tres semanas por delante, lo decide la propuesta siguiente. */
export const MIN_DAYS_LEFT = 21;
/** Tras una actualización de Google, las posiciones tardan en asentarse. */
export const UPDATE_SETTLE_DAYS = 28;

export type Totals = { clicks: number; impressions: number; position: number | null };
export type CauseFacts = {
  today: string;
  /** Primer trabajo terminado de la apuesta. */
  since: string;
  updates: { title: string; startsOn: string; endsOn: string | null }[];
  /** Toda la web: últimos 28 días, los 28 anteriores y los mismos dos tramos del año pasado (nulo = sin histórico). */
  now: Totals | null;
  prev: Totals | null;
  yearNow: Totals | null;
  yearPrev: Totals | null;
  technical: string[];
  lateNeeds: string[];
  data: { state: 'bien' | 'faltan' | 'tarde'; text: string };
};
export type Check = { cause: string; result: string; blocks: boolean };

const pct = (a: number, b: number) => (b > 0 ? a / b - 1 : 0);
const txt = (x: number) => `${x > 0 ? '+' : ''}${Math.round(x * 100)} %`;

export function checkCauses(f: CauseFacts): Check[] {
  const out: Check[] = [];
  const ok = (cause: string, result: string) => out.push({ cause, result, blocks: false });
  const no = (cause: string, result: string) => out.push({ cause, result, blocks: true });

  const live = f.updates.filter((u) => u.startsOn <= f.today && (!u.endsOn || u.endsOn >= f.since));
  const recent = live.find((u) => !u.endsOn || daysBetween(u.endsOn, f.today) < UPDATE_SETTLE_DAYS);
  if (recent) no('Actualización de Google', recent.endsOn ? `«${recent.title}» terminó el ${shortDay(recent.endsOn)}: hay que esperar cuatro semanas.` : `«${recent.title}» sigue en marcha.`);
  else ok('Actualización de Google', live.length ? `Descartada: la última terminó el ${shortDay(live[0].endsOn!)}, hace más de cuatro semanas.` : 'Descartada: no ha habido ninguna en este tiempo.');

  const imp = f.now && f.prev ? pct(f.now.impressions, f.prev.impressions) : null;
  const year = f.yearNow && f.yearPrev && f.yearPrev.impressions > 0 ? pct(f.yearNow.impressions, f.yearPrev.impressions) : null;
  const seasonal = year !== null && year <= -0.15;
  if (seasonal && (imp === null || imp <= -0.1)) no('Temporada', `El año pasado también bajó en estas fechas (${txt(year)}).`);
  else ok('Temporada', year === null ? 'Sin datos del año pasado: no se puede descartar del todo.' : `Descartada: el año pasado, en estas fechas, ${txt(year)}.`);

  if (f.technical.length) no('Fallo técnico', `Hay algo sin arreglar: ${f.technical.slice(0, 3).join('; ')}.`);
  else ok('Fallo técnico', 'Descartado: no hay ningún problema grave abierto en la web.');

  // Menos demanda: la web sale menos veces sin haber perdido posiciones.
  const held = f.now?.position == null || f.prev?.position == null || f.now.position <= f.prev.position + 1;
  if (imp !== null && imp <= -0.25 && held) no('Menos demanda', `La gente busca menos: impresiones ${txt(imp)} con las posiciones estables.`);
  else ok('Menos demanda', imp === null ? 'Sin datos para comparar los dos últimos meses.' : `Descartada: impresiones de toda la web ${txt(imp)}.`);

  if (f.lateNeeds.length) no('Retraso del cliente', `Falta por su parte: ${f.lateNeeds.slice(0, 3).join('; ')}.`);
  else ok('Retraso del cliente', 'Descartado: no nos debe nada para esta apuesta.');

  if (f.data.state !== 'bien') no('Datos incompletos', f.data.text);
  else ok('Datos incompletos', `Descartado. ${f.data.text}`);
  return out;
}

export type ChangeInput = {
  today: string;
  endsOn: string;
  trigger: 'senales' | 'resultado' | null;
  donePct: number;
  doneItems: number;
  checks: Check[];
  /** Un cambio aceptado por trimestre, como mucho. */
  acceptedInCycle: boolean;
  openChange: boolean;
  /** Última vez que se decidió «Seguir igual» con esta apuesta. */
  keptOn: string | null;
};
export function shouldChange(i: ChangeInput): { propose: boolean; why: string } {
  const no = (why: string) => ({ propose: false, why });
  if (!i.trigger) return no('Aún no hay motivo para cambiar.');
  if (!i.doneItems || i.donePct < MIN_DONE_PCT) return no(`Solo se ha hecho el ${i.donePct} %: primero hay que hacerlo.`);
  if (i.openChange) return no('Ya hay un cambio esperando decisión.');
  if (i.acceptedInCycle) return no('Este trimestre ya se cambió una apuesta.');
  if (i.keptOn && i.today < addDays(i.keptOn, QUIET_DAYS)) return no(`Se decidió seguir igual hasta el ${shortDay(addDays(i.keptOn, QUIET_DAYS))}.`);
  if (daysBetween(i.today, i.endsOn) < MIN_DAYS_LEFT) return no('Queda poco: se decide en la estrategia siguiente.');
  const cause = i.checks.find((c) => c.blocks);
  if (cause) return no(`Puede ser otra causa. ${cause.cause}: ${cause.result}`);
  return { propose: true, why: i.trigger === 'resultado' ? 'El trabajo está hecho y el resultado medido es malo.' : 'El trabajo está hecho y las primeras señales no han llegado en el doble de su plazo.' };
}

export type Handover = { decision: 'continuar' | 'cambiar' | 'retirar'; text: string } | null;
/**
 * Qué se le dice a la propuesta siguiente de una apuesta que no va bien. A final de trimestre ya no da tiempo a cambiarla, y la
 * decisión se toma ahí. Mismos requisitos que un cambio: trabajo hecho y otras causas descartadas.
 */
export function handover(i: Pick<ChangeInput, 'today' | 'trigger' | 'donePct' | 'doneItems' | 'checks' | 'keptOn'> & { items: number; result: string }): Handover {
  const say = (decision: NonNullable<Handover>['decision'], text: string): Handover => ({ decision, text: `Motivo para ${decision === 'continuar' ? 'continuarla' : decision === 'cambiar' ? 'cambiarla' : 'retirarla'}: ${text}` });
  if (!i.items) return say('cambiar', 'se quedó sin trabajo que hacer.');
  if (!i.trigger) return null;
  if (!i.doneItems || i.donePct < MIN_DONE_PCT) return say('cambiar', `solo se hizo el ${i.donePct} %, así que no se sabe si funciona. Si sigue, con un ritmo que se pueda cumplir.`);
  const cause = i.checks.find((c) => c.blocks);
  if (cause) return say('continuar', `no hay resultado, pero puede ser otra causa. ${cause.cause}: ${cause.result}`);
  if (i.keptOn && i.today < addDays(i.keptOn, QUIET_DAYS)) return say('continuar', `se decidió seguir igual el ${shortDay(i.keptOn)}. ${i.result}`);
  return say('retirar', `el trabajo está hecho. ${i.result}`);
}

const FROM_BEFORE = ' (estrategia anterior)';
const MARK = ' De la estrategia anterior: ';
/** Así empieza el motivo de lo que Brain deja fuera por cómo fue el trimestre anterior. */
export const BRAIN_OUT = 'Brain no la incluye. ';
type HandoverText = { playbook: string; title: string; text: string };
type NextDoc = { bets: { playbook: string; why: string }[]; not: { title: string; reason: string }[] };
/** Escribe esos motivos en la propuesta: en la apuesta, si sigue; si no, en lo que no se hace. Repetirlo no los duplica. */
export function withHandover<T extends NextDoc>(doc: T, notes: HandoverText[]): T {
  const by = new Map(notes.map((n) => [n.playbook, n.text]));
  return {
    ...doc,
    bets: doc.bets.map((b) => ({ ...b, why: b.why.split(MARK)[0] + (by.has(b.playbook) ? `${MARK}${by.get(b.playbook)}` : '') })),
    not: [...(doc.not ?? []).filter((n) => !n.title.endsWith(FROM_BEFORE)), ...notes.filter((n) => !doc.bets.some((b) => b.playbook === n.playbook) && !(doc.not ?? []).some((x) => x.title === n.title && x.reason.startsWith(BRAIN_OUT))).map((n) => ({ title: `${n.title}${FROM_BEFORE}`, reason: n.text }))]
  };
}

/** Los motivos que ya lleva escritos una propuesta, para no perderlos al rehacerla. `keyOf`: de título a apuesta del catálogo. */
export function handoverOf(doc: { bets: { playbook: string; title: string; why: string }[]; not: NextDoc['not'] }, keyOf: (title: string) => string | undefined): HandoverText[] {
  return [
    ...doc.bets.flatMap((b) => (b.why.includes(MARK) ? [{ playbook: b.playbook, title: b.title, text: b.why.split(MARK)[1] }] : [])),
    ...(doc.not ?? []).filter((n) => n.title.endsWith(FROM_BEFORE)).map((n) => {
      const title = n.title.slice(0, -FROM_BEFORE.length);
      return { playbook: keyOf(title) ?? '', title, text: n.reason };
    })
  ];
}

/** De lo ya encargado: se termina lo empezado o lo que toca esta semana; se cancela lo que nadie ha tocado. */
export function splitTasks<T extends { dueWeek: string; started: boolean }>(tasks: T[], monday: string): { finish: T[]; cancel: T[] } {
  const finish = tasks.filter((t) => t.started || t.dueWeek <= monday);
  return { finish, cancel: tasks.filter((t) => !finish.includes(t)) };
}
