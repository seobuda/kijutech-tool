import { describe, expect, it } from 'vitest';
import { cardHash, checkQuestion, needsCheck, CHECK_TTL_MS, type CheckCardLike } from '@/lib/operaciones/cabina-check';

const card = (over: Partial<CheckCardLike> = {}): CheckCardLike => ({
  taskType: 'web.textos',
  problem: 'La landing promete una oferta que ya terminó',
  expected: 'Conversión de la landing igual o mejor (hoy 4,1 %) en 28 días.',
  explain: { why: 'La promoción de diciembre terminó y la landing recibe el 40 % del tráfico.' },
  risk: 'medio',
  severity: 'normal',
  ...over
});

describe('segunda verificación: la pregunta', () => {
  it('pregunta por el resultado esperado y la correcta está entre tres opciones distintas', () => {
    const q = checkQuestion(card(), [card({ taskType: 'ads.negativas', expected: '−90 € al mes de gasto inútil sin bajar conversiones.' })], 'web:1')!;
    expect(q.about).toBe('resultado');
    expect(q.options).toHaveLength(3);
    expect(new Set(q.options).size).toBe(3);
    expect(q.options[q.answer]).toBe('Conversión de la landing igual o mejor (hoy 4,1 %) en 28 días.');
  });
  it('sin resultado esperado pregunta por el porqué', () => {
    const q = checkQuestion(card({ expected: null }), [], 'x')!;
    expect(q.about).toBe('porque');
    expect(q.options[q.answer]).toContain('promoción de diciembre');
  });
  it('no usa distractores del mismo tipo (se parecerían demasiado)', () => {
    const same = card({ expected: 'Otro resultado del mismo tipo de tarea parecido.' });
    const q = checkQuestion(card(), [same], 'y')!;
    expect(q.options).not.toContain('Otro resultado del mismo tipo de tarea parecido.');
  });
  it('es estable para la misma tarjeta y no siempre pone la correcta arriba', () => {
    const a = checkQuestion(card(), [], 'k1')!;
    expect(checkQuestion(card(), [], 'k1')).toEqual(a);
    const positions = new Set(Array.from({ length: 30 }, (_, i) => checkQuestion(card(), [], `k${i}`)!.answer));
    expect(positions.size).toBeGreaterThan(1);
  });
  it('sin texto suficiente no hay pregunta', () => {
    expect(checkQuestion(card({ expected: null, explain: { why: 'corto' } }), [], 'z')).toBeNull();
  });
});

describe('segunda verificación: cuándo se pide', () => {
  it('solo con riesgo medio o alto y nunca en urgencias', () => {
    expect(needsCheck(card({ risk: 'bajo' }))).toBe(false);
    expect(needsCheck(card({ risk: 'alto' }))).toBe(true);
    expect(needsCheck(card({ risk: 'alto' }), { urgent: true })).toBe(false);
    expect(needsCheck(card({ risk: null }))).toBe(false);
  });
});

describe('segunda verificación: huella de la tarjeta', () => {
  it('cambia si cambia lo que la persona leyó y no si cambia otra cosa', () => {
    const a = { problem: 'P', solution: 'S', expected: 'E', context: 'C', explain: { why: 'W' } };
    expect(cardHash(a)).toBe(cardHash({ ...a }));
    expect(cardHash(a)).not.toBe(cardHash({ ...a, expected: 'Otro' }));
    expect(cardHash(a)).not.toBe(cardHash({ ...a, context: 'Otro cliente' }));
    expect(CHECK_TTL_MS).toBe(30 * 60_000);
  });
});
