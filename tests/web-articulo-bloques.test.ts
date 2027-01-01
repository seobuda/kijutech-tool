// El texto de un artículo, en los bloques del plugin: no se pierde ninguna palabra (1 ene 2027).
import { expect, it } from 'vitest';
import { articuloABloques } from '@/lib/web/articulo-bloques';
import { categoriaDe } from '@/lib/web/entradas';

it('párrafos, títulos y listas, con sus enlaces y negritas', () => {
  expect(articuloABloques('<p>Hola <strong>mundo</strong>.</p>\n<h2>Uno <em>dos</em></h2><ul><li>a</li><li><p>b <a href="https://x.test/c">c</a></p></li></ul><ol><li>1</li></ol>')).toEqual([
    { tipo: 'p', html: 'Hola <strong>mundo</strong>.' },
    { tipo: 'h2', html: 'Uno dos' },
    { tipo: 'ul', items: ['a', 'b <a href="https://x.test/c">c</a>'] },
    { tipo: 'ol', items: ['1'] }
  ]);
});
it('texto suelto, citas y listas dentro de listas', () => {
  expect(articuloABloques('suelto<blockquote><p>una</p><p>dos</p></blockquote><ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>fin')).toEqual([
    { tipo: 'p', html: 'suelto' }, { tipo: 'p', html: 'una' }, { tipo: 'p', html: 'dos' }, { tipo: 'ul', items: ['a', 'b', 'c'] }, { tipo: 'p', html: 'fin' }
  ]);
});
it('una tabla pasa a lista con el nombre de cada columna', () => {
  const t = '<table><thead><tr><th>Medida</th><th>Alto</th><th>Uso</th></tr></thead><tbody><tr><td>Grande</td><td>90 cm</td><td></td></tr><tr><th>Mini</th><td>30 cm</td><td>mesilla</td></tr></tbody></table>';
  expect(articuloABloques(t)).toEqual([{ tipo: 'ul', items: ['<strong>Grande</strong>. Alto: 90 cm', '<strong>Mini</strong>. Alto: 30 cm; Uso: mesilla'] }]);
  expect(articuloABloques('<table><tr><td>a</td><td>b</td></tr></table>')).toEqual([{ tipo: 'ul', items: ['<strong>a</strong>. b'] }]);
});
it('el título de una tabla y una tabla de solo cabecera no se pierden', () => {
  expect(articuloABloques('<table>Medidas<tr><td>a</td><td>b</td></tr></table>')).toEqual([{ tipo: 'p', html: 'Medidas' }, { tipo: 'ul', items: ['<strong>a</strong>. b'] }]);
  expect(articuloABloques('<table><tr><th>Uno</th><th>Dos</th></tr></table>')).toEqual([{ tipo: 'p', html: 'Uno, Dos' }]);
});
it('la categoría, la que más se repite entre lo que enlaza; si empatan, la del primero; una API cerrada no estorba', () => {
  const posts = [{ slug: 'b', categories: [2] }, { slug: 'a', categories: [1, 3] }, { slug: 'c', categories: [3] }, { slug: 'ajena', categories: [9, 9] }];
  expect(categoriaDe(['a', 'b', 'c'], posts)).toBe(3);
  expect(categoriaDe(['a', 'b'], posts.slice(0, 2))).toBe(1);
  expect([categoriaDe(['a'], null), categoriaDe(['a'], { code: 'rest_forbidden' })]).toEqual([null, null]);
});
it('sin cerrar o vacío no se rompe', () => {
  expect(articuloABloques('<p>a<h2>b</h2><p> </p>')).toEqual([{ tipo: 'p', html: 'a b' }]);
  expect(articuloABloques('')).toEqual([]);
});
