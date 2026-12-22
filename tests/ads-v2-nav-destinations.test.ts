import { describe, expect, it } from 'vitest';
import {
  LEGACY_ROUTE_RULES, canActivateDestination, canonicalPath, destinationHref, navigationContext, resolveLegacy,
} from '../app/(dashboard)/dashboard/ads/_navigation/destinations';

const B = '/dashboard/ads';
const at = (path: string, search = '', hash = '') => resolveLegacy({ pathname: B + path, search, hash });
function mapped(path: string, search = '', hash = '') {
  const result = at(path, search, hash);
  if (result.status !== 'mapped') throw new Error(`Esperaba mapped: ${result.status}`);
  return result;
}

describe('destinos ADS v2', () => {
  it('codifica Unicode y lo recupera', () => {
    expect(canonicalPath({ scope: 'global', id: 'dia' })).toBe(B);
    expect(canonicalPath({ scope: 'account', id: 'mes', accountId: 'ñandú' })).toBe(`${B}/cuentas/%C3%B1and%C3%BA/mes`);
    expect(mapped('/cuentas/%C3%B1and%C3%BA/datos').target).toMatchObject({ accountId: 'ñandú' });
  });

  it.each(['', ' ', 'a b', '.', '..', 'a/b', 'a\\b', 'a?b', 'a#b'])('rechaza la cuenta «%s»', (accountId) => {
    expect(() => canonicalPath({ scope: 'account', id: 'resumen', accountId })).toThrow();
    expect(at(`/cuentas/${encodeURIComponent(accountId)}/datos`).status).toBe('unmatched');
  });

  it('conserva periodo, búsqueda original y hash', () => {
    const search = '?p=30&comparar=0&nivel=anuncios&x=1&x=2';
    const result = mapped('/cuentas/c1/rendimiento', search, '#tabla');
    expect(result).toMatchObject({ preservedSearch: search, hash: '#tabla', target: { id: 'campanas', accountId: 'c1' } });
    expect(destinationHref(result.target, result.context)).toBe(`${B}/cuentas/c1/campanas?p=30&comparar=0`);
  });

  it('conserva comparar=0 solo, sin añadir p', () => {
    const { target, context } = mapped('/cuentas/c1/datos', '?comparar=0');
    expect(context).toEqual({ requestedPeriod: { comparar: '0' } });
    expect(destinationHref(target, context)).toBe(`${B}/cuentas/c1/porque?comparar=0`);
  });

  it('descarta parámetros inválidos sin inventar otros', () => {
    expect(navigationContext('?p=30d&desde=ayer&comparar=1&mes=2026-13-01&mio=2')).toEqual({});
    for (const mes of ['2026-00-01', '2026-11-15', '2026-11', '2026-1', 'mes']) expect(navigationContext(`?mes=${mes}`)).toEqual({});
    const bad = { requestedPeriod: { p: '999' }, month: '2026-00' };
    expect(destinationHref({ scope: 'global', id: 'cuentas' }, bad)).toBe(`${B}/cuentas`);
    expect(destinationHref({ scope: 'account', id: 'mes', accountId: 'c1' }, bad)).toBe(`${B}/cuentas/c1/mes`);
  });

  it('limita mes y mio a sus destinos', () => {
    for (const month of ['2026-11-01']) {
      const context = navigationContext(`?mes=${month}&mio=1`);
      expect(context).toEqual({ month, mine: true });
      expect(destinationHref({ scope: 'global', id: 'dia' }, context)).toBe(`${B}?mio=1`);
      expect(destinationHref({ scope: 'account', id: 'informe', accountId: 'c1' }, context)).toBe(`${B}/cuentas/c1/informe?mes=${month}`);
      expect(destinationHref({ scope: 'global', id: 'cuentas' }, context)).toBe(`${B}/cuentas`);
    }
  });

  it.each([
    ['', '?vista=espera', 'dia'], ['', '?vista=actividad', 'cambios'], ['', '?vista=tecnico', 'equipo'],
    ['/cartera', '', 'cuentas'], ['/leads', '', 'medicion'], ['/cuentas/c1', '?vista=revision', 'revision'],
    ['/cuentas/c1/optimizacion', '?vista=periodo', 'porque'],
    ['/cuentas/c1/rendimiento', '?nivel=terminos', 'busquedas-cuenta'],
    ['/cuentas/c1/planificacion', '?vista=cliente', 'informe'],
    ['/cuentas/c1/mes', '?vista=informe', 'informe'], ['/cuentas/c1/acuerdo', '', 'objetivo'],
  ])('mapea %s%s a %s', (path, search, id) => {
    expect(mapped(path, search).target.id).toBe(id);
  });

  it.each([
    ['/leads/guia', '', ''], ['/aprendizaje', '', ''], ['/hallazgos', '', ''], ['/hallazgos/h1', '', ''],
    ['/cuentas/c1/optimizacion', '', ''],
    ['/cuentas/c1/planificacion', '', ''], ['/cuentas/c1/planificacion', '?vista=otra', ''],
    ['/cuentas/c1/planificacion', '?vista=cliente&ensayo=7', ''], ['/cuentas/c1/planificacion', '?vista=cliente', '#manual'],
  ])('pide adaptador para %s%s%s', (path, search, hash) => {
    expect(at(path, search, hash).status).toBe('needs-adapter');
  });

  it('no inventa una cuenta para hallazgos globales', () => {
    expect(at('/hallazgos/h1')).toMatchObject({ candidates: [{ scope: 'global', id: 'dia' }] });
  });

  it.each(['', '/cuentas', '/cuentas/c1', '/cuentas/c1/mes', '/cuentas/c1/porque', '/cuentas/c1/hallazgos/h1', '/ajustes', '/otra', '/cuentas/%E0/datos'])(
    'no mapea «%s»', (path) => expect(at(path).status).toBe('unmatched'),
  );

  it('exige la equivalencia completa', () => {
    const { requirements } = mapped('/cuentas/c1/datos');
    expect(canActivateDestination(requirements, new Set(['pantalla:porque']))).toBe(false);
    expect(canActivateDestination(requirements, new Set(requirements))).toBe(true);
    expect(canActivateDestination([], new Set())).toBe(false);
    for (const { outcome } of LEGACY_ROUTE_RULES) {
      if (outcome.kind === 'mapped') expect(outcome.requires.length).toBeGreaterThan(1);
    }
  });

  it.each(['margen', 'dinero', 'resultados', 'ajustes'])('conserva planificación %s hasta adaptar sus funciones', (vista) => {
    expect(at('/cuentas/12345678-1234-1234-1234-123456789abc/planificacion', `?vista=${vista}`).status).toBe('needs-adapter');
  });

  it.each(['resultado', 'practica', 'propuesta', 'operacion'])('no pierde el contexto operativo %s', (param) => {
    const search = `?vista=cliente&${param}=7&mes=2026-11-01`;
    expect(at('/cuentas/c1/planificacion', search, '#detalle')).toMatchObject({ status: 'needs-adapter', preservedSearch: search, hash: '#detalle' });
  });

  it('conserva el periodo personalizado y los 90 días pedidos', () => {
    const target = { scope: 'account', id: 'porque', accountId: '12345678-1234-1234-1234-123456789abc' } as const;
    for (const search of ['?p=90&comparar=0', '?desde=2026-11-01&hasta=2026-11-30&comparar=0']) {
      expect(destinationHref(target, navigationContext(search))).toBe(canonicalPath(target) + search);
    }
  });
});
