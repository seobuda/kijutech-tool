import { describe, expect, it } from 'vitest';
import { checkpoints, type Daily } from '@/lib/ads/pilot-checkpoints';
import { addDays } from '@/lib/ads/rules';

const A = '2026-06-01', TODAY = addDays(A, 31);
type F = (i: number) => Partial<Daily>;
const series = (before: F, after: F, day0: Partial<Daily> = { conversions: null, complete: false }): Daily[] =>
  Array.from({ length: 61 }, (_, k) => k - 30).map(i => ({ day: addDays(A, i), cost: 10, conversions: 2, complete: true, ...(i < 0 ? before(i) : i > 0 ? after(i) : day0) }));
const base = (after: F = () => ({})) => series(() => ({}), after);
const states = (d: Daily[], today = TODAY) => checkpoints(A, today, d).map(p => p.state);

describe('checkpoints', () => {
  it('fechas de cierre y futuro sin cifras', () => {
    const p = checkpoints(A, addDays(A, 2), base());
    expect(p.map(x => [x.day, x.date])).toEqual([[1, addDays(A, 2)], [7, addDays(A, 8)], [14, addDays(A, 15)], [30, addDays(A, 31)]]);
    expect(p.slice(1).every(x => x.state === 'futuro' && x.before === null && x.after === null)).toBe(true);
    expect(states(base(), A)).toEqual(['futuro', 'futuro', 'futuro', 'futuro']);
  });
  it('excluye el día del cambio y marca estable sin atribuir causa', () => {
    const p = checkpoints(A, TODAY, base());
    expect(p.map(x => x.state)).toEqual(['observacion', 'estable', 'estable', 'estable']);
    expect(p[1]).toMatchObject({ before: 5, after: 5 });
    for (const x of p) expect(Object.keys(x).sort()).toEqual(['after', 'before', 'date', 'day', 'state']);
  });
  it('límite exacto del 20 %', () => {
    expect(states(base(() => ({ cost: 12 })))).toEqual(['observacion', 'revisar', 'revisar', 'revisar']);
    expect(states(base(() => ({ cost: 11.9 })))).toEqual(['observacion', 'estable', 'estable', 'estable']);
  });
  it('insuficiencia y gasto sin conversiones', () => {
    expect(states(series(() => ({ conversions: 1 }), () => ({ conversions: 1 })))).toEqual(['observacion', 'observacion', 'estable', 'estable']);
    const zero = checkpoints(A, TODAY, base(() => ({ conversions: 0 })));
    expect(zero.map(x => x.state)).toEqual(['observacion', 'revisar', 'revisar', 'revisar']);
    expect(zero[1].after).toBeNull();
    expect(states(base(() => ({ conversions: 0, cost: 9 })))[1]).toBe('observacion');
    expect(states(series(() => ({ cost: 0 }), () => ({ conversions: 0 })))[1]).toBe('observacion');
  });
  it('sin datos ante huecos, incompletos, duplicados, nulos, negativos o NaN', () => {
    const at = (i: number, o: Partial<Daily>) => base().map(d => (d.day === addDays(A, i) ? { ...d, ...o } : d));
    const cases: Daily[][] = [base().filter(d => d.day !== addDays(A, -3)), at(-3, { complete: false }), [...base(), base()[27]],
      at(3, { conversions: null }), at(3, { cost: -1 }), at(3, { cost: NaN }), at(3, { conversions: Infinity })];
    for (const d of cases) {
      const p = checkpoints(A, TODAY, d);
      expect(p.slice(1).map(x => x.state)).toEqual(['sin_datos', 'sin_datos', 'sin_datos']);
      expect(p.slice(1).every(x => x.before === null && x.after === null)).toBe(true);
    }
  });
});
