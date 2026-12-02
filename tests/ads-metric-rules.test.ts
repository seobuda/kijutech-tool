// Rediseño Ads (E2, 2 dic 2026): reglas puras de presentación de cifras. El color dice si es bueno o malo, no si sube.
import { describe, expect, it } from 'vitest';
import { delta, deltaText, formatMetric, qsTone, targetTone, toCsv } from '@/lib/ads/metric-rules';

describe('Ads · presentación de cifras', () => {
  it('la variación se colorea por si es buena, no por si sube', () => {
    expect(delta(120, 100, true)).toMatchObject({ pct: 20, tone: 'good', arrow: 'up' });
    expect(delta(12, 10, false)).toMatchObject({ pct: 20, tone: 'bad', arrow: 'up' }); // CPL que sube = malo
    expect(delta(8, 10, false)).toMatchObject({ pct: -20, tone: 'good', arrow: 'down' });
    expect(delta(150, 100, null)).toMatchObject({ tone: 'neutral' }); // gasto: ni bueno ni malo
    expect(delta(100, 100, true)).toMatchObject({ pct: 0, arrow: 'flat', tone: 'neutral' });
  });
  it('sin comparación honesta: sin dato, base 0 o base demasiado pequeña', () => {
    expect(delta(null, 100, true)).toBeNull();
    expect(delta(5, 0, true)).toBeNull();
    expect(delta(20, 12, true, 30)).toBeNull();
    expect(delta(1.23, 1.2, true)?.pct).toBe(2.5); // con decimales por debajo del 10 %
  });
  it('texto de la variación con signo menos tipográfico', () => {
    expect(deltaText({ pct: 12, tone: 'good', arrow: 'up' })).toBe('+12 %');
    expect(deltaText({ pct: -3.5, tone: 'bad', arrow: 'down' })).toBe('−3,5 %');
  });
  it('color frente al objetivo (máximo y mínimo) y por nivel de calidad', () => {
    expect(targetTone(9, 12, 'max')).toBe('good');
    expect(targetTone(13, 12, 'max')).toBe('warn'); // hasta un 15 % por encima
    expect(targetTone(15, 12, 'max')).toBe('bad');
    expect(targetTone(0.52, 0.6, 'min')).toBe('warn'); // hasta un 15 % por debajo
    expect(targetTone(0.5, 0.6, 'min')).toBe('bad');
    expect(targetTone(9, null, 'max')).toBe('none');
    expect([qsTone(8), qsTone(5), qsTone(2), qsTone(null)]).toEqual(['good', 'warn', 'bad', 'none']);
  });
  it('formato: sin dato es «—», nunca 0', () => {
    expect(formatMetric('money', null)).toBe('—');
    expect(formatMetric('int', 0)).toBe('0');
    expect(formatMetric('ratio', 0.348)).toBe('35 %');
    expect(formatMetric('ratio', 0.048)).toBe('4,8 %');
    expect(formatMetric('qs', 6.666)).toBe('6,7');
  });
  it('CSV en español: punto y coma, coma decimal, comillas cuando hace falta', () => {
    const csv = toCsv(['Palabra', 'CPL'], [['pilates; madrid', 9.5], ['x', null]]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('"pilates; madrid";9,5');
    expect(csv).toContain('x;');
  });
});
