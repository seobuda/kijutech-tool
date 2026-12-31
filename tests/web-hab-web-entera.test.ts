// Lo que se ve en toda la web o se hace con código: migas, medir contactos y versiones en otros idiomas.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webSites } from '@/lib/db/schema';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-entera-test');
const capaces = (capacidades: string[]) => db.update(webSites).set({ env: { capacidades } }).where(eq(webSites.id, b.site.id));
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => {
  await b.otraWeb();
  await capaces(['copia.crear', 'migas.poner', 'medicion.contactos', 'hreflang']);
  b.web.pagina('/', [relleno]);
  b.web.pagina('/banos/', [relleno], { titulo: 'Baños' });
});

describe.each([
  ['migas', `${O}/banos/`, '/banos/', 'kiju-migas'],
  ['medir_contactos', `${O}/`, '/', 'kijutech-medicion']
] as const)('%s', (key, url, path, marca) => {
  it('lo pone con copia previa, se ve y se deshace entero', async () => {
    const antes = b.web.html(path);
    const r = await b.prepara(key, { url });
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado' }] });
    expect(b.web.html(path)).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.copias).toEqual([0]);
    expect(b.web.html(path)).toContain(marca);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html(path)).toBe(antes);
  });
  it('si ya está puesto, no toca nada', async () => {
    b.web.migas = b.web.medicion = true;
    expect((await b.prepara(key, { url })).items[0]).toMatchObject({ status: 'comprobado', changes: [] });
    expect(b.web.escrituras).toBe(0);
  });
  it('si no sale en la página pública, lo dice', async () => {
    const r = await b.prepara(key, { url });
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replaceAll(marca, 'nada') });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
  });
  it('si alguien lo cambia mientras tanto, no lo pisa', async () => {
    const r = await b.prepara(key, { url });
    b.web.migas = b.web.medicion = true;
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta', changes: [] });
  });
  it('sin copia de seguridad no se toca', async () => {
    const r = await b.prepara(key, { url });
    await capaces(['migas.poner', 'medicion.contactos']);
    expect((await b.aprueba(r.id)).estado).toBe('pausada');
    expect(b.web.escrituras).toBe(0);
  });
});

describe('migas: cuándo no', () => {
  it('las pone otro, o ya se ven en la página', async () => {
    b.web.migasDe = 'yoast';
    expect((await b.prepara('migas', { url: `${O}/banos/` })).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('Yoast') });
    b.web.migasDe = null;
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replace('<main>', '<main><div class="breadcrumbs">Inicio</div>') });
    expect((await b.prepara('migas', { url: `${O}/banos/` })).items[0]).toMatchObject({ status: 'comprobado' });
  });
  it('una clase del body no cuenta, y en la portada no se puede comprobar', async () => {
    b.web.pinta = (_p, html) => ({ status: 200, html: html.replace('<body>', '<body class="has-breadcrumbs">') });
    expect((await b.prepara('migas', { url: `${O}/banos/` })).items[0]).toMatchObject({ status: 'preparado' });
    expect((await b.prepara('migas', { url: `${O}/` })).items[0]).toMatchObject({ status: 'manual' });
  });
});
it('medir contactos avisa si no hay Tag Manager', async () => {
  expect((await b.prepara('medir_contactos', { url: `${O}/` })).items[0]).toMatchObject({ doubtful: true, reason: expect.stringContaining('Tag Manager') });
  b.web.pinta = (_p, html) => ({ status: 200, html: `${html}<script>gtm('GTM-ABC123')</script>` });
  expect((await b.prepara('medir_contactos', { url: `${O}/` })).items[0]).toMatchObject({ doubtful: false });
});

describe('hreflang', () => {
  const PIDE = { grupos: [{ idiomas: [{ codigo: 'es', url: `${O}/banos/` }, { codigo: 'CA', url: `${O}/ca/banys/` }, { codigo: 'en_gb', url: `${O}/en/bathrooms/` }, { codigo: 'x-default', url: `${O}/banos/` }] }] };
  const TODAS = ['/banos/', '/ca/banys/', '/en/bathrooms/'];
  beforeEach(() => { for (const p of TODAS.slice(1)) b.web.pagina(p, [relleno]); });
  const html = () => TODAS.map((p) => b.web.html(p));
  it('todas señalan a todas, y se deshace entero', async () => {
    const antes = html();
    const r = await b.prepara('hreflang', PIDE);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    for (const p of TODAS) expect(b.web.paginas.get(p)!.idiomas).toEqual([{ codigo: 'es', url: `${O}/banos/` }, { codigo: 'ca', url: `${O}/ca/banys/` }, { codigo: 'en-GB', url: `${O}/en/bathrooms/` }, { codigo: 'x-default', url: `${O}/banos/` }]);
    expect((await b.prepara('hreflang', PIDE)).items[0]).toMatchObject({ status: 'comprobado', changes: [] });
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(html()).toEqual(antes);
  });
  it('si en una no se ve, lo dice y señala cuál', async () => {
    const r = await b.prepara('hreflang', PIDE);
    b.web.pinta = (p, h) => (p === '/en/bathrooms/' ? { status: 200, html: h.replace(/<link rel="alternate"[^>]*>/g, '') } : { status: 200, html: h });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta', reason: expect.stringContaining('/en/bathrooms/') });
  });
  it('si una está ocupada se repite entera, sin dejar la primera sin poner', async () => {
    const r = await b.prepara('hreflang', PIDE);
    let van = 0;
    b.web.averia = (ruta) => (ruta === '/operar' && ++van === 2 ? { status: 409, body: JSON.stringify({ code: 'kiju_ocupada', message: 'x' }) } : null);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    for (const p of TODAS) expect(b.web.paginas.get(p)!.idiomas).toHaveLength(4);
  });
  it('si una ha cambiado, no queda ninguna a medias', async () => {
    const r = await b.prepara('hreflang', PIDE);
    b.web.paginas.get('/en/bathrooms/')!.idiomas = [{ codigo: 'en', url: `${O}/en/bathrooms/` }];
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta', changes: [{ deshecho: true }, { deshecho: true }] });
    expect(b.web.paginas.get('/banos/')!.idiomas).toBeNull();
  });
  it.each([
    ['los pone otro plugin', () => { b.web.pinta = (_p, h) => ({ status: 200, html: h.replace('</head>', `<link rel="alternate" hreflang="es" href="${O}/x/"></head>`) }); }, 'otro plugin'],
    ['una no está publicada', () => { b.web.paginas.get('/ca/banys/')!.estado = 'draft'; }, 'publicada'],
    ['una está oculta', () => { b.web.paginas.get('/ca/banys/')!.noindex = true; }, 'oculta'],
    ['una señala a otra como buena', () => { b.web.paginas.get('/ca/banys/')!.canonical = `${O}/banos/`; }, 'la buena']
  ])('no actúa si %s', async (_q, prepara, motivo) => {
    prepara();
    expect((await b.prepara('hreflang', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining(motivo) });
    expect(b.web.escrituras).toBe(0);
  });
  it.each([
    ['código inventado', { codigo: 'español', url: `${O}/ca/banys/` }],
    ['idioma repetido', { codigo: 'es', url: `${O}/ca/banys/` }],
    ['misma página', { codigo: 'ca', url: `${O}/banos/` }],
    ['otra web', { codigo: 'ca', url: 'https://otra.test/banys/' }]
  ])('no actúa con %s', async (_q, otra) => {
    expect((await b.prepara('hreflang', { grupos: [{ idiomas: [{ codigo: 'es', url: `${O}/banos/` }, otra] }] })).items[0]).toMatchObject({ status: 'manual' });
  });
});
