// Product Architect · piloto (1 dic 2026): regla PA-PRES-01 «una vista, una pregunta» (docs/ads/PATRONES-UI-ADS.md §5).
//  - CA1: toda vista declara su pregunta; ninguna pantalla tiene más de 6 vistas; `parseVista` cae en la de por defecto.
//  - CA10: el estado va en la dirección (`hoyHref` conserva `mio` y `detalle`; `resumenHref`; anclas antiguas).
// Sin base de datos.
import { describe, expect, it } from 'vitest';
import { HOY_VISTAS, LEGACY_ANCHORS, PANTALLAS_CON_VISTAS, RESUMEN_VISTAS, hoyHref, parseVista, resumenHref, visibleVistas } from '@/lib/ads/vistas';

describe('Google Ads · vistas: cada una con su pregunta (CA1)', () => {
  it('toda vista declara una pregunta y ninguna pantalla pasa de 6 vistas', () => {
    for (const [name, list] of Object.entries(PANTALLAS_CON_VISTAS)) {
      expect(list.length, name).toBeGreaterThan(1);
      expect(list.length, name).toBeLessThanOrEqual(6);
      expect(new Set(list.map((v) => v.key)).size, `${name}: claves repetidas`).toBe(list.length);
      for (const v of list) {
        expect(v.question.trim().endsWith('?'), `${name}/${v.key}: la pregunta termina en «?»`).toBe(true);
        expect(v.label.length, `${name}/${v.key}`).toBeGreaterThan(2);
      }
      expect(list[0].adminOnly, `${name}: la vista por defecto no puede ser solo de administración`).toBeFalsy();
    }
  });

  it('parseVista cae en la vista por defecto ante un valor desconocido, vacío o repetido', () => {
    expect(parseVista(HOY_VISTAS, undefined)).toBe('hacer');
    expect(parseVista(HOY_VISTAS, '')).toBe('hacer');
    expect(parseVista(HOY_VISTAS, 'otra')).toBe('hacer');
    expect(parseVista(HOY_VISTAS, ['espera', 'actividad'])).toBe('espera');
    expect(parseVista(HOY_VISTAS, 'actividad')).toBe('actividad');
    expect(parseVista(RESUMEN_VISTAS, 'revision')).toBe('revision');
    expect(parseVista(RESUMEN_VISTAS, 'REVISION')).toBe('estado');
  });

  it('la vista técnica solo la ve administración: sin serlo, cae en la de por defecto', () => {
    expect(parseVista(HOY_VISTAS, 'tecnico')).toBe('hacer');
    expect(parseVista(HOY_VISTAS, 'tecnico', { isAdmin: false })).toBe('hacer');
    expect(parseVista(HOY_VISTAS, 'tecnico', { isAdmin: true })).toBe('tecnico');
    expect(visibleVistas(HOY_VISTAS, false).map((v) => v.key)).toEqual(['hacer', 'espera', 'actividad']);
    expect(visibleVistas(HOY_VISTAS, true).map((v) => v.key)).toEqual(['hacer', 'espera', 'actividad', 'tecnico']);
  });
});

describe('Google Ads · vistas: el estado va en la dirección (CA10)', () => {
  it('hoyHref: la vista por defecto no lleva «vista=» y se conservan «mio» y «detalle»', () => {
    expect(hoyHref('hacer')).toBe('/dashboard/ads');
    expect(hoyHref('hacer', { hash: 'tareas' })).toBe('/dashboard/ads#tareas');
    expect(hoyHref('espera')).toBe('/dashboard/ads?vista=espera');
    expect(hoyHref('actividad', { mio: true })).toBe('/dashboard/ads?vista=actividad&mio=1');
    expect(hoyHref('hacer', { mio: true, detalle: true })).toBe('/dashboard/ads?mio=1&detalle=1');
    expect(hoyHref('tecnico', { mio: false, detalle: true })).toBe('/dashboard/ads?vista=tecnico&detalle=1');
  });

  it('resumenHref: Estado sin parámetro, Revisión con él, y ancla al final', () => {
    const id = '00000000-0000-4000-8000-000000000000';
    expect(resumenHref(id, 'estado')).toBe(`/dashboard/ads/cuentas/${id}`);
    expect(resumenHref(id, 'estado', 'hallazgos')).toBe(`/dashboard/ads/cuentas/${id}#hallazgos`);
    expect(resumenHref(id, 'revision', 'dinero')).toBe(`/dashboard/ads/cuentas/${id}?vista=revision#dinero`);
  });

  it('las once anclas del índice antiguo tienen vista (ninguna se pierde)', () => {
    const antiguas = ['hallazgos', 'campanas', 'visibilidad', 'acuerdo', 'guion', 'dinero', 'margen', 'despues-del-clic', 'cierre', 'reglas', 'cambios'];
    expect(Object.keys(LEGACY_ANCHORS).sort()).toEqual([...antiguas].sort());
    const keys = new Set<string>(RESUMEN_VISTAS.map((v) => v.key));
    for (const v of Object.values(LEGACY_ANCHORS)) expect(keys.has(v)).toBe(true);
  });
});
