import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { anioActual, ponerAnio } from '@/lib/web/habilidades/comun/anio';
import { banco, O, relleno } from './web-hab-banco';
import { receta } from './web-hab-plan';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const b = banco('webhab-pie-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => { w = await otraWebC(b); w.pagina('/', [relleno]); });
const HOY = anioActual();
const PIDE = { pie: true, url: `${O}/` };
const pon = (html: string) => { w.plantillas = [{ id: 'pie', zona: 'pie', trozos: [{ tipo: 'p', html }] }]; };

describe('pie', () => {
  it('pone el año, con copia antes, y se deshace entero', async () => {
    pon('&copy; 2019&ndash;2024 <strong>Reformas 2000</strong>');
    const antes = w.html('/');
    const r = await b.prepara('pie', PIDE);
    expect(w.html('/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.plantillas[0].trozos[0].html).toBe(`&copy; 2019&ndash;${HOY} <strong>Reformas 2000</strong>`);
    expect(w.copias).toEqual([0]);
    const n = w.escrituras;
    expect((await b.prepara('pie', PIDE)).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('al día') });
    expect(w.escrituras).toBe(n);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.html('/')).toBe(antes);
  });
  it('si lo pone el tema, a mano; si no hay año, nada', async () => {
    w.tema = '<p>© 2020 Ejemplo</p>';
    expect((await b.prepara('pie', PIDE)).items[0]).toMatchObject({ status: 'manual' });
    w.tema = '<p>© Ejemplo</p>';
    expect((await b.prepara('pie', PIDE)).items[0]).toMatchObject({ status: 'omitido' });
    expect(w.escrituras).toBe(0);
  });
  it('si el plugin no sabe hacer una copia, no se toca', async () => {
    w = await otraWebC(b, ['texto.sustituir@gutenberg']);
    w.pagina('/', [relleno]);
    pon('© 2021 Ejemplo');
    const r = await b.prepara('pie', PIDE);
    await b.aprueba(r.id);
    expect(w.plantillas[0].trozos[0].html).toBe('© 2021 Ejemplo');
  });
  it('si alguien edita el pie antes de publicar, no se toca', async () => {
    pon('© 2021 Ejemplo');
    const r = await b.prepara('pie', PIDE);
    pon('© 2021 Ejemplo SL');
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.plantillas[0].trozos[0].html).toBe('© 2021 Ejemplo SL');
  });
  it('sin una dirección con la que comprobarlo no empieza', () => expect(receta('pie').entradas({ pie: true })).toEqual([]));
  it.each([
    ['© 2019-2024 Ejemplo', '© 2019-2027 Ejemplo'],
    ['Copyright © 2024. Todos', 'Copyright © 2027. Todos'],
    ['&#169; <span class="y2020">2022</span>', '&#169; <span class="y2020">2027</span>'],
    ['© 1998 Ejemplo', '© 1998 Ejemplo'],
    ['© 1998 – 2020', '© 1998 – 2027'],
    ['© Ejemplo desde 2004', '© Ejemplo desde 2004'],
    ['© 2019-24 Ejemplo', '© 2019-24 Ejemplo'],
    ['© 2028', '© 2028'],
    ['© 2020 - Ejemplo', '© 2027 - Ejemplo'],
    ['Premio 2020', 'Premio 2020']
  ])('%s → %s', (de, a) => expect(ponerAnio(de, 2027)).toBe(a));
});
