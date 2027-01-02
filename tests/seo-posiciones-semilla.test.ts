// Posiciones contra la base: la marca vieja deja de seguirse y entran las búsquedas del mapa que tienen página.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoDemand, seoRankKeywords, seoTopics, tenants, users } from '@/lib/db/schema';
import { syncSeed } from '@/lib/seo/posiciones/posiciones';

let tenantId = '';
let projectId = '';
const SLUG = 'posiciones-semilla-test';
async function limpia() {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (!t) return;
  await db.delete(projects).where(eq(projects.tenantId, t.id));
  await db.delete(clients).where(eq(clients.tenantId, t.id));
  await db.delete(users).where(eq(users.tenantId, t.id));
  await db.delete(tenants).where(eq(tenants.id, t.id));
}
beforeAll(async () => {
  await limpia();
  const [t] = await db.insert(tenants).values({ name: SLUG, slug: SLUG }).returning();
  tenantId = t.id;
  const [c] = await db.insert(clients).values({ tenantId, name: 'Casa Nueva (prueba)' }).returning();
  const [u] = await db.insert(users).values({ tenantId, name: 'P', email: `${SLUG}@kijutech.invalid`, passwordHash: 'x' }).returning();
  const [p] = await db.insert(projects).values({ tenantId, clientId: c.id, name: 'Casa Nueva', createdBy: u.id, service: 'seo', legacy: true }).returning();
  projectId = p.id;
  const k = (keyword: string, origin: string) => ({ tenantId, projectId, keyword, keywordKey: keyword, origin });
  await db.insert(seoRankKeywords).values([k('casa vieja', 'marca'), k('sillas', 'manual')]);
  const tema = (topicKey: string, url: string | null, origin: string) => ({ tenantId, projectId, topicKey, name: topicKey, url, origin });
  await db.insert(seoTopics).values([tema('a', 'https://x.es/mesas/', 'pagina'), tema('b', null, 'competencia'), tema('c', 'https://x.es/c/', 'pagina')]);
  const d = (keyword: string, topicKey: string, volume: number | null, status = 'auto') => ({ tenantId, projectId, keyword, keywordKey: keyword, topicKey, volume, origin: 'mapa', status });
  await db.insert(seoDemand).values([d('mesas de madera', 'a', 900), d('lámparas', 'b', 900), d('sin búsquedas', 'c', null), d('descartada', 'c', 50, 'descartada')]);
});
afterAll(limpia);

it('pone al día la semilla y repetirlo no cambia nada', async () => {
  expect((await syncSeed(tenantId, projectId)).added).toBe(2);
  const activas = async () => (await db.select().from(seoRankKeywords).where(eq(seoRankKeywords.projectId, projectId))).filter((r) => r.status === 'activa').map((r) => r.keyword).sort();
  expect(await activas()).toEqual(['casa nueva', 'mesas de madera', 'sillas']);
  expect((await syncSeed(tenantId, projectId)).added).toBe(0);
  expect(await activas()).toHaveLength(3);
});
