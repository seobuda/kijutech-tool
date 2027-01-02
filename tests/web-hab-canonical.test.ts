import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-canonical-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(b.otraWeb);
const PIDE = { pages: [{ url: `${O}/cocinas/` }] };
const COCINAS = 'Diseñamos cocinas a medida con encimeras de cuarzo y muebles hechos en nuestro taller de Reus. Medimos el espacio, dibujamos el plano y montamos todo en pocos días para que puedas volver a cocinar cuanto antes sin tener la casa llena de polvo ni de cajas por medio durante semanas.';
const monta = (canonical: string | null = `${O}/banos/`) => { b.web.pagina('/cocinas/', [COCINAS], { canonical }); b.web.pagina('/banos/', [relleno]); };
describe('canonical', () => {
  it('la página pasa a señalarse a sí misma, solo tras aprobarlo, y se deshace entero', async () => {
    monta();
    const antes = b.web.html('/cocinas/');
    const r = await b.prepara('canonical', PIDE);
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado' }] });
    expect(b.web.escrituras).toBe(0);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/cocinas/')).toContain(`<link rel="canonical" href="${O}/cocinas/">`);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/cocinas/')).toBe(antes);
  });
  it('una copia que señala a la buena se queda como está', async () => {
    monta();
    b.web.paginas.get('/banos/')!.trozos = b.web.paginas.get('/cocinas/')!.trozos;
    expect((await b.prepara('canonical', PIDE)).items[0]).toMatchObject({ status: 'omitido', reason: expect.stringContaining('copia'), payload: { bien: true } });
  });
  it('si señala su dirección de antes, que vuelve a ella, se corrige', async () => {
    monta(`${O}/tratamientos/cocinas/`);
    b.web.redir.set('/tratamientos/cocinas/', `${O}/cocinas/`);
    const r = await b.prepara('canonical', PIDE);
    expect(r.items[0]).toMatchObject({ status: 'preparado', doubtful: false });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/cocinas/')).toContain(`<link rel="canonical" href="${O}/cocinas/">`);
  });
  it('una copia que señala la dirección vieja de la buena pasa a señalar la nueva', async () => {
    monta(`${O}/banos-antes/`);
    b.web.redir.set('/banos-antes/', `${O}/banos/`);
    b.web.paginas.get('/banos/')!.trozos = b.web.paginas.get('/cocinas/')!.trozos;
    const r = await b.prepara('canonical', PIDE);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/cocinas/')).toContain(`<link rel="canonical" href="${O}/banos/">`);
  });
  it('si ya se señala a sí misma, no hay nada que hacer', async () => {
    monta(`${O}/cocinas/`);
    expect((await b.prepara('canonical', PIDE)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.escrituras).toBe(0);
  });
  it('si lo pone el tema o hay dos, a una persona', async () => {
    monta(null);
    b.web.pinta = (p, html) => ({ status: 200, html: p === '/cocinas/' ? html.replace('</head>', `<link rel="canonical" href="${O}/banos/"></head>`) : html });
    expect((await b.prepara('canonical', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('tema') });
    await b.otraWeb();
    monta();
    b.web.pinta = (p, html) => ({ status: 200, html: p === '/cocinas/' ? html.replace('</head>', `<link rel="canonical" href="${O}/x/"></head>`) : html });
    expect((await b.prepara('canonical', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('dos plugins') });
  });
  it('si no puede abrir la que señala, no decide; si no existe, la corrige', async () => {
    monta();
    b.web.fuera.set(`${O}/banos/`, { status: 503 });
    expect((await b.prepara('canonical', PIDE)).items[0]).toMatchObject({ status: 'manual' });
    await b.otraWeb();
    monta(`${O}/borrada/`);
    expect((await b.prepara('canonical', PIDE)).items[0]).toMatchObject({ status: 'preparado' });
  });
  it('si alguien cambia su SEO mientras tanto, no lo pisa', async () => {
    monta();
    const r = await b.prepara('canonical', PIDE);
    b.web.paginas.get('/cocinas/')!.canonical = `${O}/otra/`;
    await b.aprueba(r.id);
    expect(b.web.html('/cocinas/')).toContain(`href="${O}/otra/"`);
  });
});
