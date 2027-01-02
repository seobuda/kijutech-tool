import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { esDeOtraEpoca } from '@/lib/core/tramite';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-ocultar-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(b.otraWeb);
const URL_ = `${O}/reformas-ads/`;
const PIDE = { pages: [{ url: URL_ }] };
const monta = (extra = {}) => b.web.pagina('/reformas-ads/', [relleno, relleno], { titulo: 'Reformas', ...extra });
const portada = (extra = '') => b.web.pagina('/', [relleno, extra || relleno], { titulo: 'Mi web' });

describe('páginas de otra época o de anuncios', () => {
  it.each(['/kick-boxing-old/', '/servicios-old-2/', '/reformas-ads/', '/lp-reformas/'])('%s sí', (x) => expect(esDeOtraEpoca(`https://a.es${x}`)).toBe(true));
  // La hija de una página antigua puede ser la que se usa ahora.
  it.each(['/', '/kick-boxing-old/vilanova/', '/servicios/google-ads/', '/gestion-meta-ads/', '/servicios/agencia-ads/', '/pinterest-ads/', '/gestion-de-ads/', '/twitter-ads/', '/producto/lp-abbey-road/', '/llaves-duplicado/', '/whisky-12-year-old/', '/threshold/', '/ads/', '/old/', '/reformas/'])('%s no', (x) => expect(esDeOtraEpoca(`https://a.es${x}`)).toBe(false));
});
describe('ocultar', () => {
  it('enseña el cambio, la oculta sin cerrarla y se deshace entero', async () => {
    portada(); monta();
    const antes = b.web.html('/reformas-ads/');
    const r = await b.prepara('ocultar', PIDE);
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado', doubtful: true }] });
    expect(b.web.html('/reformas-ads/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/reformas-ads/')).toContain('noindex');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/reformas-ads/')).toBe(antes);
  });
  it('si la portada la enlaza, lo avisa', async () => {
    portada(`Mira <a href="${URL_}">nuestras reformas</a> de este año.`); monta();
    expect((await b.prepara('ocultar', PIDE)).items[0]).toMatchObject({ status: 'preparado', reason: expect.stringContaining('portada') });
  });
  it('un error pasajero no se da por resuelto', async () => {
    portada(); monta();
    b.web.pinta = (p, html) => (p === '/reformas-ads/' ? { status: 503, html: '' } : { status: 200, html });
    expect((await b.prepara('ocultar', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('más tarde') });
  });
  it('la portada no se oculta, y lo que ya lo está se da por hecho', async () => {
    portada(); monta({ noindex: true });
    expect((await b.prepara('ocultar', { pages: [{ url: `${O}/` }] })).items[0]).toMatchObject({ status: 'omitido' });
    expect((await b.prepara('ocultar', PIDE)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.escrituras).toBe(0);
  });
});
