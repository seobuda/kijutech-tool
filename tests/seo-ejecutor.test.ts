import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, projectAssets, clients, findings, projects, seoContentOverlaps, seoContentPages, seoPlanItems, seoTaskEvents, seoTasks, tenants, users, type SeoTask } from '@/lib/db/schema';
import { emitExecution, registerExecutionProvider, type ExecEvent, type ExecRequest } from '@/lib/core/executions';
import { TECHNIQUES } from '@/lib/core/techniques';
import { EJECUTOR, EJECUTOR_ORIGEN, ejecutorDe } from '@/lib/seo/tareas/ejecutor';
import { ejecucionDe, pedirABrain, registerSeoEjecuciones, brainEspera } from '@/lib/seo/tareas/ejecucion';
import { projectReadiness } from '@/lib/seo/alta/alta';
import { overlapTask } from '@/lib/seo/tareas/rules';
import { answerTask, startedIds } from '@/lib/seo/tareas/tareas';

const SLUG = 'seoejec-test';
let tenantId: string;
let projectId: string;
let by: { userId: number; name: string };
let pedido: ExecRequest | null = null;
let real: string | null = 'por_revisar';
let disponible: { ok: true; siteId: string; antes: boolean } | { ok: false; reason: 'sin_conectar'; message: string; href: string } = { ok: true, siteId: 's', antes: false };
let cuenta = { hechos: 2, omitidos: 0 };
const RUN = '11111111-1111-4111-8111-111111111111';
const A = 'https://ejemplo.test/a/';
const B = 'https://ejemplo.test/b/';
const limpiar = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (t) await db.delete(projects).where(eq(projects.tenantId, t.id));
  await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`));
  await db.delete(tenants).where(eq(tenants.slug, SLUG));
};

beforeAll(async () => {
  await limpiar();
  tenantId = (await db.insert(tenants).values({ name: 'Ejecutor (prueba)', slug: SLUG }).returning())[0].id;
  const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId }).returning();
  by = { userId: u.id, name: 'Prueba' };
  const [c] = await db.insert(clients).values({ tenantId, name: 'Cliente' }).returning();
  projectId = (await db.insert(projects).values({ tenantId, name: 'Proyecto', clientId: c.id, createdBy: u.id }).returning())[0].id;
  registerSeoEjecuciones();
  registerExecutionProvider('web', {
    availability: async () => disponible,
    request: async (_t, r) => { pedido = r; return { ok: true, id: RUN }; },
    summary: async (_t, id) => real && ({ id, state: real, recipe: 'meta', title: 'x', counts: { total: 2, dudosos: 0, fallidos: 0, ...cuenta }, error: null, updatedAt: '' })
  } as Parameters<typeof registerExecutionProvider>[1]);
});
afterAll(limpiar);
beforeEach(async () => { pedido = null; cuenta = { hechos: 2, omitidos: 0 }; real = 'por_revisar'; disponible = { ok: true, siteId: 's', antes: false }; await db.delete(seoTasks).where(eq(seoTasks.tenantId, tenantId)); });

async function tarea(technique = 'titulo_reescrito', marks: SeoTask['marks'] = {}): Promise<SeoTask> {
  const [item] = await db.insert(seoPlanItems).values({ tenantId, projectId, planKey: `k${Math.random()}`, estHours: '1', technique, title: 'Reescribir títulos', description: `Cambiar el título de ${A} y ${B}.`, urls: [A, B], status: 'aprobada' } as unknown as typeof seoPlanItems.$inferInsert).returning();
  const punto = (u: string) => ({ key: u.replace('https://', '').replace(/\/$/, ''), url: u, label: u });
  const [t] = await db.insert(seoTasks).values({ tenantId, projectId, dedupeKey: `plan:${item.id}`, origin: 'plan', originRef: item.id, title: 'Títulos', why: '', gain: '', doneWhen: '', points: [punto(A), punto(B)], marks } as unknown as typeof seoTasks.$inferInsert).returning();
  return t;
}
const lee = async (id: string) => (await db.select().from(seoTasks).where(eq(seoTasks.id, id)))[0];
const evento = (t: SeoTask, state: ExecEvent['state'], x: Partial<ExecEvent> = {}): ExecEvent => ({ tenantId, id: RUN, origin: { kind: 'seo_task', ref: t.id }, state, urls: [], pendientes: [], counts: { total: 2, hechos: 2, dudosos: 0, omitidos: 0, fallidos: 0 }, by, note: null, ...x });

describe('quién hace cada trabajo', () => {
  it('ninguna técnica se queda sin decidir y «persona» lleva su motivo', () => {
    expect(TECHNIQUES.filter((t) => t.domain !== 'ads').map((t) => t.key).filter((k) => !Object.hasOwn(EJECUTOR, k))).toEqual([]);
    for (const e of [...Object.values(EJECUTOR), ...Object.values(EJECUTOR_ORIGEN)]) if (e.quien === 'persona') expect(e.motivo.length).toBeGreaterThan(15);
    expect(ejecutorDe('plan', 'inventada')).toEqual(EJECUTOR.otra);
    expect(ejecutorDe('plan', 'web_cambio', '', 'Medir los contactos de la web')).toEqual({ quien: 'brain', receta: 'medir_contactos' });
    expect(ejecutorDe('plan', 'web_cambio', '', 'Cambiar el menú')).toEqual(EJECUTOR.web_cambio);
  });
});

describe('«Que lo haga Brain»', () => {
  it('manda solo lo que nadie ha hecho ya', async () => {
    const t = await tarea();
    const [uno] = t.points;
    await db.update(seoTasks).set({ marks: { [uno.key]: { by: 'Jesús', at: '2026-12-30' } } }).where(eq(seoTasks.id, t.id));
    expect(await ejecucionDe(tenantId, t.id, 'titulo_reescrito')).toMatchObject({ tipo: 'brain', paginas: 1, antes: false });
    expect(await pedirABrain(tenantId, t.id, by)).toMatchObject({ ok: true, id: RUN });
    expect(pedido).toMatchObject({ recipe: 'meta', projectId, input: { pages: [{ url: B, titulo: true, descripcion: false }] } });
  });
  it('lo que sale del repaso de la web tampoco vuelve a pedir lo ya marcado', async () => {
    const [{ clientId }] = await db.select({ clientId: projects.clientId }).from(projects).where(eq(projects.id, projectId));
    const [web] = await db.insert(clientAssets).values({ tenantId, clientId: clientId!, kind: 'web', label: 'Web', value: 'https://ejemplo.test/' } as typeof clientAssets.$inferInsert).returning();
    await db.insert(projectAssets).values({ projectId, clientAssetId: web.id } as typeof projectAssets.$inferInsert);
    const t = await tarea('producto_descrito');
    const f = await db.insert(findings).values([A, B].map((url) => ({ tenantId, projectId, kind: 'web.producto_sin_texto', severity: 'aviso', dedupeKey: `p:${url}`, url, source: 'prueba' }) as typeof findings.$inferInsert)).returning();
    await db.update(seoPlanItems).set({ findingIds: f.map((x) => x.id) }).where(eq(seoPlanItems.id, t.originRef!));
    await db.update(seoTasks).set({ marks: { [t.points[0].key]: { by: 'Jesús', at: '2027-01-02' } } }).where(eq(seoTasks.id, t.id));
    expect(await pedirABrain(tenantId, t.id, by)).toMatchObject({ ok: true });
    expect(pedido).toMatchObject({ recipe: 'ficha_producto', input: { pages: [{ url: B }] } });
    expect((pedido!.input.pages as unknown[]).length).toBe(1);
    await db.delete(findings).where(eq(findings.projectId, projectId));
    await db.delete(projectAssets).where(eq(projectAssets.projectId, projectId));
    await db.delete(clientAssets).where(eq(clientAssets.id, web.id));
  });
  it('dos páginas que alguien decidió unir las prepara Brain; separarlas, no', async () => {
    const ps = await db.insert(seoContentPages).values([A, B].map((url) => ({ tenantId, projectId, url, urlHash: url }))).returning();
    const [a, b] = ps.map((p) => p.id).sort();
    const [o] = await db.insert(seoContentOverlaps).values({ tenantId, projectId, pageA: a, pageB: b, score: 90, suggestion: 'unir', status: 'decidido', decision: 'unir' }).returning();
    const crea = async (d: 'unir' | 'diferenciar') => (await db.insert(seoTasks).values({ tenantId, projectId, ...overlapTask({ id: o.id, urlA: A, urlB: B, score: 90, suggestion: 'unir', decision: d, queries: [], sharedImpressions: 0 }, projectId)! } as typeof seoTasks.$inferInsert).returning())[0];
    const t = await crea('unir');
    expect(await pedirABrain(tenantId, t.id, by)).toMatchObject({ ok: true });
    expect(pedido).toMatchObject({ recipe: 'unir', input: { grupos: [{ paginas: [{ url: A }, { url: B }] }] } });
    expect(await ejecucionDe(tenantId, (await crea('diferenciar')).id, null)).toMatchObject({ tipo: 'persona' });
  });
  it('si Brain ya entra en la web, el acceso está hecho sin que nadie lo apunte', async () => {
    const acceso = async () => (await projectReadiness(tenantId, projectId))!.items.find((i) => i.key === 'acceso')!.ok;
    const antes = disponible;
    disponible = { ok: true, siteId: 's', antes: false };
    expect(await acceso()).toBe(true);
    disponible = { ok: false, reason: 'sin_conectar', message: 'Conecta la web', href: '/x' };
    expect(await acceso()).toBe(false);
    disponible = antes;
  });
  it('sin web conectada dice qué falta y la tarea se puede hacer a mano', async () => {
    disponible = { ok: false, reason: 'sin_conectar', message: 'Conecta la web', href: '/x' };
    const t = await tarea();
    expect(await ejecucionDe(tenantId, t.id, 'titulo_reescrito')).toMatchObject({ tipo: 'no', motivo: 'Conecta la web', href: '/x' });
    expect(await ejecucionDe(tenantId, (await tarea('velocidad')).id, 'velocidad')).toMatchObject({ tipo: 'persona' });
  });
  it('mientras Brain trabaja no se cierra a mano ni se retira; al darlo por bueno queda hecha', async () => {
    const t = await tarea();
    await emitExecution(evento(t, 'aplicando'));
    expect((await pedirABrain(tenantId, t.id, by)).ok).toBe(false);
    expect(await answerTask(tenantId, t.id, { kind: 'hecha', completar: true }, by)).toMatchObject({ ok: false });
    expect((await startedIds(db, [await lee(t.id)])).has(t.id)).toBe(true);
    await emitExecution(evento(t, 'por_revisar', { by: null }));
    expect(await brainEspera(tenantId, { projectId })).toMatchObject([{ id: t.id, ref: RUN, estado: 'por_revisar', cliente: 'Cliente' }]);
    await emitExecution(evento(t, 'aceptada', { urls: [A, B] }));
    const fin = await lee(t.id);
    expect(fin.status).toBe('hecha');
    expect(Object.keys(fin.marks)).toHaveLength(2);
    expect((await db.select({ k: seoTaskEvents.kind }).from(seoTaskEvents).where(and(eq(seoTaskEvents.taskId, t.id)))).map((x) => x.k)).toEqual(expect.arrayContaining(['brain_encargada', 'brain_por_revisar', 'brain_aceptada', 'hecha']));
  });
  it('medir los contactos no se cierra con lo de Brain: falta marcarlos en Analytics', async () => {
    const t = await tarea('web_cambio');
    await db.update(seoTasks).set({ title: 'Medir los contactos de la web', points: [] }).where(eq(seoTasks.id, t.id));
    await emitExecution(evento(t, 'aceptada', { urls: ['https://ejemplo.test/'] }));
    expect((await lee(t.id)).status).toBe('pendiente');
  });
  it('una página nueva que se quedó a mano por falta de un dato se puede volver a pedir; una ya creada, no', async () => {
    const t = await tarea('paginas_traducidas');
    const [f] = await db.insert(findings).values({ tenantId, projectId, kind: 'web.sin_traducir', severity: 'aviso', dedupeKey: 'tr', url: A, evidence: { faltan: ['ca'] }, source: 'prueba' } as typeof findings.$inferInsert).returning();
    await db.update(seoPlanItems).set({ findingIds: [f.id] }).where(eq(seoPlanItems.id, t.originRef!));
    await db.update(seoTasks).set({ execRef: RUN, execState: 'aceptada' }).where(eq(seoTasks.id, t.id));
    real = 'aceptada';
    for (const [c, dice] of [[{ hechos: 2, omitidos: 0 }, 'borrador ya está hecho'], [{ hechos: 0, omitidos: 1 }, 'no ha creado nada']] as const) {
      cuenta = c;
      expect(await pedirABrain(tenantId, t.id, by)).toMatchObject({ ok: false, error: expect.stringContaining(dice) });
    }
    cuenta = { hechos: 0, omitidos: 0 };
    expect(await pedirABrain(tenantId, t.id, by)).toMatchObject({ ok: true });
    await db.delete(findings).where(eq(findings.id, f.id));
  });
  it('si queda algo a mano, la tarea sigue abierta con lo demás marcado', async () => {
    const t = await tarea();
    await emitExecution(evento(t, 'aceptada', { urls: [A], pendientes: [B] }));
    const fin = await lee(t.id);
    expect(fin.status).toBe('pendiente');
    expect(Object.keys(fin.marks)).toHaveLength(1);
  });
  it('lo que Brain ve bien así y una persona acepta queda marcado, y su aviso no se vuelve a pedir; al deshacer, vuelve', async () => {
    const t = await tarea('canonical_corregido');
    const f = await db.insert(findings).values([A, B].map((url) => ({ tenantId, projectId, kind: 'seo.canonical_other', severity: 'aviso', dedupeKey: url, url, source: 'prueba' }) as typeof findings.$inferInsert)).returning();
    await db.update(seoPlanItems).set({ findingIds: f.map((x) => x.id) }).where(eq(seoPlanItems.id, t.originRef!));
    const avisos = async () => (await db.select().from(findings).where(eq(findings.projectId, projectId))).sort((x, y) => x.url!.localeCompare(y.url!)).map((x) => [x.status, x.dismissReason]);
    const bien = [{ url: B, motivo: 'Es una copia.' }];
    await emitExecution(evento(t, 'aceptada', { urls: [A], bien }));
    const fin = await lee(t.id);
    expect(fin.status).toBe('hecha');
    expect(Object.keys(fin.marks)).toHaveLength(2);
    expect(await avisos()).toEqual([['abierto', null], ['aceptado', 'Es una copia.']]);
    await emitExecution(evento(t, 'deshecha', { by: null, bien }));
    expect(await avisos()).toEqual([['abierto', null], ['abierto', null]]);
    await db.delete(findings).where(eq(findings.projectId, projectId));
  });
  it('si el trabajo se borró o se perdió un aviso, la tarea no se queda bloqueada', async () => {
    const t = await tarea();
    await emitExecution(evento(t, 'aplicando'));
    expect(await answerTask(tenantId, t.id, { kind: 'no_problema', note: 'no hace falta' }, by)).toMatchObject({ ok: false });
    real = null;
    expect(await answerTask(tenantId, t.id, { kind: 'hecha', completar: true }, by)).toMatchObject({ ok: true });
    expect((await lee(t.id)).execState).toBeNull();
  });
  it('deshacer quita solo las marcas de Brain y reabre la tarea', async () => {
    const t = await tarea();
    await emitExecution(evento(t, 'aceptada', { urls: [A, B] }));
    // Así llega de verdad: lo termina el motor, sin una persona delante.
    await emitExecution(evento(t, 'deshecha', { by: null }));
    const fin = await lee(t.id);
    expect(fin.status).toBe('pendiente');
    expect(fin.marks).toEqual({});
  });
});
