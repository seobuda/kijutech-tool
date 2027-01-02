import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { executionSummary } from '@/lib/core/executions';
import { registerWebRuns } from '@/lib/web/runs/register';
import { cuentaEnlaces } from '@/lib/web/runs/rules';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-cadenas-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(b.otraWeb);
const PIDE = { pages: [{ url: `${O}/blog/`, from: [`${O}/vieja/`] }] };

const monta = () => {
  b.web.pagina('/blog/', [`Mira <a href="${O}/vieja/#precios" class="x">nuestros baños</a> y <a href="${O}/otra/">otra cosa</a>.`, relleno]);
  b.web.pagina('/banos/', [relleno]);
  b.web.pagina('/', [relleno]);
  b.web.redir.set('/vieja/', '/media/');
  b.web.redir.set('/media/', '/banos/');
};
describe('cadenas', () => {
  it('lleva el enlace a su página final sin tocar lo demás, y se deshace entero', async () => {
    monta();
    const antes = b.web.html('/blog/');
    const r = await b.prepara('cadenas', PIDE);
    expect(r).toMatchObject({ estado: 'lista' });
    expect(b.web.html('/blog/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/blog/')).toBe(antes.replace('/vieja/#precios', '/banos/#precios'));
    expect(b.web.redir.size).toBe(2);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/blog/')).toBe(antes);
  });
  it.each([
    ['vueltas', () => b.web.redir.set('/media/', '/vieja/')],
    ['portada', () => b.web.redir.set('/media/', '/')],
    ['error 404', () => b.web.redir.set('/media/', '/nada/')],
    ['otra web', () => { b.web.fuera.set(`${O}/media/`, { status: 301, location: 'https://ajena.test/banos/' }); }]
  ])('si acaba en %s, lo decide una persona', async (motivo, rompe) => {
    monta();
    rompe();
    const { items } = await b.prepara('cadenas', PIDE);
    expect(items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining(motivo) });
    expect(b.web.escrituras).toBe(0);
  });
  it('si el enlace ya no está, no hace nada; si lo pone el tema, lo dice', async () => {
    monta();
    b.web.paginas.get('/blog/')!.trozos[0].html = 'Sin enlaces.';
    expect((await b.prepara('cadenas', PIDE)).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('ya no están') });
    await b.otraWeb();
    monta();
    b.web.paginas.get('/blog/')!.trozos[0].html = 'Sin enlaces.';
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replace('</main>', `</main><footer><a href="${O}/vieja/">Baños</a></footer>`) });
    expect((await b.prepara('cadenas', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('pie') });
  });
  it('dice cuántas páginas y cuántos enlaces, antes y después de publicar', async () => {
    monta();
    b.web.paginas.get('/blog/')!.trozos[0].html = `Mira <a href="${O}/vieja/">los baños</a> y <a href="${O}/vieja/#precios">sus precios</a>.`;
    registerWebRuns();
    const r = await b.prepara('cadenas', PIDE);
    expect(cuentaEnlaces(r.items)).toBe('1 página, 2 enlaces');
    await b.aprueba(r.id);
    expect(await executionSummary('web', b.tenantId, r.id)).toMatchObject({ cambiado: '1 página, 2 enlaces', counts: { total: 1, hechos: 1 } });
    await b.deshace(r.id);
    expect((await executionSummary('web', b.tenantId, r.id))!.cambiado).toBeNull();
  });
  it('lo de toda la web no cuenta como página', () => {
    const i = (n: number, fijo = false) => ({ status: 'comprobado', input: { fijo }, payload: {}, changes: Array.from({ length: n }, () => ({})) });
    expect([cuentaEnlaces([i(3, true), i(1), i(2), i(0)]), cuentaEnlaces([i(1, true)]), cuentaEnlaces([i(0)])]).toEqual(['2 páginas y la plantilla, 6 enlaces', 'la plantilla, 1 enlace', null]);
  });
  it('si alguien edita la página mientras tanto, no la pisa', async () => {
    monta();
    const r = await b.prepara('cadenas', PIDE);
    b.web.paginas.get('/blog/')!.trozos[0].html = `Texto nuevo con <a href="${O}/vieja/">otro enlace</a>.`;
    await b.aprueba(r.id);
    expect(b.web.html('/blog/')).toContain('Texto nuevo con');
    expect(b.web.html('/blog/')).not.toContain('nuestros baños');
  });
});
