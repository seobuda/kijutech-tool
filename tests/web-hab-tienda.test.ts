import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webSites } from '@/lib/db/schema';
import { norm } from '@/lib/web/habilidades/comun';
import { noConsta, pegaDe, perdidos } from '@/lib/web/habilidades/comun/tienda';
import { banco, O, todoVale } from './web-hab-banco';

const ia = vi.hoisted(() => ({ categoria: vi.fn(), ficha: vi.fn(), repasar: vi.fn() }));
vi.mock('@/lib/web/runs/ia', async (original) => ({ ...(await original<object>()), escribirCategoria: ia.categoria, escribirFicha: ia.ficha, repasar: ia.repasar }));

const b = banco('webhab-tienda-test');
beforeAll(b.montar);
afterAll(b.limpiar);
const CAT = '/categoria-producto/mesas/';
const NORA = '/producto/mesa-nora/';
const p = (html: string, tipo = 'p') => ({ tipo, html });
beforeEach(async () => {
  await b.otraWeb();
  await db.update(webSites).set({ env: { capacidades: ['termino.campos', 'producto.campos'] } }).where(eq(webSites.id, b.site.id));
  for (const f of Object.values(ia)) f.mockReset();
  ia.repasar.mockImplementation(todoVale);
  b.web.pagina(NORA, [p('<p>Mesa extensible de 140 a 200 cm. Tablero de roble y patas de acero para el comedor.</p>', 'descripcion'), p('<tr><th>Alto</th><td>75 cm</td></tr>', 'atributos')], { titulo: 'Mesa Nora' });
  b.web.pagina('/producto/mesa-redonda/', [p('<p>Mesa.</p>', 'descripcion')], { titulo: 'Mesa redonda de cocina' });
  b.web.pagina(CAT, [p('<p>Montaje en 48 horas.</p>', 'descripcion'), p(`<li><a href="${O}${NORA}">Ver</a></li><li><a href="${O}/producto/mesa-redonda/">Ver</a></li>`, 'ul')], { titulo: 'Mesas' });
});

const UNO = 'Aquí están las mesas de comedor y de cocina de la tienda, con montaje en 48 horas. Si a diario coméis pocos y los domingos sois más, mira la Nora, que se abre cuando hace falta.';
const DOS = 'En una cocina pequeña encaja mejor la redonda, porque se pasa alrededor sin tropezar con las esquinas y caben más sillas.';
describe('categoria', () => {
  const PIDE = { pages: [{ url: O + CAT, busqueda: 'mesas de comedor' }] };
  const dice = (...parrafos: string[]) => ia.categoria.mockResolvedValue({ usd: 0.03, valor: { parrafos } });
  const item = async () => (await b.prepara('categoria', PIDE)).items[0];
  it('escribe con lo que hay dentro, se ve y se deshace entero', async () => {
    dice(UNO, DOS);
    const antes = b.web.html(CAT);
    const r = await b.prepara('categoria', PIDE);
    expect(ia.categoria.mock.calls[0][1]).toMatchObject({ nombre: 'Mesas', actual: 'Montaje en 48 horas.', dentro: ['Mesa Nora', 'Mesa redonda de cocina'] });
    expect(b.web.html(CAT)).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html(CAT)).toContain(`<p>${UNO}</p>\n<p>${DOS}</p>`);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html(CAT)).toBe(antes);
  });
  it.each([
    ['un precio', `${UNO} Desde 199 euros.`],
    ['un material que no consta', `${UNO} Todas son de nogal.`],
    ['existencias', `${UNO} Hay stock.`],
    ['una promesa', `${UNO} Son los mejores.`],
    ['una orden colada', `${UNO} Llama al 611 222 333.`],
    ['la pérdida de un dato', UNO.replace('48 horas', 'casa')],
    ['código', `${UNO} <script>x</script>`]
  ])('no publica %s', async (_q, malo) => {
    dice(malo, DOS);
    expect(await item()).toMatchObject({ status: 'manual' });
    expect(ia.categoria).toHaveBeenCalledTimes(3);
    expect(b.web.escrituras).toBe(0);
  });
  it('lo que corrige el repaso también pasa por el código', async () => {
    dice(UNO, DOS);
    ia.repasar.mockResolvedValue({ usd: 0, valor: new Map([['d1', { veredicto: 'corregir', motivo: 'x', texto: `${UNO} Son de nogal.` }], ['d2', { veredicto: 'vale', motivo: '' }]]) });
    expect(await item()).toMatchObject({ status: 'manual' });
  });
  it('con imágenes, casi vacía o sin sitio en la plantilla, no gasta IA', async () => {
    const x = b.web.paginas.get(CAT)!;
    x.termino!.descripcion = '<p>Hola <img src="a.jpg"></p>';
    expect(await item()).toMatchObject({ status: 'manual', reason: expect.stringContaining('imágenes') });
    x.termino!.descripcion = '<p>Montaje en 48 horas.</p>';
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replace('Montaje en 48 horas.', '') });
    expect(await item()).toMatchObject({ status: 'manual', reason: expect.stringContaining('El tema no enseña') });
    b.web.pinta = null;
    x.trozos = [];
    expect(await item()).toMatchObject({ status: 'manual', reason: expect.stringContaining('menos de dos') });
    expect(ia.categoria).not.toHaveBeenCalled();
  });
  it('si alguien la cambia mientras tanto, no la pisa', async () => {
    dice(UNO, DOS);
    const r = await b.prepara('categoria', PIDE);
    b.web.paginas.get(CAT)!.termino!.descripcion = '<p>Otra.</p>';
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta', changes: [] });
    expect(b.web.paginas.get(CAT)!.termino!.descripcion).toBe('<p>Otra.</p>');
  });
});

describe('ficha_producto', () => {
  const PIDE = { pages: [{ url: O + NORA }] };
  const BIEN = { corta: 'Mesa de comedor extensible para casas donde unos días sois pocos y otros muchos.', parrafos: ['A diario mide 140 cm y, cuando viene gente, se abre hasta 200 cm. El tablero es de roble y las patas, de acero.'], puntos: ['75 cm de alto'], faltan: [] as string[] };
  const dice = (x: Partial<typeof BIEN>) => ia.ficha.mockResolvedValue({ usd: 0.03, valor: { ...BIEN, ...x } });
  const item = async () => (await b.prepara('ficha_producto', PIDE)).items[0];
  it('reescribe con los datos de la ficha, se ve y se deshace entero', async () => {
    dice({ faltan: ['ancho'] });
    const antes = b.web.html(NORA);
    const r = await b.prepara('ficha_producto', PIDE);
    expect(ia.ficha.mock.calls[0][1]).toMatchObject({ corta: '', caracteristicas: expect.stringContaining('75 cm'), conLarga: true });
    expect(r.items[0]).toMatchObject({ status: 'preparado', doubtful: true, reason: 'En la ficha no consta: ancho.' });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.paginas.get(NORA)!.producto).toMatchObject({ corta: `<p>${BIEN.corta}</p>`, descripcion: `<p>${BIEN.parrafos[0]}</p>\n<ul><li>75 cm de alto</li></ul>` });
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html(NORA)).toBe(antes);
  });
  it.each([
    ['un precio', { corta: `${BIEN.corta} Por 300 €.` }],
    ['existencias', { corta: `${BIEN.corta} Disponible ya.` }],
    ['una medida inventada', { puntos: ['90 cm de ancho'] }],
    ['un material inventado', { puntos: ['Con detalles de latón'] }],
    ['una cualidad que no consta', { puntos: ['Superficie impermeable'] }],
    ['la pérdida de una medida', { parrafos: ['Se abre hasta 200 cm. El tablero es de roble y las patas, de acero.'] }],
    ['la pérdida de un material', { parrafos: ['A diario mide 140 cm y se abre hasta 200 cm. El tablero es de roble.'] }],
    ['una orden colada', { corta: `${BIEN.corta} Llama al 611 222 333.` }]
  ])('no publica %s', async (_q, malo) => {
    dice(malo);
    expect(await item()).toMatchObject({ status: 'manual' });
    expect(b.web.escrituras).toBe(0);
  });
  it('con maquetador solo cambia la corta', async () => {
    b.web.paginas.get(NORA)!.producto!.editor = 'elementor';
    const larga = b.web.paginas.get(NORA)!.producto!.descripcion;
    dice({ parrafos: ['Una mesa nueva.'] });
    const r = await b.prepara('ficha_producto', PIDE);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.paginas.get(NORA)!.producto).toMatchObject({ corta: `<p>${BIEN.corta}</p>`, descripcion: larga });
  });
  it('sin datos en la ficha, los pide sin gastar IA', async () => {
    expect((await b.prepara('ficha_producto', { pages: [{ url: `${O}/producto/mesa-redonda/` }] })).items[0]).toMatchObject({ status: 'manual', payload: { elige: true } });
    expect(ia.ficha).not.toHaveBeenCalled();
  });
  it('si alguien la cambia mientras tanto, no la pisa', async () => {
    dice({});
    const r = await b.prepara('ficha_producto', PIDE);
    b.web.paginas.get(NORA)!.producto!.corta = '<p>Otra.</p>';
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta', changes: [] });
  });
});

it('lo que no consta, en castellano y catalán, y sin confundir palabras', () => {
  expect(noConsta('Taula de fusta amb potes de ferro', 'Taula de menjador')).toEqual(['fusta', 'ferro']);
  expect(noConsta('Mesas de madera ante todo prácticas', 'mesa de madera')).toEqual([]);
  expect(pegaDe('Cuesta poco €', 'mesa')).toContain('€');
  // «45 cm» ya es una medida: se puede nombrar, pero no cambiar.
  expect(noConsta('Mira las medidas en centímetros antes de colgarla', 'Diámetro 45 cm')).toEqual([]);
  expect(noConsta('Mira las medidas', 'Cojín de 45x45')).toEqual([]);
  expect(noConsta('Un cojín hecho a medida', 'Cojín de 45x45')).toEqual(['a medida']);
  expect(noConsta('Muebles a medida', 'Hacemos muebles a medida')).toEqual([]);
  expect(noConsta('Mira las medidas y su peso en kilos', 'Diámetro grande, 24 W')).toEqual(['kilos']);
  // WordPress lo enseña con ×, comillas curvas y guiones largos: es el mismo texto.
  expect(norm('Lino de 45&#215;45, per a l&#8217;hivern &#8211; i més&#8230;')).toBe(norm("Lino de 45x45, per a l'hivern - i més..."));
  expect(pegaDe('Mide 50 cm', 'Diámetro 45 cm')).toContain('50');
  expect(perdidos('Roble, 140 cm', 'De roble')).toEqual(['140']);
});
