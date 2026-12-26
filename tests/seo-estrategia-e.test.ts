// Estrategia SEO · pieza E (26 dic 2026): cierre, lectura a los seis meses, historial, aprendizaje y resumen para el cliente.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clients, gscDaily, gscDailyTotals, gscPages, gscProperties, gscQueries, interventions, projectAssets, projects, seoClientNeeds, seoCycleLines, seoCycles, seoCycleSlots, seoPlanItems, seoStrategyProposals, seoStrategyVersions, seoTasks, tenants, users, type StrategyBet, type StrategyDoc, type StrategyForecast } from '@/lib/db/schema';
import { ensureGscPartition } from '@/lib/core/gsc';
import { textHash } from '@/lib/core/gsc-rules';
import { lessons, MAX_PER_CLIENT, track, type Case } from '@/lib/seo/estrategia/aprendizaje-rules';
import { lessonsFor, trackRecord } from '@/lib/seo/estrategia/aprendizaje';
import { addMonths, againstForecast, closingSignal, judgeBet, readDate, realFor, realHours, joinQuarters, sameTopic, sumForecasts, workDone, type Judge } from '@/lib/seo/estrategia/cierre-rules';
import { closeCycle, readDue } from '@/lib/seo/estrategia/cierre';
import type { Verdict } from '@/lib/seo/estrategia/contrato';
import { compareStrategies, listPast, listVersions } from '@/lib/seo/estrategia/historial';
import { PLAYBOOKS, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { clientSummary } from '@/lib/seo/estrategia/resumen-cliente';
import { composeSummary } from '@/lib/seo/estrategia/resumen-cliente-rules';
import { MIN_JUDGED } from '@/lib/seo/estrategia/seguimiento-rules';
import { addVersion } from '@/lib/seo/estrategia/versiones';
import { addDays, madridToday } from '@/lib/seo/tareas/rules';

const expectOf = (over: Partial<StrategyForecast> = {}): StrategyForecast => ({ mode: 'posiciones', metric: 'Páginas que suben de posición', low: 2, mid: 3, high: 4, unit: 'páginas', byDays: 56, text: 'Entre 2 y 4.', assumptions: [], ...over });
const item = (done: boolean, week = '2026-10-05', hours = 2) => ({ status: done ? 'hecho' : 'aprobado', hours, week, done, doneOn: done ? week : null, skip: null as string | null });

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
  it('lo saltado porque ya no hacía falta no cuenta; lo que no dio tiempo o falló, sí', () => {
    const skip = (reason: string, week = '2026-10-12') => ({ ...item(false, week), status: 'saltado', skip: reason });
    expect(workDone([item(true), skip('Ya no hace falta: la página ya está bien'), skip('Ya no hace falta')])).toEqual({ planned: 1, done: 1, pct: 100 });
    expect(workDone([item(true), skip('La estrategia terminó antes de hacerlo')]).pct).toBe(50);
    expect(workDone([item(true), skip('No se pudo encargar')]).pct).toBe(50);
    // Al retirar una apuesta, lo que ya tocaba y no se hizo sigue contando; lo que aún no tocaba, no.
    expect(workDone([item(true), skip('Apuesta retirada: x'), skip('Apuesta retirada: x', '2026-12-07')], '2026-11-01').pct).toBe(50);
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
  it('con un solo cambio medido no se decide; con dos que coinciden, sí (el mismo mínimo que el seguimiento)', () => {
    const one = (done: number, verdict: string) => judgeBet(j({ work: { planned: done, done, pct: 100 }, measures: [m(verdict)] })).verdict;
    for (const done of [1, 2, 3]) for (const v of ['funciono', 'no_funciono']) expect(one(done, v), `${v} ${done}`).toBe('no_concluyente');
    for (const v of ['funciono', 'no_funciono']) {
      expect(judgeBet(j({ measures: Array.from({ length: MIN_JUDGED }, () => m(v)) })).verdict).toBe(v);
      // Dos claros entre cinco medidos no son la mitad: el seguimiento tampoco lo da por bueno ni por malo.
      expect(judgeBet(j({ measures: [m(v), m(v), m('no_concluyente'), m('no_concluyente'), m('no_concluyente')] })).verdict).toBe('no_concluyente');
    }
  });
  it('una sola página nueva tampoco decide, ni para bien ni para mal', () => {
    const fresh = (done: number, real: number, low: number) => judgeBet(j({ technique: 'contenido_nuevo', work: { planned: done, done, pct: 100 }, expected: expectOf({ low, mid: low + 1, high: low + 2 }), real })).verdict;
    expect(fresh(1, 1, 1)).toBe('no_concluyente');
    expect(fresh(1, 0, 1)).toBe('no_concluyente');
    expect(fresh(4, 1, 1)).toBe('no_concluyente');
    expect(fresh(2, 1, 3)).toBe('no_concluyente');
    expect(fresh(2, 2, 1)).toBe('funciono');
    expect(fresh(2, 0, 1)).toBe('no_funciono');
    // En visitas, una sola página tampoco basta.
    expect(judgeBet(j({ technique: 'contenido_nuevo', work: { planned: 1, done: 1, pct: 100 }, expected: expectOf({ mode: 'clics', low: 10, mid: 20, high: 30 }), real: 25 })).verdict).toBe('no_concluyente');
    // Una medición suelta no tapa lo que dicen las páginas.
    expect(judgeBet(j({ technique: 'contenido_nuevo', work: { planned: 2, done: 2, pct: 100 }, measures: [m('funciono', 90)], real: 2 })).verdict).toBe('funciono');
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
  it('previsiones de varios trimestres: se suman si miden lo mismo; si no, no hay rango', () => {
    expect(sumForecasts([expectOf(), expectOf({ low: 1, mid: 1, high: 2 })])).toMatchObject({ low: 3, mid: 4, high: 6 });
    const mixed = sumForecasts([expectOf(), expectOf({ metric: 'Visitas de más al mes', unit: 'clics' })]);
    expect(againstForecast(mixed, 9)).toBeNull();
  });
  it('trimestres unidos: un tema se reconoce por búsqueda, página o clave, nunca por el título', () => {
    const t = (over: object) => ({ keyword: null, url: null, key: null, ...over });
    expect(sameTopic(t({ keyword: 'reforma lugo' }), t({ keyword: 'Lugo reforma' }))).toBe(true);
    expect(sameTopic(t({ keyword: 'a uno', url: 'https://x.example/1' }), t({ keyword: 'b dos', url: 'https://x.example/1' }))).toBe(true);
    expect(sameTopic(t({ key: 'ficha:fotos' }), t({ key: 'ficha:fotos' }))).toBe(true);
    // Dos artículos distintos del mismo grupo comparten clave de tema: no son el mismo.
    expect(sameTopic(t({ keyword: 'reforma lugo', key: 'reformas' }), t({ keyword: 'reforma soria', key: 'reformas' }))).toBe(false);
    expect(sameTopic(t({}), t({}))).toBe(false);
    // Todo lo del primer trimestre pasó al segundo: solo cuenta la previsión del segundo.
    const slot = (done: boolean, keyword: string) => ({ ...item(done), topic: t({ keyword }) });
    expect(joinQuarters([{ items: [slot(false, 'reforma lugo')], expect: expectOf({ unit: 'clics' }) }, { items: [slot(true, 'lugo reforma')], expect: expectOf() }])).toMatchObject({ items: [{ done: true }], expected: { low: 2, high: 4, unit: 'páginas' } });
  });
  it('horas reales solo si casi todas están apuntadas, y señales sin valorar', () => {
    expect(realHours([{ minutes: 90 }, { minutes: 30 }])).toBe(2);
    expect(realHours([{ minutes: 90 }, { minutes: null }])).toBeNull();
    expect(realHours([])).toBeNull();
    const none = { fresh: null, ready: [], recent: 0, unknown: 0 };
    const row = (impressions: number, clicks: number) => ({ impressions, clicks, position: 8 });
    const sig = (over: Partial<Parameters<typeof closingSignal>[0]>) => closingSignal({ done: 1, technique: 'optimizar_al_alcance', pages: none, own: null, ownReady: true, ...over });
    expect(sig({ done: 0 })).toMatch(/Sin trabajo/);
    expect(sig({ pages: { ...none, fresh: [row(1, 2)] } })).toBe('1 de 1 página nueva sale en Google: 1 aparición y 2 visitas en 28 días.');
    expect(sig({ pages: { ...none, recent: 2 } })).toBe('Aún es pronto para ver señales.');
    expect(sig({ pages: { ...none, unknown: 1 } })).toMatch(/para comparar/);
    // La ficha, igual: su dato no es señal hasta que pasan 28 días del primer trabajo.
    expect(sig({ technique: 'ficha_google', own: 'En el mapa, 3 de 8.', ownReady: false })).toMatch(/pronto/);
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
  type Line = { playbook: PlaybookKey; done: number; total: number; topics?: string[]; measured?: string; carriedFrom?: string; expect?: StrategyForecast };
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
        const topic = l.topics?.[n - 1];
        const path = topic ? topic.toLowerCase().split(' ').sort().join('-') : n;
        const [i] = await db.insert(seoPlanItems).values({ tenantId, projectId: p.id, planKey: `e:${randomUUID()}`, title: `Trabajo ${n}`, description: 'x', technique, status: done ? 'hecha' : 'aprobada', priority: 2, estHours: '2.0', urls: [`https://e-${p.id.slice(0, 6)}.example/${path}`] }).returning();
        await db.insert(seoCycleSlots).values({ tenantId, cycleId: c.id, lineId: line.id, projectId: p.id, dueWeek: addDays(o.startsOn, 7 * n), n, title: `Trabajo ${n}`, role: 'tecnico', estHours: '2.0', status: done ? 'hecho' : 'aprobado', planItemId: i.id, keyword: topic ?? null });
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
    expect(r).toMatchObject({ closedOn: today, hoursPlanned: 6, hoursReal: 1.5, pendingClient: ['Acceso a la web'], carried: ['Apuesta Mejorar páginas que ya están cerca'] });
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
    expect(text).toContain('Mejorar páginas que ya están cerca');
    expect(text).not.toMatch(/1,23|4,56|secreto|horas/);
    await expect(clientSummary(tB, p.id, now)).rejects.toThrow(/no encontrado/);
  });
  const addDaysDate = (n: number) => new Date(now.getTime() + n * 86_400_000);
  /** Search Console inventado: `per` da las apariciones diarias de cada página según el día. Un clic por cada diez. */
  async function gsc(tenantId: string, p: { id: string; clientId: string }, days: number, pages: { n: number | string; per: (day: string) => number }[]) {
    const last = addDays(today, -2);
    const first = addDays(last, -(days - 1));
    const host = `e-${p.id.slice(0, 6)}.example`;
    const [asset] = await db.insert(clientAssets).values({ tenantId, clientId: p.clientId, kind: 'search_console', label: 'GSC', value: `sc-domain:${host}`, access: 'si' }).returning();
    await db.insert(projectAssets).values({ projectId: p.id, clientAssetId: asset.id });
    const [prop] = await db.insert(gscProperties).values({ tenantId, clientAssetId: asset.id, siteUrl: `sc-domain:${host}`, kind: 'dominio', firstDate: first, lastDate: last, status: 'activa' }).returning();
    const [q] = await db.insert(gscQueries).values({ propertyId: prop.id, query: 'algo', queryHash: textHash('algo'), branded: false, firstSeen: first }).returning();
    for (let d = 0; d < days; d += 20) await ensureGscPartition(addDays(first, d));
    await ensureGscPartition(last);
    for (const x of pages) {
      const url = `https://${host}/${x.n}`;
      const [page] = await db.insert(gscPages).values({ propertyId: prop.id, url, urlHash: textHash(url), firstSeen: first }).returning();
      const rows = Array.from({ length: days }, (_, d) => addDays(first, d)).flatMap((date) => (x.per(date) ? [{ propertyId: prop.id, date, searchType: 1, device: 1, queryId: q.id, pageId: page.id, clicks: x.per(date) / 10, impressions: x.per(date), posSum: x.per(date) * 8 }] : []));
      await db.insert(gscDaily).values(rows);
    }
    await db.insert(gscDailyTotals).values(Array.from({ length: days }, (_, d) => ({ propertyId: prop.id, date: addDays(first, d), searchType: 1, clicks: 5, impressions: 50, posSum: 400, queryClicks: 5 })));
  }
  it('señales al cliente: lo de antes del trabajo nunca se da como señal', async () => {
    const p = await project(tA, 'Señales');
    const start = monday(addDays(today, -98));
    const s = await strategy(tA, p, { seq: 1, startsOn: start, status: 'activo', lines: [{ playbook: 'refuerzo_al_alcance', done: 1, total: 2 }] });
    await gsc(tA, p, 200, [{ n: 1, per: (d) => (d < addDays(today, -60) ? 50 : 70) }]);
    // Terminado hoy: esas apariciones son anteriores.
    const early = await clientSummary(tA, p.id, now);
    expect(early).toContain('aún es pronto para ver señales');
    expect(early).not.toMatch(/apariciones|visitas/);
    // Terminado hace 60 días: antes y ahora, con la misma ventana y sin afirmar la causa.
    await db.update(seoCycleSlots).set({ updatedAt: new Date(`${addDays(today, -60)}T10:00:00Z`) }).where(and(eq(seoCycleSlots.cycleId, s.id), eq(seoCycleSlots.status, 'hecho')));
    const later = await clientSummary(tA, p.id, now);
    expect(later).toMatch(/Antes, en 28 días: 1\.400 apariciones y 140 visitas\. Ahora: 1\.960 apariciones y 196 visitas\./);
    expect(later).not.toMatch(/gracias|ha subido por|hemos conseguido/i);
    const r = await closeCycle(tA, s.id, now);
    expect(r.bets[0].signal).toMatch(/1\.400 apariciones.*Ahora: 1\.960 apariciones y 196 visitas/);
  });
  it('señales al cliente: una página nueva enseña lo que tiene ahora', async () => {
    const p = await project(tA, 'Nueva');
    await strategy(tA, p, { seq: 1, startsOn: monday(addDays(today, -98)), status: 'activo', lines: [{ playbook: 'contenido_cadencia', done: 1, total: 1 }] });
    await gsc(tA, p, 60, [{ n: 1, per: () => 10 }]);
    expect(await clientSummary(tA, p.id, now)).toContain('280 apariciones y 28 visitas en 28 días');
  });
  it('una apuesta arrastrada se compara con lo previsto en todos sus trimestres', async () => {
    const p = await project(tA, 'Arrastrada');
    const fresh = (low: number, high: number) => expectOf({ metric: 'Páginas nuevas que salen en Google', low, mid: low, high });
    const a = await strategy(tA, p, { seq: 1, startsOn: monday(addDays(today, -300)), status: 'cerrado', closedAt: new Date(`${addDays(today, -205)}T10:00:00Z`), lines: [{ playbook: 'contenido_cadencia', done: 2, total: 2, expect: fresh(2, 4) }] });
    const b = await strategy(tA, p, { seq: 2, startsOn: monday(addDays(today, -200)), status: 'cerrado', closedAt: new Date(`${addDays(today, -105)}T10:00:00Z`), lines: [{ playbook: 'contenido_cadencia', done: 3, total: 3, carriedFrom: a.lines[0], expect: fresh(3, 5) }] });
    await gsc(tA, p, 60, [1, 2, 3].map((n) => ({ n, per: () => 10 })));
    await readDue(tA, p.id, now);
    const bet = (await listPast(tA, p.id)).find((x) => x.cycleId === b.id)!.read!.bets[0];
    // Con la previsión de un trimestre (2 a 4) saldría «funcionó»; entre los dos se esperaban de 5 a 9.
    expect(bet).toMatchObject({ real: 3, expected: { low: 5, high: 9 } });
    expect(bet.verdict).toBe('no_concluyente');
  });
  const twoQuarters = async (name: string, first: { done: number; topics: string[] }, second: { done: number; topics: string[] }, seen: string[]) => {
    const p = await project(tA, name);
    const fc = (n: number) => expectOf({ metric: 'Páginas nuevas que salen en Google', low: Math.floor(n / 2), mid: Math.round((n * 2) / 3), high: n });
    const line = (x: { done: number; topics: string[] }, carriedFrom?: string): Line => ({ playbook: 'contenido_cadencia', done: x.done, total: x.topics.length, topics: x.topics, carriedFrom, expect: fc(x.topics.length) });
    const a = await strategy(tA, p, { seq: 1, startsOn: monday(addDays(today, -300)), status: 'cerrado', closedAt: new Date(`${addDays(today, -205)}T10:00:00Z`), lines: [line(first)] });
    const b = await strategy(tA, p, { seq: 2, startsOn: monday(addDays(today, -200)), status: 'cerrado', closedAt: new Date(`${addDays(today, -105)}T10:00:00Z`), lines: [line(second, a.lines[0])] });
    // Terminado hace más de 12 semanas: ya se puede juzgar.
    await db.update(seoCycleSlots).set({ updatedAt: new Date(`${addDays(today, -110)}T10:00:00Z`) }).where(and(eq(seoCycleSlots.projectId, p.id), eq(seoCycleSlots.status, 'hecho')));
    await gsc(tA, p, 60, seen.map((n) => ({ n, per: () => 10 })));
    await readDue(tA, p.id, now);
    return (await listPast(tA, p.id)).find((x) => x.cycleId === b.id)!.read!.bets[0];
  };
  it('lo que pasa sin terminar de un trimestre a otro cuenta una sola vez', async () => {
    // Cuatro temas, uno hecho; los otros tres pasan (escritos de otra forma) y entra uno nuevo: cinco páginas distintas.
    const t1 = { done: 1, topics: ['reforma lugo', 'reforma soria', 'reforma teruel', 'reforma huesca'] };
    const t2 = { done: 4, topics: ['Soria REFORMA', 'teruel reforma', 'huesca reforma', 'reforma cuenca'] };
    const urls = ['lugo-reforma', 'reforma-soria', 'reforma-teruel'];
    const got = [];
    for (const n of [1, 2, 3]) got.push(await twoQuarters(`Paso ${n}`, t1, t2, urls.slice(0, n)));
    expect(got.map((g) => [g.real, g.verdict])).toEqual([[1, 'no_concluyente'], [2, 'funciono'], [3, 'funciono']]);
    expect(got[0].expected).toMatchObject({ low: 2, high: 5 });
  }, 60_000);
  it('todo terminado entre dos trimestres no es «no se hizo»', async () => {
    // Ocho y ocho, con siete que pasan: nueve distintos y todos hechos.
    const word = ['lugo', 'soria', 'teruel', 'huesca', 'cuenca', 'toledo', 'burgos', 'segovia', 'zamora'].map((x) => `cocina ${x}`);
    const all = await twoQuarters('Paso ocho', { done: 1, topics: word.slice(0, 8) }, { done: 8, topics: word.slice(1) }, []);
    expect(all.verdict).not.toBe('no_se_hizo');
  }, 60_000);
  it('las horas previstas no cuentan dos veces una apuesta cambiada', async () => {
    const p = await project(tA, 'Horas');
    const s = await strategy(tA, p, { seq: 1, startsOn: monday(addDays(today, -98)), status: 'activo', lines: [{ playbook: 'refuerzo_al_alcance', done: 1, total: 3 }, { playbook: 'enlazado_interno', done: 2, total: 2 }] });
    await db.update(seoCycleSlots).set({ status: 'saltado', skipReason: 'Apuesta retirada: sin señales' }).where(and(eq(seoCycleSlots.lineId, s.lines[0]), eq(seoCycleSlots.status, 'aprobado')));
    await db.update(seoCycleLines).set({ status: 'cancelada', closedAt: new Date(`${addDays(today, -50)}T10:00:00Z`), closeReason: 'Apuesta retirada: sin señales' }).where(eq(seoCycleLines.id, s.lines[0]));
    expect((await closeCycle(tA, s.id, now)).hoursPlanned).toBe(6);
  });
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
  it('una apuesta que continúa se lee con todo su trabajo y lo previsto en total, y es un solo caso', async () => {
    const p = await project(tA, 'Continúa');
    const first = await strategy(tA, p, { seq: 1, startsOn: monday(addDays(today, -300)), status: 'cerrado', closedAt: new Date(`${addDays(today, -205)}T10:00:00Z`), lines: [{ playbook: 'refuerzo_al_alcance', done: 2, total: 2, measured: 'funciono', expect: expectOf({ low: 7, mid: 8, high: 9 }) }] });
    const second = await strategy(tA, p, { seq: 2, startsOn: monday(addDays(today, -200)), status: 'cerrado', closedAt: new Date(`${addDays(today, -105)}T10:00:00Z`), lines: [{ playbook: 'refuerzo_al_alcance', done: 1, total: 1, carriedFrom: first.lines[0], expect: expectOf({ low: 1, mid: 1, high: 1 }) }] });
    expect(await readDue(tA, p.id, now)).toEqual({ closed: 2, read: 2 });
    const past = await listPast(tA, p.id);
    expect(past.find((x) => x.cycleId === second.id)!.read!.bets[0]).toMatchObject({ verdict: 'funciono', expected: { low: 8 } });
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
