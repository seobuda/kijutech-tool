// Estrategia SEO · pieza E (26 dic 2026): cierre, lectura a los seis meses, historial, aprendizaje y resumen para el cliente.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, interventions, projects, seoClientNeeds, seoCycleLines, seoCycles, seoCycleSlots, seoPlanItems, seoStrategyProposals, seoStrategyVersions, seoTasks, tenants, users, type StrategyBet, type StrategyDoc, type StrategyForecast } from '@/lib/db/schema';
import { lessons, MAX_PER_CLIENT, track, type Case } from '@/lib/seo/estrategia/aprendizaje-rules';
import { lessonsFor, trackRecord } from '@/lib/seo/estrategia/aprendizaje';
import { addMonths, againstForecast, closingSignal, judgeBet, readDate, realFor, realHours, workDone, type Judge } from '@/lib/seo/estrategia/cierre-rules';
import { closeCycle, readDue } from '@/lib/seo/estrategia/cierre';
import type { Verdict } from '@/lib/seo/estrategia/contrato';
import { compareStrategies, listPast, listVersions } from '@/lib/seo/estrategia/historial';
import { PLAYBOOKS, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { clientSummary } from '@/lib/seo/estrategia/resumen-cliente';
import { composeSummary } from '@/lib/seo/estrategia/resumen-cliente-rules';
import { addVersion } from '@/lib/seo/estrategia/versiones';
import { addDays, madridToday } from '@/lib/seo/tareas/rules';

const expectOf = (over: Partial<StrategyForecast> = {}): StrategyForecast => ({ mode: 'posiciones', metric: 'Páginas que suben de posición', low: 2, mid: 3, high: 4, unit: 'páginas', byDays: 56, text: 'Entre 2 y 4.', assumptions: [], ...over });
const item = (done: boolean, week = '2026-10-05', hours = 2) => ({ status: done ? 'hecho' : 'aprobado', hours, week, done, doneOn: done ? week : null });

describe('cierre y lectura (reglas)', () => {
  const j = (over: Partial<Judge> = {}): Judge => ({ technique: 'optimizar_al_alcance', work: { planned: 4, done: 4, pct: 100 }, measures: [], expected: expectOf(), real: null, matureDays: 120, own: null, ...over });
  const m = (verdict: string, days = 56, confounded = false) => ({ verdict, days, confounded });
  it('la lectura toca a los seis meses del inicio, no del final', () => {
    expect(addMonths('2026-08-31', 6)).toBe('2027-02-28');
    expect(readDate('2026-07-06', '2026-10-04')).toBe('2027-01-06');
    expect(readDate('2026-01-05', '2027-01-03')).toBe('2027-01-03');
  });
  it('sin trabajo suficiente no se juzga, aunque la medición sea buena', () => {
    expect(judgeBet(j({ work: { planned: 5, done: 2, pct: 59 }, measures: [m('funciono')] })).verdict).toBe('no_se_hizo');
    expect(judgeBet(j({ work: { planned: 5, done: 3, pct: 60 }, measures: [m('funciono'), m('funciono')] })).verdict).toBe('funciono');
  });
  it('en una apuesta retirada solo cuenta lo que ya tocaba', () => {
    const items = [item(true), item(true, '2026-10-12'), item(false, '2026-11-30'), item(false, '2026-12-07')];
    expect(workDone(items).pct).toBe(50);
    expect(workDone(items, '2026-11-01')).toEqual({ planned: 2, done: 2, pct: 100 });
    expect(workDone([])).toEqual({ planned: 0, done: 0, pct: 0 });
  });
  it('ficha y enlaces nunca se miden en visitas: enseñan su propio dato', () => {
    const v = judgeBet(j({ technique: PLAYBOOKS.local_ficha_resenas.technique, real: 99, own: 'En el mapa sale entre los tres primeros en 3 de 8 búsquedas.' }));
    expect(v.verdict).toBe('no_medible');
    expect(v.text).toMatch(/mapa/);
    expect(judgeBet(j({ technique: PLAYBOOKS.autoridad_enlaces.technique })).verdict).toBe('no_medible');
  });
  it('con dudas, no concluyente', () => {
    expect(judgeBet(j()).verdict).toBe('no_concluyente');
    expect(judgeBet(j({ measures: [m('funciono'), m('no_funciono')] })).verdict).toBe('no_concluyente');
    expect(judgeBet(j({ work: { planned: 9, done: 9, pct: 100 }, measures: [m('funciono')] })).verdict).toBe('no_concluyente');
    expect(judgeBet(j({ measures: [m('funciono', 56, true)] })).verdict).toBe('no_concluyente');
    // En páginas que ya existían, llegar a lo previsto no basta: puede ser cosa de toda la web.
    expect(judgeBet(j({ real: 4 })).verdict).toBe('no_concluyente');
    // Medido bien, pero sin nada de lo previsto: los datos se contradicen.
    expect(judgeBet(j({ measures: [m('funciono'), m('funciono')], real: 0 })).verdict).toBe('no_concluyente');
    expect(judgeBet(j({ measures: [m('no_funciono'), m('no_funciono'), m('no_funciono')] })).verdict).toBe('no_funciono');
  });
  it('el contenido nuevo no se da por fallido antes de 12 semanas', () => {
    const fresh = { technique: 'contenido_nuevo', expected: expectOf({ metric: 'Páginas nuevas que salen en Google' }) };
    expect(judgeBet(j({ ...fresh, real: 3 })).verdict).toBe('funciono');
    expect(judgeBet(j({ ...fresh, real: 0, matureDays: 83 })).verdict).toBe('no_concluyente');
    expect(judgeBet(j({ ...fresh, real: 0, matureDays: 84 })).verdict).toBe('no_funciono');
    expect(judgeBet(j({ ...fresh, measures: [m('no_funciono', 56), m('no_funciono', 56)] })).verdict).toBe('no_concluyente');
    // Un mínimo previsto de 0 no convierte «nada» en un éxito.
    expect(judgeBet(j({ ...fresh, expected: expectOf({ low: 0, mid: 1, high: 1 }), real: 0 })).verdict).toBe('no_funciono');
  });
  it('lo real se compara en la misma medida que lo previsto', () => {
    const row = (impressions: number, clicks: number, position: number | null) => ({ impressions, clicks, position });
    const before = [row(100, 5, 12), row(100, 5, 8)];
    const after = [row(150, 9, 9), row(90, 4, 8.2)];
    expect(realFor(expectOf(), { fresh: false, done: 2, before, after })).toBe(1);
    expect(realFor(expectOf({ mode: 'clics' }), { fresh: false, done: 2, before, after })).toBe(3);
    expect(realFor(expectOf({ mode: 'clics' }), { fresh: false, done: 2, before: null, after })).toBeNull();
    expect(realFor(expectOf(), { fresh: true, done: 2, before: null, after: [row(9, 0, 40), row(10, 0, 30)] })).toBe(1);
    expect(againstForecast(expectOf(), 1)).toBe('por_debajo');
    expect(againstForecast(expectOf(), 5)).toBe('por_encima');
    expect(againstForecast(expectOf({ low: null }), 5)).toBeNull();
  });
  it('horas reales solo si casi todas están apuntadas, y señales sin valorar', () => {
    expect(realHours([{ minutes: 90 }, { minutes: 30 }])).toBe(2);
    expect(realHours([{ minutes: 90 }, { minutes: null }])).toBeNull();
    expect(realHours([])).toBeNull();
    expect(closingSignal({ done: 0, planned: 3, technique: 'contenido_nuevo', stats: null, own: null })).toMatch(/Sin trabajo/);
    expect(closingSignal({ done: 1, planned: 3, technique: 'contenido_nuevo', stats: { pages: 1, seen: 1, impressions: 1, clicks: 2 }, own: null })).toBe('1 de 1 página sale en Google: 1 aparición y 2 visitas en 28 días.');
  });
});

describe('aprendizaje (reglas)', () => {
  const c = (clientId: string, verdict: Verdict, over: Partial<Case> = {}): Case => ({ clientId, playbook: 'refuerzo_al_alcance', verdict, readOn: '2026-06-01', sector: 'Reformas', monthlyHours: 10, ...over });
  const me = { sector: null, monthlyHours: null };
  it('nada con menos de cinco casos o de tres clientes', () => {
    expect(lessons([c('a', 'funciono'), c('a', 'funciono'), c('b', 'funciono'), c('c', 'funciono')], me, {})).toEqual([]);
    expect(lessons([c('a', 'funciono'), c('a', 'funciono'), c('b', 'funciono'), c('b', 'funciono')], me, {})).toEqual([]);
    expect(lessons([c('a', 'funciono'), c('a', 'funciono'), c('b', 'funciono'), c('b', 'no_funciono'), c('c', 'funciono')], me, { refuerzo_al_alcance: 'Refuerzo' })).toEqual([{ playbook: 'refuerzo_al_alcance', label: 'Refuerzo', cases: 5, clients: 3, worked: 4, notWorked: 1, filter: null, text: 'Suele funcionar: 4 de 5 casos de 3 clientes.' }]);
  });
  it('un cliente con muchas estrategias no domina, y lo no hecho o no medible no cuenta', () => {
    const many = Array.from({ length: 20 }, () => c('a', 'funciono'));
    expect(lessons([...many, c('b', 'no_funciono'), c('c', 'no_funciono')], me, {})).toEqual([]);
    const l = lessons([...many, c('b', 'no_funciono'), c('b', 'no_funciono'), c('c', 'no_funciono'), c('c', 'no_funciono')], me, {})[0];
    expect(l).toMatchObject({ cases: 6, worked: MAX_PER_CLIENT, notWorked: 4 });
    expect(l.text).toMatch(/^No suele funcionar/);
    expect(lessons([c('a', 'funciono'), c('a', 'funciono'), c('b', 'funciono'), c('c', 'no_se_hizo'), c('d', 'no_medible')], me, {})).toEqual([]);
  });
  it('el sector filtra solo si aún quedan casos', () => {
    const cases = ['a', 'b', 'c'].flatMap((x) => [c(x, 'funciono'), c(x, 'funciono')]).concat(['d', 'e', 'f'].flatMap((x) => [c(x, 'no_funciono', { sector: 'Clínica', monthlyHours: 30 }), c(x, 'no_funciono', { sector: 'Clínica', monthlyHours: 30 })]));
    expect(lessons(cases, { sector: 'reformas ', monthlyHours: 12 }, {})[0]).toMatchObject({ cases: 6, worked: 6, filter: 'mismo sector y tamaño' });
    expect(lessons(cases, { sector: 'Abogados', monthlyHours: 30 }, {})[0]).toMatchObject({ notWorked: 6, filter: 'tamaño parecido' });
    expect(lessons(cases, { sector: 'Abogados', monthlyHours: 4 }, {})[0]).toMatchObject({ cases: 12, filter: null });
  });
  it('previsto frente a real y acierto de los consejos', () => {
    const row = (verdict: Verdict, real: number | null, advice: string | null) => ({ clientId: 'a', verdict, expected: expectOf(), real, advice });
    const t = track([...Array.from({ length: 4 }, () => row('funciono', 3, 'Suele funcionar: 5 de 6 casos')), row('no_funciono', 1, 'Suele funcionar: 5 de 6 casos'), row('no_se_hizo', 3, 'Suele funcionar: 5 de 6')]);
    expect(t.forecast).toMatchObject({ cases: 5, within: 4, below: 1, above: 0 });
    expect(t.advice).toMatchObject({ cases: 5, hits: 4 });
    expect(track([]).forecast.text).toMatch(/Aún pocos casos/);
  });
});

describe('resumen para el cliente (reglas)', () => {
  const base = { client: 'Cliente', startsOn: '2026-10-05', endsOn: '2027-01-03', finished: false, goal: { title: 'De 14 a 18-22 solicitudes', provisional: false }, bets: [{ title: 'Páginas de servicio', done: 1, planned: 3, signal: 'Aún sin datos de Google de estas páginas.' }], needs: ['Acceso a la web'], reviews: null };
  it('cuenta lo hecho y lo que falta sin prometer', () => {
    const t = composeSummary(base);
    expect(t).toContain('1 de 3 trabajos terminados');
    expect(t).toContain('no una garantía');
    expect(t).toContain('- Acceso a la web');
    expect(t).not.toMatch(/\$|€|\bh\b|horas/);
  });
  it('un objetivo provisional no se presenta como acordado y no se queda en blanco', () => {
    const t = composeSummary({ ...base, goal: { title: 'Provisional', provisional: true }, bets: [{ ...base.bets[0], done: 0 }], needs: [] });
    expect(t).not.toContain('Provisional');
    expect(t).toContain('Todavía no hay trabajos terminados');
  });
});

describe('contra la base', () => {
  const today = madridToday();
  const now = new Date();
  const monday = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
  let tA = '';
  let tB = '';
  const made: string[] = [];
  const author = new Map<string, number>();
  const project = async (tenantId: string, name: string, sector = 'Reformas') => {
    const [c] = await db.insert(clients).values({ tenantId, name, businessType: sector }).returning();
    const [p] = await db.insert(projects).values({ tenantId, name: `SEO ${name}`, clientId: c.id, createdBy: author.get(tenantId)!, service: 'seo', monthlyHours: '10.0' }).returning();
    return { id: p.id, clientId: c.id };
  };
  const bet = (playbook: PlaybookKey, over: Partial<StrategyBet> = {}): StrategyBet => ({ key: playbook, playbook, params: {}, title: `Apuesta ${PLAYBOOKS[playbook].label}`, why: 'x', evidence: [], how: [], brainDoes: '', personDoes: '', checkedBy: '', topics: [], hours: 6, expect: expectOf(), signals: [], changeIf: '', masterItemId: null, carriedFrom: null, ...over });
  const docFor = (name: string, startsOn: string, bets: StrategyBet[], learning: StrategyDoc['learning'] = []): StrategyDoc => ({ schema: 1, name, startsOn, endsOn: addDays(startsOn, 90), months: 3, caseKey: 'crecer', caseWhy: '', summary: '', goal: { objectiveId: null, provisional: false, title: `Objetivo de ${name}`, kpiKey: null, baseline: null, low: null, target: null, high: null, dueOn: null }, baseline: [{ key: 'clics', label: 'Visitas desde Google al mes', value: 40, unit: 'clics', asOf: startsOn }], bets, spare: [], not: [], areas: [], needs: [], risks: [], changeIf: [], recommendations: [], hours: { monthly: 10, total: 30, bets: 6, reserve: 9, recommendations: 0 }, cost: { aiUsd: 1.23, dataUsd: 4.56, note: 'secreto' }, learning, generatedAt: now.toISOString() });
  type Line = { playbook: PlaybookKey; done: number; total: number; measured?: string; carriedFrom?: string; expect?: StrategyForecast };
  async function strategy(tenantId: string, p: { id: string; clientId: string }, o: { seq: number; startsOn: string; status: string; lines: Line[]; doc?: boolean; closedAt?: Date; learning?: StrategyDoc['learning'] }) {
    const name = `Trimestre ${o.seq}`;
    const [c] = await db.insert(seoCycles).values({ tenantId, projectId: p.id, seq: o.seq, name, startsOn: o.startsOn, endsOn: addDays(o.startsOn, 90), status: o.status, monthlyHours: '10.0', closedAt: o.closedAt ?? null, readDueOn: addDays(o.startsOn, 180) }).returning();
    const ids: string[] = [];
    for (const [sort, l] of o.lines.entries()) {
      const technique = PLAYBOOKS[l.playbook].technique;
      const [line] = await db.insert(seoCycleLines).values({ tenantId, cycleId: c.id, projectId: p.id, playbook: l.playbook, technique, hoursBudget: '6.0', sort, carriedFrom: l.carriedFrom ?? null }).returning();
      ids.push(line.id);
      for (let n = 1; n <= l.total; n++) {
        const done = n <= l.done;
        const [i] = await db.insert(seoPlanItems).values({ tenantId, projectId: p.id, planKey: `e:${randomUUID()}`, title: `Trabajo ${n}`, description: 'x', technique, status: done ? 'hecha' : 'aprobada', priority: 2, estHours: '2.0', urls: [`https://e-${p.id.slice(0, 6)}.example/${n}`] }).returning();
        await db.insert(seoCycleSlots).values({ tenantId, cycleId: c.id, lineId: line.id, projectId: p.id, dueWeek: addDays(o.startsOn, 7 * n), n, title: `Trabajo ${n}`, role: 'tecnico', estHours: '2.0', status: done ? 'hecho' : 'aprobado', planItemId: i.id });
        if (done && l.measured) await db.insert(interventions).values({ tenantId, clientId: p.clientId, projectId: p.id, domain: 'seo', technique, source: 'seo.plan', sourceRef: i.id, status: 'hecha', doneAt: new Date(`${addDays(o.startsOn, 7 * n)}T10:00:00Z`), hypothesis: { windowDays: 56 }, outcome: { verdict: l.measured, checkpoints: [{ days: 56, verdict: l.measured, valid: true, confounders: [] }] } });
      }
    }
    if (o.doc !== false) await db.transaction((tx) => addVersion(tx, { tenantId, projectId: p.id, cycleId: c.id, kind: 'aprobada', doc: docFor(name, o.startsOn, o.lines.map((l) => bet(l.playbook, l.expect ? { expect: l.expect } : {})), o.learning), summary: 'Aprobada', by: 'Enric' }));
    return { id: c.id, lines: ids };
  }

  beforeAll(async () => {
    for (const n of ['A', 'B']) made.push((await db.insert(tenants).values({ name: `Estrategia E ${n}`, slug: `est-e-${n.toLowerCase()}-${randomUUID().slice(0, 8)}` }).returning())[0].id);
    [tA, tB] = made;
    for (const t of made) author.set(t, (await db.insert(users).values({ tenantId: t, name: 'Prueba E', email: `e-${randomUUID()}@prueba.invalid`, passwordHash: 'x' }).returning())[0].id);
  });
  afterAll(async () => {
    await db.delete(projects).where(inArray(projects.tenantId, made));
    await db.delete(users).where(inArray(users.tenantId, made));
    await db.delete(tenants).where(inArray(tenants.id, made));
  });

  it('cierra una vez, guarda lo hecho y salta lo que no se encargó', async () => {
    const p = await project(tA, 'Cierre');
    const s = await strategy(tA, p, { seq: 1, startsOn: monday(addDays(today, -98)), status: 'activo', lines: [{ playbook: 'refuerzo_al_alcance', done: 2, total: 3 }] });
    await db.insert(seoClientNeeds).values({ tenantId: tA, projectId: p.id, cycleId: s.id, needKey: 'acceso', title: 'Acceso a la web', byName: 'Brain' });
    await db.insert(seoTasks).values({ tenantId: tA, projectId: p.id, dedupeKey: 'e:1', origin: 'plan', title: 'x', why: 'x', gain: 'x', doneWhen: 'x', status: 'verificada', cycleLineId: s.lines[0], actualMinutes: 90 });
    const next = docFor('Trimestre 2', today, [bet('refuerzo_al_alcance', { carriedFrom: s.lines[0] })]);
    await db.insert(seoStrategyProposals).values({ tenantId: tA, projectId: p.id, kind: 'siguiente', startsOn: today, doc: next });
    await expect(closeCycle(tB, s.id, now)).rejects.toThrow(/no encontrada/);
    // Dos a la vez: un solo cierre.
    const [r, r2] = await Promise.all([closeCycle(tA, s.id, now), closeCycle(tA, s.id, now)]);
    expect(r2).toEqual(r);
    expect(r).toMatchObject({ closedOn: today, hoursPlanned: 6, hoursReal: 1.5, pendingClient: ['Acceso a la web'], carried: ['Apuesta Refuerzo de lo que está cerca'] });
    expect(r.bets).toEqual([expect.objectContaining({ done: 2, planned: 3 })]);
    expect(r.figures[0]).toMatchObject({ end: null, start: { value: 40 } });
    const [c] = await db.select().from(seoCycles).where(eq(seoCycles.id, s.id));
    expect(c.status).toBe('cerrado');
    expect(c.readDueOn).toBe(addMonths(c.startsOn, 6));
    expect(await db.select().from(seoCycleSlots).where(and(eq(seoCycleSlots.cycleId, s.id), eq(seoCycleSlots.status, 'saltado')))).toHaveLength(1);
    expect(await db.select().from(seoStrategyVersions).where(and(eq(seoStrategyVersions.cycleId, s.id), eq(seoStrategyVersions.kind, 'cierre')))).toHaveLength(1);
    expect(await closeCycle(tA, s.id, addDaysDate(5))).toEqual(r);
    // Aún no toca la lectura.
    expect(await readDue(tA, p.id, now)).toEqual({ closed: 0, read: 0 });
    // El resumen es de esta cuenta y no lleva costes ni horas.
    const text = await clientSummary(tA, p.id, now);
    expect(text).toContain('Acceso a la web');
    expect(text).toContain('Mejorar páginas que ya están cerca de los primeros puestos');
    expect(text).not.toMatch(/1,23|4,56|secreto|horas/);
    await expect(clientSummary(tB, p.id, now)).rejects.toThrow(/no encontrado/);
  });
  const addDaysDate = (n: number) => new Date(now.getTime() + n * 86_400_000);
  it('no cierra antes de tiempo ni una cancelada', async () => {
    const p = await project(tA, 'Pronto');
    const s = await strategy(tA, p, { seq: 1, startsOn: monday(addDays(today, -98)), status: 'activo', lines: [{ playbook: 'refuerzo_al_alcance', done: 0, total: 1 }] });
    await db.update(seoCycles).set({ extendedUntil: addDays(today, 3) }).where(eq(seoCycles.id, s.id));
    await expect(closeCycle(tA, s.id, now)).rejects.toThrow(/no ha terminado/);
    await db.update(seoCycles).set({ status: 'cancelado' }).where(eq(seoCycles.id, s.id));
    await expect(closeCycle(tA, s.id, now)).rejects.toThrow(/no se puede cerrar/);
  });
  it('pone al día una cerrada sin informe ni documento, la lee una vez y da un veredicto por apuesta', async () => {
    const p = await project(tA, 'Lectura');
    const s = await strategy(tA, p, { seq: 1, startsOn: monday(addDays(today, -200)), status: 'cerrado', closedAt: new Date(`${addDays(today, -105)}T10:00:00Z`), doc: false, lines: [{ playbook: 'refuerzo_al_alcance', done: 3, total: 3, measured: 'funciono' }, { playbook: 'contenido_cadencia', done: 1, total: 4 }, { playbook: 'autoridad_enlaces', done: 2, total: 2 }] });
    expect(await readDue(tB, p.id, now)).toEqual({ closed: 0, read: 0 });
    expect(await readDue(tA, p.id, now)).toEqual({ closed: 1, read: 1 });
    expect(await readDue(tA, p.id, now)).toEqual({ closed: 0, read: 0 });
    const lines = await db.select().from(seoCycleLines).where(eq(seoCycleLines.cycleId, s.id)).orderBy(seoCycleLines.sort);
    expect(lines.map((l) => l.verdict)).toEqual(['funciono', 'no_se_hizo', 'no_medible']);
    const [past] = await listPast(tA, p.id);
    expect(past).toMatchObject({ status: 'leido', goal: null, readDueOn: null });
    expect(past.close!.closedOn).toBe(addDays(today, -105));
    expect(past.bets.map((b) => b.verdict)).toEqual(['funciono', 'no_se_hizo', 'no_medible']);
    expect((await listVersions(tA, p.id)).map((v) => v.kind).sort()).toEqual(['cierre', 'lectura']);
    await expect(listPast(tB, p.id)).rejects.toThrow(/no encontrado/);
    await expect(listVersions(tB, p.id)).rejects.toThrow(/no encontrado/);
  });
  it('una apuesta que continúa se lee con su previsión y su trabajo originales, y es un solo caso', async () => {
    const p = await project(tA, 'Continúa');
    const first = await strategy(tA, p, { seq: 1, startsOn: monday(addDays(today, -300)), status: 'cerrado', closedAt: new Date(`${addDays(today, -205)}T10:00:00Z`), lines: [{ playbook: 'refuerzo_al_alcance', done: 2, total: 2, measured: 'funciono', expect: expectOf({ low: 7, mid: 8, high: 9 }) }] });
    const second = await strategy(tA, p, { seq: 2, startsOn: monday(addDays(today, -200)), status: 'cerrado', closedAt: new Date(`${addDays(today, -105)}T10:00:00Z`), lines: [{ playbook: 'refuerzo_al_alcance', done: 1, total: 1, carriedFrom: first.lines[0], expect: expectOf({ low: 1, mid: 1, high: 1 }) }] });
    expect(await readDue(tA, p.id, now)).toEqual({ closed: 2, read: 2 });
    const past = await listPast(tA, p.id);
    expect(past.find((x) => x.cycleId === second.id)!.read!.bets[0]).toMatchObject({ verdict: 'funciono', expected: { low: 7 } });
    const cmp = await compareStrategies(tA, p.id, first.id, second.id);
    expect(cmp.rows.find((r) => r.label === 'Objetivo')).toEqual({ label: 'Objetivo', a: 'Objetivo de Trimestre 1', b: 'Objetivo de Trimestre 2' });
    expect(JSON.stringify(cmp)).not.toMatch(/1[.,]23|4[.,]56|secreto/);
    await expect(compareStrategies(tB, p.id, first.id, second.id)).rejects.toThrow(/no encontrada/);
    await expect(compareStrategies(tA, p.id, first.id, first.id)).rejects.toThrow(/distintas/);
  });
  it('aprende solo de su cuenta y no filtra ningún nombre', async () => {
    const names = ['Zorzal Privado', 'Quimera Privada', 'Nenúfar Privado'];
    const read = async (tenantId: string, name: string, seqs: number[], measured: string) => {
      const p = await project(tenantId, name, 'Sector de prueba');
      for (const seq of seqs) await strategy(tenantId, p, { seq, startsOn: monday(addDays(today, -400 + seq * 95)), status: 'cerrado', closedAt: new Date(`${addDays(today, -300 + seq * 95)}T10:00:00Z`), lines: [{ playbook: 'enlazado_interno', done: 2, total: 2, measured }], learning: [{ bet: 'enlazado_interno', text: 'Suele funcionar: 5 de 5 casos.', cases: 5, clients: 3 }] });
      await readDue(tenantId, p.id, now);
      return p;
    };
    // En la otra cuenta hay casos de sobra: no deben contar aquí.
    for (const n of names) await read(tB, n, [1, 2], 'no_funciono');
    const mine = await project(tA, 'Quien pregunta', 'Sector de prueba');
    const only = async () => (await lessonsFor(tA, mine.id)).filter((l) => l.playbook === 'enlazado_interno');
    expect(await only()).toEqual([]);
    await read(tA, 'Uno Privado', [1, 2], 'funciono');
    await read(tA, 'Dos Privado', [1, 2], 'funciono');
    expect(await only()).toEqual([]);
    await read(tA, 'Tres Privado', [1], 'funciono');
    const [l] = await only();
    expect(l).toMatchObject({ cases: 5, clients: 3, worked: 5, notWorked: 0, filter: 'mismo sector y tamaño' });
    expect(JSON.stringify(l)).not.toMatch(/Privad|\.example|https?:|[0-9a-f]{8}-/);
    await expect(lessonsFor(tB, mine.id)).rejects.toThrow(/no encontrado/);
    expect((await trackRecord(tA)).advice).toMatchObject({ cases: 5, hits: 5 });
    expect((await trackRecord(tB)).advice).toMatchObject({ cases: 6, hits: 0 });
  }, 60_000);
});
