// R2 / D2 · rótulos del periodo de cifras maduras (lib/ads/period-labels.ts), con periodos reales de `maturePeriod`.
import { describe, expect, it } from 'vitest';
import { day, dayRange } from '@/lib/ads/format';
import { matureComparisonLabel, maturePeriodLabel } from '@/lib/ads/period-labels';
import { maturePeriod } from '@/lib/ads/periodo';

const TODAY = '2026-12-21';

describe('maturePeriodLabel y matureComparisonLabel', () => {
  it.each([
    ['7', '2026-12-05', '2026-12-11'],
    ['14', '2026-11-21', '2026-12-04'],
    ['30', '2026-10-20', '2026-11-18'],
    ['90', '2026-06-22', '2026-09-19']
  ])('últimos %s días: mantiene los N días hasta el último maduro y compara con los N anteriores', (p, prevFrom, prevTo) => {
    const m = maturePeriod({ p }, TODAY);
    expect(maturePeriodLabel(m)).toBe(`${p} días hasta el ${day('2026-12-18')}, sin los 2 últimos días`);
    expect(matureComparisonLabel(m)).toBe(`frente a ${dayRange(prevFrom, prevTo)}`);
  });

  it('fechas a mano recientes: rango recortado, con la regla y una comparación de la misma duración', () => {
    const m = maturePeriod({ desde: '2026-12-09', hasta: '2026-12-20' }, TODAY);
    expect(maturePeriodLabel(m)).toBe(`${dayRange('2026-12-09', '2026-12-18')}, sin los 2 últimos días`);
    expect(matureComparisonLabel(m)).toBe(`frente a ${dayRange('2026-11-29', '2026-12-08')}`);
  });

  it('fechas ya maduras: el rango entero, sin decir que se ha quitado algún día', () => {
    const m = maturePeriod({ desde: '2026-11-01', hasta: '2026-11-10' }, TODAY);
    expect(maturePeriodLabel(m)).toBe(`${dayRange('2026-11-01', '2026-11-10')}, cifras maduras`);
    expect(maturePeriodLabel(m)).not.toContain('últimos días');
    expect(matureComparisonLabel(m)).toBe(`frente a ${dayRange('2026-10-22', '2026-10-31')}`);
  });

  it('mes recién empezado: sin días maduros, sin fecha de corte ni comparación', () => {
    const m = maturePeriod({ p: 'mes' }, '2026-12-02');
    expect(m.status).toBe('pending');
    expect(maturePeriodLabel(m)).toBe('Sin días maduros');
    expect(matureComparisonLabel(m)).toBeNull();
  });

  it('comparar=0: no hay rótulo de comparación y el del periodo no cambia', () => {
    const m = maturePeriod({ p: '30', comparar: '0' }, TODAY);
    expect(matureComparisonLabel(m)).toBeNull();
    expect(maturePeriodLabel(m)).toBe(maturePeriodLabel(maturePeriod({ p: '30' }, TODAY)));
  });
});
