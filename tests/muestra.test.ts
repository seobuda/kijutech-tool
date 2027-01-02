import { describe, expect, it } from 'vitest';
import { esDeMuestra } from '@/lib/core/muestra';

const web = (o: { lang?: string; title?: string; h1?: string; main: string }) =>
  `<html lang="${o.lang ?? 'es'}"><head><title>${o.title ?? 'Los mejores centros de estética en Barcelona | Web'}</title></head><body><nav>Inicio Facial Corporal</nav><main>${o.h1 === '' ? '' : `<h1>${o.h1 ?? 'Restaurant Finder'}</h1>`}<p>${o.main}</p></main></body></html>`;
const URL_ = 'https://web.es/barcelona/centros-de-estetica/';
const DEMO = 'All Types All Regions China Palace Hamburg (Germany) Schnitzel Restaurant Berlin (Germany) Pizzeria New York (United States) Dim Sum Los Angeles CSS is here';

describe('páginas de muestra sin terminar', () => {
  it('reconoce la plantilla de un constructor publicada sin cambiar', () => {
    expect(esDeMuestra(web({ main: DEMO }), URL_)).toBe(true);
    expect(esDeMuestra(web({ h1: 'Centros de estética', main: 'Your content goes here. Edit or remove this text inline or in the module Content settings.' }), URL_)).toBe(true);
  });
  it.each([
    ['una página corta escrita en español con un H1 suelto', web({ title: 'Contacto | Web', h1: 'Hablemos', main: 'Llámanos o escríbenos y te contestamos en el día. Estamos en la calle Mayor de Rubí, junto a la plaza.' }), 'https://web.es/contacto/'],
    ['un catálogo de marcas que sí va de lo suyo', web({ title: 'Marcas de cosmética', h1: 'Marcas', main: DEMO }), 'https://web.es/marcas/'],
    ['una web en inglés', web({ lang: 'en', main: DEMO }), URL_],
    ['sin H1 con el que comparar', web({ h1: '', main: DEMO }), URL_],
    ['la portada', web({ main: DEMO }), 'https://web.es/'],
    ['un resto suelto en una página larga', web({ main: `${'Este es un texto de verdad sobre la piel y su cuidado. '.repeat(25)} Lorem ipsum dolor sit amet.` }), URL_]
  ])('no lo es: %s', (_, html, url) => expect(esDeMuestra(html, url)).toBe(false));
});
