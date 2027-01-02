// SEO v2 · mapa de contenidos (26 dic 2026): reglas puras y, contra la base (cuentas de pruebas propias con rastreo y Search
// Console inventados), que repetirlo no duplica, que respeta lo que corrige o decide una persona y que cada cuenta ve lo suyo.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, crawlLinks, crawlPages, crawlRuns, gscPages, gscProperties, gscQueries, projectAssets, projects, seoArticles, seoBriefs, seoContentOverlaps, seoContentPages, seoDemand, seoDossierFacts, seoLinkSuggestions, seoTopics, tenants, users } from '@/lib/db/schema';
import { sha1, simhash } from '@/lib/core/crawl-extract';
import { ensureGscPartition } from '@/lib/core/gsc';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { buildInventory, correctPage, decideOverlap, decideProposal, getAnchorConflicts, getContentMap, setLinkStatus } from '@/lib/seo/inventario/inventario';
import { anchorConflicts, assignRoles, candidatePairs, classifyPage, contentLinks, coveredBy, findOverlaps, missingLinks, nombraElTema, ownBrand, pickProperty, proposeArticles, publishedOn, queryIntent, staleProposal, urlKey, yaEnMarcha, type Page, type ProposalInput, type RawPage } from '@/lib/seo/inventario/rules';
import { clusters } from '@/lib/seo/inventario/vista';
import { CalendarioVista } from '@/app/(dashboard)/dashboard/projects/[projectId]/contenidos/calendario-vista';
import { EnlacesVista } from '@/app/(dashboard)/dashboard/projects/[projectId]/contenidos/enlaces-vista';
import { MapaVista } from '@/app/(dashboard)/dashboard/projects/[projectId]/contenidos/mapa-vista';
import { PaginasVista } from '@/app/(dashboard)/dashboard/projects/[projectId]/contenidos/paginas-vista';
import { PropuestasVista } from '@/app/(dashboard)/dashboard/projects/[projectId]/contenidos/propuestas-vista';
import { SolapesVista } from '@/app/(dashboard)/dashboard/projects/[projectId]/contenidos/solapes-vista';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }) }));

const SITE = 'https://w.es';
const SERVICES = ['Implantes dentales', 'Ortodoncia invisible'];
const value = { services: SERVICES, avoid: [], prefer: [] };
const raw = (path: string, title: string, o: Partial<RawPage> = {}): RawPage => ({ url: SITE + path, urlHash: sha1(SITE + path), title, h1: title, headings: [], words: 800, simhash: null, schemaTypes: [], jsonld: null, isHome: path === '/', indexable: true, inlinks: 1, clicks: 10, queries: [], ...o });
const q = (query: string, impressions: number, position = 8) => ({ query, impressions, position, clicks: 1, recent: impressions });
const build = (list: RawPage[]): Page[] => assignRoles(list.map((p) => classifyPage(p, { value, brand: [] })));
const h = (path: string) => sha1(SITE + path);
const of = (pages: Page[], path: string) => pages.find((p) => p.urlHash === h(path))!;

it('la categoría de una revista no es un artículo; la de una tienda o de un servicio, sí cuenta', () => {
  const lista = { schemaTypes: ['CollectionPage', 'BreadcrumbList'], words: 300 };
  const type = (p: RawPage) => classifyPage(p, { value, brand: [] });
  expect(type(raw('/nutricion/', 'Consejos de nutrición y guía de productos', lista))).toMatchObject({ pageType: 'otra', utility: true });
  for (const p of [raw('/product-category/guias-de-cepillos-electricos/', 'Cepillos eléctricos', lista), raw('/implantes-dentales/', 'Implantes dentales', lista), raw('/categoria-producte/gerros/', 'Gerros', lista)]) expect(type(p).utility, p.url).toBe(false);
  // Una tienda que ha quitado la base de sus categorías.
  expect(classifyPage(raw('/jarrones/', 'Guía de jarrones', lista), { value, brand: [], tienda: true }).utility).toBe(false);
});

describe('Mapa de contenidos: tipo, intención y fecha', () => {
  const type = (p: RawPage) => classifyPage(p, { value, brand: [] });
  it('servicio, artículo, apoyo y portada, siempre con motivo', () => {
    expect(type(raw('/implantes-dentales', 'Implantes dentales | Clínica'))).toMatchObject({ pageType: 'transaccional', service: 'Implantes dentales', intent: 'transaccional' });
    expect(type(raw('/blog/dolor-implante', 'Dolor después de un implante'))).toMatchObject({ pageType: 'articulo', service: 'Implantes dentales' });
    expect(type(raw('/', 'Clínica'))).toMatchObject({ pageType: 'otra', utility: false });
    for (const path of ['/aviso-legal', '/contacto/', '/blog/', '/category/implantes/', '/2024/05/03/', '/2024/05/']) expect(type(raw(path, 'Implantes dentales')), path).toMatchObject({ pageType: 'otra', utility: true });
    expect(type(raw('/2024/05/03/como-cuidar-un-implante/', 'Cómo cuidar un implante', { schemaTypes: ['Article'] })).pageType).toBe('articulo');
    for (const p of [raw('/x', 'Algo'), raw('/implantes-dentales', 'Implantes dentales'), raw('/', 'Inicio')]) expect(type(p).reasons.length).toBeGreaterThan(0);
  });
  it('una dirección larga no convierte en artículo a una página de servicio; los datos estructurados sí deciden', () => {
    const long = '/implantes-dentales-en-un-dia-en-el-centro-de-valencia';
    expect(type(raw(long, 'Implantes dentales en un día')).pageType).toBe('transaccional');
    expect(type(raw(long, 'Implantes dentales en un día', { schemaTypes: ['BlogPosting'] })).pageType).toBe('articulo');
  });
  it('un artículo del blog sigue siéndolo aunque trate de un servicio y se busque para contratar', () => {
    expect(type(raw('/blog/precio-implantes', 'Precio de los implantes dentales', { queries: [q('implantes dentales precio', 900)] }))).toMatchObject({ pageType: 'articulo', intent: 'transaccional' });
  });
  it('lo que eligió una persona manda', () => {
    expect(type(raw('/implantes-dentales', 'Implantes dentales', { fixed: { pageType: 'articulo', intent: null } }))).toMatchObject({ pageType: 'articulo', intent: null });
  });
  it('intención de una búsqueda', () => {
    expect(queryIntent('cuánto dura un implante')).toBe('informacional');
    expect(queryIntent('presupuesto implantes')).toBe('transaccional');
    expect(queryIntent('dentista cerca de mí')).toBe('local');
    expect(queryIntent('implantes')).toBeNull();
  });
  it('fecha de publicación: la del artículo, y nunca una imposible o futura', () => {
    expect(publishedOn({ '@graph': [{ '@type': 'WebPage', datePublished: '2020-01-01' }, { '@type': 'Article', datePublished: '2024-05-06T10:00:00+02:00' }] })).toBe('2024-05-06');
    expect(publishedOn({ '@type': 'Article', datePublished: '2026-02-31' })).toBeNull();
    expect(publishedOn({ '@type': 'Article', datePublished: '2099-01-01' })).toBeNull();
    expect(publishedOn(null)).toBeNull();
  });
  it('dirección equivalente y propiedad de Search Console', () => {
    expect(urlKey('http://www.W.es/a/?utm_source=x#y')).toBe(urlKey('https://w.es/a'));
    const prop = (siteUrl: string, kind: string, lastDate: string | null = '2026-12-01') => ({ siteUrl, kind, lastDate, status: 'activa' });
    expect(pickProperty([prop('https://w.es/', 'prefijo'), prop('sc-domain:w.es', 'dominio'), prop('sc-domain:otra.es', 'dominio')], 'https://www.w.es')?.siteUrl).toBe('sc-domain:w.es');
    expect(pickProperty([prop('sc-domain:w.es', 'dominio', null)], 'https://w.es')).toBeNull();
  });
});

describe('Mapa de contenidos: papeles', () => {
  const pages = build([
    raw('/implantes-dentales', 'Implantes dentales'),
    raw('/blog/guia-implantes', 'Guía de implantes dentales', { words: 2500 }),
    raw('/blog/dolor-implante', 'Dolor después de un implante'),
    raw('/blog/implante-o-puente', 'Implante o puente'),
    raw('/blog/caries-ninos', 'Caries en niños')
  ]);
  it('la guía es el pilar, apunta al servicio y los demás a ella', () => {
    expect(of(pages, '/implantes-dentales')).toMatchObject({ role: 'servicio', parentHash: null });
    expect(of(pages, '/blog/guia-implantes')).toMatchObject({ role: 'pilar', parentHash: h('/implantes-dentales') });
    for (const p of ['/blog/dolor-implante', '/blog/implante-o-puente']) expect(of(pages, p)).toMatchObject({ role: 'satelite', parentHash: h('/blog/guia-implantes') });
    expect(of(pages, '/blog/caries-ninos')).toMatchObject({ role: 'suelta', parentHash: null });
  });
  it('sin un artículo amplio no se inventa un pilar: apuntan al servicio', () => {
    const r = build([raw('/implantes-dentales', 'Implantes dentales'), raw('/blog/dolor-implante', 'Dolor después de un implante'), raw('/blog/implante-o-puente', 'Implante o puente')]);
    expect(r.some((p) => p.role === 'pilar')).toBe(false);
    expect(of(r, '/blog/dolor-implante')).toMatchObject({ role: 'satelite', parentHash: h('/implantes-dentales') });
  });
  it('el pilar que eligió una persona gana a la guía, y un padre imposible se ignora', () => {
    const r = build([
      raw('/implantes-dentales', 'Implantes dentales'),
      raw('/blog/guia-implantes', 'Guía de implantes dentales', { fixed: { parentHash: 'no-existe' } }),
      raw('/blog/implante-o-puente', 'Implante o puente', { fixed: { role: 'pilar' } })
    ]);
    expect(of(r, '/blog/implante-o-puente').role).toBe('pilar');
    expect(of(r, '/blog/guia-implantes')).toMatchObject({ role: 'satelite', parentHash: null });
  });
});

describe('Mapa de contenidos: páginas que se pisan', () => {
  const shared = [q('implantes dentales precio', 900), q('cuanto cuesta un implante', 500), q('precio implante', 300)];
  it('dos artículos con las mismas búsquedas se unen; con su servicio, nunca', () => {
    const pages = build([
      raw('/blog/precio-implantes', 'Precio de los implantes dentales', { queries: shared }),
      raw('/blog/cuanto-cuesta-implante', 'Cuánto cuesta: precio de implantes dentales', { queries: shared }),
      raw('/implantes-dentales', 'Precio de implantes dentales', { schemaTypes: ['Service'], queries: shared })
    ]);
    const r = findOverlaps(pages, { hasSearchConsole: true });
    const find = (a: string, b: string) => r.find((o) => [o.a, o.b].sort().join() === [h(a), h(b)].sort().join())!;
    expect(find('/blog/precio-implantes', '/blog/cuanto-cuesta-implante')).toMatchObject({ suggestion: 'unir' });
    expect(find('/blog/precio-implantes', '/blog/cuanto-cuesta-implante').signals.queries).toHaveLength(3);
    expect(of(pages, '/implantes-dentales').pageType).toBe('transaccional');
    expect(find('/blog/precio-implantes', '/implantes-dentales').suggestion).toBe('diferenciar');
    for (const o of r) expect(o.score).toBeLessThanOrEqual(100);
  });
  it('las palabras del oficio que van en el nombre del cliente no son su marca', () => {
    expect(ownBrand(['clinicadentalarrayan', 'clinica', 'dental', 'arrayan'], ['Implantes dentales'])).toEqual(['clinicadentalarrayan', 'arrayan']);
    // La marca entera sigue siendo marca aunque haya un tema que se llame como el cliente: solo cuentan los servicios.
    expect(readFileSync('lib/seo/inventario/inventario.ts', 'utf8')).toMatch(/ownBrand\(.*value\.services\);/);
    expect(ownBrand(['pilates', 'nube'], ['Clases de pilates'])).toEqual(['nube']);
  });
  it('no compara lo que no comparte nada, ni las páginas de apoyo u ocultas', () => {
    const pages = build([raw('/blog/caries', 'Caries infantil'), raw('/blog/encias', 'Encías inflamadas'), raw('/contacto', 'Contacto caries'), raw('/blog/caries-2', 'Caries infantil', { indexable: false })]);
    expect(candidatePairs(pages).size).toBe(0);
  });
  it('servicios iguales en zonas distintas no se unen', () => {
    const pages = build([
      raw('/servicios/implantes-valencia', 'Implantes dentales en Valencia', { queries: shared }),
      raw('/servicios/implantes-paterna', 'Implantes dentales en Paterna', { queries: shared })
    ]);
    expect(findOverlaps(pages, { hasSearchConsole: true, zones: ['Valencia', 'Paterna'] })[0].suggestion).toBe('diferenciar');
  });
  it('sin Search Console, dos textos casi iguales se avisan; una búsqueda vieja o testimonial no cuenta', () => {
    const text = simhash('uno dos tres cuatro cinco seis siete ocho nueve diez '.repeat(20));
    const twins = build([raw('/blog/a-caries', 'Caries infantil', { simhash: text }), raw('/blog/b-caries', 'Caries infantil', { simhash: text })]);
    expect(findOverlaps(twins, { hasSearchConsole: false })[0].signals).toMatchObject({ queries: [], bodySim: 100 });
    const old = build([raw('/blog/a', 'Caries', { queries: [{ ...q('muelas', 500), recent: 0 }] }), raw('/blog/b', 'Encías', { queries: [q('muelas', 500)] })]);
    expect(findOverlaps(old, { hasSearchConsole: true })).toEqual([]);
    const tiny = build([raw('/blog/a', 'Caries', { queries: [q('muelas', 5000)] }), raw('/blog/b', 'Encías', { queries: [q('muelas', 20)] })]);
    expect(findOverlaps(tiny, { hasSearchConsole: true })).toEqual([]);
  });
});

describe('Mapa de contenidos: enlaces', () => {
  const pages = build([
    raw('/implantes-dentales', 'Implantes dentales', { inlinks: 0, queries: [q('implantes dentales', 500)] }),
    raw('/blog/guia-implantes', 'Guía de implantes dentales', { words: 2500, queries: [q('implantes dentales', 100), q('guia implantes', 50)] }),
    raw('/blog/dolor-implante', 'Dolor después de un implante'),
    raw('/blog/implante-o-puente', 'Implante o puente')
  ]);
  it('faltan los de satélite, pilar y servicio, y un mismo texto nunca va a dos destinos', () => {
    const r = missingLinks(pages, []);
    expect(r.filter((l) => l.kind === 'a_pilar')).toHaveLength(2);
    expect(r.filter((l) => l.kind === 'a_satelite')).toHaveLength(2);
    expect(r.filter((l) => l.kind === 'a_servicio')).toHaveLength(3);
    expect(r.find((l) => l.kind === 'a_servicio')).toMatchObject({ priority: 1 });
    const to = new Map<string, Set<string>>();
    for (const l of r) to.set(keywordKey(l.anchor), (to.get(keywordKey(l.anchor)) ?? new Set()).add(l.to));
    for (const [anchor, set] of to) expect(set.size, anchor).toBe(1);
  });
  it('no repite un enlace que ya existe ni usa un texto que ya lleva a otra página', () => {
    const r = missingLinks(pages, [
      { from: h('/blog/dolor-implante'), to: h('/blog/guia-implantes'), anchor: 'la guía' },
      { from: h('/blog/dolor-implante'), to: h('/blog/implante-o-puente'), anchor: 'implantes dentales' }
    ]);
    expect(r.some((l) => l.from === h('/blog/dolor-implante') && l.to === h('/blog/guia-implantes'))).toBe(false);
    expect(r.some((l) => keywordKey(l.anchor) === keywordKey('implantes dentales') && l.to !== h('/blog/implante-o-puente'))).toBe(false);
  });
  it('los menús no cuentan como enlace del contenido, pero otro texto hacia la misma página sí', () => {
    const menu = Array.from({ length: 8 }, (_, i) => ({ from: `p${i}`, to: 'serv', anchor: 'Implantes' }));
    const r = contentLinks([...menu, { from: 'p1', to: 'serv', anchor: 'nuestros implantes' }], 8);
    expect(r).toEqual([{ from: 'p1', to: 'serv', anchor: 'nuestros implantes' }]);
    expect(contentLinks(menu.slice(0, 3), 4)).toHaveLength(3); // web mínima: no se puede saber qué es menú
  });
  it('mismo texto hacia páginas distintas; los genéricos no', () => {
    const l = (from: string, to: string, anchor: string) => ({ from, to, anchor });
    expect(anchorConflicts([l('a', 'x', 'Ortodoncia'), l('b', 'y', 'ortodoncia'), l('c', 'y', 'ortodoncia'), l('a', 'x', 'leer más'), l('a', 'y', 'leer más')])).toEqual([{ anchor: 'Ortodoncia', targets: [{ to: 'y', from: 2 }, { to: 'x', from: 1 }] }]);
  });
});

describe('Mapa de contenidos: propuestas', () => {
  const pages = build([raw('/implantes-dentales', 'Implantes dentales'), raw('/blog/dolor-implante', 'Dolor después de un implante', { queries: [q('dolor implante', 200)] })]);
  const input = (o: Partial<ProposalInput> = {}): ProposalInput => ({ pages, overlaps: [], topics: [], ideas: [], decay: [], value, brand: [], zones: [], taken: new Set(), takenUrls: new Set(), ...o });
  const idea = (keyword: string, volume: number | null = 320, pageType: string | null = 'articulo') => ({ keyword, volume, intent: null, pageType, topicKey: null });
  it('propone lo que falta, con motivo, pruebas y valor', () => {
    const [p] = proposeArticles(input({ ideas: [idea('cuánto dura un implante dental')] }));
    expect(p).toMatchObject({ kind: 'nuevo', title: 'Cuánto dura un implante dental', dedupeKey: keywordKey('cuánto dura un implante dental'), service: h('/implantes-dentales') });
    expect(p.why).toMatch(/320 búsquedas/);
    expect(p.evidence.length).toBeGreaterThan(0);
    expect(p.value).toBeGreaterThan(0);
    expect(p.value).toBeLessThanOrEqual(100);
  });
  it('«tratamiento X» es la página de X, aunque la llame técnica; la de sus causas, no', () => {
    const p = (title: string, url = 'https://x.es/a/') => ({ url, title, h1: null });
    expect(nombraElTema('tratamiento diatermia facial', p('Diatermia Facial: Técnica para Reafirmar tu Piel sin Cirugía'))).toBe(true);
    expect(nombraElTema('tratamiento diatermia facial', p('Tratamientos faciales para pieles sensibles'))).toBe(false);
    expect(nombraElTema('tratamiento manchas cara', p('Causas de las manchas en la cara'))).toBe(false);
    expect(nombraElTema('tratamiento acné facial', p('Acné facial: cómo prevenirlo en verano'))).toBe(false);
    // Para retirar una propuesta ya hecha hace falta que la nombre entera.
    expect(nombraElTema('tratamiento diatermia facial', p('Diatermia facial: la técnica'), [], true)).toBe(false);
    // Con una sola palabra más, el tema es muy ancho.
    expect(nombraElTema('tratamientos faciales', p('Masaje facial en casa'))).toBe(false);
  });
  it('la página del servicio cubre su tratamiento; una ficha de producto, no', () => {
    const de = (path: string, o: Partial<RawPage> = {}) => build([raw(path, 'Acné facial', o)]);
    const cubre = (ps: Page[], estricto = false) => coveredBy('tratamiento acné facial', ps, [], estricto) !== null;
    const servicio = de('/tratamientos/acne-facial/');
    const fichas = [de('/producto/acne-facial/'), de('/tienda/acne-facial/'), de('/acne-facial/', { schemaTypes: ['Product'] }), de('/acne-facial/', { jsonld: { '@type': 'Product', name: 'Acné facial' } })];
    // Las dos salen de assignRoles con el mismo papel: no es lo que las distingue.
    for (const [p] of [servicio, ...fichas]) expect(p, p.url).toMatchObject({ pageType: 'transaccional', role: 'servicio' });
    expect(cubre(servicio)).toBe(true);
    expect(cubre(servicio, true)).toBe(false);
    for (const f of fichas) expect(cubre(f), f[0].url).toBe(false);
    // Un servicio que enseña productos sigue siendo un servicio, y manda lo que diga una persona.
    expect(cubre(de('/acne-facial/', { schemaTypes: ['Service', 'Product'] }))).toBe(true);
    expect(cubre(de('/tienda/acne-facial/', { fixed: { role: 'servicio' } }))).toBe(true);
    expect(proposeArticles(input({ pages: fichas[0], ideas: [idea('tratamiento acné facial')] }))).toHaveLength(1);
    expect(proposeArticles(input({ pages: servicio, ideas: [idea('tratamiento acné facial')] }))).toEqual([]);
  });
  it('nunca lo ya cubierto, lo que tiene brief, lo que pide una página de venta ni variantes de lo mismo', () => {
    expect(coveredBy('dolor de implante', pages)?.urlHash).toBe(h('/blog/dolor-implante'));
    expect(proposeArticles(input({ ideas: [idea('dolor implante'), idea('implantes precio clínica', 900, 'servicio'), idea('sin demanda', null)] }))).toEqual([]);
    expect(proposeArticles(input({ ideas: [idea('cuánto dura un implante dental')], taken: new Set([keywordKey('implante dental: cuánto dura')]) }))).toEqual([]);
    // Variantes por orden, plural o una palabra de más. Las conjugaciones («dura», «duran») no se reconocen: es un límite conocido.
    expect(proposeArticles(input({ ideas: [idea('cuánto dura un implante dental'), idea('implantes dentales: cuánto dura el tornillo')] })).length).toBe(1);
  });
  it('no propone lo que ya lleva un artículo aprobado, aunque lo diga con «ideas» y el rastreo no lo haya leído', () => {
    // Visto en decoranwo.com: el de la habitación del bebé se había publicado esa mañana.
    const enMarcha = [{ keyword: 'decoracion habitacion bebe', title: 'Ideas para decorar la habitación del bebé' }, { keyword: 'habitacion infantil', title: 'Habitación infantil: cómo decorarla para que dure años' }];
    const r = proposeArticles(input({ enMarcha, ideas: [idea('ideas habitacion bebe'), idea('ideas habitacion infantil'), idea('ideas de habitaciones de matrimonio'), idea('ideas salón')] }));
    expect(r.map((p) => p.keyword).sort()).toEqual(['ideas de habitaciones de matrimonio', 'ideas salón']);
    const vieja = { kind: 'nuevo', keyword: 'ideas habitacion bebe', dedupeKey: keywordKey('ideas habitacion bebe'), target: null, merge: null };
    const ctx = { pages, zones: [], taken: new Set<string>(), mergeable: new Set<string>() };
    expect([staleProposal(vieja, { ...ctx, enMarcha }), staleProposal(vieja, ctx)]).toEqual([true, false]);
    expect(yaEnMarcha('habitacion infantil', [{ keyword: 'habitacion infantil gemelos montessori', title: 'Una habitación infantil Montessori para gemelos' }])).toBe(false);
  });
  it('actualizar un artículo que cae, no una página de servicio ni una con brief abierto', () => {
    const row = (path: string) => ({ url: SITE + path, cur: 40, prev: 200, yoy: null, posCur: 12, posPrev: 6, impCur: 900, impPrev: 1000 });
    const r = proposeArticles(input({ decay: [row('/blog/dolor-implante'), row('/implantes-dentales')] }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: 'actualizar', target: h('/blog/dolor-implante') });
    expect(r[0].evidence.some((e) => !e.confirmed && /temporada/.test(e.text))).toBe(true);
    expect(proposeArticles(input({ decay: [row('/blog/dolor-implante')], takenUrls: new Set([urlKey(`${SITE}/blog/dolor-implante`)]) }))).toEqual([]);
  });
  it('ningún motivo pasa de 24 palabras', () => {
    const all = proposeArticles(input({ ideas: [idea('cuánto dura un implante dental'), idea('tipos de alineadores')], decay: [{ url: `${SITE}/blog/dolor-implante`, cur: 1, prev: 2000, yoy: 2000, posCur: 5, posPrev: 5, impCur: 10, impPrev: 9000 }] }));
    for (const p of all) for (const s of p.why.split(/[.?!]\s/)) expect(s.split(/\s+/).length).toBeLessThan(25);
  });
});

// --- Base de datos ------------------------------------------------------------------------------------------------------------

const SLUGS = ['seg-test-inventario', 'seg-test-inventario-b'];
const HOST = 'https://inventario-prueba.es';
const TO = '2026-12-20';
const PREV = '2026-08-20';
type Ids = { tenant: string; project: string };
let A: Ids;
let B: Ids;

async function cleanup() {
  for (const t of await db.select().from(tenants).where(inArray(tenants.slug, SLUGS))) {
    const props = (await db.select({ id: gscProperties.id }).from(gscProperties).where(eq(gscProperties.tenantId, t.id))).map((p) => p.id);
    if (props.length) await db.execute(sql`DELETE FROM gsc_daily WHERE property_id IN ${props}`);
    await db.delete(projects).where(eq(projects.tenantId, t.id));
    await db.delete(clients).where(eq(clients.tenantId, t.id));
    await db.delete(users).where(eq(users.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
}
async function account(slug: string): Promise<Ids & { asset: string; client: string }> {
  const [t] = await db.insert(tenants).values({ name: 'Pruebas inventario', slug }).returning();
  const [u] = await db.insert(users).values({ tenantId: t.id, name: 'Prueba', email: `${slug}@kijutech.test`, passwordHash: 'x' }).returning();
  const [c] = await db.insert(clients).values({ tenantId: t.id, name: 'Zyrtal Norte' }).returning();
  const [asset] = await db.insert(clientAssets).values({ tenantId: t.id, clientId: c.id, kind: 'web', value: HOST }).returning();
  const [p] = await db.insert(projects).values({ tenantId: t.id, name: 'SEO prueba', clientId: c.id, createdBy: u.id }).returning();
  await db.insert(projectAssets).values({ projectId: p.id, clientAssetId: asset.id });
  return { tenant: t.id, project: p.id, asset: asset.id, client: c.id };
}
type P = { path: string; title: string; status?: number; to?: string };
const WEB: P[] = [
  { path: '/', title: 'Zyrtal Norte' },
  { path: '/implantes-dentales', title: 'Implantes dentales' },
  { path: '/blog/guia-implantes', title: 'Guía de implantes dentales' },
  { path: '/blog/precio-implantes', title: 'Precio de los implantes dentales' },
  { path: '/blog/cuanto-cuesta-implante', title: 'Precio de implantes dentales: cuánto cuesta' },
  { path: '/blog/dolor-implante', title: 'Dolor después de un implante' }
];
async function crawl(project: Ids, pages: P[], links: [string, string, string][], finishedAt: Date, done = pages.length) {
  const [run] = await db.insert(crawlRuns).values({ tenantId: project.tenant, projectId: project.project, rootUrl: `${HOST}/`, status: 'hecho', pagesDone: done, maxPages: 500, startedAt: finishedAt, finishedAt, createdAt: finishedAt }).returning();
  await db.insert(crawlPages).values(pages.map((p) => ({ runId: run.id, url: HOST + p.path, urlHash: sha1(HOST + p.path), statusCode: p.status ?? 200, redirectTo: p.to ? HOST + p.to : null, contentType: 'text/html', title: p.title, h1: [p.title], wordCount: p.path === '/blog/guia-implantes' ? 2600 : 700, inSitemap: true })));
  if (links.length) await db.insert(crawlLinks).values(links.map(([f, t, anchor]) => ({ runId: run.id, fromHash: sha1(HOST + f), toHash: sha1(HOST + t), anchor })));
}
const pageOf = async (path: string) => (await db.select().from(seoContentPages).where(and(eq(seoContentPages.projectId, A.project), eq(seoContentPages.url, HOST + path))))[0];
const rows = async () => ({
  pages: (await db.select().from(seoContentPages).where(eq(seoContentPages.projectId, A.project))).length,
  overlaps: (await db.select().from(seoContentOverlaps).where(eq(seoContentOverlaps.projectId, A.project))).length,
  links: (await db.select().from(seoLinkSuggestions).where(eq(seoLinkSuggestions.projectId, A.project))).length,
  articles: (await db.select().from(seoArticles).where(eq(seoArticles.projectId, A.project))).length
});

describe('Mapa de contenidos contra la base de datos', () => {
  beforeAll(async () => {
    await cleanup();
    const a = await account(SLUGS[0]);
    A = a;
    B = await account(SLUGS[1]);
    await db.insert(seoDossierFacts).values({ tenantId: A.tenant, projectId: A.project, field: 'servicios', value: ['Implantes dentales'], source: 'persona', status: 'confirmado', confidence: 100 } as typeof seoDossierFacts.$inferInsert);
    const [prop] = await db.insert(gscProperties).values({ tenantId: A.tenant, siteUrl: 'sc-domain:inventario-prueba.es', kind: 'dominio', clientAssetId: a.asset, firstDate: PREV, lastDate: TO }).returning();
    await ensureGscPartition(TO);
    await ensureGscPartition(PREV);
    const data: [string, string, string, number, number, number][] = [
      ['implantes dentales precio', '/blog/precio-implantes', TO, 900, 8, 60],
      ['implantes dentales precio', '/blog/cuanto-cuesta-implante', TO, 700, 12, 9],
      ['precio implante dental', '/blog/precio-implantes', TO, 300, 9, 10],
      ['precio implante dental', '/blog/cuanto-cuesta-implante', TO, 280, 13, 2],
      ['implantes dentales', '/implantes-dentales', TO, 800, 9, 40],
      ['dolor implante', '/blog/dolor-implante', TO, 200, 11, 10],
      ['dolor implante', '/blog/dolor-implante', PREV, 800, 5, 90]
    ];
    await db.insert(gscQueries).values([...new Set(data.map((d) => d[0]))].map((x) => ({ propertyId: prop.id, query: x, queryHash: sha1(x), firstSeen: PREV })));
    await db.insert(gscPages).values([...new Set(data.map((d) => HOST + d[1]))].map((x) => ({ propertyId: prop.id, url: x, urlHash: sha1(x), firstSeen: PREV })));
    const qid = new Map((await db.select().from(gscQueries).where(eq(gscQueries.propertyId, prop.id))).map((r) => [r.query, r.id]));
    const pid = new Map((await db.select().from(gscPages).where(eq(gscPages.propertyId, prop.id))).map((r) => [r.url, r.id]));
    for (const [x, path, day, impr, pos, clicks] of data) await db.execute(sql`INSERT INTO gsc_daily (property_id, date, search_type, device, query_id, page_id, clicks, impressions, pos_sum) VALUES (${prop.id}, ${day}, 1, 1, ${qid.get(x)!}, ${pid.get(HOST + path)!}, ${clicks}, ${impr}, ${pos * impr})`);
    await crawl(A, WEB, [['/', '/implantes-dentales', 'nuestros implantes'], ['/blog/dolor-implante', '/blog/guia-implantes', 'guía completa']], new Date('2026-12-21T10:00:00Z'));
    await db.insert(seoDemand).values(['cuánto dura un implante dental', 'qué es el sarro'].map((keyword) => ({ tenantId: A.tenant, projectId: A.project, keyword, keywordKey: keywordKey(keyword), volume: 400, origin: 'idea', status: 'nueva', intent: 'informacional', pageType: 'articulo' })));
    await db.insert(seoBriefs).values({ tenantId: A.tenant, projectId: A.project, keyword: 'el sarro, qué es', status: 'borrador' });
    await buildInventory(A.tenant, A.project);
  });
  afterAll(cleanup);

  it('guarda páginas con papel y cifras, el solape, los enlaces y las propuestas', async () => {
    const pillar = await pageOf('/blog/guia-implantes');
    const service = await pageOf('/implantes-dentales');
    expect(service).toMatchObject({ pageType: 'transaccional', role: 'servicio', clicks: 40, inlinks: 1, metricsTo: TO, service: 'Implantes dentales' });
    expect(pillar).toMatchObject({ role: 'pilar', parentId: service.id });
    expect(await pageOf('/blog/dolor-implante')).toMatchObject({ role: 'satelite', parentId: pillar.id, clicks: 10, clicksPrev: 90 });
    const [o] = await db.select().from(seoContentOverlaps).where(and(eq(seoContentOverlaps.projectId, A.project), eq(seoContentOverlaps.suggestion, 'unir')));
    expect(o.pageA < o.pageB).toBe(true);
    expect(o.signals.queries).toEqual(['implantes dentales precio', 'precio implante dental']);
    const arts = await db.select().from(seoArticles).where(eq(seoArticles.projectId, A.project));
    expect(arts.map((x) => x.kind).sort()).toEqual(['actualizar', 'fusionar', 'nuevo']);
    // El brief «el sarro, qué es» es la misma búsqueda con otro orden: no se propone.
    expect(arts.some((x) => /sarro/.test(x.keyword))).toBe(false);
    const links = await db.select().from(seoLinkSuggestions).where(eq(seoLinkSuggestions.projectId, A.project));
    const dolor = await pageOf('/blog/dolor-implante');
    expect(links.some((l) => l.fromPage === dolor.id && l.toPage === pillar.id)).toBe(false); // ya existe en el rastreo
    expect(links.some((l) => l.fromPage === dolor.id && l.toPage === service.id && l.kind === 'a_servicio')).toBe(true);
  });

  it('construir dos veces no duplica ni cambia nada', async () => {
    const before = await rows();
    const r = await buildInventory(A.tenant, A.project);
    expect(await rows()).toEqual(before);
    expect(r).toMatchObject({ created: 0, inactive: 0, proposals: { created: 0, retired: 0 } });
  });

  it('respeta lo corregido campo a campo y sigue poniendo al día lo demás', async () => {
    const dolor = await pageOf('/blog/dolor-implante');
    expect(await correctPage(A.tenant, A.project, dolor.id, { role: 'suelta' })).toMatchObject({ ok: true });
    await db.update(seoContentPages).set({ clicks: 1, pageType: 'otra' }).where(eq(seoContentPages.id, dolor.id));
    await buildInventory(A.tenant, A.project);
    expect(await pageOf('/blog/dolor-implante')).toMatchObject({ role: 'suelta', parentId: null, locked: ['role'], classifiedBy: 'persona', clicks: 10, pageType: 'articulo' });
    expect((await correctPage(A.tenant, A.project, dolor.id, { role: 'servicio' })).ok).toBe(false); // un artículo no es página de servicio
    expect((await correctPage(A.tenant, A.project, dolor.id, { role: 'satelite', parentId: dolor.id })).ok).toBe(false);
    await correctPage(A.tenant, A.project, dolor.id, { automatic: true });
    await buildInventory(A.tenant, A.project);
    expect(await pageOf('/blog/dolor-implante')).toMatchObject({ role: 'satelite', locked: [], classifiedBy: 'reglas' });
  });

  it('conserva las decisiones: solape, enlace descartado y propuesta descartada', async () => {
    const [o] = await db.select().from(seoContentOverlaps).where(and(eq(seoContentOverlaps.projectId, A.project), eq(seoContentOverlaps.suggestion, 'unir')));
    const [l] = await db.select().from(seoLinkSuggestions).where(eq(seoLinkSuggestions.projectId, A.project));
    const [n] = await db.select().from(seoArticles).where(and(eq(seoArticles.projectId, A.project), eq(seoArticles.kind, 'nuevo')));
    expect((await decideOverlap(A.tenant, A.project, o.id, 'unir', 'Prueba')).ok).toBe(true);
    expect((await setLinkStatus(A.tenant, A.project, l.id, 'descartado')).ok).toBe(true);
    expect((await decideProposal(A.tenant, A.project, n.id, 'descartada', 'Prueba')).ok).toBe(true);
    await buildInventory(A.tenant, A.project);
    const after = async () => (await db.select().from(seoContentOverlaps).where(eq(seoContentOverlaps.id, o.id)))[0];
    expect(await after()).toMatchObject({ status: 'decidido', decision: 'unir', decidedBy: 'Prueba' });
    expect((await db.select().from(seoLinkSuggestions).where(eq(seoLinkSuggestions.id, l.id)))[0].status).toBe('descartado');
    expect((await db.select().from(seoArticles).where(eq(seoArticles.id, n.id)))[0]).toMatchObject({ decision: 'descartada', decidedBy: 'Prueba' });
    // Decidido el solape, Brain retira la propuesta de unir que nadie había tocado.
    const [f] = await db.select().from(seoArticles).where(and(eq(seoArticles.projectId, A.project), eq(seoArticles.kind, 'fusionar')));
    expect(f).toMatchObject({ decision: 'descartada', decidedBy: 'Brain', decidedAt: null });
  });

  it('aprobar una propuesta solo la decide, una vez', async () => {
    const [a] = await db.select().from(seoArticles).where(and(eq(seoArticles.projectId, A.project), eq(seoArticles.kind, 'actualizar')));
    expect(await decideProposal(A.tenant, A.project, a.id, 'aprobada', 'Prueba')).toEqual({ ok: true, id: a.id });
    expect((await decideProposal(A.tenant, A.project, a.id, 'descartada', 'Prueba')).ok).toBe(false);
    expect((await db.select().from(seoArticles).where(eq(seoArticles.id, a.id)))[0]).toMatchObject({ decision: 'aprobada', briefId: null });
  });

  it('otra cuenta ni lee ni toca nada', async () => {
    const page = await pageOf('/implantes-dentales');
    const [o] = await db.select().from(seoContentOverlaps).where(eq(seoContentOverlaps.projectId, A.project));
    const [l] = await db.select().from(seoLinkSuggestions).where(eq(seoLinkSuggestions.projectId, A.project));
    const [a] = await db.select().from(seoArticles).where(eq(seoArticles.projectId, A.project));
    expect(await getContentMap(B.tenant, A.project)).toBeNull();
    expect(await getAnchorConflicts(B.tenant, A.project)).toEqual([]);
    await expect(buildInventory(B.tenant, A.project)).rejects.toThrow('Proyecto no encontrado');
    for (const project of [A.project, B.project]) {
      expect((await correctPage(B.tenant, project, page.id, { role: 'suelta' })).ok).toBe(false);
      expect((await decideOverlap(B.tenant, project, o.id, 'dejar', 'X')).ok).toBe(false);
      expect((await setLinkStatus(B.tenant, project, l.id, 'hecho')).ok).toBe(false);
      expect((await decideProposal(B.tenant, project, a.id, 'propuesta', 'X')).ok).toBe(false);
    }
    expect(await pageOf('/implantes-dentales')).toMatchObject({ role: 'servicio', locked: [] });
  });

  it('sin rastreo ni Search Console no falla y lo dice', async () => {
    const r = await buildInventory(B.tenant, B.project);
    expect(r).toMatchObject({ pages: 0, sources: { crawledAt: null, searchConsoleTo: null } });
    expect(await getContentMap(B.tenant, B.project)).toMatchObject({ pages: [], sources: { crawledAt: null, searchConsoleTo: null } });
  });

  it('las seis vistas se pintan con datos reales, sin huecos raros en el texto', async () => {
    const m = (await getContentMap(A.tenant, A.project))!;
    expect(clusters(m).groups[0].pillar?.url).toBe(`${HOST}/blog/guia-implantes`);
    const base = '/x';
    const common = { projectId: A.project, canEdit: true };
    const html = [
      createElement(MapaVista, { mapa: m, base }),
      createElement(PaginasVista, { ...common, dirige: true, paginas: m.pages, inicial: { tipo: '', intencion: '', papel: '' } }),
      createElement(SolapesVista, { ...common, solapes: m.overlaps, sinBusquedas: false }),
      createElement(EnlacesVista, { ...common, enlaces: m.links, aisladas: m.pages, conflictos: [], sinRastreo: false }),
      createElement(PropuestasVista, { ...common, propuestas: m.approved, aprobadas: m.approved, descartadas: m.discarded, nombres: {}, responsable: null }),
      createElement(CalendarioVista, { articulos: m.approved, projectId: A.project, base })
    ].map((e) => renderToStaticMarkup(e));
    for (const x of html) {
      expect(x.length).toBeGreaterThan(200);
      expect(x.replace(/<[^>]+>/g, ' ')).not.toMatch(/undefined|NaN|\bnull\b|a_servicio|a_pilar|transaccional/);
    }
    const reader = renderToStaticMarkup(createElement(SolapesVista, { ...common, canEdit: false, solapes: m.overlaps, sinBusquedas: false }));
    expect(reader).not.toContain('<button');
  });

  it('rastreo nuevo: la página que redirige se va del mapa y el solape queda resuelto; el enlace puesto, hecho', async () => {
    const dolor = await pageOf('/blog/dolor-implante');
    const service = await pageOf('/implantes-dentales');
    await crawl(
      A,
      WEB.map((p) => (p.path === '/blog/cuanto-cuesta-implante' ? { ...p, status: 301, to: '/blog/precio-implantes' } : p)),
      [['/blog/dolor-implante', '/implantes-dentales', 'ver el tratamiento'], ['/blog/guia-implantes', '/blog/cuanto-cuesta-implante', 'coste']],
      new Date('2026-12-25T10:00:00Z')
    );
    await buildInventory(A.tenant, A.project);
    expect((await pageOf('/blog/cuanto-cuesta-implante')).active).toBe(false);
    const [o] = await db.select().from(seoContentOverlaps).where(and(eq(seoContentOverlaps.projectId, A.project), eq(seoContentOverlaps.decision, 'unir')));
    expect(o.status).toBe('resuelto');
    // El enlace a la página redirigida cuenta para la buena.
    expect((await pageOf('/blog/precio-implantes')).inlinks).toBe(1);
    const status = async () => (await db.select().from(seoLinkSuggestions).where(and(eq(seoLinkSuggestions.fromPage, dolor.id), eq(seoLinkSuggestions.toPage, service.id))))[0]?.status;
    expect(['hecho', 'descartado']).toContain(await status());
  });

  it('un rastreo a medias o una página con error temporal no borran nada del mapa', async () => {
    await crawl(A, WEB.slice(0, 2).map((p, i) => (i ? { ...p, status: 503 } : p)), [], new Date('2026-12-26T01:00:00Z'), 500);
    const r = await buildInventory(A.tenant, A.project);
    expect(r).toMatchObject({ inactive: 0, sources: { crawlTruncated: true } });
    expect(await pageOf('/implantes-dentales')).toMatchObject({ active: true, role: 'servicio' });
  });

  it('una propuesta que alguien ya publicó se retira sola', async () => {
    const [extra] = await db.insert(seoArticles).values({ tenantId: A.tenant, projectId: A.project, title: 'Guía', keyword: 'guía implantes dentales', dedupeKey: keywordKey('guía implantes dentales'), why: 'x' }).returning();
    await db.insert(seoTopics).values({ tenantId: A.tenant, projectId: A.project, topicKey: 'q:x', name: 'guía implantes dentales', origin: 'parecido', metrics: { impresiones: 900, valor: 3 } });
    await buildInventory(A.tenant, A.project);
    expect((await db.select().from(seoArticles).where(eq(seoArticles.id, extra.id)))[0]).toMatchObject({ decision: 'descartada', decidedAt: null });
  });
});
