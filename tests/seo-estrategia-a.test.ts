// Estrategia SEO · pieza A (26 dic 2026): reglas de la propuesta, aprobación atómica, retoques y encargo del tema aprobado.
// Los encargos y los briefs (con coste o efecto fuera) se simulan; lo demás va contra la base de datos de pruebas.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, asc, eq } from 'drizzle-orm';

const h = vi.hoisted(() => ({ briefs: [] as { keyword: string; newPage?: boolean; targetUrl?: string | null }[], tasks: [] as string[], during: null as null | ((id: string) => Promise<unknown>), fail: false, duringBrief: null as null | (() => Promise<unknown>) }));
vi.mock('@/lib/seo/contenido/briefs', async (orig) => {
  const m = await orig<typeof import('@/lib/seo/contenido/briefs')>();
  const { db } = await import('@/lib/db/drizzle');
  const { seoBriefs } = await import('@/lib/db/schema');
  return {
    ...m,
    requestBrief: async (tenantId: string, projectId: string, input: { keyword: string; newPage?: boolean; targetUrl?: string | null }, by: string) => {
      h.briefs.push(input);
      await h.duringBrief?.();
      const [b] = await db.insert(seoBriefs).values({ tenantId, projectId, keyword: input.keyword, targetUrl: input.targetUrl ?? null, data: {}, createdBy: by }).returning({ id: seoBriefs.id });
      return b.id;
    }
  };
});
vi.mock('@/lib/seo/plan/plan', async (orig) => {
  const m = await orig<typeof import('@/lib/seo/plan/plan')>();
  const { db } = await import('@/lib/db/drizzle');
  const { seoPlanItems } = await import('@/lib/db/schema');
  const { eq } = await import('drizzle-orm');
  return {
    ...m,
    approvePlanItem: async (_t: string, _p: string, id: string) => {
      h.tasks.push(id);
      await h.during?.(id);
      if (h.fail) return { ok: false, message: 'ClickUp no contesta', url: null };
      await db.update(seoPlanItems).set({ status: 'aprobada', requestRef: `T-${id.slice(0, 8)}` }).where(eq(seoPlanItems.id, id));
      return { ok: true, message: '', url: null };
    }
  };
});

import { ensureGscPartition } from '@/lib/core/gsc';
import { db } from '@/lib/db/drizzle';
import { wireApp } from '@/lib/app-wiring';
import { clientAssets, clients, estObjectives, findings, gscDaily, gscDailyTotals, gscPages, gscProperties, gscQueries, projectAssets, projects, seoBriefs, seoClientNeeds, seoContentPages, seoCycleLines, seoCycles, seoCycleSlots, seoDossierFacts, seoJefeProposals, seoPlanItems, seoStrategyProposals, seoStrategyVersions, tenants, users, type StrategyDoc } from '@/lib/db/schema';
import { reviewAreas, type AreaInput } from '@/lib/seo/estrategia/areas-rules';
import { approveStrategy, editProposal, rejectStrategy, requestChanges, startWaiting } from '@/lib/seo/estrategia/aprobar';
import { recognizeCase, type CaseInput } from '@/lib/seo/estrategia/caso-rules';
import { cancelCycle, materialize, moveTopic, setTopic } from '@/lib/seo/estrategia/ciclos';
import { searchTraffic, strategyFigures } from '@/lib/seo/estrategia/cifras';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { getGoal, saveGoal } from '@/lib/seo/estrategia/objetivo';
import { availableHours, eligibility, expandSlots, lineHours, maxBets, PLAYBOOKS, PLAYBOOK_KEYS, reserveHours, rhythmFor, validateStrategy, weeksOf, type EligibilityContext, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { forecastBet } from '@/lib/seo/estrategia/prevision-rules';
import { buildStrategy, listOpenProposals, openProposal, proposeStrategy } from '@/lib/seo/estrategia/propuesta';
import { allocate, COPY, needsOf, parseRequest, shiftDoc, strategyName, weekWithin, withWeeks, type Candidate, type PoolTopic } from '@/lib/seo/estrategia/propuesta-rules';

const topic = (key: string, over: Partial<PoolTopic> = {}): PoolTopic => ({ key, title: `Tema ${key}`, keyword: key, topicKey: null, targetUrl: null, findingIds: [], why: 'Motivo.', week: null, ...over });
const topics = (n: number, over: Partial<PoolTopic> = {}) => Array.from({ length: n }, (_, k) => topic(`t${k}`, over));

describe('catálogo: horas y ritmos', () => {
  it('cuántas apuestas caben y reserva de al menos 2 h al mes', () => {
    expect([null, 3, 8, 8.5, 20, 20.5, 60].map(maxBets)).toEqual([3, 1, 1, 2, 2, 3, 3]);
    expect(reserveHours(3, 3)).toBe(6);
    expect(availableHours(3, 3)).toBe(3);
    expect(availableHours(10, 3)).toBe(21);
    expect(availableHours(2, 3)).toBe(0);
    expect(availableHours(1, 3)).toBe(0);
  });
  it('un contrato pequeño cabe con una cada N semanas, y el calendario suma lo mismo que las horas', () => {
    expect(PLAYBOOKS.paginas_servicio.units(rhythmFor('paginas_servicio', 1, 3), 13)).toBe(1);
    for (const key of PLAYBOOK_KEYS.filter((k) => k !== 'cimientos'))
      for (const n of [1, 2, 3, 5, 6, 9, 12]) {
        const params = rhythmFor(key, n, 3);
        const slots = expandSlots(key, params, new Date('2026-12-28T00:00:00Z'), 3);
        expect(slots.length * PLAYBOOKS[key].hoursPerUnit, `${key} ${n}`).toBeCloseTo(lineHours(key, params, 3), 0);
        expect(new Set(slots.map((s) => `${s.week}|${s.n}`)).size).toBe(slots.length);
        expect(slots.every((s) => s.week >= '2026-12-28' && s.week <= '2027-03-28')).toBe(true);
      }
  });
  it('dos líneas con 6 h al mes no pasan la validación', () => {
    const r = validateStrategy([{ playbook: 'refuerzo_al_alcance', params: { cadaSemanas: 6 } }, { playbook: 'local_ficha_resenas', params: { cadaSemanas: 6 } }], { eligible: ['refuerzo_al_alcance', 'local_ficha_resenas'], months: 3, monthlyHours: 6 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(' ')).toMatch(/como mucho 1/);
  });
  it('las reseñas no son trabajo de la ficha, y la conversión exige medir contactos', () => {
    expect(PLAYBOOKS.local_ficha_resenas).toMatchObject({ version: 2, label: 'Ficha de Google' });
    expect(JSON.stringify([PLAYBOOKS.local_ficha_resenas, COPY.local_ficha_resenas.how])).not.toMatch(/pedir reseñas/i);
    const ctx: EligibilityContext = { hasWeb: true, hasSearchConsole: true, servicesConfirmed: 2, zoneConfirmed: true, hasGoogleProfile: true, competitorsConfirmed: 2, topicsWithDemand: 5, strikingDistance: 2, decliningPages: 0, linkGapDomains: 0, schemaMissing: false, zonesWithoutPage: 0, servicesWithoutPage: 1, linkTargets: 2, contactsMeasured: false, servicePagesWithVisits: 3 };
    expect(eligibility(ctx).eligible).toEqual(expect.arrayContaining(['paginas_servicio']));
    expect(eligibility(ctx).eligible).not.toEqual(expect.arrayContaining(['conversion']));
    expect(eligibility(ctx).eligible).not.toEqual(expect.arrayContaining(['enlazado_interno']));
    expect(eligibility({ ...ctx, contactsMeasured: true, linkTargets: 3 }).eligible).toEqual(expect.arrayContaining(['conversion', 'enlazado_interno']));
  });
});

const calm: CaseInput = { hasWeb: true, hasSearchConsole: true, clicks: 300, prevClicks: 300, impressions: 9000, historyDays: 400, contacts: null, isLocal: false, profileGaps: null, dropFinding: false };
describe('caso', () => {
  it('sin web o sin Search Console, un mes de cimientos', () => {
    for (const x of [{ hasWeb: false }, { hasSearchConsole: false, clicks: null }, { clicks: null }]) expect(recognizeCase({ ...calm, ...x })).toMatchObject({ key: 'sin_datos', months: 1 });
  });
  it('en caída, primero la causa y nada de contenido nuevo', () => {
    const c = recognizeCase({ ...calm, clicks: 200, prevClicks: 300 });
    expect(c.key).toBe('en_caida');
    expect(c.order[0]).toBe('cimientos');
    expect(c.order).not.toContain('contenido_cadencia');
    expect(recognizeCase({ ...calm, dropFinding: true }).key).toBe('en_caida');
    // De 12 a 8 clics no es una caída.
    expect(recognizeCase({ ...calm, clicks: 8, prevClicks: 12 }).key).not.toBe('en_caida');
  });
  it('los demás casos', () => {
    expect(recognizeCase({ ...calm, clicks: 5, prevClicks: 2, historyDays: 60 })).toMatchObject({ key: 'web_nueva' });
    expect(recognizeCase({ ...calm, isLocal: true, profileGaps: 3 }).order[0]).toBe('local_ficha_resenas');
    expect(recognizeCase({ ...calm, contacts: 1 })).toMatchObject({ key: 'visitas_sin_contactos', order: expect.arrayContaining(['conversion']) });
    expect(recognizeCase(calm).key).toBe('estancada');
    expect(recognizeCase({ ...calm, clicks: 500 }).key).toBe('crecer');
    // Sin negocio local, la ficha no aparece; los enlaces externos, siempre al final.
    expect(recognizeCase(calm).order).not.toContain('local_ficha_resenas');
    expect(recognizeCase(calm).order.at(-1)).toBe('autoridad_enlaces');
  });
});

const area: AreaInput = { open: new Map(), crawled: true, hasWeb: true, hasSearchConsole: true, isLocal: true, hasGoogleProfile: true, profileGaps: [], votes: 40, rivalVotes: 50, servicesConfirmed: 2, servicesWithoutPage: 0, topicsWithDemand: 3, strikingDistance: 0, decliningPages: 0, linkTargets: 0, linkGapDomains: 0, competitorsConfirmed: 0, contacts: null, bets: [] };
describe('áreas', () => {
  it('siempre once, con motivo y qué las reabre; lo no medido dice «sin dato»', () => {
    const none = reviewAreas({ ...area, crawled: false, hasSearchConsole: false, servicesConfirmed: 0, hasGoogleProfile: false, votes: null });
    expect(none).toHaveLength(11);
    expect(none.every((a) => a.reason.length > 5 && a.reopen.length > 5)).toBe(true);
    expect(none.every((a) => a.state === 'sin_dato')).toBe(true);
    expect(reviewAreas(area)).toHaveLength(11);
  });
  it('«atacar» solo con una apuesta detrás; reseñas y respuestas de la IA, nunca', () => {
    const out = reviewAreas({ ...area, votes: 2, rivalVotes: 90, servicesWithoutPage: 2, open: new Map([['seo.http_5xx', { n: 2, severity: 'critico' }]]), bets: ['paginas_servicio', 'local_ficha_resenas'] });
    expect(out.filter((a) => a.decision === 'atacar').map((a) => a.key)).toEqual(['contenido', 'ficha']);
    expect(out.find((a) => a.key === 'tecnico')).toMatchObject({ state: 'mal', decision: 'mantener' });
    expect(out.find((a) => a.key === 'resenas')).toMatchObject({ state: 'flojo', bet: null });
  });
});

describe('previsión', () => {
  const f = (clicks: number | null, playbook: PlaybookKey = 'refuerzo_al_alcance', t = topics(4, { impressions90: 3000, position: 8, volume: 500 })) => forecastBet({ playbook, clicks, brandSplit: true, topics: t });
  it('tres tramos según el tráfico sin marca, siempre con rango y supuestos', () => {
    expect([null, 29, 30, 199, 200].map((c) => f(c).mode)).toEqual(['sin_base', 'sin_base', 'posiciones', 'posiciones', 'clics']);
    for (const c of [null, 50, 500]) for (const k of PLAYBOOK_KEYS) {
      const x = f(c, k);
      expect(x.assumptions.length, k).toBeGreaterThan(0);
      expect(x.low! <= x.mid! && x.mid! <= x.high!, k).toBe(true);
    }
  });
  it('ficha, enlaces y conversión nunca prometen visitas; sin base en los temas tampoco', () => {
    for (const k of ['local_ficha_resenas', 'autoridad_enlaces', 'conversion'] as PlaybookKey[]) expect(f(5000, k).mode).toBe('propio');
    expect(f(5000, 'contenido_cadencia', topics(4)).unit).toBe('páginas');
    expect(forecastBet({ playbook: 'refuerzo_al_alcance', clicks: 500, brandSplit: false, topics: topics(2, { impressions90: 3000, position: 8 }) }).assumptions.join(' ')).toMatch(/marca/);
  });
});

const cand = (playbook: PlaybookKey, n: number, over: Partial<Candidate> = {}): Candidate => ({ playbook, topics: topics(n), masterItemId: null, masterTitle: null, carriedFrom: null, params: {}, units: null, ...over });
describe('reparto', () => {
  it('un trabajo por tema, sin pasarse de horas ni de apuestas', () => {
    const r = allocate([cand('paginas_servicio', 9), cand('refuerzo_al_alcance', 9), cand('enlazado_interno', 9)], { hours: 19, max: 2, months: 3 });
    expect(r.bets.map((b) => b.playbook)).toEqual(['paginas_servicio', 'refuerzo_al_alcance']);
    expect(r.bets.reduce((a, b) => a + b.hours, 0)).toBeLessThanOrEqual(19);
    expect(r.bets[0].hours).toBeGreaterThan(r.bets[1].hours);
    expect(r.bets.every((b) => Math.abs(b.topics.length * PLAYBOOKS[b.playbook].hoursPerUnit - b.hours) < 0.06)).toBe(true);
    expect(r.out).toEqual([{ playbook: 'enlazado_interno', reason: 'Con estas horas caben 2 apuestas.' }]);
  });
  it('con 3 h baja el ritmo antes que descartar; lo que no cabe se dice', () => {
    expect(allocate([cand('paginas_servicio', 5)], { hours: 3, max: 1, months: 3 }).bets[0].topics).toHaveLength(1);
    const r = allocate([cand('paginas_servicio', 5), cand('enlazado_interno', 5)], { hours: 2, max: 1, months: 3 });
    expect(r.bets[0].playbook).toBe('enlazado_interno');
    expect(r.out[0].reason).toMatch(/pide 2,5 h/);
  });
  it('lo que continúa va delante y sin temas no hay apuesta', () => {
    const r = allocate([cand('paginas_servicio', 2), cand('refuerzo_al_alcance', 2, { carriedFrom: 'x' }), cand('conversion', 0)], { hours: 4, max: 1, months: 3 });
    expect(r.bets.map((b) => b.playbook)).toEqual(['refuerzo_al_alcance']);
  });
  it('semanas dentro del periodo, nombre y traslado', () => {
    const w = withWeeks(topics(5), '2026-12-28', 3).map((t) => t.week!);
    expect(w[0]).toBe('2026-12-28');
    expect(w.every((x, k) => k === 0 || x > w[k - 1])).toBe(true);
    expect(strategyName('2026-12-28', 3)).toBe('Estrategia de enero a marzo de 2027');
    expect(strategyName('2027-01-04', 1)).toBe('Estrategia de enero de 2027');
    expect(weekWithin('2027-05-05', '2026-12-28', '2027-03-28')).toBe('2027-03-22');
    const doc = { name: 'X', startsOn: '2026-12-28', endsOn: '2027-03-28', months: 3, bets: [{ topics: withWeeks(topics(2), '2026-12-28', 3) }] } as unknown as StrategyDoc;
    expect(shiftDoc(doc, '2027-01-11')).toMatchObject({ startsOn: '2027-01-11', endsOn: '2027-04-11', bets: [{ topics: [{ week: '2027-01-11' }, {}] }] });
  });
  it('lo que se pide al cliente, una vez cada cosa', () => {
    const n = needsOf([{ playbook: 'paginas_servicio', topics: [] }, { playbook: 'local_ficha_resenas', topics: [] }, { playbook: 'cimientos', topics: [{ key: 'cimientos:gsc' }] }]);
    expect(new Set(n.map((x) => x.key)).size).toBe(n.length);
    expect(n[0].key).toBe('gsc_acceso');
  });
});

describe('pedir cambios (reglas)', () => {
  const doc = { bets: [{ key: 'paginas_servicio', playbook: 'paginas_servicio', title: 'Páginas de servicio', topics: [topic('a', { title: 'Página de ortodoncia', keyword: 'ortodoncia' })] }, { key: 'local_ficha_resenas', playbook: 'local_ficha_resenas', title: 'Ficha de Google', topics: [] }] } as unknown as StrategyDoc;
  it('entiende quitar una apuesta o un tema', () => {
    expect(parseRequest('Quita la ficha de Google', doc)).toEqual({ bets: ['local_ficha_resenas'], topics: [], pending: null });
    expect(parseRequest('No queremos ortodoncia.', doc)).toEqual({ bets: [], topics: ['a'], pending: null });
  });
  it('lo que no sabe hacer lo devuelve, y no quita por nombrar', () => {
    expect(parseRequest('Más peso a la ficha de Google', doc)).toEqual({ bets: [], topics: [], pending: 'Más peso a la ficha de Google' });
    expect(parseRequest('Quita la ficha y pon más artículos', doc)).toMatchObject({ bets: ['local_ficha_resenas'], pending: expect.stringContaining('artículos') });
  });
});

// --- Con la base de datos --------------------------------------------------------------------------------------------------
const SLUG = 'prueba-seo-estrategia-a';
const NOW = new Date();
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const day = (n: number) => ymd(new Date(NOW.getTime() + n * 86_400_000));
let T = '';
let C = '';
let P = '';
let U = 0;
let otherP = '';
let otherT = '';

async function cleanup() {
  for (const slug of [SLUG, `${SLUG}-2`]) {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, slug));
    if (!t) continue;
    for (const x of [seoStrategyProposals, seoJefeProposals, seoCycles, projects, clients, users]) await db.delete(x).where(eq(x.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
}
const slotsOf = (cycleId: string) => db.select().from(seoCycleSlots).where(eq(seoCycleSlots.cycleId, cycleId)).orderBy(asc(seoCycleSlots.dueWeek), asc(seoCycleSlots.n));
const versionsOf = (cycleId: string) => db.select().from(seoStrategyVersions).where(eq(seoStrategyVersions.cycleId, cycleId)).orderBy(asc(seoStrategyVersions.n));

describe('propuesta y aprobación', () => {
  beforeAll(async () => {
    wireApp();
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba estrategia A', slug: SLUG }).returning();
    T = t.id;
    const [u] = await db.insert(users).values({ tenantId: T, name: 'Prueba', email: `${SLUG}@kijutech.invalid`, passwordHash: 'x' }).returning();
    U = u.id;
    const [c] = await db.insert(clients).values({ tenantId: T, name: 'Dental Lumbre' }).returning();
    C = c.id;
    const [p] = await db.insert(projects).values({ tenantId: T, name: 'SEO Lumbre', clientId: C, createdBy: U, service: 'seo', monthlyHours: '10' }).returning();
    P = p.id;
    const [web] = await db.insert(clientAssets).values({ tenantId: T, clientId: C, kind: 'web', value: 'https://dentallumbre.invalid', isPrimary: true }).returning();
    await db.insert(projectAssets).values({ projectId: P, clientAssetId: web.id });
    const [t2] = await db.insert(tenants).values({ name: 'Otra', slug: `${SLUG}-2` }).returning();
    otherT = t2.id;
    const [u2] = await db.insert(users).values({ tenantId: otherT, name: 'Otra', email: `${SLUG}-2@kijutech.invalid`, passwordHash: 'x' }).returning();
    const [p2] = await db.insert(projects).values({ tenantId: otherT, name: 'Ajeno', createdBy: u2.id, service: 'seo', legacy: true }).returning();
    otherP = p2.id;
  });
  afterAll(cleanup);

  it('sin Search Console: un mes de cimientos que empieza por conectarlo, y se puede aprobar', async () => {
    const id = await proposeStrategy(T, P, 'Prueba');
    const p = (await openProposal(T, P))!;
    expect(p).toMatchObject({ id, kind: 'inicial', status: 'pendiente', waitingStart: false, doc: { caseKey: 'sin_datos', months: 1 } });
    expect(p.doc.bets).toHaveLength(1);
    expect(p.doc.bets[0].topics[0]).toMatchObject({ key: 'cimientos:gsc', title: 'Conectar Search Console' });
    expect(p.doc.areas).toHaveLength(11);
    expect(p.doc.baseline.find((f) => f.key === 'clics')?.value).toBeNull();
    // Proponer no crea nada.
    expect(await db.select().from(seoCycles).where(eq(seoCycles.projectId, P))).toHaveLength(0);
    await expect(approveStrategy(T, P, id, 'Prueba')).rejects.toThrow(/objetivo/);
  });

  it('objetivo provisional: se guarda en el cliente y entra en la propuesta', async () => {
    const base = { title: 'Más primeras visitas', kpiKey: null, baseline: null, low: null, target: null, high: null, dueOn: day(120), provisional: true };
    await expect(saveGoal(T, P, { ...base, dueOn: day(-1) }, 'Prueba', U)).rejects.toBeInstanceOf(StrategyError);
    await expect(saveGoal(T, P, { ...base, low: 9, target: 3 }, 'Prueba', U)).rejects.toThrow(/mínimo/);
    await expect(saveGoal(otherT, P, base, 'Prueba', U)).rejects.toThrow(/no encontrado/);
    await expect(saveGoal(otherT, otherP, base, 'Prueba', U)).rejects.toThrow(/cliente/);
    const g = await saveGoal(T, P, base, 'Prueba', U);
    expect(g).toMatchObject({ provisional: true, title: 'Más primeras visitas' });
    const [row] = await db.select().from(estObjectives).where(eq(estObjectives.id, g.objectiveId!));
    expect(row).toMatchObject({ tenantId: T, kind: 'hito' });
    expect(await getGoal(T, P)).toMatchObject({ objectiveId: g.objectiveId, provisional: true });
    expect((await openProposal(T, P))!.doc.goal).toMatchObject({ objectiveId: g.objectiveId });
    // Guardar otra vez corrige el mismo, no crea otro.
    await saveGoal(T, P, { ...base, objectiveId: g.objectiveId, title: 'Más primeras visitas de ortodoncia', provisional: false }, 'Prueba', U);
    expect(await db.select().from(estObjectives).where(eq(estObjectives.clientId, C))).toHaveLength(1);
    expect((await getGoal(T, P))!.provisional).toBe(false);
  });

  it('aprobar dos veces a la vez crea una sola estrategia, con sus huecos ya aprobados', async () => {
    const id = (await openProposal(T, P))!.id;
    await expect(approveStrategy(otherT, otherP, id, 'X')).rejects.toBeInstanceOf(StrategyError);
    const r = await Promise.allSettled([approveStrategy(T, P, id, 'Enric'), approveStrategy(T, P, id, 'Enric')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const cycles = await db.select().from(seoCycles).where(eq(seoCycles.projectId, P));
    expect(cycles).toHaveLength(1);
    expect(cycles[0]).toMatchObject({ status: 'activo', kind: 'cimientos', approvalMode: 'automatico', proposalId: id, approvedBy: 'Enric' });
    const slots = await slotsOf(cycles[0].id);
    expect(slots.length).toBeGreaterThan(1);
    expect(slots.every((s) => s.status === 'aprobado' && s.topicKey?.startsWith('cimientos:'))).toBe(true);
    expect((await versionsOf(cycles[0].id)).map((v) => [v.n, v.kind])).toEqual([[1, 'aprobada']]);
    const needs = await db.select().from(seoClientNeeds).where(eq(seoClientNeeds.cycleId, cycles[0].id));
    expect(needs.map((n) => n.needKey)).toContain('gsc_acceso');
    expect(await openProposal(T, P)).toBeNull();
  });

  it('los cimientos se encargan como trabajo real, con sus pasos, y repetir la pasada no duplica', async () => {
    const [c] = await db.select().from(seoCycles).where(eq(seoCycles.projectId, P));
    const r = await materialize(T, P, 'Prueba');
    expect(r.errores).toEqual([]);
    expect(r.encargados).toBeGreaterThan(0);
    const [first] = await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.cycleId, c.id), eq(seoPlanItems.title, 'Conectar Search Console')));
    expect(first.description).toMatch(/1\. Pide al cliente/);
    const n = h.tasks.length;
    expect((await materialize(T, P, 'Prueba')).encargados).toBe(0);
    expect(h.tasks.length).toBe(n);
  });

  it('con una en marcha no se propone otra a mano; mover de semana guarda versión y no choca', async () => {
    const [c] = await db.select().from(seoCycles).where(eq(seoCycles.projectId, P));
    await db.update(seoCycles).set({ endsOn: day(60) }).where(eq(seoCycles.id, c.id));
    await expect(proposeStrategy(T, P, 'Prueba')).rejects.toThrow(/cuatro semanas/);
    const line = (await slotsOf(c.id))[0].lineId;
    const mk = async (week: string) => (await db.insert(seoCycleSlots).values({ tenantId: T, projectId: P, cycleId: c.id, lineId: line, dueWeek: week, n: 90, title: `Suelto ${week}`, role: 'tecnico', topicKey: `manual:${week}`, status: 'aprobado' }).returning())[0];
    const monday = (n: number) => { const d = new Date(`${day(n)}T00:00:00Z`); return ymd(new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000)); };
    const [a, b] = [await mk(monday(21)), await mk(monday(28))];
    await moveTopic(T, P, a.id, day(28), 'Prueba');
    const after = (await slotsOf(c.id)).filter((s) => [a.id, b.id].includes(s.id));
    expect(after.map((s) => s.dueWeek)).toEqual([monday(28), monday(28)]);
    expect(new Set(after.map((s) => s.n)).size).toBe(2);
    await expect(moveTopic(T, P, a.id, day(400), 'Prueba')).rejects.toThrow(/fuera/);
    await expect(moveTopic(T, P, a.id, day(-20), 'Prueba')).rejects.toBeInstanceOf(StrategyError);
    await expect(setTopic(T, P, a.id, { title: 'Otra cosa', keyword: null }, 'Prueba')).rejects.toThrow(/base/);
    await expect(moveTopic(otherT, otherP, a.id, day(28), 'X')).rejects.toBeInstanceOf(StrategyError);
    expect((await versionsOf(c.id)).at(-1)).toMatchObject({ kind: 'orden', byName: 'Prueba' });
    const done = (await slotsOf(c.id)).find((s) => s.status === 'encargado')!;
    await expect(moveTopic(T, P, done.id, day(28), 'Prueba')).rejects.toThrow(/encargado/);
    await cancelCycle(T, P, c.id, 'Fin de la prueba');
  });

  it('con datos: temas reales sin repetir, dentro de las horas, con cifras sin la marca', async () => {
    const [asset] = await db.insert(clientAssets).values({ tenantId: T, clientId: C, kind: 'search_console', value: 'sc-domain:dentallumbre.invalid' }).returning();
    await db.insert(projectAssets).values({ projectId: P, clientAssetId: asset.id });
    const [g] = await db.insert(gscProperties).values({ tenantId: T, clientAssetId: asset.id, siteUrl: `sc-domain:${randomUUID()}.invalid`, kind: 'dominio', firstDate: day(-400), lastDate: day(-2) }).returning();
    await db.insert(gscDailyTotals).values(Array.from({ length: 56 }, (_, k) => ({ propertyId: g.id, date: day(-2 - k), searchType: 1, clicks: 10, impressions: 400, posSum: 4000 })));
    const [q] = await db.insert(gscQueries).values([{ propertyId: g.id, query: 'dental lumbre', queryHash: randomUUID().slice(0, 32), firstSeen: day(-60) }]).returning();
    const [pg] = await db.insert(gscPages).values({ propertyId: g.id, url: 'https://dentallumbre.invalid/', urlHash: randomUUID().slice(0, 32), firstSeen: day(-60) }).returning();
    for (const n of [-2, -29]) await ensureGscPartition(day(n));
    await db.insert(gscDaily).values(Array.from({ length: 28 }, (_, k) => ({ propertyId: g.id, date: day(-2 - k), searchType: 1, device: 1, queryId: q.id, pageId: pg.id, clicks: 2, impressions: 10, posSum: 10 })));
    expect(await searchTraffic(T, P)).toMatchObject({ clicks: 224, prevClicks: 280, brandSplit: true, position: 10 });
    expect((await strategyFigures(T, P)).map((f) => [f.key, f.value])).toEqual([['clics', 224], ['impresiones', 11200], ['posicion', 10], ['contactos', null]]);

    await db.insert(seoDossierFacts).values({ tenantId: T, projectId: P, field: 'servicios', value: ['ortodoncia', 'implantes', 'endodoncia'], source: 'persona', status: 'confirmado', confidence: 90 });
    await db.insert(seoContentPages).values([{ tenantId: T, projectId: P, url: 'https://dentallumbre.invalid/ortodoncia', urlHash: 'h1', title: 'Ortodoncia', pageType: 'transaccional', role: 'servicio', service: 'ortodoncia', clicks: 90 }]);
    await db.insert(findings).values([1, 2, 3].map((k) => ({ tenantId: T, projectId: P, kind: 'seo.striking_distance', severity: 'aviso', dedupeKey: `sd${k}`, url: `https://dentallumbre.invalid/p${k}`, query: `busqueda ${k}`, evidence: { posicion: 8, impresiones: 2000, clicsMes: 20 - k }, source: 'seo.mapa:gsc' })));
    await db.insert(seoJefeProposals).values({ tenantId: T, projectId: P, kind: 'ciclo', baseVersion: 1, status: 'pendiente', payload: {} });
    const doc = await buildStrategy(T, P);
    expect(doc.bets.map((b) => b.playbook)).toEqual(['paginas_servicio', 'refuerzo_al_alcance']);
    expect(doc.bets[0].topics.map((t) => t.keyword)).toEqual(['implantes', 'endodoncia']);
    expect(doc.hours.bets + doc.hours.reserve + doc.hours.recommendations).toBeLessThanOrEqual(30);
    expect(doc.bets[1].expect).toMatchObject({ mode: 'clics' });
    expect(doc.cost.aiUsd).toBeNull();
    expect(doc.bets.every((b) => b.topics.every((t) => t.week! >= doc.startsOn && t.week! <= doc.endsOn))).toBe(true);
    const id = await proposeStrategy(T, P, 'Prueba');
    expect((await db.select().from(seoJefeProposals).where(eq(seoJefeProposals.projectId, P)))[0].status).toBe('caducada');
    expect((await listOpenProposals(T)).map((x) => [x.id, x.projectId])).toEqual([[id, P]]);
    expect(await listOpenProposals(otherT)).toEqual([]);
  });

  it('pedir cambios y retocar: quita lo pedido, lo recuerda y dice lo que no sabe hacer', async () => {
    const first = (await openProposal(T, P))!;
    const r = await requestChanges(T, P, first.id, 'Enric', 'Quita la página de endodoncia. Sube el ritmo en verano');
    expect(r).toMatchObject({ applied: ['Página de endodoncia'], pending: 'Sube el ritmo en verano' });
    const second = (await openProposal(T, P))!;
    expect(second).toMatchObject({ id: r.id, status: 'cambios', decisionReason: expect.stringContaining('endodoncia') });
    expect(second.doc.bets.flatMap((b) => b.topics.map((t) => t.keyword))).not.toContain('endodoncia');
    await expect(approveStrategy(T, P, first.id, 'Enric')).rejects.toThrow(/más reciente/);
    const id = await editProposal(T, P, second.id, { type: 'quitar_apuesta', bet: 'refuerzo_al_alcance' }, 'Enric');
    const third = (await openProposal(T, P))!;
    expect(third.id).toBe(id);
    expect(third.doc.bets.map((b) => b.playbook)).not.toContain('refuerzo_al_alcance');
    // Lo quitado antes sigue quitado.
    expect(third.doc.bets.flatMap((b) => b.topics.map((t) => t.keyword))).not.toContain('endodoncia');
    const t = third.doc.bets[0].topics[0];
    await editProposal(T, P, id, { type: 'cambiar_tema', bet: third.doc.bets[0].key, topic: t.key, title: 'Página de blanqueamiento', keyword: 'blanqueamiento dental' }, 'Enric');
    expect((await openProposal(T, P))!.doc.bets[0].topics[0]).toMatchObject({ title: 'Página de blanqueamiento', keyword: 'blanqueamiento dental', week: t.week });
  });

  it('al aprobar se encarga el tema aprobado, no otro; el tema se puede cambiar antes de empezar', async () => {
    const p = (await openProposal(T, P))!;
    await db.update(projects).set({ monthlyHours: null }).where(eq(projects.id, P));
    await expect(approveStrategy(T, P, p.id, 'Enric')).rejects.toThrow(/horas/);
    await db.update(projects).set({ monthlyHours: '10' }).where(eq(projects.id, P));
    const { cycleId } = await approveStrategy(T, P, p.id, 'Enric');
    expect(cycleId).toBeTruthy();
    const slot = (await slotsOf(cycleId!)).find((s) => s.keyword === 'blanqueamiento dental')!;
    await expect(setTopic(T, P, slot.id, { title: 'Carillas', keyword: '' }, 'Jesús')).rejects.toThrow(/búsqueda/);
    await setTopic(T, P, slot.id, { title: 'Página de carillas', keyword: 'carillas dentales' }, 'Jesús', 'Lo pide el cliente');
    const v = (await versionsOf(cycleId!)).at(-1)!;
    expect(v).toMatchObject({ n: 2, kind: 'tema', reason: 'Lo pide el cliente', byName: 'Jesús' });
    expect(v.doc.bets[0].topics.map((t) => t.keyword)).toContain('carillas dentales');
    await materialize(T, P, 'Prueba');
    expect(h.briefs).toContainEqual(expect.objectContaining({ keyword: 'carillas dentales', newPage: true }));
    expect(h.briefs.map((b) => b.keyword)).not.toContain('blanqueamiento dental');
    await expect(setTopic(T, P, slot.id, { title: 'Tarde', keyword: 'tarde' }, 'Jesús')).rejects.toThrow(/encargado/);
  });

  it('un trabajo retirado mientras se encargan los demás no resucita ni crea encargo', async () => {
    const [p] = await db.insert(projects).values({ tenantId: T, name: 'A la vez', clientId: C, createdBy: U, service: 'seo', monthlyHours: '10' }).returning();
    const at = { tenantId: T, projectId: p.id };
    const [c] = await db.insert(seoCycles).values({ ...at, seq: 1, name: 'A la vez', startsOn: day(-7), endsOn: day(80), status: 'activo', approvalMode: 'automatico' }).returning();
    const line = async (playbook: string) => (await db.insert(seoCycleLines).values({ ...at, cycleId: c.id, playbook, technique: 'otro' }).returning())[0].id;
    const [tec, con] = [await line('cimientos'), await line('contenido_cadencia')];
    const mk = async (lineId: string, n: number, over: object) => (await db.insert(seoCycleSlots).values({ ...at, cycleId: c.id, lineId, dueWeek: day(1), n, title: `Trabajo ${n}`, role: 'tecnico', status: 'aprobado', ...over }).returning())[0].id;
    const [a, b] = [await mk(tec, 1, { topicKey: 'cimientos:web' }), await mk(tec, 2, { topicKey: 'cimientos:expediente' })];
    const get = async (id: string) => (await db.select().from(seoCycleSlots).where(eq(seoCycleSlots.id, id)))[0];
    const items = () => db.select().from(seoPlanItems).where(eq(seoPlanItems.projectId, p.id));
    const drop = (id: string) => db.update(seoCycleSlots).set({ status: 'saltado', skipReason: 'Apuesta retirada' }).where(eq(seoCycleSlots.id, id));

    // Si el encargo falla, el hueco vuelve a la cola.
    h.fail = true;
    expect((await materialize(T, p.id)).errores).toHaveLength(2);
    expect([(await get(a)).status, (await get(b)).status]).toEqual(['aprobado', 'aprobado']);
    h.fail = false;
    await db.delete(seoPlanItems).where(eq(seoPlanItems.projectId, p.id));
    await db.update(seoCycleSlots).set({ planItemId: null }).where(eq(seoCycleSlots.cycleId, c.id));

    // El segundo se retira mientras se encarga el primero, que ya consta como encargado.
    h.tasks.length = 0;
    h.during = async () => {
      expect((await get(a)).status).toBe('encargado');
      await drop(b);
    };
    expect(await materialize(T, p.id)).toMatchObject({ encargados: 1, errores: [] });
    expect(await get(a)).toMatchObject({ status: 'encargado', interventionSource: 'seo.plan' });
    expect(await get(b)).toMatchObject({ status: 'saltado', planItemId: null });
    expect(h.tasks).toHaveLength(1);
    expect(await items()).toHaveLength(1);

    // Retirado justo mientras se crea su propio encargo: sigue retirado y se avisa.
    const d = await mk(tec, 3, { topicKey: 'cimientos:revision' });
    h.during = async () => drop(d);
    const r = await materialize(T, p.id);
    h.during = null;
    expect(r.encargados).toBe(0);
    expect(r.errores[0]).toMatch(/se retiró mientras se encargaba/);
    expect((await get(d)).status).toBe('saltado');

    // Contenido: el brief que se estaba pidiendo se archiva y no queda suelto.
    const e = await mk(con, 1, { keyword: 'tema retirado', role: 'redactor' });
    h.duringBrief = () => drop(e);
    await materialize(T, p.id);
    h.duringBrief = null;
    expect(await get(e)).toMatchObject({ status: 'saltado', briefId: null });
    expect((await db.select().from(seoBriefs).where(eq(seoBriefs.projectId, p.id))).map((x) => x.status)).toEqual(['archivado']);

    // Una reserva que se quedó a medias vuelve a la cola y se encarga.
    const f = await mk(tec, 4, { topicKey: 'cimientos:contactos', status: 'encargado', interventionSource: 'reservando', updatedAt: new Date(Date.now() - 3_600_000) });
    expect((await materialize(T, p.id)).encargados).toBe(1);
    expect(await get(f)).toMatchObject({ status: 'encargado', interventionSource: 'seo.plan' });
  });

  it('la siguiente espera a que acabe la actual, se puede rechazar y arranca sola', async () => {
    const [active] = await db.select().from(seoCycles).where(and(eq(seoCycles.projectId, P), eq(seoCycles.status, 'activo')));
    await db.update(seoCycles).set({ endsOn: day(10) }).where(eq(seoCycles.id, active.id));
    const line = (await db.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, active.id)))[0];
    const id = await proposeStrategy(T, P, 'Brain', { kind: 'siguiente' });
    expect((await approveStrategy(T, P, id, 'Enric')).cycleId).toBeNull();
    expect(await openProposal(T, P)).toMatchObject({ id, waitingStart: true });
    await expect(proposeStrategy(T, P, 'Brain', { kind: 'siguiente' })).rejects.toThrow(/aprobada/);
    expect(await startWaiting(T, P)).toBeNull();
    await expect(rejectStrategy(T, P, id, 'Enric', 'no')).rejects.toThrow(/por qué/);
    await rejectStrategy(T, P, id, 'Enric', 'Mejor continuar lo que ya va');
    const bet = (await versionsOf(active.id)).at(-1)!.doc.bets[0];
    const next = await proposeStrategy(T, P, 'Brain', { kind: 'siguiente', carry: [{ lineId: line.id, bet }] }).catch((e) => e as StrategyError);
    expect(typeof next).toBe('string');
    await approveStrategy(T, P, next as string, 'Enric');
    await db.update(seoCycles).set({ startsOn: day(-95), endsOn: day(-3) }).where(eq(seoCycles.id, active.id));
    const started = await startWaiting(T, P);
    expect(started).toBeTruthy();
    expect(await startWaiting(T, P)).toBeNull();
    const rows = await db.select().from(seoCycles).where(eq(seoCycles.projectId, P));
    expect(rows.filter((r) => r.status === 'activo').map((r) => r.id)).toEqual([started]);
    expect(rows.find((r) => r.id === active.id)).toMatchObject({ status: 'cerrado' });
  });
});
