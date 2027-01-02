import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sePuedeOcultar } from '@/lib/core/tramite';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-mapa-test');
beforeAll(b.montar);
afterAll(b.limpiar);
const CON_NOINDEX = (p: string, html: string) => ({ status: 200, html: p === '/' ? html : html.replace('</head>', '<meta name="robots" content="noindex, follow"></head>') });
/** Como Yoast: lista todo lo publicado menos lo que tiene su propio «noindex». */
const mapa = () => `<urlset>${[...b.web.paginas].filter(([, p]) => p.estado === 'publish' && p.noindex !== true).map(([path]) => `<url><loc>${O}${path}</loc></url>`).join('')}</urlset>`;
beforeEach(async () => {
  await b.otraWeb();
  b.web.pagina('/', [relleno]);
  b.web.archivos.set('/robots.txt', () => `User-agent: *\nSitemap: ${O}/sitemap_index.xml`);
  b.web.archivos.set('/sitemap_index.xml', () => `<sitemapindex><sitemap><loc>${O}/page-sitemap.xml</loc></sitemap></sitemapindex>`);
  b.web.archivos.set('/page-sitemap.xml', mapa);
});
const pide = (path: string) => b.prepara('mapa_sitio', { pages: [{ url: O + path }] });

it('solo se ocultan páginas que nadie quiere en Google', () => {
  for (const x of ['/gracias/', '/gracias-por-contactarnos/', '/order-confirmation/', '/cart/', '/gracias-por-tu-compra/']) expect(sePuedeOcultar(`https://a.es${x}`), x).toBe(true);
  for (const x of ['/actividades/basket/', '/gracias-por-estos-10-anos/', '/pago/', '/confirmacion/']) expect(sePuedeOcultar(`https://a.es${x}`), x).toBe(false);
});
describe('mapa_sitio', () => {
  it('saca el carrito del mapa, lo comprueba y se deshace entero', async () => {
    b.web.pagina('/reformas/', [relleno]);
    b.web.pagina('/cart/', [relleno]);
    b.web.pinta = (p, html) => (p === '/cart/' ? CON_NOINDEX(p, html) : { status: 200, html });
    const r = await pide('/cart/');
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado', payload: { espera: { tambien: [`${O}/page-sitemap.xml`] } } }] });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(mapa()).not.toContain('/cart/');
    expect(mapa()).toContain('/reformas/');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(mapa()).toContain('/cart/');
  });
  it('el pago, que lleva al carrito cuando está vacío, también sale', async () => {
    b.web.pagina('/cart/', [relleno]);
    b.web.pagina('/checkout/', [relleno]);
    b.web.redir.set('/checkout/', `${O}/cart/`);
    b.web.pinta = CON_NOINDEX;
    const r = await pide('/checkout/');
    expect(r.items[0].payload).toMatchObject({ vista: [{ contexto: expect.stringContaining('lleva a /cart/') }] });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(mapa()).not.toContain('/checkout/');
  });
  it('si sigue en el mapa después, lo dice', async () => {
    b.web.pagina('/cart/', [relleno]);
    b.web.pinta = CON_NOINDEX;
    b.web.archivos.set('/page-sitemap.xml', () => `<urlset><url><loc>${O}/cart/</loc></url></urlset>`);
    const r = await pide('/cart/');
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta', reason: expect.stringContaining('sigue en el mapa') });
  });
  it('una página que no es de servicio la decide una persona', async () => {
    b.web.pagina('/reformas/', [relleno]);
    b.web.pinta = CON_NOINDEX;
    expect((await pide('/reformas/')).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('Decide si debe salir') });
    expect(b.web.escrituras).toBe(0);
  });
  it.each(['/gracias-por-contactarnos/', '/order-confirmation/'])('%s visible en Google: la oculta, la saca del mapa y se deshace', async (path) => {
    b.web.pagina(path, [relleno]);
    b.web.pinta = (p, html) => (b.web.paginas.get(p)?.noindex ? CON_NOINDEX(p, html) : { status: 200, html });
    const r = await pide(path);
    expect(r.items[0]).toMatchObject({ status: 'preparado', payload: { vista: [{ antes: 'Puede salir' }] } });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(mapa()).not.toContain(path);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(mapa()).toContain(path);
  });
  it('lo demás que hoy puede salir en Google no lo esconde', async () => {
    b.web.pagina('/acceder/', [relleno]);
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replace('</head>', '<meta name="robots" content="index, max-image-preview:none"></head>') });
    expect((await pide('/acceder/')).items[0]).toMatchObject({ status: 'comprobado', payload: { ya: true } });
    expect(b.web.escrituras).toBe(0);
  });
  it.each(['/formas-de-pago/', '/pruebas-de-alergia/', '/resultados/', '/condiciones-de-venta/'])('%s, aunque lleve a otra página, la decide una persona', async (path) => {
    b.web.pagina(path, [relleno]);
    b.web.pagina('/cart/', [relleno]);
    b.web.redir.set(path, `${O}/cart/`);
    b.web.pinta = CON_NOINDEX;
    expect((await pide(path)).items[0]).toMatchObject({ status: 'manual' });
    expect(b.web.escrituras).toBe(0);
  });
  it('si el pago lleva a una página cualquiera, o la web entera está oculta, no toca nada', async () => {
    b.web.pagina('/checkout/', [relleno]);
    b.web.pagina('/reformas/', [relleno]);
    b.web.redir.set('/checkout/', `${O}/reformas/`);
    expect((await pide('/checkout/')).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('lleva a /reformas/') });
    b.web.redir.clear();
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replace('</head>', '<meta name="robots" content="noindex"></head>') });
    expect((await pide('/checkout/')).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('web entera') });
    expect(b.web.escrituras).toBe(0);
  });
  it('con el mapa leído a medias no dice que ya no está', async () => {
    b.web.pagina('/cart/', [relleno], { noindex: true });
    b.web.archivos.set('/sitemap_index.xml', () => `<sitemapindex><sitemap><loc>${O}/page-sitemap.xml</loc></sitemap><sitemap><loc>${O}/perdido.xml</loc></sitemap></sitemapindex>`);
    expect((await pide('/cart/')).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('entero') });
  });
  it('sin mapa, o si ya no está en él, no toca nada', async () => {
    b.web.pagina('/reformas/', [relleno]);
    b.web.pagina('/cart/', [relleno], { noindex: true });
    expect((await pide('/cart/')).items[0]).toMatchObject({ status: 'comprobado', payload: { ya: true } });
    b.web.archivos.clear();
    expect((await pide('/cart/')).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('mapa del sitio') });
  });
});
