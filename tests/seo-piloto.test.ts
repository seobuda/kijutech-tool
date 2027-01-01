// El piloto automático: qué pide, qué no repite y cuándo se para.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, projects, roles, seoPlanItems, seoTasks, tenants, userRoles, users } from '@/lib/db/schema';
import { emitExecution, registerExecutionProvider, type ExecEvent, type ExecRequest } from '@/lib/core/executions';
import { huellaDe, MAX_ESPERANDO, pedidoDe, PILOTO, trasCaducar, yaPedido } from '@/lib/seo/piloto/rules';
import { estadoPiloto, pasadaPiloto, ponerPiloto, vuelta } from '@/lib/seo/piloto/piloto';
import { registerSeoEjecuciones } from '@/lib/seo/tareas/ejecucion';

const SLUG = 'seopiloto-test';
let tenantId: string, projectId: string, by: { userId: number; name: string };
let pedidos: ExecRequest[] = [];
let respuesta: { ok: true; id: string } | { ok: false; error: string; parar?: boolean; deLaReceta?: boolean };
const RUN = '22222222-2222-4222-8222-222222222222';
const limpiar = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (t) await db.delete(projects).where(eq(projects.tenantId, t.id));
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, `${SLUG}@kijutech.test`));
  if (u) await db.delete(userRoles).where(eq(userRoles.userId, u.id));
  await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`));
  await db.delete(tenants).where(eq(tenants.slug, SLUG));
};
beforeAll(async () => {
  await limpiar();
  tenantId = (await db.insert(tenants).values({ name: 'Piloto (prueba)', slug: SLUG }).returning())[0].id;
  const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Admin', passwordHash: 'x', tenantId }).returning();
  by = { userId: u.id, name: 'Admin' };
  const [c] = await db.insert(clients).values({ tenantId, name: 'Cliente' }).returning();
  projectId = (await db.insert(projects).values({ tenantId, name: 'Proyecto', clientId: c.id, createdBy: u.id, service: 'seo', status: 'active' }).returning())[0].id;
  registerSeoEjecuciones();
  registerExecutionProvider('web', {
    availability: async () => ({ ok: true, siteId: 's', antes: false }),
    request: async (_t, r) => { pedidos.push(r); return respuesta; },
    summary: async () => null
  } as Parameters<typeof registerExecutionProvider>[1]);
});
afterAll(limpiar);
const rol = async (name: string | null) => {
  await db.delete(userRoles).where(eq(userRoles.userId, by.userId));
  if (!name) return;
  const [r] = await db.select({ id: roles.id }).from(roles).where(eq(roles.name, name));
  await db.insert(userRoles).values({ userId: by.userId, roleId: r.id });
};
beforeEach(async () => {
  pedidos = [];
  respuesta = { ok: true, id: RUN };
  await db.delete(seoTasks).where(eq(seoTasks.tenantId, tenantId));
  await rol('admin');
  await ponerPiloto(tenantId, projectId, true, by);
});
const tarea = async (technique = 'titulo_reescrito', x: Partial<typeof seoTasks.$inferInsert> = {}, n = 1) => {
  const urls = Array.from({ length: n }, () => `https://ejemplo.test/${Math.random().toString(36).slice(2)}/`);
  const [item] = await db.insert(seoPlanItems).values({ tenantId, projectId, planKey: `k${Math.random()}`, estHours: '1', technique, title: 'T', description: 'D', urls }).returning();
  return (await db.insert(seoTasks).values({ tenantId, projectId, dedupeKey: `plan:${item.id}`, origin: 'plan', originRef: item.id, title: 'T', why: '', gain: '', doneWhen: '', points: urls.map((url) => ({ key: url.replace('https://', '').replace(/\/$/, ''), url, text: url })), ...x }).returning())[0];
};
const evento = (ref: string, state: ExecEvent['state'], quien: ExecEvent['by']): ExecEvent => ({ tenantId, id: RUN, origin: { kind: 'seo_task', ref }, state, urls: [], pendientes: [], counts: { total: 1, hechos: 0, dudosos: 0, omitidos: 0, fallidos: 0 }, by: quien, note: null });

describe('el piloto', () => {
  it('pide una tarea para ver antes, y se salta lo que hace una persona y lo que alguien dejó en espera', async () => {
    await tarea('velocidad', { priority: 1 });
    await tarea('retirar_pagina', { priority: 1 });
    await tarea('titulo_reescrito', { priority: 1, status: 'esperando' });
    const t = await tarea();
    expect(await vuelta(tenantId, projectId)).toEqual({ pedida: t.id });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]).toMatchObject({ recipe: 'meta', by: { name: PILOTO }, input: { verAntes: true, piloto: true } });
  });
  it('apagado no hace nada, y se apaga solo si quien lo encendió pierde su permiso', async () => {
    await tarea();
    await rol('editor');
    expect(await pasadaPiloto(tenantId)).toBe(0);
    expect(await estadoPiloto(tenantId, projectId)).toMatchObject({ on: false, nota: expect.stringContaining('permiso') });
    await rol('admin');
    expect(await vuelta(tenantId, projectId)).toEqual({ nada: 'apagado' });
    expect(pedidos).toHaveLength(0);
  });
  it('lo que una persona canceló no se pide otra vez; lo que caducó, una vez más', async () => {
    const t = await tarea();
    const cierra = async (quien: ExecEvent['by']) => { await emitExecution(evento(t.id, 'lista', null)); await emitExecution(evento(t.id, 'cancelada', quien)); };
    await vuelta(tenantId, projectId);
    await cierra(null);
    expect(await vuelta(tenantId, projectId)).toEqual({ pedida: t.id });
    await cierra(null);
    expect(await vuelta(tenantId, projectId)).toHaveProperty('nada');
    expect(pedidos).toHaveLength(2);
    const otra = await tarea();
    expect(await vuelta(tenantId, projectId)).toEqual({ pedida: otra.id });
    await emitExecution(evento(otra.id, 'cancelada', by));
    expect(await vuelta(tenantId, projectId)).toHaveProperty('nada');
  });
  it('las páginas que una persona quitó de un trabajo no vuelven, aunque cambie la lista', async () => {
    const t = await tarea('titulo_reescrito', {}, 3);
    await vuelta(tenantId, projectId);
    // Publica la primera y quita las otras dos: la tarea sigue abierta con esas dos.
    await emitExecution({ ...evento(t.id, 'aceptada', by), urls: [t.points[0].url!] });
    expect((await db.select().from(seoTasks).where(eq(seoTasks.id, t.id)))[0].status).toBe('pendiente');
    expect(await vuelta(tenantId, projectId)).toHaveProperty('nada');
    await db.update(seoPlanItems).set({ urls: [...t.points.map((p) => p.url!), 'https://ejemplo.test/nueva/'] }).where(eq(seoPlanItems.id, t.originRef!));
    expect(await vuelta(tenantId, projectId)).toHaveProperty('nada');
    expect(pedidos).toHaveLength(1);
  });
  it('lo cancelado antes de apuntar qué se pidió tampoco se repite', async () => {
    await tarea('titulo_reescrito', { execRef: RUN, execState: 'cancelada' });
    expect(await vuelta(tenantId, projectId)).toHaveProperty('nada');
    expect(pedidos).toHaveLength(0);
  });
  it('se apaga si quien lo encendió borra su cuenta o deja de ser administrador', async () => {
    await tarea();
    await rol('responsable_seo');
    expect(await vuelta(tenantId, projectId)).toMatchObject({ nada: expect.stringContaining('permiso') });
    await rol('admin');
    await ponerPiloto(tenantId, projectId, true, by);
    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, by.userId));
    expect(await vuelta(tenantId, projectId)).toMatchObject({ nada: expect.stringContaining('permiso') });
    await db.update(users).set({ deletedAt: null }).where(eq(users.id, by.userId));
    expect(pedidos).toHaveLength(0);
  });
  it('espera si hay mucho por mirar o si la web está ocupada', async () => {
    for (let i = 0; i < 3; i++) await tarea();
    respuesta = { ok: false, error: 'Brain está terminando otro trabajo en esta web.', parar: true };
    expect(await vuelta(tenantId, projectId)).toEqual({ nada: respuesta.error });
    expect(pedidos).toHaveLength(1);
    respuesta = { ok: false, error: 'Alguna de sus páginas ya espera otro cambio.' };
    await vuelta(tenantId, projectId);
    expect(pedidos).toHaveLength(4);
    for (let i = 0; i < MAX_ESPERANDO; i++) await tarea('titulo_reescrito', { execState: 'lista' });
    expect(await vuelta(tenantId, projectId)).toMatchObject({ nada: expect.stringContaining('visto bueno') });
  });
  it('muchas tareas de persona delante no tapan la que sí puede hacer', async () => {
    await Promise.all(Array.from({ length: 50 }, () => tarea('velocidad', { priority: 1 })));
    const t = await tarea('titulo_reescrito', { priority: 3 });
    expect(await vuelta(tenantId, projectId)).toEqual({ pedida: t.id });
  });
  it('un tipo de trabajo apagado en la web se intenta una sola vez por vuelta', async () => {
    for (let i = 0; i < 20; i++) await tarea();
    respuesta = { ok: false, error: 'Este tipo de trabajo está apagado en esta web.', deLaReceta: true };
    expect(await vuelta(tenantId, projectId)).toMatchObject({ nada: expect.stringContaining('apagado') });
    expect(pedidos).toHaveLength(1);
  });
  it('la huella no depende del orden ni del contexto', () => {
    expect(huellaDe('meta', { a: 1, b: { c: 2, d: 3 }, contexto: 'x' })).toBe(huellaDe('meta', { b: { d: 3, c: 2 }, a: 1, piloto: true }));
    expect(huellaDe('meta', { a: 1 })).not.toBe(huellaDe('alt', { a: 1 }));
    const a = pedidoDe('meta', { pages: [{ url: 'https://www.e.test/a/' }, { url: 'https://e.test/b' }] });
    expect(yaPedido([a], pedidoDe('meta', { pages: [{ url: 'http://e.test/a' }] }))).toBe(true);
    expect(yaPedido([a], pedidoDe('alt', { pages: [{ url: 'http://e.test/a' }] }))).toBe(false);
    expect(yaPedido([a], pedidoDe('meta', { pages: [{ url: 'http://e.test/c' }] }))).toBe(false);
    const nuevas = (...zonas: string[]) => pedidoDe('pagina_zona', { nuevas: zonas.map((zona) => ({ tema: 'Reformas', zona, busquedas: [Math.random()] })) });
    expect(yaPedido([nuevas('Reus', 'Salou', 'Valls')], nuevas('Cambrils', 'Valls'))).toBe(true);
    expect(yaPedido([nuevas('Reus')], nuevas('Cambrils'))).toBe(false);
    expect(trasCaducar([a])).toEqual([`c:${a}`]);
    expect(trasCaducar([`c:${a}`, a])).toEqual([`c:${a}`, a]);
    expect(yaPedido([`c:${a}`], a)).toBe(false);
  });
});
