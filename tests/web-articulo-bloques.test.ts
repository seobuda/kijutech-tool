// El texto de un artículo, en los bloques del plugin: no se pierde ninguna palabra (1 ene 2027).
import { expect, it } from 'vitest';
import { articuloABloques } from '@/lib/web/articulo-bloques';
import { categoriaDe, fotosDe, palabrasDe } from '@/lib/web/entradas';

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
it('con un plugin que sabe de tablas, la tabla va entera y con todas sus celdas', () => {
  const t = '<table>Medidas<thead><tr><th>Medida</th><th>Alto</th><th>Uso</th></tr></thead><tbody><tr><td>Grande</td><td>90 cm</td><td></td></tr><tr><th>Mini</th><td>30 <strong>cm</strong></td></tr></tbody></table>';
  expect(articuloABloques(t, true)).toEqual([{ tipo: 'p', html: 'Medidas' }, { tipo: 'tabla', cabecera: ['Medida', 'Alto', 'Uso'], filas: [['Grande', '90 cm', ''], ['<strong>Mini</strong>', '30 <strong>cm</strong>', '']] }]);
  // Una sola columna, o solo cabecera: se leen mejor como texto.
  expect(articuloABloques('<table><tr><td>a</td></tr><tr><td>b</td></tr></table>', true)).toEqual([{ tipo: 'ul', items: ['<strong>a</strong>', '<strong>b</strong>'] }]);
  expect(articuloABloques('<table><tr><th>Uno</th><th>Dos</th></tr></table>', true)).toEqual([{ tipo: 'p', html: 'Uno, Dos' }]);
  const ancha = `<table><tr>${'<td>x</td>'.repeat(11)}</tr></table>`;
  expect(articuloABloques(ancha, true)).toEqual(articuloABloques(ancha));
});
it('las fotos para la portada: apaisadas, antes las libres y las grandes', () => {
  const m = (id: number, ancho: number | null, alto: number, usos = 0, x = {}) => ({ objeto: { tipo: 'medio', id }, url: `https://x.test/${id}.jpg`, ancho, alto, alt: '', titulo: `t${id}`, usado_en: Array(usos).fill({}), ...x });
  expect(fotosDe([m(1, 1600, 900, 2), m(2, 900, 600), m(3, 800, 1200), m(4, 1600, 900), m(5, null, 1), m(6, 1400, 900, 0, { url: 'javascript:x' })]).map((f) => [f.id, f.usos])).toEqual([[4, 0], [2, 0], [1, 2]]);
  expect(fotosDe([m(1, 1600, 900)])[0]).toEqual({ id: 1, url: 'https://x.test/1.jpg', miniatura: 'https://x.test/1.jpg', alt: 't1', usos: 0 });
  // Una libre que apenas es del tema no adelanta a otra ya usada que sí lo es.
  expect(fotosDe([m(1, 1600, 900, 1, { parecido: 1 }), m(2, 1600, 900, 0, { parecido: 0.4 }), m(3, 1600, 900, 0, { parecido: 0.7 })]).map((f) => f.id)).toEqual([3, 1]);
  // Si empatan, la de lo que más repite el artículo.
  const barandilla = m(7, 1600, 900, 1, { titulo: 'Barandilla pintada', parecido: 0.33 });
  const cuarto = m(8, 1600, 900, 2, { titulo: 'Dormitorio cálido', parecido: 0.33 });
  expect(fotosDe([barandilla, cuarto], undefined, ['dormitorio', 'papel', 'pintado']).map((f) => f.id)).toEqual([8, 7]);
  expect(fotosDe([barandilla, cuarto]).map((f) => f.id)).toEqual([7, 8]);
  // Por las palabras del texto hacen falta dos en común.
  const labios = m(1, 1600, 900, 0, { titulo: 'Barra de labios', parecido: 1 });
  const pesas = m(2, 1600, 900, 0, { titulo: 'Mujer en un entrenamiento de fuerza', parecido: 0.5 });
  expect(fotosDe([labios, pesas], { tema: [], otras: ['barra', 'fuerza', 'entrenamientos'] }).map((f) => f.id)).toEqual([2]);
  // Y «sillas» es «silla».
  expect(fotosDe([m(3, 1600, 900, 0, { titulo: 'Silla y mesa de madera' })], { tema: [], otras: ['sillas', 'mesas', 'comedor'] }).map((f) => f.id)).toEqual([3]);
  // De lo que trata el artículo y sus enlaces basta una.
  expect(fotosDe([labios, m(4, 1600, 900, 0, { titulo: 'Decoración de terrazas pequeñas' })], { tema: ['terraza'], otras: ['barra'] }).map((f) => f.id)).toEqual([4]);
  expect(palabrasDe('Ideas para la habitación del bebé')).toEqual(['habitacion', 'bebe']);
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
