import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { banco, O, relleno } from './web-hab-banco';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const b = banco('webhab-imagenes-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
const de = (n: string) => `${O}/wp-content/uploads/${n}`;
beforeEach(async () => {
  w = await otraWebC(b);
  w.pagina('/a/', [relleno]);
  w.medios = [
    { id: 7, url: de('obra.jpg'), kb: 1800, ahorra: 0.8, usado: ['/a/'] },
    { id: 8, url: de('plano.png'), kb: 400, ahorra: 0.05, usado: ['/a/'] },
    { id: 9, url: de('baile.png'), kb: 900, ahorra: 0.9, usado: ['/a/'], fija: true },
    { id: 10, url: de('otra.jpg'), kb: 700, ahorra: 0.5, usado: ['/b/'] }
  ];
});
const medio = (id: number) => ({ medios: [{ id, url: w.medios.find((m) => m.id === id)!.url, kb: 1 }] });

describe('imagenes', () => {
  it('una entrada por imagen: dice cuánto ahorra, la cambia y la repone', async () => {
    const r = await b.prepara('imagenes', medio(7));
    expect((r.items[0].payload as { vista: unknown[] }).vista).toEqual([{ etiqueta: 'obra.jpg', antes: '1800 KB', despues: '360 KB' }]);
    expect(w.medios[0].kb).toBe(1800);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.medios[0].kb).toBe(360);
    const n = w.escrituras;
    expect((await b.prepara('imagenes', medio(7))).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('Ya pesa') });
    expect(w.escrituras).toBe(n);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.medios[0].kb).toBe(1800);
  });
  it('la que sale en dos páginas se aligera una vez, y ninguna se queda a medias', async () => {
    w.pagina('/b/', [relleno]);
    w.medios = [{ id: 7, url: de('logo.png'), kb: 900, ahorra: 0.5, usado: ['/a/', '/b/'] }, { id: 8, url: de('b.jpg'), kb: 600, ahorra: 0.5, usado: ['/b/'] }];
    const r = await b.prepara('imagenes', { pages: [{ url: `${O}/a/` }, { url: `${O}/b/` }] });
    expect((await b.aprueba(r.id)).items.map((i) => i.status)).toEqual(['comprobado', 'comprobado']);
    expect(w.medios.map((m) => m.kb)).toEqual([450, 300]);
    w.medios = [{ id: 7, url: de('logo.png'), kb: 900, ahorra: 0.5, usado: ['/a/', '/b/'] }];
    expect((await b.prepara('imagenes', { pages: [{ url: `${O}/a/` }, { url: `${O}/b/` }] })).items.map((i) => i.status)).toEqual(['preparado', 'omitido']);
  });
  it('por página: solo las suyas, y avisa de la que no se puede', async () => {
    const r = await b.prepara('imagenes', { pages: [{ url: `${O}/a/` }] });
    expect(r.items[0]).toMatchObject({ doubtful: true });
    expect((r.items[0].payload as { peticiones: unknown[] }).peticiones).toHaveLength(1);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.medios.map((m) => m.kb)).toEqual([360, 400, 900, 700]);
  });
  it('no toca la que ya está bien ni la que se estropearía', async () => {
    expect((await b.prepara('imagenes', medio(8))).items[0]).toMatchObject({ status: 'comprobado' });
    expect((await b.prepara('imagenes', medio(9))).items[0]).toMatchObject({ status: 'manual' });
    expect(w.escrituras).toBe(0);
  });
  it('si suben otra en su lugar antes de publicar, no se toca', async () => {
    const r = await b.prepara('imagenes', medio(7));
    w.medios[0].kb = 1500;
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.medios[0].kb).toBe(1500);
  });
});
