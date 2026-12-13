// Segunda verificación (modelo operativo §6.4; docs/M1-CABINA-PILOTO.md). Al pulsar «Hazlo» en una tarea importante, la
// persona responde una pregunta de tres opciones que solo sabe quien ha leído la tarjeta: qué resultado esperamos o por
// qué se hace. Puro (sin base de datos ni red), así se prueba entero. La respuesta correcta nunca va al navegador: el
// servidor la guarda en un reto de un solo uso (ops_card_challenges; auditoría Fable, 13 dic) ligado a la persona, al
// elemento y a la huella de la tarjeta: cuenta el primer intento y, si la tarjeta cambia, el reto deja de valer.
import { createHash } from 'node:crypto';

export type CheckCardLike = {
  taskType: string;
  problem: string;
  expected?: string | null;
  explain: { why: string };
  risk?: 'bajo' | 'medio' | 'alto' | null;
  severity: 'critico' | 'alta' | 'normal';
};

export type CheckQuestion = { prompt: string; options: string[]; answer: number; about: 'resultado' | 'porque' };

/** Respuestas plausibles pero equivocadas, por si no hay otras tarjetas de las que sacarlas. */
const FALLBACK: Record<'resultado' | 'porque', string[]> = {
  resultado: [
    'Bajar el gasto total de la cuenta a la mitad este mes.',
    'Más reseñas de cinco estrellas en la ficha de Google.',
    'Que la web cargue un segundo más rápido en el móvil.',
    'Subir el número de seguidores en Instagram.',
    'Duplicar las visitas a la página de contacto en una semana.'
  ],
  porque: [
    'Lo ha pedido el cliente por correo esta semana.',
    'Google ha cambiado su algoritmo y hay que adaptarse.',
    'Es una tarea de mantenimiento que toca cada mes.',
    'Un competidor ha hecho lo mismo en su web.',
    'Lo exige la nueva normativa de privacidad.'
  ]
};

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const norm = (s: string) => clean(s).toLowerCase();

/** Número estable a partir de un texto (para barajar siempre igual la misma tarjeta). */
function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * ¿Esta tarjeta pide segunda verificación? Sí si el riesgo es medio o alto o si es crítica… salvo urgencias: lo crítico
 * se pide solo si además el riesgo es alto (en una urgencia se actúa rápido, §6.7). Sin texto suficiente, no.
 */
export function needsCheck(card: CheckCardLike, opts: { urgent?: boolean } = {}): boolean {
  if (opts.urgent) return false;
  // Mismo criterio que checkQuestion: sin un texto de al menos 8 caracteres no hay pregunta posible, y no se exige.
  if (clean(card.expected).length < 8 && clean(card.explain.why).length < 8) return false;
  return card.risk === 'medio' || card.risk === 'alto';
}

/**
 * La pregunta: si la tarjeta dice el resultado esperado, se pregunta por él; si no, por el porqué. Los distractores salen
 * de otras tarjetas de OTRO tipo (para que no se parezcan demasiado) y, si faltan, del repertorio fijo.
 */
export function checkQuestion(card: CheckCardLike, others: CheckCardLike[], seedKey: string, prefer?: 'resultado' | 'porque'): CheckQuestion | null {
  const ok = { resultado: clean(card.expected).length >= 8, porque: clean(card.explain.why).length >= 8 };
  // Tema: el preferido si se puede (tras fallar se pregunta por el otro); si no, el resultado esperado y después el porqué.
  const about: 'resultado' | 'porque' | null = prefer && ok[prefer] ? prefer : ok.resultado ? 'resultado' : ok.porque ? 'porque' : null;
  if (!about) return null;
  const right = about === 'resultado' ? clean(card.expected) : clean(card.explain.why);
  const pick = (c: CheckCardLike) => (about === 'resultado' ? clean(c.expected) : clean(c.explain.why));
  const seen = new Set([norm(right)]);
  const pool: string[] = [];
  for (const o of others) {
    if (o.taskType === card.taskType) continue;
    const t = pick(o);
    if (t.length < 8 || seen.has(norm(t))) continue;
    seen.add(norm(t));
    pool.push(t);
  }
  for (const t of FALLBACK[about]) if (!seen.has(norm(t))) (seen.add(norm(t)), pool.push(t));
  const seed = seedOf(seedKey);
  const wrong = [pool[seed % pool.length], pool[(seed + 1 + (seed % Math.max(1, pool.length - 1))) % pool.length]];
  if (wrong[0] === wrong[1]) wrong[1] = pool[(seed + 2) % pool.length];
  const options = [right, ...wrong];
  // Barajar de forma estable: la correcta no va siempre arriba.
  const order = [0, 1, 2].sort((a, b) => seedOf(`${seedKey}:${a}`) - seedOf(`${seedKey}:${b}`));
  const shuffled = order.map((i) => options[i]);
  return {
    prompt: about === 'resultado' ? '¿Qué resultado esperamos con este cambio?' : '¿Por qué se hace este cambio?',
    options: shuffled,
    answer: shuffled.indexOf(right),
    about
  };
}

// --- Huella de la tarjeta y caducidad del reto --------------------------------------------------------------------------

export const CHECK_TTL_MS = 30 * 60_000;

/** Huella de lo que la persona leyó: si la tarjeta cambia entre la pregunta y la decisión, el reto ya no vale. */
// La evidencia también cuenta (revisor tanda 2): en las negativas es la lista exacta de lo que se aprueba.
export function cardHash(card: { problem: string; solution?: string; expected?: string | null; context?: string | null; explain: { why: string; evidence?: string[] } }): string {
  return createHash('sha256')
    .update(JSON.stringify([clean(card.problem), clean(card.solution), clean(card.expected), clean(card.context), clean(card.explain.why), (card.explain.evidence ?? []).map(clean)]))
    .digest('hex');
}
