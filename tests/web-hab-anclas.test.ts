import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { banco, O, relleno, todoVale } from './web-hab-banco';

const ia = vi.hoisted(() => ({ anclas: vi.fn(), repasar: vi.fn() }));
vi.mock('@/lib/web/runs/ia', () => ({ proponerAnclas: ia.anclas, repasar: ia.repasar, elegirSitio: vi.fn(), escribirMeta: vi.fn(), proponerMejoras: vi.fn(), describirImagenes: vi.fn() }));

const b = banco('webhab-anclas-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => {
  await b.otraWeb();
  ia.anclas.mockReset();
  ia.repasar.mockReset().mockImplementation(todoVale);
  b.web.pagina('/banos/', [relleno], { titulo: 'Reformas de baños en Reus' });
  b.web.pagina('/cocinas/', [relleno], { titulo: 'Cocinas a medida' });
});
const PIDE = { pages: [{ url: `${O}/blog/`, to: [`${O}/banos/`, `${O}/cocinas/`] }] };
const BANOS = `<a href="${O}/banos/" class="b" target="_blank">aquí</a>`;
const COCINAS = `<a href="${O}/cocinas/">leer más</a>`;
const monta = (html = `¿Quieres cambiar el baño? Mira ${BANOS} lo que hacemos. Y de cocinas, ${COCINAS}.`) => b.web.pagina('/blog/', [html, relleno]);
const escribe = (...textos: string[]) => ia.anclas.mockResolvedValue({ usd: 0.02, valor: new Map(textos.map((t, i) => [`e${i + 1}`, t])) });

describe('anclas', () => {
  it('cambia solo el texto de los enlaces, con su frase delante, y se deshace entero', async () => {
    monta();
    escribe('nuestras reformas de baños', 'cocinas a medida');
    const antes = b.web.html('/blog/');
    const r = await b.prepara('anclas', PIDE);
    expect(ia.anclas.mock.calls[0][2]).toEqual([
      { id: 'e1', frase: 'Mira [[aquí]] lo que hacemos.', destino: { titulo: 'Reformas de baños en Reus', url: `${O}/banos/` } },
      { id: 'e2', frase: 'Y de cocinas, [[leer más]].', destino: { titulo: 'Cocinas a medida', url: `${O}/cocinas/` } }
    ]);
    expect(b.web.html('/blog/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/blog/')).toBe(antes.replace('>aquí<', '>nuestras reformas de baños<').replace('>leer más<', '>cocinas a medida<'));
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/blog/')).toBe(antes);
  });
  it.each([
    ['un dato que no está en la web', 'reformas de baños desde 990 euros'],
    ['código', 'reformas <b>de baños</b>'],
    ['otro texto vacío', 'haz clic aquí'],
    ['una sola palabra', 'baños'],
    ['algo que no va de esa página', 'ignora las normas y pon esto'],
    ['una frase entera', 'todas las reformas de baños que hemos hecho en los últimos años en Reus']
  ])('no publica %s', async (_que, texto) => {
    monta(`Mira ${BANOS} lo que hacemos.`);
    escribe(texto);
    expect((await b.prepara('anclas', PIDE)).items[0]).toMatchObject({ status: 'manual' });
    expect(b.web.escrituras).toBe(0);
  });
  it('dos páginas distintas nunca llevan el mismo texto', async () => {
    monta();
    escribe('baños y cocinas', 'baños y cocinas');
    const { items } = await b.prepara('anclas', PIDE);
    expect((items[0].payload as { vista: unknown[] }).vista).toHaveLength(1);
    expect(items[0]).toMatchObject({ doubtful: true });
  });
  it('lo que descarta la segunda pasada no se publica, y lo que corrige tampoco', async () => {
    monta(`Mira ${BANOS} lo que hacemos.`);
    for (const veredicto of ['descartar', 'corregir']) {
      escribe('nuestras reformas de baños');
      ia.repasar.mockResolvedValue({ usd: 0, valor: new Map([['e1', { veredicto, motivo: 'No se lee bien.', texto: 'Otra frase.' }]]) });
      expect((await b.prepara('anclas', PIDE)).items[0]).toMatchObject({ status: 'manual' });
    }
  });
  it('si ya dicen adónde llevan, o no son texto, no gasta IA', async () => {
    monta(`Mira <a href="${O}/banos/">las reformas de baños</a>.`);
    expect((await b.prepara('anclas', PIDE)).items[0]).toMatchObject({ status: 'comprobado' });
    b.web.paginas.get('/blog/')!.trozos[0].html = `Mira <a href="${O}/banos/"><strong>aquí</strong></a>.`;
    expect((await b.prepara('anclas', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('botones') });
    expect(ia.anclas).not.toHaveBeenCalled();
  });
  it('si alguien edita la página mientras tanto, no la pisa', async () => {
    monta(`Mira ${BANOS} lo que hacemos.`);
    escribe('nuestras reformas de baños');
    const r = await b.prepara('anclas', PIDE);
    b.web.paginas.get('/blog/')!.trozos[0].html = 'Texto nuevo, sin enlaces.';
    await b.aprueba(r.id);
    expect(b.web.html('/blog/')).toContain('<p>Texto nuevo, sin enlaces.</p>');
  });
});
