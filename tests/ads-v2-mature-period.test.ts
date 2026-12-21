// Módulo Google Ads v2 · D2 / R2 fase 1: `maturePeriod` (lib/ads/periodo.ts). Regla común: todas las pantallas excluyen hoy
// y los 2 últimos días cerrados (aún reciben leads). Es la base para migrar las pantallas en la fase siguiente; aquí solo se
// prueba el cálculo. Puro: sin red, sin base de datos y sin el reloj del sistema (el día local lo inyecta el que llama).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Period } from '@/lib/ads/datos';
import { IMMATURE_DAYS, maturePeriod } from '@/lib/ads/periodo';

const ANEXO_TODAY = '2026-12-21';

const span = (p: Period | null) => (p ? { from: p.from, to: p.to, days: p.days, prevFrom: p.prevFrom, prevTo: p.prevTo } : null);

afterEach(() => {
  vi.useRealTimers();
});

describe('Ads v2 · maturePeriod · anexo A', () => {
  it('hoy 21 dic, p=30: cuenta del 19 nov al 18 dic frente al 20 oct → 18 nov (sin hoy ni el 19 y 20)', () => {
    const m = maturePeriod({ p: '30' }, ANEXO_TODAY);
    expect(m.status).toBe('ready');
    expect(m.latestMatureDay).toBe('2026-12-18');
    expect(m.immatureDays).toBe(IMMATURE_DAYS);
    expect(IMMATURE_DAYS).toBe(2);
    expect(span(m.effective)).toEqual({ from: '2026-11-19', to: '2026-12-18', days: 30, prevFrom: '2026-10-20', prevTo: '2026-11-18' });
    expect(span(m.requested)).toEqual({ from: '2026-11-21', to: '2026-12-20', days: 30, prevFrom: '2026-10-22', prevTo: '2026-11-20' });
    expect(m.query).toEqual({ p: '30' });
    expect(m).toMatchObject({ rolling: true, trimmed: false, excluded: { from: '2026-12-19', to: '2026-12-20' }, readyOn: null });
    expect(m.effective).toMatchObject({ key: '30', preset: 30, compare: true, notice: null });
  });
});

describe('Ads v2 · maturePeriod · últimos N días mantienen N días desplazados', () => {
  it.each([
    ['7', { from: '2026-12-12', to: '2026-12-18', days: 7, prevFrom: '2026-12-05', prevTo: '2026-12-11' }, '2026-12-14'],
    ['14', { from: '2026-12-05', to: '2026-12-18', days: 14, prevFrom: '2026-11-21', prevTo: '2026-12-04' }, '2026-12-07'],
    ['90', { from: '2026-09-20', to: '2026-12-18', days: 90, prevFrom: '2026-06-22', prevTo: '2026-09-19' }, '2026-09-22']
  ])('p=%s', (p, effective, requestedFrom) => {
    const m = maturePeriod({ p }, ANEXO_TODAY);
    expect(span(m.effective)).toEqual(effective);
    expect(m.requested).toMatchObject({ from: requestedFrom, to: '2026-12-20', key: p });
    expect(m).toMatchObject({ status: 'ready', rolling: true, trimmed: false, query: { p }, excluded: { from: '2026-12-19', to: '2026-12-20' } });
  });

  it('cambio de año y año bisiesto', () => {
    expect(span(maturePeriod({ p: '14' }, '2027-01-05').effective)).toEqual({ from: '2026-12-20', to: '2027-01-02', days: 14, prevFrom: '2026-12-06', prevTo: '2026-12-19' });
    expect(span(maturePeriod({ p: '7' }, '2028-03-04').effective)).toEqual({ from: '2028-02-24', to: '2028-03-01', days: 7, prevFrom: '2028-02-17', prevTo: '2028-02-23' });
  });

  it('comparar=0 se respeta en lo pedido, en lo efectivo y en la URL', () => {
    const m = maturePeriod({ p: '30', comparar: '0' }, ANEXO_TODAY);
    expect(m.requested.compare).toBe(false);
    expect(m.effective?.compare).toBe(false);
    expect(m.query).toEqual({ p: '30', comparar: '0' });
  });

  it.each([
    ['sin nada y sin defaultDays → 30', undefined, undefined, '30', '2026-11-19'],
    ['null con defaultDays 14 (Datos)', null, 14, '14', '2026-12-05'],
    ['defaultDays inválido → 30', {}, 45, '30', '2026-11-19'],
    ['p inválido → periodo de partida', { p: '45' }, 14, '14', '2026-12-05'],
    ['fecha que no existe → periodo de partida', { desde: '2026-02-31' }, undefined, '30', '2026-11-19']
  ])('periodo de partida: %s', (_name, q, defaultDays, key, from) => {
    const m = defaultDays === undefined ? maturePeriod(q, ANEXO_TODAY) : maturePeriod(q, ANEXO_TODAY, defaultDays);
    expect(m.requested.key).toBe(key);
    expect(m.effective).toMatchObject({ key, from, to: '2026-12-18' });
    expect(m.query).toEqual({ p: key });
  });

  it('parámetros repetidos: se toma el primero', () => {
    expect(maturePeriod({ p: ['7', '90'] }, ANEXO_TODAY).effective).toMatchObject({ key: '7', from: '2026-12-12', to: '2026-12-18' });
    const m = maturePeriod({ desde: ['2026-10-01', 'x'], hasta: ['2026-10-31', '2026-12-20'] }, ANEXO_TODAY);
    expect(m.query).toEqual({ desde: '2026-10-01', hasta: '2026-10-31' });
    expect(m.effective).toMatchObject({ key: 'custom', from: '2026-10-01', to: '2026-10-31', days: 31 });
  });
});

describe('Ads v2 · maturePeriod · meses naturales', () => {
  it('este mes, día 21: del 1 al 18 dic, comparado con los 18 días justo antes', () => {
    const m = maturePeriod({ p: 'mes' }, ANEXO_TODAY);
    expect(span(m.requested)).toMatchObject({ from: '2026-12-01', to: '2026-12-20' });
    expect(span(m.effective)).toEqual({ from: '2026-12-01', to: '2026-12-18', days: 18, prevFrom: '2026-11-13', prevTo: '2026-11-30' });
    expect(m).toMatchObject({ status: 'ready', rolling: false, trimmed: true, query: { p: 'mes' }, excluded: { from: '2026-12-19', to: '2026-12-20' } });
  });

  it.each([
    ['2026-12-01', '2026-12-01'],
    ['2026-12-02', '2026-12-01'],
    ['2026-12-03', '2026-12-02']
  ])('este mes, hoy %s: aún ningún día maduro (pendiente, sin fechas inventadas ni cero)', (today, requestedTo) => {
    const m = maturePeriod({ p: 'mes' }, today);
    expect(m.status).toBe('pending');
    expect(m.effective).toBeNull();
    expect(m.readyOn).toBe('2026-12-04');
    expect(m.requested).toMatchObject({ from: '2026-12-01', to: requestedTo });
    expect(m.excluded).toEqual({ from: '2026-12-01', to: requestedTo });
    expect(m.query).toEqual({ p: 'mes' });
  });

  it('este mes, día 4: el primer día ya cuenta', () => {
    const m = maturePeriod({ p: 'mes' }, '2026-12-04');
    expect(span(m.effective)).toEqual({ from: '2026-12-01', to: '2026-12-01', days: 1, prevFrom: '2026-11-30', prevTo: '2026-11-30' });
    expect(m).toMatchObject({ status: 'ready', trimmed: true, readyOn: null, excluded: { from: '2026-12-02', to: '2026-12-03' } });
  });

  it.each([
    ['2027-01-01', { from: '2026-12-01', to: '2026-12-29', days: 29, prevFrom: '2026-11-02', prevTo: '2026-11-30' }, true, { from: '2026-12-30', to: '2026-12-31' }],
    ['2027-01-02', { from: '2026-12-01', to: '2026-12-30', days: 30, prevFrom: '2026-11-01', prevTo: '2026-11-30' }, true, { from: '2026-12-31', to: '2026-12-31' }],
    ['2027-01-03', { from: '2026-12-01', to: '2026-12-31', days: 31, prevFrom: '2026-10-31', prevTo: '2026-11-30' }, false, null]
  ])('mes pasado, hoy %s (cambio de año): recortado los primeros días y entero después', (today, effective, trimmed, excluded) => {
    const m = maturePeriod({ p: 'mes_pasado' }, today);
    expect(span(m.effective)).toEqual(effective);
    expect(m).toMatchObject({ status: 'ready', trimmed, excluded, query: { p: 'mes_pasado' } });
    expect(m.requested).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('mes pasado ya maduro: entero, sin quitar sus últimos 2 días', () => {
    const m = maturePeriod({ p: 'mes_pasado' }, ANEXO_TODAY);
    expect(m.effective).toEqual(m.requested);
    expect(span(m.effective)).toEqual({ from: '2026-11-01', to: '2026-11-30', days: 30, prevFrom: '2026-10-02', prevTo: '2026-10-31' });
    expect(m).toMatchObject({ trimmed: false, excluded: null });
  });

  it('bisiesto 2028: febrero tiene 29 días y el 2 de marzo aún falta el 29', () => {
    const m = maturePeriod({ p: 'mes_pasado' }, '2028-03-02');
    expect(m.requested).toMatchObject({ from: '2028-02-01', to: '2028-02-29', days: 29 });
    expect(span(m.effective)).toEqual({ from: '2028-02-01', to: '2028-02-28', days: 28, prevFrom: '2028-01-04', prevTo: '2028-01-31' });
    expect(m.excluded).toEqual({ from: '2028-02-29', to: '2028-02-29' });
    expect(span(maturePeriod({ p: 'mes_pasado' }, '2028-03-03').effective)).toMatchObject({ to: '2028-02-29', days: 29 });
  });
});

describe('Ads v2 · maturePeriod · fechas a mano', () => {
  it('antiguas y completas: no se tocan (no se quitan sus 2 últimos días)', () => {
    const m = maturePeriod({ desde: '2026-10-01', hasta: '2026-10-31' }, ANEXO_TODAY);
    expect(m.effective).toEqual(m.requested);
    expect(span(m.effective)).toEqual({ from: '2026-10-01', to: '2026-10-31', days: 31, prevFrom: '2026-08-31', prevTo: '2026-09-30' });
    expect(m).toMatchObject({ status: 'ready', trimmed: false, rolling: false, excluded: null, readyOn: null });
  });

  it('hasta hoy: se conserva el inicio y se recorta el final; la URL sigue siendo la pedida', () => {
    const m = maturePeriod({ desde: '2026-12-10', hasta: '2026-12-21' }, ANEXO_TODAY);
    expect(span(m.effective)).toEqual({ from: '2026-12-10', to: '2026-12-18', days: 9, prevFrom: '2026-12-01', prevTo: '2026-12-09' });
    expect(m).toMatchObject({ trimmed: true, excluded: { from: '2026-12-19', to: '2026-12-21' } });
    expect(m.query).toEqual({ desde: '2026-12-10', hasta: '2026-12-21' });
    expect(m.query.hasta).not.toBe(m.effective?.to);
  });

  it('solo días recientes: pendiente, sin periodo inventado', () => {
    const m = maturePeriod({ desde: '2026-12-19', hasta: '2026-12-20', comparar: '0' }, ANEXO_TODAY);
    expect(m).toMatchObject({ status: 'pending', effective: null, readyOn: '2026-12-22', excluded: { from: '2026-12-19', to: '2026-12-20' } });
    expect(m.query).toEqual({ desde: '2026-12-19', hasta: '2026-12-20', comparar: '0' });
  });

  it('fechas al revés: se normalizan y el aviso de siempre se conserva', () => {
    const m = maturePeriod({ desde: '2026-11-30', hasta: '2026-11-01' }, ANEXO_TODAY);
    expect(span(m.effective)).toEqual({ from: '2026-11-01', to: '2026-11-30', days: 30, prevFrom: '2026-10-02', prevTo: '2026-10-31' });
    expect(m.requested.notice).toBe('Las fechas estaban al revés: se han dado la vuelta.');
    expect(m.effective?.notice).toBe(m.requested.notice);
    expect(m.query).toEqual({ desde: '2026-11-01', hasta: '2026-11-30' });
  });

  it('más de 400 días: se acota a 400 con su aviso', () => {
    const m = maturePeriod({ desde: '2025-01-01', hasta: '2026-12-10' }, ANEXO_TODAY);
    expect(span(m.effective)).toMatchObject({ from: '2025-11-06', to: '2026-12-10', days: 400 });
    expect(m.effective?.notice).toMatch(/400 días/);
    expect(m.query).toEqual({ desde: '2025-11-06', hasta: '2026-12-10' });
  });
});

describe('Ads v2 · maturePeriod · día local inyectado', () => {
  it.each(['2026-02-31', 'basura', '', '21/12/2026'])('today inválido (%j): RangeError', (today) => {
    expect(() => maturePeriod({ p: '30' }, today)).toThrow(RangeError);
  });

  it('el corte lo marca el día local que llega, no el reloj del sistema', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-06-15T12:00:00Z'));
    expect(maturePeriod({ p: '30' }, ANEXO_TODAY).latestMatureDay).toBe('2026-12-18');
    // En Madrid ya es 22 dic mientras en UTC aún es 21: el que llama decide y el corte se mueve con él.
    const nextDay = maturePeriod({ p: '30' }, '2026-12-22');
    expect(nextDay.latestMatureDay).toBe('2026-12-19');
    expect(span(nextDay.effective)).toMatchObject({ from: '2026-11-20', to: '2026-12-19', days: 30 });
  });
});
