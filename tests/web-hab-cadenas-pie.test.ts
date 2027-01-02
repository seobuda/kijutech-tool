// Un enlace con rodeo en el pie sale en todas las páginas: se cambia una vez, en la plantilla.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { banco, O, relleno } from './web-hab-banco';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const b = banco('webhab-cadenas-pie-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => {
  w = await otraWebC(b);
  w.pagina('/', [relleno]);
  w.pagina('/banos/', [relleno]);
  w.redir.set('/antigua/', `${O}/banos/`);
});
const pie = (...rutas: string[]) => { w.plantillas = [{ id: 'pie', zona: 'pie', trozos: [{ tipo: 'p', html: rutas.map((r) => `<a href="${O}${r}">Baños</a>`).join(' ') }] }]; };
const PIDE = { pages: [{ url: `${O}/`, from: [`${O}/antigua/`], fijo: true }] };

describe('enlaces con rodeo en la cabecera y el pie', () => {
  it('cambia el enlace en la plantilla, lo comprueba y se deshace', async () => {
    pie('/antigua/', '/contacto/');
    const antes = w.html('/');
    const r = await b.prepara('cadenas', PIDE);
    expect(r.items[0].payload).toMatchObject({ vista: [{ etiqueta: 'Enlace directo en el pie', despues: `${O}/banos/` }] });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.html('/')).toContain(`href="${O}/banos/"`);
    expect(w.html('/')).toContain(`href="${O}/contacto/"`);
    expect(w.copias).toHaveLength(1);
    await b.deshace(r.id);
    expect(w.html('/')).toBe(antes);
  });
  it('si el pie ya va directo y el rodeo es del tema, no culpa al pie', async () => {
    w.redir.clear();
    pie('/banos/');
    w.tema = `<a href="${O}/banos">Baños</a>`;
    expect((await b.prepara('cadenas', { pages: [{ url: `${O}/`, from: [`${O}/banos`], fijo: true }] })).items[0].reason ?? '').not.toContain('plantilla');
    expect(w.escrituras).toBe(0);
  });
  it('si lo pone el menú o el tema, lo dice y no toca nada', async () => {
    w.tema = `<a href="${O}/antigua/">Baños</a>`;
    expect((await b.prepara('cadenas', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('menú o el tema') });
    expect(w.escrituras).toBe(0);
  });
  it('si la dirección antigua acaba en la portada, decide una persona', async () => {
    w.redir.set('/antigua/', `${O}/`);
    pie('/antigua/');
    expect((await b.prepara('cadenas', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('portada') });
  });
});
