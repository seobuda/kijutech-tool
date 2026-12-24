// Mapa de palabras (2 dic 2026): una sola cadena de seguimiento de embeddings. Antes la pasada que lanzaba Demanda abría
// otra cadena en paralelo a la que ya esperaba (claves distintas) y las dos gastaban la misma cuota de Gemini. Cada ronda
// sigue con su clave propia: la ronda en curso ocupa la suya y la siguiente debe poder encolarse.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { jobs, tenants } from '@/lib/db/schema';
import { enqueueJob, hasPendingJobWithPrefix } from '@/lib/core/jobs';
import { followUpAt } from '@/lib/seo/mapa/rules';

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

describe('cuándo se repite lo que quedó sin vector (24 dic 2026)', () => {
  it('en una hora; con el límite diario, al renovarse el cupo (medianoche del Pacífico + 15 min)', () => {
    const now = new Date('2026-12-18T10:30:00Z'); // 02:30 en California (UTC-8)
    expect(followUpAt(false, now).toISOString()).toBe('2026-12-18T11:30:00.000Z');
    expect(followUpAt(true, now).toISOString()).toBe('2026-12-19T08:15:00.000Z');
    expect(followUpAt(true, new Date('2026-12-18T07:50:00Z')).toISOString()).toBe('2026-12-18T08:15:00.000Z');
    expect(followUpAt(true, new Date('2026-07-10T10:00:00Z')).toISOString()).toBe('2026-07-11T07:15:00.000Z'); // horario de verano (UTC-7)
  });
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
