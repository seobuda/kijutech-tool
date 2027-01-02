// Un enlace roto del pie sale en todas las páginas: se arregla una vez, en la plantilla.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { banco, O, relleno } from './web-hab-banco';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const b = banco('webhab-rotas-pie-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => { w = await otraWebC(b); });
const pie = (ruta: string) => { w.plantillas = [{ id: 'pie', zona: 'pie', trozos: [{ tipo: 'p', html: `<a href="${O}${ruta}">SERVICIOS</a>` }] }]; };

describe('direcciones rotas enlazadas desde el pie', () => {
  it('pone la redirección, cambia el enlace del pie y se deshace todo', async () => {
    w.pagina('/', [relleno]);
    w.pagina('/reformas-banos/', [relleno]);
    pie('/servicios/reformas-banos/');
    const antes = w.html('/');
    const r = await b.prepara('rotas', { pages: [{ url: `${O}/servicios/reformas-banos/`, desde: [`${O}/`] }] });
    expect(r.items[0]).toMatchObject({ status: 'preparado', payload: { vista: [{ etiqueta: 'Redirección' }, { etiqueta: 'Enlace en el pie', despues: '/reformas-banos/' }] } });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.plantillas[0].trozos[0].html).toContain(`href="${O}/reformas-banos/"`);
    await b.deshace(r.id);
    expect(w.html('/')).toBe(antes);
  });
  it('cada trabajo lee las plantillas de nuevo, aunque la conexión sea la misma', async () => {
    w.pagina('/', [relleno]);
    w.pagina('/reformas-banos/', [relleno]);
    pie('/otra/');
    const PIDE = { pages: [{ url: `${O}/servicios/reformas-banos/`, desde: [`${O}/`] }] };
    expect((await b.prepara('rotas', PIDE)).items[0].payload).toMatchObject({ vista: [{ etiqueta: 'Redirección' }] });
    pie('/servicios/reformas-banos/');
    expect((await b.prepara('rotas', PIDE)).items[0].payload).toMatchObject({ vista: [{ etiqueta: 'Redirección' }, { etiqueta: 'Enlace en el pie' }] });
  });
  it('sin una página parecida dice dónde está el enlace y pregunta', async () => {
    w.pagina('/', [relleno]);
    pie('/zzz-antigua/');
    const r = await b.prepara('rotas', { pages: [{ url: `${O}/zzz-antigua/`, desde: [`${O}/`] }] });
    expect(r.items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('«SERVICIOS» está en el pie') });
  });
});
