// Módulo Web · describir imágenes: solo las que se enseñan.
import { describe, expect, it } from 'vitest';
import { alt, seEnsena } from '@/lib/web/habilidades/accesibilidad/alt/habilidad';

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
