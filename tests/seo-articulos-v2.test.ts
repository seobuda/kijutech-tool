// SEO v2 · del artículo aprobado al borrador con imágenes (26 dic 2026): reglas puras y, contra la base (cuentas propias),
// tope de imágenes, simulador solo en la DEMO, un solo camino a WordPress y aislamiento entre cuentas. Sin red: `fetch` falla.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, crawlRuns, jobs, projectAssets, projects, seoArticleImages, seoArticles, seoBriefs, seoContentPages, seoDataSpend, seoProjectSettings, tenants, users, webSettings, webSites } from '@/lib/db/schema';
import { wpUserProblem, WP_MEDIA_ENABLED } from '@/lib/core/connections-rules';
import { uploadWordPressMedia } from '@/lib/core/connections';
import { sha1 } from '@/lib/core/crawl-extract';
import { DEMO_SLUG } from '@/lib/core/demo';
import { sanitizeArticleHtml } from '@/lib/seo/contenido/article-rules';
import { briefToWordPress, checkWordPressDrafts, markBriefUsed, requestArticle } from '@/lib/seo/contenido/briefs';
import { trasRevision } from '@/lib/seo/tareas/tareas';
import { entradasWeb, registerEntradasWeb } from '@/lib/core/entradas';
import { entradas } from '@/lib/web/entradas';
import { seal } from '@/lib/web/store';
import { WebFalsa } from './web-runs-sim';
import { allowedUrl, ALT_MAX, articleChecks, articleStep, composeArticle, draftBlock, enlaceAContacto, language, linkTargets, paginasAfines, palabrasRepetidas, placeImages, planImages, renderFinalHtml, unconfirmed, type CheckInput, type InventoryPage } from '@/lib/seo/articulos/rules';
import { geminiImageBytes, generateImage, ImageError, imageInfo, imageSpentThisMonth, placeholderPng, registerImageProvider, reserveImageSpend } from '@/lib/seo/articulos/imagenes';
import { ARTICLES_JOB, advanceArticle, advanceArticles, assignArticle, avanzarYa, briefToArticle, coverChoices, createDraft, getArticle, imageFile, listArticles, markPublished, planArticle, publishArticle, recheck, regenerateImage, reviewPublish, saveArticleHtml, setAlt, setCover, startArticle, unpublishArticle } from '@/lib/seo/articulos/articulos';

const page = (id: string, url: string, q: string | null, extra: Partial<InventoryPage> = {}): InventoryPage => ({ id, url, title: null, h1: null, mainQuery: q, topic: null, service: null, ...extra });
const SITE = 'https://www.clinica.example';
const FILL = 'Un texto corriente con palabras para llegar a la longitud que hace falta en la prueba de los enlaces y del control. '.repeat(4);
const TEXT = `<h2>Guía de implantes para empezar</h2><p>${FILL}</p><p>En la guía de implantes lo contamos. ${FILL}</p><h2>El precio</h2><p>Los implantes en la clínica se revisan cada año. ${FILL}</p><p>${FILL}</p><p>${FILL}</p><p>${FILL}</p><p>${FILL}</p><p>${FILL}</p><p>${FILL}</p>`;

describe('artículo: paso', () => {
  const base = { decision: 'aprobada', briefStatus: 'borrador', hasArticle: true, hasFinalHtml: true, images: { total: 4, ready: 1 }, imagesOff: false, wpPostId: null };
  it('las imágenes frenan solo hasta que pasa el control', () => {
    expect(articleStep(base)).toBe('imagenes');
    expect(articleStep({ ...base, checked: true })).toBe('control');
    expect(articleStep({ ...base, imagesOff: true })).toBe('control');
    expect(articleStep({ ...base, wpPostId: 0 })).toBe('imagenes'); // 0 = creando, todavía no hay borrador
  });
});

describe('artículo: plan de imágenes', () => {
  it('portada y como mucho 3 interiores, tras un H2 con contenido, sin texto ni marcas ni rostros', () => {
    const html = ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Preguntas frecuentes'].map((h) => `<h2>${h}</h2><p>x</p>`).join('');
    const plan = planImages({ title: 'T'.repeat(60) + ' palabra'.repeat(20), keyword: 'implantes', html });
    expect(plan.map((p) => [p.slot, p.position, p.afterHeading])).toEqual([['portada', 0, null], ['interior', 1, 'Uno'], ['interior', 2, 'Dos'], ['interior', 3, 'Cuatro']]);
    for (const p of plan) {
      expect(p.alt.length).toBeGreaterThan(0);
      expect(p.alt.length).toBeLessThanOrEqual(ALT_MAX);
      expect(p.prompt).toMatch(/Sin texto.*Sin logotipos ni marcas.*Sin rostros reconocibles/);
    }
    expect(planImages({ title: 'Solo', keyword: 'k', html: '<p>sin apartados</p>' })).toHaveLength(1);
  });
});

describe('artículo: páginas afines sin mapa', () => {
  const web = ['Ideas frescas para decorar habitaciones', 'Cómo decorar la habitación infantil', 'Decorar la cocina', 'Decorar el salón', 'Decorar la terraza', 'Ideas para decorar el baño', 'Decorar con plantas', 'Ideas para decorar en Navidad', 'Decorar la entrada', 'Decorar el despacho'].map((h, i) => page(`a${i}`, `${SITE}/a${i}`, '', { h1: h, mainQuery: null }));
  it('une por lo que distingue a la página, no por lo que repite toda la web', () => {
    expect(paginasAfines({ keyword: 'decoracion habitacion bebe', title: 'Decoración habitación bebé: por dónde empezar' }, web).map((p) => p.id).sort()).toEqual(['a0', 'a1']);
    expect(palabrasRepetidas(`<p>${'La <strong>fuerza</strong> del Entrenamiento con barra, para empezar. '.repeat(3)}</p><p>Entrenamiento y más entrenamiento</p>`)).toMatchObject({ tema: [], otras: ['entrenamiento', 'fuerza', 'barra'] });
    expect(palabrasRepetidas('<p>Terraza y barro. Terraza y barro. Terraza y barro.</p>', ['Terrazas pequeñas'])).toEqual({ tema: ['terraza'], otras: ['barro'], orden: ['terraza', 'barro'] });
    expect(paginasAfines({ keyword: 'fuentes de agua', title: 'Ideas de fuentes para decorar' }, web)).toEqual([]);
  });
  it('una palabra que solo está en el título no basta', () => {
    const mas = [...web, page('alf', `${SITE}/alf`, '', { h1: 'Alfombras a medida: la tendencia', mainQuery: null }), page('loc', `${SITE}/loc`, '', { h1: 'Reformar tu local comercial: consejos para evitar errores', mainQuery: null }), page('dor', `${SITE}/dor`, '', { h1: 'Dormitorio japonés sin caer en tópicos', mainQuery: null })];
    expect(paginasAfines({ keyword: 'cuadros para dormitorios', title: 'Cuadros para dormitorios: medidas, altura y estilos' }, mas).map((p) => p.id)).toEqual(['dor']);
    expect(paginasAfines({ keyword: 'decoracion habitacion bebe', title: 'Decoración habitación bebé: por dónde empezar y qué evitar' }, mas).map((p) => p.id).sort()).toEqual(['a0', 'a1']);
  });
  it('con los apartados de cada página, no une por una palabra suelta', () => {
    const con = (id: string, h1: string, headings: string[]) => ({ ...page(id, `${SITE}/${id}`, '', { h1, mainQuery: null }), headings });
    const sitio = [
      con('ext', 'Renueva tu espacio exterior', ['Materiales que aguantan', 'Plantas para el jardín']),
      con('ter', 'Terrazas pequeñas: cómo aprovechar el espacio', ['Plantas y color', 'Muebles de exterior']),
      con('sin', 'Maceteros de exterior modernos', []),
      con('esc', 'Cómo elegir la escalera de caracol exterior ideal', ['Materiales', 'En el jardín', 'En la terraza']),
      ...['Cocinas blancas', 'Salón nórdico', 'Baños con ducha', 'Alfombras de lana', 'Cortinas o estores', 'Lámparas de pie', 'Despachos en casa', 'Recibidores estrechos', 'Cuadros grandes', 'Suelos vinílicos', 'Papel pintado', 'Espejos redondos'].map((t, i) => con(`o${i}`, t, ['Medidas', 'Precio']))
    ];
    const texto = 'Maceteros de exterior para tu terraza o jardín. El espacio, las plantas y los materiales del macetero importan. Plantas de terraza y jardín: renueva la tierra. Materiales para la terraza. Plantas, jardín y materiales. En terrazas pequeñas hay que aprovechar cada rincón.';
    const sin = sitio.filter((p) => p.id !== 'sin');
    expect(paginasAfines({ keyword: 'maceteros exterior', title: 'Maceteros de exterior', texto }, sin).map((p) => p.id).sort()).toEqual(['ext', 'ter']);
    // Una sin apartados que habla de lo mismo también entra.
    expect(paginasAfines({ keyword: 'maceteros exterior', title: 'Maceteros de exterior', texto }, sitio).map((p) => p.id)).toContain('sin');
    expect(paginasAfines({ keyword: 'seguro de coche', title: 'Seguro de coche', texto: 'Seguro, coche, póliza. '.repeat(4) }, sitio)).toEqual([]);
    // Un lateral con los mismos titulares en toda la web no cuenta: ni tapa lo que trata cada página ni une a las demás.
    const lateral = sin.map((p) => ({ ...p, headings: [...p.headings, 'Novedades', 'Terraza y jardín: plantas de exterior', 'Maceteros y materiales'] }));
    expect(paginasAfines({ keyword: 'maceteros exterior', title: 'Maceteros de exterior', texto }, lateral).map((p) => p.id).sort()).toEqual(['ext', 'ter']);
  });
  it('si la búsqueda no sale en ninguna página, une por lo que el texto repite, con dos palabras en común', () => {
    const gim = ['Cómo ganar masa muscular en casa', 'Cremas para piel seca', 'El ejercicio de fuerza prolonga la juventud', 'Antes de elegir champú: lo que conviene', 'Maquillaje de noche', 'Dieta sin gluten', 'Cuidar las uñas', 'Peinados fáciles', 'Aceites para el pelo', 'Dormir mejor', 'Rutina de manos', 'Ropa de verano'].map((h, i) => page(`g${i}`, `${SITE}/g${i}`, '', { h1: h, mainQuery: null }));
    const texto = 'Antes conviene saber que ganar masa muscular pide fuerza. '.repeat(3) + 'El ejercicio con barra. '.repeat(3);
    const a = { keyword: 'body pump', title: 'Body pump: qué es' };
    expect(paginasAfines({ ...a, texto }, gim).map((p) => p.id).sort()).toEqual(['g0', 'g2']);
    expect(paginasAfines(a, gim)).toEqual([]);
  });
  it('van detrás de las del mapa, sin repetir', () => {
    expect(linkTargets({ pillar: web[0], service: null, siblings: [], afines: [web[0], web[1]], exclude: [] }).map((t) => t.url)).toEqual([web[0].url, web[1].url]);
  });
});

describe('artículo: enlaces después de la limpieza', () => {
  const pilar = page('p', `${SITE}/guia`, 'guía de implantes');
  const servicio = page('s', `${SITE}/implantes`, 'implantes en la clínica');
  const hermano = page('h', `${SITE}/cuidados?a=1&b="2"`, 'cuidados tras la cirugía', { h1: 'Cuidados <b>&' });
  const inv = new Set([pilar.url, servicio.url, hermano.url]);
  const targets = linkTargets({ pillar: pilar, service: servicio, siblings: [hermano, pilar], exclude: [] });

  it('enlaza dentro de un párrafo que ya lo dice, nunca en un encabezado; lo que no cabe va al final, escapado', () => {
    const r = composeArticle({ html: TEXT, targets, inventory: inv, site: SITE });
    expect(r.html).toContain('<h2>Guía de implantes para empezar</h2>');
    expect(r.html).toContain(`En la <a href="${pilar.url}">guía de implantes</a> lo contamos`);
    expect(r.html).toContain(`Los <a href="${servicio.url}">implantes en la clínica</a>`);
    expect(r.html).toMatch(/Te puede interesar: <a href="[^"<]*&amp;b=&quot;2&quot;">Cuidados &lt;b&gt;&amp;<\/a>\.<\/p>$/);
    expect(r.links.map((l) => [l.url, l.after])).toEqual([[pilar.url, 'Guía de implantes para empezar'], [servicio.url, 'El precio'], [hermano.url, 'Al final']]);
    // La limpieza de siempre sigue quitándolo todo.
    expect(sanitizeArticleHtml(r.html)).not.toMatch(/<a\b/);
  });
  it('la página de contacto se enlaza donde se nombra; si no se nombra, no sale al final', () => {
    const url = `${SITE}/contacto/`;
    const con = new Set([...inv, url]);
    const r = composeArticle({ html: `${TEXT}<p>Escríbenos desde nuestra página de contacto.</p>`, targets: [enlaceAContacto(url), ...targets], inventory: con, site: SITE });
    expect(r.html).toContain(`nuestra <a href="${url}">página de contacto</a>.`);
    expect(composeArticle({ html: TEXT, targets: [enlaceAContacto(url), ...targets], inventory: con, site: SITE }).html).not.toContain(url);
  });
  it('como mucho uno cada 150 palabras y nunca a la propia página', () => {
    expect(composeArticle({ html: '<p>La guía de implantes es corta.</p>', targets, inventory: inv, site: SITE }).links).toEqual([]);
    expect(linkTargets({ pillar: pilar, service: servicio, siblings: [], exclude: [pilar.url] }).map((t) => t.url)).toEqual([servicio.url]);
  });
  it('solo el inventario y la propia web', () => {
    expect(allowedUrl(pilar.url, inv, SITE)).toBe(true);
    expect(allowedUrl(`${SITE}/otra`, inv, SITE)).toBe(false);
    for (const u of ['https://mala.example/guia', 'javascript:alert(1)', 'https://u:p@www.clinica.example/x', 'https://www.clinica.example:8443/x']) expect(allowedUrl(u, new Set([u]), SITE), u).toBe(false);
    expect(allowedUrl(pilar.url, inv, null)).toBe(false);
    expect(composeArticle({ html: TEXT, targets, inventory: new Set(), site: SITE }).html).not.toContain('<a');
  });
  it('al pintarlo solo sobreviven los enlaces del inventario', () => {
    const html = `<p onclick="x">Hola <a href="${pilar.url}">guía</a> y <a href="https://mala.example/">mala</a> <a href="${pilar.url}" onclick="x">rara</a><script>alert(1)</script></p>`;
    expect(renderFinalHtml(html, inv, SITE)).toBe(`<p>Hola <a href="${pilar.url}">guía</a> y mala rara</p>`);
  });
  it('las imágenes van tras su apartado, con el alt escapado y solo de la web del cliente', () => {
    const h = placeImages('<h2>Uno</h2><p>x</p>', [{ afterHeading: 'Uno', url: `${SITE}/a.png`, alt: '"><script>' }, { afterHeading: 'Uno', url: 'https://mala.example/a.png', alt: 'x' }], SITE);
    expect(h).toBe(`<h2>Uno</h2>\n<figure><img src="${SITE}/a.png" alt="&quot;&gt;&lt;script&gt;"></figure><p>x</p>`);
  });
});

describe('artículo: control', () => {
  const ok: CheckInput = { title: 'Cuánto dura un implante dental', keyword: 'cuánto dura un implante', finalHtml: `<h2>Cuidados</h2><p>${FILL}</p><p><a href="${SITE}/guia">guía</a></p>`, briefWords: 60, inventory: new Set([`${SITE}/guia`]), site: SITE, others: [], images: [{ slot: 'portada', status: 'lista', alt: 'Un implante' }] };
  const bad = (i: Partial<CheckInput>) => articleChecks({ ...ok, ...i }).filter((c) => !c.ok).map((c) => `${c.key}${c.blocking ? '!' : ''}`);
  it('avisa si ya hay una página del tema o si una revista habla como un negocio', () => {
    expect(bad({ suPagina: 'https://x.es/nutricion/diatermia-facial/' })).toContain('parecido');
    expect(bad({ suPagina: null })).not.toContain('parecido');
    expect(bad({ finalHtml: `${ok.finalHtml}<p>Escríbenos.</p>`, soloPublica: true })).toContain('vende');
    expect(bad({ finalHtml: `${ok.finalHtml}<p>Escríbenos.</p>` })).not.toContain('vende');
  });
  it('uno correcto pasa entero', () => expect(bad({})).toEqual([]));
  it('bloquean: enlace ajeno, dato sin confirmar, parecido alto y alt que falta', () => {
    expect(bad({ finalHtml: `${ok.finalHtml}<p><a href="https://mala.example/">x</a></p>` })).toEqual(['enlaces!']);
    expect(bad({ finalHtml: `${ok.finalHtml}<p><a class="x" href='https://mala.example/'>x</a></p>` })).toEqual(['enlaces!']);
    expect(bad({ finalHtml: `${ok.finalHtml}<p>Garantía de [verificar: años]</p>` })).toEqual(['datos!']);
    expect(bad({ others: [{ url: `${SITE}/ya`, title: '¿Cuánto dura un implante dental? | Clínica', h1: null, headings: [] }] })).toEqual(['parecido!']);
    expect(bad({ images: [{ slot: 'portada', status: 'lista', alt: ' ' }] })).toEqual(['alt!']);
  });
  it('avisan sin bloquear: sin imágenes, corto, otro idioma y búsqueda fuera del título', () => {
    expect(bad({ images: [] })).toEqual(['imagenes']);
    expect(bad({ briefWords: 2000 })).toEqual(['extension']);
    expect(bad({ finalHtml: `${ok.finalHtml}<p>This is the part of the text that you can read on your own and it is for you.</p>` })).toEqual(['idioma']);
    expect(bad({ title: 'Consejos de la clínica' })).toEqual(['titulo']);
  });
  it('marcas de dato pendiente, sin confundir el siglo XX ni la talla XXL', () => {
    expect(unconfirmed('Cuesta XX euros, plazo sin confirmar y [teléfono]')).toEqual(['XX', 'sin confirmar', '[teléfono]']);
    expect(unconfirmed('En el siglo XX había talla XXL y XXI ediciones')).toEqual([]);
    expect(language('Els implants duren molt i aquest és un dels temes que més ens pregunten per la clínica')).toBe('ca');
  });
  it('la puerta a WordPress exige aprobado, texto final y control sin bloqueos', () => {
    const c = { label: 'Datos', ok: true, blocking: true };
    const a = { decision: 'aprobada', finalHtml: '<p>x</p>', checkedAt: new Date(), checks: [c] };
    expect(draftBlock(a)).toBeNull();
    expect(draftBlock({ ...a, decision: 'propuesta' })).toMatch(/no está aprobado/);
    expect(draftBlock({ ...a, checkedAt: null })).toMatch(/Falta pasar el control/);
    expect(draftBlock({ ...a, checks: [] })).toMatch(/Falta pasar el control/);
    expect(draftBlock({ ...a, checks: [{ ...c, ok: false }] })).toMatch(/lo impide: datos/);
  });
});

describe('imágenes: bytes y WordPress apagado', () => {
  it('el PNG simulado es válido y se reconoce por su firma; un texto no', () => {
    const b = placeholderPng('hola');
    expect(imageInfo(b)).toEqual({ mime: 'image/png', width: 1200, height: 675 });
    expect(b.length).toBeLessThan(200_000);
    expect(imageInfo(Buffer.from('<svg onload=alert(1)>'.padEnd(64)))).toBeNull();
    expect(imageInfo(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 2, 163, 4, 176, 3, 1, 1]))).toEqual({ mime: 'image/jpeg', width: 1200, height: 675 });
  });
  it('de Gemini se lee la imagen final, no la del razonamiento', () => {
    const part = (s: string, thought = false) => ({ thought, inlineData: { mimeType: 'image/png', data: Buffer.from(s).toString('base64') } });
    expect(geminiImageBytes({ candidates: [{ content: { parts: [part('borrador', true), {}, part('final')] } }] })?.toString()).toBe('final');
    expect(geminiImageBytes({})).toBeNull();
  });
  it('subir medios está apagado; la variante estricta solo admite upload_files de más', async () => {
    expect(WP_MEDIA_ENABLED).toBe(false);
    await expect(uploadWordPressMedia(crypto.randomUUID(), crypto.randomUUID(), { data: placeholderPng('x'), mime: 'image/png', name: 'x', alt: 'x' })).rejects.toThrow(/no está activado/);
    const me = (extra: Record<string, boolean>) => ({ roles: ['contributor'], capabilities: { read: true, edit_posts: true, delete_posts: true, contributor: true, ...extra } });
    expect(wpUserProblem(me({ upload_files: true }))).toMatch(/upload_files/);
    expect(wpUserProblem(me({ upload_files: true }), { allowMedia: true })).toBeNull();
    expect(wpUserProblem(me({}), { allowMedia: true })).toMatch(/no puede subir/);
    for (const c of ['publish_posts', 'manage_options', 'edit_others_posts', 'edit_pages', 'cosa_de_un_plugin']) expect(wpUserProblem(me({ upload_files: true, [c]: true }), { allowMedia: true }), c).toMatch(/de más/);
    expect(wpUserProblem({ ...me({ upload_files: true }), roles: ['author'] }, { allowMedia: true })).toMatch(/Colaborador/);
  });
});

// --- Base de datos ----------------------------------------------------------------------------------------------------------

const SLUGS = ['seg-test-art-a', 'seg-test-art-b', DEMO_SLUG];
type Cuenta = { t: string; project: string; pillar: string };
const WEB = 'https://www.artculos-prueba.example';
async function cleanup() {
  for (const t of await db.select().from(tenants).where(inArray(tenants.slug, SLUGS))) {
    await db.delete(projects).where(eq(projects.tenantId, t.id));
    await db.delete(clients).where(eq(clients.tenantId, t.id));
    await db.delete(users).where(eq(users.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
}
async function cuenta(slug: string): Promise<Cuenta> {
  const [t] = await db.insert(tenants).values({ name: slug, slug }).returning();
  const [u] = await db.insert(users).values({ tenantId: t.id, name: 'Prueba', email: `${slug}@kijutech.test`, passwordHash: 'x' }).returning();
  const [c] = await db.insert(clients).values({ tenantId: t.id, name: `Cliente ${slug}` }).returning();
  const [p] = await db.insert(projects).values({ tenantId: t.id, name: 'Artículos', clientId: c.id, createdBy: u.id, service: 'seo' }).returning();
  const [w] = await db.insert(clientAssets).values({ tenantId: t.id, clientId: c.id, kind: 'web', value: WEB, isPrimary: true }).returning();
  await db.insert(projectAssets).values({ projectId: p.id, clientAssetId: w.id });
  const [pillar] = await db.insert(seoContentPages).values({ tenantId: t.id, projectId: p.id, url: `${WEB}/guia`, urlHash: sha1(`${WEB}/guia`), title: 'Guía de implantes', mainQuery: 'guía de implantes', pageType: 'articulo', role: 'pilar' }).returning();
  return { t: t.id, project: p.id, pillar: pillar.id };
}
let n = 0;
async function articulo(c: Cuenta, over: Partial<typeof seoArticles.$inferInsert> = {}): Promise<string> {
  const [a] = await db.insert(seoArticles).values({ tenantId: c.t, projectId: c.project, title: `Artículo ${++n}`, keyword: 'cuánto dura un implante', dedupeKey: `t:${n}`, why: 'Prueba', decision: 'aprobada', pillarPageId: c.pillar, ...over }).returning();
  return a.id;
}
/** Artículo con su brief y su texto ya escritos, sin pasar por la IA. */
async function conTexto(c: Cuenta, html = TEXT): Promise<{ id: string; briefId: string }> {
  const [b] = await db.insert(seoBriefs).values({ tenantId: c.t, projectId: c.project, keyword: 'cuánto dura un implante', status: 'borrador', data: { words: 300, article: { title: 'Cuánto dura un implante dental', meta: 'm', slug: 's', html, words: 600, at: 'v1' } } }).returning();
  return { id: await articulo(c, { briefId: b.id }), briefId: b.id };
}
const ajustes = (c: Cuenta, imageProvider: string, usd: string, autoDraft = false) => {
  const v = { imageProvider, imageBudgetUsd: usd, autoDraft };
  return db.insert(seoProjectSettings).values({ projectId: c.project, tenantId: c.t, ...v }).onConflictDoUpdate({ target: seoProjectSettings.projectId, set: v });
};
const imagen = async (c: Cuenta, articleId: string, position = 1) => (await db.insert(seoArticleImages).values({ tenantId: c.t, articleId, slot: 'interior', position, prompt: 'p', alt: 'Una imagen' }).returning())[0].id;
const estado = async (id: string) => (await db.select().from(seoArticleImages).where(eq(seoArticleImages.id, id)))[0];

describe('artículos contra la base', () => {
  let A: Cuenta;
  let B: Cuenta;
  let D: Cuenta;
  const previo = process.env.SEO_DEMO;
  const pagadas = vi.fn();
  let falla: Error | null = null;
  const red = vi.fn(async () => {
    throw new Error('sin red en las pruebas');
  });
  beforeAll(async () => {
    vi.stubGlobal('fetch', red);
    await cleanup();
    A = await cuenta(SLUGS[0]);
    B = await cuenta(SLUGS[1]);
    D = await cuenta(DEMO_SLUG);
    // Proveedor de pago de mentira, con la clave del real: nunca se llama a Google.
    registerImageProvider({
      key: 'gemini',
      costUsd: 0.06,
      simulated: false,
      async generate({ prompt }) {
        pagadas();
        await new Promise((r) => setTimeout(r, 30));
        if (falla) throw falla;
        return { mime: 'image/png', data: placeholderPng(prompt, 40, 20), width: 40, height: 20, costUsd: 0.06 };
      }
    });
  });
  beforeEach(() => {
    process.env.SEO_DEMO = '1';
    pagadas.mockClear();
    falla = null;
  });
  afterAll(async () => {
    if (previo === undefined) delete process.env.SEO_DEMO;
    else process.env.SEO_DEMO = previo;
    vi.unstubAllGlobals();
    await cleanup();
  });

  it('sin proveedor o con tope 0 no se genera nada y el artículo sigue hasta el control', async () => {
    const { id } = await conTexto(A);
    const im = await imagen(A, id, 9);
    await ajustes(A, 'ninguno', '5');
    expect((await generateImage(A.t, im)).error).toMatch(/Sin proveedor/);
    await ajustes(A, 'gemini', '0');
    expect((await generateImage(A.t, im)).error).toMatch(/tope de imágenes es 0/);
    expect(await reserveImageSpend(A.t, A.project, 'gemini', 0.06)).toBe(false);
    expect((await advanceArticle(A.t, id)).step).toBe('control');
    expect(pagadas).not.toHaveBeenCalled();
    expect((await estado(im)).status).toBe('pendiente');
    expect(await imageSpentThisMonth(A.project)).toBe(0);
  });

  it('lo que Brain acaba de publicar ya se enlaza, hasta que un rastreo posterior no lo encuentra', async () => {
    await ajustes(B, 'ninguno', '0');
    const url = `${WEB}/limpieza-de-implantes/`;
    const otras = ['Ortodoncia en adultos', 'Blanqueamiento en casa', 'Caries infantiles', 'Encías que sangran', 'Cepillos eléctricos', 'Carillas de porcelana', 'Férulas de noche', 'Muelas del juicio'];
    await db.insert(seoContentPages).values(otras.map((t, i) => ({ tenantId: B.t, projectId: B.project, url: `${WEB}/o${i}`, urlHash: sha1(`${WEB}/o${i}`), title: t, pageType: 'articulo', role: 'suelta' })));
    const [b] = await db.insert(seoBriefs).values({ tenantId: B.t, projectId: B.project, keyword: 'limpieza de implantes', status: 'usado', publishedUrl: url, data: { article: { title: 'Limpieza de implantes dentales', meta: 'm', slug: 'l', html: '<h2>Cuánto dura el implante limpio</h2><p>x</p>', words: 600, at: 'v1' } } }).returning();
    const enlaza = async () => {
      const { id } = await conTexto(B, `<h2>La limpieza</h2>${'<p>La limpieza de un implante se hace en la clínica, con calma y cada pocos meses, para que dure muchos años sano.</p>'.repeat(25)}`);
      await advanceArticle(B.t, id);
      return ((await getArticle(B.t, id))!.links as { url: string }[]).some((l) => l.url === url);
    };
    expect(await enlaza()).toBe(true);
    const [run] = await db.insert(crawlRuns).values({ tenantId: B.t, projectId: B.project, target: 'propio', rootUrl: WEB, status: 'hecho', createdAt: new Date(Date.now() + 60_000) }).returning();
    expect(await enlaza()).toBe(false);
    await db.delete(crawlRuns).where(eq(crawlRuns.id, run.id));
    await db.delete(seoBriefs).where(eq(seoBriefs.id, b.id));
    await db.delete(seoContentPages).where(and(eq(seoContentPages.projectId, B.project), inArray(seoContentPages.title, otras)));
  });

  it('dos a la vez no superan el tope, y borrar el artículo no lo libera', async () => {
    await ajustes(A, 'gemini', '0.10'); // cabe una de 0,06
    const { id } = await conTexto(A);
    const ims = [await imagen(A, id, 1), await imagen(A, id, 2)];
    const r = await Promise.all(ims.map((i) => generateImage(A.t, i)));
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(r.find((x) => !x.ok)?.error).toMatch(/tope de imágenes de este mes/);
    expect(pagadas).toHaveBeenCalledTimes(1);
    expect(await imageSpentThisMonth(A.project)).toBeCloseTo(0.06);
    await db.delete(seoArticles).where(eq(seoArticles.id, id));
    expect(await imageSpentThisMonth(A.project)).toBeCloseTo(0.06);
  });

  it('dos clics en la misma imagen son un solo pago; un fallo sin cobro devuelve la reserva y uno dudoso no', async () => {
    await ajustes(A, 'gemini', '50');
    const { id } = await conTexto(A);
    const im = await imagen(A, id);
    const antes = await imageSpentThisMonth(A.project);
    const r = await Promise.all([generateImage(A.t, im), generateImage(A.t, im)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(pagadas).toHaveBeenCalledTimes(1);
    falla = new ImageError('Gemini respondió 429.');
    expect((await generateImage(A.t, im, { retry: true })).ok).toBe(false);
    expect(await imageSpentThisMonth(A.project)).toBeCloseTo(antes + 0.06);
    expect((await estado(im)).status).toBe('lista'); // la versión anterior sigue valiendo
    falla = new ImageError('Gemini no respondió a tiempo.', true);
    await generateImage(A.t, im, { retry: true });
    expect(await imageSpentThisMonth(A.project)).toBeCloseTo(antes + 0.12);
  });

  it('el simulador se niega en una cuenta normal, y la DEMO nunca usa el de pago', async () => {
    const { id } = await conTexto(A);
    await ajustes(A, 'simulado', '5');
    expect((await generateImage(A.t, await imagen(A, id))).error).toMatch(/solo existen en la cuenta DEMO/);
    const d = await conTexto(D);
    await ajustes(D, 'gemini', '5');
    expect((await generateImage(D.t, await imagen(D, d.id))).error).toMatch(/no usa servicios de pago/);
    expect(pagadas).not.toHaveBeenCalled();
  });

  it('un enlace ajeno bloquea el control y el borrador; rehacer los enlaces lo arregla', async () => {
    await ajustes(A, 'ninguno', '0');
    const { id, briefId } = await conTexto(A);
    await advanceArticle(A.t, id);
    const [a] = await db.select().from(seoArticles).where(eq(seoArticles.id, id));
    expect(a.links).toEqual([{ url: `${WEB}/guia`, anchor: 'guía de implantes', reason: 'Guía principal del tema', after: 'Guía de implantes para empezar' }]);
    await db.update(seoArticles).set({ finalHtml: `${a.finalHtml}<p><a href="https://mala.example/">x</a></p>` }).where(eq(seoArticles.id, id));
    expect((await recheck(A.t, id)).find((c) => c.key === 'enlaces')).toMatchObject({ ok: false, blocking: true });
    await expect(createDraft(A.t, id)).rejects.toThrow(/enlace que no es de esta web/);
    await expect(briefToWordPress(A.t, A.project, briefId)).rejects.toThrow(/lo impide/);
    expect((await getArticle(A.t, id))?.finalHtml).not.toContain('mala.example');
    expect((await recheck(A.t, id, { relink: true })).find((c) => c.key === 'enlaces')?.ok).toBe(true);
    // Una página que sale del mapa deja de ser enlazable.
    await db.update(seoContentPages).set({ indexable: false }).where(eq(seoContentPages.id, A.pillar));
    expect((await recheck(A.t, id)).find((c) => c.key === 'enlaces')?.ok).toBe(false);
    await db.update(seoContentPages).set({ indexable: true }).where(eq(seoContentPages.id, A.pillar));
  });

  it('sin mapa enlaza con una página de servicio cercana, y nunca con la portada ni con una que no sale en Google', async () => {
    await ajustes(A, 'ninguno', '0');
    const pon = (ruta: string, over: Partial<typeof seoContentPages.$inferInsert> = {}) => db.insert(seoContentPages).values({ tenantId: A.t, projectId: A.project, url: `${WEB}${ruta}`, urlHash: `afin${ruta}`, h1: 'Implantes dentales en un día', pageType: 'transaccional', ...over }).returning();
    const [servicio] = await pon('/implantes-en-un-dia');
    const otras = [...(await pon('/')), ...(await pon('/oculta', { indexable: false })), ...(await Promise.all(Array.from({ length: 9 }, (_, i) => pon(`/otra${i}`, { h1: `Ortodoncia infantil número ${i}` })))).flat()];
    const { id } = await conTexto(A);
    await db.update(seoArticles).set({ pillarPageId: null, servicePageId: null }).where(eq(seoArticles.id, id));
    await advanceArticle(A.t, id);
    const urls = ((await getArticle(A.t, id))?.links ?? []).map((l) => l.url);
    expect(urls).toContain(servicio.url);
    for (const u of [`${WEB}/`, `${WEB}/oculta`, `${WEB}/otra0`]) expect(urls).not.toContain(u);
    await db.delete(seoContentPages).where(inArray(seoContentPages.id, [servicio, ...otras].map((p) => p.id)));
  });

  it('un solo camino a WordPress: sin control pasado, el botón del brief se niega y libera el reclamo', async () => {
    const { id, briefId } = await conTexto(A);
    await expect(briefToWordPress(A.t, A.project, briefId)).rejects.toThrow(/Falta pasar el control/);
    const [b] = await db.select({ wp: seoBriefs.wpPostId }).from(seoBriefs).where(eq(seoBriefs.id, briefId));
    expect(b.wp).toBeNull();
    // Con el control pasado llega hasta la conexión del cliente, que aquí no existe.
    await advanceArticle(A.t, id);
    await expect(createDraft(A.t, id)).rejects.toThrow(/no tiene WordPress conectado/);
  });

  it('lo redactado desde Briefs pasa a Artículos una sola vez, y nunca entre cuentas', async () => {
    const nuevo = async (over: Partial<typeof seoBriefs.$inferInsert> = {}) => (await db.insert(seoBriefs).values({ tenantId: A.t, projectId: A.project, keyword: `férula dental ${++n}`, status: 'borrador', data: { article: { title: 'Férula dental: cuándo hace falta', meta: 'm', slug: 's', html: TEXT, words: 600, at: 'v1' } }, ...over }).returning())[0];
    const b = await nuevo();
    const r = await briefToArticle(A.t, A.project, b.id, 'Jesús');
    expect(r.ok).toBe(true);
    const id = r.ok ? r.articleId : '';
    expect(await getArticle(A.t, id, A.project)).toMatchObject({ title: 'Férula dental: cuándo hace falta' });
    expect(await briefToArticle(A.t, A.project, b.id, 'Jesús')).toEqual({ ok: true, articleId: id });
    expect((await briefToArticle(B.t, B.project, b.id, 'Otro')).ok).toBe(false);
    expect((await briefToArticle(A.t, A.project, (await nuevo({ data: {} })).id, 'Jesús')).ok).toBe(false);
    expect((await briefToArticle(A.t, A.project, (await nuevo({ targetUrl: `${WEB}/guia` })).id, 'Jesús')).ok).toBe(false);
    expect((await briefToArticle(A.t, A.project, (await nuevo({ status: 'archivado' })).id, 'Jesús')).ok).toBe(false);
  });

  describe('con el plugin de Brain en la web', () => {
    let web: WebFalsa;
    let cats: unknown;
    const O = new URL(WEB).origin;
    const plan = () => getArticle(A.t, art.id).then((a) => a!);
    let art: { id: string; briefId: string };
    const publica = async () => publishArticle(A.t, art.id, (await reviewPublish(A.t, art.id)).huella, 'Jesus');
    const entrada = () => [...web.paginas.values()].at(-1)!;
    beforeAll(async () => {
      await db.insert(webSettings).values({ tenantId: A.t, enabled: true, mode: 'real' });
      await db.insert(webSites).values({ tenantId: A.t, name: 'W', kind: 'wordpress', ownership: 'propia', domain: new URL(WEB).hostname, status: 'activa', testSite: true, projectId: A.project, checkedAt: new Date(), connectorKeyId: 'kid', connectorSecret: seal('s'.repeat(43)), env: { capacidades: new WebFalsa().capacidades } });
    });
    beforeEach(async () => {
      web = new WebFalsa(O);
      registerEntradasWeb(entradas({ http: web.http, fetcher: web.fetcher, espera: 1, publico: async (u) => (u.includes('/categories') ? (typeof cats === 'function' ? cats(u) : cats) : [{ slug: 'guia', categories: [7] }]) }));
      // Cada prueba publica el mismo texto: lo de la anterior no cuenta como otra página.
      await db.update(seoBriefs).set({ publishedUrl: null }).where(and(eq(seoBriefs.tenantId, A.t), eq(seoBriefs.status, 'usado')));
      cats = [{ id: 7, name: 'Deporte &amp; salud' }, { id: 9, name: 'Fitness' }, { id: 'x' }];
      await ajustes(A, 'ninguno', '0');
      art = await conTexto(A);
      await advanceArticle(A.t, art.id);
    });
    afterAll(async () => {
      registerEntradasWeb(null);
      await db.delete(webSites).where(eq(webSites.tenantId, A.t));
      await db.delete(webSettings).where(eq(webSettings.tenantId, A.t));
    });

    it('crea el borrador, lo publica quien lo aprueba, empieza a medir y se puede quitar', async () => {
      expect(await createDraft(A.t, art.id, 'Jesus')).toMatchObject({ created: true, editUrl: expect.stringContaining('/wp-admin/post.php?post=') });
      expect(entrada()).toMatchObject({ estado: 'draft' });
      expect(web.categorias).toEqual([7]);
      expect(entrada().trozos.some((t) => t.html.includes(`${WEB}/guia`))).toBe(true);
      expect(await plan()).toMatchObject({ step: 'borrador', wpPlugin: { pega: null } });
      expect(await reviewPublish(A.t, art.id)).toMatchObject({ cambiado: false, yaPublicado: false, portadas: null });
      expect(await publica()).toMatchObject({ pega: null, measured: true });
      expect(entrada().estado).toBe('publish');
      expect(await plan()).toMatchObject({ step: 'medicion', publishedUrl: expect.stringContaining(O) });
      await unpublishArticle(A.t, art.id, 'Jesus');
      expect(entrada().estado).toBe('draft');
      expect(await plan()).toMatchObject({ step: 'borrador', publishedUrl: null });
      expect(await publica()).toMatchObject({ measured: true });
    });
    it('con datos sin confirmar en WordPress no se publica, aunque el borrador saliera de Briefs', async () => {
      const html = `${TEXT}<p>Cuesta [verificar: precio] euros.</p>`;
      const [b] = await db.insert(seoBriefs).values({ tenantId: A.t, projectId: A.project, keyword: 'férula de descarga', status: 'borrador', data: { article: { title: 'Férula de descarga', meta: 'm', slug: 'ferula', html, words: 600, at: 'v1' } } }).returning();
      expect((await briefToWordPress(A.t, A.project, b.id)).created).toBe(true);
      const { huella } = await entradasWeb()!.estado(A.t, { projectId: A.project, clientId: null, webUrl: WEB }, entrada().id);
      const r = await briefToArticle(A.t, A.project, b.id, 'Jesús');
      if (!r.ok) throw new Error(r.reason);
      await expect(reviewPublish(A.t, r.articleId)).rejects.toMatchObject({ userMessage: expect.stringContaining('[verificar: precio]') });
      await expect(publishArticle(A.t, r.articleId, huella!, 'Jesús')).rejects.toMatchObject({ userMessage: expect.stringContaining('por confirmar') });
      expect(entrada().estado).toBe('draft');
      for (const t of entrada().trozos) t.html = t.html.replace('[verificar: precio]', '300 [galeria ids="3"]');
      // Ni en la descripción que enseña Google.
      entrada().descripcion = 'Desde [verificar: precio] euros';
      await expect(reviewPublish(A.t, r.articleId)).rejects.toMatchObject({ userMessage: expect.stringContaining('[verificar: precio]') });
      entrada().descripcion = 'Desde 300 euros';
      expect(await reviewPublish(A.t, r.articleId)).toMatchObject({ yaPublicado: false });
    });
    it('se publica lo que se ha visto: si lo cambian mientras, se para; si lo corrigieron antes, se dice', async () => {
      await createDraft(A.t, art.id);
      const { huella } = await reviewPublish(A.t, art.id);
      entrada().trozos.push({ tipo: 'p', html: 'Añadido por otra persona.' });
      await expect(publishArticle(A.t, art.id, huella, 'Jesus')).rejects.toThrow(/acaba de cambiar/);
      expect(entrada().estado).toBe('draft');
      expect(await reviewPublish(A.t, art.id)).toMatchObject({ cambiado: true });
    });
    it('enseña su categoría y publica en la elegida; si la cambian mientras, se para', async () => {
      await db.update(webSites).set({ env: { capacidades: [...new Set([...new WebFalsa().capacidades, 'contenido.terminos'])] } }).where(eq(webSites.tenantId, A.t));
      web.capacidades = [...new Set([...web.capacidades, 'contenido.terminos'])];
      await createDraft(A.t, art.id);
      const v = await reviewPublish(A.t, art.id);
      expect(v.categorias).toMatchObject({ actuales: [7], opciones: [{ id: 7, nombre: 'Deporte & salud' }, { id: 9, nombre: 'Fitness' }] });
      const con = { categoria: { hash: v.categorias!.hash, poner: 9 } };
      web.categorias = [8];
      await expect(publishArticle(A.t, art.id, v.huella, 'Jesus', con)).rejects.toThrow(/cambiar la categoría/);
      expect(entrada().estado).toBe('draft');
      // Está en una que la web no enseña, o no contesta: no se ofrece cambiarla.
      expect((await reviewPublish(A.t, art.id)).categorias).toBeNull();
      // Si no está entre las cien más usadas, se pide aparte.
      const todas = cats;
      web.categorias = [8];
      cats = (u: string) => (u.includes('include=8') ? [{ id: 8, name: 'Rara' }] : todas);
      expect((await reviewPublish(A.t, art.id)).categorias!.opciones.map((o) => o.id)).toEqual([7, 9, 8]);
      cats = null;
      web.categorias = [7];
      expect((await reviewPublish(A.t, art.id)).categorias).toBeNull();
      const antes = web.escrituras;
      await publishArticle(A.t, art.id, v.huella, 'Jesus', con);
      expect([web.escrituras - antes, web.categorias, entrada().estado]).toEqual([1, [9], 'publish']);
    });
    describe('con un plugin que sabe poner portadas', () => {
      const foto = (id: number, x = {}) => ({ id, url: `${O}/${id}.jpg`, miniatura: `${O}/${id}-300.jpg`, titulo: 'f', ancho: 1600, alto: 900, alt: 'Una foto', usado_en: [], ...x });
      const caps = (mas: string[]) => db.update(webSites).set({ env: { capacidades: [...new WebFalsa().capacidades, ...mas] } }).where(eq(webSites.tenantId, A.t));
      beforeEach(async () => {
        await caps(['portada.poner']);
        web.capacidades = [...web.capacidades, 'portada.poner'];
        web.biblioteca = [foto(50), foto(51)];
        await createDraft(A.t, art.id);
      });
      afterAll(async () => void (await caps([])));
      it('enseña las de su biblioteca y publica con la elegida, en una sola petición', async () => {
        const v = await reviewPublish(A.t, art.id);
        expect(v.portadas).toMatchObject({ actual: null, candidatas: [{ id: 50 }, { id: 51 }] });
        expect(web.buscado).toEqual(expect.arrayContaining([expect.any(String)]));
        const antes = web.escrituras;
        await publishArticle(A.t, art.id, v.huella, 'Jesus', { portada: { hash: v.portadas!.hash, poner: 51 } });
        expect(web.escrituras).toBe(antes + 1);
        expect([entrada().estado, web.portadas.get(entrada().id)]).toEqual(['publish', 51]);
      });
      it('ya publicado sin portada: se le pone sin retirarlo; si otro la cambia, no', async () => {
        const v = await reviewPublish(A.t, art.id);
        await publishArticle(A.t, art.id, v.huella, 'Jesus');
        const p = await coverChoices(A.t, art.id);
        expect(p).toMatchObject({ actual: null, candidatas: [{ id: 50 }, { id: 51 }] });
        await setCover(A.t, art.id, { hash: p!.hash, poner: 51 }, 'Jesus');
        expect([entrada().estado, web.portadas.get(entrada().id)]).toEqual(['publish', 51]);
        await expect(setCover(A.t, art.id, { hash: p!.hash, poner: 50 }, 'Jesus')).rejects.toThrow(/cambiar la portada/);
        expect(await coverChoices(A.t, art.id)).toMatchObject({ actual: { url: `${O}/51.jpg` } });
      });
      it('sin publicar no se pone suelta', async () => {
        const v = await reviewPublish(A.t, art.id);
        await expect(setCover(A.t, art.id, { hash: v.portadas!.hash, poner: 51 }, 'Jesus')).rejects.toThrow(/no está publicado/);
      });
      it('el plugin se acaba de actualizar: se le pregunta y ya enseña la portada', async () => {
        await caps([]);
        expect((await reviewPublish(A.t, art.id)).portadas).toMatchObject({ candidatas: [{ id: 50 }, { id: 51 }] });
        // Ese grupo está apagado en WordPress: lo dice el plugin y no se propone nada.
        await caps([]);
        web.conPortada = true;
        web.capacidades = web.capacidades.filter((x) => x !== 'portada.poner');
        expect((await reviewPublish(A.t, art.id)).portadas).toBeNull();
      });
      it('si alguien pone otra mientras, no publica; con portada, no propone ninguna', async () => {
        const v = await reviewPublish(A.t, art.id);
        web.portadas.set(entrada().id, 50);
        for (const poner of [51, null]) await expect(publishArticle(A.t, art.id, v.huella, 'Jesus', { portada: { hash: v.portadas!.hash, poner } })).rejects.toThrow(/cambiar la portada/);
        expect(entrada().estado).toBe('draft');
        expect((await reviewPublish(A.t, art.id)).portadas).toMatchObject({ actual: { url: `${O}/50.jpg` }, candidatas: [] });
      });
      it('una foto que ya no está: no publica a medias; la biblioteca sin contestar no lo para', async () => {
        const v = await reviewPublish(A.t, art.id);
        await expect(publishArticle(A.t, art.id, v.huella, 'Jesus', { portada: { hash: v.portadas!.hash, poner: 99 } })).rejects.toThrow();
        expect(entrada().estado).toBe('draft');
        web.averia = (ruta) => (ruta === '/medios' ? { status: 500, body: '{}' } : null);
        const w = await reviewPublish(A.t, art.id);
        expect(w.portadas).toMatchObject({ actual: null, candidatas: null });
        expect(await publishArticle(A.t, art.id, w.huella, 'Jesus', { portada: { hash: w.portadas!.hash, poner: null } })).toMatchObject({ pega: null });
      });
    });
    it('publicado pero sin verse bien: lo dice, no mide, y la pasada diaria tampoco', async () => {
      await createDraft(A.t, art.id);
      web.pinta = (_p, html) => ({ status: 200, html: html.replace('<head>', '<head><meta name="robots" content="noindex">') });
      expect(await publica()).toMatchObject({ pega: expect.stringContaining('noindex'), measured: false });
      await checkWordPressDrafts(A.t);
      expect(await plan()).toMatchObject({ step: 'borrador', wpPlugin: { pega: expect.stringContaining('noindex') } });
      web.pinta = null;
      await checkWordPressDrafts(A.t);
      expect(await plan()).toMatchObject({ step: 'medicion' });
    });
    it('publicado a mano: se ve al revisar la web; si vuelve a borrador, deja de medirse y se puede publicar otra vez', async () => {
      await createDraft(A.t, art.id);
      entrada().estado = 'publish';
      await trasRevision(A.t, A.project);
      const visto = await plan();
      expect(visto).toMatchObject({ step: 'medicion' });
      // Alguien pulsa a la vez «Ya lo he publicado»: no es un error ni se mide dos veces.
      expect(await markBriefUsed(A.t, A.project, art.briefId, visto!.publishedUrl!, 'Jesus')).toBe(true);
      await expect(markBriefUsed(A.t, A.project, art.briefId, `${WEB}/otra/`, 'Jesus')).rejects.toThrow();
      entrada().estado = 'draft';
      await checkWordPressDrafts(A.t, A.project);
      expect(await plan()).toMatchObject({ step: 'borrador', publishedUrl: null });
      expect(await publica()).toMatchObject({ pega: null, measured: true });
    });
    it('si el texto se pasó a una página que ya existía, el borrador que sobra no la deja sin medir', async () => {
      await createDraft(A.t, art.id);
      await markBriefUsed(A.t, A.project, art.briefId, `${WEB}/servicios/`, 'Jesus');
      for (const _ of [1, 2]) await checkWordPressDrafts(A.t, A.project);
      expect(entrada().estado).toBe('draft');
      expect(await plan()).toMatchObject({ step: 'medicion', publishedUrl: `${WEB}/servicios/` });
    });
    it('publicado con Brain y devuelto a borrador en WordPress antes de la pasada: también se ve', async () => {
      await createDraft(A.t, art.id);
      await publica();
      entrada().estado = 'draft';
      // Con la web caída no se sabe: se sigue midiendo.
      web.cortaTras = (r) => r === '/leer';
      await checkWordPressDrafts(A.t, A.project);
      expect(await plan()).toMatchObject({ step: 'medicion' });
      web.cortaTras = null;
      await checkWordPressDrafts(A.t, A.project);
      expect(await plan()).toMatchObject({ step: 'borrador', publishedUrl: null });
    });
    it('un corte al crear no deja dos borradores; si lo borran en WordPress, se puede crear otro', async () => {
      web.cortaTras = (r) => r === '/operar';
      await expect(createDraft(A.t, art.id)).rejects.toThrow();
      web.cortaTras = null;
      await createDraft(A.t, art.id);
      expect(web.paginas.size).toBe(1);
      web.paginas.clear();
      await expect(reviewPublish(A.t, art.id)).rejects.toThrow(/Puedes crear otro/);
      await createDraft(A.t, art.id);
      expect(web.paginas.size).toBe(1);
    });
    it('si la dirección ya está ocupada, WordPress pone otra; con el borrador allí no se vuelve a redactar', async () => {
      const slug = (await db.select().from(seoBriefs).where(eq(seoBriefs.id, art.briefId)))[0].data as { article?: { slug?: string } };
      web.pagina(`/${slug.article!.slug}/`, ['Otra entrada']);
      await createDraft(A.t, art.id);
      expect(web.paginas.size).toBe(2);
      await expect(requestArticle(A.t, A.project, art.briefId, 'x')).rejects.toThrow(/ya está en WordPress/);
    });
    it('un enlace con la dirección mal escrita no impide crear el borrador', async () => {
      const e = { ref: 'r', titulo: 'Uno', descripcion: null, slug: 'uno', html: `<p>Mira <a href="${O}/oferta-50%">esto</a>.</p>` };
      await entradas({ http: web.http, fetcher: web.fetcher }).crear(A.t, { projectId: A.project, clientId: null, webUrl: WEB }, e, 'x');
      expect(entrada()).toMatchObject({ titulo: 'Uno', estado: 'draft' });
    });
    it('corregido mientras estaba publicado: al volver a publicarlo, se dice', async () => {
      await createDraft(A.t, art.id);
      await publica();
      entrada().trozos.push({ tipo: 'p', html: 'Corregido en la web.' });
      await unpublishArticle(A.t, art.id, 'Jesus');
      expect(await reviewPublish(A.t, art.id)).toMatchObject({ cambiado: true });
    });
    it('web parada: no entra por otra puerta; un texto para una página que ya existe no se publica aparte', async () => {
      await db.update(webSites).set({ status: 'pausada' }).where(eq(webSites.tenantId, A.t));
      await expect(createDraft(A.t, art.id)).rejects.toThrow(/en pausa/);
      await db.update(webSites).set({ status: 'activa', testSite: false }).where(eq(webSites.tenantId, A.t));
      // Probada en real: también en las que no son de prueba. Sigue publicando una persona.
      await createDraft(A.t, art.id);
      await db.update(webSites).set({ testSite: true }).where(eq(webSites.tenantId, A.t));
      await db.update(seoArticles).set({ targetPageId: A.pillar }).where(eq(seoArticles.id, art.id));
      await expect(reviewPublish(A.t, art.id)).rejects.toThrow(/ya existe/);
      await expect(reviewPublish(B.t, art.id)).rejects.toThrow();
    });
  });

  it('corregir a mano limpia el texto, invalida lo anterior y no pisa lo de otra persona', async () => {
    const { id } = await conTexto(A);
    await advanceArticle(A.t, id);
    const sucio = `${TEXT}<p onclick="x">Precio sin confirmar <a href="https://mala.example">x</a><script>alert(1)</script></p>`;
    const r = await saveArticleHtml(A.t, id, { title: 'Cuánto dura <b>un implante', html: sucio, version: 'v1' }, 'Prueba');
    expect(r.checks.find((c) => c.key === 'datos')?.ok).toBe(false);
    const d = (await getArticle(A.t, id))!;
    expect(d.title).toBe('Cuánto dura un implante');
    expect(d.finalHtml).not.toMatch(/onclick|script|mala\.example/);
    expect(d.finalHtml).toContain(`<a href="${WEB}/guia">`);
    await expect(saveArticleHtml(A.t, id, { title: 'Otro título', html: TEXT, version: 'v1' }, 'Prueba')).rejects.toThrow(/Alguien cambió/);
    await expect(saveArticleHtml(A.t, id, { title: 'Otro título', html: '<p>nada</p>', version: d.text!.version }, 'Prueba')).rejects.toThrow(/casi vacío/);
  });

  it('DEMO: de la aprobación a la medición sin red, con imágenes y borrador simulados', async () => {
    await ajustes(D, 'simulado', '0', true);
    red.mockClear();
    const id = await articulo(D);
    // Dos a la vez: un solo brief.
    const [x, y] = await Promise.all([startArticle(D.t, id, 'Prueba'), startArticle(D.t, id, 'Prueba')]);
    expect(x.briefId).toBe(y.briefId);
    expect(await advanceArticle(D.t, id)).toEqual({ step: 'borrador', note: null });
    const a = (await getArticle(D.t, id))!;
    expect(a.checks.filter((c) => c.blocking && !c.ok)).toEqual([]);
    expect(a.images).toHaveLength(4);
    expect(a.images.every((i) => i.status === 'lista' && i.simulated)).toBe(true);
    expect(new URL(a.wpEditUrl!).hostname).toMatch(/\.example$/);
    expect(await advanceArticle(D.t, id)).toEqual({ step: 'borrador', note: null }); // repetir no cambia nada
    await expect(saveArticleHtml(D.t, id, { title: 'Título nuevo', html: a.text!.html, version: a.text!.version }, 'x')).rejects.toThrow(/corrígelo allí/);
    await expect(markPublished(D.t, id, 'https://otra.example/x', 'Prueba')).rejects.toThrow(/de la web del proyecto/);
    await db.insert(seoContentPages).values({ tenantId: D.t, projectId: D.project, url: `${WEB}/nuevo/`, urlHash: sha1(`${WEB}/nuevo/`), clicks: 12, position: 8.4 });
    expect((await markPublished(D.t, id, `${WEB}/nuevo`, 'Prueba')).measured).toBe(true);
    expect((await listArticles(D.t, { projectId: D.project })).find((i) => i.id === id)).toMatchObject({ step: 'medicion', result: { clicks: 12, position: 8.4 } });
    expect(red).not.toHaveBeenCalled();
    expect(await db.select().from(seoDataSpend).where(eq(seoDataSpend.projectId, D.project))).toEqual([]);
  });

  it('DEMO apagada: ni texto ni imágenes ni borrador', async () => {
    const { id } = await conTexto(D);
    delete process.env.SEO_DEMO;
    expect(await advanceArticles(D.t)).toEqual({ seen: 0, failed: 0 });
    expect((await generateImage(D.t, await imagen(D, id))).ok).toBe(false);
    await recheck(D.t, id);
    await expect(createDraft(D.t, id)).rejects.toThrow(/apagada/);
  });

  it('al aprobarlo entra en la cola ya, una sola vez', async () => {
    await avanzarYa(A.t);
    await avanzarYa(A.t);
    expect(await db.select({ s: jobs.status }).from(jobs).where(and(eq(jobs.tenantId, A.t), eq(jobs.kind, ARTICLES_JOB)))).toHaveLength(1);
    await db.delete(jobs).where(and(eq(jobs.tenantId, A.t), eq(jobs.kind, ARTICLES_JOB)));
  });
  it('actualizar sin página de destino se para con un motivo; una propuesta no arranca', async () => {
    await expect(startArticle(A.t, await articulo(A, { kind: 'actualizar' }), 'x')).rejects.toThrow(/Falta la página/);
    await expect(startArticle(A.t, await articulo(A, { decision: 'propuesta' }), 'x')).rejects.toThrow(/Aprueba antes/);
    // Un destino de otra cuenta no cuenta como página del proyecto.
    await expect(startArticle(A.t, await articulo(A, { kind: 'actualizar', targetPageId: B.pillar }), 'x')).rejects.toThrow(/Falta la página/);
    const id = await articulo(A, { kind: 'actualizar', targetPageId: A.pillar });
    const { briefId } = await startArticle(A.t, id, 'x');
    expect((await db.select({ u: seoBriefs.targetUrl }).from(seoBriefs).where(eq(seoBriefs.id, briefId)))[0].u).toBe(`${WEB}/guia`);
  });

  it('aislamiento: otra cuenta no lee ni cambia nada', async () => {
    await ajustes(A, 'gemini', '50');
    const { id, briefId } = await conTexto(A);
    const im = await imagen(A, id);
    await generateImage(A.t, im);
    expect(await imageFile(A.t, im)).toMatchObject({ mime: 'image/png', name: 'interior-1.png' });
    expect(await imageFile(B.t, im)).toBeNull();
    expect(await getArticle(B.t, id)).toBeNull();
    expect(await getArticle(A.t, id, B.project)).toBeNull();
    expect((await listArticles(B.t)).some((x) => x.id === id)).toBe(false);
    for (const f of [() => assignArticle(B.t, id, null), () => planArticle(B.t, id, '2027-01-04'), () => recheck(B.t, id), () => createDraft(B.t, id), () => startArticle(B.t, id, 'x'), () => advanceArticle(B.t, id), () => setAlt(B.t, im, 'x'), () => regenerateImage(B.t, im), () => markPublished(B.t, id, `${WEB}/x`, 'x'), () => saveArticleHtml(B.t, id, { title: 'Título', html: TEXT, version: 'v1' }, 'x'), () => briefToWordPress(B.t, A.project, briefId)]) await expect(f()).rejects.toThrow(/no encontrad/i);
    expect((await generateImage(B.t, im, { retry: true })).ok).toBe(false);
    await expect(assignArticle(A.t, id, crypto.randomUUID())).rejects.toThrow(/no está en el equipo/);
    await planArticle(A.t, id, '2027-01-04');
    await expect(planArticle(A.t, id, '2027-02-31')).rejects.toThrow(/fecha/);
    const [row] = (await listArticles(A.t, { projectId: A.project })).filter((x) => x.id === id);
    expect(row).toMatchObject({ plannedOn: '2027-01-04' });
    expect(JSON.stringify(row)).not.toContain('"data"');
    expect(await db.select().from(seoArticles).where(and(eq(seoArticles.id, id), eq(seoArticles.tenantId, B.t)))).toEqual([]);
  });
});
