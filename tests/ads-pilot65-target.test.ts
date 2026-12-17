import { describe, expect, it, vi } from 'vitest';
import { trialTarget } from '@/lib/ads/execution/trial-target';

const T = '1234567890', A = '2345678901', cfg = (o: object = {}) => ({ trial: T, analysis: A, ...o });
const thrower = new Proxy({}, new Proxy({}, { get: () => () => { throw new Error('trap'); } }));

describe('trialTarget', () => {
  it('devuelve solo la cuenta de prueba solicitada; ceros iniciales válidos', () => {
    expect(trialTarget(cfg(), T)).toBe(T);
    expect(trialTarget({ trial: '0123456789', analysis: A }, '0123456789')).toBe('0123456789');
    expect(trialTarget(Object.assign(Object.create(null), cfg()), T)).toBe(T);
  });
  it('rechaza confusión de cliente y solicitudes no exactas', () => {
    for (const r of [A, '3456789012', Number(T), ` ${T}`, `${T} `, '123-456-7890', null, undefined, [T], { id: T }]) expect(trialTarget(cfg(), r)).toBeNull();
  });
  it('rechaza IDs duplicados, ceros e inválidos', () => {
    const bad = ['0000000000', '123456789', '12345678901', '123 4567890', '123-456-78', '１２３４５６７８９０', '١٢٣٤٥٦٧٨٩٠', '123456789\n', ''];
    expect(trialTarget({ trial: T, analysis: T }, T)).toBeNull();
    for (const id of bad) { expect(trialTarget({ trial: id, analysis: A }, id)).toBeNull(); expect(trialTarget({ trial: T, analysis: id }, T)).toBeNull(); }
  });
  it('rechaza estructuras no planas, heredadas, extra o con getters sin leerlos', () => {
    const get = vi.fn(() => T), getter = Object.defineProperty({ analysis: A }, 'trial', { get, enumerable: true });
    expect(trialTarget(getter, T)).toBeNull();
    expect(get).not.toHaveBeenCalled();
    for (const c of [Object.create(cfg()), cfg({ extra: 1 }), Object.assign(cfg(), { [Symbol('x')]: 1 }), [T, A], new (class { trial = T; analysis = A })(), { trial: T }, null, undefined, T])
      expect(trialTarget(c, T)).toBeNull();
  });
  it('no lanza con proxies hostiles', () => {
    expect(() => trialTarget(thrower, T)).not.toThrow();
    expect(trialTarget(thrower, T)).toBeNull();
  });
});
