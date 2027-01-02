// Webs que pueden enlazar al cliente (2 ene 2027): qué no sale, qué se descarta y cuándo se da un enlace por conseguido o perdido.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, projectAssets, projects, seoContentPages, seoLinkSnapshots, seoLinkTargets, tenants, users } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { registerSerpSource } from '@/lib/core/capabilities';

const web = new Map<string, string>();
const ia = { crudo: {} as Record<string, unknown>, veces: 0, datos: '', alEscribir: async () => {} };
vi.mock('@/lib/core/net', async (o) => ({ ...(await o<object>()), fetchPublic: async (url: string) => (web.has(url) ? { url, res: new Response(web.get(url), { status: web.get(url) === '404' ? 404 : 200 }) } : { error: 'no abre' }) }));
vi.mock('@/lib/core/jobs', async (o) => ({ ...(await o<object>()), enqueueJob: async () => ({ created: true, id: 'x' }) }));
vi.mock('@/lib/ai/gateway', async (o) => ({
  ...(await o<object>()), getPrompt: async () => null,
  callAI: async (r: { function: string; messages: { content: string }[] }) => {
    ia.veces++;
    if (r.function === 'seo_pedir_enlace') await ia.alEscribir();
    if (r.function === 'seo_pedir_enlace') ia.datos = r.messages[1].content;
    return { content: JSON.stringify(r.function === 'seo_pedir_enlace' ? ia.crudo : { piezas: [{ id: 'asunto', veredicto: 'vale' }, { id: 'mensaje', veredicto: 'vale' }] }) };
  }
}));
const { anadir, comprobar, dar, listar, repasar } = await import('@/lib/seo/enlaces/enlaces');
const E = await import('@/lib/seo/enlaces/rules');
const jobs = await import('@/lib/core/jobs');

const SLUG = 'enlaces-test';
const MENSAJE = 'Escribimos desde la agencia que lleva la web de Pinturas Norte. Hemos leído vuestra página sobre cómo elegir pintor, y explica bien qué preguntar antes de contratar. Pinturas Norte tiene una guía sobre preparar las paredes que completa esa parte: [[enlace]]. Si os parece útil para quien os lee, ¿podríais enlazarla desde ahí? Si no os encaja, no pasa nada.';
let T: string;
let P: string;
const limpiar = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (t) await db.delete(projects).where(eq(projects.tenantId, t.id));
  await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`));
  await db.delete(tenants).where(eq(tenants.slug, SLUG));
};
const fila = async (d: string) => (await db.select().from(seoLinkTargets).where(eq(seoLinkTargets.domain, d)))[0];
/** Lo que haría la cola. */
const mirar = async (d: string) => { const t = await fila(d); await jobs.jobKind('seo.enlace')!.run({ tenantId: T } as never, { projectId: P, id: t.id }); return fila(d); };

beforeAll(async () => {
  await limpiar();
  (await import('@/lib/seo/enlaces/enlaces')).registerEnlaces();
  T = (await db.insert(tenants).values({ name: 'Kijutech', slug: SLUG }).returning())[0].id;
  const [c] = await db.insert(clients).values({ tenantId: T, name: 'Pinturas Norte', business: 'Pintores de casas' }).returning();
  const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId: T }).returning();
  P = (await db.insert(projects).values({ tenantId: T, clientId: c.id, name: 'Proyecto', createdBy: u.id }).returning())[0].id;
  const [a] = await db.insert(clientAssets).values({ tenantId: T, clientId: c.id, kind: 'web', value: 'https://pinturasnorte.test' } as never).returning();
  await db.insert(projectAssets).values({ tenantId: T, projectId: P, clientAssetId: a.id } as never);
  const url = 'https://pinturasnorte.test/preparar-paredes/';
  await db.insert(seoContentPages).values({ tenantId: T, projectId: P, url, urlHash: sha1(url), title: 'Cómo preparar las paredes', h1: 'Cómo preparar las paredes', pageType: 'articulo' });
});
afterAll(limpiar);
beforeEach(() => { web.clear(); ia.veces = 0; ia.crudo = { tipo: 'posible', encaja: true, motivo: 'Habla de elegir pintor.', pagina: 1, asunto: 'Una guía para vuestra página de pintores', mensaje: MENSAJE }; });

describe('qué no puede salir', () => {
  const malo = (texto: string, id = 'mensaje') => E.fallosEnlace({ id, texto }, 'datos');
  it('el mensaje bueno pasa', () => expect(malo(MENSAJE)).toEqual([]));
  it('ni dinero, ni intercambio, ni halagos, ni cifras inventadas, ni otras direcciones', () => {
    for (const x of ['Os ofrecemos un intercambio.', 'Podemos pagar por ello.', 'Somos lectores habituales.', 'Nos encanta vuestra web.', 'Llevamos 25 años.', 'Mirad www.otra.es.', 'Escribid a a@b.es.', 'Hola [nombre].']) expect(malo(`${MENSAJE} ${x}`), x).not.toEqual([]);
    expect(malo(MENSAJE.replace('[[enlace]]', 'aquí'))).not.toEqual([]);
  });
  it('hablar de regalos no es ofrecer uno, y solo valen los nombres que son un dominio', () => {
    expect(malo(MENSAJE.replace('preparar las paredes', 'ideas de regalos con descuento'))).toEqual([]);
    expect(malo(`${MENSAJE} Os ofrecemos un descuento.`)).not.toEqual([]);
    expect(malo(`${MENSAJE} Mirad otrositio.com para más.`)).not.toEqual([]);
    expect(E.fallosEnlace({ id: 'mensaje', texto: MENSAJE.replaceAll('Pinturas Norte', 'PinturasNorte.com') }, 'x', ['PinturasNorte.com'])).toEqual([]);
  });
  it('lee el texto sin código ni menús, y una página rota a propósito no lo bloquea', () => {
    expect(E.textoDe('<nav>Menú</nav><!-- no --><h1>Hola</h1><p>3 < 4 &amp; <b>sí</b></p><script>x("<p>")</script>fin')).toBe('Hola\n3 4 & sí\nfin');
    const t0 = Date.now();
    for (const x of ['<', '<!--', '<script>', '<a ', '\r', '</nav']) { E.textoDe(x.repeat(200_000)); E.textoDe(`<nav>${x.repeat(150_000)}`); }
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it('quién firma y a dónde lleva lo pone el programa', () => {
    const t = E.montar(MENSAJE, 'https://a.es/x', 'Kijutech', 'Pinturas Norte');
    expect(t).toContain('https://a.es/x');
    expect(t).not.toContain('[[');
    expect(t.endsWith('Kijutech, en nombre de Pinturas Norte')).toBe(true);
  });
  it('reconoce a quien vende enlaces y a los medios grandes, sin confundir una tienda', () => {
    expect(E.vendeEnlaces('Publica tu artículo patrocinado desde 50 €')).toBe(true);
    for (const x of ['Precio por enlace: 40', 'Vendemos artículos patrocinados']) expect(E.vendeEnlaces(x), x).toBe(true);
    for (const x of ['Precio de pintar un piso. Enlaces de interés del gremio.', 'Compra tus entradas en este enlace', 'Consulta las tarifas en el siguiente enlace']) expect(E.vendeEnlaces(x), x).toBe(false);
    expect(E.noSeEscribe('elpais.com')).toBe(true);
    expect(E.noSeEscribe('sede.gob.es')).toBe(true);
    expect(E.noSeEscribe('gremiodepintores.es')).toBe(false);
    for (const x of ['pinterest.com', 'es.pinterest.com', 'amazon.es']) expect(E.noSeEscribe(x), x).toBe(true);
    const orden = [{ domain: 'nytimes-blog.com', rank: 90 }, { domain: 'casa.com', rank: 30 }, { domain: 'grande.es', rank: 80 }, { domain: 'mediana.es', rank: 35 }].sort(E.mejorPrimero);
    expect(orden.map((x) => x.domain)).toEqual(['mediana.es', 'grande.es', 'casa.com', 'nytimes-blog.com']);
  });
});

describe('de la web al mensaje y del mensaje al enlace', () => {
  const PAG = 'https://gremio.test/elegir-pintor/';
  it('prepara el mensaje sin guardar correos y lo sigue hasta que enlaza, y avisa si lo quitan', async () => {
    web.set(PAG, '<p>Cómo elegir pintor. Escribe a juana@gremio.test</p><a href="/contacto/">Contacto</a>');
    expect((await anadir(T, P, PAG, 'Es su gremio', 'Jesús')).ok).toBe(true);
    expect(await anadir(T, P, 'gremio.test', '', 'Jesús')).toMatchObject({ ok: false });
    let t = await mirar('gremio.test');
    expect(t).toMatchObject({ status: 'lista', contactUrl: 'https://gremio.test/contacto/', ourUrl: 'https://pinturasnorte.test/preparar-paredes/' });
    expect(ia.datos).toContain('Es su gremio');
    expect(ia.datos).not.toContain('juana@');
    expect(JSON.stringify(t)).not.toContain('juana@');

    expect((await dar(T, P, t.id, 'enviada')).ok).toBe(true);
    expect((await dar(T, P, t.id, 'enviada')).ok).toBe(false);
    expect((await dar(T, P, t.id, 'recordada')).ok).toBe(false); // aún no toca
    await db.update(seoLinkTargets).set({ sentAt: new Date(Date.now() - 11 * 86_400_000) }).where(eq(seoLinkTargets.id, t.id));
    expect((await listar(T, P))[0].recordatorio).toContain('no volveremos a escribir por esto');
    expect((await dar(T, P, t.id, 'recordada')).ok).toBe(true);
    expect((await listar(T, P))[0].recordatorio).toBeNull();

    expect(await dar(T, P, t.id, 'comprobar', 'https://otra.test/x')).toMatchObject({ ok: false });
    web.set(PAG, '<a rel="nofollow" href="https://www.pinturasnorte.test/preparar-paredes/">guía</a>');
    await repasar(T);
    t = await fila('gremio.test');
    expect(t).toMatchObject({ status: 'conseguida', foundUrl: PAG, nofollow: true });

    web.clear(); // su web caída no es un enlace perdido
    await comprobar(t);
    expect((await fila('gremio.test')).status).toBe('conseguida');
    web.set(PAG, '404');
    await comprobar(t);
    expect((await fila('gremio.test')).status).toBe('perdida');
  });
  it('sin gastar IA: la que ya enlaza, la que no se abre y la que vende enlaces', async () => {
    web.set('https://ya.test/', '<a href="https://pinturasnorte.test/">Pinturas</a>');
    web.set('https://vende.test/', '<p>Compra enlaces y artículos patrocinados</p>');
    for (const d of ['ya.test', 'vende.test', 'caida.test']) await anadir(T, P, d, '', 'Jesús');
    expect((await mirar('ya.test')).status).toBe('conseguida');
    expect((await mirar('vende.test')).status).toBe('descartada');
    expect((await mirar('caida.test')).status).toBe('descartada');
    expect(ia.veces).toBe(0);
  });
  it('un directorio no lleva mensaje, y a quien ya se escribió no se le insiste', async () => {
    web.set('https://lista.test/', '<p>Directorio de empresas</p>');
    ia.crudo = { tipo: 'directorio', encaja: true, motivo: 'x' };
    await anadir(T, P, 'lista.test', '', 'Jesús');
    const t = await mirar('lista.test');
    expect(t).toMatchObject({ status: 'descartada', draft: null });
    expect(t.reason).toContain('ficha');
    expect((await dar(T, P, t.id, 'repetir')).ok).toBe(true);
    await db.update(seoLinkTargets).set({ status: 'enviada', sentAt: new Date(Date.now() - 46 * 86_400_000) }).where(eq(seoLinkTargets.id, t.id));
    await comprobar(await fila('lista.test'));
    expect((await fila('lista.test')).status).toBe('descartada');
    expect(await dar(T, P, t.id, 'repetir')).toMatchObject({ ok: false });
  });
  it('descartada mientras Brain la mira, no revive; y una a medias no se queda mirando siempre', async () => {
    web.set('https://tarde.test/', '<p>Cómo elegir pintor</p>');
    await anadir(T, P, 'tarde.test', '', 'x');
    const antes = ia.alEscribir;
    ia.alEscribir = async () => { expect((await dar(T, P, (await fila('tarde.test')).id, 'descartar')).ok).toBe(true); };
    await mirar('tarde.test');
    ia.alEscribir = antes;
    expect(await fila('tarde.test')).toMatchObject({ status: 'descartada', draft: null, reason: 'La descartó una persona.' });
    await anadir(T, P, 'cortada.test', '', 'x');
    await repasar(T);
    expect((await fila('cortada.test')).status).toBe('mirando');
    await repasar(T, Date.now() + 4 * 3_600_000);
    expect((await fila('cortada.test')).status).toBe('descartada');
  });
  it('no pasa de diez en marcha ni acepta la web del cliente', async () => {
    expect(await anadir(T, P, 'pinturasnorte.test', '', 'x')).toMatchObject({ ok: false });
    await db.insert(seoLinkTargets).values(Array.from({ length: 10 }, (_, i) => ({ tenantId: T, projectId: P, domain: `w${i}.test`, origin: 'mano', theirUrl: `https://w${i}.test/`, status: 'lista' })));
    expect(await anadir(T, P, 'once.test', '', 'x')).toMatchObject({ ok: false });
  });
});

describe('la página que enlaza a la competencia', () => {
  const p = (path: string, x: object = {}) => ({ url: `https://tienda.test${path}`, title: null, anchor: null, nofollow: false, place: null, ...x });
  it('se queda con un texto, no con la portada, un listado, el pie ni otra web', () => {
    expect(E.mejorOrigen([p('/'), p('/tag/pintura/'), p('/blog/a/', { place: 'footer' }), { ...p('/x/'), url: 'https://otra.test/x/' }], 'tienda.test')).toBeNull();
    expect(E.mejorOrigen([p('/blog/a/', { nofollow: true }), p('/blog/b/'), p('/blog/c/', { place: 'article' })], 'tienda.test')?.url).toBe('https://tienda.test/blog/c/');
  });
  it('se juzga esa página, se dice a quién enlaza, y mirarla otra vez no se paga', async () => {
    const pedidas: string[] = [];
    registerSerpSource({ isConnected: async () => true, links: { pagesFrom: async (_t: string, a: string, d: string) => { pedidas.push(`${d}→${a}`); return { pages: [p('/'), p('/blog/elegir-pintura/', { anchor: 'guía de colores' })], costUsd: 0.02 }; } } } as never);
    await db.insert(seoLinkSnapshots).values({ tenantId: T, projectId: P, domain: 'pinturasnorte.test', month: '2027-01-01', isClient: true, summary: {}, gap: [{ domain: 'tienda.test', rank: 20, linksTo: ['rival.test', 'otro.test'] }] } as never);
    await db.insert(seoLinkTargets).values({ tenantId: T, projectId: P, domain: 'tienda.test', origin: 'competencia', theirUrl: 'https://tienda.test/' });
    web.set('https://tienda.test/', '<p>Tienda de pinturas</p>');
    web.set('https://tienda.test/blog/elegir-pintura/', '<h1>Elegir la pintura</h1><p>Consejos y la <a href="https://www.otro.test/guia/">guía</a></p>');
    expect(await mirar('tienda.test')).toMatchObject({ status: 'lista', theirUrl: 'https://tienda.test/blog/elegir-pintura/' });
    expect(ia.datos).toMatch(/ya enlaza a rival\.test[\s\S]*guía de colores/);
    expect(ia.datos).toContain('Elegir la pintura');
    await db.update(seoLinkTargets).set({ status: 'mirando' }).where(eq(seoLinkTargets.domain, 'tienda.test'));
    await mirar('tienda.test');
    // La segunda vez se dice lo que se ve en la página, no lo que se supone.
    expect(ia.datos).toContain('ya enlaza a otro.test');
    expect(ia.datos).not.toContain('rival.test');
    expect(pedidas).toEqual(['tienda.test→rival.test']);
  });
});
