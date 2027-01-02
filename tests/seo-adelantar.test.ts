// SEO · adelantar trabajo y comprobarlo al momento (28 dic 2026; docs/seo/ADELANTAR-Y-COMPROBAR.md).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, crawlPages, crawlRuns, findings, interventions, projectAssets, projects, seoArticles, seoBriefs, seoContentOverlaps, seoContentPages, seoCycleLines, seoCycleSlots, seoCycles, seoLinkSuggestions, seoPlanItems, seoProjectSettings, seoTaskEvents, seoTasks, tenants, users } from '@/lib/db/schema';
import { registerWorkSource, type NewTaskInput, type WorkSource } from '@/lib/core/capabilities';
import type { Fetcher } from '@/lib/core/crawler';
import { extractPage } from '@/lib/core/crawl-extract';
import { briefReady, bringForward, upcomingWork } from '@/lib/seo/estrategia/adelantar';
import { cycleAlerts, materialize } from '@/lib/seo/estrategia/ciclos';
import { advanceArticles, withdrawArticle } from '@/lib/seo/articulos/articulos';
import { retryBrief } from '@/lib/seo/contenido/briefs';
import { saveProjectSettings } from '@/lib/seo/equipo/equipo';
import { acceptTask, checkTask, enqueueMissingChecks } from '@/lib/seo/tareas/comprobar';
import { busquedaDelTexto, comprobarCambio, comprobarEnlaces, comprobarHallazgos, comprobarUnion, enlacesDelTexto, notaDe, paginasDe, partesDeNota, type Leida } from '@/lib/seo/tareas/comprobar-rules';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { pacedMinutes, paceFactor, shortDay } from '@/lib/seo/tareas/rules';
import { answerTask, listTasks, syncTasks } from '@/lib/seo/tareas/tareas';

const JESUS = randomUUID();
const h = vi.hoisted(() => ({ people: [] as { profileId: string; name: string; userId: number | null; clickupUserId: string | null }[] }));
vi.mock('@/lib/core/capabilities', async (orig) => ({ ...(await orig<object>()), teamDirectory: () => ({ people: async () => h.people }) }));

const W = 'https://web.example.com';
const html = (o: { title?: string; h1?: string; body?: string; head?: string } = {}) => `<html><head><title>${o.title ?? 'Una página'}</title>${o.head ?? ''}</head><body>${o.h1 === '' ? '' : `<h1>${o.h1 ?? 'Título'}</h1>`}<p>${o.body ?? 'texto '.repeat(260)}</p></body></html>`;
const leida = (url: string, body: string | null, o: Partial<Leida> = {}): Leida => ({ url, finalUrl: url, status: 200, html: body, contentType: 'text/html', xRobots: null, error: null, ...o });
const mapa = (...ps: Leida[]) => new Map(ps.map((p) => [p.url, p]));

describe('Comprobar (reglas)', () => {
  it('enlaces: dice cuál falta, cuál lleva nofollow y no suspende lo que no se puede leer', () => {
    const to = `${W}/servicio/`;
    const e = (p: string) => ({ url: `${W}/${p}`, anchor: 'nuestro servicio' });
    const con = (rel = '', t = 'nuestro servicio') => html({ body: `<a href="http://www.web.example.com/servicio" ${rel}>${t}</a> ${'texto '.repeat(80)}` });
    expect(comprobarEnlaces(to, [e('a')], mapa(leida(`${W}/a`, con())))).toMatchObject({ estado: 'bien', puestos: [`${W}/a`] });
    expect(comprobarEnlaces(to, [e('a')], mapa(leida(`${W}/a`, con('', 'otro texto')))).resumen).toMatch(/texto distinto/);
    const r = comprobarEnlaces(to, [e('a'), e('b'), e('c')], mapa(leida(`${W}/a`, con()), leida(`${W}/b`, html()), leida(`${W}/c`, con('rel="nofollow"'))));
    expect(r).toMatchObject({ estado: 'falta', puestos: [`${W}/a`] });
    expect(r.faltan[0]).toBe('En /b, con el texto «nuestro servicio».');
    expect(r.faltan[1]).toMatch(/nofollow/);
    expect(comprobarEnlaces(to, [e('a')], mapa(leida(`${W}/a`, null, { status: 503 }))).estado).toBe('sin_leer');
    expect(comprobarEnlaces(to, [e('a')], mapa(leida(`${W}/a`, null, { status: 404 }))).estado).toBe('falta');
  });
  it('lee del encargo los enlaces y la búsqueda', () => {
    const t = 'Texto\n\nBúsqueda: «casas rurales»\n\n- Desde https://x.example/a, con el texto «ver «más» casas»\n\n- Otra cosa';
    expect(enlacesDelTexto(t)).toEqual([{ url: 'https://x.example/a', anchor: 'ver «más» casas' }]);
    expect(busquedaDelTexto(t)).toBe('casas rurales');
  });
  it('hallazgos: bien, falta y lo que solo se ve en un rastreo entero', () => {
    const f = (kind: string, u = `${W}/a`, evidence = {}) => ({ kind, url: u, evidence });
    const ver = (kind: string, body: string, o: Partial<Leida> = {}) => comprobarHallazgos([f(kind)], mapa(leida(`${W}/a`, body, o)));
    expect(ver('seo.h1_missing', html()).estado).toBe('bien');
    expect(ver('seo.h1_missing', html({ h1: '' }))).toMatchObject({ estado: 'falta', faltan: ['/a: sigue sin H1.'] });
    expect(ver('seo.title_long', html({ title: 'x'.repeat(80) })).faltan[0]).toMatch(/80 caracteres/);
    // Arreglado, pero la página dejó de servir para Google: no se da por bueno.
    expect(ver('seo.h1_missing', html({ head: '<meta name="robots" content="noindex">' })).estado).toBe('sin_ver');
    expect(ver('seo.h1_missing', '', { status: 404 }).estado).toBe('falta');
    expect(ver('seo.http_4xx', '', { status: 404 }).estado).toBe('sin_ver');
    expect(ver('seo.http_5xx', '', { status: 500 }).estado).toBe('falta');
    expect(paginasDe(f('seo.orphan_page'))).toEqual([]);
    expect(comprobarHallazgos([f('seo.orphan_page')], new Map()).estado).toBe('sin_ver');
    const dup = [f('seo.title_duplicate', `${W}/a`, { urls: [`${W}/a`, `${W}/b`] })];
    const par = (a: string, b: string) => comprobarHallazgos(dup, mapa(leida(`${W}/a`, html({ title: a })), leida(`${W}/b`, html({ title: b }))));
    expect(par('Igual título aquí', 'Igual título aquí').estado).toBe('falta');
    expect(par('Igual título aquí', 'Otro distinto ya').estado).toBe('bien');
  });
  it('reforzar: sin cambios falta; con cambios, bien; sin copia anterior no se juzga', () => {
    const viejo = html();
    const e = extractPage(viejo, `${W}/a`);
    const antes = { title: e.title, h1: e.h1, meta: null as string | null, words: e.wordCount, simhash: e.simhash, contentHash: e.contentHash };
    const ver = (body: string, a: typeof antes | null = antes) => comprobarCambio([{ leida: leida(`${W}/a`, body), antes: a }], 'casa rural');
    expect(ver(viejo)).toMatchObject({ estado: 'falta' });
    expect(ver(html({ title: 'Casas rurales', h1: 'Una casa rural' }))).toMatchObject({ estado: 'bien', resumen: 'Cambios publicados: título, H1.' });
    expect(ver(html({ body: `${'texto '.repeat(260)}${'nuevo '.repeat(60)}` })).resumen).toMatch(/60 palabras más.*Ojo: «casa rural» no sale en el título ni en el H1/);
    expect(ver(html({ title: 'Otro' }), null).estado).toBe('sin_ver');
    expect(ver(html({ head: '<meta name="description" content="Casa rural con encanto">' })).resumen).toMatch(/meta descripción/);
    // Lo que falta en una página se dice aunque otra no se pueda ver, en cualquier orden.
    const dos = [{ leida: leida(`${W}/b`, html()), antes: null }, { leida: leida(`${W}/a`, viejo), antes }];
    for (const ps of [dos, [...dos].reverse()]) expect(comprobarCambio(ps, null)).toMatchObject({ estado: 'falta', faltan: [expect.stringContaining('En /a')] });
    // Un botón o un formulario no se ven aquí: no se suspende.
    expect(comprobarCambio([{ leida: leida(`${W}/a`, viejo), antes }], null, false).estado).toBe('sin_ver');
  });
  it('unir: vale en cualquiera de los dos sentidos y nada más', () => {
    const [a, b] = [`${W}/a`, `${W}/b`];
    expect(comprobarUnion(leida(a, null, { finalUrl: b }), leida(b, html())).estado).toBe('bien');
    expect(comprobarUnion(leida(a, html()), leida(b, null, { finalUrl: a })).estado).toBe('bien');
    expect(comprobarUnion(leida(a, html()), leida(b, html())).estado).toBe('falta');
    expect(comprobarUnion(leida(a, null, { status: 404 }), leida(b, html())).estado).toBe('falta');
  });
  it('la nota se guarda y se lee por partes', () => {
    expect(partesDeNota(notaDe({ estado: 'falta', resumen: 'Están 1 de 3.', faltan: ['Uno', 'Dos'] }))).toEqual({ resumen: 'Están 1 de 3.', faltan: ['Uno', 'Dos'] });
  });
});

describe('El día y los tiempos (reglas)', () => {
  it('tres por cliente y día, contando lo hecho; lo urgente pasa', () => {
    const t = (projectId: string, o = {}) => ({ projectId, minutes: 20, priority: 2, returns: 0, dueOn: null as string | null, ...o });
    const r = shortDay([...Array.from({ length: 5 }, () => t('a')), t('b'), t('a', { priority: 1 })], '2026-12-28');
    expect(r.today.map((x) => x.projectId)).toEqual(['a', 'a', 'a', 'b', 'a']);
    expect(r.later).toHaveLength(2);
    expect(shortDay([t('a'), t('b')], '2026-12-28', [t('a'), t('a'), t('a')]).today.map((x) => x.projectId)).toEqual(['b']);
  });
  it('corrige con la mediana y solo con muestra suficiente', () => {
    const r = (n: number, real: number) => Array.from({ length: n }, () => ({ real, planned: 60 }));
    expect(paceFactor(r(7, 20))).toBe(1);
    expect(paceFactor([...r(8, 30), ...r(1, 600)])).toBe(0.5);
    expect(paceFactor(r(8, 1))).toBe(0.25);
    expect([pacedMinutes(120, 0.5), pacedMinutes(120, 1), pacedMinutes(15, 0.25)]).toEqual([60, 120, 10]);
  });
});

// --- Base real ---------------------------------------------------------------------------------------------------------
let T = '';
let U = 0;
const orders: NewTaskInput[] = [];
const closed: string[] = [];
const by = { name: 'Jesus', userId: 0 };
const pages = new Map<string, { status?: number; body?: string; location?: string }>();
const reads: string[] = [];
const fetcher: Fetcher = async (u) => {
  reads.push(u);
  const x = new URL(u);
  x.searchParams.delete('v');
  const p = pages.get(x.toString());
  return { status: p?.status ?? (p ? 200 : 404), location: p?.location ?? null, contentType: 'text/html', xRobots: null, body: p?.body ?? '', bytes: 1, ms: 1 } as Awaited<ReturnType<Fetcher>>;
};
const source = {
  createTask: async (_t: string, i: NewTaskInput) => (orders.push(i), { ok: true, ref: randomUUID(), url: null, message: 'ok' }),
  taskOptions: async () => ({ defaults: { listId: 'lista-seo', assigneeId: 'otra', dueDays: 3 } }),
  requestStatus: async (_t: string, refs: string[]) => refs.map((ref) => ({ ref, doneAt: closed.includes(ref) ? new Date().toISOString() : null, cancelled: false })),
  closeTask: async (_t: string, ref: string) => (closed.push(ref), true)
} as unknown as WorkSource;

beforeAll(async () => {
  const [t] = await db.insert(tenants).values({ name: 'Adelantar', slug: `adelantar-${randomUUID().slice(0, 8)}` }).returning();
  T = t.id;
  const [u] = await db.insert(users).values({ tenantId: T, name: 'Jesus', email: `adelantar-${randomUUID().slice(0, 8)}@kijutech.invalid`, passwordHash: 'x' } as never).returning();
  U = u.id;
  by.userId = U;
  h.people = [{ profileId: JESUS, name: 'Jesus', userId: U, clickupUserId: 'cu-jesus' }];
  registerWorkSource(source);
});
afterAll(async () => {
  await db.delete(projects).where(eq(projects.tenantId, T));
  await db.delete(clients).where(eq(clients.tenantId, T));
  await db.delete(users).where(eq(users.tenantId, T));
  await db.delete(tenants).where(eq(tenants.id, T));
});
beforeEach(() => {
  orders.length = closed.length = reads.length = 0;
  pages.clear();
});

const monday = (weeks: number) => { const d = new Date(); return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000 + weeks * 7 * 86_400_000).toISOString().slice(0, 10); };
async function seed(playbook = 'enlazado_interno') {
  const [c] = await db.insert(clients).values({ tenantId: T, name: `C ${randomUUID()}` }).returning();
  const [p] = await db.insert(projects).values({ tenantId: T, clientId: c.id, clientName: c.name, name: 'P', service: 'seo', status: 'active', createdBy: U } as never).returning();
  const [web] = await db.insert(clientAssets).values({ tenantId: T, clientId: c.id, kind: 'web', value: W, isPrimary: true }).returning();
  await db.insert(projectAssets).values({ projectId: p.id, clientAssetId: web.id });
  await db.insert(seoProjectSettings).values({ tenantId: T, projectId: p.id, seoAssigneeId: JESUS } as never);
  const [cy] = await db.insert(seoCycles).values({ tenantId: T, projectId: p.id, seq: 1, name: 'T1', startsOn: monday(0), endsOn: monday(12), status: 'activo', approvalMode: 'automatico' } as never).returning();
  const [l] = await db.insert(seoCycleLines).values({ tenantId: T, projectId: p.id, cycleId: cy.id, playbook, technique: 'enlazado_interno' } as never).returning();
  const slot = async (n: number, week: number, targetUrl: string | null, o = {}) => (await db.insert(seoCycleSlots).values({ tenantId: T, projectId: p.id, cycleId: cy.id, lineId: l.id, n, dueWeek: monday(week), title: `Trabajo ${n}`, role: 'tecnico', estHours: '1', status: 'aprobado', targetUrl, ...o } as never).returning())[0];
  const page = async (path: string) => (await db.insert(seoContentPages).values({ tenantId: T, projectId: p.id, url: `${W}/${path}`, urlHash: createHash('sha1').update(`${p.id}${path}`).digest('hex'), title: path } as never).returning())[0];
  const link = async (from: string, to: string) => void (await db.insert(seoLinkSuggestions).values({ tenantId: T, projectId: p.id, fromPage: from, toPage: to, anchor: 'ver', kind: 'a_servicio', reason: 'x' } as never));
  return { P: p.id, C: c.id, cycle: cy.id, line: l.id, slot, page, link };
}
const slotOf = async (id: string) => (await db.select().from(seoCycleSlots).where(eq(seoCycleSlots.id, id)))[0];
const itemOf = async (id: string) => (await db.select().from(seoPlanItems).where(eq(seoPlanItems.id, id)))[0];
const taskOf = async (P: string, key: string) => (await db.select().from(seoTasks).where(and(eq(seoTasks.projectId, P), eq(seoTasks.dedupeKey, key))))[0];
const enlace = (to: string) => ({ body: html({ body: `<a href="${W}/${to}">ver</a> ${'texto '.repeat(80)}` }) });

describe('Encargos y adelantar', () => {
  it('el encargo va al responsable de Ajustes, en su lista y con la fecha de su semana; adelantar no cambia la semana', async () => {
    const s = await seed();
    const [o, d1, d2] = [await s.page('o'), await s.page('d1'), await s.page('d2')];
    await s.link(o.id, d1.id);
    await s.link(o.id, d2.id);
    const near = await s.slot(1, 1, d1.url);
    const far = await s.slot(2, 6, d2.url);
    await materialize(T, s.P, 'Enric');
    expect(orders).toHaveLength(1);
    const friday = new Date(Date.parse(`${near.dueWeek}T00:00:00Z`) + 4 * 86_400_000).toISOString().slice(0, 10);
    expect(orders[0]).toMatchObject({ assigneeId: 'cu-jesus', listId: 'lista-seo', dueDate: friday });
    expect((await upcomingWork(T, s.P))[0].items.map((i) => i.id)).toEqual([far.id]);
    // Si ClickUp falla se dice, no se confunde con «espera a otra tarea».
    const { createTask } = source;
    source.createTask = async () => ({ ok: false, ref: null as unknown as string, url: null, message: 'ClickUp no responde' });
    try { expect(await bringForward(T, s.P, [far.id], 'Jesus')).toMatchObject({ ready: 0, failed: 1, waiting: 0 }); } finally { source.createTask = createTask; }
    expect(await bringForward(T, s.P, [far.id], 'Jesus')).toMatchObject({ ready: 1, failed: 0, skipped: [] });
    const now = await slotOf(far.id);
    expect(now).toMatchObject({ status: 'encargado', dueWeek: far.dueWeek });
    // La tarea está ya en su lista.
    expect(await taskOf(s.P, `plan:${now.planItemId}`)).toMatchObject({ status: 'pendiente', assigneeId: JESUS });
    await expect(bringForward(T, s.P, [far.id], 'Jesus')).rejects.toThrow(/encargados/);
    expect(orders).toHaveLength(2);
  });
  describe('artículos de la estrategia', () => {
    const linea = async (s: Awaited<ReturnType<typeof seed>>, playbook: string) => (await db.insert(seoCycleLines).values({ tenantId: T, projectId: s.P, cycleId: s.cycle, playbook, technique: 'contenido_nuevo', sort: 5 }).returning())[0].id;
    const guion = async (s: Awaited<ReturnType<typeof seed>>, line: string, keyword: string, data: object = { newPage: true, paraArticulo: true, volume: 1900 }) => {
      const [b] = await db.insert(seoBriefs).values({ tenantId: T, projectId: s.P, keyword, status: 'borrador', data: data as never, createdBy: 'x', cycleLineId: line }).returning();
      const [x] = await db.insert(seoCycleSlots).values({ tenantId: T, projectId: s.P, cycleId: s.cycle, lineId: line, dueWeek: monday(6), n: 1 + Math.floor(Math.random() * 30000), title: `Sobre ${keyword}`, role: 'redactor', keyword, briefId: b.id, status: 'aprobado' }).returning();
      return { b: b.id, x: x.id };
    };
    const articulos = (P: string) => db.select().from(seoArticles).where(eq(seoArticles.projectId, P));
    const tareas = (P: string) => db.select().from(seoTasks).where(and(eq(seoTasks.projectId, P), eq(seoTasks.origin, 'articulo')));

    it('Brain lo escribe sin encargo aparte; la tarea sale al estar escrito y no se cierra si su apuesta se retira a medias', async () => {
      const s = await seed();
      const l = await linea(s, 'contenido_cadencia');
      const g = await guion(s, l, 'cocinas blancas');
      await briefReady(T, s.P, g.b);
      await briefReady(T, s.P, g.b);
      expect(orders).toHaveLength(0);
      expect(await slotOf(g.x)).toMatchObject({ status: 'encargado', interventionSource: 'seo.brief' });
      expect(await articulos(s.P)).toMatchObject([{ decision: 'aprobada', briefId: g.b, title: 'Sobre cocinas blancas', keyword: 'cocinas blancas', assigneeId: JESUS }]);
      // Se pidió el texto una sola vez.
      const [b] = await db.select().from(seoBriefs).where(eq(seoBriefs.id, g.b));
      expect((b.data as { articleStatus?: { state: string } }).articleStatus?.state).toBe('redactando');
      expect(await tareas(s.P)).toEqual([]);
      await db.update(seoBriefs).set({ data: { ...(b.data as object), article: { title: 'T', html: '<p>x</p>', words: 1, at: 'x' }, articleStatus: { state: 'hecho' } } as never }).where(eq(seoBriefs.id, g.b));
      // La pasada de artículos lo enlaza, lo controla y saca su tarea, sin esperar a la de tareas.
      await advanceArticles(T);
      expect(await tareas(s.P)).toHaveLength(1);
      await db.update(seoCycleLines).set({ status: 'cancelada', closeReason: 'Apuesta retirada' }).where(eq(seoCycleLines.id, l));
      await syncTasks(T, s.P);
      await syncTasks(T, s.P);
      expect(await tareas(s.P)).toMatchObject([{ status: 'pendiente', title: 'Revisa el artículo: Sobre cocinas blancas' }]);
    });
    it('si Brain no puede escribirlo, lo avisa; al pedirlo otra vez deja de avisar', async () => {
      const s = await seed();
      const g = await guion(s, await linea(s, 'contenido_cadencia'), 'cocinas grises');
      await briefReady(T, s.P, g.b);
      const [c] = await db.select().from(seoCycles).where(eq(seoCycles.id, s.cycle));
      const estado = (state: string, at = new Date()) => db.update(seoBriefs).set({ data: { paraArticulo: true, articleStatus: { state, at: at.toISOString() } } as never }).where(eq(seoBriefs.id, g.b));
      const avisos = async () => (await cycleAlerts(c)).map((a) => a.title).filter((t) => t.startsWith('Brain no pudo'));
      expect(await avisos()).toEqual([]);
      await estado('fallido');
      expect(await avisos()).toEqual(['Brain no pudo escribir: Sobre cocinas grises']);
      await estado('redactando');
      expect(await avisos()).toEqual([]);
      // Se cortó a medias (un reinicio): también avisa.
      await estado('redactando', new Date(Date.now() - 20 * 60_000));
      expect(await avisos()).toHaveLength(1);
    });
    it('un guion que falló salta su trabajo; al pedirlo otra vez vuelve, salvo que la apuesta ya no siga', async () => {
      const s = await seed();
      const l = await linea(s, 'contenido_cadencia');
      const g = await guion(s, l, 'maceteros exterior');
      const falla = () => db.update(seoBriefs).set({ status: 'fallido' }).where(eq(seoBriefs.id, g.b));
      await falla();
      await materialize(T, s.P, 'Enric', [g.x]);
      expect(await slotOf(g.x)).toMatchObject({ status: 'saltado', skipReason: 'No se pudo preparar el guion' });
      expect(await retryBrief(T, s.P, g.b)).toBe(true);
      expect(await slotOf(g.x)).toMatchObject({ status: 'aprobado', skipReason: null });
      await falla();
      await materialize(T, s.P, 'Enric', [g.x]);
      await db.update(seoCycleLines).set({ status: 'cancelada' }).where(eq(seoCycleLines.id, l));
      await retryBrief(T, s.P, g.b);
      expect((await slotOf(g.x)).status).toBe('saltado');
    });
    it('retirar el artículo salta su trabajo; lo que una persona descartó no vuelve; lo propuesto por el mapa se aprovecha', async () => {
      const s = await seed();
      const l = await linea(s, 'contenido_cadencia');
      const mapa = (keyword: string, o = {}) => db.insert(seoArticles).values({ tenantId: T, projectId: s.P, title: 'Del mapa', keyword, dedupeKey: keywordKey(keyword), why: 'x', ...o }).returning();
      await mapa('suelos de madera', { decision: 'descartada', decidedAt: new Date(), decidedBy: 'Jesus' });
      const [propuesto] = await mapa('papel pintado', { role: 'satelite' });
      const [no, si, va] = [await guion(s, l, 'suelos de madera'), await guion(s, l, 'papel pintado'), await guion(s, l, 'cocinas blancas')];
      await materialize(T, s.P, 'Enric', [no.x, si.x, va.x]);
      expect(await slotOf(no.x)).toMatchObject({ status: 'saltado', skipReason: expect.stringContaining('descartó') });
      const all = await articulos(s.P);
      expect(all).toHaveLength(3);
      expect(all.find((a) => a.id === propuesto.id)).toMatchObject({ decision: 'aprobada', briefId: si.b });
      await withdrawArticle(T, all.find((a) => a.briefId === va.b)!.id, 'Jesus');
      expect(await slotOf(va.x)).toMatchObject({ status: 'saltado', skipReason: 'Se retiró el artículo' });
      expect(orders).toHaveLength(0);
    });
    it('siguen yendo como encargo las páginas de servicio, los guiones de antes y lo que Google resuelve con una tienda', async () => {
      const s = await seed();
      const [serv, cad] = [await linea(s, 'paginas_servicio'), await linea(s, 'contenido_cadencia')];
      const g = [await guion(s, serv, 'reformas de cocina', { newPage: true }), await guion(s, cad, 'guion antiguo', { newPage: true }), await guion(s, cad, 'comprar papel pintado', { newPage: true, paraArticulo: true, pageType: 'categoria' })];
      await materialize(T, s.P, 'Enric', g.map((x) => x.x));
      expect(orders).toHaveLength(3);
      expect(await articulos(s.P)).toEqual([]);
    });
    it('solo la estrategia marca para Brain los artículos nuevos', async () => {
      const s = await seed();
      const [serv, cad] = [await linea(s, 'paginas_servicio'), await linea(s, 'contenido_cadencia')];
      const mk = async (lineId: string, keyword: string, n: number) => (await db.insert(seoCycleSlots).values({ tenantId: T, projectId: s.P, cycleId: s.cycle, lineId, dueWeek: monday(1), n, title: keyword, role: 'redactor', keyword, status: 'aprobado' }).returning())[0].id;
      await materialize(T, s.P, 'Enric', [await mk(serv, 'reformas integrales', 1), await mk(cad, 'ideas de cocina', 2)]);
      const data = new Map((await db.select().from(seoBriefs).where(eq(seoBriefs.projectId, s.P))).map((b) => [b.keyword, b.data]));
      expect(data.get('ideas de cocina')).toMatchObject({ paraArticulo: true, newPage: true });
      expect(data.get('reformas integrales')).not.toHaveProperty('paraArticulo');
    });
  });
  it('en cuanto el guion está listo, el artículo se encarga; repetirlo no lo duplica', async () => {
    const s = await seed();
    const at = { tenantId: T, projectId: s.P };
    const [line] = await db.insert(seoCycleLines).values({ ...at, cycleId: s.cycle, playbook: 'contenido_cadencia', technique: 'contenido_nuevo', sort: 5 }).returning();
    const [b] = await db.insert(seoBriefs).values({ ...at, keyword: 'cocinas blancas', status: 'borrador', data: { newPage: true } as never, createdBy: 'x', cycleLineId: line.id }).returning();
    const [x] = await db.insert(seoCycleSlots).values({ ...at, cycleId: s.cycle, lineId: line.id, dueWeek: monday(42), n: 1, title: 'Cocinas blancas', role: 'redactor', keyword: 'cocinas blancas', briefId: b.id, status: 'aprobado' }).returning();
    const n = orders.length;
    await briefReady(randomUUID(), s.P, b.id);
    expect(orders).toHaveLength(n);
    await briefReady(T, s.P, b.id);
    await briefReady(T, s.P, b.id);
    expect(orders).toHaveLength(n + 1);
    expect(await slotOf(x.id)).toMatchObject({ status: 'encargado' });
  });
  it('encargada aparte una tanda, la estrategia sigue con lo que queda; sin nada vivo, o si alguien la descartó, lo salta', async () => {
    const s = await seed();
    const l = (await db.insert(seoCycleLines).values({ tenantId: T, projectId: s.P, cycleId: s.cycle, playbook: 'cimientos', technique: 'otra', sort: 6 }).returning())[0].id;
    const ficha = async (n: number, status: string) => (await db.insert(seoPlanItems).values({ tenantId: T, projectId: s.P, planKey: `meta_reescrita#${n}`, technique: 'meta_reescrita', title: `Tanda ${n}`, description: 'x', estHours: '1', status }).returning())[0].id;
    const hueco = async (item: string) => (await db.insert(seoCycleSlots).values({ tenantId: T, projectId: s.P, cycleId: s.cycle, lineId: l, dueWeek: monday(6), n: 1 + Math.floor(Math.random() * 30000), title: 'De la estrategia', role: 'tecnico', topicKey: `plan:${item}`, planItemId: item, status: 'aprobado' }).returning())[0].id;
    const aparte = await ficha(1, 'aprobada');
    const queda = await ficha(2, 'pendiente');
    const [a, b] = [await hueco(aparte), await hueco(aparte)];
    expect(await bringForward(T, s.P, [a], 'Jesus')).toMatchObject({ ready: 1, skipped: [] });
    expect(await slotOf(a)).toMatchObject({ status: 'encargado', planItemId: queda, title: 'Tanda 2' });
    expect(await itemOf(queda)).toMatchObject({ status: 'aprobada', cycleId: s.cycle });
    expect(await bringForward(T, s.P, [b], 'Jesus')).toMatchObject({ ready: 0, skipped: [expect.stringContaining('Ya no hace falta')] });
    const no = await hueco(await ficha(3, 'descartada'));
    const viva = await ficha(4, 'pendiente');
    expect(await bringForward(T, s.P, [no], 'Jesus')).toMatchObject({ ready: 0 });
    // Ni se quita a otro trabajo de la estrategia la que ya es suya.
    await hueco(viva);
    const otro = await hueco(aparte);
    expect(await bringForward(T, s.P, [otro], 'Jesus')).toMatchObject({ ready: 0 });
    expect((await itemOf(viva)).status).toBe('pendiente');
  });
  it('en prórroga o de otra cuenta no se adelanta', async () => {
    const s = await seed();
    const x = await s.slot(1, 6, `${W}/x`);
    expect(await upcomingWork(randomUUID(), s.P)).toEqual([]);
    await db.update(seoCycles).set({ extendedUntil: monday(14) }).where(eq(seoCycles.id, s.cycle));
    await expect(bringForward(T, s.P, [x.id], 'J')).rejects.toThrow();
  });
  it('un contenido adelantado se encarga en cuanto su guion está listo, sin esperar a su semana', async () => {
    const s = await seed('contenido_cadencia');
    const [b] = await db.insert(seoBriefs).values({ tenantId: T, projectId: s.P, keyword: 'guía', status: 'listo', data: {}, cycleLineId: s.line } as never).returning();
    const x = await s.slot(1, 8, null, { keyword: 'guía', briefId: b.id });
    await materialize(T, s.P);
    expect((await slotOf(x.id)).status).toBe('encargado');
    expect(orders[0]).toMatchObject({ assigneeId: 'cu-jesus' });
  });
  it('no encarga enlaces con una tarea suelta por comprobar, y si nadie la empezó la cierra a su favor', async () => {
    const s = await seed();
    const [o, d1, d2] = [await s.page('o'), await s.page('d1'), await s.page('d2')];
    await s.link(o.id, d1.id);
    await s.link(o.id, d2.id);
    await syncTasks(T, s.P);
    const hecha = await taskOf(s.P, `enlaces:${d1.url}`);
    await answerTask(T, hecha.id, { kind: 'hecha', completar: true }, by);
    const [a, b] = [await s.slot(1, 0, d1.url), await s.slot(2, 0, d2.url)];
    await materialize(T, s.P);
    expect([(await slotOf(a.id)).status, (await slotOf(b.id)).status]).toEqual(['aprobado', 'encargado']);
    await syncTasks(T, s.P);
    await syncTasks(T, s.P);
    expect(await taskOf(s.P, `enlaces:${d2.url}`)).toMatchObject({ status: 'cerrada', returns: 0 });
    // Comprobada: los enlaces están y el hueco ya no pide nada.
    pages.set(o.url, enlace('d1'));
    expect((await checkTask(T, hecha.id, fetcher))?.estado).toBe('bien');
    await materialize(T, s.P);
    expect(await slotOf(a.id)).toMatchObject({ status: 'saltado' });
    expect(orders).toHaveLength(1);
  });
  it('cambiar el responsable en Ajustes mueve lo que nadie repartió a mano', async () => {
    const s = await seed();
    const [o, d] = [await s.page('o'), await s.page('d')];
    await s.link(o.id, d.id);
    await syncTasks(T, s.P);
    const MAYI = randomUUID();
    h.people.push({ profileId: MAYI, name: 'Mayi', userId: null, clickupUserId: 'cu-mayi' });
    expect(await saveProjectSettings(T, s.P, { seoAssigneeId: MAYI, articlesAssigneeId: null, imageProvider: 'ninguno', imageBudgetUsd: 0, autoDraft: false }, 'Enric')).toEqual({ ok: true, moved: 1 });
    expect((await taskOf(s.P, `enlaces:${d.url}`)).assigneeId).toBe(MAYI);
  });
});

describe('Comprobar al momento', () => {
  async function pedido() {
    const s = await seed();
    const [a, b, d] = [await s.page('a'), await s.page('b'), await s.page('d')];
    await s.link(a.id, d.id);
    await s.link(b.id, d.id);
    const x = await s.slot(1, 0, d.url);
    await materialize(T, s.P);
    await syncTasks(T, s.P);
    const item = (await slotOf(x.id)).planItemId!;
    const task = await taskOf(s.P, `plan:${item}`);
    return { ...s, slotId: x.id, item, task, a, b };
  }
  it('falta uno: vuelve a su lista con lo que falta; al arreglarlo queda bien y se cierra todo', async () => {
    const s = await pedido();
    pages.set(s.a.url, enlace('d'));
    pages.set(s.b.url, { body: html() });
    await answerTask(T, s.task.id, { kind: 'hecha', completar: true, minutes: 12 }, by);
    // El encargo se cerró en ClickUp mientras tanto: aun así manda lo que se ve en la web.
    await db.update(seoPlanItems).set({ status: 'hecha' }).where(eq(seoPlanItems.id, s.item));
    await db.update(interventions).set({ status: 'hecha', doneAt: new Date() }).where(eq(interventions.sourceRef, s.item));
    await db.update(seoCycleSlots).set({ status: 'hecho' }).where(eq(seoCycleSlots.id, s.slotId));
    expect(await checkTask(T, s.task.id, fetcher)).toMatchObject({ estado: 'falta', faltan: [expect.stringContaining('En /b, con el texto')] });
    // Antes de decir que falta, se lee otra vez sin caché.
    expect(reads.filter((u) => u.includes('?v=')).length).toBe(2);
    for (let i = 0; i < 2; i++) await syncTasks(T, s.P);
    await materialize(T, s.P);
    expect((await taskOf(s.P, `plan:${s.item}`))).toMatchObject({ status: 'pendiente', returns: 0, actualMinutes: 12 });
    expect((await itemOf(s.item)).status).toBe('aprobada');
    expect((await slotOf(s.slotId)).status).toBe('encargado');
    expect((await db.select().from(interventions).where(eq(interventions.sourceRef, s.item)))[0]).toMatchObject({ status: 'prevista', requestRef: null });
    const [v] = (await listTasks(T, { projectId: s.P })).filter((t) => t.id === s.task.id);
    expect(v.check).toMatchObject({ kind: 'falta' });
    expect(closed).toEqual([]);

    pages.set(s.b.url, enlace('d'));
    await answerTask(T, s.task.id, { kind: 'hecha', completar: true }, by);
    expect((await listTasks(T, { projectId: s.P })).find((t) => t.id === s.task.id)?.check).toBeNull();
    const r = await Promise.all([checkTask(T, s.task.id, fetcher), checkTask(T, s.task.id, fetcher)]);
    expect(r.filter((x) => x?.estado === 'bien')).toHaveLength(1);
    expect([(await itemOf(s.item)).status, (await slotOf(s.slotId)).status]).toEqual(['hecha', 'hecho']);
    expect((await db.select().from(interventions).where(eq(interventions.sourceRef, s.item)))[0].status).toBe('hecha');
    expect(closed).toHaveLength(1);
    expect(orders).toHaveLength(1);
    const fin = (await listTasks(T, { projectId: s.P })).find((t) => t.id === s.task.id)!;
    expect(fin).toMatchObject({ status: 'verificada', check: { kind: 'verificada' }, end: { kind: 'hecha', byName: 'Jesus' } });
  });
  it('reabrir una comprobada la deja de verdad por hacer', async () => {
    const s = await pedido();
    pages.set(s.a.url, enlace('d'));
    pages.set(s.b.url, enlace('d'));
    await answerTask(T, s.task.id, { kind: 'hecha', completar: true }, by);
    await checkTask(T, s.task.id, fetcher);
    await answerTask(T, s.task.id, { kind: 'reabrir' }, by);
    await syncTasks(T, s.P);
    expect((await taskOf(s.P, `plan:${s.item}`)).status).toBe('pendiente');
    expect((await itemOf(s.item)).status).toBe('aprobada');
  });
  it('si la web no responde lo intenta tres veces y no suspende; darla por buena pide motivo y queda a nombre de quien lo dice', async () => {
    const s = await pedido();
    pages.set(s.a.url, { status: 503 });
    pages.set(s.b.url, { status: 503 });
    expect((await acceptTask(T, s.task.id, 'Porque sí', by)).ok).toBe(false); // sin comprobar antes, no
    await answerTask(T, s.task.id, { kind: 'hecha', completar: true }, by);
    for (let i = 0; i < 3; i++) {
      expect(await enqueueMissingChecks(T, s.P)).toBe(1);
      expect((await checkTask(T, s.task.id, fetcher))?.estado).toBe('sin_leer');
    }
    expect(await enqueueMissingChecks(T, s.P)).toBe(0);
    expect((await taskOf(s.P, `plan:${s.item}`)).status).toBe('hecha');
    expect(await acceptTask(T, s.task.id, ' ', by)).toMatchObject({ ok: false });
    expect(await acceptTask(randomUUID(), s.task.id, 'Está bien', by)).toMatchObject({ ok: false });
    expect(await acceptTask(T, s.task.id, 'Los he visto yo', by)).toMatchObject({ ok: true });
    expect((await slotOf(s.slotId)).status).toBe('hecho');
    expect((await db.select().from(seoLinkSuggestions).where(eq(seoLinkSuggestions.projectId, s.P))).map((l) => l.status)).toEqual(['descartado', 'descartado']);
    expect((await listTasks(T, { projectId: s.P })).find((t) => t.id === s.task.id)?.end).toMatchObject({ kind: 'dada_por_buena', byName: 'Jesus' });
    expect((await db.select().from(seoTaskEvents).where(and(eq(seoTaskEvents.taskId, s.task.id), eq(seoTaskEvents.kind, 'dada_por_buena'))))[0]).toMatchObject({ note: 'Los he visto yo', userId: U });
  });
  it('lo que Brain no ve cierra su encargo; si se reabre, ese encargo cerrado no la da otra vez por hecha', async () => {
    const s = await pedido();
    await db.update(seoPlanItems).set({ description: 'Un botón', findingIds: [] }).where(eq(seoPlanItems.id, s.item));
    await answerTask(T, s.task.id, { kind: 'hecha', completar: true }, by);
    expect((await checkTask(T, s.task.id, fetcher))?.estado).toBe('sin_ver');
    expect(closed).toHaveLength(1);
    await answerTask(T, s.task.id, { kind: 'reabrir' }, by);
    expect((await db.select().from(interventions).where(eq(interventions.sourceRef, s.item)))[0]).toMatchObject({ status: 'prevista', requestRef: null });
    // Marcada hace días: se comprueba, pero su encargo no se cierra solo.
    closed.length = 0;
    await answerTask(T, s.task.id, { kind: 'hecha', completar: true }, by);
    // Recién marcada otra vez, sin encargo que la feche: se empieza a medir igualmente.
    expect((await checkTask(T, s.task.id, fetcher))?.estado).toBe('sin_ver');
    expect((await db.select().from(interventions).where(eq(interventions.sourceRef, s.item)))[0]).toMatchObject({ status: 'hecha' });
    closed.length = 0;
    await db.update(seoTasks).set({ doneAt: new Date(Date.now() - 72 * 3_600_000) }).where(eq(seoTasks.id, s.task.id));
    expect((await checkTask(T, s.task.id, fetcher))?.estado).toBe('sin_ver');
    expect(closed).toEqual([]);
  });
  it('si el encargo no llegó a cerrarse, al reabrir se conserva y el trabajo deja de contar como hecho', async () => {
    const s = await pedido();
    await db.update(seoPlanItems).set({ description: 'Un botón', findingIds: [] }).where(eq(seoPlanItems.id, s.item));
    const iv = async () => (await db.select().from(interventions).where(eq(interventions.sourceRef, s.item)))[0];
    const ref = (await iv()).requestRef;
    const { closeTask } = source;
    source.closeTask = async () => false;
    try {
      await answerTask(T, s.task.id, { kind: 'hecha', completar: true }, by);
      expect((await checkTask(T, s.task.id, fetcher))?.estado).toBe('sin_ver');
      expect((await iv()).status).toBe('hecha');
      await answerTask(T, s.task.id, { kind: 'reabrir' }, by);
    } finally {
      source.closeTask = closeTask;
    }
    expect(ref).toBeTruthy();
    expect(await iv()).toMatchObject({ status: 'prevista', doneAt: null, requestRef: ref });
  });
  it('la tarea de enlaces enseña los enlaces concretos, no la receta', async () => {
    const s = await pedido();
    expect(s.task.steps).toEqual(expect.arrayContaining(['En /a, enlaza hacia /d con el texto «ver»', 'En /b, enlaza hacia /d con el texto «ver»']));
  });
  it('reforzar compara con el rastreo anterior al encargo y no sale de la web del cliente', async () => {
    const s = await seed();
    const url = `${W}/pagina`;
    const e = extractPage(html(), url);
    const [run] = await db.insert(crawlRuns).values({ tenantId: T, projectId: s.P, rootUrl: W, status: 'hecho', startedAt: new Date(Date.now() - 9e7), finishedAt: new Date(Date.now() - 8e7) }).returning();
    await db.insert(crawlPages).values({ runId: run.id, url, urlHash: 'x', statusCode: 200, title: e.title, h1: e.h1, wordCount: e.wordCount, contentHash: e.contentHash, simhash: e.simhash });
    const mk = async (urls: string[], findingIds: string[] = [], technique = 'optimizar_al_alcance') => {
      const [it] = await db.insert(seoPlanItems).values({ tenantId: T, projectId: s.P, planKey: randomUUID(), title: 'Refuerza', description: 'Búsqueda: «una página»', technique, estHours: '1', status: 'aprobada', decidedAt: new Date(), urls, findingIds } as never).returning();
      await syncTasks(T, s.P);
      const t = await taskOf(s.P, `plan:${it.id}`);
      await answerTask(T, t.id, { kind: 'hecha', completar: true }, by);
      return checkTask(T, t.id, fetcher);
    };
    pages.set(url, { body: html() });
    expect(await mk([url])).toMatchObject({ estado: 'falta', faltan: [expect.stringContaining('ningún cambio')] });
    pages.set(url, { body: html({ title: 'Una página mejor' }) });
    expect((await mk([url]))?.estado).toBe('bien');
    reads.length = 0;
    expect((await mk(['https://otra.example.net/x']))?.estado).toBe('sin_leer');
    expect(reads).toEqual([]);
    const [f] = await db.insert(findings).values({ tenantId: T, projectId: s.P, kind: 'seo.h1_missing', severity: 'aviso', source: 'seo.salud', dedupeKey: randomUUID(), url } as never).returning();
    pages.set(url, { body: html({ h1: '' }) });
    expect(await mk([url], [f.id], 'h1')).toMatchObject({ estado: 'falta' });
    pages.set(url, { body: html() });
    expect((await mk([url], [f.id], 'h1'))?.estado).toBe('bien');
  });
  it('unir dos páginas resuelve el solape', async () => {
    const s = await seed();
    const [a, b] = [await s.page('a'), await s.page('b')].sort((x, y) => x.id.localeCompare(y.id));
    const [o] = await db.insert(seoContentOverlaps).values({ tenantId: T, projectId: s.P, pageA: a.id, pageB: b.id, score: 80, suggestion: 'unir', decision: 'unir', status: 'decidido', signals: {} } as never).returning();
    await syncTasks(T, s.P);
    const t = await taskOf(s.P, `solape:${o.id}:unir`);
    pages.set(a.url, { status: 301, location: b.url });
    pages.set(b.url, { body: html() });
    await answerTask(T, t.id, { kind: 'hecha', completar: true }, by);
    expect((await checkTask(T, t.id, fetcher))?.estado).toBe('bien');
    expect((await db.select().from(seoContentOverlaps).where(eq(seoContentOverlaps.id, o.id)))[0].status).toBe('resuelto');
    await syncTasks(T, s.P);
    expect(await taskOf(s.P, `solape:${o.id}:unir`)).toMatchObject({ status: 'verificada', returns: 0 });
  });
});
