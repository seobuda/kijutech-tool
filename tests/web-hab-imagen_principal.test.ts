import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { banco, O, relleno } from './web-hab-banco';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const b = banco('webhab-imgprincipal-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => { w = await otraWebC(b); });
const PIDE = { pages: [{ url: `${O}/a/`, imagen: '/wp-content/uploads/obra-1024x600.jpg' }] };
const FOTO = '<img src="/wp-content/uploads/obra-1024x600.jpg" width="1024" loading="lazy" alt="Obra">';
const monta = (html = FOTO) => w.pagina('/a/', [html, relleno]);

describe('imagen_principal', () => {
  it('la carga antes, se deshace entero y repetir no hace nada', async () => {
    monta();
    const antes = w.html('/a/');
    const r = await b.prepara('imagen_principal', PIDE);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.html('/a/')).toMatch(/<img (?=[^>]*fetchpriority="high")(?=[^>]*loading="eager")/);
    const n = w.escrituras;
    expect((await b.prepara('imagen_principal', PIDE)).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('ya carga') });
    expect(w.escrituras).toBe(n);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.html('/a/')).toBe(antes);
  });
  it('no toca una imagen pequeña ni la que ya carga bien', async () => {
    monta(FOTO.replace('1024"', '300"'));
    expect((await b.prepara('imagen_principal', PIDE)).items[0]).toMatchObject({ status: 'comprobado' });
    monta(FOTO.replace(' loading="lazy"', ''));
    expect((await b.prepara('imagen_principal', PIDE)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.escrituras).toBe(0);
  });
  it('si la pone el tema, a mano', async () => {
    monta('Sin imagen en el contenido.');
    const html = w.html.bind(w);
    w.html = (p) => html(p).replace('<main>', `<main>${FOTO}`);
    expect((await b.prepara('imagen_principal', PIDE)).items[0]).toMatchObject({ status: 'manual' });
  });
  it('si cambian la imagen antes de publicar, no se toca', async () => {
    monta();
    const r = await b.prepara('imagen_principal', PIDE);
    w.paginas.get('/a/')!.trozos[0].html = FOTO.replace('Obra', 'Otra');
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.escrituras).toBe(0);
  });
});
