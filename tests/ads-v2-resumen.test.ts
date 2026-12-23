// Ads v2 · Resumen de cuenta: palabras por tipo de cuenta, veredicto, factores y origen (lib/ads/cuenta-v2.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cambioTexto, factores, lectura, palabras, ritmoResultados, tramos, veredicto } from '@/lib/ads/cuenta-v2';
import { whyExplain, type WhyTotals } from '@/lib/ads/why-rules';

const t = (impressions: number, clicks: number, conversions: number, cost = 3000): WhyTotals => ({ impressions, clicks, conversions, cost, share: null });
const ver = (antes: WhyTotals, ahora: WhyTotals) => whyExplain('conversiones', antes, ahora, [], { currency: 'EUR', periodLabel: 'x' });

describe('Ads v2 · Resumen · palabras (R9)', () => {
  it('una tienda vende, una cuenta de contactos tiene leads y sin tipo no se dice ninguna de las dos', () => {
    expect(palabras('tienda').coste).toBe('Coste por venta');
    expect(palabras('contactos').coste).toBe('Coste por lead');
    for (const tipo of [null, undefined]) expect(JSON.stringify(palabras(tipo))).not.toMatch(/lead|venta/i);
  });
});

describe('Ads v2 · Resumen · veredicto', () => {
  const camp = [{ id: 'a', nombre: 'Uno', antes: 32, ahora: 31 }, { id: 'b', nombre: 'Dos', antes: 40, ahora: 27 }];
  it('dice cuánto cambia, qué aguanta y dónde está la bajada', () => {
    expect(veredicto(72, 58, camp, 'tienda')).toBe('Vende un 19 % menos que en el periodo anterior: de 72 a 58 ventas. «Uno» aguanta (32 → 31). La bajada está en «Dos» (40 → 27).');
    expect(veredicto(72, 58, camp, 'contactos')).toContain('Consigue un 19 % menos de leads');
    expect(veredicto(72, 58, camp, null)).not.toMatch(/lead|venta|vende/i);
  });
  it('con pocas unidades no da porcentajes, y sin datos no inventa', () => {
    expect(veredicto(4, 2, [], 'contactos')).toBe('Consigue menos leads que en el periodo anterior: de 4 a 2 leads.');
    expect(veredicto(null, 5, [], 'contactos')).toContain('No hay periodo anterior');
    expect(veredicto(4, null, [], 'contactos')).toBeNull();
  });
  it('no señala una campaña si el cambio está repartido', () => {
    const muchas = ['a', 'b', 'c', 'd'].map((id) => ({ id, nombre: id, antes: 20, ahora: 15 }));
    expect(veredicto(80, 60, muchas, 'tienda')).toContain('repartido');
  });
  it('un 0 de verdad es un 0, y nunca divide por cero', () => {
    expect(veredicto(0, 3, [], 'tienda')).toBe('Vende más que en el periodo anterior: de 0 a 3 ventas.');
    expect(cambioTexto(0, 3)).toBe('▲ antes 0');
    expect(cambioTexto(null, 3)).toBe('sin datos de antes');
  });
});

describe('Ads v2 · Resumen · factores y lectura (R1)', () => {
  it('marca lo que más pesa y la lectura nunca pasa de «probable»', () => {
    const v = ver(t(100_000, 5900, 150), t(101_000, 5900, 80));
    const f = factores(v.chain, palabras('tienda'), 'EUR');
    expect(f.filter((x) => x.masPesa).map((x) => x.clave)).toEqual(['cr']);
    expect(f.find((x) => x.clave === 'cr')?.etiqueta).toBe('De cada 100 clics, compran');
    expect(lectura(v, palabras('tienda'))).toEqual({ texto: 'Lo que más pesa: de cada 100 clics salen menos ventas.', confianza: 'probable' });
  });
  it('una tasa que cambia nunca dice «igual que antes» (producción, 24 dic: de 6,4 a 3,8)', () => {
    const f = factores(ver(t(100_000, 6300, 403), t(100_000, 5800, 220)).chain, palabras(null), 'EUR');
    expect(f.find((x) => x.clave === 'cr')?.nota).toBe('▼ antes 6,4 · lo que más pesa');
    expect(f.find((x) => x.clave === 'ctr')?.nota).toMatch(/^▼ antes 6,3/);
    expect(cambioTexto(0.02, 0.05, (v) => `${v} €`)).toBe('▲ 150 % · antes 0.02 €');
    expect(cambioTexto(30, 30)).toBe('igual que antes (30)');
  });
  it('si nada supera el ruido, lo dice', () => {
    expect(lectura(ver(t(1000, 50, 3), t(1010, 51, 2)), palabras('contactos')).confianza).toBe('por_comprobar');
  });
});

describe('Ads v2 · Resumen · origen y mes', () => {
  it('sin marca conocida Búsqueda va en un solo tramo y los tramos vacíos no salen', () => {
    expect(tramos({ busqueda: 43.7, marca: null, pmax: 0, otras: 0 }).map((x) => x.clave)).toEqual(['busqueda']);
    expect(tramos({ busqueda: 43.7, marca: 10.9, pmax: 31.9, otras: 0 }).map((x) => x.clave)).toEqual(['sin_marca', 'marca', 'pmax']);
    expect(tramos({ busqueda: 5, marca: 9, pmax: 0, otras: 0 })).toEqual([{ clave: 'marca', etiqueta: 'Marca', valor: 5 }]);
  });
  it('el ritmo del mes no se da con menos de 7 días', () => {
    expect(ritmoResultados({ resultados: 5, diasMaduros: 6, diasMes: 30, hasta: '2026-12-06' })).toBeNull();
    expect(ritmoResultados({ resultados: 29, diasMaduros: 18, diasMes: 31, hasta: '2026-12-18' })).toBeCloseTo(49.9, 1);
  });
});

describe('Ads v2 · Resumen · la página', () => {
  const src = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'page.tsx'), 'utf8');
  it('comprueba el permiso antes de leer nada y las tareas salen del tablero único', () => {
    const cuerpo = src.slice(src.indexOf('export default'));
    expect(cuerpo.indexOf("requirePagePermission('view')")).toBeLessThan(cuerpo.indexOf('accountDetail('));
    expect(src).toContain('cargaTablero(user.tenantId)');
    expect(src).toContain('resolveLegacy(');
  });
});
