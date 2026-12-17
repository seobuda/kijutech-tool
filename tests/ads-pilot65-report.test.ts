import { describe, expect, it } from 'vitest';
import { trialReport } from '@/lib/ads/execution/trial-report';

const checks = () => Array.from({ length: 65 }, (_, i) => 65 - i).map(id => ({ id, reason: 'Bloqueado' }));
const ok = (o: object = {}) => ({ count: 3, checks: checks(), ...o });
const hostile = new Proxy({}, { get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); } });

describe('trialReport', () => {
  it('resume sin divulgar razones', () => {
    const r = trialReport(ok());
    expect(r).toEqual({ campaigns: 3, protected: 65, candidates: 27, excluded: 38 });
    expect(JSON.stringify(r)).not.toContain('Bloqueado');
  });
  it('rechaza count inválido', () => {
    for (const count of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '3', null]) expect(trialReport(ok({ count }))).toBeNull();
  });
  it('rechaza ids incompletos, repetidos, fuera de rango o razones vacías/ausentes', () => {
    const mut = (f: (c: ReturnType<typeof checks>) => unknown[]) => trialReport(ok({ checks: f(checks()) }));
    const cases = [(c: unknown[]) => c.slice(1), (c: unknown[]) => [...c, c[0]], (c: unknown[]) => (c[0] = { id: 66, reason: null }, c), (c: unknown[]) => (c[0] = { id: 1, reason: 'Bloqueado' }, c),
      (c: unknown[]) => (c[0] = { id: 65, reason: '' }, c), (c: unknown[]) => (c[0] = { id: 65 }, c), (c: unknown[]) => (c[0] = { id: '65', reason: 'Bloqueado' }, c), (c: unknown[]) => (c[0] = null, c)];
    for (const f of cases) expect(mut(f)).toBeNull();
  });
  it('rechaza estructuras inválidas y no lanza con excepciones', () => {
    for (const x of [null, undefined, 3, [], {}, { count: 3 }, { checks: checks() }, ok({ checks: {} }), hostile, ok({ checks: hostile })]) {
      expect(() => trialReport(x)).not.toThrow();
      expect(trialReport(x)).toBeNull();
    }
  });
});
