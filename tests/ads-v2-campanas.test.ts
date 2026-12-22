// Ads v2 · Por qué (barras y cambios) y Campañas («En una frase»).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fraseCampana, saleEn } from '@/lib/ads/campanas-v2';
import { barras, diasConCambios, palabras, quienCambio, repartoCambios } from '@/lib/ads/cuenta-v2';

const p = palabras('tienda');
const c = (x: Partial<Parameters<typeof fraseCampana>[0]>) => ({ canal: 'SEARCH', gasto: 1000, antes: 32, ahora: 31, is: 0.12, perdidaPosicion: 0.7, perdidaPresupuesto: 0.18, ...x });

describe('Ads v2 · Campañas · en una frase', () => {
  it('Búsqueda: aguanta y dice por qué se pierde el resto', () => {
    expect(fraseCampana(c({}), { antes: 72, ahora: 58 }, p)).toEqual({ cabeza: 'Aguanta.', tono: 'bien', resto: 'De cada 100 búsquedas posibles, pierde 70 porque otros anunciantes quedan por delante y 18 porque se acaba el presupuesto del día.' });
  });
  it('solo dice «aquí está la bajada» si explica al menos la mitad', () => {
    const pmax = c({ canal: 'PERFORMANCE_MAX', antes: 40, ahora: 27, is: null });
    expect(fraseCampana(pmax, { antes: 72, ahora: 58 }, p).cabeza).toBe('Aquí está la bajada.');
    expect(fraseCampana(pmax, { antes: 200, ahora: 150 }, p).cabeza).toBe('Baja.');
  });
  it('sin comparación o con pocos datos no concluye', () => {
    expect(fraseCampana(c({ antes: null }), null, p).cabeza).toBe('');
    expect(fraseCampana(c({ antes: 3, ahora: 1 }), null, p).cabeza).toContain('Pocos datos');
  });
  it('desconocido no es cero: «sin datos» en Búsqueda y «no se mide» fuera', () => {
    expect(saleEn({ canal: 'SEARCH', is: null })).toBe('sin datos');
    expect(saleEn({ canal: 'PERFORMANCE_MAX', is: null })).toBe('no se mide');
    expect(saleEn({ canal: 'SEARCH', is: 0.12 })).toBe('12 de cada 100');
  });
});

describe('Ads v2 · Por qué · barras y cambios', () => {
  it('ordena por tamaño, quita lo que no llega a medio y dice cuántas faltan', () => {
    const items = [{ id: 'a', nombre: 'A', antes: 0.1, ahora: 0.2 }, { id: 'b', nombre: 'B', antes: 3, ahora: 9 }, { id: 'c', nombre: 'C', antes: 40, ahora: 27 }];
    expect(barras(items, 1)).toEqual({ filas: [items[2]], resto: 1 });
  });
  it('dice quién cambió qué, sin correos', () => {
    expect(quienCambio([{ actor: 'agencia', n: 17 }, { actor: 'google', n: 6 }])).toBe('La agencia hizo 17 cambios y Google 6');
    expect(repartoCambios([{ actor: 'agencia', n: 23 }, { actor: 'cliente', n: 9 }, { actor: 'google', n: 6 }])).toBe('23 de la agencia, 9 del cliente y 6 de Google');
  });
  it('las actualizaciones del buscador no salen y los festivos sí', () => {
    const dias = [{ day: '2026-12-08', events: [{ kind: 'festivo', title: 'Inmaculada' }], changes: [] }, { day: '2026-12-09', events: [{ kind: 'google', title: 'Core update' }], changes: [] }];
    expect(diasConCambios(dias)).toEqual([{ day: '2026-12-08', cambios: [], eventos: ['Festivo: Inmaculada'] }]);
  });
});

describe('Ads v2 · permiso antes de leer', () => {
  for (const [ruta, carga] of [['porque', 'whyData('], ['campanas', 'perfView(']] as const) {
    it(ruta, () => {
      const src = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', ruta, 'page.tsx'), 'utf8');
      const cuerpo = src.slice(src.indexOf('export default'));
      expect(cuerpo.indexOf("requirePagePermission('view')")).toBeGreaterThan(0);
      expect(cuerpo.indexOf("requirePagePermission('view')")).toBeLessThan(cuerpo.indexOf(carga));
    });
  }
});
