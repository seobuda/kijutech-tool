import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, gscPages, gscProperties, gscQueries, projectAssets, projects, tenants, users } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { ensureGscPartition } from '@/lib/core/gsc';
import { contextoBrain, vecinasDe } from '@/lib/seo/tareas/contexto-brain';

const SLUG = 'ctx-brain-test';
const limpiar = async () => { await db.execute(sql`DELETE FROM projects WHERE tenant_id IN (SELECT id FROM tenants WHERE slug = ${SLUG})`); await db.delete(users).where(eq(users.email, `${SLUG}@kijutech.test`)); await db.delete(tenants).where(eq(tenants.slug, SLUG)); };
let tenantId = '';
let projectId = '';
beforeAll(async () => {
  await limpiar();
  tenantId = (await db.insert(tenants).values({ name: SLUG, slug: SLUG }).returning())[0].id;
  const [u] = await db.insert(users).values({ email: `${SLUG}@kijutech.test`, name: 'x', passwordHash: 'x', tenantId }).returning();
  const [c] = await db.insert(clients).values({ tenantId, name: 'c' }).returning();
  projectId = (await db.insert(projects).values({ tenantId, name: 'p', clientId: c.id, createdBy: u.id }).returning())[0].id;
  const [a] = await db.insert(clientAssets).values({ tenantId, clientId: c.id, kind: 'search_console', value: 'sc-domain:ctx.test' }).returning();
  await db.insert(projectAssets).values({ tenantId, projectId, clientAssetId: a.id } as typeof projectAssets.$inferInsert);
  const [g] = await db.insert(gscProperties).values({ tenantId, siteUrl: 'sc-domain:ctx.test', kind: 'dominio', clientAssetId: a.id }).returning();
  const hoy = new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10);
  await ensureGscPartition(hoy);
  const [p] = await db.insert(gscPages).values({ propertyId: g.id, url: 'https://ctx.test/a/', urlHash: sha1('https://ctx.test/a/'), firstSeen: hoy }).returning();
  for (const [q, clics, imp] of [['poca', 0, 5], ['mucha', 9, 100]] as const) {
    const [x] = await db.insert(gscQueries).values({ propertyId: g.id, query: q, queryHash: sha1(q), firstSeen: hoy }).returning();
    await db.execute(sql`INSERT INTO gsc_daily (property_id, date, search_type, device, query_id, page_id, clicks, impressions, pos_sum) VALUES (${g.id}, ${hoy}, 1, 1, ${x.id}, ${p.id}, ${clics}, ${imp}, ${imp * 4})`);
  }
});
afterAll(limpiar);

describe('lo que SEO le cuenta a Brain', () => {
  it('manda las búsquedas reales de cada página, primero las que traen visitas', async () => {
    const c = await contextoBrain(tenantId, projectId, ['https://ctx.test/a/', 'https://ctx.test/b/']);
    expect(c.paginas['https://ctx.test/a/'].busquedas).toEqual([{ q: 'mucha', clics: 9, impresiones: 100, posicion: 4 }, { q: 'poca', clics: 0, impresiones: 5, posicion: 4 }]);
    expect(c.paginas['https://ctx.test/b/']).toEqual({ busquedas: [], vecinas: [] });
    expect(c.estrategia).toBeNull();
  });
  it('sin datos no se rompe', async () => expect((await contextoBrain(tenantId, '11111111-1111-4111-8111-111111111111', ['x'])).paginas).toHaveProperty('x'));
  it('son vecinas las que comparten tema, no las que comparten relleno', () => {
    const todas = [{ url: 'b', titulo: 'Reforma de cocinas en Reus' }, { url: 'c', titulo: 'Los mejores servicios para tu empresa' }, { url: 'd', titulo: 'Precio de reformar un baño en Reus' }];
    expect(vecinasDe('a', 'Reformas de baños en Tarragona', todas).map((x) => x.url)).toEqual([]);
    expect(vecinasDe('a', 'Reformas de cocinas modernas', todas).map((x) => x.url)).toEqual(['b']);
  });
});
