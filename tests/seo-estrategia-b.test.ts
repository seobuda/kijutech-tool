// Estrategia SEO · seguimiento, avisos, cambio de apuesta, relevo y pasada. Reglas con fechas fijas y base real con dos cuentas de
// prueba. Se simulan las piezas de otros (preparar propuestas, activar una apuesta y encargar): aquí se prueba cómo se usan.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, asc, eq, inArray } from 'drizzle-orm';

const h = vi.hoisted(() => ({
  role: null as string | null,
  tenant: '',
  userId: 0,
  builds: [] as unknown[],
  proposals: [] as { projectId: string; opts: { kind?: string; carry?: { lineId: string }[]; startsOn?: string } }[],
  materialized: [] as string[],
  waiting: null as string | null,
  failWaiting: '',
  newBet: null as unknown,
  failActivate: false,
  real: false
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock('@/lib/auth/permissions', async (orig) => {
  const m = await orig<typeof import('@/lib/auth/permissions')>();
  const LEVEL: Record<string, string[]> = { viewer: ['view'], editor: ['view', 'edit'], admin: ['view', 'edit', 'admin'] };
  return {
    ...m,
    requirePermission: async (need: string) => {
      if (!h.role || !LEVEL[h.role].includes(need)) throw new Error('Sin permiso');
      return { id: h.userId, tenantId: h.tenant, name: 'Ana', email: 'ana@kijutech.invalid' };
    }
  };
});
vi.mock('@/lib/seo/estrategia/propuesta', async (orig) => {
  const m = await orig<typeof import('@/lib/seo/estrategia/propuesta')>();
  return {
  ...m,
  buildStrategy: async (_t: string, _p: string, opts: unknown) => (h.builds.push(opts), { bets: h.newBet ? [h.newBet] : [] }),
  proposeStrategy: async (tenantId: string, projectId: string, by: string, opts: { kind?: 'siguiente'; startsOn?: string }) => {
    h.proposals.push({ projectId, opts });
    if (h.real) return m.proposeStrategy(tenantId, projectId, by, opts);
    const { db } = await import('@/lib/db/drizzle');
    const { seoStrategyProposals } = await import('@/lib/db/schema');
    const [r] = await db.insert(seoStrategyProposals).values({ tenantId, projectId, kind: opts.kind ?? 'inicial', status: 'pendiente', startsOn: opts.startsOn!, doc: { bets: [] } as never, createdBy: by, createdAt: new Date('2026-09-10T08:00:00Z') }).returning({ id: seoStrategyProposals.id });
    return r.id;
  }
  };
});
vi.mock('@/lib/seo/estrategia/aprobar', async (orig) => {
  const m = await orig<typeof import('@/lib/seo/estrategia/aprobar')>();
  return {
  ...m,
  startWaiting: async (_t: string, p: string) => {
    if (h.failWaiting === p) throw new Error('no arranca');
    return h.waiting;
  },
  activateBet: async (tx: { insert: (t: unknown) => { values: (v: unknown) => { returning: () => Promise<{ id: string }[]> } } }, i: { tenantId: string; projectId: string; cycleId: string; bet: { playbook: string; hours: number } }) => {
    if (h.real) return m.activateBet(tx as never, i as never);
    const { seoCycleLines } = await import('@/lib/db/schema');
    const [l] = await tx.insert(seoCycleLines).values({ tenantId: i.tenantId, projectId: i.projectId, cycleId: i.cycleId, playbook: i.bet.playbook, technique: 'contenido_nuevo', hoursBudget: String(i.bet.hours) }).returning();
    if (h.failActivate) throw new Error('fallo a mitad');
    return l.id;
  }
  };
});
vi.mock('@/lib/seo/estrategia/ciclos', async (orig) => ({ ...(await orig<object>()), materialize: async (_t: string, p: string) => (h.materialized.push(p), { encargados: 0, saltados: 0, hechos: 0, errores: [] }) }));

import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, findings, gscDaily, gscPages, gscProperties, projectAssets, projects, seoClientNeeds, seoCycles, seoCycleLines, seoCycleSlots, seoPlanItems, seoReviewPrograms, seoReviewReadings, seoStrategyAlerts, seoStrategyProposals, seoStrategyVersions, seoTaskEvents, seoTasks, tenants, users, type StrategyBet } from '@/lib/db/schema';
import { ensureGscPartition } from '@/lib/core/gsc';
import { listAlerts, raise, syncAlerts, syncUrgent } from '@/lib/seo/estrategia/avisos';
import { checkCauses, shouldChange, splitTasks, type CauseFacts, type ChangeInput } from '@/lib/seo/estrategia/cambio-rules';
import { decideChange, fitBet, openChange, proposeChange } from '@/lib/seo/estrategia/cambio';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { reviewNow, strategyPass } from '@/lib/seo/estrategia/pasada';
import { relayPass } from '@/lib/seo/estrategia/relevo';
import { decideChangeAction, markCheckedAction, reviewNowAction } from '@/lib/seo/estrategia/seguimiento-actions';
import { getActive, markChecked } from '@/lib/seo/estrategia/seguimiento';
import { addDays, alertsOf, dataAnswer, deadlines, doneAnswer, needsMoreTime, relayStep, resultAnswer, signalOf, weekOf, type ResultInput, type SlotFact, type WorkFact } from '@/lib/seo/estrategia/seguimiento-rules';
import { addVersion, currentDoc } from '@/lib/seo/estrategia/versiones';

const ok = { state: 'bien' as const, text: 'Datos al día.' };
const work = (over: Partial<WorkFact> = {}): WorkFact => ({ doneOn: '2026-07-01', isNew: false, hasPages: true, impressions: 100, position: 12, impressionsBefore: 100, positionBefore: 12, measured: null, ...over });
const input = (over: Partial<ResultInput> = {}): ResultInput => ({ kind: 'paginas', data: ok, works: [work()], own: null, byWeeks: [], readDays: 56, today: '2026-07-10', meanwhile: 'Sigue.', ...over });

describe('Seguimiento · las tres preguntas (reglas)', () => {
  it('datos: sin conectar, vacío, con retraso y al día', () => {
    const at = (connected: boolean, lastDate: string | null) => dataAnswer({ connected, lastDate, today: '2026-08-10' }).state;
    expect([at(false, null), at(true, null), at(true, '2026-08-04'), at(true, '2026-08-05')]).toEqual(['faltan', 'faltan', 'tarde', 'bien']);
  });
  it('hecho: cuenta lo que ya tocaba, avisa en la semana 4 y en la 6 dice que no se hace', () => {
    const slots = (done: number, n = 12): SlotFact[] => Array.from({ length: n }, (_, i) => ({ dueWeek: addDays('2026-07-06', i * 7), status: i < done ? 'hecho' : 'encargado', skipReason: null }));
    expect(weekOf('2026-07-06', '2026-07-27')).toBe(4);
    expect(doneAnswer(slots(0), '2026-07-20').state).toBe('en_marcha');
    expect(doneAnswer(slots(0), '2026-07-27').state).toBe('retraso');
    expect(doneAnswer(slots(1), '2026-07-27')).toMatchObject({ state: 'en_marcha', donePct: 33 });
    expect(doneAnswer(slots(2), '2026-08-10')).toMatchObject({ state: 'no_se_hace', donePct: 40 });
    expect(doneAnswer(slots(3), '2026-08-10')).toMatchObject({ state: 'en_marcha', donePct: 60 });
    expect(doneAnswer(slots(12), '2026-08-10').state).toBe('terminado');
    expect(doneAnswer(slots(0), '2026-07-01').state).toBe('sin_empezar');
  });
  it('hecho: saltar por decisión no penaliza; saltar por un fallo, sí', () => {
    const one = (skipReason: string): SlotFact[] => [{ dueWeek: '2026-07-06', status: 'hecho', skipReason: null }, { dueWeek: '2026-07-06', status: 'saltado', skipReason }];
    expect(doneAnswer(one('El cliente no lo quiere'), '2026-08-20')).toMatchObject({ donePct: 100, items: 1 });
    expect(doneAnswer(one('No se pudo encargar'), '2026-08-20')).toMatchObject({ donePct: 50, items: 2 });
  });
  it('resultado: sin datos no se juzga; sin trabajo hecho, tampoco', () => {
    expect(resultAnswer(input({ data: { state: 'tarde', text: 'Tarde.' }, today: '2027-01-01' }))).toMatchObject({ answer: { state: 'sin_juzgar' }, trigger: null });
    expect(resultAnswer(input({ works: [] })).answer.state).toBe('sin_juzgar');
  });
  it('resultado: «aún es pronto» dice cuándo y qué hacer', () => {
    const r = resultAnswer(input());
    expect(r.answer).toMatchObject({ state: 'pronto', checkOn: '2026-08-12', meanwhile: 'Sigue.' });
    expect(r.answer.text).toContain('12 ago');
  });
  it('resultado: sin señales a su plazo se dice; solo al doble hay motivo para cambiar', () => {
    expect(resultAnswer(input({ today: '2026-08-12' }))).toMatchObject({ answer: { state: 'sin_senal', checkOn: '2026-09-23' }, trigger: null });
    expect(resultAnswer(input({ today: '2026-09-23' }))).toMatchObject({ answer: { state: 'sin_senal' }, trigger: 'senales' });
    expect(resultAnswer(input({ works: [work({ position: 8 })], today: '2026-08-12' })).answer.state).toBe('buena_senal');
  });
  it('resultado: un contenido nuevo no falla antes de la semana 12, aunque se mida mal', () => {
    const nuevo = work({ isNew: true, impressions: 0, position: null, impressionsBefore: 0, positionBefore: null, measured: { days: 56, verdict: 'no_funciono', effectPct: -20 } });
    expect(deadlines([4], true)).toEqual({ first: 4, giveUp: 12 });
    expect(resultAnswer(input({ works: [nuevo], byWeeks: [4], today: '2026-09-15' })).trigger).toBeNull();
    expect(resultAnswer(input({ works: [nuevo], byWeeks: [4], today: '2026-09-23' })).trigger).toBe('resultado');
  });
  it('resultado: cada trabajo cuenta desde su fecha; lo reciente no pesa', () => {
    const r = resultAnswer(input({ works: [work({ position: 8 }), work({ doneOn: '2026-08-20' }), work({ doneOn: '2026-08-21' })], today: '2026-08-25' }));
    expect(r.answer).toMatchObject({ state: 'buena_senal' });
    expect(r.answer.text).toContain('Otros 2 son recientes');
    expect(resultAnswer(input({ works: [work({ measured: { days: 28, verdict: 'no_funciono', effectPct: -9 } })], today: '2026-08-05' })).trigger).toBeNull();
  });
  it('ficha y enlaces: su propio dato, nunca visitas; lo no medible se dice', () => {
    const own = { label: 'Webs que enlazan', unit: '', before: 10, after: 14, lowerBetter: false, asOf: '2026-08-01' };
    const r = resultAnswer(input({ kind: 'enlaces', own, today: '2026-08-20' }));
    expect(r.answer).toMatchObject({ state: 'buena_senal' });
    expect(r.answer.text).not.toMatch(/visita/i);
    expect(resultAnswer(input({ kind: 'mapa', own: null })).answer.state).toBe('no_medible');
    expect(resultAnswer(input({ kind: 'ninguna' })).answer.state).toBe('no_medible');
    expect(signalOf(work({ hasPages: false }))).toBeNull();
  });
  it('avisos: uno por motivo, y lo del cliente solo cuando vence', () => {
    const answers = { data: ok, done: { state: 'no_se_hace' as const, donePct: 20, doneItems: 1, items: 9, text: 'x' }, result: { state: 'sin_juzgar' as const, text: 'y', checkOn: null, meanwhile: null } };
    const a = alertsOf({ data: ok, bets: [{ lineId: 'l', title: 'Páginas', answers, trigger: null }], needs: [{ title: 'Fotos', dueOn: '2026-08-01', bet: null }, { title: 'Logo', dueOn: '2026-08-10', bet: null }], today: '2026-08-10' });
    expect(a.map((x) => [x.key, x.severity])).toEqual([['ejecucion:l', 'grave'], ['cliente:necesidades', 'aviso']]);
    expect(a[1].detail).not.toContain('Logo');
  });
});

const calm: CauseFacts = { today: '2026-10-01', since: '2026-07-01', updates: [], now: { clicks: 100, impressions: 1000, position: 10 }, prev: { clicks: 100, impressions: 1000, position: 10 }, yearNow: null, yearPrev: null, technical: [], lateNeeds: [], data: ok };
const blocked = (f: Partial<CauseFacts>) => checkCauses({ ...calm, ...f }).filter((c) => c.blocks).map((c) => c.cause);
describe('Cambio de apuesta (reglas)', () => {
  it('descarta seis causas y deja escrito qué miró', () => {
    const all = checkCauses(calm);
    expect(all).toHaveLength(6);
    expect(all.every((c) => !c.blocks && c.result.length > 10)).toBe(true);
    expect(all.find((c) => c.cause === 'Temporada')!.result).toContain('no se puede descartar');
  });
  it('cada causa frena por su cuenta', () => {
    expect(blocked({ updates: [{ title: 'Core', startsOn: '2026-08-20', endsOn: '2026-09-10' }] })).toEqual(['Actualización de Google']);
    expect(blocked({ updates: [{ title: 'Core', startsOn: '2026-07-10', endsOn: '2026-07-20' }] })).toEqual([]);
    expect(blocked({ now: { clicks: 70, impressions: 850, position: 14 }, yearNow: { clicks: 1, impressions: 70, position: 9 }, yearPrev: { clicks: 1, impressions: 100, position: 9 } })).toEqual(['Temporada']);
    expect(blocked({ technical: ['La web no responde'] })).toEqual(['Fallo técnico']);
    expect(blocked({ now: { clicks: 60, impressions: 600, position: 10 } })).toEqual(['Menos demanda']);
    expect(blocked({ now: { clicks: 60, impressions: 600, position: 15 } })).toEqual([]);
    expect(blocked({ lateNeeds: ['Fotos'] })).toEqual(['Retraso del cliente']);
    expect(blocked({ data: { state: 'tarde', text: 'Tarde.' } })).toEqual(['Datos incompletos']);
  });
  it('solo propone con el trabajo hecho, una vez por trimestre y sin insistir', () => {
    const base: ChangeInput = { today: '2026-09-01', endsOn: '2026-09-30', trigger: 'senales', donePct: 60, doneItems: 5, checks: checkCauses(calm), acceptedInCycle: false, openChange: false, keptOn: null };
    const p = (o: Partial<ChangeInput>) => shouldChange({ ...base, ...o }).propose;
    expect(p({})).toBe(true);
    expect([p({ trigger: null }), p({ donePct: 59 }), p({ acceptedInCycle: true }), p({ openChange: true }), p({ today: '2026-09-10' })]).toEqual([false, false, false, false, false]);
    expect([p({ keptOn: '2026-08-05' }), p({ keptOn: '2026-08-04' })]).toEqual([false, true]);
    expect(shouldChange({ ...base, checks: checkCauses({ ...calm, lateNeeds: ['Fotos'] }) })).toMatchObject({ propose: false, why: expect.stringContaining('Retraso del cliente') });
  });
  it('separa lo que se termina de lo que se cancela, y la nueva cabe en las horas que se liberan', () => {
    const t = (dueWeek: string, started: boolean) => ({ dueWeek, started });
    const r = splitTasks([t('2026-08-10', false), t('2026-08-17', false), t('2026-08-24', true), t('2026-08-24', false)], '2026-08-17');
    expect([r.finish.length, r.cancel.length]).toEqual([3, 1]);
    const bet = { hours: 12, topics: [1, 2, 3] } as unknown as StrategyBet;
    expect(fitBet(bet, 9)).toMatchObject({ hours: 8, topics: [1, 2] });
    expect(fitBet(bet, 3)).toBeNull();
  });
});

describe('Relevo (reglas)', () => {
  const at = (today: string, o: Partial<Parameters<typeof relayStep>[0]> = {}) => relayStep({ today, endsOn: '2026-09-30', extendedUntil: null, next: null, pendingWork: 3, ...o });
  it('propone 14 días antes, avisa a 7, prorroga una vez y cierra', () => {
    expect([at('2026-09-15').propose, at('2026-09-16').propose, at('2026-09-16', { next: 'pendiente' }).propose, at('2026-09-16', { next: 'rechazada' }).propose]).toEqual([false, true, false, false]);
    expect(at('2026-10-01')).toMatchObject({ propose: true, extend: true });
    expect(at('2026-09-22', { next: 'pendiente' }).alert).toBeNull();
    expect(at('2026-09-23', { next: 'pendiente' }).alert?.severity).toBe('aviso');
    expect(at('2026-10-01', { next: 'pendiente' })).toMatchObject({ extend: true, close: false, alert: { severity: 'grave' } });
    expect(at('2026-10-20', { next: 'pendiente', extendedUntil: '2026-10-28' })).toMatchObject({ extend: false, close: false });
    expect(at('2026-10-29', { next: 'pendiente', extendedUntil: '2026-10-28' })).toMatchObject({ extend: false, close: true });
    expect(at('2026-10-01', { next: 'pendiente', pendingWork: 0 })).toMatchObject({ extend: false, close: true });
    expect(at('2026-10-05', { next: 'aprobada', extendedUntil: '2026-10-28' })).toMatchObject({ close: true, alert: null });
  });
  it('sigue la apuesta empezada que necesita más tiempo, no la que no se hace ni la que falla', () => {
    const a = (done: string, result: string, doneItems = 3) => ({ data: ok, done: { state: done, donePct: 80, doneItems, items: 4, text: '' }, result: { state: result, text: '', checkOn: null, meanwhile: null } }) as Parameters<typeof needsMoreTime>[0];
    expect(needsMoreTime(a('en_marcha', 'pronto'), null)).toBe(true);
    expect(needsMoreTime(a('no_se_hace', 'pronto'), null)).toBe(false);
    expect(needsMoreTime(a('en_marcha', 'sin_senal'), 'senales')).toBe(false);
    expect(needsMoreTime(a('sin_empezar', 'sin_juzgar', 0), null)).toBe(false);
  });
});

// --- Base real ---------------------------------------------------------------------------------------------------------
const SLUGS = ['prueba-seo-estrategia-b1', 'prueba-seo-estrategia-b2'];
let T = '';
let T2 = '';
const START = '2026-07-06';
const END = '2026-09-30';
/** 4 semanas y pico antes del final: hay trabajo hecho en julio y ya pasó el doble del plazo de sus señales. */
const NOW = new Date('2026-08-31T09:00:00Z');
const bet = (playbook: string, title: string, over: Partial<StrategyBet> = {}): StrategyBet => ({ key: playbook, playbook, params: {}, title, why: '', evidence: [], how: [], brainDoes: '', personDoes: '', checkedBy: '', topics: [], hours: 20, expect: { mode: 'sin_base', metric: '', low: null, mid: null, high: null, unit: '', byDays: null, text: '', assumptions: [] }, signals: [{ what: 'x', metric: 'impresiones', byWeek: 4 }] as never, changeIf: '', masterItemId: null, carriedFrom: null, ...over });

async function cleanup() {
  const ts = await db.select({ id: tenants.id }).from(tenants).where(inArray(tenants.slug, SLUGS));
  const ids = ts.map((t) => t.id);
  if (ids.length) await db.delete(projects).where(inArray(projects.tenantId, ids));
  for (const { id } of ts) {
    await db.delete(gscProperties).where(eq(gscProperties.tenantId, id));
    await db.delete(clients).where(eq(clients.tenantId, id));
    await db.delete(users).where(eq(users.tenantId, id));
    await db.delete(tenants).where(eq(tenants.id, id));
  }
}
let seq = 0;
/** Un proyecto con una apuesta: `done` trabajos hechos a 6 de julio y 3 por hacer. Con `gsc`, datos diarios planos. */
async function seed(tenantId: string, o: { done?: number; gsc?: boolean; endsOn?: string } = {}) {
  const n = ++seq;
  const [c] = await db.insert(clients).values({ tenantId, name: `Cliente B${n}` }).returning();
  const [p] = await db.insert(projects).values({ tenantId, clientId: c.id, clientName: c.name, name: `Proyecto B${n}`, service: 'seo', status: 'active', createdBy: h.userId } as never).returning();
  const [cy] = await db.insert(seoCycles).values({ tenantId, projectId: p.id, seq: 1, name: 'T3', startsOn: START, endsOn: o.endsOn ?? END, status: 'activo', monthlyHours: '20' } as never).returning();
  const [l] = await db.insert(seoCycleLines).values({ tenantId, projectId: p.id, cycleId: cy.id, playbook: 'refuerzo_al_alcance', technique: 'reescritura', hoursBudget: '20' } as never).returning();
  const url = (i: number) => `https://b${n}.example.com/p${i}`;
  const item = async (i: number, status: string) => (await db.insert(seoPlanItems).values({ tenantId, projectId: p.id, planKey: `b:${i}`, title: `Trabajo ${i}`, description: 'x', technique: 'reescritura', estHours: '2', status, urls: [url(i)] } as never).returning())[0].id;
  const slots: { id: string; item: string | null; task: string | null }[] = [];
  const done = o.done ?? 4;
  for (let i = 0; i < done + 3; i++) {
    const kind = i < done ? 'hecho' : i === done + 2 ? 'aprobado' : 'encargado';
    const dueWeek = i < done ? START : addDays('2026-09-07', (i - done) * 7);
    const it = kind === 'aprobado' ? null : await item(i, kind === 'hecho' ? 'hecha' : 'aprobada');
    const [s] = await db.insert(seoCycleSlots).values({ tenantId, projectId: p.id, cycleId: cy.id, lineId: l.id, n: i, dueWeek, title: `Trabajo ${i}`, role: 'tecnico', estHours: '2', status: kind, planItemId: it, targetUrl: url(i), updatedAt: new Date('2026-07-06T10:00:00Z') } as never).returning();
    const task = it ? (await db.insert(seoTasks).values({ tenantId, projectId: p.id, dedupeKey: `plan:${it}`, origin: 'plan', originRef: it, title: `Trabajo ${i}`, why: 'x', gain: 'x', doneWhen: 'x', cycleLineId: l.id, status: kind === 'hecho' ? 'hecha' : 'pendiente', doneAt: kind === 'hecho' ? new Date('2026-07-06T10:00:00Z') : null } as never).returning())[0].id : null;
    slots.push({ id: s.id, item: it, task });
  }
  await db.transaction((tx) => addVersion(tx, { tenantId, projectId: p.id, cycleId: cy.id, kind: 'aprobada', doc: { bets: [bet('refuerzo_al_alcance', 'Reforzar páginas')], hours: { monthly: 20, total: 60, bets: 20, reserve: 10, recommendations: 0 }, goal: null, baseline: [] } as never, summary: 'Aprobada', by: 'Ana' }));
  if (o.gsc) {
    const [a] = await db.insert(clientAssets).values({ tenantId, clientId: c.id, kind: 'search_console', value: `sc-domain:b${n}.example.com` } as never).returning();
    await db.insert(projectAssets).values({ projectId: p.id, clientAssetId: a.id } as never);
    const [g] = await db.insert(gscProperties).values({ tenantId, clientAssetId: a.id, siteUrl: `sc-domain:b${n}.example.com`, kind: 'dominio', status: 'activa', firstDate: '2026-05-01', lastDate: '2026-08-29' } as never).returning();
    for (let i = 0; i < done; i++) {
      const [pg] = await db.insert(gscPages).values({ propertyId: g.id, url: url(i), urlHash: createHash('sha1').update(url(i)).digest('hex'), firstSeen: '2026-05-01' } as never).returning();
      const rows = [];
      for (let d = '2026-06-01'; d <= '2026-08-29'; d = addDays(d, 1)) rows.push({ propertyId: g.id, date: d, searchType: 1, device: 0, queryId: 0, pageId: pg.id, clicks: 1, impressions: 10, posSum: 120 });
      await db.insert(gscDaily).values(rows as never);
    }
  }
  return { projectId: p.id, clientId: c.id, cycleId: cy.id, lineId: l.id, slots };
}
const alertsFor = (projectId: string) => db.select().from(seoStrategyAlerts).where(eq(seoStrategyAlerts.projectId, projectId));
const versions = (cycleId: string) => db.select().from(seoStrategyVersions).where(eq(seoStrategyVersions.cycleId, cycleId)).orderBy(asc(seoStrategyVersions.n));

beforeAll(async () => {
  await cleanup();
  for (const m of ['2026-06-01', '2026-07-01', '2026-08-01']) await ensureGscPartition(m);
  const ts = await db.insert(tenants).values(SLUGS.map((slug) => ({ name: slug, slug })) as never).returning();
  T = ts.find((t) => t.slug === SLUGS[0])!.id;
  T2 = ts.find((t) => t.slug === SLUGS[1])!.id;
  const [u] = await db.insert(users).values({ tenantId: T, name: 'Ana', email: 'prueba-seo-estrategia-b@kijutech.invalid', passwordHash: 'x', role: 'admin' } as never).returning();
  h.userId = u.id;
});
afterAll(cleanup);
beforeEach(() => {
  Object.assign(h, { role: null, tenant: T, builds: [], proposals: [], materialized: [], waiting: null, failWaiting: '', newBet: bet('paginas_servicio', 'Páginas de servicio', { hours: 4 }), failActivate: false, real: false });
});

describe('Seguimiento con la base real', () => {
  it('responde a las tres preguntas y no enseña nada de otra cuenta', async () => {
    const s = await seed(T, { gsc: true });
    const a = (await getActive(T, s.projectId, NOW))!;
    expect(a).toMatchObject({ versionN: 1, weeks: 13, reserve: { hours: 10, done: 0 } });
    expect(a.week).toBe(weekOf(START, '2026-08-31'));
    expect(a.bets).toHaveLength(1);
    expect(a.bets[0]).toMatchObject({ title: 'Reforzar páginas', hoursPlanned: 14, hoursDone: 8, answers: { data: { state: 'bien' }, done: { state: 'en_marcha', donePct: 100, doneItems: 4 }, result: { state: 'sin_senal' } } });
    expect(a.bets[0].signals[0]).toMatchObject({ value: '0 de 4', ok: false });
    await expect(getActive(T2, s.projectId, NOW)).rejects.toBeInstanceOf(StrategyError);
  });
  it('sin Search Console no juzga', async () => {
    const s = await seed(T);
    expect((await getActive(T, s.projectId, NOW))!.bets[0].answers).toMatchObject({ data: { state: 'faltan' }, result: { state: 'sin_juzgar' } });
  });
  it('marcar comprobado: cierra hueco, propuesta y tarea una sola vez, y no lo que no se ha encargado', async () => {
    const s = await seed(T);
    const x = s.slots[4];
    const by = { name: 'Ana', userId: h.userId };
    await markChecked(T, s.projectId, x.id, by, 'Visto en la ficha', NOW);
    await markChecked(T, s.projectId, x.id, by, 'Otra vez', NOW);
    expect((await db.select().from(seoCycleSlots).where(eq(seoCycleSlots.id, x.id)))[0].status).toBe('hecho');
    expect((await db.select().from(seoPlanItems).where(eq(seoPlanItems.id, x.item!)))[0].status).toBe('hecha');
    expect((await db.select().from(seoTasks).where(eq(seoTasks.id, x.task!)))[0].status).toBe('verificada');
    expect(await db.select().from(seoTaskEvents).where(eq(seoTaskEvents.taskId, x.task!))).toHaveLength(1);
    await expect(markChecked(T, s.projectId, s.slots[6].id, by, '', NOW)).rejects.toThrow();
    await expect(markChecked(T2, s.projectId, s.slots[5].id, by, '', NOW)).rejects.toThrow();
  });
  it('versiones: numeradas y sin repetir número con dos a la vez', async () => {
    const s = await seed(T);
    const v = { tenantId: T, projectId: s.projectId, cycleId: s.cycleId, kind: 'orden' as const, doc: {} as never, summary: 'x', by: 'Ana' };
    expect((await Promise.all([1, 2].map(() => db.transaction((tx) => addVersion(tx, v))))).sort()).toEqual([2, 3]);
    expect((await currentDoc(T, s.cycleId))?.n).toBe(3);
    expect(await currentDoc(T2, s.cycleId)).toBeNull();
  });
});

describe('Avisos con la base real', () => {
  it('no se duplican, se resuelven solos y se reabren', async () => {
    const s = await seed(T);
    const a = { kind: 'datos' as const, key: 'datos', title: 'Faltan datos', detail: 'x' };
    await Promise.all([raise(T, s.projectId, a, NOW), raise(T, s.projectId, a, NOW)]);
    expect(await alertsFor(s.projectId)).toHaveLength(1);
    await syncAlerts(T, s.projectId, ['datos'], [], NOW);
    expect(await listAlerts(T, s.projectId)).toHaveLength(0);
    await raise(T, s.projectId, a, addDaysDate(NOW, 3));
    const [row] = await alertsFor(s.projectId);
    expect(row).toMatchObject({ status: 'abierta', resolvedAt: null });
    expect(row.createdAt.toISOString().slice(0, 10)).toBe('2026-09-03');
    await expect(raise(T2, s.projectId, a, NOW)).rejects.toThrow();
    expect(await listAlerts(T2, s.projectId)).toHaveLength(0);
  });
  it('reseñas paradas: una recomendación que se cierra sola', async () => {
    const s = await seed(T);
    await db.insert(seoReviewPrograms).values({ tenantId: T, projectId: s.projectId, startedOn: '2026-06-01', updatedBy: 'Ana' });
    const read = (takenOn: string, votes: number) => db.insert(seoReviewReadings).values({ tenantId: T, projectId: s.projectId, takenOn, votes, byName: 'Ana' } as never);
    for (const d of ['2026-06-01', '2026-07-15', '2026-08-25']) await read(d, 40);
    await reviewNow(T, s.projectId, NOW);
    expect((await listAlerts(T, s.projectId)).find((a) => a.kind === 'resenas')).toMatchObject({ severity: 'info' });
    await read('2026-08-30', 46);
    await reviewNow(T, s.projectId, NOW);
    expect((await listAlerts(T, s.projectId)).some((a) => a.kind === 'resenas')).toBe(false);
  });
  it('la web rota avisa al confirmarse y se cierra al arreglarse', async () => {
    const s = await seed(T);
    const [f] = await db.insert(findings).values({ tenantId: T, clientId: s.clientId, projectId: s.projectId, kind: 'seo.site_down', source: 'seo.vigilancia', dedupeKey: `b-${s.projectId}`, severity: 'critico', status: 'abierto', firstSeen: NOW, lastSeen: NOW } as never).returning();
    expect(await syncUrgent(T, s.projectId, { now: NOW })).toBe(0);
    expect(await syncUrgent(T, s.projectId, { confirmed: true, now: NOW })).toBe(1);
    expect((await listAlerts(T, s.projectId))[0]).toMatchObject({ kind: 'caida', severity: 'grave' });
    await db.update(findings).set({ status: 'resuelto' } as never).where(eq(findings.id, f.id));
    expect(await syncUrgent(T, s.projectId, { now: NOW })).toBe(0);
    expect(await listAlerts(T, s.projectId)).toHaveLength(0);
  });
});
const addDaysDate = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

describe('Cambio de apuesta con la base real', () => {
  it('Brain lo propone una sola vez, con las causas escritas y sin tocar el trabajo', async () => {
    const s = await seed(T, { gsc: true });
    await reviewNow(T, s.projectId, NOW);
    await reviewNow(T, s.projectId, NOW);
    const c = (await openChange(T, s.projectId))!;
    expect(c.change).toMatchObject({ costHours: 4, from: { title: 'Reforzar páginas' }, to: { title: 'Páginas de servicio' } });
    expect(c.change!.discarded).toHaveLength(6);
    expect([c.change!.tasksToFinish.length, c.change!.tasksToCancel.length]).toEqual([0, 2]);
    expect(await db.select().from(seoStrategyProposals).where(eq(seoStrategyProposals.projectId, s.projectId))).toHaveLength(1);
    expect(h.builds).toHaveLength(1);
    expect(h.builds[0]).toMatchObject({ exclude: ['refuerzo_al_alcance', 'cimientos'] });
    expect((await db.select().from(seoCycleLines).where(eq(seoCycleLines.id, s.lineId)))[0].status).toBe('activa');
    expect(await openChange(T2, s.projectId)).toBeNull();
  });
  it('no lo propone si el cliente nos debe algo: lo dice en el aviso', async () => {
    const s = await seed(T, { gsc: true });
    await db.insert(seoClientNeeds).values({ tenantId: T, projectId: s.projectId, cycleId: s.cycleId, needKey: 'fotos', title: 'Fotos', dueOn: '2026-08-01', byName: 'Brain' });
    await reviewNow(T, s.projectId, NOW);
    expect(await openChange(T, s.projectId)).toBeNull();
    expect((await listAlerts(T, s.projectId)).find((a) => a.kind === 'resultado')?.detail).toContain('Retraso del cliente');
  });
  it('aceptar con doble clic: un solo cambio, lo no empezado se cancela y lo empezado se termina', async () => {
    const s = await seed(T, { gsc: true });
    await db.insert(seoTaskEvents).values({ tenantId: T, taskId: s.slots[4].task!, kind: 'cliente', byName: 'Jesús' });
    await db.update(seoPlanItems).set({ requestUrl: 'https://app.clickup.com/t/x' }).where(inArray(seoPlanItems.id, [s.slots[4].item!, s.slots[5].item!]));
    const id = await proposeChange(T, s.projectId, s.lineId, 'Ana', { now: NOW });
    const r = await Promise.allSettled([1, 2].map(() => decideChange(T, s.projectId, id, true, 'Ana', null, NOW)));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const lines = await db.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, s.cycleId));
    expect(lines.map((l) => [l.playbook, l.status]).sort()).toEqual([['paginas_servicio', 'activa'], ['refuerzo_al_alcance', 'cancelada']]);
    expect(lines.find((l) => l.id === s.lineId)).toMatchObject({ closedAt: expect.any(Date), closeReason: expect.stringContaining('Apuesta retirada') });
    const slots = await db.select().from(seoCycleSlots).where(eq(seoCycleSlots.lineId, s.lineId)).orderBy(asc(seoCycleSlots.n));
    const [p] = await db.select().from(seoStrategyProposals).where(eq(seoStrategyProposals.id, id));
    expect([p.change!.tasksToFinish.map((x) => x.title), p.change!.tasksToCancel.map((x) => x.title)]).toEqual([['Trabajo 4'], ['Trabajo 5']]);
    // El encargo retirado sigue en ClickUp: se dice, no se cierra.
    expect(p.change!.what.match(/Hay 1 encargo abierto en ClickUp que cerrar a mano\./g)).toHaveLength(1);
    expect(r.flatMap((x) => (x.status === 'fulfilled' ? x.value.openRequests : []))).toEqual([{ title: 'Trabajo 5', url: 'https://app.clickup.com/t/x' }]);
    expect(slots.map((x) => x.status)).toEqual(['hecho', 'hecho', 'hecho', 'hecho', 'encargado', 'saltado', 'saltado']);
    expect((await db.select().from(seoTasks).where(eq(seoTasks.id, s.slots[5].task!)))[0].status).toBe('cerrada');
    expect((await versions(s.cycleId)).map((v) => v.kind)).toEqual(['aprobada', 'cambio']);
    expect((await currentDoc(T, s.cycleId))!.doc.bets.map((b) => b.playbook)).toEqual(['paginas_servicio']);
    expect((await getActive(T, s.projectId, NOW))!.bets.map((b) => [b.title, b.status])).toEqual(expect.arrayContaining([['Reforzar páginas', 'cancelada'], ['Páginas de servicio', 'activa']]));
    // Uno por trimestre.
    const again = await proposeChange(T, s.projectId, lines.find((l) => l.id !== s.lineId)!.id, 'Ana', { now: NOW });
    await expect(decideChange(T, s.projectId, again, true, 'Ana', null, NOW)).rejects.toThrow();
  });
  it('con la activación de verdad: la apuesta nueva entra con su trabajo ya aprobado', async () => {
    const s = await seed(T, { gsc: true });
    const topic = (k: string) => ({ key: k, title: `Página ${k}`, keyword: `servicio ${k}`, topicKey: null, targetUrl: null, findingIds: [], why: '', week: null });
    h.newBet = bet('paginas_servicio', 'Páginas de servicio', { hours: 5, topics: [topic('a'), topic('b')] });
    const id = await proposeChange(T, s.projectId, s.lineId, 'Ana', { now: NOW });
    h.real = true;
    await decideChange(T, s.projectId, id, true, 'Ana', null, NOW);
    const [line] = await db.select().from(seoCycleLines).where(and(eq(seoCycleLines.cycleId, s.cycleId), eq(seoCycleLines.status, 'activa')));
    const slots = await db.select().from(seoCycleSlots).where(eq(seoCycleSlots.lineId, line.id));
    expect(slots.map((x) => [x.title, x.status]).sort()).toEqual([['Página a', 'aprobado'], ['Página b', 'aprobado']]);
    expect(slots.every((x) => x.dueWeek >= '2026-08-31' && x.dueWeek <= END)).toBe(true);
  });
  it('si algo falla a mitad, no queda nada a medias', async () => {
    const s = await seed(T, { gsc: true });
    const id = await proposeChange(T, s.projectId, s.lineId, 'Ana', { now: NOW });
    h.failActivate = true;
    await expect(decideChange(T, s.projectId, id, true, 'Ana', null, NOW)).rejects.toThrow('fallo a mitad');
    expect(await db.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, s.cycleId))).toMatchObject([{ status: 'activa' }]);
    expect(await db.select().from(seoCycleSlots).where(and(eq(seoCycleSlots.lineId, s.lineId), eq(seoCycleSlots.status, 'saltado')))).toHaveLength(0);
    expect((await openChange(T, s.projectId))?.id).toBe(id);
  });
  it('«Seguir igual» exige motivo y calla cuatro semanas', async () => {
    const s = await seed(T, { gsc: true, endsOn: '2026-10-30' });
    await reviewNow(T, s.projectId, NOW);
    const id = (await openChange(T, s.projectId))!.id;
    await expect(decideChange(T, s.projectId, id, false, 'Ana', ' ', NOW)).rejects.toBeInstanceOf(StrategyError);
    await expect(decideChange(T2, s.projectId, id, false, 'Ana', 'Hay que esperar', NOW)).rejects.toThrow();
    await decideChange(T, s.projectId, id, false, 'Ana', 'Hay que esperar', NOW);
    await db.update(gscProperties).set({ lastDate: '2026-09-27' }).where(eq(gscProperties.siteUrl, (await getSite(s.projectId))));
    await reviewNow(T, s.projectId, addDaysDate(NOW, 1));
    expect(await openChange(T, s.projectId)).toBeNull();
  });
});
async function getSite(projectId: string): Promise<string> {
  const [r] = await db.select({ u: gscProperties.siteUrl }).from(gscProperties).innerJoin(projectAssets, eq(projectAssets.clientAssetId, gscProperties.clientAssetId)).where(eq(projectAssets.projectId, projectId));
  return r.u;
}

describe('Relevo y pasada con la base real', () => {
  it('propone la siguiente una vez, prorroga cuatro semanas y luego cierra', async () => {
    const s = await seed(T, { gsc: true });
    const at = (d: string) => relayPass(T, s.projectId, new Date(`${d}T09:00:00Z`));
    expect(await at('2026-09-10')).toMatchObject({ proposed: false });
    expect(await at('2026-09-16')).toMatchObject({ proposed: true });
    expect(await at('2026-09-16')).toMatchObject({ proposed: false });
    expect(h.proposals).toHaveLength(1);
    expect(h.proposals[0].opts).toMatchObject({ kind: 'siguiente', startsOn: '2026-10-01' });
    await at('2026-09-24');
    expect((await listAlerts(T, s.projectId)).map((a) => a.kind)).toEqual(['relevo']);
    expect(await at('2026-10-01')).toMatchObject({ extended: true });
    expect(await at('2026-10-02')).toMatchObject({ extended: false, closed: false });
    expect((await db.select().from(seoCycles).where(eq(seoCycles.id, s.cycleId)))[0].extendedUntil).toBe('2026-10-28');
    expect((await versions(s.cycleId)).map((v) => v.kind)).toEqual(['aprobada', 'prorroga']);
    expect(await at('2026-10-29')).toMatchObject({ closed: true });
    expect((await db.select().from(seoCycles).where(eq(seoCycles.id, s.cycleId)))[0].status).not.toBe('activo');
    await at('2026-10-30');
    expect((await listAlerts(T, s.projectId))[0]).toMatchObject({ kind: 'relevo', severity: 'grave' });
  });
  it('si se aprueba durante la prórroga, la anterior se cierra ya', async () => {
    const s = await seed(T);
    await relayPass(T, s.projectId, new Date('2026-09-16T09:00:00Z'));
    await relayPass(T, s.projectId, new Date('2026-10-01T09:00:00Z'));
    // Lo empezado que aún no se puede juzgar continúa desde su línea original.
    expect(h.proposals[0].opts.carry).toMatchObject([{ lineId: s.lineId }]);
    await db.update(seoStrategyProposals).set({ status: 'aprobada' }).where(eq(seoStrategyProposals.projectId, s.projectId));
    expect(await relayPass(T, s.projectId, new Date('2026-10-05T09:00:00Z'))).toMatchObject({ closed: true });
    expect(await listAlerts(T, s.projectId)).toHaveLength(0);
  });
  it('con la propuesta de verdad: queda una siguiente por decidir, sin crear trabajo', async () => {
    const s = await seed(T);
    h.real = true;
    expect(await relayPass(T, s.projectId, new Date('2026-09-16T09:00:00Z'))).toMatchObject({ proposed: true });
    const rows = await db.select().from(seoStrategyProposals).where(eq(seoStrategyProposals.projectId, s.projectId));
    expect(rows).toMatchObject([{ kind: 'siguiente', status: 'pendiente', startsOn: '2026-10-01', cycleId: null }]);
    expect(await db.select().from(seoCycles).where(eq(seoCycles.projectId, s.projectId))).toHaveLength(1);
  });
  it('la pasada: solo la cuenta pedida, sin clientes en pausa, y un fallo no para a los demás', async () => {
    const [a, b, off] = [await seed(T2), await seed(T2), await seed(T2)];
    await db.update(projects).set({ status: 'paused' } as never).where(eq(projects.id, off.projectId));
    expect(await strategyPass(T2, NOW)).toEqual({ projects: 2, failed: 0 });
    expect(h.materialized.sort()).toEqual([a.projectId, b.projectId].sort());
    // El relevo del primero falla: sus demás pasos y el otro proyecto siguen, y queda en el registro de errores.
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    h.failWaiting = a.projectId;
    h.materialized = [];
    expect(await strategyPass(T2, NOW)).toEqual({ projects: 2, failed: 1 });
    expect(err).toHaveBeenCalledWith('[seo] estrategia: relevo', a.projectId, 'no arranca');
    err.mockRestore();
    expect(h.materialized).toHaveLength(2);
    expect((await listAlerts(T2)).filter((x) => x.kind === 'datos')).toHaveLength(2);
  });
  it('permisos: decidir es de administrador; comprobar y revisar, de editor', async () => {
    const s = await seed(T);
    const NONE = '00000000-0000-0000-0000-000000000000';
    for (const role of [null, 'viewer', 'editor']) {
      h.role = role;
      expect((await decideChangeAction(s.projectId, NONE, true, '')).ok).toBe(false);
    }
    h.role = 'viewer';
    expect((await reviewNowAction(s.projectId)).ok).toBe(false);
    expect((await markCheckedAction(s.projectId, s.slots[4].id, '')).ok).toBe(false);
    h.role = 'editor';
    expect(await reviewNowAction(s.projectId)).toMatchObject({ ok: true });
    expect(await markCheckedAction(s.projectId, s.slots[4].id, 'Visto')).toMatchObject({ ok: true });
    h.tenant = T2;
    expect((await reviewNowAction(s.projectId)).ok).toBe(false);
  });
});
