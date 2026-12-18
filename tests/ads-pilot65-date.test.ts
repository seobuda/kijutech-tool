import { describe, expect, it } from 'vitest';
import { trialDate } from '@/lib/ads/execution/trial-date';

const T = '2026-12-18';
describe('trialDate', () => {
  it('acepta fechas reales no futuras desde 2000, incluido bisiesto', () => {
    for (const d of ['2026-12-18', '2024-02-29', '2000-01-01', '2000-02-29']) expect(trialDate(d, T)).toBe(d);
  });
  it('rechaza futuras, anteriores a 2000, inexistentes y adversas', () => {
    for (const d of ['2026-12-19', '1999-12-31', '2023-02-29', '1900-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-1-01', ' 2026-01-01', '2026-01-01 ', '2026-01-01T00:00', '２０２６-01-01', '', 20260101, null, undefined, new Date(T), ['2026-01-01'], { d: T }])
      expect(trialDate(d, T)).toBeNull();
  });
  it('rechaza si today es inválido', () => { for (const t of ['2026-02-30', '', '2026/12/18', 'hoy', ' 2026-12-18']) expect(trialDate('2026-01-01', t)).toBeNull(); });
});
