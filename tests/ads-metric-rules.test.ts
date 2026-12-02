// Rediseño Ads (E2 v2, 2 dic 2026): reglas puras de presentación de cifras (docs/ads/REDISENO-ADS.md §9).
//  - Solo los resultados se colorean; el diagnóstico va neutro.
//  - Ratios y cuotas se comparan en puntos; umbral de ruido «dentro de lo normal»; sin comparación con días incompletos.
import { describe, expect, it } from 'vitest';
import { delta, deltaText, formatMetric, METRICS, qsTone, targetTone } from '@/lib/ads/metric-rules';

describe('Ads · presentación de cifras', () => {
  it('solo se colorean los resultados; el color dice si es bueno, no si sube', () => {
    expect(delta(METRICS.conversions, 30, 20)).toMatchObject({ value: 50, unit: '%', tone: 'good', arrow: 'up', normal: false });
    expect(delta(METRICS.cpl, 13, 10, { base: 20 })).toMatchObject({ value: 30, tone: 'bad' }); // CPL que sube = malo
    expect(delta(METRICS.cpl, 7, 10, { base: 20 })).toMatchObject({ value: -30, tone: 'good' });
    expect(delta(METRICS.impressions, 2000, 1000)).toMatchObject({ value: 100, tone: 'neutral' }); // diagnóstico: neutro
    expect(delta(METRICS.cost, 300, 200)).toMatchObject({ tone: 'neutral' });
  });
  it('ratios y cuotas en puntos; por debajo del ruido, «dentro de lo normal»', () => {
    expect(delta(METRICS.convRate, 0.08, 0.05, { base: 300 })).toMatchObject({ value: 3, unit: 'p.', tone: 'good', normal: false });
    expect(delta(METRICS.convRate, 0.055, 0.05, { base: 300 })).toMatchObject({ value: 0.5, unit: 'p.', tone: 'neutral', normal: true });
    expect(delta(METRICS.impressionShare, 0.25, 0.2)).toMatchObject({ value: 5, unit: 'p.' });
    expect(delta(METRICS.conversions, 21, 20)).toMatchObject({ normal: true, tone: 'neutral' });
    expect(delta(METRICS.qs, 6.5, 6)).toMatchObject({ value: 0.5, unit: 'p.' });
  });
  it('sin comparación honesta: sin dato, base pequeña, días incompletos o cuota en el centinela de Google', () => {
    expect(delta(METRICS.conversions, null, 20)).toBeNull();
    expect(delta(METRICS.conversions, 8, 6)).toBeNull(); // base 6 < 10
    expect(delta(METRICS.cpl, 12, 10, { base: 4 })).toBeNull(); // CPL con solo 4 conversiones antes: ruido
    expect(delta(METRICS.cpl, 12, 10)).toBeNull(); // sin base, el CPL no se compara
    expect(delta(METRICS.conversions, 30, 20, { withheld: true })).toBeNull();
    expect(delta(METRICS.impressionShare, 0.0999, 0.3)).toBeNull(); // «menos del 10 %»: valor inexacto
  });
  it('texto de la variación con signo menos tipográfico y unidad', () => {
    expect(deltaText({ value: 12, unit: '%' })).toBe('+12 %');
    expect(deltaText({ value: -3.5, unit: '%' })).toBe('−3,5 %');
    expect(deltaText({ value: 5, unit: 'p.' })).toBe('+5 p.');
  });
  it('color frente al objetivo (máximo y mínimo) y por nivel de calidad', () => {
    expect(targetTone(9, 12, 'max')).toBe('good');
    expect(targetTone(13, 12, 'max')).toBe('warn'); // hasta un 15 % por encima
    expect(targetTone(15, 12, 'max')).toBe('bad');
    expect(targetTone(0.52, 0.6, 'min')).toBe('warn');
    expect(targetTone(0.5, 0.6, 'min')).toBe('bad');
    expect(targetTone(9, null, 'max')).toBe('none');
    expect([qsTone(8), qsTone(5), qsTone(2), qsTone(null)]).toEqual(['good', 'warn', 'bad', 'none']);
  });
  it('formato: sin dato es «—», nunca 0; cuotas con los centinelas de Google', () => {
    expect(formatMetric('money', null)).toBe('—');
    expect(formatMetric('int', 0)).toBe('0');
    expect(formatMetric('ratio', 0.348)).toBe('35 %');
    expect(formatMetric('ratio', 0.048)).toBe('4,8 %');
    expect(formatMetric('share', 0.0999)).toBe('menos del 10 %');
    expect(formatMetric('share', 0.9001)).toBe('más del 90 %');
    expect(formatMetric('qs', 6.666)).toBe('6,7');
  });
});
