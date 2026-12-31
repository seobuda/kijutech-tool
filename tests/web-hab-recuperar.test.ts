// Devolver el título y la descripción que tenía una página: de lo que guarda SEO a lo que hace Brain.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, interventions, projects, seoChangeLog, seoPlanItems } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { ejecutorDe } from '@/lib/seo/tareas/ejecutor';
import { loQueTenian } from '@/lib/seo/tareas/origenes';
import { banco, O, relleno } from './web-hab-banco';
import { ctxDe, receta } from './web-hab-plan';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const b = banco('webhab-recuperar-test');
let w: WebFalsaC;
let [projectId, clientId] = ['', ''];
beforeAll(async () => {
  await b.montar();
  clientId = (await db.insert(clients).values({ tenantId: b.tenantId, name: 'Cliente' }).returning())[0].id;
  projectId = (await db.insert(projects).values({ tenantId: b.tenantId, name: 'P', clientId, createdBy: b.by.userId }).returning())[0].id;
});
afterAll(async () => { await db.delete(projects).where(eq(projects.id, projectId)); await b.limpiar(); });
const URL_ = `${O}/banos/`;
const ANTES = { titulo: 'Reformas de baños en Reus | Ejemplo', descripcion: 'Reformamos tu baño en Reus con equipo propio.' };
const AHORA = { titulo: 'Inicio', descripcion: 'Otra web más' };
beforeEach(async () => { w = await otraWebC(b); w.pagina('/banos/', [relleno], AHORA); });
const PIDE = (x: Record<string, unknown> = {}) => ({ pages: [{ url: URL_, antes: ANTES, ahora: AHORA, ...x }] });
const plan = (x: Record<string, unknown> = {}) => receta('recuperar').planificar(ctxDe(w), receta('recuperar').entradas(PIDE(x))[0]);

describe('recuperar', () => {
  it('vuelve lo de antes, lo ve antes una persona y se deshace', async () => {
    const era = w.html('/banos/');
    const r = await b.prepara('recuperar', PIDE());
    expect(r.items[0]).toMatchObject({ status: 'preparado', reason: expect.stringContaining('a propósito') });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.html('/banos/')).toContain(`<title>${ANTES.titulo}</title>`);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.html('/banos/')).toBe(era);
  });
  it('sin saber qué había, a mano; si ya está o alguien lo cambió después, nada', async () => {
    expect(await plan({ antes: {} })).toMatchObject({ tipo: 'manual' });
    expect(await plan({ antes: { titulo: 'x'.repeat(500) } })).toMatchObject({ tipo: 'manual' });
    expect(await plan({ antes: { titulo: AHORA.titulo } })).toMatchObject({ tipo: 'ya' });
    expect(await plan({ ahora: { titulo: 'Otro', descripcion: 'Otra' } })).toMatchObject({ tipo: 'omitir' });
    expect(await plan({ ahora: { titulo: 'Otro', descripcion: AHORA.descripcion } })).toMatchObject({ tipo: 'cambiar', vista: [{ etiqueta: 'Descripción' }] });
  });
  it('si la página está oculta a Google o no se abre, eso va antes', async () => {
    w.paginas.get('/banos/')!.noindex = true;
    expect(await plan()).toMatchObject({ tipo: 'manual', motivo: expect.stringContaining('oculta') });
  });
  it('editada entre medias, no se toca', async () => {
    const r = await b.prepara('recuperar', PIDE());
    w.paginas.get('/banos/')!.titulo = 'Lo cambió alguien';
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.escrituras).toBe(0);
  });
});

describe('lo que guarda SEO', () => {
  const dias = (n: number) => new Date(Date.now() - n * 86_400_000);
  const cambio = (field: string, before: string | null, after: string | null, hace: number) => db.insert(seoChangeLog).values({ tenantId: b.tenantId, projectId, url: URL_, urlHash: sha1(URL_), field, before, after, source: 'rastreo', batch: `r${Math.random()}`, prevObservedAt: dias(hace + 7), detectedAt: dias(hace) });
  const item = async () => (await db.insert(seoPlanItems).values({ tenantId: b.tenantId, projectId, planKey: `k${Math.random()}`, estHours: '1', technique: 'recuperar_pagina', title: 'P', description: 'P', urls: [URL_], status: 'aprobada', createdAt: dias(5) }).returning())[0];
  beforeEach(async () => { await db.delete(seoChangeLog).where(eq(seoChangeLog.projectId, projectId)); await db.delete(interventions).where(eq(interventions.projectId, projectId)); });
  it('el último cambio de título y descripción, anterior al trabajo', async () => {
    expect(ejecutorDe('plan', 'recuperar_pagina')).toEqual({ quien: 'brain', receta: 'recuperar' });
    await cambio('title', 'Muy antiguo', 'Bueno', 60);
    await cambio('title', 'Bueno', 'Malo', 20);
    await cambio('title', 'Malo', 'Retocado ayer', 1);
    await cambio('meta_description', 'La de antes', null, 20);
    await cambio('content', '900 palabras', '100 palabras', 20);
    expect(await loQueTenian(await item(), [URL_])).toEqual([{ url: URL_, antes: { titulo: 'Bueno', descripcion: 'La de antes' }, ahora: { titulo: 'Malo', descripcion: '' } }]);
  });
  it('lo que cambió el equipo a propósito, lo que no tenía nada y lo muy antiguo no cuentan', async () => {
    await cambio('meta_description', null, 'Nueva', 20);
    await cambio('title', 'A', 'B', 200);
    expect(await loQueTenian(await item(), [URL_])).toEqual([]);
    await cambio('title', 'Bueno', 'Malo', 20);
    await db.insert(interventions).values({ tenantId: b.tenantId, clientId, projectId, domain: 'seo', technique: 'titulo_reescrito', urls: [URL_], source: 'prueba', sourceRef: '1', status: 'hecha', doneAt: dias(22) });
    expect(await loQueTenian(await item(), [URL_])).toEqual([]);
  });
});
