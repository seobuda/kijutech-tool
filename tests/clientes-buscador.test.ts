// Buscador de Clientes (16 dic 2026): ?q= filtra al entrar y al volver atrás o adelante, sin tildes ni espacios de más,
// y cambiar la búsqueda no toca los demás parámetros de la dirección. Pruebas puras (sin base de datos ni navegador).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanQuery, matchesSearch, MAX_QUERY, normalizeSearch, searchHref } from '@/lib/core/client-search';

describe('normalizeSearch', () => {
  it('quita tildes, mayúsculas y espacios repetidos', () => {
    expect(normalizeSearch('  Café   SITGES ')).toBe('cafe sitges');
    expect(normalizeSearch('Peluquería Núñez')).toBe('peluqueria nunez');
  });
});

describe('matchesSearch', () => {
  const names = ['Café Sitges', 'cafesitges.com'];
  it('sin tildes ni mayúsculas', () => expect(matchesSearch('cafe', names)).toBe(true));
  it('con tilde aunque el nombre no la lleve', () => expect(matchesSearch('Flíppo', ['Flippo'])).toBe(true));
  it('espacios de más y varias palabras (todas)', () => {
    expect(matchesSearch('  café    sitges ', names)).toBe(true);
    expect(matchesSearch('café madrid', names)).toBe(false);
  });
  it('busca también en los alias', () => expect(matchesSearch('cafesitges', ['Otro nombre', 'cafesitges.com'])).toBe(true));
  it('búsqueda vacía o solo espacios = todo', () => {
    expect(matchesSearch('', names)).toBe(true);
    expect(matchesSearch('   ', names)).toBe(true);
  });
  it('sin resultados', () => expect(matchesSearch('zzz', names)).toBe(false));
  it('alias nulos no rompen', () => expect(matchesSearch('x', [null, undefined])).toBe(false));
});

describe('cleanQuery', () => {
  it('colapsa espacios y quita los de los extremos, conserva tildes', () => expect(cleanQuery('  Café   Sitges ')).toBe('Café Sitges'));
  it('nulo → vacío', () => expect(cleanQuery(null)).toBe(''));
  it('recorta lo que entra por la dirección y quita caracteres de control', () => {
    expect(cleanQuery('a'.repeat(500))).toHaveLength(MAX_QUERY);
    expect(cleanQuery('a\u0000b\nc')).toBe('a b c');
  });
});

describe('searchHref: solo cambia ?q=', () => {
  it('añade la búsqueda conservando los demás parámetros y el ancla', () => {
    expect(searchHref('/dashboard/clientes', '?nuevo=1&x=2', 'Café Sitges', '#lista')).toBe('/dashboard/clientes?nuevo=1&x=2&q=Caf%C3%A9+Sitges#lista');
  });
  it('reemplaza una búsqueda anterior', () => expect(searchHref('/dashboard/clientes', 'q=old&nuevo=1', 'nueva')).toBe('/dashboard/clientes?q=nueva&nuevo=1'));
  it('limpiar quita q y deja lo demás', () => {
    expect(searchHref('/dashboard/clientes', '?q=abc&nuevo=1', '')).toBe('/dashboard/clientes?nuevo=1');
    expect(searchHref('/dashboard/clientes', '?q=abc', '   ')).toBe('/dashboard/clientes');
  });
  it('caracteres especiales van codificados', () => {
    const href = searchHref('/dashboard/clientes', '', 'a&b=c#d');
    expect(new URLSearchParams(href.split('?')[1]).get('q')).toBe('a&b=c#d');
  });
});

describe('la lista de Clientes usa el buscador de la dirección', () => {
  const src = readFileSync('app/(dashboard)/dashboard/clientes/clientes-view.tsx', 'utf8');
  it('lee ?q= y la escribe sin pedir la página al servidor', () => {
    expect(src).toMatch(/useSearchParams\(\)/);
    expect(src).toMatch(/searchParams\.get\('q'\)/);
    expect(src).toMatch(/window\.history\.replaceState\(null,/);
    // window.history.state lleva el __NA interno de Next: pasarlo impide que Next sincronice useSearchParams.
    expect(src).not.toMatch(/replaceState\(window\.history\.state/);
    expect(src).not.toMatch(/router\.(replace|push)\(`?\/dashboard\/clientes\?q/);
  });
  it('filtra con la regla sin tildes y ofrece limpiar', () => {
    expect(src).toMatch(/matchesSearch\(q,/);
    expect(src).toMatch(/Limpiar la búsqueda/);
  });
});
