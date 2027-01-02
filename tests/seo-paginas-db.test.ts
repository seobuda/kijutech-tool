// SEO · contexto del proyecto y qué hacer con cada página, contra la base (30 dic 2026). La IA es simulada; la web, inventada.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, crawlPages, crawlRuns, findings, gscPages, gscProperties, gscQueries, interventions, jobs, projectAssets, projects, seoContentPages, seoDemand, seoDossierFacts, seoLinkSuggestions, seoMoneyPages, seoPlanItems, seoTasks, tenants, users } from '@/lib/db/schema';
import { registerWorkSource, workSource, type NewTaskInput, type WorkSource } from '@/lib/core/capabilities';
import { syncInterventionStatus } from '@/lib/core/interventions';
import { NOT_MEASURABLE } from '@/lib/core/measure-rules';
import { refreshMoneyList } from '@/lib/seo/cambios/dinero';
import { sha1 } from '@/lib/core/crawl-extract';
import type { Fetcher } from '@/lib/core/crawler';
import { ensureGscPartition } from '@/lib/core/gsc';
import { agruparIdeas } from '@/lib/seo/demanda/agrupar';
import { getDemandView } from '@/lib/seo/demanda/demanda';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { buildInventory } from '@/lib/seo/inventario/inventario';
import { getDossierView } from '@/lib/seo/expediente/view';
import { decideDossierFactAction } from '@/lib/seo/expediente-actions';
import { buildStrategy } from '@/lib/seo/estrategia/propuesta';
import { leerGuardado } from '@/lib/seo/paginas/datos';
import { corregirPagina, encargarPaginas, entenderContexto, getQueHacer, guardarTexto, juzgarPaginas, PaginasError } from '@/lib/seo/paginas/paginas';
import { corregirPaginaAction, encargarPaginasAction, guardarContextoAction } from '@/lib/seo/paginas-actions';
import { PROMPT_CONTEXTO } from '@/lib/seo/paginas/rules';
import { regeneratePlan } from '@/lib/seo/plan/plan';
import { LOCAL_SOURCE } from '@/lib/seo/local/rules';
import { SALUD_SOURCE } from '@/lib/seo/salud/audit';
import { checkTask } from '@/lib/seo/tareas/comprobar';
import { answerTask, syncTasks } from '@/lib/seo/tareas/tareas';
import { RevisarVista } from '@/app/(dashboard)/dashboard/projects/[projectId]/contenidos/revisar-vista';

const h = vi.hoisted(() => ({ role: 'admin' as string, tenant: '', llamadas: [] as { function: string; texto: string }[], falla: false }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock('@/lib/auth/permissions', async (orig) => {
  const LEVEL: Record<string, string[]> = { viewer: ['view'], editor: ['view', 'edit'], admin: ['view', 'edit', 'seo', 'admin'] };
  return { ...(await orig<object>()), requirePermission: async (need: string) => {
    if (!LEVEL[h.role]?.includes(need)) throw new Error('Sin permiso');
    return { id: 1, tenantId: h.tenant, name: 'Ana', email: 'ana@kijutech.invalid' };
  } };
});
const TEXTO = 'Fabricamos escaleras. Ya no vendemos puertas pivotantes. Las páginas por población son antiguas y no queremos más.';
const JUICIO: Record<string, string> = { puertas: 'ajeno', mamparas: 'ajeno', vaticano: 'publico', toldos: 'ajeno', limpiar: 'directo' };
vi.mock('@/lib/ai/gateway', async (orig) => ({ ...(await orig<object>()), callAI: async (i: { function: string; messages: { content: string }[] }) => {
  const texto = i.messages.at(-1)!.content;
  h.llamadas.push({ function: i.function, texto });
  if (h.falla) throw new Error('sin saldo');
  if (i.function === 'seo_contexto_proyecto') return { content: JSON.stringify({ resumen: 'Fabrica escaleras.', vende: [{ texto: 'Escaleras', cita: 'Fabricamos escaleras' }], no_vende: [{ texto: 'puertas pivotantes', cita: 'Ya no vendemos puertas pivotantes' }], evitar: [{ apuesta: 'paginas_servicio_zona', cita: 'no queremos más' }] }) };
  if (i.function === 'seo_temas_demanda') return { content: JSON.stringify({ temas: [{ titulo: 'Cómo limpiar una escalera', busquedas: [1, 2], pagina: 0, encaja: true, motivo: '' }, { titulo: 'Instaladores', busquedas: [3], pagina: 0, encaja: false, motivo: 'Pide un instalador' }] }) };
  const paginas = [...texto.matchAll(/^(\d+)\. (.+)$/gm)].map((m) => ({ n: Number(m[1]), juicio: Object.entries(JUICIO).find(([k]) => m[2].toLowerCase().includes(k))?.[1] ?? 'directo', motivo: 'Motivo de prueba' }));
  return { content: JSON.stringify({ paginas }) };
} }));

const SLUG = 'seg-test-paginas';
const HOST = 'https://paginas-prueba.es';
const [TO, YEAR] = ['2026-12-20', '2025-12-10'];
let T = '';
let P = '';
let previous: WorkSource | null | undefined;
const orders: NewTaskInput[] = [];
let crear = true;

async function cleanup() {
  for (const t of await db.select().from(tenants).where(eq(tenants.slug, SLUG))) {
    const props = (await db.select({ id: gscProperties.id }).from(gscProperties).where(eq(gscProperties.tenantId, t.id))).map((p) => p.id);
    if (props.length) await db.execute(sql`DELETE FROM gsc_daily WHERE property_id IN ${props}`);
    await db.delete(jobs).where(eq(jobs.tenantId, t.id));
    await db.delete(projects).where(eq(projects.tenantId, t.id));
    await db.delete(clients).where(eq(clients.tenantId, t.id));
    await db.delete(users).where(eq(users.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
}
const WEB: [string, string][] = [
  ['/', 'Zyrtal'], ['/escaleras', 'Escaleras a medida'], ['/blog/puertas-pivotantes', 'Puertas pivotantes'], ['/blog/mamparas-bano', 'Mamparas de baño baratas'], ['/blog/mamparas-bano-baratas', 'Mamparas de baño baratas en oferta'],
  ['/blog/vaticano', 'La escalera helicoidal del Vaticano'], ['/blog/toldos', 'Toldos para terrazas'], ['/blog/limpiar-escaleras', 'Cómo limpiar escaleras de acero']
];
const idDe = async (path: string) => (await db.select().from(seoContentPages).where(and(eq(seoContentPages.projectId, P), eq(seoContentPages.url, HOST + path))))[0].id;
const links = async () => {
  const pages = new Map((await db.select().from(seoContentPages).where(eq(seoContentPages.projectId, P))).map((x) => [x.id, x.url.replace(HOST, '')]));
  return (await db.select().from(seoLinkSuggestions).where(eq(seoLinkSuggestions.projectId, P))).map((l) => `${pages.get(l.fromPage)}>${pages.get(l.toPage)}`);
};

beforeAll(async () => {
  await cleanup();
  const [t] = await db.insert(tenants).values({ name: 'Pruebas páginas', slug: SLUG }).returning();
  h.tenant = T = t.id;
  const [u] = await db.insert(users).values({ tenantId: T, name: 'Prueba', email: `${SLUG}@kijutech.test`, passwordHash: 'x' }).returning();
  const [c] = await db.insert(clients).values({ tenantId: T, name: 'Zyrtal' }).returning();
  const [asset] = await db.insert(clientAssets).values({ tenantId: T, clientId: c.id, kind: 'web', value: HOST, isPrimary: true }).returning();
  const [p] = await db.insert(projects).values({ tenantId: T, name: 'SEO prueba', clientId: c.id, createdBy: u.id, monthlyHours: '20' }).returning();
  P = p.id;
  await db.insert(projectAssets).values({ projectId: P, clientAssetId: asset.id });
  await db.insert(seoDossierFacts).values({ tenantId: T, projectId: P, field: 'servicios', value: ['Escaleras a medida (exteriores', 'interiores)', 'Puertas pivotantes'], source: 'persona', status: 'confirmado', confidence: 100 } as typeof seoDossierFacts.$inferInsert);
  const [prop] = await db.insert(gscProperties).values({ tenantId: T, siteUrl: 'sc-domain:paginas-prueba.es', kind: 'dominio', clientAssetId: asset.id, firstDate: '2025-06-01', lastDate: TO }).returning();
  await ensureGscPartition(TO);
  await ensureGscPartition(YEAR);
  await ensureGscPartition('2026-08-20');
  const data: [string, string, string, number, number, number][] = [
    ['puertas pivotantes', '/blog/puertas-pivotantes', TO, 500, 10, 5], ['puertas pivotantes', '/blog/puertas-pivotantes', '2026-08-20', 400, 10, 4],
    ['mamparas baratas', '/blog/mamparas-bano', TO, 60, 30, 0], ['mamparas baratas', '/blog/mamparas-bano', '2026-08-20', 60, 30, 0], ['mamparas baratas', '/blog/mamparas-bano-baratas', TO, 900, 6, 45],
    ['escalera vaticano', '/blog/vaticano', TO, 5000, 4, 251], ['toldos terraza', '/blog/toldos', TO, 100, 20, 1], ['toldos terraza', '/blog/toldos', YEAR, 2000, 5, 90],
    ['limpiar escaleras', '/blog/limpiar-escaleras', TO, 700, 24, 2]
  ];
  await db.insert(gscQueries).values([...new Set(data.map((d) => d[0]))].map((x) => ({ propertyId: prop.id, query: x, queryHash: sha1(x), firstSeen: YEAR })));
  await db.insert(gscPages).values([...new Set(data.map((d) => HOST + d[1]))].map((x) => ({ propertyId: prop.id, url: x, urlHash: sha1(x), firstSeen: YEAR })));
  const qid = new Map((await db.select().from(gscQueries).where(eq(gscQueries.propertyId, prop.id))).map((r) => [r.query, r.id]));
  const pid = new Map((await db.select().from(gscPages).where(eq(gscPages.propertyId, prop.id))).map((r) => [r.url, r.id]));
  for (const [x, path, day, impr, pos, clicks] of data) await db.execute(sql`INSERT INTO gsc_daily (property_id, date, search_type, device, query_id, page_id, clicks, impressions, pos_sum) VALUES (${prop.id}, ${day}, 1, 1, ${qid.get(x)!}, ${pid.get(HOST + path)!}, ${clicks}, ${impr}, ${pos * impr})`);
  const at = new Date('2026-12-21T10:00:00Z');
  const [run] = await db.insert(crawlRuns).values({ tenantId: T, projectId: P, rootUrl: `${HOST}/`, status: 'hecho', pagesDone: WEB.length, maxPages: 500, startedAt: at, finishedAt: at, createdAt: at }).returning();
  await db.insert(crawlPages).values(WEB.map(([path, title]) => ({ runId: run.id, url: HOST + path, urlHash: sha1(HOST + path), statusCode: 200, contentType: 'text/html', title, h1: [title], wordCount: 700, inSitemap: true })));
  previous = workSource();
  registerWorkSource({ createTask: async (_t: string, i: NewTaskInput) => (crear ? (orders.push(i), { ok: true, ref: randomUUID(), url: null, message: 'ok' }) : { ok: false, ref: null, url: null, message: 'ClickUp no responde.' }), taskOptions: async () => ({ lists: [], members: [], defaults: { listId: null, assigneeId: null, dueDays: 3 } }), requestStatus: async () => [], closeTask: async () => true } as unknown as WorkSource);
  await buildInventory(T, P);
});
afterAll(async () => {
  if (previous) registerWorkSource(previous);
  await cleanup();
});

describe('Contexto del proyecto', () => {
  it('se guarda aunque falle la IA, y se puede volver a leer', async () => {
    h.falla = true;
    expect(await guardarContextoAction(P, TEXTO)).toMatchObject({ ok: true, message: 'Guardado.', aviso: expect.stringContaining('no ha podido leerlo') });
    expect(await guardarContextoAction(P, TEXTO)).toMatchObject({ ok: false, error: expect.stringContaining('no ha podido leerlo') });
    expect((await leerGuardado(T, P)).contexto).toMatchObject({ texto: TEXTO, por: 'Ana', entendido: null });
    h.falla = false;
    expect((await entenderContexto(T, P)).contexto?.entendido?.noVende.map((x) => x.texto)).toEqual(['puertas pivotantes']);
    const n = h.llamadas.length;
    await entenderContexto(T, P);
    expect(h.llamadas.length).toBe(n); // ya leído: no se paga otra vez
  });
  it('cambiar el texto invalida lo entendido y guarda el anterior; demasiado corto, no entra', async () => {
    await guardarTexto(T, P, `${TEXTO} Más.`, 'Ana');
    expect((await leerGuardado(T, P)).contexto?.entendido).toBeNull();
    await guardarTexto(T, P, TEXTO, 'Ana');
    const [row] = await db.select().from(seoDossierFacts).where(and(eq(seoDossierFacts.projectId, P), eq(seoDossierFacts.field, 'contexto_proyecto'), eq(seoDossierFacts.source, 'persona')));
    expect((row.value as { anteriores: unknown[] }).anteriores).toHaveLength(2);
    await expect(guardarTexto(T, P, 'corto', 'Ana')).rejects.toBeInstanceOf(PaginasError);
    await entenderContexto(T, P);
  });
  it('el expediente ni lo enseña ni deja decidirlo', async () => {
    const d = await getDossierView(T, P);
    expect(d!.fields.some((f) => ['contexto_proyecto', 'paginas_juicio', 'paginas_veredicto'].includes(f.field))).toBe(false);
    const [row] = await db.select().from(seoDossierFacts).where(and(eq(seoDossierFacts.projectId, P), eq(seoDossierFacts.field, 'contexto_proyecto'), eq(seoDossierFacts.source, 'persona')));
    expect((await decideDossierFactAction(P, row.id, 'descartado')).ok).toBe(false);
  });
  it('de un mismo dato solo vale una versión; las que dicen lo mismo conviven', async () => {
    const pon = async (source: string, value: string) => (await db.insert(seoDossierFacts).values({ tenantId: T, projectId: P, field: 'publico', value, source, confidence: 50 }).returning({ id: seoDossierFacts.id }))[0].id;
    const [ficha, web, ia] = [await pon('ficha', 'Arquitectos'), await pon('web', 'Particulares'), await pon('ia', 'particulares')];
    const estados = async () => Object.fromEntries((await db.select().from(seoDossierFacts).where(and(eq(seoDossierFacts.projectId, P), eq(seoDossierFacts.field, 'publico')))).map((f) => [f.source, f.status]));
    for (const id of [ficha, web, ia]) expect((await decideDossierFactAction(P, id, 'confirmado')).ok).toBe(true);
    expect(await estados()).toEqual({ ficha: 'provisional', web: 'confirmado', ia: 'confirmado' });
    await db.delete(seoDossierFacts).where(and(eq(seoDossierFacts.projectId, P), eq(seoDossierFacts.field, 'publico')));
  });
});

describe('Búsquedas juntas en temas', () => {
  it('pregunta una vez, guarda los temas fuera del expediente y la demanda los enseña', async () => {
    const claves = ['zzz limpiar escalera', 'zzz limpieza escalera', 'zzz instalador escaleras'];
    await db.insert(seoDemand).values(claves.map((keyword, i) => ({ tenantId: T, projectId: P, keyword, keywordKey: keywordKey(keyword), volume: 900 - i, origin: 'idea', status: 'nueva' })));
    h.llamadas.length = 0;
    expect(await agruparIdeas(T, P)).toBe(2);
    expect(await agruparIdeas(T, P)).toBeNull();
    expect(h.llamadas.filter((l) => l.function === 'seo_temas_demanda')).toHaveLength(1);
    const v = await getDemandView(T, P);
    expect(v.ideas.find((i) => i.keyword === claves[1])).toMatchObject({ topicName: 'Cómo limpiar una escalera', noEncaja: null });
    expect(v.ideas.find((i) => i.keyword === claves[2])).toMatchObject({ noEncaja: 'Pide un instalador' });
    expect((await getDossierView(T, P))!.fields.some((f) => f.field === 'demanda_temas')).toBe(false);
    await db.delete(seoDemand).where(eq(seoDemand.projectId, P));
    h.llamadas.length = 0;
  });
});

describe('Qué hacer con cada artículo', () => {
  it('juzga una vez cada artículo, y solo si cambia algo pide rehacer el mapa', async () => {
    h.llamadas.length = 0;
    const r = await juzgarPaginas(T, P);
    expect(r).toMatchObject({ mirados: 6, cambian: 6, quedan: 0 });
    expect(h.llamadas.filter((l) => l.function !== PROMPT_CONTEXTO.key)).toHaveLength(1);
    expect(await juzgarPaginas(T, P)).toMatchObject({ mirados: 0, cambian: 0 });
    expect(h.llamadas).toHaveLength(1);
    const cola = await db.select().from(jobs).where(and(eq(jobs.tenantId, T), eq(jobs.kind, 'seo.inventario')));
    expect(cola.map((j) => (j.payload as { por?: string }).por)).toEqual(['juicios']);
  });
  it('retira lo ajeno sin visitas, redirige a la equivalente y respeta lo que trae gente', async () => {
    await buildInventory(T, P);
    const v = await getQueHacer(T, P);
    const n = (l: { url: string }[]) => l.map((f) => f.url.replace(HOST, '')).sort();
    expect(n(v.retirar)).toEqual(['/blog/puertas-pivotantes']);
    expect(v.redirigir).toEqual([expect.objectContaining({ url: `${HOST}/blog/mamparas-bano`, destino: expect.objectContaining({ url: `${HOST}/blog/mamparas-bano-baratas` }) })]);
    expect(n(v.visitas)).toEqual(['/blog/mamparas-bano-baratas', '/blog/toldos']); // toldos: por la temporada del año pasado
    expect(n(v.mantener)).toEqual(['/blog/vaticano']);
    expect(n(v.reescribir)).toEqual(['/blog/limpiar-escaleras']);
    expect((await links()).some((l) => l.includes('puertas-pivotantes') || l.includes('/blog/mamparas-bano>'))).toBe(false);
    expect((await links()).some((l) => l.startsWith('/blog/vaticano>'))).toBe(true);
    const html = renderToStaticMarkup(createElement(RevisarVista, { projectId: P, v, canEdit: true, isAdmin: true, base: '/x' }));
    expect(html).toContain('Elegir Puertas pivotantes');
    expect(renderToStaticMarkup(createElement(RevisarVista, { projectId: P, v, canEdit: false, isAdmin: false, base: '/x' }))).not.toMatch(/checkbox|Dejarla|No interesa/);
  });
  it('una tarea de enlaces no la protege: se dice que hay que cerrarla', async () => {
    const [item] = await db.insert(seoPlanItems).values({ tenantId: T, projectId: P, planKey: 'enlaces-puertas', origin: 'reglas', estHours: '1.0', technique: 'enlazado_interno', title: 'Enlaces', description: '', urls: [`${HOST}/blog/puertas-pivotantes`], status: 'aprobada' } as never).returning();
    await buildInventory(T, P);
    expect((await getQueHacer(T, P)).retirar[0]?.motivo).toContain('Su tarea de enlaces ya no hace falta');
    await db.update(seoPlanItems).set({ technique: 'enriquecer_contenido' }).where(eq(seoPlanItems.id, item.id));
    await buildInventory(T, P);
    const v = await getQueHacer(T, P);
    expect(v.retirar).toEqual([]);
    expect(v.esperar.map((f) => f.motivo)).toContain('No trata de lo que se vende, pero ya tiene trabajo en marcha');
    await db.delete(seoPlanItems).where(eq(seoPlanItems.id, item.id));
    await buildInventory(T, P);
  });
  it('una persona manda, y se puede deshacer', async () => {
    const id = await idDe('/blog/puertas-pivotantes');
    await corregirPagina(T, P, id, 'si', 'Ana');
    expect((await getQueHacer(T, P)).retirar).toEqual([]);
    await buildInventory(T, P);
    expect((await leerGuardado(T, P)).veredictos[id].a).toBe('mantener');
    await corregirPagina(T, P, id, null, 'Ana');
    await buildInventory(T, P);
    expect((await getQueHacer(T, P)).retirar).toHaveLength(1);
    await expect(corregirPagina(T, P, randomUUID(), 'no', 'Ana')).rejects.toBeInstanceOf(PaginasError);
  });
  it('Arreglos no propone arreglar lo que sobra ni páginas por población', async () => {
    await db.insert(findings).values([['seo.title_missing', `${HOST}/blog/puertas-pivotantes`, null], ['seo.title_missing', `${HOST}/escaleras`, null], ['seo.zone_page_missing', null, 'escaleras gavà']].map(([kind, url, query], i) => ({ tenantId: T, projectId: P, kind, severity: 'aviso', url, query, source: i === 2 ? LOCAL_SOURCE : SALUD_SOURCE, dedupeKey: `x${i}`, evidence: {} })) as never);
    await regeneratePlan(T, P);
    const items = await db.select().from(seoPlanItems).where(eq(seoPlanItems.projectId, P));
    expect(items.flatMap((i) => i.urls)).toEqual([`${HOST}/escaleras`]);
  });
  it('la estrategia dice lo que no hace por lo que se contó, y no usa lo que sobra', async () => {
    const doc = await buildStrategy(T, P);
    expect(doc.bets.some((b) => b.playbook === 'paginas_servicio_zona')).toBe(false);
    expect(doc.not.some((n) => n.reason.startsWith('Por lo que contaste: «no queremos más»'))).toBe(true);
    expect(JSON.stringify(doc.bets)).not.toMatch(/puertas/i);
  });
});

describe('Encargar', () => {
  it('sin permiso de dirección no se encarga; de lectura, ni se corrige ni se cuenta', async () => {
    const id = await idDe('/blog/puertas-pivotantes');
    h.role = 'editor';
    expect((await encargarPaginasAction(P, 'retirar', [id])).ok).toBe(false);
    h.role = 'viewer';
    expect((await corregirPaginaAction(P, id, 'si')).ok).toBe(false);
    expect((await guardarContextoAction(P, TEXTO)).ok).toBe(false);
    h.role = 'admin';
    h.tenant = randomUUID();
    expect((await encargarPaginasAction(P, 'retirar', [id])).ok).toBe(false);
    h.tenant = T;
    expect(orders).toHaveLength(0);
  });
  it('solo entra lo que sigue teniendo ese veredicto, y si no se crea no queda pendiente en Arreglos', async () => {
    const id = await idDe('/blog/puertas-pivotantes');
    await expect(encargarPaginas(T, P, 'retirar', [await idDe('/blog/vaticano')], 'Ana')).rejects.toBeInstanceOf(PaginasError);
    await expect(encargarPaginas(T, P, 'retirar', Array.from({ length: 11 }, () => randomUUID()), 'Ana')).rejects.toBeInstanceOf(PaginasError);
    crear = false;
    expect((await encargarPaginas(T, P, 'retirar', [id], 'Ana')).ok).toBe(false);
    crear = true;
    expect(await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.projectId, P), eq(seoPlanItems.technique, 'retirar_pagina'), eq(seoPlanItems.status, 'pendiente')))).toHaveLength(0);
  });
  it('sale una tarea, la página deja la lista en el acto y no se mide en clics', async () => {
    const [a, b] = [await idDe('/blog/puertas-pivotantes'), await idDe('/blog/mamparas-bano')];
    expect(await encargarPaginasAction(P, 'retirar', [a])).toMatchObject({ ok: true });
    expect(await encargarPaginasAction(P, 'redirigir', [b])).toMatchObject({ ok: true });
    expect(orders).toHaveLength(2);
    expect(orders[1].description).toContain(`- ${HOST}/blog/mamparas-bano → ${HOST}/blog/mamparas-bano-baratas`);
    expect(await getQueHacer(T, P)).toMatchObject({ retirar: [], redirigir: [], encargadas: 2 });
    await buildInventory(T, P);
    expect((await links()).some((l) => l.includes('puertas-pivotantes'))).toBe(false);
    // Se registra como los demás encargos, para que cerrarlo en ClickUp llegue a Brain; medir, no se mide.
    const iv = await db.select().from(interventions).where(eq(interventions.tenantId, T));
    expect(iv).toHaveLength(2);
    expect(iv.every((i) => NOT_MEASURABLE.has(i.technique))).toBe(true);
    await refreshMoneyList(T, P, `${HOST}/`, []);
    expect((await db.select().from(seoMoneyPages).where(eq(seoMoneyPages.projectId, P))).map((m) => m.url).filter((u) => u.includes('/blog/'))).toEqual([]);
    await expect(encargarPaginas(T, P, 'retirar', [a], 'Ana')).rejects.toBeInstanceOf(PaginasError);
  });
  it('se comprueba en la web: abierta falta, 404 bien; la redirigida tiene que acabar en su destino', async () => {
    await syncTasks(T, P);
    const ts = await db.select().from(seoTasks).where(and(eq(seoTasks.projectId, P), eq(seoTasks.origin, 'plan')));
    const de = (q: string) => ts.find((t) => t.title.toLowerCase().startsWith(q))!;
    await db.update(seoTasks).set({ status: 'hecha', doneAt: new Date() }).where(inArray(seoTasks.id, [de('retirar').id, de('redirigir').id]));
    const web = (o: Record<string, { status: number; location?: string }>): Fetcher => async (u) => {
      const x = new URL(u);
      x.searchParams.delete('v');
      const r = o[x.pathname] ?? { status: 200 };
      return { status: r.status, location: r.location ?? null, contentType: 'text/html', xRobots: null, body: '<p>hola</p>', bytes: 1, ms: 1 } as Awaited<ReturnType<Fetcher>>;
    };
    expect((await checkTask(T, de('retirar').id, web({})))?.estado).toBe('falta');
    await db.update(seoTasks).set({ status: 'hecha', doneAt: new Date() }).where(eq(seoTasks.id, de('retirar').id));
    expect((await checkTask(T, de('retirar').id, web({ '/blog/puertas-pivotantes': { status: 404 } })))?.estado).toBe('bien');
    expect((await checkTask(T, de('redirigir').id, web({ '/blog/mamparas-bano': { status: 301, location: `${HOST}/blog/mamparas-bano-baratas` } })))?.estado).toBe('bien');
    // Hecha y comprobada: no vuelve a la lista ni se puede encargar otra vez aunque el mapa siga sin rehacerse.
    expect(await getQueHacer(T, P)).toMatchObject({ retirar: [], redirigir: [], encargadas: 0 });
  });
  it('si el equipo cierra el encargo en ClickUp, en Brain queda hecho', async () => {
    const [it0] = await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.projectId, P), eq(seoPlanItems.technique, 'retirar_pagina'), eq(seoPlanItems.status, 'hecha')));
    await db.update(seoPlanItems).set({ status: 'aprobada' }).where(eq(seoPlanItems.id, it0.id));
    await db.update(interventions).set({ status: 'prevista', doneAt: null, requestRef: it0.requestRef }).where(eq(interventions.sourceRef, it0.id));
    const ws = workSource()!;
    registerWorkSource({ ...ws, requestStatus: async (_t: string, refs: string[]) => refs.map((ref) => ({ ref, doneAt: new Date().toISOString(), cancelled: false })) } as unknown as WorkSource);
    await syncInterventionStatus(T);
    registerWorkSource(ws);
    await regeneratePlan(T, P);
    expect((await db.select().from(seoPlanItems).where(eq(seoPlanItems.id, it0.id)))[0].status).toBe('hecha');
  });
  it('con el contexto cambiado y sin leer no propone quitar nada; lo que ya no se vende sigue sin venderse', async () => {
    await db.update(seoPlanItems).set({ status: 'caducada', updatedAt: new Date(0) }).where(eq(seoPlanItems.projectId, P));
    await buildInventory(T, P);
    const antes = Object.values((await leerGuardado(T, P)).veredictos).filter((v) => v.a === 'retirar' || v.a === 'redirigir').length;
    expect(antes).toBeGreaterThan(0);
    await guardarTexto(T, P, `${TEXTO} No toquéis el artículo de toldos.`, 'Ana');
    await buildInventory(T, P);
    const g = await leerGuardado(T, P);
    expect(Object.values(g.veredictos).filter((v) => v.a === 'retirar' || v.a === 'redirigir')).toEqual([]);
    expect(g.contexto).toMatchObject({ entendido: null, vigente: { noVende: [{ texto: 'puertas pivotantes' }] } });
    // Tampoco se encarga lo que decía el mapa anterior.
    await expect(encargarPaginas(T, P, 'retirar', [randomUUID()], 'Ana')).rejects.toMatchObject({ userMessage: expect.stringContaining('aún no ha leído el contexto') });
    // Leído el texto, el mapa se rehace aunque ningún juicio cambie.
    await db.delete(jobs).where(eq(jobs.tenantId, T));
    await juzgarPaginas(T, P);
    expect((await db.select({ k: jobs.dedupeKey }).from(jobs).where(eq(jobs.tenantId, T))).map((j) => j.k)).toEqual([`seo.inventario:${P}:juicios`]);
    await buildInventory(T, P);
    expect(Object.values((await leerGuardado(T, P)).veredictos).filter((v) => v.a === 'retirar' || v.a === 'redirigir').length).toBe(antes);
  });
});

it('con Search Console ya conectado, la tarea de conectarlo se cierra sola', async () => {
  const [item] = await db.insert(seoPlanItems).values({ tenantId: T, projectId: P, planKey: 'ciclo:gsc', title: 'Conectar Search Console', description: 'Pide acceso.', technique: 'otro', urls: [], priority: 2, estHours: '1.0', origin: 'ia', status: 'aprobada' }).returning({ id: seoPlanItems.id });
  const estado = async () => (await db.select({ s: seoTasks.status }).from(seoTasks).where(and(eq(seoTasks.projectId, P), eq(seoTasks.originRef, item.id))))[0]?.s;
  await syncTasks(T, P);
  expect(await estado()).toBe('pendiente');
  // Datos parados hace más de diez días: la tarea sigue pidiéndose.
  await db.update(gscProperties).set({ lastDate: '2026-01-01' }).where(eq(gscProperties.tenantId, T));
  await syncTasks(T, P);
  expect(await estado()).toBe('pendiente');
  await db.update(gscProperties).set({ lastDate: new Date().toISOString().slice(0, 10) }).where(eq(gscProperties.tenantId, T));
  await syncTasks(T, P);
  expect(await estado()).toBe('hecha');
  // Si una persona la reabre, manda ella: no se vuelve a cerrar sola.
  const [t] = await db.select({ id: seoTasks.id }).from(seoTasks).where(and(eq(seoTasks.projectId, P), eq(seoTasks.originRef, item.id)));
  await answerTask(T, t.id, { kind: 'reabrir' }, { name: 'Ana', userId: null });
  await syncTasks(T, P);
  expect(await estado()).toBe('pendiente');
});

it('quien descarta acortar la coletilla sigue teniendo los títulos largos para escribirlos uno a uno', async () => {
  await db.insert(findings).values(Array.from({ length: 6 }, (_, i) => ({ tenantId: T, projectId: P, kind: 'seo.title_long', severity: 'info', source: 'seo.salud:rastreo', dedupeKey: `largo-${i}`, url: `${HOST}/largo-${i}`, evidence: { title: `Un tema cualquiera ${i} - Revista de escaleras y puertas de madera | Zyrtal` } })));
  const pendientes = async (tecnica: string) => (await db.select({ id: seoPlanItems.id, f: seoPlanItems.findingIds }).from(seoPlanItems).where(and(eq(seoPlanItems.projectId, P), eq(seoPlanItems.technique, tecnica), eq(seoPlanItems.status, 'pendiente'))))[0];
  await regeneratePlan(T, P);
  const una = await pendientes('coletilla_titulos');
  expect(una.f).toHaveLength(6);
  // Aplazarla no la convierte en seis tareas.
  await db.update(seoPlanItems).set({ status: 'descartada', rejectNote: 'No es prioritario' }).where(eq(seoPlanItems.id, una.id));
  await regeneratePlan(T, P);
  expect(await pendientes('coletilla_titulos')).toBeUndefined();
  expect((await pendientes('titulo_reescrito'))?.f ?? []).not.toEqual(expect.arrayContaining(una.f));
  await db.update(seoPlanItems).set({ rejectNote: 'No aplica' }).where(eq(seoPlanItems.id, una.id));
  await regeneratePlan(T, P);
  expect(await pendientes('coletilla_titulos')).toBeUndefined();
  expect((await pendientes('titulo_reescrito')).f).toEqual(expect.arrayContaining(una.f));
});
