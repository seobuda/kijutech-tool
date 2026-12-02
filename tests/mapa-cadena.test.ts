// Mapa de palabras (2 dic 2026): una sola cadena de seguimiento de embeddings. Antes la pasada que lanzaba Demanda abría
// otra cadena en paralelo a la que ya esperaba (claves distintas) y las dos gastaban la misma cuota de Gemini. Cada ronda
// sigue con su clave propia: la ronda en curso ocupa la suya y la siguiente debe poder encolarse.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { jobs, tenants } from '@/lib/db/schema';
import { enqueueJob, hasPendingJobWithPrefix } from '@/lib/core/jobs';

const SLUG = 'prueba-mapa-cadena';
let T = '';

beforeAll(async () => {
  await db.delete(tenants).where(eq(tenants.slug, SLUG));
  const [t] = await db.insert(tenants).values({ name: 'Prueba cadena del mapa', slug: SLUG }).returning();
  T = t.id;
});
afterAll(async () => {
  await db.delete(tenants).where(eq(tenants.slug, SLUG));
});

describe('cola: ¿hay una ronda de seguimiento esperando?', () => {
  it('ve la pendiente por prefijo, no la que está en curso ni la de otro proyecto', async () => {
    const far = new Date(Date.now() + 3_600_000);
    expect(await hasPendingJobWithPrefix(T, 'test.mapa:p1:seguimiento:')).toBe(false);
    // Ronda 1 en curso: la siguiente (ronda 2) se encola con su propia clave.
    const r1 = await enqueueJob({ tenantId: T, kind: 'test.mapa', dedupeKey: 'test.mapa:p1:seguimiento:1', runAt: far });
    await db.update(jobs).set({ status: 'en_curso' }).where(eq(jobs.id, r1.id));
    expect(await hasPendingJobWithPrefix(T, 'test.mapa:p1:seguimiento:')).toBe(false);
    const r2 = await enqueueJob({ tenantId: T, kind: 'test.mapa', dedupeKey: 'test.mapa:p1:seguimiento:2', runAt: far });
    expect(r2.created).toBe(true);
    expect(await hasPendingJobWithPrefix(T, 'test.mapa:p1:seguimiento:')).toBe(true);
    expect(await hasPendingJobWithPrefix(T, 'test.mapa:p2:seguimiento:')).toBe(false);
    // Los comodines de LIKE en el prefijo no amplían la búsqueda.
    expect(await hasPendingJobWithPrefix(T, 'test.mapa:p_:seguimiento:')).toBe(false);
    expect(await hasPendingJobWithPrefix(T, '%')).toBe(false);
  });
});
