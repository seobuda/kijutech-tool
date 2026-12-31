// El teléfono bueno en toda la web: cambia solo lo que se lee y lo que llama, y se deshace entero.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cambiarNumero, cuantas, nueve } from '@/lib/web/habilidades/marca/contacto/numero';
import { banco, O, relleno } from './web-hab-banco';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const [V, N] = ['977111222', '977333444'];
describe('cambiar un número', () => {
  it.each([
    ['977 11 12 22', '977 33 34 44'],
    ['+34 977.111.222', '+34 977.333.444'],
    ['977&nbsp;111&nbsp;222', '977&nbsp;333&nbsp;444'],
    ['<a href="tel:+34977111222">Llama</a>', '<a href="tel:+34977333444">Llama</a>'],
    ['<a href="https://wa.me/34977111222?text=Hola">WhatsApp</a>', '<a href="https://wa.me/34977333444?text=Hola">WhatsApp</a>']
  ])('%s', (antes, despues) => expect(cambiarNumero(antes, V, N).html).toBe(despues));
  it.each(['<img src="/fotos/977111222.jpg">', '<a href="/ref/977111222">ver</a>', '1977111222', '9771112223', '977111222-3', '/977111222'])('no toca %s', (x) => expect(cambiarNumero(x, V, N)).toEqual({ html: x, veces: 0 }));
  it('no cuenta lo que nadie ve', () => expect(cuantas(`<script>"${V}"</script><!-- ${V} --><p>${V}</p>`, V)).toBe(1));
  it('solo números de aquí', () => expect([nueve('+34 977 11 12 22'), nueve('0033 1 42 68 53 00'), nueve(null)]).toEqual([V, null, null]));
});

const b = banco('webhab-contacto-test');
beforeAll(b.montar);
afterAll(b.limpiar);
let w: WebFalsaC;
beforeEach(async () => { w = await otraWebC(b); });
const PIDE = { url: `${O}/`, viejo: '977 111 222', nuevo: '+34977333444', pages: [{ url: `${O}/contacto/` }, { url: `${O}/blog/` }] };
const monta = () => {
  b.web.pagina('/', [relleno]);
  b.web.pagina('/contacto/', [`Llámanos al <a href="tel:977111222">977 11 12 22</a>.`, relleno]);
  b.web.pagina('/blog/', [relleno]);
};
describe('contacto', () => {
  it('la cabecera y el pie, una sola vez para toda la web', async () => {
    monta();
    w.paginas.get('/contacto/')!.trozos[0].html = 'Escríbenos.';
    w.plantillas = [{ id: 'pie', zona: 'pie', trozos: [{ tipo: 'p', html: 'Tel. 977.111.222' }] }];
    const r = await b.prepara('contacto', PIDE);
    expect(r.items.map((i) => i.status)).toEqual(['preparado', 'omitido', 'omitido']);
    const a = await b.aprueba(r.id);
    expect(a.items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.html('/blog/')).toContain('Tel. 977.333.444');
    expect(w.copias).toEqual([0]);
  });
  it('se ve antes, cambia el texto y el enlace, y se deshace', async () => {
    monta();
    const antes = b.web.html('/contacto/');
    const r = await b.prepara('contacto', PIDE);
    expect(r.estado).toBe('lista');
    expect(b.web.html('/contacto/')).toBe(antes);
    const it1 = r.items.find((i) => i.url?.endsWith('/contacto/'))!;
    expect(it1).toMatchObject({ status: 'preparado', doubtful: true, reason: expect.stringContaining('medir llamadas') });
    expect(r.items.filter((i) => i !== it1).every((i) => i.status === 'omitido')).toBe(true);
    const a = await b.aprueba(r.id);
    expect(a.items.find((i) => i.url?.endsWith('/contacto/'))).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/contacto/')).toContain('<a href="tel:977333444">977 33 34 44</a>');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/contacto/')).toBe(antes);
  });
  it('si lo pone el tema, lo dice y no toca nada', async () => {
    monta();
    b.web.paginas.get('/contacto/')!.trozos[0].html = 'Escríbenos.';
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replace('</main>', `</main><footer>977 11 12 22</footer>`) });
    const r = await b.prepara('contacto', PIDE);
    expect(r.items.find((i) => i.label.includes('cabecera'))).toMatchObject({ status: 'manual' });
    expect(b.web.escrituras).toBe(0);
  });
  it('sin un número bueno claro, no empieza', async () => {
    monta();
    await expect(b.prepara('contacto', { ...PIDE, nuevo: 'por confirmar' })).rejects.toThrow();
  });
});
