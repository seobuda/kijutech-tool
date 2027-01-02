// Módulo Web · describir imágenes: solo las que se enseñan.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { alt, seEnsena } from '@/lib/web/habilidades/accesibilidad/alt/habilidad';
import { banco, O, relleno } from './web-hab-banco';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const ia = vi.hoisted(() => ({ alt: vi.fn() }));
vi.mock('@/lib/web/runs/ia', () => ({ describirImagenes: ia.alt }));
const b = banco('webhab-alt-test');
beforeAll(b.montar);
afterAll(b.limpiar);

const S = 'https://web.test/wp-content/uploads/2026/09/despacho.png';
describe('imágenes que se ven', () => {
  it.each([
    ['tal cual', `<img src="${S}">`],
    ['otra medida', '<img src="/wp-content/uploads/2026/09/despacho-300x200.png">'],
    ['otro formato y carga diferida', '<img data-src="/cache/despacho.webp">'],
    ['de fondo', '<div style="background:url(/x/despacho.png)">']
  ])('%s: sí', (_, html) => expect(seEnsena(html, S)).toBe(true));
  it('la pegada desde Google Docs no lleva extensión: se busca su dirección', () => {
    const g = 'https://lh4.googleusercontent.com/vA0JJSex8Y';
    expect(seEnsena(`<img src="${g}" width="494">`, g)).toBe(true);
    expect(seEnsena(`<img src="${S}">`, g)).toBe(false);
  });
  it('la que está en el editor pero no en la página: no', () => {
    expect(seEnsena('<img src="/x/cocina.png">', S)).toBe(false);
    expect(seEnsena('<img src="/2026/09/salon.png">', 'https://web.test/26.png')).toBe(false);
  });
  it('el editor la da en una medida y la web en otra, con acentos', () => expect(seEnsena('<img src="/x/sal%C3%B3n.webp">', 'https://web.test/salón-1024x576.jpg')).toBe(true));
  it('lo dice en singular y en plural', () => {
    const p = { html: '<img alt="Una mesa">' } as Parameters<typeof alt.comprobar>[0];
    expect(alt.comprobar(p, { alts: ['Una silla'] }, {} as never)).toBe('Un texto no se ve en la página.');
    expect(alt.comprobar(p, { alts: ['Una silla', 'Un gato'] }, {} as never)).toBe('2 textos no se ven en la página.');
  });
});
describe('la foto principal, que pone el tema', () => {
  let w: WebFalsaC;
  const PIDE = { pages: [{ url: `${O}/a/` }] };
  const EN_TEXTO = `<img src="${O}/media/dentro.jpg" alt="">`;
  beforeEach(async () => {
    w = await otraWebC(b);
    w.fotos = [{ id: 7, src: `${O}/media/principal.jpg`, alt: '' }];
    w.deTema = { '/a/': '<div><img data-foto="7"></div>' };
    w.pagina('/a/', [relleno]);
    ia.alt.mockReset().mockImplementation(async (_q: unknown, _p: unknown, us: string[]) => ({ usd: 0.01, valor: us.map((u) => `Foto de ${u.includes('principal') ? 'la obra terminada' : 'un detalle del suelo'}`) }));
  });
  it('se describe en la biblioteca, junto a las del texto, y se deshace', async () => {
    w.pagina('/a/', [relleno, EN_TEXTO]);
    const r = await b.prepara('alt', PIDE);
    expect(r.items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.fotos[0].alt).toBe('Foto de la obra terminada');
    expect(w.html('/a/')).toContain('alt="Foto de un detalle del suelo"');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.fotos[0].alt).toBe('');
  });
  it('dos artículos con la misma foto: la describe el primero y el otro no falla', async () => {
    w.deTema['/b/'] = '<div><img data-foto="7"></div>';
    w.pagina('/b/', [relleno, EN_TEXTO]);
    w.deTema['/c/'] = '<div><img data-foto="7"></div>';
    w.pagina('/c/', [relleno]);
    const r = await b.prepara('alt', { pages: ['/a/', '/b/', '/c/'].map((x) => ({ url: O + x })) });
    expect(r.items.map((i) => i.status)).toEqual(['comprobado', 'comprobado', 'comprobado']);
    expect(r.items[2].reason).toBe('Todas sus imágenes tienen ya texto.');
    expect(ia.alt).toHaveBeenCalledTimes(2);
    expect(w.fotos[0].alt).toBe('Foto de la obra terminada');
    expect(w.html('/b/')).toContain('alt="Foto de un detalle del suelo"');
  });
  it.each([
    ['ya tiene texto en la biblioteca', () => { w.fotos[0].alt = 'Puesto por alguien'; }],
    ['es la miniatura de otro artículo', () => { w.deTema['/a/'] = '<a href="/otro/"><img data-foto="7"></a>'; }],
    ['es de la cabecera o el pie', () => { w.deTema = {}; w.tema = '<img data-foto="7">'; }],
    ['es pequeña', () => { w.deTema['/a/'] = '<img width="150" class="wp-image-7" alt="" src="/media/principal.jpg">'; }]
  ])('no se toca si %s', async (_que, cambia) => {
    cambia();
    await b.prepara('alt', PIDE);
    expect(ia.alt).not.toHaveBeenCalled();
    expect(w.escrituras).toBe(0);
  });
});
