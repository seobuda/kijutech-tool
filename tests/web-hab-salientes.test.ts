import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-salientes-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(b.otraWeb);
const PIDE = { pages: [{ url: `${O}/blog/`, rotos: [{ url: 'https://ajena.test/vieja', dns: false }] }] };
const monta = (texto = 'la guía del ayuntamiento') => b.web.pagina('/blog/', [`Lee <a href="https://ajena.test/vieja" rel="noopener">${texto}</a> antes de empezar.`, relleno]);
const contesta = (status: number, location?: string) => b.web.fuera.set('https://ajena.test/vieja', { status, location });
describe('salientes', () => {
  it('si la página se ha mudado en la misma web, cambia la dirección, y se deshace', async () => {
    monta();
    contesta(301, 'https://www.ajena.test/nueva');
    b.web.fuera.set('https://www.ajena.test/nueva', { status: 200 });
    const antes = b.web.html('/blog/');
    const r = await b.prepara('salientes', PIDE);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/blog/')).toBe(antes.replace('https://ajena.test/vieja', 'https://www.ajena.test/nueva'));
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/blog/')).toBe(antes);
  });
  it('si ya no existe, quita el enlace y deja el texto, y se deshace', async () => {
    monta();
    contesta(404);
    const antes = b.web.html('/blog/');
    const r = await b.prepara('salientes', PIDE);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/blog/')).toContain('<p>Lee la guía del ayuntamiento antes de empezar.</p>');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/blog/')).toBe(antes);
  });
  it.each([403, 429, 401, 500, 503])('un %s no es un enlace roto', async (status) => {
    monta();
    contesta(status);
    expect((await b.prepara('salientes', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining(String(status)) });
    expect(b.web.escrituras).toBe(0);
  });
  it('si no contesta, solo lo quita cuando SEO ya vio dos veces que el dominio no existe', async () => {
    monta();
    contesta(0);
    expect((await b.prepara('salientes', PIDE)).items[0]).toMatchObject({ status: 'manual' });
    expect((await b.prepara('salientes', { pages: [{ url: `${O}/blog/`, rotos: [{ url: 'https://ajena.test/vieja', dns: true }] }] })).items[0]).toMatchObject({ status: 'preparado' });
  });
  it('a la portada, a otra web o si ya funciona: no se cambia', async () => {
    monta();
    contesta(301, 'https://ajena.test/');
    b.web.fuera.set('https://ajena.test/', { status: 200 });
    expect((await b.prepara('salientes', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('portada') });
    contesta(301, 'https://aparcada.test/anuncios');
    b.web.fuera.set('https://aparcada.test/anuncios', { status: 200 });
    expect((await b.prepara('salientes', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('distinta') });
    contesta(200);
    expect((await b.prepara('salientes', PIDE)).items[0]).toMatchObject({ status: 'comprobado' });
  });
  it('avisa si al quitarlo queda un «aquí» suelto, y no pisa lo que se edite mientras tanto', async () => {
    monta('aquí');
    contesta(410);
    const r = await b.prepara('salientes', PIDE);
    expect(r.items[0]).toMatchObject({ status: 'preparado', doubtful: true, reason: expect.stringContaining('aquí') });
    b.web.paginas.get('/blog/')!.trozos[0].html = 'Otro texto, sin enlace.';
    await b.aprueba(r.id);
    expect(b.web.html('/blog/')).toContain('<p>Otro texto, sin enlace.</p>');
  });
});
