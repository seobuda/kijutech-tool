import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { escritos } from '@/lib/web/habilidades/comun/telefonos';
import { banco, O, relleno } from './web-hab-banco';
import { ctxDe, receta } from './web-hab-plan';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const b = banco('webhab-telefono-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => { w = await otraWebC(b); });
const PIDE = { pages: [{ url: `${O}/a/`, telefonos: ['977 12 34 56'] }] };
const monta = (html = 'Llama al 977 12 34 56 o al 977 12 34 56 fuera de horario. Móvil 612345678.') => w.pagina('/a/', [html, relleno]);

describe('telefono', () => {
  it('enlaza todas las veces que sale, se deshace entero y repetir no duplica', async () => {
    monta();
    const antes = w.html('/a/');
    const r = await b.prepara('telefono', PIDE);
    expect(w.html('/a/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.html('/a/').match(/<a href="tel:\+34977123456">977 12 34 56<\/a>/g)).toHaveLength(2);
    // Solo lo pedido.
    expect(w.html('/a/')).not.toContain('tel:+34612345678');
    const n = w.escrituras;
    expect((await b.prepara('telefono', PIDE)).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('ya se puede pulsar') });
    expect(w.escrituras).toBe(n);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.html('/a/')).toBe(antes);
  });
  it('llega a la cabecera y al pie', async () => {
    w.pagina('/', [relleno]);
    w.plantillas = [{ id: 'block-3', zona: 'pie', trozos: [{ tipo: 'p', html: 'Tel.&nbsp;977 123 456' }] }, { id: 'vieja', zona: 'pie', estado: 'draft', trozos: [{ tipo: 'p', html: '977 123 456' }] }];
    const antes = w.html('/');
    const r = await b.prepara('telefono', { url: `${O}/`, plantilla: { telefonos: ['977 123 456'] } });
    expect((await b.aprueba(r.id)).items).toMatchObject([{ status: 'comprobado' }]);
    expect(w.html('/')).toContain('<a href="tel:+34977123456">977 123 456</a>');
    expect(w.plantillas[1].trozos[0].html).toBe('977 123 456');
    await b.deshace(r.id);
    expect(w.html('/')).toBe(antes);
  });
  it('si en la página solo está el de la cabecera, no manda a nadie a hacerlo a mano', async () => {
    w.pagina('/', [relleno]);
    w.pagina('/z/', [relleno]);
    w.plantillas = [{ id: 'c', zona: 'cabecera', trozos: [{ tipo: 'p', html: 'Tel. 977 123 456' }] }];
    const r = await b.prepara('telefono', { url: `${O}/`, plantilla: { telefonos: ['977 123 456'] }, pages: [{ url: `${O}/z/`, telefonos: ['977 123 456'] }] });
    expect(r.items.map((i) => i.status)).toEqual(['preparado', 'omitido']);
    // Si el que falta está en el cuerpo de la página, no se dice que se arregla en la cabecera.
    w.pagina('/z/', [{ tipo: 'h2', html: 'Llama al 977 123 456' }]);
    const s = await b.prepara('telefono', { url: `${O}/`, plantilla: { telefonos: ['977 123 456'] }, pages: [{ url: `${O}/z/`, telefonos: ['977 123 456'] }] });
    expect(s.items[1].status).toBe('manual');
  });
  it.each([
    ['ya está dentro de un enlace', '<a href="/contacto/">977 12 34 56</a>', 'manual'],
    ['es una referencia', 'Ref. 977 12 34 56', 'omitido'],
    ['es un NIF', 'NIF: 977123456', 'omitido']
  ])('no lo toca si %s', async (_que, html, status) => {
    monta(html);
    expect((await b.prepara('telefono', PIDE)).items[0]).toMatchObject({ status });
    expect(w.escrituras).toBe(0);
  });
  it('si la ficha tiene teléfonos y ese no está, lo pregunta', async () => {
    monta();
    const plan = (conocido: string) => receta('telefono').planificar(ctxDe(w, { conocido }), receta('telefono').entradas(PIDE)[0]);
    expect(await plan('Reformas, 600 111 222')).toMatchObject({ tipo: 'manual' });
    expect(await plan('Reformas, +34 977 123 456')).toMatchObject({ tipo: 'cambiar' });
  });
  it('si alguien la edita antes de publicar, no se toca', async () => {
    monta();
    const r = await b.prepara('telefono', PIDE);
    w.paginas.get('/a/')!.trozos[0].html = 'Texto nuevo 977 12 34 56';
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.html('/a/')).toContain('Texto nuevo 977 12 34 56');
  });
  it('sin una dirección con la que comprobarlo no hay entrada de plantilla', () => {
    expect(receta('telefono').entradas({ plantilla: { telefonos: ['977123456'] } })).toEqual([]);
  });
  it.each([['Teléfono y fax: 977123456', 1], ['Fax: 977123456', 0], ['Llama al número 977 123 456', 1], ['Pedido nº 977123456', 0], ['Cuesta 977123456 €', 0], ['+34 977 123 456', 1], ['20/977123456', 0]])('%s', (html, n) => {
    expect(escritos(html).telefonos).toHaveLength(n);
  });
});
