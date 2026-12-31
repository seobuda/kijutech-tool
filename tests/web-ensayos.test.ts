// Módulo Web · ensayos: solo en webs de pruebas, y siempre se ven antes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, projects, tenants, webSites } from '@/lib/db/schema';
import { costesDeEnsayos, ensayar, websDePrueba } from '@/lib/web/runs/ensayos';
import { RECETAS } from '@/lib/web/runs/recetas';
import { ejemploDe } from '@/app/(dashboard)/dashboard/webs/trabajos/ejemplos';
import { crearRun, leerRun, listarRuns } from '@/lib/web/runs/motor';
import { banco, O } from './web-hab-banco';

const b = banco('webensayos-test');
const limpiar = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, 'webensayos-test'));
  if (t) { await db.delete(webSites).where(eq(webSites.tenantId, t.id)); await db.delete(projects).where(eq(projects.tenantId, t.id)); }
  await b.limpiar();
};
const DATOS = JSON.stringify({ pages: [{ url: `${O}/` }] });
const pon = (v: Partial<typeof webSites.$inferInsert>) => db.update(webSites).set(v).where(eq(webSites.id, b.site.id));
beforeAll(async () => {
  await limpiar();
  await b.montar();
  const [c] = await db.insert(clients).values({ tenantId: b.tenantId, name: 'Cliente (prueba)' }).returning();
  const [p] = await db.insert(projects).values({ tenantId: b.tenantId, name: 'Ensayos (prueba)', clientId: c.id, createdBy: b.by.userId, service: 'seo' }).returning();
  await pon({ projectId: p.id, checkedAt: new Date(), env: { capacidades: ['imagen.alt', 'meta', 'texto.nivel', 'contenido.crear'] } });
});
afterAll(limpiar);

describe('el ejemplo de cada trabajo', () => {
  it.each(Object.keys(RECETAS))('%s: vale tal cual', (k) => expect(RECETAS[k].entradas(JSON.parse(ejemploDe(k, 'ejemplo.test'))).length).toBeGreaterThan(0));
});

describe('ensayos', { timeout: 60_000 }, () => {
  it('encarga el trabajo, enseñándolo antes, y cuenta su coste', async () => {
    const id = await ensayar(b.tenantId, b.site.id, 'encabezados', DATOS, b.by);
    expect(await leerRun(b.tenantId, id)).toMatchObject({ recipe: 'encabezados', status: 'preparando', input: { soloPruebas: true, verAntes: true } });
    expect(await costesDeEnsayos(b.tenantId)).toEqual([{ recipe: 'encabezados', trabajos: 1, filas: 1, usd: 0 }]);
    expect(await websDePrueba(b.tenantId)).toHaveLength(1);
    // Va aparte: no aparece en lo que le toca mirar al equipo.
    expect((await listarRuns(b.tenantId, { ensayos: true })).map((r) => r.id)).toEqual([id]);
    expect(await listarRuns(b.tenantId, { ensayos: false })).toEqual([]);
    const otro = await crearRun(b.tenantId, { siteId: b.site.id, projectId: null, clientId: null, recipe: 'encabezados', title: 'De verdad', origin: { kind: 'seo_task', ref: null }, input: { pages: [{ url: `${O}/` }] }, by: b.by });
    expect((await listarRuns(b.tenantId, { ensayos: false })).map((r) => r.id)).toEqual([otro.id]);
  });
  it('no se puede escribir a mano el tope ni la copia', async () => {
    const id = await ensayar(b.tenantId, b.site.id, 'encabezados', JSON.stringify({ pages: [{ url: `${O}/` }], topeUsd: 100, copia: true, soloPruebas: false }), b.by);
    const { input } = (await leerRun(b.tenantId, id))!;
    expect(input).not.toHaveProperty('topeUsd');
    expect(input).not.toHaveProperty('copia');
    expect(input.soloPruebas).toBe(true);
  });
  it('en la web de un cliente, nunca; ni desde otra cuenta', async () => {
    await expect(ensayar('00000000-0000-4000-8000-000000000000', b.site.id, 'encabezados', DATOS, b.by)).rejects.toThrow();
    await pon({ testSite: false });
    await expect(ensayar(b.tenantId, b.site.id, 'encabezados', DATOS, b.by)).rejects.toThrow();
    expect(await websDePrueba(b.tenantId)).toEqual([]);
    await pon({ testSite: true });
  });
  it.each([['constructor', DATOS], ['encabezados', '{pages:'], ['encabezados', '[]'], ['encabezados', '{}']])('no acepta «%s» con %s', async (receta, datos) => {
    await expect(ensayar(b.tenantId, b.site.id, receta, datos, b.by)).rejects.toThrow();
  });
});
