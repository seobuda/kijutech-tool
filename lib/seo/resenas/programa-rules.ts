// Programa de reseñas · reglas PURAS (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §1). Las reseñas dependen del cliente:
// aquí está el material que se le da y las cuentas para enseñar cómo evolucionan. Nunca se atribuyen a la agencia.
import type { ReviewProgram, ReviewReading } from '@/lib/seo/estrategia/contrato';
import { reviewsStalled } from '@/lib/seo/local/ficha-rules';
import { addDays, type TaskDraft } from '@/lib/seo/tareas/rules';

export const REMINDER_KEY = 'resenas:';
const REMIND_EVERY = 30;
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** Una lectura por día, de la más antigua a la más reciente. Si coinciden, manda la que apuntó una persona. */
export function mergeReadings(manual: ReviewReading[], automatic: ReviewReading[]): ReviewReading[] {
  const by = new Map<string, ReviewReading>();
  for (const r of [...automatic, ...manual]) by.set(r.takenOn, r);
  return [...by.values()].sort((a, b) => a.takenOn.localeCompare(b.takenOn));
}

/** Reseñas nuevas al mes hasta `to`: diferencia entre lecturas de los últimos 100 días. Con menos de 25 días entre ellas no se dice nada. */
export function monthlyRate(readings: ReviewReading[], to: string, from = '0000-01-01'): number | null {
  const start = addDays(to, -100);
  const r = readings.filter((x) => x.takenOn <= to && x.takenOn >= start && x.takenOn >= from);
  if (r.length < 2) return null;
  const [first, last] = [r[0], r[r.length - 1]];
  const days = daysBetween(first.takenOn, last.takenOn);
  return days < 25 ? null : Math.round(((last.votes - first.votes) / days) * 300) / 10;
}

export function rivalsOf(votes: (number | null)[]): ReviewProgram['rivals'] {
  const v = votes.filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (!v.length) return { median: null, best: null, n: 0 };
  const mid = v.length >> 1;
  return { median: v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2), best: v[v.length - 1], n: v.length };
}

const fecha = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const n = (v: number) => v.toLocaleString('es-ES');
/** «entraban 2», «entraba 1», «no entraba ninguna»: el verbo concuerda. */
const entran = (v: number, una: string, varias: string) => (v === 0 ? `no ${una} ninguna` : v < 1 ? `${una} menos de 1` : Math.round(v) === 1 ? `${una} 1` : `${varias} ${n(Math.round(v))}`);

/** Lo que se le puede enseñar al cliente: antes y ahora, con sus fechas y sin decir por qué. Nulo si falta el antes o el después. */
export function clientTextOf(startedOn: string | null, baseline: ReviewProgram['baseline'], now: ReviewProgram['now']): string | null {
  if (!startedOn || baseline.votes === null || now.votes === null || !now.asOf || now.asOf <= startedOn) return null;
  const antes = baseline.votes === 0 ? 'sin reseñas' : baseline.votes === 1 ? 'con 1 reseña' : `con ${n(baseline.votes)} reseñas`;
  const total = `Empezaste ${antes} el ${fecha(startedOn)} y ${now.votes === baseline.votes ? 'sigues igual' : now.votes === 0 ? 'no tienes ninguna' : `tienes ${n(now.votes)}`} a ${fecha(now.asOf)}.`;
  // Si el ritmo es negativo (Google retira reseñas), hablar de cuántas «entran» sería falso.
  if (baseline.monthly === null || now.monthly === null || baseline.monthly < 0 || now.monthly < 0) return total;
  return `${total} Antes ${entran(baseline.monthly, 'entraba', 'entraban')} al mes y ahora ${entran(now.monthly, 'entra', 'entran')}.`;
}

/** ¿Toca recordárselo al cliente? Al empezar (entregar el material) y, después, cada 30 días. */
export function reminderDueOf(p: { status: string; deliveredOn: string | null; lastReminderOn: string | null }, today: string): boolean {
  if (p.status !== 'activo') return false;
  const last = [p.deliveredOn, p.lastReminderOn].filter((x): x is string => Boolean(x)).sort().at(-1);
  return !last || today >= addDays(last, REMIND_EVERY);
}

/** Sin reseñas nuevas en 60 días o más, con tres lecturas como mínimo. */
export const programStalled = (readings: ReviewReading[]): boolean => reviewsStalled([...readings].reverse().map((r) => ({ rating: r.rating, votes: r.votes, takenAt: r.takenOn })));

/** Enlace para reseñar puesto a mano: solo direcciones de Google. Nulo si no vale. */
export function cleanReviewUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const h = u.hostname.toLowerCase();
    const google = ['g.page', 'goo.gl', 'maps.app.goo.gl', 'share.google'].includes(h) || /^(www\.|search\.|maps\.)?google\.(com|es|cat)$/.test(h);
    return u.protocol === 'https:' && !u.username && google && u.href.length <= 500 ? u.href : null;
  } catch {
    return null;
  }
}

/** El material. Nunca pide «si te ha gustado» (es filtrar) ni ofrece nada a cambio, y las respuestas no confirman que alguien sea cliente. */
export function kitFor(name: string, url: string | null): ReviewProgram['kit'] {
  const link = url ?? '[enlace para reseñar]';
  return {
    whatsapp: `Hola, gracias por confiar en ${name}. ¿Nos cuentas en Google cómo ha sido tu experiencia? Es un minuto y ayuda a quien busca lo mismo: ${link}`,
    email: { subject: `¿Cómo ha sido tu experiencia con ${name}?`, body: `Hola:\n\nGracias por confiar en ${name}. ¿Nos cuentas en Google cómo ha sido tu experiencia? Se tarda un minuto y ayuda a otras personas a decidir.\n\n${link}\n\nUn saludo,\n${name}` },
    when: ['El mismo día, al terminar el trabajo o la visita.', 'A todos los clientes, siempre igual.', 'Un solo recordatorio, a los 4 o 5 días.', 'Unas pocas cada semana, mejor que todas de golpe.'],
    reply: {
      good: `Muchas gracias por dedicarnos un momento y por tus palabras. Un saludo del equipo de ${name}.`,
      bad: `Gracias por contárnoslo. Sentimos leer esto y queremos entender qué ha pasado. Escríbenos o llámanos y lo vemos en privado. Un saludo del equipo de ${name}.`
    },
    rules: [
      'Sin regalos, descuentos ni sorteos a cambio.',
      'Se pide a todos, no solo a los contentos.',
      'No escriben el equipo, la familia ni la competencia.',
      'Al responder, ningún dato personal, de salud ni de lo contratado.',
      'Se escribe solo a clientes que aceptan recibir mensajes.'
    ]
  };
}

export const isReminder = (p: { planKey: string; technique: string }) => p.technique === 'campana_resenas' && p.planKey.startsWith(REMINDER_KEY);
// También puede salir en el informe del cliente («lo siguiente»): se escribe para que lo lea cualquiera.
export const reminderTitle = (entrega: boolean) => (entrega ? 'Reseñas de Google: entregar el material' : 'Reseñas de Google: recordatorio del mes');
/** El recordatorio del mes como tarea normal: entregar el material la primera vez y recordarlo después. */
export function reminderTask(p: { id: string; estHours: string; evidence: unknown }, projectId: string): TaskDraft {
  const entrega = (p.evidence as { paso?: string } | null)?.paso === 'entregar';
  return {
    dedupeKey: `plan:${p.id}`,
    origin: 'plan',
    originRef: p.id,
    title: reminderTitle(entrega),
    why: 'Las reseñas las consigue el cliente. Si nadie se lo recuerda, se olvida.',
    gain: 'Más opciones de salir en el mapa y de que le elijan. No se puede prometer una cifra.',
    steps: entrega
      ? ['Abre el programa de reseñas y copia el enlace y los mensajes', 'Envíaselos al cliente y explícale cuándo pedirlas', 'Recuérdale las normas: a todos y sin regalos', 'Marca esta tarea como hecha']
      : ['Mira cuántas reseñas tiene hoy y apunta la lectura', 'Escribe al cliente y cuéntale cómo va', 'Pregunta si las está pidiendo y qué le frena', 'Marca esta tarea como hecha'],
    doneWhen: entrega ? 'El cliente tiene el material y sabe a quién pedírselas.' : 'El cliente ha recibido el recordatorio. Que las pida depende de él.',
    evidence: [],
    prepared: [{ label: 'Enlace, mensajes y lecturas', href: `/dashboard/projects/${projectId}/estrategia/resenas` }],
    confidence: 'confirmado',
    level: 'tu',
    priority: 3,
    minutes: Math.max(10, Math.round(Number(p.estHours) * 60)),
    cycleLineId: null
  };
}
