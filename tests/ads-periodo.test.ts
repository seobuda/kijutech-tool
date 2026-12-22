// Módulo Google Ads · selector de fechas común (4 dic 2026): el periodo de la URL (lib/ads/periodo.ts y `parsePeriod` de
// lib/ads/datos.ts) y que las pantallas con cifras de un periodo usan el mismo selector. Puro: sin base de datos.
import { destinationHref, navigationContext } from '@/app/(dashboard)/dashboard/ads/_navigation/destinations';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { monthRange, parsePeriod } from '@/lib/ads/datos';
import { hasPeriod, PERIOD_OPTIONS, periodName, periodParams, periodPhrase, periodQuery, withPeriod } from '@/lib/ads/periodo';
import { panelWords } from '@/lib/ads/resumen-panel-rules';

const TODAY = '2026-12-04';

describe('Ads · selector de fechas · periodo de la URL', () => {
  it('«este mes» va del día 1 a ayer y «mes pasado» es el mes natural entero', () => {
    expect(monthRange('mes', TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-03' });
    expect(monthRange('mes_pasado', TODAY)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    // El día 1 «este mes» solo tiene hoy (en curso); en enero, el mes pasado es diciembre del año anterior.
    expect(monthRange('mes', '2026-12-01')).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    expect(monthRange('mes_pasado', '2027-01-15')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('mes_pasado', '2028-03-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('parsePeriod entiende los meses y compara con la misma duración justo antes', () => {
    expect(parsePeriod({ p: 'mes' }, TODAY)).toMatchObject({ key: 'mes', preset: null, from: '2026-12-01', to: '2026-12-03', days: 3, prevFrom: '2026-11-28', prevTo: '2026-11-30', compare: true });
    expect(parsePeriod({ p: 'mes_pasado', comparar: '0' }, TODAY)).toMatchObject({ key: 'mes_pasado', from: '2026-11-01', to: '2026-11-30', days: 30, prevFrom: '2026-10-02', prevTo: '2026-10-31', compare: false });
    // Un formulario que reenvía las mismas fechas no lo convierte en fechas fijas; con otras fechas, mandan las fechas.
    expect(parsePeriod({ p: 'mes_pasado', desde: '2026-11-01', hasta: '2026-11-30' }, TODAY).key).toBe('mes_pasado');
    expect(parsePeriod({ p: 'mes_pasado', desde: '2026-11-10', hasta: '2026-11-20' }, TODAY)).toMatchObject({ key: 'custom', days: 11 });
    // Lo de siempre lleva ahora su clave.
    expect(parsePeriod({ p: '30' }, TODAY)).toMatchObject({ key: '30', preset: 30, from: '2026-11-04', to: '2026-12-03' });
    expect(parsePeriod({ desde: '2026-11-10', hasta: '2026-11-20' }, TODAY)).toMatchObject({ key: 'custom', preset: null });
  });

  it('periodQuery limpia lo que llega de la URL y pone el periodo de partida de la pantalla', () => {
    expect(periodQuery(undefined)).toEqual({ p: '30' });
    expect(periodQuery({}, 14)).toEqual({ p: '14' });
    expect(periodQuery({ p: '45' })).toEqual({ p: '30' });
    expect(periodQuery({ p: 'mes' })).toEqual({ p: 'mes' });
    expect(periodQuery({ p: ['7', '90'] })).toEqual({ p: '7' });
    expect(periodQuery({ desde: '2026-11-01', hasta: '2026-11-15', comparar: '0' })).toEqual({ desde: '2026-11-01', hasta: '2026-11-15', comparar: '0' });
    // Fechas que no existen no pasan (un 31 de febrero haría fallar la consulta).
    expect(periodQuery({ desde: '2026-02-31', hasta: 'basura' })).toEqual({ p: '30' });
    expect(periodQuery({ desde: "2026-11-01'; drop table x;--" })).toEqual({ p: '30' });
    expect(hasPeriod({})).toBe(false);
    expect(hasPeriod({ p: '45' })).toBe(false);
    expect(hasPeriod({ p: '90' })).toBe(true);
    expect(hasPeriod({ hasta: '2026-11-15' })).toBe(true);
  });

  it('periodParams y withPeriod llevan el periodo de una pantalla a otra sin perder lo demás', () => {
    expect(periodParams(parsePeriod({ p: '7' }, TODAY))).toEqual({ p: '7' });
    expect(periodParams(parsePeriod({ p: 'mes_pasado', comparar: '0' }, TODAY))).toEqual({ p: 'mes_pasado', comparar: '0' });
    expect(periodParams(parsePeriod({ desde: '2026-11-10', hasta: '2026-11-20' }, TODAY))).toEqual({ desde: '2026-11-10', hasta: '2026-11-20' });
    expect(withPeriod('/x/rendimiento?nivel=palabras', { p: 'mes' })).toBe('/x/rendimiento?nivel=palabras&p=mes');
    expect(withPeriod('/x/porque?m=cpl&p=30', { desde: '2026-11-10', hasta: '2026-11-20' })).toBe('/x/porque?m=cpl&desde=2026-11-10&hasta=2026-11-20');
    expect(withPeriod('/x?vista=estado#hallazgos', { p: '90' })).toBe('/x?vista=estado&p=90#hallazgos');
    expect(withPeriod('/x/datos?p=7', null)).toBe('/x/datos?p=7');
  });

  it('los rótulos dicen el periodo con palabras', () => {
    expect(PERIOD_OPTIONS.map((o) => o.key)).toEqual(['7', '14', '30', '90', 'mes', 'mes_pasado']);
    expect(periodName(parsePeriod({ p: '30' }, TODAY))).toBe('Últimos 30 días');
    expect(periodName(parsePeriod({ p: 'mes_pasado' }, TODAY))).toBe('Mes pasado');
    expect(periodPhrase(parsePeriod({ p: '7' }, TODAY))).toBe('los últimos 7 días');
    expect(periodPhrase(parsePeriod({ p: 'mes' }, TODAY))).toBe('este mes');
    // Las tarjetas del panel: sin periodo, los 30 días de siempre (los textos de antes no cambian).
    expect(panelWords(null)).toEqual({ last: 'los últimos 30 días', within: 'en 30 días', all: 'los 30 días' });
    expect(panelWords({ key: '7', from: '2026-11-27', to: '2026-12-03', days: 7, q: { p: '7' } })).toEqual({ last: 'los últimos 7 días', within: 'en 7 días', all: 'los 7 días' });
    expect(panelWords({ key: 'mes_pasado', from: '2026-11-01', to: '2026-11-30', days: 30, q: { p: 'mes_pasado' } }).last).toBe('el mes pasado');
    expect(panelWords({ key: 'custom', from: '2026-11-10', to: '2026-11-20', days: 11, q: {} }).last).toBe('el periodo del 10 nov al 20 nov');
  });
});

describe('Ads · selector de fechas · las pantallas usan el mismo', () => {
  const read = (...p: string[]) => readFileSync(join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', ...p), 'utf8');

  it('Resumen, Rendimiento, Datos y «¿por qué?» pintan el selector común y leen el periodo de la URL', () => {
    for (const file of [
      ['cuentas', '[accountId]', 'resumen-top.tsx'],
      ['cuentas', '[accountId]', 'rendimiento', 'page.tsx'],
      ['cuentas', '[accountId]', 'datos', 'page.tsx'],
      ['cuentas', '[accountId]', 'porque', 'page.tsx']
    ]) {
      expect(read(...file), file.join('/')).toContain('<PeriodPicker');
    }
    for (const file of [
      ['cuentas', '[accountId]', 'page.tsx'],
      ['cuentas', '[accountId]', 'rendimiento', 'page.tsx'],
      ['cuentas', '[accountId]', 'porque', 'page.tsx']
    ]) {
      expect(read(...file), file.join('/')).toContain('periodQuery(sp, 30)');
    }
  });

  it('el selector solo cambia la URL (ni acciones de servidor ni almacenamiento) y el menú de la cuenta lleva el periodo', () => {
    const picker = read('_ui', 'period-picker.tsx');
    expect(picker.startsWith("'use client';")).toBe(true);
    expect(picker).not.toMatch(/localStorage|sessionStorage|'use server'|fetch\(/);
    expect(picker).toContain('PERIOD_OPTIONS.map');
    expect(picker).toContain('type="date"');
    const context = navigationContext('?p=7&comparar=0');
    for (const id of ['resumen', 'campanas', 'porque'] as const) expect(destinationHref({ scope: 'account', id, accountId: 'a1' }, context), id).toContain('p=7');
    expect(destinationHref({ scope: 'account', id: 'objetivo', accountId: 'a1' }, context)).not.toContain('p=7');
  });
});
