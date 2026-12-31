import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-indexacion-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(b.otraWeb);
const PIDE = { pages: [{ url: `${O}/reformas/` }] };
const monta = (extra = {}, path = '/reformas/') => b.web.pagina(path, [relleno, relleno], { titulo: 'Reformas en Reus', noindex: true, ...extra });
describe('indexacion', () => {
  it('prepara quitar el «noindex», espera a una persona y se deshace entero', async () => {
    monta();
    const antes = b.web.html('/reformas/');
    const r = await b.prepara('indexacion', PIDE);
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado', doubtful: true }] });
    expect(b.web.html('/reformas/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/reformas/')).not.toContain('noindex');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/reformas/')).toBe(antes);
  });
  it.each(['/gracias/', '/contacto/gracias-por-escribir/', '/carrito/', '/finalizar/checkout/', '/mi-cuenta/', '/aviso-legal/', '/legal/', '/politica-de-privacidad/', '/politica-cookies/', '/resultados-busqueda/', '/pagina-de-prueba/', '/test/', '/demo-inicio/', '/wp-login.php'])('%s nunca se abre a Google', async (path) => {
    monta({}, path);
    expect((await b.prepara('indexacion', { pages: [{ url: O + path }] })).items[0]).toMatchObject({ status: 'omitido' });
    expect(b.web.escrituras).toBe(0);
  });
  it.each(['Gracias por contactar', 'Página de prueba', 'Aviso legal', 'Resultados de la búsqueda'])('tampoco si su título es «%s»', async (titulo) => {
    monta({ titulo });
    expect((await b.prepara('indexacion', PIDE)).items[0]).toMatchObject({ status: 'omitido' });
  });
  it('si el «noindex» no está puesto en la página, a una persona', async () => {
    monta({ noindex: null });
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replace('</head>', '<meta name="robots" content="noindex"></head>') });
    expect((await b.prepara('indexacion', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('ajuste general') });
  });
  it('sin «noindex» lo dice, y casi vacía no se enseña', async () => {
    monta({ noindex: null });
    expect((await b.prepara('indexacion', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('enlaces') });
    await b.otraWeb();
    b.web.pagina('/reformas/', ['Pronto.'], { noindex: true });
    expect((await b.prepara('indexacion', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('vacía') });
  });
  it('si alguien cambia su SEO mientras tanto, no lo pisa', async () => {
    monta();
    const r = await b.prepara('indexacion', PIDE);
    b.web.paginas.get('/reformas/')!.titulo = 'Título nuevo';
    await b.aprueba(r.id);
    expect(b.web.html('/reformas/')).toContain('Título nuevo');
  });
});
