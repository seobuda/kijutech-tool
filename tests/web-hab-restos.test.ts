import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { limpiarTrozos, propiosConEtiqueta, restoDeIA, sinEtiquetaDeIA } from '@/lib/core/restos-ia';
import { limpiarHtml } from '@/lib/web/habilidades/contenido/restos/habilidad';
import { banco, O, relleno } from './web-hab-banco';
import { otraWebC } from './web-runs-sim-c';

const OFERTA = 'Si quieres que te prepare un plan simple de 4–6 semanas, puedo hacerlo para ti.';
describe('restos de la IA: las frases', () => {
  it.each([
    [`${OFERTA} ¿Te lo preparo?`], ['¿Te lo redacto?'], ['¿Quieres que adapte el texto a otro tono?'], ['Como modelo de lenguaje, no puedo dar precios.'],
    ['¡Claro! Aquí tienes el artículo optimizado.'], ['Aquí tienes el artículo del clúster sobre templado.'], ['Es un vidrio seguro. :contentReference[oaicite:3]{index=3}']
  ])('sobra: %s', (t) => expect(restoDeIA(`Un texto normal. ${t}`)).toBeTruthy());
  it.each([
    [OFERTA], ['¿Te lo preparo?'], ['¿Quieres que optimice el SEO de tu web?'], ['¿Quieres que redacte el texto de tu web?'], ['¿Quieres que redacte el texto de la web?'], ['Cada artículo del clúster enlaza a la página pilar.'], ['¿Te preparo un presupuesto?'], ['¿Quieres que te preparemos un presupuesto sin compromiso?'], ['Aquí tienes la propuesta de artes marciales para niños que tenemos en el centro.'],
    ['¿Quieres que adapte la ducha a tu espacio?'], ['Nuestro modelo de trabajo no puede ser más claro.'], ['Aquí tienes el artículo sobre cocinas pequeñas.'], ['Un clúster de empresas del mueble.']
  ])('lo puede decir una empresa: %s', (t) => expect(restoDeIA(t)).toBeNull());
  it('la oferta solo sobra si la sigue la pregunta, aunque esté en otro párrafo', () => {
    expect(limpiarTrozos(['Cuida tu piel.', OFERTA, '¿Te lo preparo?'])).toEqual([null, { borrar: true, fuera: [OFERTA], texto: '' }, { borrar: true, fuera: ['¿Te lo preparo?'], texto: '' }]);
    expect(limpiarTrozos([OFERTA, 'Llámanos.'])).toEqual([null, null]);
  });
  it('con formato: quita la frase entera o lo deja para una persona', () => {
    expect(limpiarHtml('Un <strong>buen</strong> plan. ¿Te lo preparo?', 'Un buen plan. ¿Te lo preparo?', ['¿Te lo preparo?'])).toBe('Un <strong>buen</strong> plan.');
    expect(limpiarHtml('Un plan. ¿Te lo <em>preparo</em>?', 'Un plan. ¿Te lo preparo?', ['¿Te lo preparo?'])).toBeNull();
    expect(limpiarHtml('Aquí tienes el artículo del clúster sobre <a href="/x/">vidrio</a>', 'x', [])).toBe('Aquí tienes el artículo sobre <a href="/x/">vidrio</a>');
  });
  it('la etiqueta: solo la de una IA, y se respeta lo demás', () => {
    expect(sinEtiquetaDeIA('/a/?utm_source=chatgpt.com#b')).toBe('/a/#b');
    expect(sinEtiquetaDeIA('/a/?p=3&amp;utm_source=chatgpt.com&amp;utm_medium=x')).toBe('/a/?p=3');
    expect(sinEtiquetaDeIA('/a/?utm_source=boletin')).toBeNull();
    expect(propiosConEtiqueta('<a href="https://www.a.es/x?utm_source=chatgpt.com">x</a><a href="https://b.es/?utm_source=chatgpt.com">y</a>', 'https://a.es/')).toHaveLength(1);
  });
});

const b = banco('webhab-restos-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(b.otraWeb);
const pide = (...rutas: string[]) => ({ pages: rutas.map((r) => ({ url: O + r })) });
describe('restos', () => {
  it('quita la charla y limpia el enlace; se ve antes, se comprueba y se deshace', async () => {
    b.web.pagina('/blog/', [relleno, relleno, `Cuida tu piel. ${OFERTA}`, '¿Te lo preparo?', `Mira <a href="${O}/contacto/?utm_source=chatgpt.com">cómo contactar</a> y <a href="https://otra.test/?utm_source=chatgpt.com">la guía</a>.`]);
    const antes = b.web.html('/blog/');
    const r = await b.prepara('restos', pide('/blog/'));
    expect(r.items[0]).toMatchObject({ status: 'preparado' });
    expect(b.web.html('/blog/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    const html = b.web.html('/blog/');
    expect(html).not.toMatch(/preparo|puedo hacerlo/);
    expect(html).toContain('Cuida tu piel.');
    expect(html).toContain(`href="${O}/contacto/"`);
    expect(html).toContain('https://otra.test/?utm_source=chatgpt.com');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/blog/')).toBe(antes);
  });
  it('en una página limpia no hace nada', async () => {
    b.web.pagina('/blog/', [relleno, OFERTA]);
    expect((await b.prepara('restos', pide('/blog/'))).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.escrituras).toBe(0);
  });
  it('si lo editan mientras tanto, no lo pisa', async () => {
    b.web.pagina('/blog/', [relleno, '¿Te lo redacto?']);
    const r = await b.prepara('restos', pide('/blog/'));
    b.web.pagina('/blog/', [relleno, '¿Te lo redacto? Llámanos hoy.']);
    await b.aprueba(r.id);
    expect(b.web.html('/blog/')).toContain('Llámanos hoy.');
  });
  it('en muchas páginas: lo cambia una vez en la plantilla', async () => {
    const w = await otraWebC(b);
    const rutas = ['/a/', '/b/', '/c/', '/d/', '/e/'];
    for (const x of rutas) w.pagina(x, [relleno]);
    w.plantillas = [{ id: 'pie', zona: 'pie', trozos: [{ tipo: 'p', html: `<a href="${O}/contacto/?utm_source=chatgpt.com">Contacto</a>` }] }];
    const r = await b.prepara('restos', pide(...rutas));
    expect(r.items.map((x) => x.status)).toEqual(['preparado', ...rutas.map(() => 'omitido')]);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.html('/c/')).toContain(`href="${O}/contacto/"`);
  });
});
