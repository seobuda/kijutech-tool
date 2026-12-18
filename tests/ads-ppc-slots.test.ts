import { describe, expect, it } from 'vitest';
import { changeSlots } from '@/lib/ads/ppc-slots';

type Prev = Parameters<typeof changeSlots>[1];
const P: Prev = [
  { day: 'MONDAY', start: 0, end: 24, bidModifier: 1.1, criterionId: '1' },
  { day: 'TUESDAY', start: 8, end: 20, criterionId: '2' },
];
const hours = (s: { day: string; start: number; end: number }[]) =>
  new Set(s.flatMap(x => Array.from({ length: x.end - x.start }, (_, i) => `${x.day}:${x.start + i}`)));
const within = (out: ReturnType<typeof changeSlots>) => [...hours(out)].every(h => hours(P).has(h));

describe('changeSlots', () => {
  it('1 quita madrugada sin expandir y conserva pujas', () => {
    const out = changeSlots(1, P, 'MONDAY', 0, 0, 0);
    expect(out).toEqual([{ day: 'MONDAY', start: 7, end: 24, bidModifier: 1.1 }, { day: 'TUESDAY', start: 8, end: 20 }]);
    expect(within(out)).toBe(true);
    expect(changeSlots(1, [], 'MONDAY', 0, 0, 0)).toHaveLength(7);
  });
  it('2 divide el tramo y conserva puja', () => {
    expect(changeSlots(2, P, 'MONDAY', 10, 12, 0)).toEqual([
      { day: 'MONDAY', start: 0, end: 10, bidModifier: 1.1 }, { day: 'MONDAY', start: 12, end: 24, bidModifier: 1.1 },
      { day: 'TUESDAY', start: 8, end: 20 }]);
  });
  it('3 quita el día completo', () => {
    expect(changeSlots(3, P, 'TUESDAY', 0, 0, 0)).toEqual([{ day: 'MONDAY', start: 0, end: 24, bidModifier: 1.1 }]);
  });
  it('6 ajusta por porcentaje relativo sin cambiar horas', () => {
    const out = changeSlots(6, P, 'TUESDAY', 10, 12, 10);
    expect(out).toEqual([{ day: 'MONDAY', start: 0, end: 24, bidModifier: 1.1 }, { day: 'TUESDAY', start: 8, end: 10 },
      { day: 'TUESDAY', start: 10, end: 12, bidModifier: 1.1 }, { day: 'TUESDAY', start: 12, end: 20 }]);
    expect(hours(out)).toEqual(hours(P));
    expect(changeSlots(6, P, 'MONDAY', 0, 24, -10)[0]).toEqual({ day: 'MONDAY', start: 0, end: 24, bidModifier: 0.99 });
  });
  it('rechaza no-op, límites y entradas inválidas', () => {
    const bad: [number, Prev, string, number, number, number][] = [
      [4, P, 'MONDAY', 0, 1, 0], [2, P, 'WEDNESDAY', 8, 10, 0], [2, P, 'TUESDAY', 8, 20, 0], [3, P, 'WEDNESDAY', 0, 0, 0],
      [1, [P[1]], 'MONDAY', 0, 0, 0], [6, P, 'MONDAY', 1, 2, 0], [6, P, 'MONDAY', 1, 2, 21], [6, P, 'MONDAY', 1, 2, NaN],
      [2, P, 'MONDAY', 5, 5, 0], [2, P, 'MONDAY', 5, 25, 0], [2, P, 'MONDAY', 1.5, 3, 0], [2, P, 'LUNES', 1, 2, 0],
      [2, [...P, { day: 'MONDAY', start: 3, end: 4, criterionId: '3' }], 'MONDAY', 1, 2, 0],
      [2, [P[0], { ...P[1], criterionId: '1' }], 'MONDAY', 1, 2, 0],
      [2, [{ ...P[0], bidModifier: 11 }], 'MONDAY', 1, 2, 0],
    ];
    for (const [op, prev, day, f, t, pct] of bad)
      expect(() => changeSlots(op, prev, day as Parameters<typeof changeSlots>[2], f, t, pct)).toThrow();
  });
});