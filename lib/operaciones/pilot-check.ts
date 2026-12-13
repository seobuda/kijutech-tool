// Segunda verificación (modelo operativo §6.4; docs/M1-CABINA-PILOTO.md). Al pulsar «Hazlo» en una tarea importante, la
// persona responde una pregunta de tres opciones que solo sabe quien ha leído la tarjeta: qué resultado esperamos o por
// qué se hace. Puro (sin base de datos ni red), así se prueba entero. La respuesta correcta nunca va al navegador: el
// servidor la firma (HMAC) junto con quién, qué elemento y hasta cuándo, y comprueba la firma al decidir.
import { createHmac, timingSafeEqual } from 'node:crypto';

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
  if (!clean(card.expected) && !clean(card.explain.why)) return false;
  return card.risk === 'medio' || card.risk === 'alto';
}

/**
 * La pregunta: si la tarjeta dice el resultado esperado, se pregunta por él; si no, por el porqué. Los distractores salen
 * de otras tarjetas de OTRO tipo (para que no se parezcan demasiado) y, si faltan, del repertorio fijo.
 */
export function checkQuestion(card: CheckCardLike, others: CheckCardLike[], seedKey: string): CheckQuestion | null {
  const about: 'resultado' | 'porque' = clean(card.expected) ? 'resultado' : 'porque';
  const right = about === 'resultado' ? clean(card.expected) : clean(card.explain.why);
  if (right.length < 8) return null;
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

// --- Firma de la respuesta -----------------------------------------------------------------------------------------

export type CheckTicket = { token: string; expiresAt: number };
export const CHECK_TTL_MS = 30 * 60_000;

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error('AUTH_SECRET no configurado');
  return `segunda-verificacion:${s}`;
}
const mac = (payload: string) => createHmac('sha256', secret()).update(payload).digest('base64url');
const payloadOf = (userId: number, sourceKey: string, itemId: string, answer: string, exp: number) => [userId, sourceKey, itemId, norm(answer), exp].join('|');

/** Billete firmado: liga la respuesta correcta a la persona, al elemento y a una caducidad. */
export function signCheck(userId: number, sourceKey: string, itemId: string, answerText: string, now = Date.now()): CheckTicket {
  const exp = now + CHECK_TTL_MS;
  return { token: `${exp}.${mac(payloadOf(userId, sourceKey, itemId, answerText, exp))}`, expiresAt: exp };
}

/** ¿La opción elegida es la correcta? Falso si el billete está caducado, es de otra persona o de otro elemento. */
export function verifyCheck(token: string, userId: number, sourceKey: string, itemId: string, chosenText: string, now = Date.now()): 'ok' | 'fallo' | 'caducado' {
  const [expStr, sig] = token.split('.');
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || !sig) return 'caducado';
  if (now > exp) return 'caducado';
  const want = Buffer.from(mac(payloadOf(userId, sourceKey, itemId, chosenText, exp)));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? 'ok' : 'fallo';
}
