// SEO · Jefe SEO D4: fechas del plan de servicio, y qué pasa con las propuestas de estrategia del formato antiguo. Desde el 26 dic
// 2026 las estrategias se proponen y deciden en lib/seo/estrategia (pruebas en seo-estrategia-a.test.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { wireApp } from '@/lib/app-wiring';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoCycles, seoJefeProposals, seoMasterPlans, tenants, users } from '@/lib/db/schema';
import { listPending } from '@/lib/seo/cartera/cartera';
import { strategyPass } from '@/lib/seo/estrategia/pasada';
import { proposeStrategy } from '@/lib/seo/estrategia/propuesta';
import { expireStaleChanges } from '@/lib/seo/jefe/cambios';
import { nextCycleStart, quarterAt } from '@/lib/seo/jefe/ciclo-rules';
import { listCycleProposals } from '@/lib/seo/jefe/ciclos';

describe('Jefe SEO D4: reglas puras', () => {
  it('trimestre del plan y lunes de inicio', () => {
    expect(quarterAt('2026-12-01', new Date('2026-12-15T00:00:00Z'))).toBe(1);
    expect(quarterAt('2026-12-01', new Date('2027-03-01T00:00:00Z'))).toBe(2);
    expect(quarterAt('2026-12-01', new Date('2027-02-28T00:00:00Z'))).toBe(1);
    expect(quarterAt('2026-12-01', new Date('2026-11-20T00:00:00Z'))).toBe(1);
    // Sin ciclo: este lunes si hoy es lunes; si no, el próximo. Con ciclo: el lunes tras su final.
    expect(nextCycleStart(new Date('2026-11-30T10:00:00Z'), null).toISOString().slice(0, 10)).toBe('2026-11-30');
    expect(nextCycleStart(new Date('2026-11-27T10:00:00Z'), null).toISOString().slice(0, 10)).toBe('2026-11-30');
    expect(nextCycleStart(new Date('2026-11-27T10:00:00Z'), '2027-02-28').toISOString().slice(0, 10)).toBe('2027-03-01');
  });
});

const SLUG = 'prueba-seo-jefe-d4';
const EMAIL = 'prueba-seo-jefe-d4@kijutech.invalid';
let T = '';
let P = '';

async function cleanup() {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (t) {
    await db.delete(seoJefeProposals).where(eq(seoJefeProposals.tenantId, t.id));
    await db.delete(seoCycles).where(eq(seoCycles.tenantId, t.id));
    await db.delete(seoMasterPlans).where(eq(seoMasterPlans.tenantId, t.id));
    await db.delete(projects).where(eq(projects.tenantId, t.id));
    await db.delete(clients).where(eq(clients.tenantId, t.id));
    await db.delete(users).where(eq(users.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
}

describe('Jefe SEO D4: propuestas del formato antiguo', () => {
  beforeAll(async () => {
    wireApp();
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Jefe SEO D4', slug: SLUG }).returning();
    T = t.id;
    const [u] = await db.insert(users).values({ tenantId: T, name: 'Prueba', email: EMAIL, passwordHash: 'x' }).returning();
    const [c] = await db.insert(clients).values({ tenantId: T, name: 'Taller D4' }).returning();
    const [p] = await db.insert(projects).values({ tenantId: T, name: 'SEO D4', clientId: c.id, createdBy: u.id, service: 'seo', monthlyHours: '10' }).returning();
    P = p.id;
  });
  afterAll(cleanup);

  const old = (status: string, name: string, extra: object = {}) =>
    db.insert(seoJefeProposals).values({ tenantId: T, projectId: P, kind: 'ciclo', baseVersion: 1, status, payload: { quarter: 1, lines: [{ playbook: 'refuerzo_al_alcance', params: {}, masterItemId: P, frente: 'x', title: name }], skipped: [], hours: 4, available: 21, startsOn: '2026-12-07', months: 3, name, thesis: name, planVersion: 1, ...extra } });
  const states = async () => Object.fromEntries((await listCycleProposals(T, P)).map((p) => [p.payload.name, p.status]));

  it('se pueden leer, no salen por decidir y la pasada diaria no crea nada con ellas', async () => {
    await old('pendiente', 'sin decidir');
    await old('aprobada', 'en espera', { pendingCreate: true });
    await old('rechazada', 'descartada');
    expect(await states()).toEqual({ 'sin decidir': 'pendiente', 'en espera': 'aprobada', descartada: 'rechazada' });
    expect((await listPending(T)).filter((p) => ['estrategia', 'cambio', 'plan'].includes(p.kind))).toEqual([]);
    expect(await strategyPass(T)).toEqual({ projects: 1, failed: 0 });
    expect(await db.select().from(seoCycles).where(eq(seoCycles.projectId, P))).toEqual([]);
  });

  it('la propuesta nueva las deja caducadas, sin tocar lo ya decidido, y solo ella espera decisión', async () => {
    await proposeStrategy(T, P, 'Prueba');
    expect(await states()).toEqual({ 'sin decidir': 'caducada', 'en espera': 'caducada', descartada: 'rechazada' });
    expect((await listCycleProposals(T, P)).find((p) => p.payload.name === 'en espera')?.payload.pendingCreate).toBe(false);
    expect((await listPending(T)).filter((p) => p.kind === 'estrategia')).toMatchObject([{ projectId: P, n: 1 }]);
  });

  it('también caducan al aprobarse otra versión del plan de servicio', async () => {
    await old('pendiente', 'otra');
    await old('aprobada', 'otra en espera', { pendingCreate: true });
    await expireStaleChanges(db, P, 2);
    expect(await states()).toMatchObject({ otra: 'caducada', 'otra en espera': 'caducada', descartada: 'rechazada' });
  });
});
