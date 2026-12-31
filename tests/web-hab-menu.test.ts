import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webSites } from '@/lib/db/schema';
import { banco, O, relleno } from './web-hab-banco';
import { principal } from '@/lib/web/habilidades/estructura/menu/habilidad';
import type { MenuFalso } from './web-runs-sim';

const ia = vi.hoisted(() => ({ menu: vi.fn() }));
vi.mock('@/lib/web/runs/ia', async (original) => ({ ...(await original<object>()), ordenarMenu: ia.menu }));

const b = banco('webhab-menu-test');
beforeAll(b.montar);
afterAll(b.limpiar);
const crea = (n: number): MenuFalso => ({ id: 900, nombre: 'Principal', ubicaciones: ['primary'], elementos: [['Inicio', '/'], ['Servicios', '/servicios/'], ['Blog', '/blog/'], ['Contacto', '/contacto/'], ['Equipo', '/equipo/'], ['Obras', '/obras/'], ['Zonas', '/zonas/']].slice(0, n).map(([texto, u], i) => ({ id: 901 + i, texto, url: O + u, padre: null })) });
beforeEach(async () => {
  await b.otraWeb();
  await db.update(webSites).set({ env: { capacidades: ['copia.crear', 'menu.anadir', 'menu.editar'] } }).where(eq(webSites.id, b.site.id));
  ia.menu.mockReset();
  for (const [p, titulo] of [['/', 'Portada'], ['/servicios/', 'Servicios'], ['/blog/', 'Blog'], ['/contacto/', 'Contacto'], ['/equipo/', 'Equipo'], ['/obras/', 'Obras'], ['/zonas/', 'Zonas'], ['/banos/', 'Reformas de baños'], ['/cocinas/', 'Cocinas a medida']]) b.web.pagina(p, [relleno], { titulo });
  b.web.menus = [crea(4)];
});
const PIDE = { url: `${O}/`, paginas: [{ url: `${O}/banos/` }, { url: `${O}/cocinas/` }] };
const dice = (anadir: unknown[], arreglos: unknown[] = []) => ia.menu.mockResolvedValue({ usd: 0.02, valor: { anadir, arreglos } });
const BANOS = { pagina: 'p1', texto: 'Baños', dentro: 'm2', despues_de: null };
const item = async (input: Record<string, unknown> = PIDE) => (await b.prepara('menu', input)).items[0];

describe('cuál es el menú de la cabecera', () => {
  const m = (id: number, ubicaciones: string[] = []) => ({ objeto: { tipo: 'menu', id } as never, nombre: `M${id}`, ubicaciones, hash: 'h', elementos: [1, 2].map((n) => ({ id: id + n, texto: 'x', url: `${O}/`, padre: null })) });
  const pinta = (id: number) => `<li class="menu-item menu-item-${id + 1}">a</li><li class="menu-item-${id + 2} menu-item">b</li>`;
  it('de varios, el que se ve antes del pie', () => {
    expect(principal([m(100), m(200)], null)).toBeNull();
    expect(principal([m(100), m(200)], `<nav>${pinta(200)}</nav><footer>${pinta(100)}</footer>`)?.nombre).toBe('M200');
  });
  it('si la cabecera es del maquetador, ninguno: ni el del pie ni uno antiguo', () => {
    expect(principal([m(100, ['primary']), m(200)], `<nav class="e-n-menu"><a>x</a></nav><footer>${pinta(200)}</footer>`)).toBeNull();
    // 101 no es 1010.
    expect(principal([m(100)], '<li class="menu-item menu-item-1010">a</li>')).toBeNull();
  });
  it('dos a la vista: manda la ubicación', () => {
    expect(principal([m(100, ['top']), m(200, ['primary-menu'])], pinta(100) + pinta(200))?.nombre).toBe('M200');
    expect(principal([m(100), m(200)], pinta(100) + pinta(200))).toBeNull();
  });
});

describe('menu', () => {
  it('añade una dentro de su grupo, corrige la que redirige y se deshace entero', async () => {
    b.web.menus[0].elementos[2].url = `${O}/noticias/`;
    b.web.redir.set('/noticias/', `${O}/blog/`);
    dice([BANOS, { pagina: 'p2', texto: 'Cocinas', dentro: null, despues_de: 'm2' }]);
    const antes = b.web.html('/');
    const r = await b.prepara('menu', PIDE);
    // Un menú clásico solo admite un elemento nuevo por petición: el otro se dice.
    expect(r.items[0]).toMatchObject({ status: 'preparado', doubtful: true, reason: expect.stringContaining('«Cocinas» también cabe') });
    expect(b.web.html('/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.copias).toEqual([0]);
    expect(b.web.menus[0].elementos.map((e) => [e.texto, e.url.replace(O, ''), e.padre])).toEqual([['Inicio', '/', null], ['Servicios', '/servicios/', null], ['Baños', '/banos/', 902], ['Blog', '/blog/', null], ['Contacto', '/contacto/', null]]);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/')).toBe(antes);
  });
  it('en un menú de bloques caben dos', async () => {
    b.web.menus = [{ ...crea(4), bloques: true, elementos: crea(4).elementos.map((e, i) => ({ ...e, id: `n${i}` })) }];
    dice([BANOS, { pagina: 'p2', texto: 'Cocinas', dentro: null, despues_de: 'm3' }]);
    const r = await b.prepara('menu', PIDE);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.menus[0].elementos).toHaveLength(6);
  });
  it('nunca pasa de siete arriba', async () => {
    b.web.menus = [crea(7)];
    dice([{ pagina: 'p1', texto: 'Baños', dentro: null, despues_de: 'm2' }]);
    expect(await item()).toMatchObject({ status: 'manual', reason: expect.stringContaining('buen sitio') });
    dice([BANOS]);
    expect(await item()).toMatchObject({ status: 'preparado' });
  });
  it.each([
    ['un teléfono', { ...BANOS, texto: 'Baños 611 222 333' }],
    ['una promesa', { ...BANOS, texto: 'Los mejores baños' }],
    ['código', { ...BANOS, texto: '<b>Baños</b>' }],
    ['algo que no va de esa página', { ...BANOS, texto: 'Compra ya' }],
    ['una página que nadie pidió', { ...BANOS, pagina: 'p9' }],
    ['un sitio que no existe', { ...BANOS, dentro: 'm99' }],
    ['un texto que ya está', { ...BANOS, texto: 'Blog' }]
  ])('no publica %s', async (_que, a) => {
    dice([a]);
    expect(await item()).toMatchObject({ status: 'manual' });
    expect(b.web.escrituras).toBe(0);
  });
  it('si la IA no ve ninguna que haga falta, lo da por bueno; si no contesta, no', async () => {
    dice([]);
    expect(await item()).toMatchObject({ status: 'comprobado', changes: [] });
    ia.menu.mockResolvedValue({ usd: 0, valor: null });
    expect(await item()).toMatchObject({ status: 'manual' });
  });
  it('un elemento roto va a la página que trata de lo mismo, o a una persona', async () => {
    b.web.menus[0].elementos.push({ id: 950, texto: 'Cocinas', url: `${O}/cocinas-2019/`, padre: null });
    ia.menu.mockImplementation(async (_q: unknown, p: { rotos: string[]; paginas: { id: string; ruta: string }[] }) => ({ usd: 0, valor: { arreglos: [{ elemento: p.rotos[0], pagina: p.paginas.find((x) => x.ruta === '/cocinas/')!.id }] } }));
    const r = await b.prepara('menu', { url: `${O}/` });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.menus[0].elementos.at(-1)).toMatchObject({ texto: 'Cocinas', url: `${O}/cocinas/` });
    await b.deshace(r.id);
    ia.menu.mockImplementation(async (_q: unknown, p: { rotos: string[]; paginas: { id: string; ruta: string }[] }) => ({ usd: 0, valor: { arreglos: [{ elemento: p.rotos[0], pagina: p.paginas.find((x) => x.ruta === '/contacto/')!.id }] } }));
    expect(await item({ url: `${O}/` })).toMatchObject({ status: 'manual', reason: expect.stringContaining('no existe') });
  });
  it('si ya están, si lleva a la portada o si no hay un menú claro, no gasta IA', async () => {
    expect(await item({ url: `${O}/`, paginas: [{ url: `${O}/blog` }] })).toMatchObject({ status: 'comprobado' });
    b.web.redir.set('/blog/', `${O}/`);
    expect(await item({ url: `${O}/` })).toMatchObject({ status: 'manual', reason: expect.stringContaining('Blog') });
    b.web.menus = [crea(3), { ...crea(3), id: 990 }];
    expect(await item()).toMatchObject({ status: 'manual', reason: expect.stringContaining('varios menús') });
    b.web.menus = [];
    expect(await item()).toMatchObject({ status: 'manual' });
    expect(ia.menu).not.toHaveBeenCalled();
  });
  it('si alguien cambia el menú mientras tanto, no lo pisa', async () => {
    dice([BANOS]);
    const r = await b.prepara('menu', PIDE);
    b.web.menus[0].elementos[1].texto = 'Qué hacemos';
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta', changes: [] });
    expect(b.web.menus[0].elementos).toHaveLength(4);
  });
});
