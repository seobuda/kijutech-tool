// Director de cuenta (M3): cola con topes y una sola «preparando», interruptor que apaga al estratega, comprobaciones de
// código, restricciones literales, tarjeta solo para el dueño desde el panel, aprobación que publica las directrices y
// petición de cambios. La IA y el expediente se simulan; cuenta de prueba propia, borrada al terminar.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/estrategia/strategist', async (orig) => {
  const m = await orig<typeof import('@/lib/estrategia/strategist')>();
  return { ...m, buildDossier: async () => ({ text: '## Expediente de prueba\n[O1] Llamadas', refs: {}, objectiveCodes: new Map(), existingTitles: [], workTypes: new Set(), effort: {}, remainingHours: 10, clientName: 'Cliente Director' }) };
});
const AI = { content: '' };
vi.mock('@/lib/ai/gateway', async (orig) => {
  const m = await orig<typeof import('@/lib/ai/gateway')>();
  return { ...m, callAI: async () => ({ content: AI.content, model: 'claude-opus-5-5', jobId: null }) };
});

import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientMemory, clients, estAnalyses, estDirections, estSuggestions, projects, tenants, users } from '@/lib/db/schema';
import { approvalSource, clientDirectives } from '@/lib/core/capabilities';
import { decideDirection, queueDirection, registerDirector, runPendingDirections } from '@/lib/estrategia/director';
import { quarterOf, targetQuarter } from '@/lib/estrategia/director-rules';
import { queueAnalysis } from '@/lib/estrategia/strategist';
import { savePlan, setClientPlan } from '@/lib/estrategia/store';
import { listCards } from '@/lib/operaciones/cards';

const OUT = {
  resumen: 'Bien en orgánico.',
  diagnostico: ['Clics +12 %'],
  tesis: 'Ganar la zona norte con la ficha y dos landings',
  objetivos: [],
  lineas: [{ servicio: 'seo', objetivo: 'Zona norte', horasMes: 10, acciones: ['Landing Badalona'] }, { servicio: 'web', objetivo: 'Formulario', horasMes: 3, acciones: [] }],
  limites: { horasMesTotal: 13, adsPresupuestoMin: null, adsPresupuestoMax: null, noHacer: [] },
  hipotesis: ['Dos landings suben las llamadas un 20 % en 60 días'],
  riesgos: [],
  alternativaDescartada: { que: 'Blog', porque: 'Sin demanda' }
};

describe('Director de cuenta (base de datos)', () => {
  const SLUG = 'prueba-director-cuenta';
  let T = '';
  let C = '';
  let U = 0;
  const cleanup = async () => {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
    if (t) {
      await db.delete(projects).where(eq(projects.tenantId, t.id));
      await db.delete(users).where(eq(users.tenantId, t.id));
      await db.delete(tenants).where(eq(tenants.id, t.id));
    }
  };
  beforeAll(async () => {
    registerDirector();
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Director', slug: SLUG }).returning();
    T = t.id;
    const [u] = await db.insert(users).values({ tenantId: T, email: `director-${Date.now()}@pruebas.kijutech.invalid`, passwordHash: 'x', name: 'Enric de prueba' }).returning();
    U = u.id;
    const [c] = await db.insert(clients).values({ tenantId: T, name: 'Cliente Director' }).returning();
    C = c.id;
    await db.insert(projects).values({ tenantId: T, name: 'SEO del cliente', clientId: C, createdBy: U, service: 'seo', monthlyHours: '12' });
    await db.insert(projects).values({ tenantId: T, name: 'Web del cliente', clientId: C, createdBy: U, monthlyHours: '3' });
    await db.insert(clientMemory).values({ tenantId: T, clientId: C, kind: 'restriccion', text: 'No hacer descuentos', status: 'aceptado' });
    AI.content = JSON.stringify(OUT);
  });
  afterAll(cleanup);

  it('sin plan de seguimiento o con el Director apagado no se prepara nada', async () => {
    expect((await queueDirection(T, C, 'Enric', null)).message).toMatch(/plan de seguimiento/);
    const off = await savePlan(T, { name: 'Sin director', processes: { objetivos: { on: true, every: 1 } } });
    await setClientPlan(T, C, off);
    expect((await queueDirection(T, C, 'Enric', null)).message).toMatch(/Enciende antes/);
  });

  it('encendido: el estratega deja de correr en el cliente y sus propuestas pendientes caducan', async () => {
    const on = await savePlan(T, { name: 'Con director', processes: { objetivos: { on: true, every: 1 }, estratega: { on: true, every: 7 }, director: { on: true, every: 0 } } });
    await setClientPlan(T, C, on);
    expect((await queueAnalysis(T, C, 'manual')).message).toMatch(/Director de cuenta encendido/);
    const [a] = await db.insert(estAnalyses).values({ tenantId: T, clientId: C, status: 'hecho' }).returning();
    await db.insert(estSuggestions).values({ tenantId: T, clientId: C, analysisId: a.id, rank: 1, title: 'Vieja', description: 'x', impact: 5, confidence: 5, hours: '1', ice: '1' } as never);
    const r = await queueDirection(T, C, 'Enric', 'Primera estrategia');
    expect(r.ok).toBe(true);
    const [s] = await db.select().from(estSuggestions).where(eq(estSuggestions.clientId, C));
    expect(s.status).toBe('caducada');
    expect((await queueDirection(T, C, 'Enric', null)).ok).toBe(false); // una sola «preparando»
  });

  it('prepara: comprobaciones de código, restricción literal y propuesta sin juez (calidad apagada)', async () => {
    expect(await runPendingDirections(T)).toBe(1);
    const [d] = await db.select().from(estDirections).where(eq(estDirections.clientId, C));
    expect(d.status).toBe('propuesta');
    expect(d.quarter).toBe(targetQuarter(new Date()));
    expect((d.content as { limites: { noHacer: string[] } }).limites.noHacer).toContain('No hacer descuentos');
    expect(d.checks.filter((x) => !x.ok)).toEqual([]); // 13 h de 15; SEO 10 de 12
    expect(d.reviewNote).toMatch(/Sin segunda revisión de calidad/);
    expect((await queueDirection(T, C, 'Enric', null)).ok).toBe(false); // una al día
  });

  it('la tarjeta es del dueño: ni Telegram, ni delegado, ni sin la pregunta', async () => {
    const card = (await listCards(T)).find((c) => c.sourceKey === 'est.direccion');
    expect(card?.card.risk).toBe('alto');
    const src = approvalSource('est.direccion')!;
    const base = { decision: 'aprobar' as const, byName: 'x', userId: U, checked: true };
    expect((await src.decide(T, card!.itemId, { ...base, via: 'telegram', how: 'dueno' })).ok).toBe(false);
    expect((await src.decide(T, card!.itemId, { ...base, via: 'panel', how: 'delegado' })).ok).toBe(false);
    expect((await src.decide(T, card!.itemId, { ...base, via: 'panel', how: 'dueno', checked: false })).ok).toBe(false);
    expect(await clientDirectives(T, C)).toBeNull();
    const ok = await src.decide(T, card!.itemId, { ...base, via: 'panel', how: 'dueno' });
    expect(ok.ok).toBe(true);
  });

  it('aprobada y del trimestre actual o anterior: publica las directrices', async () => {
    const [d] = await db.select().from(estDirections).where(eq(estDirections.clientId, C));
    if (d.quarter !== quarterOf(new Date())) await db.update(estDirections).set({ quarter: quarterOf(new Date()) }).where(eq(estDirections.id, d.id));
    const dir = await clientDirectives(T, C);
    expect(dir?.lines.find((l) => l.service === 'seo')?.hoursMonth).toBe(10);
    expect(dir?.noHacer).toContain('No hacer descuentos');
  });

  it('pedir cambios exige una frase y cuenta como ronda; ya decidida no se vuelve a decidir', async () => {
    const [p] = await db.insert(estDirections).values({ tenantId: T, clientId: C, quarter: '2099-Q1', version: 1, status: 'propuesta', content: OUT as never }).returning();
    expect((await decideDirection(T, p.id, 'cambios', U, 'no')).ok).toBe(false);
    expect((await decideDirection(T, p.id, 'cambios', U, 'Menos horas de web, más ficha')).ok).toBe(true);
    const [after] = await db.select().from(estDirections).where(and(eq(estDirections.id, p.id)));
    expect(after.status).toBe('cambios');
    expect((await decideDirection(T, p.id, 'aprobar', U, null)).ok).toBe(false);
  });
});
