// SEO · checklist, comentarios e historial de tareas (29 dic 2026; docs/tareas/ESPECIFICACION-TAREAS.md, criterios 1 a 8).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, projectAssets, projects, seoContentPages, seoLinkSuggestions, seoTasks, tenants, users } from '@/lib/db/schema';
import type { Fetcher } from '@/lib/core/crawler';
import { checkTask } from '@/lib/seo/tareas/comprobar';
import { avanceDe, claveUrl, linkPoints, mergePoints, sinMarcar } from '@/lib/seo/tareas/rules';
import { ABIERTAS, answerTask, commentTask, getTask, historyClients, historyTasks, listTasks, logMinutes, markPoint, recentDone, syncTasks, taskEvents, terminadaPorBrain } from '@/lib/seo/tareas/tareas';

const h = vi.hoisted(() => ({ people: [] as { profileId: string; name: string; userId: number | null; clickupUserId: string | null }[] }));
vi.mock('@/lib/core/capabilities', async (orig) => ({ ...(await orig<object>()), teamDirectory: () => ({ people: async () => h.people }) }));

const W = 'https://tareas.example.com';
const JESUS = randomUUID();
let T = '', OTRA = '';
const by = { name: 'Jesus', userId: 0 };
const web = new Map<string, string | null>();
const fetcher: Fetcher = async (u) => {
  const x = new URL(u);
  x.searchParams.delete('v');
  const b = web.get(x.toString());
  return { status: b === null ? 503 : b === undefined ? 404 : 200, location: null, contentType: 'text/html', xRobots: null, body: b ?? '', bytes: 1, ms: 1 } as Awaited<ReturnType<Fetcher>>;
};
const con = (to: string) => `<html><head><title>x</title></head><body><h1>x</h1><p>${'texto '.repeat(260)}<a href="${W}/${to}">ver</a></p></body></html>`;
const sin = con('otra');

beforeAll(async () => {
  T = (await db.insert(tenants).values({ name: 'Tareas', slug: `tareas-${randomUUID().slice(0, 8)}` }).returning())[0].id;
  OTRA = (await db.insert(tenants).values({ name: 'Otra', slug: `tareas-${randomUUID().slice(0, 8)}` }).returning())[0].id;
  by.userId = (await db.insert(users).values({ tenantId: T, name: 'Jesus', email: `tareas-${randomUUID().slice(0, 8)}@kijutech.invalid`, passwordHash: 'x' } as never).returning())[0].id;
  h.people = [{ profileId: JESUS, name: 'Jesus', userId: by.userId, clickupUserId: null }];
});
afterAll(async () => {
  await db.delete(projects).where(eq(projects.tenantId, T));
  await db.delete(clients).where(eq(clients.tenantId, T));
  await db.delete(users).where(eq(users.tenantId, T));
  for (const id of [T, OTRA]) await db.delete(tenants).where(eq(tenants.id, id));
});
beforeEach(() => web.clear());

async function cliente(name: string) {
  const [c] = await db.insert(clients).values({ tenantId: T, name }).returning();
  const [p] = await db.insert(projects).values({ tenantId: T, clientId: c.id, clientName: name, name: 'P', service: 'seo', status: 'active', createdBy: by.userId } as never).returning();
  const [a] = await db.insert(clientAssets).values({ tenantId: T, clientId: c.id, kind: 'web', value: W, isPrimary: true }).returning();
  await db.insert(projectAssets).values({ projectId: p.id, clientAssetId: a.id });
  return p.id;
}
async function enlaces(P: string, desde: string[]) {
  const page = async (path: string, title: string) => (await db.insert(seoContentPages).values({ tenantId: T, projectId: P, url: `${W}/${path}`, urlHash: createHash('sha1').update(P + path).digest('hex'), title } as never).returning())[0].id;
  const to = await page('destino', 'Escaleras de exterior | Marca');
  for (const d of desde) await db.insert(seoLinkSuggestions).values({ tenantId: T, projectId: P, fromPage: await page(d, `Artículo ${d}`), toPage: to, anchor: 'ver', kind: 'a_servicio', reason: 'x' } as never);
  await syncTasks(T, P);
  return (await listTasks(T, { projectId: P }))[0];
}
const suelta = (P: string, o: object) => ({ tenantId: T, projectId: P, dedupeKey: `x:${randomUUID()}`, origin: 'articulo', title: 'Tarea', why: 'x', gain: 'x', doneWhen: 'x', ...o }) as never;

describe('Checklist (reglas)', () => {
  it('cada punto vale lo mismo y una sola acción no tiene porcentaje hasta estar hecha', () => {
    const points = [{ key: 'a', text: 'A' }, { key: 'b', text: 'B' }, { key: 'c', text: 'C' }];
    const m = { by: 'x', at: 'x' };
    expect(avanceDe({ status: 'pendiente', points, marks: { a: m, b: { ...m, falta: 'no está' } } })).toEqual({ hechos: 1, total: 3 });
    expect(sinMarcar({ status: 'pendiente', points, marks: { a: m } }).map((p) => p.key)).toEqual(['b', 'c']);
    expect(avanceDe({ status: 'verificada', points, marks: {} })).toEqual({ hechos: 3, total: 3 });
    expect(avanceDe({ status: 'pendiente', points: points.slice(0, 1), marks: {} })).toBeNull();
    expect([avanceDe({ status: 'pendiente', points: [], marks: {} }), avanceDe({ status: 'hecha', points: [], marks: {} })]).toEqual([null, { hechos: 1, total: 1 }]);
  });
  it('lo ya puesto sigue contando aunque deje de pedirse; lo quitado sin hacer, no', () => {
    const p = (key: string) => ({ key, text: key });
    expect(mergePoints([p('a'), p('b'), p('c')], { a: { by: 'x', at: 'x' } }, [p('c'), p('d')]).map((x) => x.key)).toEqual(['a', 'c', 'd']);
  });
  it('la clave de una página no cambia por el protocolo, «www» o la barra', () => {
    expect(new Set(['https://www.a.com/x/', 'http://a.com/x', 'https://A.com/x'].map(claveUrl)).size).toBe(1);
    expect(linkPoints([{ url: `${W}/a`, anchor: 'uno' }, { url: `${W}/a`, anchor: 'dos' }]).map((x) => x.key)).toEqual(['tareas.example.com/a', 'tareas.example.com/a#2']);
  });
});

describe('Checklist contra la base', () => {
  it('se marca, avisa de lo que falta, y Brain solo desmarca el punto que ve mal', async () => {
    const P = await cliente('Uno');
    const t = await enlaces(P, ['a', 'b', 'c']);
    expect(t.title).toBe('Añadir 3 enlaces internos hacia «Escaleras de exterior»');
    expect(t.points.map((p) => p.text)).toContain('En «Artículo a»');
    const [ka, kb, kc] = ['a', 'b', 'c'].map((x) => claveUrl(`${W}/${x}`));
    // Dos personas a la vez no se pisan.
    await Promise.all([markPoint(T, t.id, ka, true, by), markPoint(T, t.id, kb, true, by)]);
    expect(avanceDe((await getTask(T, t.id))!)).toEqual({ hechos: 2, total: 3 });
    expect((await markPoint(T, t.id, 'no-existe', true, by)).ok).toBe(false);
    expect((await markPoint(OTRA, t.id, kc, true, by)).ok).toBe(false);
    await markPoint(T, t.id, kb, false, by);
    expect(await answerTask(T, t.id, { kind: 'hecha' }, by)).toMatchObject({ ok: false, faltanPuntos: 2 });
    expect((await answerTask(T, t.id, { kind: 'hecha', completar: true }, by)).ok).toBe(true);
    expect((await markPoint(T, t.id, kb, false, by)).ok).toBe(false);

    for (const x of ['a', 'b']) web.set(`${W}/${x}`, con('destino'));
    web.set(`${W}/c`, sin);
    expect((await checkTask(T, t.id, fetcher))?.estado).toBe('falta');
    const v = (await getTask(T, t.id))!;
    expect([v.status, avanceDe(v)]).toEqual(['pendiente', { hechos: 2, total: 3 }]);
    expect(v.marks[kc].falta).toContain('no encuentra');
    // Al recalcular, los dos puestos ya no se piden, pero el avance no vuelve a empezar.
    for (let i = 0; i < 2; i++) await syncTasks(T, P);
    const r = (await getTask(T, t.id))!;
    expect([avanceDe(r), r.points.length, r.title]).toEqual([{ hechos: 2, total: 3 }, 3, t.title]);

    web.set(`${W}/c`, con('destino'));
    await answerTask(T, t.id, { kind: 'hecha', completar: true }, by);
    expect((await checkTask(T, t.id, fetcher))?.estado).toBe('bien');
    const fin = (await getTask(T, t.id))!;
    expect([fin.status, avanceDe(fin), sinMarcar({ ...fin, status: 'pendiente' })]).toEqual(['verificada', { hechos: 3, total: 3 }, []]);
  });
  it('si la web no responde no se desmarca nada', async () => {
    const t = await enlaces(await cliente('Dos'), ['a', 'b']);
    await answerTask(T, t.id, { kind: 'hecha', completar: true }, by);
    for (const x of ['a', 'b']) web.set(`${W}/${x}`, null);
    expect((await checkTask(T, t.id, fetcher))?.estado).toBe('sin_leer');
    expect(Object.values((await getTask(T, t.id))!.marks).every((m) => !m.falta)).toBe(true);
  });
  it('deshacer desde la lista vuelve a pendiente y conserva lo marcado; el tiempo se apunta una vez', async () => {
    const t = await enlaces(await cliente('Tres'), ['a', 'b']);
    await answerTask(T, t.id, { kind: 'hecha', completar: true }, by);
    expect((await logMinutes(T, t.id, 25, by)).ok).toBe(true);
    expect((await logMinutes(T, t.id, 25, by)).ok).toBe(false);
    await answerTask(T, t.id, { kind: 'reabrir' }, by);
    const v = (await getTask(T, t.id))!;
    expect([v.status, v.actualMinutes, avanceDe(v)]).toEqual(['pendiente', 25, { hechos: 2, total: 2 }]);
    // Reabierta no admite tiempo; hecha otra vez, se suma, aunque Brain ya la haya devuelto.
    expect((await logMinutes(T, t.id, 10, by)).ok).toBe(false);
    await answerTask(T, t.id, { kind: 'hecha' }, by);
    await db.update(seoTasks).set({ status: 'pendiente' }).where(eq(seoTasks.id, t.id));
    expect((await logMinutes(OTRA, t.id, 10, by)).ok).toBe(false);
    expect((await Promise.all([logMinutes(T, t.id, 10, by), logMinutes(T, t.id, 10, by)])).filter((r) => r.ok)).toHaveLength(1);
    expect((await getTask(T, t.id))!.actualMinutes).toBe(35);
  });
});

describe('Comentarios e historial', () => {
  it('enviar dos veces el mismo comentario no lo duplica, y otra cuenta no puede', async () => {
    const t = await enlaces(await cliente('Cuatro'), ['a']);
    const id = randomUUID();
    for (let i = 0; i < 2; i++) expect((await commentTask(T, t.id, id, ' Hecho el primero ', by)).ok).toBe(true);
    expect((await taskEvents(T, t.id)).filter((e) => e.kind === 'comentario').map((e) => e.note)).toEqual(['Hecho el primero']);
    expect((await commentTask(OTRA, t.id, randomUUID(), 'x', by)).ok).toBe(false);
    expect((await commentTask(T, t.id, randomUUID(), '  ', by)).ok).toBe(false);
    expect(await getTask(OTRA, t.id)).toBeNull();
  });
  it('con más de 500 terminadas, la pendiente más antigua sigue saliendo', async () => {
    const P = await cliente('Muchas Ñandú');
    const viejo = new Date('2026-01-01T00:00:00Z');
    await db.insert(seoTasks).values(suelta(P, { title: 'La más antigua', updatedAt: viejo, createdAt: viejo }));
    await db.insert(seoTasks).values(Array.from({ length: 520 }, (_, i) => suelta(P, { title: `Revisión ${i}`, status: 'verificada', doneAt: new Date(Date.now() - i * 3_600_000), assigneeId: i % 2 ? JESUS : null })));
    expect((await listTasks(T, { projectId: P, status: ABIERTAS })).map((t) => t.title)).toEqual(['La más antigua']);
    expect((await listTasks(T, { projectId: P })).some((t) => t.title === 'La más antigua')).toBe(true);
    const una = await historyTasks(T, { projectId: P });
    const dos = await historyTasks(T, { projectId: P, pagina: 2 });
    expect([una.total, una.rows.length, una.rows[0].title, dos.rows[0].title]).toEqual([520, 50, 'Revisión 0', 'Revisión 50']);
    expect((await historyTasks(T, { projectId: P, pagina: 999 })).rows).toHaveLength(20);
    expect((await historyTasks(T, { projectId: P, assigneeId: JESUS })).total).toBe(260);
    expect((await historyTasks(T, { texto: 'REVISION 519' })).total).toBe(1);
    expect((await historyTasks(T, { texto: 'nandu' })).total).toBe(520);
    expect((await historyTasks(T, { texto: '100%' })).total).toBe(0);
    expect((await historyTasks(T, { projectId: P, tipo: 'contenido' })).total).toBe(520);
    expect((await historyTasks(T, { projectId: P, tipo: 'enlaces' })).total).toBe(0);
    expect((await historyTasks(T, { projectId: P, tipo: 'otro' })).total).toBe(0);
    expect((await recentDone(T, 7, { projectId: P })).length).toBeGreaterThan(160);
    expect((await recentDone(T, 7, { projectId: P })).length).toBeLessThan(170);
    // Un cliente en pausa no pide trabajo, pero su historial sigue ahí.
    await db.update(projects).set({ status: 'paused' }).where(and(eq(projects.id, P), eq(projects.tenantId, T)));
    expect((await historyTasks(T, { texto: 'nandu' })).total).toBe(520);
    expect((await historyClients(T)).map((c) => c.name)).toContain('Muchas Ñandú');
    expect((await historyClients(OTRA))).toEqual([]);
  });
});

it('lo que hizo Brain y revisó una persona se cierra solo cuando la auditoría marca el último punto', () => {
  const de = (by: string, falta?: string) => ({ by, at: '2027-01-02T00:00:00Z', ...(falta ? { falta } : {}) });
  const t = { origin: 'plan', status: 'pendiente', execState: 'aceptada', points: [{ key: 'a', text: 'A' }, { key: 'b', text: 'B' }], marks: { a: de('Brain, revisado por Jesús'), b: de('Brain') } } as never as Parameters<typeof terminadaPorBrain>[0];
  expect(terminadaPorBrain(t)).toBe(true);
  // Sin revisar, con algo pendiente o con puntos que marcó una persona, la cierra ella.
  for (const x of [{ execState: 'por_revisar' }, { execState: null }, { marks: { a: de('Brain') } }, { marks: { a: de('Brain'), b: de('Brain', 'sigue mal') } }, { marks: { a: de('Brain'), b: de('Jesús') } }, { points: [] }]) expect(terminadaPorBrain({ ...t, ...x } as never), JSON.stringify(x)).toBe(false);
});
