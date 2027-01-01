// Estrategia SEO · pieza A (26 dic 2026): reglas de la propuesta, aprobación atómica, retoques y encargo del tema aprobado.
// Los encargos y los briefs (con coste o efecto fuera) se simulan; lo demás va contra la base de datos de pruebas.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, asc, eq, ne, sql } from 'drizzle-orm';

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
import { clientAssets, clients, estObjectives, findings, gscDaily, gscDailyTotals, gscPages, gscProperties, gscQueries, projectAssets, projects, seoBriefs, seoClientNeeds, seoContentPages, seoCycleLines, seoCycles, seoCycleSlots, seoDossierFacts, seoJefeProposals, seoPlanItems, seoStrategyProposals, seoStrategyVersions, seoTasks, tenants, users, type StrategyDoc } from '@/lib/db/schema';
import { reviewAreas, type AreaInput } from '@/lib/seo/estrategia/areas-rules';
import { approveStrategy, editProposal, rejectStrategy, requestChanges, startWaiting } from '@/lib/seo/estrategia/aprobar';
import { BRAIN_OUT, handoverOf, withHandover } from '@/lib/seo/estrategia/cambio-rules';
import { temasSinPagina } from '@/lib/seo/demanda/agrupar-rules';
import { recognizeCase, type CaseInput } from '@/lib/seo/estrategia/caso-rules';
import { approvePending, cancelCycle, cycleAlerts, materialize, moveTopic, setTopic } from '@/lib/seo/estrategia/ciclos';
import { searchTraffic, strategyFigures } from '@/lib/seo/estrategia/cifras';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { followUp } from '@/lib/seo/estrategia/pasada';
import { relayPass } from '@/lib/seo/estrategia/relevo';
import { getActive } from '@/lib/seo/estrategia/seguimiento';
import { syncTasks } from '@/lib/seo/tareas/tareas';
import { listAlerts } from '@/lib/seo/estrategia/avisos';
import { getGoal, saveGoal } from '@/lib/seo/estrategia/objetivo';
import { availableHours, eligibility, expandSlots, lineHours, maxBets, playbookOf, PLAYBOOKS, PLAYBOOK_KEYS, reserveHours, rhythmFor, weeksOf, type EligibilityContext, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { forecastBet } from '@/lib/seo/estrategia/prevision-rules';
import { buildStrategy, listOpenProposals, openProposal, proposeStrategy } from '@/lib/seo/estrategia/propuesta';
import { allocate, betEvidence, COPY, needsOf, shiftDoc, strategyName, weekWithin, whyUnassigned, withManual, withWeeks, type Candidate, type PoolTopic } from '@/lib/seo/estrategia/propuesta-rules';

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
  it('las reseñas no son trabajo de la ficha, y la conversión exige medir contactos', () => {
    expect(PLAYBOOKS.local_ficha_resenas).toMatchObject({ version: 2, label: 'Completar la ficha de Google' });
    // Lo guardado con el nombre de antes se sigue reconociendo.
    expect(['Refuerzo de lo que está cerca', 'Mejorar páginas que ya están cerca', 'Que las visitas contacten', 'Otra'].map(playbookOf)).toEqual(['refuerzo_al_alcance', 'refuerzo_al_alcance', 'conversion', undefined]);
    expect(new Set(PLAYBOOK_KEYS.map((k) => PLAYBOOKS[k].label)).size).toBe(PLAYBOOK_KEYS.length);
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
  it('sin Search Console pero con demanda conocida, se apuesta ya', () => {
    const frio = { ...calm, hasSearchConsole: false, clicks: null, demanda: 12 };
    expect(recognizeCase(frio)).toMatchObject({ key: 'en_frio', months: 3, why: expect.stringContaining('12') });
    expect(recognizeCase(frio).order.slice(0, 3)).toEqual(['cimientos', 'paginas_servicio', 'contenido_cadencia']);
    expect(recognizeCase({ ...frio, demanda: 2 }).key).toBe('sin_datos');
    expect(recognizeCase({ ...frio, hasWeb: false }).key).toBe('sin_datos');
    expect(temasSinPagina([{ keyword: 'decorar salón pequeño', volume: 900 }, { keyword: 'cortinas de lino', volume: 300 }], [{ url: '/salon', title: 'Cómo decorar un salón pequeño', h1: null, mainQuery: null }], null).map((d) => d.keyword)).toEqual(['cortinas de lino']);
  });
  it('sin web o sin Search Console, un mes de cimientos', () => {
    for (const x of [{ hasWeb: false }, { hasSearchConsole: false, clicks: null }, { clicks: null }]) expect(recognizeCase({ ...calm, ...x })).toMatchObject({ key: 'sin_datos', months: 1 });
  });
  it('en caída, primero la causa y nada de contenido nuevo', () => {
    const c = recognizeCase({ ...calm, clicks: 200, prevClicks: 300, lastYear: { clicks: 310, prev: 300 } });
    expect(c.key).toBe('en_caida');
    expect(c.order[0]).toBe('cimientos');
    expect(c.order).not.toContain('contenido_cadencia');
    expect(recognizeCase({ ...calm, dropFinding: true }).key).toBe('en_caida');
    // De 12 a 8 clics no es una caída.
    expect(recognizeCase({ ...calm, clicks: 8, prevClicks: 12 }).key).not.toBe('en_caida');
  });
  it('una bajada de temporada no es una caída; sin datos del año pasado hace falta una bajada mayor y se dice', () => {
    const dip = { ...calm, clicks: 200, prevClicks: 300 };
    const season = recognizeCase({ ...dip, lastYear: { clicks: 180, prev: 280 } });
    expect(season.key).toBe('crecer');
    expect(season.why).toMatch(/de 300 a 200.*El año pasado también bajaron/);
    // Baja mucho más que el año pasado: es una caída.
    expect(recognizeCase({ ...dip, clicks: 120, lastYear: { clicks: 250, prev: 300 } }).key).toBe('en_caida');
    expect(recognizeCase({ ...dip, lastYear: null })).toMatchObject({ key: 'crecer', why: expect.stringMatching(/no se sabe si es temporada/) });
    expect(recognizeCase({ ...dip, clicks: 150 })).toMatchObject({ key: 'en_caida', why: expect.stringMatching(/no se sabe si es temporada/) });
    // Un año pasado casi sin visitas no sirve para comparar.
    expect(recognizeCase({ ...dip, lastYear: { clicks: 2, prev: 9 } }).why).toMatch(/no se sabe/);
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
    const none = reviewAreas({ ...area, crawled: false, hasSearchConsole: false, servicesConfirmed: 0, topicsWithDemand: 0, hasGoogleProfile: false, votes: null });
    expect(none).toHaveLength(11);
    expect(none.every((a) => a.reason.length > 5 && a.reopen.length > 5)).toBe(true);
    expect(none.every((a) => a.state === 'sin_dato')).toBe(true);
    const temas = reviewAreas({ ...area, hasSearchConsole: false, servicesConfirmed: 0, topicsWithDemand: 7 });
    expect(temas.find((a) => a.key === 'contenido')).toMatchObject({ state: 'flojo', reason: expect.stringContaining('7 temas') });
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

/** Palabras distintas de verdad: `keywordKey` no distingue «t1» de «t2» y todo contaría como la misma búsqueda. */
const cand = (playbook: PlaybookKey, n: number, over: Partial<Candidate> = {}): Candidate => ({ playbook, topics: topics(n).map((t, k) => ({ ...t, key: `${playbook}:${t.key}`, keyword: `${playbook} palabra${'abcdefghijklmnopqrstuvwxyz'[k].repeat(3)}` })), masterItemId: null, masterTitle: null, carriedFrom: null, params: {}, units: null, ...over });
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
  it('si las elegidas se quedan sin temas y sobran horas, entra otra: la que más aproveche, y nunca más de tres', () => {
    const few = [cand('refuerzo_al_alcance', 3), cand('enlazado_interno', 9), cand('recuperacion_contenido', 3), cand('contenido_cadencia', 12)];
    const r = allocate(few, { hours: 23.2, max: 2, months: 3 });
    expect(r.bets.map((b) => [b.playbook, b.hours])).toEqual([['refuerzo_al_alcance', 4.5], ['enlazado_interno', 4.5], ['contenido_cadencia', 14]]);
    expect(r.out).toEqual([{ playbook: 'recuperacion_contenido', reason: 'Como mucho, tres apuestas a la vez.' }]);
    // Con temas de sobra en las elegidas, no se abre otra.
    expect(allocate([cand('refuerzo_al_alcance', 20), cand('contenido_cadencia', 20), cand('recuperacion_contenido', 9)], { hours: 23.2, max: 2, months: 3 }).bets).toHaveLength(2);
    // Con sitio para una entra la segunda: el motivo de la tercera no puede decir que cabe una.
    const dos = allocate([cand('refuerzo_al_alcance', 1), cand('contenido_cadencia', 9), cand('enlazado_interno', 1)], { hours: 9, max: 1, months: 3 });
    expect(dos.bets).toHaveLength(2);
    expect(dos.out).toEqual([{ playbook: 'enlazado_interno', reason: 'Con estas horas no cabe otra apuesta.' }]);
    // Un rato suelto no da para otra apuesta, y sin temas no se inventa.
    expect(allocate([cand('refuerzo_al_alcance', 1), cand('enlazado_interno', 9)], { hours: 3, max: 1, months: 3 }).bets).toHaveLength(1);
    expect(allocate([cand('refuerzo_al_alcance', 2), cand('conversion', 0)], { hours: 20, max: 2, months: 3 }).bets).toHaveLength(1);
    expect(whyUnassigned([{ title: 'A' }, { title: 'B' }], [{ title: 'C', reason: 'Falta la zona.' }])).toBe('«A» y «B» no pueden usar más horas con motivo. C: falta la zona.');
  });
  it('la evidencia lleva el dato real, y solo suma lo que se sabe de todas', () => {
    const page = (position: number | null, impressions90: number | null) => topic(`p${position}`, { position, impressions90 });
    expect(betEvidence({ playbook: 'refuerzo_al_alcance', topics: [page(5.2, 1500), page(9, 1800), page(14.1, 2400)] })).toEqual([{ text: '3 páginas entre los puestos 5 y 14, 1.900 apariciones al mes.', source: 'Search Console' }]);
    expect(betEvidence({ playbook: 'refuerzo_al_alcance', topics: [page(5, 1500), page(null, null)] })[0].text).toBe('2 páginas cerca de los primeros puestos.');
    expect(betEvidence({ playbook: 'contenido_cadencia', topics: [topic('a', { volume: 90 }), topic('b', { volume: 110 })] }).map((e) => e.text)).toEqual(['2 temas sin página propia.', '200 búsquedas al mes entre todos los temas.']);
    expect(betEvidence({ playbook: 'datos_estructurados', topics: topics(2) })).toEqual([]);
  });
  it('una búsqueda va una sola vez aunque salga en varias apuestas', () => {
    const own = (playbook: PlaybookKey, words: string[]) => cand(playbook, 0, { topics: words.map((w) => topic(`${playbook}:${w}`, { keyword: w })) });
    const r = allocate([own('paginas_servicio', ['implantes dentales', 'ortodoncia']), own('refuerzo_al_alcance', ['Implantes dentales', 'ortodoncia', 'carillas']), own('contenido_cadencia', ['ortodoncia'])], { hours: 60, max: 3, months: 3 });
    const words = r.bets.flatMap((b) => b.topics.map((t) => t.keyword!.toLowerCase()));
    expect(words.sort()).toEqual(['carillas', 'implantes dentales', 'ortodoncia']);
  });
  it('lo puesto a mano va primero en su apuesta y no se repite en otra', () => {
    const mine = topic('manual:x', { keyword: 'carillas' });
    const out = withManual({ paginas_servicio: topics(2), refuerzo_al_alcance: [topic('a', { keyword: 'Carillas' }), topic('b')] }, [{ playbook: 'paginas_servicio', topic: mine }]);
    expect(out.paginas_servicio!.map((t) => t.key)).toEqual(['manual:x', 't0', 't1']);
    expect(out.refuerzo_al_alcance!.map((t) => t.key)).toEqual(['b']);
  });
  it('los motivos del trimestre anterior se conservan al rehacer', () => {
    const notes = [{ playbook: 'conversion', title: 'Conversión', text: 'Motivo para continuarla: x.' }, { playbook: 'autoridad_enlaces', title: 'Enlaces', text: 'Motivo para cambiarla: y.' }];
    const base = { bets: [{ playbook: 'conversion', title: 'Conversión', why: 'Nuevo.' }], not: [] as { title: string; reason: string }[] };
    const first = withHandover(base, notes);
    expect(withHandover(base, handoverOf(first, () => 'autoridad_enlaces'))).toEqual(first);
    // Si la retira Brain, su motivo ya está dicho: no sale dos veces.
    expect(withHandover({ bets: [], not: [{ title: 'Enlaces', reason: `${BRAIN_OUT}y` }] }, [notes[1]]).not).toHaveLength(1);
  });
  it('semanas dentro del periodo, nombre y traslado', () => {
    const w = withWeeks(topics(5), '2026-12-28', 3).map((t) => t.week!);
    expect(w[0]).toBe('2026-12-28');
    expect(w.every((x, k) => k === 0 || x > w[k - 1])).toBe(true);
    expect(strategyName('2026-12-28', 3)).toBe('Estrategia de enero a marzo de 2027');
    expect(strategyName('2027-01-04', 1)).toBe('Estrategia de enero de 2027');
    expect(strategyName('2026-11-09', 3)).toBe('Estrategia de noviembre de 2026 a enero de 2027');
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
    expect(p.falta).toEqual(['objetivo']);
    await expect(approveStrategy(T, P, id, 'Prueba')).rejects.toMatchObject({ falta: 'objetivo' });
    await db.update(seoStrategyProposals).set({ doc: { ...p.doc, goal: { title: 'x' } as StrategyDoc['goal'] } }).where(eq(seoStrategyProposals.id, id));
    await db.update(projects).set({ clientId: null, legacy: true }).where(eq(projects.id, P));
    expect((await openProposal(T, P))!.falta).toEqual(['cliente']);
    await expect(approveStrategy(T, P, id, 'Prueba')).rejects.toMatchObject({ falta: 'cliente' });
    await db.update(projects).set({ clientId: C, legacy: false }).where(eq(projects.id, P));
    await db.update(seoStrategyProposals).set({ doc: p.doc }).where(eq(seoStrategyProposals.id, id));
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

  it('un objetivo de otro equipo no se enseña ni se reescribe, aunque llegue su id', async () => {
    const [foreign] = await db.insert(estObjectives).values({ tenantId: T, clientId: C, title: 'Bajar el coste por contacto en Ads', kind: 'hito', startDate: day(-5), dueDate: day(90), priority: 1 }).returning();
    const mine = (await getGoal(T, P))!;
    expect(mine.objectiveId).not.toBe(foreign.id);
    const { provisional: _p, ...rest } = mine;
    await expect(saveGoal(T, P, { ...rest, dueOn: rest.dueOn!, provisional: false, objectiveId: foreign.id }, 'Prueba', U)).rejects.toThrow(/no es de SEO/);
    // Sin el de SEO, no se ofrece el ajeno.
    await db.update(estObjectives).set({ notes: null }).where(eq(estObjectives.id, mine.objectiveId!));
    expect(await getGoal(T, P)).toBeNull();
    await db.update(estObjectives).set({ notes: '[Estrategia SEO]' }).where(eq(estObjectives.id, mine.objectiveId!));
    expect((await db.select().from(estObjectives).where(eq(estObjectives.id, foreign.id)))[0]).toMatchObject({ title: foreign.title, notes: foreign.notes });
    await db.delete(estObjectives).where(eq(estObjectives.id, foreign.id));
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

  it('tras cancelar, la estrategia nueva sigue con el trabajo de base que quedó abierto en vez de repetirlo', async () => {
    const [old] = await db.select().from(seoCycles).where(eq(seoCycles.projectId, P));
    const before = (await slotsOf(old.id)).find((s) => s.topicKey === 'cimientos:gsc')!;
    expect(before.planItemId).toBeTruthy();
    await syncTasks(T, P);
    const gsc = () => db.select().from(seoPlanItems).where(and(eq(seoPlanItems.projectId, P), eq(seoPlanItems.title, 'Conectar Search Console')));
    expect(await gsc()).toHaveLength(1);
    await approveStrategy(T, P, await proposeStrategy(T, P, 'Prueba'), 'Enric');
    expect((await materialize(T, P, 'Prueba')).errores).toEqual([]);
    const now = (await db.select().from(seoCycles).where(and(eq(seoCycles.projectId, P), eq(seoCycles.status, 'activo'))))[0];
    const slot = (await slotsOf(now.id)).find((s) => s.topicKey === 'cimientos:gsc')!;
    expect(slot).toMatchObject({ status: 'encargado', planItemId: before.planItemId });
    expect(await gsc()).toMatchObject([{ id: before.planItemId, cycleId: now.id }]);
    // Si se corta entre adoptarlo y apuntarlo, la pasada siguiente lo retoma: ni otra propuesta ni otro encargo.
    await db.update(seoCycleSlots).set({ status: 'aprobado' }).where(eq(seoCycleSlots.id, slot.id));
    const sent = h.tasks.length;
    await materialize(T, P, 'Prueba');
    expect(h.tasks.length).toBe(sent);
    expect(await gsc()).toHaveLength(1);
    await syncTasks(T, P);
    const tasks = await db.select().from(seoTasks).where(and(eq(seoTasks.projectId, P), eq(seoTasks.originRef, before.planItemId!)));
    expect(tasks).toMatchObject([{ status: 'pendiente', cycleLineId: slot.lineId }]);
    await cancelCycle(T, P, now.id, 'Fin de la prueba');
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
    // Todo el contrato queda explicado.
    expect(doc.hours.bets + doc.hours.reserve + doc.hours.recommendations + (doc.hours.unassigned?.hours ?? 0)).toBeCloseTo(30, 1);
    expect(doc.hours.unassigned?.why).toMatch(/no pueden usar más horas con motivo/);
    expect(doc.bets[1].expect).toMatchObject({ mode: 'clics' });
    expect(doc.cost.aiUsd).toBeNull();
    expect(doc.bets.every((b) => b.topics.every((t) => t.week! >= doc.startsOn && t.week! <= doc.endsOn))).toBe(true);
    const id = await proposeStrategy(T, P, 'Prueba');
    expect((await db.select().from(seoJefeProposals).where(eq(seoJefeProposals.projectId, P)))[0].status).toBe('caducada');
    expect((await listOpenProposals(T)).map((x) => [x.id, x.projectId])).toEqual([[id, P]]);
    expect(await listOpenProposals(otherT)).toEqual([]);
  });

  it('pedir cambios y retocar: quita lo elegido y queda lista para decidir; solo con una nota no cambia nada', async () => {
    const first = (await openProposal(T, P))!;
    const endo = first.doc.bets.flatMap((b) => b.topics).find((t) => t.keyword === 'endodoncia')!;
    await expect(requestChanges(T, P, first.id, 'Enric', { bets: [], topics: [], note: ' ' })).rejects.toThrow(/Elige qué quitar/);
    await expect(requestChanges(T, P, first.id, 'Enric', { bets: ['no_existe'], topics: [], note: 'quita esto' })).rejects.toThrow(/ya no está/);
    await expect(requestChanges(otherT, otherP, first.id, 'X', { bets: [], topics: [endo.key], note: null })).rejects.toBeInstanceOf(StrategyError);
    expect(await requestChanges(T, P, first.id, 'Enric', { bets: [], topics: [], note: 'Más ritmo en verano' })).toEqual({ id: first.id, removed: [] });
    expect(await openProposal(T, P)).toMatchObject({ id: first.id, status: 'pendiente', doc: first.doc, decisionReason: 'Nota de Enric: Más ritmo en verano' });
    const r = await requestChanges(T, P, first.id, 'Enric', { bets: [], topics: [endo.key], note: 'Ya no la ofrecen' });
    expect(r.removed).toEqual([endo.title]);
    const second = (await openProposal(T, P))!;
    // Nunca se queda «en cambios»: ya está rehecha y espera decisión.
    expect(second).toMatchObject({ id: r.id, status: 'pendiente', falta: [], decisionReason: expect.stringContaining('Ya no la ofrecen') });
    expect(second.id).not.toBe(first.id);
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

  it('se decide lo que se está viendo, y lo puesto a mano y los motivos sobreviven al rehacer', async () => {
    const p = (await openProposal(T, P))!;
    // Una búsqueda que ya está en otro sitio no entra a mano.
    const bet = p.doc.bets[0];
    const auto = bet.topics.find((x) => !x.key.startsWith('manual:'));
    if (auto) await expect(editProposal(T, P, p.id, { type: 'cambiar_tema', bet: bet.key, topic: auto.key, title: 'Repetido', keyword: 'Blanqueamiento dental' }, 'Enric')).rejects.toThrow(/ya está en esta propuesta/);
    await db.insert(seoBriefs).values({ tenantId: T, projectId: P, keyword: 'sedación consciente', data: {}, createdBy: 'x' });
    await expect(editProposal(T, P, p.id, { type: 'cambiar_tema', bet: bet.key, topic: bet.topics[0].key, title: 'Sedación', keyword: 'sedación consciente' }, 'Enric')).rejects.toThrow(/ya se está trabajando/);

    // Alguien guarda el objetivo con la propuesta delante de otra persona.
    const { provisional: _p, ...goal } = (await getGoal(T, P))!;
    await new Promise((ok) => setTimeout(ok, 5));
    await saveGoal(T, P, { ...goal, dueOn: goal.dueOn!, provisional: false, title: 'Más primeras visitas de estética' }, 'Mayi', U);
    const CHANGED = 'La propuesta ha cambiado: revísala antes de aprobar.';
    const first = bet.topics[0].key;
    await expect(approveStrategy(T, P, p.id, 'Enric', new Date(), p.updatedAt)).rejects.toThrow(CHANGED);
    await expect(editProposal(T, P, p.id, { type: 'cambiar_tema', bet: bet.key, topic: first, title: 'X nuevo', keyword: 'otra cosa' }, 'Enric', p.updatedAt)).rejects.toThrow(CHANGED);
    await expect(requestChanges(T, P, p.id, 'Enric', { bets: [], topics: [first], note: null }, p.updatedAt)).rejects.toThrow(CHANGED);
    expect(await db.select().from(seoCycles).where(and(eq(seoCycles.projectId, P), eq(seoCycles.status, 'activo')))).toEqual([]);

    // Se rehace con la versión buena: siguen el tema a mano, el objetivo nuevo, los motivos y lo que Brain dejó fuera.
    const now = (await openProposal(T, P))!;
    const noted = withHandover(now.doc, [{ playbook: bet.playbook, title: bet.title, text: 'Motivo para continuarla: va bien.' }]);
    await db.update(seoStrategyProposals).set({ doc: { ...noted, not: [...noted.not, { title: PLAYBOOKS.enlazado_interno.label, reason: `${BRAIN_OUT}Motivo para retirarla: no sirvió.` }] } }).where(eq(seoStrategyProposals.id, p.id));
    // Un servicio nuevo da más temas: lo puesto a mano sigue yendo el primero.
    await db.update(seoDossierFacts).set({ value: ['ortodoncia', 'implantes', 'endodoncia', 'periodoncia', 'prótesis'] }).where(eq(seoDossierFacts.projectId, P));
    const retirable = { ...topic('servicio:sobra'), week: bet.topics[0].week };
    await db.update(seoStrategyProposals).set({ doc: sql`jsonb_set(${seoStrategyProposals.doc}, '{bets,0,topics,1}', ${JSON.stringify(retirable)}::text::jsonb)` }).where(eq(seoStrategyProposals.id, p.id));
    expect((await requestChanges(T, P, p.id, 'Enric', { bets: [], topics: ['servicio:sobra'], note: null }, now.updatedAt)).removed).toEqual([retirable.title]);
    const after = (await openProposal(T, P))!;
    expect(after.doc.bets[0].topics[0]).toMatchObject({ title: 'Página de blanqueamiento', keyword: 'blanqueamiento dental' });
    // El tema al que sustituyó no vuelve, y lo demás se rellena.
    expect(after.doc.bets[0].topics.map((x) => x.keyword)).toEqual(['blanqueamiento dental', 'periodoncia', 'prótesis']);
    expect(after.doc.goal?.title).toBe('Más primeras visitas de estética');
    expect(after.doc.bets[0].why).toContain('Motivo para continuarla: va bien.');
    expect(after.doc.not.filter((n) => n.title === PLAYBOOKS.enlazado_interno.label)).toEqual([{ title: PLAYBOOKS.enlazado_interno.label, reason: 'Brain no la incluye. Motivo para retirarla: no sirvió.' }]);
  });

  it('al aprobar se encarga el tema aprobado, no otro; el tema se puede cambiar antes de empezar', async () => {
    const p = (await openProposal(T, P))!;
    await db.update(projects).set({ monthlyHours: null }).where(eq(projects.id, P));
    expect((await openProposal(T, P))!.falta).toEqual(['horas']);
    await expect(approveStrategy(T, P, p.id, 'Enric')).rejects.toMatchObject({ falta: 'horas', userMessage: expect.stringMatching(/^Faltan las horas/) });
    // Con menos horas de contrato que al proponer, no se aprueba lo que ya no cabe.
    await db.update(projects).set({ monthlyHours: '3' }).where(eq(projects.id, P));
    await expect(approveStrategy(T, P, p.id, 'Enric')).rejects.toThrow(/h al mes/);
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

  it('el objetivo se confirma con la estrategia en marcha: versión nueva, sin tocar las cifras de partida ni lo cerrado', async () => {
    const [c] = await db.select().from(seoCycles).where(and(eq(seoCycles.projectId, P), eq(seoCycles.status, 'activo')));
    const closed = await db.select().from(seoStrategyVersions).where(and(eq(seoStrategyVersions.projectId, P), ne(seoStrategyVersions.cycleId, c.id)));
    expect(closed.length).toBeGreaterThan(0);
    const g = (await getGoal(T, P))!;
    // Se aprobó con uno provisional medido desde 12.
    const v0 = (await versionsOf(c.id)).at(-1)!;
    const provisional = { ...g, provisional: true, kpiKey: null, baseline: 12 };
    await db.update(seoStrategyVersions).set({ doc: { ...v0.doc, goal: provisional } }).where(eq(seoStrategyVersions.id, v0.id));
    const input = { ...g, dueOn: g.dueOn!, title: 'Más primeras visitas de implantes', kpiKey: null, baseline: 40, provisional: false };
    expect(await saveGoal(T, P, input, 'Enric', U)).toMatchObject({ inCourse: true, provisional: false, baseline: 12 });
    const all = await versionsOf(c.id);
    const v = all.at(-1)!;
    expect(v).toMatchObject({ n: v0.n + 1, kind: 'cambio', byName: 'Enric', summary: 'Objetivo confirmado: Más primeras visitas de implantes.' });
    expect(v.doc).toEqual({ ...v0.doc, goal: { objectiveId: g.objectiveId, provisional: false, title: input.title, kpiKey: null, baseline: 12, low: g.low, target: g.target, high: g.high, dueOn: g.dueOn } });
    const [after] = await db.select().from(seoCycles).where(eq(seoCycles.id, c.id));
    expect(after).toMatchObject({ baseline: c.baseline, objectiveId: g.objectiveId, status: 'activo' });
    expect(await db.select().from(seoStrategyVersions).where(and(eq(seoStrategyVersions.projectId, P), ne(seoStrategyVersions.cycleId, c.id)))).toEqual(closed);
    // Guardar lo mismo otra vez no crea otra versión.
    await saveGoal(T, P, input, 'Enric', U);
    expect(await versionsOf(c.id)).toHaveLength(all.length);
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

  it('estrategia antigua por lotes: lo que nadie aprobó no se salta, avisa y se aprueba de una vez', async () => {
    const [p] = await db.insert(projects).values({ tenantId: T, name: 'Antigua', clientId: C, createdBy: U, service: 'seo', monthlyHours: '10' }).returning();
    const at = { tenantId: T, projectId: p.id };
    const [c] = await db.insert(seoCycles).values({ ...at, seq: 1, name: 'Antigua', startsOn: day(-40), endsOn: day(50), status: 'activo', approvalMode: 'lote_admin' }).returning();
    const [l] = await db.insert(seoCycleLines).values({ ...at, cycleId: c.id, playbook: 'cimientos', technique: 'otro' }).returning();
    await db.insert(seoCycleSlots).values([1, 2].map((n) => ({ ...at, cycleId: c.id, lineId: l.id, dueWeek: day(-30 + n), n, title: `Viejo ${n}`, role: 'tecnico', topicKey: n === 1 ? 'cimientos:web' : 'cimientos:expediente' })));
    h.tasks.length = 0;
    expect(await materialize(T, p.id)).toMatchObject({ encargados: 0, saltados: 0 });
    expect((await slotsOf(c.id)).map((s) => s.status)).toEqual(['previsto', 'previsto']);
    expect((await getActive(T, p.id))!.pendingApproval).toBe(2);
    await followUp(T, p.id);
    const alerts = async () => (await listAlerts(T, p.id)).filter((a) => a.title.includes('esperan aprobación'));
    expect(await alerts()).toMatchObject([{ kind: 'ejecucion', severity: 'grave' }]);
    await expect(approvePending(otherT, p.id, c.id, 'X')).rejects.toBeInstanceOf(StrategyError);
    expect(await approvePending(T, p.id, c.id, 'Enric')).toBe(2);
    await expect(approvePending(T, p.id, c.id, 'Enric')).rejects.toThrow(/nada por aprobar/);
    expect((await slotsOf(c.id)).every((s) => s.status === 'aprobado' && s.approvedBy === 'Enric')).toBe(true);
    expect((await materialize(T, p.id)).encargados).toBe(2);
    await followUp(T, p.id);
    expect(await alerts()).toEqual([]);
    expect((await getActive(T, p.id))!.pendingApproval).toBe(0);
  });

  it('un encargo cortado sin referencia no se repite: avisa para revisarlo en ClickUp', async () => {
    const [p] = await db.insert(projects).values({ tenantId: T, name: 'Cortado', clientId: C, createdBy: U, service: 'seo', monthlyHours: '10' }).returning();
    const at = { tenantId: T, projectId: p.id };
    const [c] = await db.insert(seoCycles).values({ ...at, seq: 1, name: 'Cortado', startsOn: day(-7), endsOn: day(80), status: 'activo', approvalMode: 'automatico' }).returning();
    const [l, k] = await db.insert(seoCycleLines).values([{ ...at, cycleId: c.id, playbook: 'cimientos', technique: 'otro' }, { ...at, cycleId: c.id, playbook: 'contenido_cadencia', technique: 'contenido_nuevo', sort: 1 }]).returning();
    const [s] = await db.insert(seoCycleSlots).values({ ...at, cycleId: c.id, lineId: l.id, dueWeek: day(1), n: 1, title: 'A medias', role: 'tecnico', topicKey: 'cimientos:web', status: 'aprobado' }).returning();
    await db.insert(seoPlanItems).values({ ...at, planKey: `ciclo:${s.id}`, title: 'A medias', description: 'x', technique: 'otra', estHours: '2', status: 'aprobada', decidedAt: new Date(), cycleId: c.id, cycleLineId: l.id });
    const old = new Date(Date.now() - 3_600_000);
    const [b] = await db.insert(seoBriefs).values({ ...at, keyword: 'brief cortado', status: 'listo', data: { request: { ref: null, pending: true } } as never, createdBy: 'x', updatedAt: old }).returning();
    await db.insert(seoCycleSlots).values({ ...at, cycleId: c.id, lineId: k.id, dueWeek: day(1), n: 1, title: 'Artículo a medias', role: 'redactor', keyword: 'brief cortado', briefId: b.id, status: 'aprobado' });
    h.tasks.length = 0;
    // Recién aprobado: otra pasada puede estar en ello.
    expect(await materialize(T, p.id)).toMatchObject({ encargados: 0, errores: [] });
    expect((await slotsOf(c.id)).find((x) => x.id === s.id)!.status).toBe('aprobado');
    await db.update(seoPlanItems).set({ decidedAt: old }).where(eq(seoPlanItems.projectId, p.id));
    expect(await materialize(T, p.id)).toMatchObject({ encargados: 0, errores: [] });
    expect(await materialize(T, p.id)).toMatchObject({ encargados: 0, errores: [] });
    expect((await slotsOf(c.id)).map((x) => x.status)).toEqual(['encargado', 'encargado']);
    expect(h.tasks).toEqual([]);
    expect((await cycleAlerts(c)).map((a) => a.title).sort()).toEqual(['Revisa en ClickUp: A medias', 'Revisa en ClickUp: Artículo a medias']);
    // Al darlo por hecho, deja de avisar.
    await db.update(seoPlanItems).set({ status: 'hecha' }).where(eq(seoPlanItems.projectId, p.id));
    expect(await cycleAlerts(c)).toHaveLength(1);
  });

  it('el brief de una estrategia cancelada se aprovecha; el de otra apuesta en marcha, no', async () => {
    const [p] = await db.insert(projects).values({ tenantId: T, name: 'Relevo de briefs', clientId: C, createdBy: U, service: 'seo', monthlyHours: '10' }).returning();
    const at = { tenantId: T, projectId: p.id };
    const mk = (seq: number, status: string) => db.insert(seoCycles).values({ ...at, seq, name: `E${seq}`, startsOn: day(-7), endsOn: day(80), status, approvalMode: 'automatico' }).returning();
    const [[old], [now]] = [await mk(1, 'cancelado'), await mk(2, 'activo')];
    const mkLine = async (cycleId: string, sort: number) => (await db.insert(seoCycleLines).values({ ...at, cycleId, playbook: 'contenido_cadencia', technique: 'contenido_nuevo', sort }).returning())[0].id;
    const [lOld, lNow, lOther] = [await mkLine(old.id, 0), await mkLine(now.id, 0), await mkLine(now.id, 1)];
    const mkBrief = async (keyword: string, cycleLineId: string) => (await db.insert(seoBriefs).values({ ...at, keyword, status: 'borrador', data: {}, createdBy: 'x', cycleLineId }).returning())[0].id;
    const [bOld] = [await mkBrief('papel pintado', lOld), await mkBrief('cocinas blancas', lOther)];
    await db.insert(seoCycleSlots).values(['papel pintado', 'cocinas blancas'].map((keyword, k) => ({ ...at, cycleId: now.id, lineId: lNow, dueWeek: day(1), n: k + 1, title: keyword, role: 'redactor' as const, keyword, status: 'aprobado' as const })));
    h.briefs.length = 0;
    expect((await materialize(T, p.id)).errores).toEqual([]);
    const slots = await slotsOf(now.id);
    expect(h.briefs).toEqual([]);
    expect(slots.find((s) => s.keyword === 'papel pintado')).toMatchObject({ briefId: bOld });
    expect(slots.find((s) => s.keyword === 'cocinas blancas')).toMatchObject({ status: 'saltado', briefId: null });
    expect((await db.select().from(seoBriefs).where(eq(seoBriefs.id, bOld)))[0].cycleLineId).toBe(lNow);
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
    // Si ya no cabe, la anterior no se cierra: se avisa y dice cómo salir.
    await db.update(projects).set({ monthlyHours: '2.5' }).where(eq(projects.id, P));
    await expect(startWaiting(T, P)).rejects.toThrow(/La anterior sigue abierta.*rechaza la aprobada/);
    expect(await relayPass(T, P)).toMatchObject({ started: false, closed: false });
    expect((await db.select().from(seoCycles).where(eq(seoCycles.id, active.id)))[0].status).toBe('activo');
    expect((await listAlerts(T, P)).find((a) => a.kind === 'relevo')).toMatchObject({ severity: 'grave', title: 'La estrategia aprobada no ha podido empezar' });
    await db.update(projects).set({ monthlyHours: '10' }).where(eq(projects.id, P));
    const started = await startWaiting(T, P);
    expect(started).toBeTruthy();
    expect(await startWaiting(T, P)).toBeNull();
    const rows = await db.select().from(seoCycles).where(eq(seoCycles.projectId, P));
    expect(rows.filter((r) => r.status === 'activo').map((r) => r.id)).toEqual([started]);
    expect(rows.find((r) => r.id === active.id)).toMatchObject({ status: 'cerrado' });
  });
});
