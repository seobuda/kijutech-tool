// Módulo Web · lo que la tienda le dice a Google y no cuadra con lo que ve el cliente. Los casos salen de una tienda real.
import { describe, expect, it } from 'vitest';
import { KIND_TECHNIQUE } from '@/lib/seo/plan/rules';
import { auditarDatos, productosDeclarados } from '@/lib/web/diagnostico/google';
import { leerProducto } from '@/lib/web/diagnostico/tienda';

const ld = (d: unknown, mas = '') => `<script type="application/ld+json"${mas}>${JSON.stringify(d)}</script>`;
const producto = (name: string, price: unknown, o: Record<string, unknown> = {}) => ({ '@type': 'Product', '@id': `https://t.es/${name}#p`, name, offers: { '@type': 'Offer', price }, ...o });
const ficha = (nombre: string, precio: number | null, ...ds: unknown[]) => ({ nombre, precio, html: ds.map((d) => ld(d)).join('') });
const avisos = (...fs: ReturnType<typeof ficha>[]) => auditarDatos(fs).fallos.map((f) => [f.kind, f.evidence?.detalle]);

describe('precio que lee Google', () => {
  it('avisa si es el del cliente sin su IVA, en dos fichas o más', () => {
    expect(avisos(ficha('Cinta', 5.2, producto('Cinta', '4.30')), ficha('Regleta', 22.99, producto('Regleta', '19')), ficha('Pantalla', 19.97, producto('Pantalla', 16.5))))
      .toEqual([['web.precio_sin_iva', 'En «Cinta» el cliente ve 5,20 € y Google lee 4,30 €']]);
  });
  it('calla si coincide, si pasa en una sola, si no es el IVA o si hay varias ofertas', () => {
    expect(avisos(ficha('A', 24.2, producto('A', '24.20')), ficha('B', 24.2, producto('B', '24.20')))).toEqual([]);
    expect(avisos(ficha('A', 24.2, producto('A', '20')), ficha('B', 24.2, producto('B', '24.20')))).toEqual([]);
    expect(avisos(ficha('A', 30, producto('A', '20')), ficha('B', 15, producto('B', '10')))).toEqual([]);
    const varias = { offers: [{ price: '20' }, { price: '24.20' }] };
    expect(avisos(ficha('A', 24.2, producto('A', 0, varias)), ficha('B', 24.2, producto('B', 0, varias)))).toEqual([]);
  });
  it('lee el precio de WooCommerce, dentro de priceSpecification', () => {
    expect(productosDeclarados(ld({ '@graph': [producto('A', undefined, { offers: [{ priceSpecification: [{ price: '24.20' }] }] })] }))).toMatchObject([{ nombre: 'a', precio: 24.2 }]);
  });
  it('con una ficha, o sin datos, no da nada por arreglado', () => {
    expect(auditarDatos([ficha('A', 5, producto('A', '5'))])).toEqual({ fallos: [], mirados: [] });
    expect(auditarDatos([ficha('A', 5), ficha('B', 5)]).mirados).toEqual([]);
    expect(auditarDatos([ficha('A', 5, producto('A', 'x')), ficha('B', 5, producto('B', null))]).mirados).toEqual(['web.producto_dos_veces']);
  });
});

describe('el mismo producto dos veces', () => {
  it('avisa si lo escriben dos por separado; el mismo @id, un parecido o JSON roto no cuentan', () => {
    const doble = (n: string) => ficha(n, 5, producto(n, '5'), producto(n, '5', { '@id': 'otro' }));
    expect(avisos(doble('A'), doble('B'))).toEqual([['web.producto_dos_veces', 'Google lee el producto dos veces en 2 de las 2 fichas abiertas, como «A»']]);
    const opciones = (n: string) => ficha(n, null, producto(n, '5'), producto(n, '5', { '@id': 'otro' }));
    expect(auditarDatos([opciones('A'), opciones('B')])).toMatchObject({ fallos: [{ kind: 'web.producto_dos_veces' }], mirados: ['web.producto_dos_veces'] });
    const mismo = (n: string) => ficha(n, 5, producto(n, '5'), producto(n, '5'));
    expect(avisos(mismo('A'), mismo('B'))).toEqual([]);
    const parecido = (n: string) => ficha(n, 5, producto(n, '5', { isSimilarTo: producto(n, '5', { '@id': 'z' }) }));
    expect(avisos(parecido('A'), parecido('B'))).toEqual([]);
    expect(productosDeclarados('<script type="application/ld+json">{mal</script>')).toEqual([]);
  });
});

it('el precio del catálogo: en céntimos, solo de productos sencillos', () => {
  const p = (type: string, prices: unknown) => leerProducto({ id: 1, name: 'A', permalink: 'https://t.es/a/', type, prices })?.precio;
  expect([p('simple', { price: '520', currency_minor_unit: 2 }), p('simple', { price: '5', currency_minor_unit: 0 }), p('variable', { price: '520' }), p('simple', { price: '520', price_range: { min_amount: '1' } }), p('simple', { price: '0' }), p('simple', null)]).toEqual([5.2, 5, null, null, null, null]);
});
it('cada aviso tiene su tarea', () => {
  expect(['web.precio_sin_iva', 'web.producto_dos_veces'].map((k) => KIND_TECHNIQUE[k])).toEqual(['datos_producto_google', 'datos_producto_google']);
});
