// El botón fijo de llamar o WhatsApp en el móvil: de dónde sale el número, cuándo no se pone y cómo se quita.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webSites } from '@/lib/db/schema';
import { diagnosticar } from '@/lib/web/diagnostico/reglas';
import { flota, llamables, visiblesDe, whatsappDe } from '@/lib/web/habilidades/comun/telefonos';
import { encargoDeWeb } from '@/lib/seo/tareas/web-brain';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-boton-test');
const TEL = '<a href="tel:+34977123456">977 123 456</a>';
const WA = '<a href="https://wa.me/34611222333">Escríbenos</a>';
const portada = (html: string) => b.web.pagina('/', [relleno, { tipo: 'p', html }]);
const pide = (mas: object = {}) => b.prepara('boton_contacto', { url: `${O}/`, ...mas });
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => {
  await b.otraWeb();
  await db.update(webSites).set({ env: { capacidades: ['copia.crear', 'boton_fijo'] } }).where(eq(webSites.id, b.site.id));
  portada(TEL);
});

describe('boton_contacto', () => {
  it('llama al teléfono de la web, se ve, y se deshace entero', async () => {
    const antes = b.web.html('/');
    const r = await pide();
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado' }] });
    expect(b.web.html('/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.boton).toEqual({ texto: 'Llamar', url: 'tel:+34977123456' });
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/')).toBe(antes);
  });
  it('si solo hay WhatsApp, usa ese', async () => {
    portada(WA);
    await b.aprueba((await pide()).id);
    expect(b.web.boton).toEqual({ texto: 'WhatsApp', url: 'https://wa.me/34611222333' });
  });
  it('sin número, o con dos y sin saber cuál, no adivina', async () => {
    portada('Hola');
    expect((await pide()).items[0]).toMatchObject({ status: 'manual' });
    portada(`${TEL} <a href="tel:977999888">977 999 888</a>`);
    expect((await pide()).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('ficha') });
    expect((await pide({ telefono: '977 999 888' })).items[0]).toMatchObject({ status: 'preparado' });
    expect((await pide({ telefono: '123' })).items[0]).toMatchObject({ status: 'manual' });
  });
  it('si la portada no lo lleva, lo busca en la página de contacto', async () => {
    portada('Hola');
    b.web.pagina('/contacto/', [relleno, { tipo: 'p', html: TEL }]);
    await b.aprueba((await pide()).id);
    expect(b.web.boton).toEqual({ texto: 'Llamar', url: 'tel:+34977123456' });
  });
  it('el WhatsApp de la portada va antes que un teléfono de la página de contacto', async () => {
    portada(WA);
    b.web.pagina('/contacto/', [relleno, { tipo: 'p', html: TEL }]);
    await b.aprueba((await pide()).id);
    expect(b.web.boton).toEqual({ texto: 'WhatsApp', url: 'https://wa.me/34611222333' });
  });
  it('si ya hay uno flotando, no pone otro', async () => {
    portada(`${TEL}<span class="joinchat">x</span>`);
    expect((await pide()).items[0]).toMatchObject({ status: 'comprobado', changes: [] });
    expect(b.web.escrituras).toBe(0);
  });
  it('si no sale en la página, lo quita', async () => {
    const r = await pide();
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replaceAll('kiju-boton-fijo', 'nada') });
    expect((await b.aprueba(r.id)).items[0].status).not.toBe('comprobado');
    expect(b.web.boton).toBeNull();
  });
});

describe('reglas', () => {
  it('lee los números que se pueden pulsar', () => {
    expect(llamables(`${TEL}<a href='tel:0034 611 222 333'>x</a>${TEL}<a href="tel:112">112</a>`)).toEqual(['977123456', '611222333']);
    expect(whatsappDe(`${WA}<a href="https://api.whatsapp.com/send?text=a&amp;phone=%2B34622333444">x</a>`)).toEqual(['611222333', '622333444']);
    expect(flota('<div class="ht-ctc ht-ctc-chat">')).toBe(true);
    expect(flota(TEL)).toBe(false);
    expect(flota('<p>Sin fastidios</p>')).toBe(false);
    expect(visiblesDe('<head><title>a</title></head><p>Fax: 977 12 34 57</p><!-- <p>600 111 222</p> --><footer><p>Tel. <b>977 12 34 56</b></p></footer><script>x="611222333"</script>')).toEqual(['977123456']);
    // Visto en muynoni.com: es una regla de Divi, no un botón.
    expect(flota('<style>.et_pb_image_sticky_phone{margin:0}.joinchat{}</style><i class="et_pb_image_sticky_phone">')).toBe(false);
    expect(flota('<a class="sticky-phone">')).toBe(true);
  });
  const pag = (n: number, html: string) => ({ url: `${O}/${n ? `p${n}/` : ''}`, vende: true, html: `<html><body><main><h1>Hola</h1>${html}</main></body></html>` });
  const sale = (ps: ReturnType<typeof pag>[]) => diagnosticar(ps, null, new Date('2027-01-01')).filter((f) => f.kind === 'web.sin_boton_contacto');
  it('avisa solo donde el teléfono es la forma de contactar', () => {
    expect(sale([pag(0, TEL), pag(1, TEL), pag(2, '')])).toHaveLength(1);
    expect(sale([pag(0, TEL), pag(1, ''), pag(2, '')])).toHaveLength(0);
    expect(sale([pag(0, TEL), pag(1, TEL), pag(2, '<div class="joinchat"></div>')])).toHaveLength(0);
  });
  it('la tarea la hace Brain', () => {
    const f = (kind: string) => ({ kind, url: null, evidence: {} }) as unknown as Parameters<typeof encargoDeWeb>[1][number];
    expect(encargoDeWeb('boton_contacto', [f('web.sin_boton_contacto')])).toEqual({ input: {}, paginas: 1 });
    expect(encargoDeWeb('boton_contacto', [f('web.sin_llamada')])).toBeNull();
  });
});
