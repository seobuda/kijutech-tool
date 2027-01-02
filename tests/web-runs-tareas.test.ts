// De la tarea de SEO a lo que se le pide a Webs: direcciones con error 404 y enlaces internos con «nofollow».
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, crawlLinks, crawlPages, crawlRuns, findings, projects, seoContentPages, seoPlanItems, seoTasks, tenants, users } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { registerExecutionProvider, type ExecRequest, type ExecSummary } from '@/lib/core/executions';
import { ejecucionDe, pedirABrain } from '@/lib/seo/tareas/ejecucion';
import { elegirVecinas } from '@/lib/seo/tareas/reforzar';

const SLUG = 'webrunstareas-test';
const O = 'https://ejemplo.test';
let tenantId: string;
let projectId: string;
let by: { userId: number; name: string };
let pedido: ExecRequest | null = null;
let pruebas = true;
let ultima: ExecSummary | null = null;
const limpiar = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (t) await db.delete(projects).where(eq(projects.tenantId, t.id));
  await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`));
  await db.delete(tenants).where(eq(tenants.slug, SLUG));
};

beforeAll(async () => {
  await limpiar();
  tenantId = (await db.insert(tenants).values({ name: 'Tareas a webs (prueba)', slug: SLUG }).returning())[0].id;
  const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId }).returning();
  by = { userId: u.id, name: 'Prueba' };
  const [c] = await db.insert(clients).values({ tenantId, name: 'Cliente' }).returning();
  projectId = (await db.insert(projects).values({ tenantId, name: 'Proyecto', clientId: c.id, createdBy: u.id }).returning())[0].id;
  registerExecutionProvider('web', {
    availability: async (_t: string, q: { recipe: string }) => ({ ok: true, siteId: 's', antes: q.recipe === 'rotas', pruebas }),
    request: async (_t, r) => { pedido = r; return { ok: true, id: '11111111-1111-4111-8111-111111111111' }; },
    summary: async () => ultima
  } as Parameters<typeof registerExecutionProvider>[1]);
});
afterAll(limpiar);
beforeEach(async () => {
  pedido = null;
  pruebas = true;
  ultima = null;
  await db.delete(seoContentPages).where(eq(seoContentPages.tenantId, tenantId));
  await db.delete(seoTasks).where(eq(seoTasks.tenantId, tenantId));
  await db.delete(findings).where(eq(findings.tenantId, tenantId));
  await db.delete(crawlRuns).where(eq(crawlRuns.tenantId, tenantId));
});

type H = { kind: string; url: string; severity?: string; value?: number; evidence?: Record<string, unknown> };
async function tarea(technique: string, hs: H[]): Promise<string> {
  const fs = await db.insert(findings).values(hs.map((h) => ({ tenantId, projectId, severity: 'aviso', source: 'prueba', dedupeKey: `${h.kind}:${h.url}`, ...h }))).returning({ id: findings.id });
  const urls = [...new Set(hs.map((h) => h.url))];
  const [item] = await db.insert(seoPlanItems).values({ tenantId, projectId, planKey: `k${Math.random()}`, estHours: '1', technique, title: 'Prueba', description: 'Prueba.', urls, findingIds: fs.map((f) => f.id), status: 'aprobada' }).returning();
  const [t] = await db.insert(seoTasks).values({ tenantId, projectId, dedupeKey: `plan:${item.id}`, origin: 'plan', originRef: item.id, title: 'Prueba', why: '', gain: '', doneWhen: '', points: [], marks: {} } as unknown as typeof seoTasks.$inferInsert).returning();
  return t.id;
}

describe('direcciones con error', () => {
  it('manda solo las que dan 404; las demás se quedan para una persona', async () => {
    const id = await tarea('error_servidor_corregido', [
      { kind: 'seo.http_4xx', url: `${O}/rota`, value: 3, evidence: { status: 404 } },
      { kind: 'seo.page_regressed', url: `${O}/perdida`, value: 404, evidence: { now: 'error 404' } },
      { kind: 'seo.http_4xx', url: `${O}/privada`, value: 404, evidence: { status: 403 } },
      { kind: 'seo.http_5xx', url: `${O}/caida`, value: 500, evidence: { inlinks: 2 } }
    ]);
    expect(await ejecucionDe(tenantId, id, 'error_servidor_corregido')).toMatchObject({ tipo: 'brain', paginas: 2, antes: true });
    expect((await pedirABrain(tenantId, id, by)).ok).toBe(true);
    expect(pedido).toMatchObject({ recipe: 'rotas', input: { pages: [{ url: `${O}/rota` }, { url: `${O}/perdida` }] } });
  });
  it('si el fallo es del servidor, no se ofrece y se dice por qué', async () => {
    const id = await tarea('error_servidor_corregido', [{ kind: 'seo.http_5xx', url: `${O}/caida`, value: 500 }]);
    expect(await ejecucionDe(tenantId, id, 'error_servidor_corregido')).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('a mano') });
    expect((await pedirABrain(tenantId, id, by)).ok).toBe(false);
  });
  it('un bucle de redirecciones no se ofrece y se dice por qué', async () => {
    const id = await tarea('redireccion_corregida', [{ kind: 'seo.redirect_loop', url: `${O}/vieja` }]);
    expect(await ejecucionDe(tenantId, id, 'redireccion_corregida')).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('redirecciones') });
  });
});

describe('enlaces internos con «nofollow»', () => {
  const BANOS = `${O}/banos`;
  const rastreo = async (links: { from: string; to: string; anchor: string; nofollow?: boolean }[], paginas = 20) => {
    const [run] = await db.insert(crawlRuns).values({ tenantId, projectId, target: 'propio', rootUrl: O, status: 'hecho', pagesDone: paginas, finishedAt: new Date() }).returning();
    await db.insert(crawlPages).values([...new Set(links.map((l) => l.from))].map((url) => ({ runId: run.id, url, urlHash: sha1(url), statusCode: 200 })));
    await db.insert(crawlLinks).values(links.map((l) => ({ runId: run.id, fromHash: sha1(l.from), toHash: sha1(l.to), anchor: l.anchor, nofollow: l.nofollow ?? true })));
  };
  const hallazgo: H = { kind: 'seo.internal_nofollow', url: BANOS, value: 1, evidence: { top: [{ url: BANOS, n: 12 }] } };
  const menu = Array.from({ length: 12 }, (_, i) => ({ from: `${O}/p${i}`, to: BANOS, anchor: 'Menú baños' }));

  it('manda las páginas donde están los enlaces, no la enlazada, y deja fuera el menú', async () => {
    await rastreo([...menu, { from: `${O}/blog/uno`, to: BANOS, anchor: 'reformas de baños' }, { from: `${O}/blog/dos`, to: BANOS, anchor: 'baños', nofollow: false }, { from: `${O}/blog/tres`, to: `${O}/aviso-legal`, anchor: 'aviso' }]);
    const id = await tarea('quitar_nofollow_interno', [hallazgo]);
    expect(await ejecucionDe(tenantId, id, 'quitar_nofollow_interno')).toMatchObject({ tipo: 'brain', paginas: 1, antes: false });
    await pedirABrain(tenantId, id, by);
    expect(pedido).toMatchObject({ recipe: 'nofollow', input: { pages: [{ url: `${O}/blog/uno`, to: [BANOS] }] } });
  });
  it('si solo está en el menú, no se ofrece y se dice dónde mirar', async () => {
    await rastreo(menu);
    const id = await tarea('quitar_nofollow_interno', [hallazgo]);
    expect(await ejecucionDe(tenantId, id, 'quitar_nofollow_interno')).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('menú') });
  });
});

type P = { url: string; status?: number; robots?: string; ext?: string[] };
async function rastreada(paginas: P[], links: { from: string; to: string; anchor: string }[] = []) {
  const [run] = await db.insert(crawlRuns).values({ tenantId, projectId, target: 'propio', rootUrl: O, status: 'hecho', pagesDone: 20, finishedAt: new Date() }).returning();
  await db.insert(crawlPages).values(paginas.map((p) => ({ runId: run.id, url: p.url, urlHash: sha1(p.url), statusCode: p.status ?? 200, robotsMeta: p.robots ?? null, facts: p.ext ? { ext: p.ext } : null })));
  if (links.length) await db.insert(crawlLinks).values(links.map((l) => ({ runId: run.id, fromHash: sha1(l.from), toHash: sha1(l.to), anchor: l.anchor })));
}
const u = (x: string) => `${O}/${x}`;
const varias = Array.from({ length: 12 }, (_, i) => u(`p${i}`));
const inventario = (ps: { url: string; title: string; mainQuery?: string; indexable?: boolean }[]) => db.insert(seoContentPages).values(ps.map((p) => ({ tenantId, projectId, urlHash: sha1(p.url), h1: p.title, ...p })));
const pide = async (technique: string, hs: H[]) => { const id = await tarea(technique, hs); const e = await ejecucionDe(tenantId, id, technique); await pedirABrain(tenantId, id, by); return { id, e }; };

describe('de cada hallazgo, las páginas donde hay que trabajar', () => {
  it('rodeos: lo de toda la web, una sola vez; desde dónde se enlaza, sin las redirecciones temporales', async () => {
    await rastreada([{ url: u('blog') }, ...varias.map((url) => ({ url })), { url: u('vieja'), status: 301 }, { url: u('oferta'), status: 302 }], [{ from: u('blog'), to: u('vieja'), anchor: 'baños' }, { from: u('blog'), to: u('oferta'), anchor: 'oferta' }, ...varias.map((from) => ({ from, to: u('vieja'), anchor: 'Menú' }))]);
    const { e } = await pide('redireccion_corregida', [{ kind: 'seo.link_to_redirect', url: u('vieja'), evidence: { to: u('nueva') } }, { kind: 'seo.link_to_redirect', url: u('oferta'), evidence: { to: u('hoy') } }]);
    expect(e).toMatchObject({ tipo: 'brain', paginas: 2, cosa: 'páginas' });
    expect(pedido).toMatchObject({ recipe: 'cadenas', input: { pages: [{ url: u('p0'), from: [u('vieja')], fijo: true }, { url: u('blog'), from: [u('vieja')] }] } });
  });
  it('un enlace roto del pie, en toda la web: va una página de ejemplo para que Brain mire el pie', async () => {
    await rastreada([{ url: u('blog') }, ...varias.map((url) => ({ url })), { url: u('rota'), status: 404 }], [{ from: u('blog'), to: u('rota'), anchor: 'baños' }, ...varias.map((from) => ({ from, to: u('rota'), anchor: 'SERVICIOS' }))]);
    await pide('error_servidor_corregido', [{ kind: 'seo.http_4xx', url: u('rota'), value: 404, evidence: { status: 404 } }]);
    expect(pedido).toMatchObject({ recipe: 'rotas', input: { pages: [{ url: u('rota'), desde: [u('p0'), u('blog')] }] } });
  });
  it('enlaces a otras webs: el dominio perdido solo cuenta a la segunda', async () => {
    await rastreada([{ url: u('blog'), ext: ['https://a.test/x', 'https://b.test/'] }, { url: u('otra'), ext: ['https://a.test/x'] }, { url: u('sin'), ext: ['https://a.test/y'] }]);
    await pide('enlaces_externos_corregidos', [{ kind: 'seo.external_broken', url: u('blog'), evidence: { target: 'https://a.test/x', dns: true } }, { kind: 'seo.external_broken', url: u('otra'), severity: 'info', evidence: { target: 'https://b.test/', dns: true } }]);
    expect(pedido).toMatchObject({ recipe: 'salientes', input: { pages: [{ url: u('blog'), rotos: [{ url: 'https://a.test/x', dns: true }, { url: 'https://b.test/', dns: false }] }, { url: u('otra'), rotos: [{ url: 'https://a.test/x', dns: true }] }] } });
  });
  it('canonical y páginas vacías: las del hallazgo; si es el servidor entero, a mano', async () => {
    await pide('canonical_corregido', [{ kind: 'seo.canonical_other', url: u('cocinas') }]);
    expect(pedido).toMatchObject({ recipe: 'canonical', input: { pages: [{ url: u('cocinas') }] } });
    await pide('corregir_soft_404', [{ kind: 'seo.soft_404', url: u('v1'), evidence: { urls: [u('v1'), u('v2')] } }]);
    expect(pedido).toMatchObject({ recipe: 'soft404', input: { pages: [{ url: u('v1') }, { url: u('v2') }] } });
    expect((await pide('corregir_soft_404', [{ kind: 'seo.soft_404_site', url: O }])).e).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('servidor') });
  });
  it('sin salir en Google: las ocultas se preparan y nunca una de gracias', async () => {
    await rastreada([{ url: u('reformas'), robots: 'noindex' }, { url: u('gracias'), robots: 'noindex' }]);
    await pide('indexacion_corregida', [{ kind: 'seo.not_indexed', url: u('reformas') }, { kind: 'seo.not_indexed', url: u('gracias') }]);
    expect(pedido).toMatchObject({ recipe: 'indexacion', input: { pages: [{ url: u('reformas') }] } });
  });
  it('mapa del sitio: las páginas que sobran; si el mapa falta, a mano', async () => {
    await pide('sitemap_corregido', [{ kind: 'seo.noindex_in_sitemap', url: u('cart') }, { kind: 'seo.non200_in_sitemap', url: u('checkout') }, { kind: 'seo.sitemap_blocked', url: u('otra') }]);
    expect(pedido).toMatchObject({ recipe: 'mapa_sitio', input: { pages: [{ url: u('cart') }, { url: u('checkout') }] } });
    expect((await pide('sitemap_corregido', [{ kind: 'seo.sitemap_missing', url: O }])).e).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('plugin de SEO') });
  });
  it('enlaces que dicen «aquí»: su página, no la enlazada ni las imágenes', async () => {
    await rastreada([{ url: u('blog') }, { url: u('foto') }], [{ from: u('blog'), to: u('banos'), anchor: 'aquí' }, { from: u('foto'), to: u('banos'), anchor: '' }, { from: u('foto'), to: u('banos'), anchor: 'reformas de baños' }]);
    await pide('enlazado_interno', [{ kind: 'seo.anchor_generic', url: u('banos') }]);
    expect(pedido).toMatchObject({ recipe: 'anclas', input: { pages: [{ url: u('blog'), to: [u('banos')] }] } });
  });
});

describe('reforzar una página que nadie enlaza', () => {
  const monta = async () => {
    await rastreada([{ url: u('banos') }, { url: u('blog/azulejos') }, { url: u('blog/ducha') }], [{ from: u('blog/ducha'), to: u('banos'), anchor: 'baños' }]);
    await inventario([
      { url: u('banos'), title: 'Reformas de baños | Ejemplo', mainQuery: 'reforma de baño' },
      { url: u('blog/azulejos'), title: 'Azulejos para la reforma del baño' },
      { url: u('blog/ducha'), title: 'Reformar el baño con ducha' },
      { url: u('blog/tarta'), title: 'Tarta de manzana' },
      { url: u('blog/borrador'), title: 'Reforma de baño antigua', indexable: false }
    ]);
  };
  const huerfana: H[] = [{ kind: 'seo.orphan_in_sitemap', url: u('banos') }];
  it('elige las vecinas que aún no enlazan y el texto por el que quiere salir', async () => {
    await monta();
    expect((await pide('enlazado_interno', huerfana)).e).toMatchObject({ tipo: 'brain', paginas: 1 });
    expect(pedido).toMatchObject({ recipe: 'enlaces', input: { links: [{ url: u('blog/azulejos'), to: u('banos'), anchor: 'reforma de baño' }] } });
  });
  it('en la web de un cliente sigue saliendo a mano, y no se puede pedir', async () => {
    await monta();
    pruebas = false;
    expect((await pide('enlazado_interno', huerfana)).e).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('a mano') });
    expect(pedido).toBeNull();
  });
  it('lo aceptado no se vuelve a ofrecer', async () => {
    await monta();
    const id = await tarea('enlazado_interno', huerfana);
    ultima = { id: 'x', state: 'aceptada', recipe: 'enlaces', title: '', counts: { total: 1, hechos: 1, dudosos: 0, omitidos: 0, fallidos: 0 }, error: null, updatedAt: '' };
    await db.update(seoTasks).set({ execRef: '11111111-1111-4111-8111-111111111111', execState: 'aceptada' }).where(eq(seoTasks.id, id));
    expect(await ejecucionDe(tenantId, id, 'enlazado_interno')).toMatchObject({ tipo: 'no' });
  });
  it('reparte: como mucho cuatro por destino y dos por página', () => {
    const p = (x: string, t: string) => ({ url: u(x), titulo: t, h1: '', busqueda: null });
    const red = Array.from({ length: 6 }, (_, i) => p(`n${i}`, 'Reforma del baño en casa'));
    const r = elegirVecinas([p('a', 'Reformas de baños'), p('b', 'Reformas de baños pequeños'), p('c', 'Reforma de baño completa')], red, new Set());
    for (const d of ['a', 'b', 'c']) expect(r.filter((x) => x.to === u(d)).length).toBeLessThanOrEqual(4);
    for (const o of red) expect(r.filter((x) => x.url === o.url).length).toBeLessThanOrEqual(2);
    expect(r).toHaveLength(12);
  });
});
