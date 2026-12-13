// Las dos escaleras del modelo operativo (§6.9, M3): reglas puras.
import { describe, expect, it } from 'vitest';
import { aiLevel, aiLevelGap, checkRequired, inSample, pilotLevel } from '@/lib/operaciones/cabina-ladders';

const card = (risk: 'bajo' | 'medio' | 'alto', severity: 'normal' | 'critico' = 'normal') => ({ taskType: 'x', problem: 'p', expected: 'Conversión igual o mejor en 28 días.', explain: { why: 'Porque la oferta terminó.' }, risk, severity });

describe('escalera A · calidad de la IA por tipo', () => {
  it('sin volumen, todo se verifica y se dice cuánto falta', () => {
    expect(aiLevel(null)).toBe('todo');
    expect(aiLevel({ verified: 29, bad: 0, undone: 0 })).toBe('todo');
    expect(aiLevelGap({ verified: 12, bad: 0, undone: 0 })).toBe('faltan 18 verificadas');
  });
  it('30 verificadas con menos del 10 % mal pasa a muestra; un deshacer la baja', () => {
    expect(aiLevel({ verified: 30, bad: 2, undone: 0 })).toBe('muestra');
    expect(aiLevelGap({ verified: 30, bad: 2, undone: 0 })).toBeNull();
    expect(aiLevel({ verified: 30, bad: 3, undone: 0 })).toBe('todo');
    expect(aiLevel({ verified: 200, bad: 1, undone: 1 })).toBe('todo');
    expect(aiLevelGap({ verified: 200, bad: 1, undone: 1 })).toBe('1 deshecha en 90 días');
  });
  it('en muestra se verifica 1 de cada 5, siempre la misma ejecución', () => {
    const keys = Array.from({ length: 1000 }, (_, i) => `ads.escritura:w${i}`);
    const n = keys.filter((k) => inSample(k, 'muestra')).length;
    expect(n).toBeGreaterThan(150);
    expect(n).toBeLessThan(250);
    expect(keys.every((k) => inSample(k, 'todo'))).toBe(true);
    expect(inSample('a:1', 'muestra')).toBe(inSample('a:1', 'muestra'));
  });
});

describe('revisión: lo que gasta o sale fuera nunca se relaja, y lo no verificado cuenta en contra', () => {
  const ok = { verified: 40, bad: 1, undone: 0 };
  it('A: gastar, publicar, enviar y borrar siempre se verifican', () => {
    expect(aiLevel(ok, 'interno')).toBe('muestra');
    for (const c of ['gastar', 'publicar', 'enviar', 'borrar']) expect(aiLevel(ok, c)).toBe('todo');
    expect(aiLevelGap(ok, 'gastar')).toMatch(/siempre se verifica/);
  });
  it('A: con más del 20 % caducado o sin poder comprobar, no sube', () => {
    expect(aiLevel({ ...ok, unchecked: 10 }, 'interno')).toBe('muestra');
    expect(aiLevel({ ...ok, unchecked: 11 }, 'interno')).toBe('todo');
    expect(aiLevelGap({ ...ok, unchecked: 40 }, 'interno')).toBe('50 % sin verificar (máximo 20 %)');
  });
  it('B: en lo que gasta, la pregunta va también en riesgo medio', () => {
    expect(checkRequired(card('medio'), 'solo_alto', 'gastar')).toBe(true);
    expect(checkRequired(card('medio'), 'solo_alto', 'interno')).toBe(false);
  });
});

describe('escalera B · calibración del piloto', () => {
  const good = { preguntas: { ok: 10, total: 10 }, trampas: { detectadas: 3, total: 3 } };
  it('sin muestra suficiente no sube', () => {
    expect(pilotLevel(null)).toBe('siempre');
    expect(pilotLevel({ ...good, trampas: { detectadas: 2, total: 2 } })).toBe('siempre');
    expect(pilotLevel({ ...good, preguntas: { ok: 9, total: 9 } })).toBe('siempre');
  });
  it('con trampas detectadas y preguntas acertadas, pregunta solo en riesgo alto', () => {
    expect(pilotLevel(good)).toBe('solo_alto');
    expect(pilotLevel({ ...good, trampas: { detectadas: 3, total: 4 } })).toBe('siempre');
    expect(pilotLevel({ ...good, preguntas: { ok: 8, total: 10 } })).toBe('siempre');
  });
  it('la pregunta según el nivel; nunca en urgencias ni en riesgo bajo', () => {
    expect(checkRequired(card('medio'), 'siempre')).toBe(true);
    expect(checkRequired(card('medio'), 'solo_alto')).toBe(false);
    expect(checkRequired(card('alto'), 'solo_alto')).toBe(true);
    expect(checkRequired(card('bajo'), 'siempre')).toBe(false);
    expect(checkRequired(card('alto', 'critico'), 'siempre')).toBe(false);
  });
});
