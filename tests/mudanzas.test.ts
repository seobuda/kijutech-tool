// Una página cambia de dirección: lo que Brain sabe de ella no se pierde (1 ene 2027).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, interventions, projectAssets, projectPageMoves, projects, seoBriefs, seoContentPages, seoPlanItems, tenants, users } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { apuntarMudanzas, direccionDeAhora, rastro } from '@/lib/core/page-moves';
import { setProjectScope, unirSearchConsole } from '@/lib/projects/scope';
import { comoDireccion } from '@/lib/seo/inventario/vista';
import { alMudar } from '@/lib/seo/paginas/mudar';

const SLUG = 'mudanzas-test';
const W = 'https://mudanzas.test';
let T: string;
let C: string;
let P: string;
const limpiar = async () => { const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG)); if (t) await db.delete(projects).where(eq(projects.tenantId, t.id)); await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`)); await db.delete(tenants).where(eq(tenants.slug, SLUG)); };
beforeAll(async () => {
  await limpiar();
  T = (await db.insert(tenants).values({ name: 'Mudanzas (prueba)', slug: SLUG }).returning())[0].id;
  C = (await db.insert(clients).values({ tenantId: T, name: 'Cliente mudanzas' }).returning())[0].id;
  const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId: T }).returning();
  P = (await db.insert(projects).values({ tenantId: T, clientId: C, name: 'Proyecto', createdBy: u.id }).returning())[0].id;
});
afterAll(limpiar);

const A = `${W}/reforma/`;
const B = `${W}/reformas-de-banos/`;
const ida = { de: A, a: B, deshecha: false };
const vuelta = { ...ida, deshecha: true };

describe('el rastro de las direcciones', () => {
  it('sigue varios cambios, sin fijarse en «www» ni en la barra, y no da vueltas', () => {
    const f = rastro([{ fromKey: 'a.es/1', toUrl: 'https://a.es/2/' }, { fromKey: 'a.es/2', toUrl: 'https://a.es/3/' }, { fromKey: 'a.es/x', toUrl: 'https://a.es/y' }, { fromKey: 'a.es/y', toUrl: 'https://a.es/x' }]);
    expect(f('http://www.a.es/1')).toBe('https://a.es/3/');
    expect(f('https://a.es/otra/')).toBe('https://a.es/otra/');
    expect(() => f('https://a.es/x')).not.toThrow();
  });
  it('convierte un nombre en una dirección', () => {
    expect(comoDireccion(' Reformas de Baños: ¡precio! ')).toBe('reformas-de-banos-precio');
    expect(comoDireccion('¡!')).toBe('');
  });
  it('lo que se mide cuenta las dos direcciones, se repite sin efecto y vuelve', async () => {
    const [i] = await db.insert(interventions).values({ tenantId: T, clientId: C, projectId: P, domain: 'seo', source: 'manual', sourceRef: 'x', technique: 'titulo_reescrito', title: 'Título', urls: [`${W}/reforma`, `${W}/otra/`] } as never).returning();
    const urls = async () => (await db.select({ u: interventions.urls }).from(interventions).where(eq(interventions.id, i.id)))[0].u;
    await apuntarMudanzas(T, P, [ida]);
    await apuntarMudanzas(T, P, [ida]);
    expect(await urls()).toEqual([`${W}/reforma`, `${W}/otra/`, B]);
    expect((await direccionDeAhora(P))(A)).toBe(B);
    expect((await direccionDeAhora(P, new Date(Date.now() + 86_400_000)))(A)).toBe(A);
    await apuntarMudanzas(T, P, [vuelta]);
    expect(await urls()).toEqual([`${W}/reforma`, `${W}/otra/`]);
    // Lo que se vio en la nueva mientras estuvo allí también es de esta página.
    expect((await direccionDeAhora(P))(B)).toBe(A);
    expect((await direccionDeAhora(P))(A)).toBe(A);
    await apuntarMudanzas(T, P, [ida]);
    expect(await db.select({ de: projectPageMoves.fromUrl }).from(projectPageMoves).where(eq(projectPageMoves.projectId, P))).toEqual([{ de: A }]);
  });
  it('si se deshizo antes de quedar apuntada, no deja rastro', async () => {
    const X = { de: `${W}/uno/`, a: `${W}/dos/`, deshecha: true };
    expect(await apuntarMudanzas(T, P, [X])).toEqual([]);
    expect((await direccionDeAhora(P))(X.a)).toBe(X.a);
    await apuntarMudanzas(T, P, [{ ...X, deshecha: false }]);
    // Y avisar dos veces de la vuelta sigue contando.
    expect(await apuntarMudanzas(T, P, [X])).toEqual([X]);
    expect(await apuntarMudanzas(T, P, [X])).toEqual([X]);
    // Si luego se muda a otro sitio, la vuelta antigua no borra ese rastro.
    const Z = { de: X.de, a: `${W}/tres/`, deshecha: false };
    await apuntarMudanzas(T, P, [Z]);
    expect(await apuntarMudanzas(T, P, [X])).toEqual([]);
    expect((await direccionDeAhora(P))(X.de)).toBe(Z.a);
  });
  it('SEO pasa lo suyo a la dirección de ahora, conserva la corrección de una persona y vuelve', async () => {
    const [pag] = await db.insert(seoContentPages).values({ tenantId: T, projectId: P, url: A, urlHash: sha1(A), title: 'Reforma', locked: ['role'] } as never).returning();
    await db.insert(seoContentPages).values({ tenantId: T, projectId: P, url: B, urlHash: sha1(B), title: 'Vieja conocida', active: false } as never);
    const [brief] = await db.insert(seoBriefs).values({ tenantId: T, projectId: P, keyword: 'reforma', status: 'usado', publishedUrl: A, data: { wpPlugin: { huella: null, publicada: A } } }).returning();
    const [plan] = await db.insert(seoPlanItems).values({ tenantId: T, projectId: P, planKey: 'x', description: 'x', estHours: '1', technique: 'titulo_reescrito', title: 'x', urls: [A, `${W}/z/`], month: '2027-01-01' } as never).returning();
    const ver = async () => [
      (await db.select().from(seoContentPages).where(eq(seoContentPages.id, pag.id)))[0].url,
      (await db.select().from(seoBriefs).where(eq(seoBriefs.id, brief.id)))[0].publishedUrl,
      ((await db.select().from(seoBriefs).where(eq(seoBriefs.id, brief.id)))[0].data as { wpPlugin: { publicada: string } }).wpPlugin.publicada,
      (await db.select().from(seoPlanItems).where(eq(seoPlanItems.id, plan.id)))[0].urls[0]
    ];
    await alMudar({ tenantId: T, projectId: P, movidas: [ida] });
    await alMudar({ tenantId: T, projectId: P, movidas: [ida] });
    expect(await ver()).toEqual([B, B, B, B]);
    expect(await db.select({ id: seoContentPages.id }).from(seoContentPages).where(and(eq(seoContentPages.projectId, P), eq(seoContentPages.urlHash, sha1(B))))).toEqual([{ id: pag.id }]);
    await alMudar({ tenantId: T, projectId: P, movidas: [vuelta] });
    expect(await ver()).toEqual([A, A, A, A]);
  });
});

describe('Search Console se une solo al proyecto', () => {
  it('a los de su web que no tienen ninguna, y solo a esos', async () => {
    const cuenta = async (kind: string, value: string) => (await db.insert(clientAssets).values({ tenantId: T, clientId: C, kind, value, label: value } as never).returning())[0].id;
    const web = await cuenta('web', W);
    await setProjectScope(T, P, [web]);
    await cuenta('search_console', 'sc-domain:otra.test');
    expect(await unirSearchConsole(T, C)).toBe(0);
    const buena = await cuenta('search_console', 'sc-domain:mudanzas.test');
    expect(await unirSearchConsole(T, C)).toBe(1);
    expect((await db.select({ id: projectAssets.clientAssetId }).from(projectAssets).where(eq(projectAssets.projectId, P))).map((x) => x.id).sort()).toEqual([web, buena].sort());
    expect(await unirSearchConsole(T, C)).toBe(0);
  });
});
