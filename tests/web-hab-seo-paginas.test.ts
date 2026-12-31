// De la tarea de SEO a lo que recibe Brain para crear páginas, unirlas y poner datos para Google. Y en un cliente, a mano.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clientLocations, clients, crawlLinks, crawlRuns, findings, projectAssets, projects, seoPlanItems, seoTasks, webSites } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { ejecucionDe, pedirABrain } from '@/lib/seo/tareas/ejecucion';
import { gruposDe, nuevasDe } from '@/lib/seo/tareas/paginas-brain';
import { RECETAS } from '@/lib/web/runs/recetas';
import { HABILIDADES } from '@/lib/web/habilidades/indice';
import { aceptar, leerItems, leerRun } from '@/lib/web/runs/motor';
import { disponible, registerWebRuns } from '@/lib/web/runs/register';
import { registerSeoEjecuciones } from '@/lib/seo/tareas/ejecucion';
import { webRunItems, webRuns } from '@/lib/db/schema';
import { banco, O } from './web-hab-banco';

const b = banco('webhab-seopag-test');
const NUEVAS = ['negocio', 'servicio', 'producto'];
let projectId: string;
let clientId: string;
const todo = ['datos_estructurados', 'contenido.crear', 'contenido.estado', 'meta', 'redireccion.crear', 'texto.insertar@gutenberg'];
const pon = (v: Partial<typeof webSites.$inferInsert>) => db.update(webSites).set(v).where(eq(webSites.id, b.site.id));
beforeAll(async () => {
  await b.montar();
  clientId = (await db.insert(clients).values({ tenantId: b.tenantId, name: 'Reformas Ejemplo', area: 'Reus' }).returning())[0].id;
  await db.insert(clientLocations).values({ tenantId: b.tenantId, clientId, name: 'Tienda', address: 'Calle Mayor 5', city: 'Reus', phone: '977123456', isPrimary: true });
  projectId = (await db.insert(projects).values({ tenantId: b.tenantId, name: 'Proyecto', clientId, createdBy: b.by.userId }).returning())[0].id;
  const [a] = await db.insert(clientAssets).values({ tenantId: b.tenantId, clientId, kind: 'web', label: 'Web', value: O } as typeof clientAssets.$inferInsert).returning();
  await db.insert(projectAssets).values({ projectId, clientAssetId: a.id });
  registerWebRuns();
  registerSeoEjecuciones();
});
afterAll(async () => { await db.delete(projects).where(eq(projects.id, projectId)); await b.limpiar(); });

type H = { kind: string; url?: string | null; query?: string; evidence?: Record<string, unknown> };
async function tarea(technique: string, hs: H[], urls: string[] = []): Promise<string> {
  const fs = hs.length ? await db.insert(findings).values(hs.map((h) => ({ tenantId: b.tenantId, projectId, severity: 'aviso', source: 'prueba', dedupeKey: `${h.kind}:${Math.random()}`, ...h }))).returning({ id: findings.id }) : [];
  const [item] = await db.insert(seoPlanItems).values({ tenantId: b.tenantId, projectId, planKey: `k${Math.random()}`, estHours: '1', technique, title: 'Prueba', description: 'Prueba.', urls, findingIds: fs.map((f) => f.id), status: 'aprobada' }).returning();
  return (await db.insert(seoTasks).values({ tenantId: b.tenantId, projectId, dedupeKey: `plan:${item.id}`, origin: 'plan', originRef: item.id, title: 'Prueba', why: '', gain: '', doneWhen: '', points: [], marks: {} } as unknown as typeof seoTasks.$inferInsert).returning())[0].id;
}
const pide = async (technique: string, hs: H[], urls: string[] = []) => {
  const id = await tarea(technique, hs, urls);
  const e = await ejecucionDe(b.tenantId, id, technique);
  const r = await pedirABrain(b.tenantId, id, b.by);
  return { id, e, run: r.ok ? await leerRun(b.tenantId, r.id) : null, error: r.ok ? null : r.error };
};

describe('mientras aprende', () => {
  it('nacen en prueba y de estreno', () => expect(NUEVAS.map((k) => HABILIDADES.find((h) => h.key === k)).map((h) => [h?.fase, h?.estreno])).toEqual(NUEVAS.map(() => ['en_prueba', true])));
  it.each(NUEVAS)('%s: en un cliente, a mano; en una web de pruebas, sí', async (recipe) => {
    await pon({ testSite: false, checkedAt: new Date(), env: { capacidades: todo } });
    const mira = () => disponible(b.tenantId, { projectId, clientId, webUrl: O, recipe });
    expect(await mira()).toMatchObject({ ok: false, message: expect.stringContaining('a mano') });
    await pon({ testSite: true });
    expect(await mira()).toMatchObject({ ok: true, antes: true });
  });
  it('la tarea del cliente sale a mano, con su motivo, y no se puede pedir', async () => {
    const antes = Object.values(RECETAS).map((r) => [r, r.fase] as const);
    for (const [r] of antes) r.fase = 'en_prueba';
    try {
    await pon({ testSite: false, checkedAt: new Date(), env: { capacidades: todo } });
    const casos: [string, H[], string[]][] = [['nueva_landing_servicio', [{ kind: 'seo.service_page_missing', query: 'cocinas' }], []], ['pagina_zona', [{ kind: 'seo.zone_page_missing', query: 'cocinas valls', evidence: { town: 'Valls' } }], []], ['canibalizacion_resuelta', [{ kind: 'seo.cannibalization', query: 'x', url: `${O}/a/`, evidence: { paginas: [`${O}/a/`, `${O}/b/`] } }], [`${O}/a/`]], ['schema_negocio', [{ kind: 'seo.schema_org_missing', url: `${O}/` }], [`${O}/`]]];
    for (const [t, hs, urls] of casos) {
      const r = await pide(t, hs, urls);
      expect(r.e, t).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('a mano') });
      expect(r.run, t).toBeNull();
    }
    } finally { for (const [r, f] of antes) r.fase = f; }
  });
});

describe('lo que viaja en el encargo', () => {
  beforeAll(() => pon({ testSite: true, checkedAt: new Date(), env: { capacidades: todo } }));
  it('páginas nuevas: el tema y sus búsquedas, sin dirección todavía', async () => {
    const r = await pide('nueva_pagina_tema', [{ kind: 'seo.topic_new_page', query: 'cocinas', evidence: { tema: 'Reformas de cocinas', busquedas: ['reformar cocina', 'cocinas reus'] } }]);
    expect(r.e).toMatchObject({ tipo: 'brain', paginas: 1, antes: true });
    expect(r.run).toMatchObject({ recipe: 'pagina_servicio', input: { nuevas: [{ tema: 'Reformas de cocinas', busqueda: 'reformar cocina', busquedas: ['reformar cocina', 'cocinas reus', 'cocinas'] }] } });
    expect((await pide('pagina_zona', [{ kind: 'seo.zone_page_missing', query: 'cocinas valls', evidence: { town: 'Valls', keyword: 'cocinas valls' } }])).run).toMatchObject({ recipe: 'pagina_zona', input: { nuevas: [{ tema: 'cocinas valls', zona: 'Valls' }] } });
    expect((await pide('nueva_landing_zona', [])).e).toMatchObject({ tipo: 'no', motivo: expect.stringContaining('zona') });
  });
  it('aceptar un borrador no cierra la tarea: la página aún no está publicada', async () => {
    const r = await pide('pagina_demanda', [{ kind: 'seo.demand_no_page', query: 'cocinas pequeñas', evidence: { volumen: 90 } }]);
    await db.update(webRunItems).set({ status: 'comprobado' }).where(eq(webRunItems.runId, r.run!.id));
    await db.update(webRuns).set({ status: 'por_revisar' }).where(eq(webRuns.id, r.run!.id));
    await aceptar(b.tenantId, r.run!.id, (await leerItems(r.run!.id)).map((i) => i.id), b.by);
    expect((await leerRun(b.tenantId, r.run!.id))!.status).toBe('aceptada');
    const [t] = await db.select().from(seoTasks).where(eq(seoTasks.id, r.id));
    expect(['pendiente', 'esperando']).toContain(t.status);
  });
  it('unir: cada página con sus enlaces', async () => {
    const [run] = await db.insert(crawlRuns).values({ tenantId: b.tenantId, projectId, target: 'propio', rootUrl: O, status: 'hecho', pagesDone: 9, finishedAt: new Date() }).returning();
    await db.insert(crawlLinks).values(['x', 'y', 'x'].map((f) => ({ runId: run.id, fromHash: sha1(f), toHash: sha1(`${O}/a/`), anchor: f })));
    const r = await pide('canibalizacion_resuelta', [{ kind: 'seo.cannibalization', query: 'baños', url: `${O}/a/`, evidence: { paginas: [`${O}/a/`, `${O}/b/`] } }], [`${O}/a/`]);
    expect(r.run).toMatchObject({ recipe: 'unir', input: { grupos: [{ busqueda: 'baños', paginas: [{ url: `${O}/a/`, clics: 0, enlaces: 2 }, { url: `${O}/b/`, enlaces: 0 }] }] } });
  });
  it('datos del negocio: el código de la ficha, en la portada', async () => {
    const r = await pide('schema_negocio', [{ kind: 'seo.schema_org_missing', url: `${O}/` }], [`${O}/`]);
    const [p] = r.run!.input.pages as { url: string; jsonld: { '@graph': Record<string, unknown>[] } }[];
    expect(p.url).toBe(`${O}/`);
    expect(p.jsonld['@graph'][0]).toMatchObject({ name: 'Reformas Ejemplo', telephone: '+34977123456', address: { streetAddress: 'Calle Mayor 5' } });
    await pon({ env: { capacidades: [...todo, 'texto.sustituir'] } });
    expect((await pide('paginas_traducidas', [{ kind: 'web.sin_traducir', url: `${O}/banos/`, evidence: { faltan: ['ca'] } }], [`${O}/banos/`])).run).toMatchObject({ recipe: 'traducir', input: { pages: [{ url: `${O}/banos/`, idioma: 'ca' }] } });
    // Cada página, con su propia pregunta.
    expect((await pide('respuesta_directa', [{ kind: 'web.pregunta_sin_respuesta', url: `${O}/banos/`, query: 'cuánto cuesta un baño' }], [`${O}/banos/`])).run).toMatchObject({ recipe: 'respuesta', input: { pages: [{ url: `${O}/banos/`, busqueda: 'cuánto cuesta un baño' }] } });
    expect((await pide('schema_servicio', [], [`${O}/banos/`])).run).toMatchObject({ recipe: 'servicio', input: { pages: [{ url: `${O}/banos/`, zona: 'Reus', negocio: { name: 'Reformas Ejemplo' } }] } });
  });
});
it('las páginas de zona casi iguales no se unen, y ninguna sale en dos grupos', () => {
  const h = (kind: string, evidence: Record<string, unknown>, url: string | null = null) => ({ kind, evidence, url, query: null });
  expect(gruposDe(['/a', '/b'], [h('seo.doorway_pages', { urls: ['/a', '/b'] })])).toEqual([]);
  expect(gruposDe([], [h('seo.near_duplicate', { other: '/b' }, '/a'), h('seo.duplicate_content', { urls: ['/b', '/c'] })])).toEqual([{ paginas: ['/a', '/b'], busqueda: null }]);
  expect(nuevasDe('pagina_zona', { title: '', description: '' }, [h('seo.doorway_pages', { urls: ['/a'] })])).toEqual([]);
});
