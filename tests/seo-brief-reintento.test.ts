// Brief de contenido: si la consulta a Google tarda de más se pide otra vez; con cualquier otro fallo, no (1 ene 2027).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

const h = vi.hoisted(() => ({ fallos: [] as string[], n: 0 }));
vi.mock('@/lib/core/capabilities', async (orig) => ({
  ...(await orig<typeof import('@/lib/core/capabilities')>()),
  serpSource: () => ({
    isConnected: async () => true,
    search: async () => {
      h.n++;
      const name = h.fallos.shift();
      if (name) throw Object.assign(new Error('The operation was aborted due to timeout'), { name });
      return { organic: [], costUsd: 0.006 };
    }
  })
}));

import { db } from '@/lib/db/drizzle';
import { projects, seoBriefs, tenants, users } from '@/lib/db/schema';
import { buildBrief } from '@/lib/seo/contenido/briefs';

const slug = `brief-${randomUUID().slice(0, 8)}`;
let T = '';
let P = '';
let U = 0;
const limpia = async () => {
  if (!T) return;
  await db.delete(seoBriefs).where(eq(seoBriefs.tenantId, T));
  await db.delete(projects).where(eq(projects.tenantId, T));
  await db.delete(users).where(eq(users.id, U));
  await db.delete(tenants).where(eq(tenants.id, T));
};
beforeAll(async () => {
  T = (await db.insert(tenants).values({ name: slug, slug }).returning())[0].id;
  U = (await db.insert(users).values({ tenantId: T, name: 'P', email: `${slug}@kijutech.invalid`, passwordHash: 'x' }).returning())[0].id;
  P = (await db.insert(projects).values({ tenantId: T, name: slug, createdBy: U, service: 'seo', legacy: true }).returning())[0].id;
});
afterAll(limpia);
beforeEach(() => {
  h.n = 0;
});
const brief = async () => (await db.insert(seoBriefs).values({ tenantId: T, projectId: P, keyword: 'papel pintado', data: {}, createdBy: 'x' }).returning())[0].id;
const ctx = { heartbeat: async () => undefined };

it('un tiempo agotado se reintenta una vez', async () => {
  h.fallos = ['TimeoutError'];
  const id = await brief();
  await buildBrief(ctx, T, id);
  expect(h.n).toBe(2);
});
it('dos seguidos, o un fallo de otro tipo, no insisten más', async () => {
  h.fallos = ['TimeoutError', 'TimeoutError'];
  await expect(buildBrief(ctx, T, await brief())).rejects.toThrow(/timeout/);
  expect(h.n).toBe(2);
  h.n = 0;
  h.fallos = ['Error'];
  await expect(buildBrief(ctx, T, await brief())).rejects.toThrow();
  expect(h.n).toBe(1);
});
