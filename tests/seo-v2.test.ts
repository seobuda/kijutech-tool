// SEO v2 (26 dic 2026): tareas explicadas, clientes por prioridad, novedades, ensayos y simulador DEMO.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { db } from '@/lib/db/drizzle';
import { findings, kbFeedItems, projects, seoArticles, seoBriefs, seoCycles, seoCycleSlots, seoLinkSuggestions, seoNewsImpacts, seoPlanItems, seoTaskEvents, seoTasks, tenants, users } from '@/lib/db/schema';
import { registerClientGoals, registerDemoSerp, registerSerpSource, serpSource, type SerpSource } from '@/lib/core/capabilities';
import { DEMO_SLUG, demoMode } from '@/lib/core/demo';
import { clientState, isStale, type ClientFacts } from '@/lib/seo/cartera/rules';
import { listClients, listPending } from '@/lib/seo/cartera/cartera';
import { failureOf, ideasFor, organicFor, volumeFor } from '@/lib/seo/demo/reglas';
import { demoSerpSource, registerDemo } from '@/lib/seo/demo/simulador';
import { deleteDemo, demoContents, demoTenantId, seedDemo } from '@/lib/seo/demo/sembrar';
import { listAlerts } from '@/lib/seo/estrategia/avisos';
import { ESTRATEGIA_GOALS } from '@/lib/estrategia/register';
import { openChange } from '@/lib/seo/estrategia/cambio';
import { listPast } from '@/lib/seo/estrategia/historial';
import { listNotes } from '@/lib/seo/estrategia/notas';
import { approveStrategy } from '@/lib/seo/estrategia/aprobar';
import { openProposal } from '@/lib/seo/estrategia/propuesta';
import { getActive } from '@/lib/seo/estrategia/seguimiento';
import { getReviewProgram } from '@/lib/seo/resenas/programa';
import { keywordKey } from '@/lib/seo/demanda/rules';
import { compareExperiment, impactsOf, newsTopics } from '@/lib/seo/novedades/rules';
import { createExperiment, finishExperiment, listExperiments, listNews, matchNews, newsToTasks, reviewNews, startExperiment } from '@/lib/seo/novedades/novedades';
import { techniqueRecipe } from '@/lib/seo/plan/rules';
import { buildBrief } from '@/lib/seo/contenido/briefs';
import { withdrawArticle } from '@/lib/seo/articulos/articulos';
import { cycleAlerts, pickContent } from '@/lib/seo/estrategia/ciclos';
import { canSpend, dataSpentThisMonth, recordDataSpend } from '@/lib/seo/gasto';
import { decideProposal } from '@/lib/seo/inventario/inventario';
import { addDays, dayList, linkTasks, nextMove, sortTasks, stepsOf, verifyDaysOf } from '@/lib/seo/tareas/rules';
import { answerTask, assignTask, listTasks, madridToday, syncTasks, taskEvents, teamLoad } from '@/lib/seo/tareas/tareas';

const calm: ClientFacts = { open: 2, late: 0, minutes: 60, critical: 0, toApprove: 0, plan: 'aprobado', trendPct: 2, noData: false };
describe('SEO v2 · clientes por prioridad (reglas)', () => {
  it('manda lo grave y se ve un solo motivo', () => {
    expect(clientState(calm)).toMatchObject({ tone: 'bien', label: 'En marcha' });
    const grave = clientState({ ...calm, critical: 2, trendPct: -40, late: 3 });
    expect(grave).toMatchObject({ tone: 'mal', label: '2 problemas graves' });
    expect(grave.score).toBeGreaterThan(clientState({ ...calm, trendPct: -40 }).score);
    expect(clientState({ ...calm, trendPct: -19 }).tone).toBe('bien');
    expect(clientState({ ...calm, trendPct: null, noData: true }).label).toBe('Sin datos de Google');
  });
  it('datos viejos', () => {
    expect(isStale('2026-12-20', '2026-12-26', 5)).toBe(true);
    expect(isStale('2026-12-21', '2026-12-26', 5)).toBe(false);
    expect(isStale(null, '2026-12-26', 5)).toBe(false);
  });
});

describe('SEO v2 · novedades y ensayos (reglas)', () => {
  const p = { id: 'a', isLocal: true, articles: 0, technical: 0, hasLinksLine: false, hasAiPanel: false };
  it('solo dice que afecta si hay un motivo comprobable', () => {
    expect(newsTopics({ title: 'Cambios en las reseñas de Google Maps', summary: null, kind: 'novedad' })).toEqual(['local']);
    expect(impactsOf(['local'], [p, { ...p, id: 'b', isLocal: false }])).toEqual([{ projectId: 'a', reason: 'Depende de la ficha y del mapa' }]);
    expect(impactsOf(['contenido', 'tecnico'], [p])).toEqual([]);
    expect(impactsOf(newsTopics({ title: 'Core update', summary: null, kind: 'core_update' }), [p])).toHaveLength(1);
  });
  it('el ensayo resta lo que se mueven las páginas de control', () => {
    const per = (clicks: number, impressions = 1000, position = 10) => ({ clicks, impressions, position });
    expect(compareExperiment('clics', { before: per(100), after: per(130) }, { before: per(100), after: per(128) }).verdict).toBe('sin_diferencia');
    expect(compareExperiment('clics', { before: per(100), after: per(130) }, { before: per(100), after: per(100) }).verdict).toBe('funciona');
    expect(compareExperiment('clics', { before: per(5), after: per(50) }, null).verdict).toBe('sin_datos');
    expect(compareExperiment('posicion', { before: per(1, 500, 9), after: per(1, 500, 6) }, null)).toMatchObject({ diff: 3, verdict: 'funciona' });
  });
});

describe('SEO v2 · simulador (reglas)', () => {
  const now = new Date('2026-12-26T10:00:00Z');
  it('sale igual para la misma pregunta, sin dominios de verdad', () => {
    const own = { domain: 'cliente.example', url: 'https://cliente.example/x' };
    const a = organicFor('reforma de baños', own, now, 30);
    expect(a).toEqual(organicFor('reforma de baños', own, now, 30));
    expect(a).toHaveLength(30);
    expect(new Set(a.map((x) => x.domain)).size).toBe(30);
    for (const x of a) expect(x.domain).toMatch(/\.example$/);
    expect(volumeFor('reforma de baños')).toBeGreaterThanOrEqual(10);
    expect(ideasFor(['implantes']).length).toBeGreaterThan(3);
  });
  it('sabe fallar a propósito', () => {
    expect([failureOf('demo:saldo'), failureOf('x demo:error'), failureOf('demo:vacio x'), failureOf('normal', ''), failureOf('normal', 'saldo')]).toEqual(['saldo', 'error', 'vacio', null, 'saldo']);
  });
});

describe('SEO v2 · cuenta DEMO, de principio a fin', () => {
  let tenantId = '';
  let otherTenant = '';
  let ids: { id: string; name: string }[] = [];
  const prevReal = (globalThis as { __kijuSerpSource?: SerpSource | null }).__kijuSerpSource ?? null;
  const real = { isConnected: vi.fn(async () => true), search: vi.fn(async () => ({ organic: [], localPack: [], costUsd: 0.01 })), volumes: vi.fn(async () => ({ volumes: new Map(), costUsd: 0.01 })) };

  beforeAll(async () => {
    vi.stubEnv('SEO_DEMO', '1');
    if (await demoTenantId()) await deleteDemo(DEMO_SLUG);
    registerClientGoals(ESTRATEGIA_GOALS);
    const r = await seedDemo();
    tenantId = r.tenantId;
    ids = r.projects;
    const [o] = await db.insert(tenants).values({ name: 'SEO v2 otra', slug: `seov2-${randomUUID().slice(0, 8)}` }).returning();
    otherTenant = o.id;
    registerSerpSource(real as unknown as SerpSource);
    registerDemo();
  }, 300_000);
  afterAll(async () => {
    registerDemoSerp(null);
    (globalThis as { __kijuSerpSource?: SerpSource | null }).__kijuSerpSource = prevReal;
    vi.stubEnv('SEO_DEMO', '1');
    await deleteDemo(DEMO_SLUG);
    await db.delete(tenants).where(eq(tenants.id, otherTenant));
    vi.unstubAllEnvs();
  }, 120_000);

  const pid = (i = 0) => ids[i].id;

  it('la DEMO contesta con el simulador y una cuenta real, nunca', async () => {
    const src = serpSource()!;
    const q = { keyword: 'implantes dentales zaragoza', location: 'Spain', language: 'es' };
    const d = await src.search(tenantId, q);
    expect(d.costUsd).toBe(0);
    expect(d.organic.length).toBe(10);
    expect(real.search).not.toHaveBeenCalled();
    await src.search(otherTenant, q);
    expect(real.search).toHaveBeenCalledTimes(1);
    await expect(demoSerpSource.search(otherTenant, q)).rejects.toThrow(/DEMO/);
    await expect(src.search(tenantId, { ...q, keyword: 'demo:saldo' })).rejects.toThrow(/sin saldo/);
    expect((await src.volumes!(tenantId, ['demo:vacio'], 'Spain', 'es')).volumes.get('demo:vacio')).toBeNull();
  });
  it('con la variable apagada, la DEMO no llega a la fuente de pago', async () => {
    vi.stubEnv('SEO_DEMO', '');
    expect(await demoMode(tenantId)).toBe('bloqueada');
    expect(await demoMode(otherTenant)).toBe('real');
    await expect(serpSource()!.search(tenantId, { keyword: 'x', location: 'Spain', language: 'es' })).rejects.toThrow(/apagado/);
    await expect(deleteDemo(DEMO_SLUG)).rejects.toThrow(/SEO_DEMO/);
    // Igual que producción: sin simulador registrado tampoco llega.
    registerDemoSerp(null);
    const antes = real.search.mock.calls.length;
    await expect(serpSource()!.search(tenantId, { keyword: 'x', location: 'Spain', language: 'es' })).rejects.toThrow(/apagado/);
    expect(await serpSource()!.isConnected(tenantId)).toBe(false);
    expect(real.search.mock.calls.length).toBe(antes);
    await serpSource()!.search(otherTenant, { keyword: 'x', location: 'Spain', language: 'es' });
    expect(real.search.mock.calls.length).toBe(antes + 1);
    registerDemo();
    vi.stubEnv('SEO_DEMO', '1');
    await expect(deleteDemo('otra')).rejects.toThrow(/confirma/);
  });

  it('cada tarea lleva porqué, pasos y cómo saber que está bien, y repetir la pasada no duplica', async () => {
    const a = await listTasks(tenantId, { projectId: pid() });
    expect(a.length).toBeGreaterThan(2);
    for (const t of a) {
      expect(t.why.length, t.title).toBeGreaterThan(5);
      expect(t.gain.length, t.title).toBeGreaterThan(5);
      expect(t.steps.length, t.title).toBeGreaterThan(0);
      expect(t.doneWhen.length, t.title).toBeGreaterThan(5);
      expect(t.assigneeId, t.title).toBeTruthy();
    }
    await syncTasks(tenantId, pid());
    expect((await listTasks(tenantId, { projectId: pid() })).length).toBe(a.length);
    // Lo no aprobado no es una tarea.
    expect(a.some((t) => t.title.startsWith('Reforzar «') && t.origin === 'plan')).toBe(false);
  });
  it('responder deja historial, y otra cuenta no puede tocarla', async () => {
    const [t] = (await listTasks(tenantId, { projectId: pid(1), status: ['pendiente'] }));
    const by = { name: 'Prueba', userId: (await db.select({ id: users.id }).from(users).where(eq(users.tenantId, tenantId)).limit(1))[0].id };
    expect((await answerTask(otherTenant, t.id, { kind: 'hecha', completar: true }, by)).ok).toBe(false);
    expect((await answerTask(tenantId, t.id, { kind: 'esperar', reason: 'hoy_no' }, by)).ok).toBe(true);
    const w = (await listTasks(tenantId, { projectId: pid(1) })).find((x) => x.id === t.id)!;
    expect(w.status).toBe('esperando');
    expect(w.waitUntil).toBe(addDays(madridToday(), 1));
    expect((await answerTask(tenantId, t.id, { kind: 'reabrir' }, by)).ok).toBe(true);
    // Quien pide ayuda recibe la respuesta en la misma tarea, que vuelve a «Por hacer». Solo si la ha pedido.
    expect((await answerTask(tenantId, t.id, { kind: 'responder', note: 'Usa la portada' }, by)).ok).toBe(false);
    expect((await answerTask(tenantId, t.id, { kind: 'esperar', reason: 'atascado', note: '¿Qué página?' }, by)).ok).toBe(true);
    expect((await teamLoad(tenantId)).reduce((n, l) => n + l.stuck, 0)).toBeGreaterThan(0);
    expect((await answerTask(tenantId, t.id, { kind: 'responder', note: ' ' }, by)).ok).toBe(false);
    expect((await answerTask(otherTenant, t.id, { kind: 'responder', note: 'Usa la portada' }, by)).ok).toBe(false);
    expect((await answerTask(tenantId, t.id, { kind: 'responder', note: 'Usa la portada' }, by)).ok).toBe(true);
    expect((await listTasks(tenantId)).find((x) => x.id === t.id)?.status).toBe('pendiente');
    expect((await taskEvents(tenantId, t.id))[0]).toMatchObject({ kind: 'respondida', note: 'Usa la portada' });
    expect((await answerTask(tenantId, t.id, { kind: 'hecha', completar: true }, by)).ok).toBe(true);
    expect((await taskEvents(tenantId, t.id)).length).toBeGreaterThanOrEqual(3);
    expect(await taskEvents(otherTenant, t.id)).toEqual([]);
    expect((await assignTask(tenantId, t.id, randomUUID(), by)).ok).toBe(false);
  });
  it('lo que decide una persona se respeta: responsable, «sin asignar» y cliente en pausa', async () => {
    const [t] = await listTasks(tenantId, { projectId: pid(2), status: ['pendiente'] });
    const by = { name: 'Prueba', userId: (await db.select({ id: users.id }).from(users).where(eq(users.tenantId, tenantId)).limit(1))[0].id };
    const leer = async () => (await listTasks(tenantId, { projectId: pid(2) })).find((x) => x.id === t.id)!;
    await assignTask(tenantId, t.id, null, by);
    await syncTasks(tenantId, pid(2));
    expect((await leer()).assigneeId).toBeNull();
    await assignTask(tenantId, t.id, t.assigneeId, by);
    await db.update(projects).set({ status: 'paused' }).where(eq(projects.id, pid(2)));
    expect((await listTasks(tenantId)).some((x) => x.projectId === pid(2))).toBe(false);
    await db.update(projects).set({ status: 'active' }).where(eq(projects.id, pid(2)));
    expect((await listTasks(tenantId)).some((x) => x.projectId === pid(2))).toBe(true);
  });
  it('una tarea de enlaces que baja del quinto puesto no se da por resuelta', async () => {
    const [t] = (await listTasks(tenantId, { projectId: pid() })).filter((x) => x.origin === 'enlaces');
    expect(t).toBeTruthy();
    const all = linkTasks([1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: String(n), from: `https://a.example/${n}`, to: `https://a.example/d${n}`, anchor: 'x', reason: 'r', priority: 1 })), pid());
    expect(all).toHaveLength(7);
    expect(all.every((x) => x.priority >= 2)).toBe(true);
    expect((await db.select().from(seoLinkSuggestions).where(eq(seoLinkSuggestions.projectId, pid()))).length).toBeGreaterThan(0);
  });
  it('una propuesta sin decidir no deja al ciclo sin temas; un artículo aprobado sí reserva el suyo', async () => {
    const pick = () => pickContent(tenantId, pid(1), 'contenido' as never);
    const primero = await pick();
    expect(primero).toBeTruthy();
    const [a] = await db.insert(seoArticles).values({ tenantId, projectId: pid(1), title: 'x', keyword: primero!.keyword, dedupeKey: keywordKey(primero!.keyword), why: 'x' }).onConflictDoUpdate({ target: [seoArticles.projectId, seoArticles.dedupeKey], set: { decision: 'propuesta', briefId: null } }).returning();
    expect((await pick())?.keyword).toBe(primero!.keyword);
    expect(await decideProposal(tenantId, pid(1), a.id, 'aprobada', 'Prueba')).toMatchObject({ ok: true });
    expect((await pick())?.keyword).not.toBe(primero!.keyword);
    // Aprobado por error: se retira y se puede recuperar. Otra cuenta no puede.
    await expect(withdrawArticle(otherTenant, a.id, 'x')).rejects.toThrow();
    // Retirado mientras se prepara: el brief se archiva y el trabajo en cola ni gasta ni lo resucita.
    const [suBrief] = await db.insert(seoBriefs).values({ tenantId, projectId: pid(1), keyword: 'brief a medias (prueba)', status: 'preparando', createdBy: 'Prueba' }).returning();
    await db.update(seoArticles).set({ briefId: suBrief.id }).where(eq(seoArticles.id, a.id));
    await withdrawArticle(tenantId, a.id, 'Prueba');
    expect(await buildBrief({ heartbeat: async () => undefined }, tenantId, suBrief.id)).toMatchObject({ skipped: 'brief retirado' });
    expect((await db.select().from(seoBriefs).where(eq(seoBriefs.id, suBrief.id)))[0].status).toBe('archivado');
    expect((await pick())?.keyword).toBe(primero!.keyword);
    expect(await decideProposal(tenantId, pid(1), a.id, 'propuesta', 'Prueba')).toMatchObject({ ok: true });
    // Con un brief del trimestre sobre lo mismo no se aprueba otro.
    const [otro] = await db.insert(seoBriefs).values({ tenantId, projectId: pid(1), keyword: a.keyword.toUpperCase(), status: 'borrador', createdBy: 'Prueba' }).returning();
    expect((await decideProposal(tenantId, pid(1), a.id, 'aprobada', 'Prueba')).ok).toBe(false);
    await db.update(seoBriefs).set({ status: 'archivado' }).where(eq(seoBriefs.id, otro.id));
  });
  it('las imágenes no se comen el tope de los datos', async () => {
    const antes = await dataSpentThisMonth(pid(3));
    await recordDataSpend(tenantId, pid(3), 'gemini', 'seo.imagen', 50);
    expect(await dataSpentThisMonth(pid(3))).toBe(antes);
    expect((await canSpend(pid(3), 0.01)).ok).toBe(true);
  });
  it('una mejora descartada cierra su tarea', async () => {
    const [i] = await db.select().from(seoPlanItems).where(and(eq(seoPlanItems.projectId, pid(2)), eq(seoPlanItems.planKey, 'demo:titulos')));
    await db.update(seoPlanItems).set({ status: 'descartada' }).where(eq(seoPlanItems.id, i.id));
    await syncTasks(tenantId, pid(2));
    const [t] = await db.select().from(seoTasks).where(and(eq(seoTasks.projectId, pid(2)), eq(seoTasks.originRef, i.id)));
    expect(t.status).toBe('cerrada');
    expect((await db.select().from(seoTaskEvents).where(eq(seoTaskEvents.taskId, t.id))).length).toBeGreaterThan(0);
  });

  it('clientes: primero el que tiene un problema grave; el que no tiene datos lo dice', async () => {
    const l = await listClients(tenantId);
    expect(l).toHaveLength(4);
    expect(l[0].name).toBe('Clínica Dental Arrayán');
    expect(l[0].trendPct).toBeLessThan(-10);
    expect(l.find((c) => c.name === 'Fisioterapia Olmo Alto')).toMatchObject({ noData: true, clicks: null, trendPct: null, plan: 'sin_plan' });
    expect(await listClients(otherTenant)).toEqual([]);
    const pend = await listPending(tenantId);
    expect(pend.some((p) => p.kind === 'plan')).toBe(true);
    expect(pend.some((p) => p.kind === 'atascos')).toBe(true);
    expect(await listPending(otherTenant)).toEqual([]);
  });

  it('estrategias de la DEMO: una por decidir, una en la semana 7, un historial y un cliente vacío', async () => {
    const p = (await openProposal(tenantId, pid()))!;
    expect(p).toMatchObject({ kind: 'inicial', status: 'pendiente' });
    // 12 h al mes: las dos primeras se quedan sin temas y entra una tercera. El contrato queda repartido.
    expect(p.doc.bets.map((b) => b.title)).toEqual(['Mejorar páginas que ya están cerca', 'Enlazar mejor las páginas de la web', 'Artículos nuevos']);
    expect(p.doc.hours).toMatchObject({ total: 36, bets: 23 });
    expect(p.doc.hours.unassigned).toBeUndefined();
    expect(p.doc.goal).toMatchObject({ title: 'Más solicitudes de primera visita', provisional: false, objectiveId: expect.any(String) });
    expect(await getActive(tenantId, pid())).toBeNull();
    expect(await getReviewProgram(tenantId, pid())).toMatchObject({ status: 'activo', baseline: { votes: 31 }, now: { votes: 52 } });
    const a = (await getActive(tenantId, pid(1)))!;
    expect(a).toMatchObject({ week: 7, weeks: 13 });
    expect(a.bets.map((b) => b.answers.signal.state)).toEqual(['buena_senal', 'sin_senal']);
    // Las señales de los enlaces no se miran después de su resultado ni con la estrategia terminada.
    const { signal, result } = a.bets[1].answers;
    expect(signal.checkOn! <= result.checkOn! && signal.checkOn! <= a.endsOn).toBe(true);
    expect((await openChange(tenantId, pid(1)))?.change).toMatchObject({ from: { key: a.bets[1].key }, to: { key: 'contenido_cadencia' } });
    expect((await listNotes(tenantId, pid(1))).map((n) => Boolean(n.answer))).toEqual([false, true]);
    expect((await listAlerts(tenantId, pid(1))).some((x) => x.kind === 'cliente')).toBe(true);
    // Lo ya encargado lleva su referencia inventada: ni aviso de encargo cortado ni un enlace a ClickUp.
    const [cycle] = await db.select().from(seoCycles).where(eq(seoCycles.id, a.cycleId));
    const ordered = await db.select({ ref: seoPlanItems.requestRef, url: seoPlanItems.requestUrl }).from(seoCycleSlots).innerJoin(seoPlanItems, eq(seoPlanItems.id, seoCycleSlots.planItemId)).where(and(eq(seoCycleSlots.cycleId, a.cycleId), eq(seoCycleSlots.status, 'encargado')));
    expect(ordered.length).toBeGreaterThan(0);
    expect(ordered.every((o) => o.ref?.startsWith('demo:') && o.url === null)).toBe(true);
    expect(await cycleAlerts(cycle)).toEqual([]);
    expect((await listAlerts(tenantId, pid(1))).filter((x) => x.title.startsWith('Revisa en ClickUp'))).toEqual([]);
    const past = await listPast(tenantId, pid(2));
    expect(past.map((x) => x.status).sort()).toEqual(['cerrado', 'leido', 'leido', 'leido']);
    // Un ejemplo de cada veredicto.
    expect(past.filter((x) => x.status === 'leido').flatMap((x) => x.bets.map((b) => b.verdict)).sort()).toEqual(['funciono', 'no_concluyente', 'no_funciono', 'no_medible', 'no_se_hizo']);
    expect(await getActive(tenantId, pid(3))).toBeNull();
    expect(await openProposal(tenantId, pid(3))).toBeNull();
    expect(await listPast(tenantId, pid(3))).toEqual([]);
  });
  it('aprobar la estrategia aprueba todos los trabajos, no encarga nada y otra cuenta no puede', async () => {
    const p = (await openProposal(tenantId, pid()))!;
    const works = p.doc.bets.flatMap((b) => b.topics).length;
    const items = (await db.select().from(seoPlanItems).where(eq(seoPlanItems.projectId, pid()))).length;
    await expect(approveStrategy(otherTenant, pid(), p.id, 'x')).rejects.toThrow(/no encontrado/);
    expect(await openProposal(tenantId, pid())).toMatchObject({ id: p.id, status: 'pendiente' });
    const { cycleId } = await approveStrategy(tenantId, pid(), p.id, 'Prueba');
    const slots = await db.select().from(seoCycleSlots).where(eq(seoCycleSlots.cycleId, cycleId!));
    expect(works).toBeGreaterThan(0);
    expect(slots).toHaveLength(works);
    expect(slots.every((s) => s.status === 'aprobado' && s.approvedBy === 'Prueba')).toBe(true);
    expect((await getActive(tenantId, pid()))?.cycleId).toBe(cycleId);
    expect((await db.select().from(seoPlanItems).where(eq(seoPlanItems.projectId, pid()))).length).toBe(items);
  });

  it('novedades: a quién toca, una tarea por cliente y sin repetir', async () => {
    const news = await listNews(tenantId);
    expect(news[0].kind).toBe('core_update');
    expect(news[0].impacts).toHaveLength(4);
    const res = news.find((n) => n.topics.includes('local'))!;
    expect(res.impacts.map((i) => i.name)).not.toContain('Academia Faro Norte');
    const one = [res.impacts[0].projectId];
    expect(await newsToTasks(otherTenant, res.id, one, 'x')).toBeNull();
    expect(await newsToTasks(tenantId, res.id, one, 'Prueba')).toEqual({ created: 1 });
    expect(await newsToTasks(tenantId, res.id, one, 'Prueba')).toEqual({ created: 0 });
    // Un proyecto sin relación con la novedad no recibe tarea aunque se pida.
    expect(await newsToTasks(tenantId, news[0].id, [randomUUID()], 'Prueba')).toEqual({ created: 0 });
    const [imp] = await db.select().from(seoNewsImpacts).where(and(eq(seoNewsImpacts.feedItemId, res.id), eq(seoNewsImpacts.projectId, one[0])));
    expect((await listTasks(tenantId, { projectId: one[0] })).some((t) => t.id === imp.taskId && t.origin === 'novedad')).toBe(true);
    expect(await reviewNews(otherTenant, news[0].id, 'no_aplica', 'x')).toBe(false);
    await syncTasks(tenantId, one[0]);
    expect((await listTasks(tenantId, { projectId: one[0] })).find((t) => t.id === imp.taskId)?.status).toBe('pendiente');
    expect((await matchNews(otherTenant)).items).toBe(0);
  });

  it('ensayos: valida, abre su tarea y no se mide sin datos', async () => {
    const base = { projectId: pid(2), title: 'Título con año', hypothesis: 'Entrará más gente con el año.', change: 'Añadir el año', metric: 'clics', testUrls: ['https://academia-faronorte.example/curso-de-ingles-b2/'], controlUrls: [] as string[], days: 28 };
    expect((await createExperiment(tenantId, { ...base, controlUrls: base.testUrls }, 'P')).ok).toBe(false);
    expect((await createExperiment(tenantId, { ...base, testUrls: ['javascript:alert(1)'] }, 'P')).ok).toBe(false);
    expect((await createExperiment(otherTenant, base, 'P')).ok).toBe(false);
    const r = await createExperiment(tenantId, base, 'P');
    expect(r.ok).toBe(true);
    expect((await finishExperiment(tenantId, r.id!, 'Terminado ya', false)).ok).toBe(false);
    expect((await startExperiment(tenantId, r.id!, 'P')).ok).toBe(true);
    expect((await startExperiment(tenantId, r.id!, 'P')).ok).toBe(false);
    const e = (await listExperiments(tenantId)).find((x) => x.id === r.id)!;
    expect(e).toMatchObject({ status: 'en_marcha', startsOn: madridToday(), endsOn: addDays(madridToday(), 28), result: null });
    const run = (await listExperiments(tenantId)).find((x) => x.title.startsWith('Precio en el título'))!;
    expect(run.result).not.toBeNull();
    expect((await finishExperiment(tenantId, r.id!, 'No se puede tocar', true)).ok).toBe(true);
    expect((await listTasks(tenantId, { projectId: pid(2) })).find((t) => t.originRef === r.id)?.status).toBe('cerrada');
  });

  it('enseña lo que borraría y al borrar no toca otra cuenta', async () => {
    const c = await demoContents();
    expect(c.tables.find((t) => t.table === 'projects')?.rows).toBe(4);
    const [n] = await db.insert(kbFeedItems).values({ tenantId: otherTenant, domain: 'seo', sourceKey: 'p', hash: randomUUID(), title: 'De otra cuenta', kind: 'novedad' }).returning();
    await deleteDemo(DEMO_SLUG);
    expect(await demoTenantId()).toBeNull();
    expect(await db.select().from(projects).where(eq(projects.id, pid()))).toHaveLength(0);
    expect(await db.select().from(findings).where(eq(findings.tenantId, tenantId))).toHaveLength(0);
    expect(await db.select().from(kbFeedItems).where(eq(kbFeedItems.id, n.id))).toHaveLength(1);
  }, 120_000);
});

describe('SEO v2 · tareas (reglas)', () => {
  const hoy = '2026-12-26';
  const t = (x: Partial<Parameters<typeof sortTasks>[0][number]> & { id: string }) => ({ priority: 2, dueOn: null, returns: 0, confidence: 'confirmado', minutes: 30, createdAt: '2026-12-01', ...x });
  it('primero lo que ha vuelto, después lo vencido y luego la prioridad', () => {
    const l = sortTasks([t({ id: 'normal' }), t({ id: 'urgente', priority: 1 }), t({ id: 'vencida', priority: 3, dueOn: '2026-12-20' }), t({ id: 'vuelta', priority: 3, returns: 1 })], hoy) as { id: string }[];
    expect(l.map((x) => x.id)).toEqual(['vuelta', 'vencida', 'urgente', 'normal']);
  });
  it('el día se corta por horas y nunca queda vacío si hay trabajo', () => {
    expect(dayList([{ minutes: 500 }, { minutes: 10 }])).toMatchObject({ today: [{ minutes: 500 }], later: [{ minutes: 10 }] });
    expect(dayList([{ minutes: 200 }, { minutes: 160 }, { minutes: 5 }]).today).toHaveLength(2);
    expect(dayList([])).toEqual({ today: [], later: [] });
  });
  it('lo hecho se comprueba: bien se cierra, mal vuelve y sin dato espera', () => {
    const hecha = { origin: 'hallazgo', status: 'hecha', verifyOn: hoy, waitUntil: null };
    expect(nextMove(hecha, { alive: true, verdict: 'bien' }, hoy)?.status).toBe('verificada');
    expect(nextMove(hecha, { alive: true, verdict: 'mal' }, hoy)).toMatchObject({ status: 'pendiente', returned: true });
    expect(nextMove(hecha, { alive: true }, hoy)).toMatchObject({ status: 'hecha', verifyOn: '2027-01-02' });
    expect(nextMove({ ...hecha, verifyOn: '2026-12-30' }, { alive: true, verdict: 'mal' }, hoy)).toBeNull();
  });
  it('un artículo que cambia vuelve a pedir su revisión, y cada tarea espera lo suyo', () => {
    expect(nextMove({ origin: 'articulo', status: 'cerrada', verifyOn: null, waitUntil: null }, { alive: true }, hoy)).toEqual({ status: 'pendiente', event: 'toca_otra_vez' });
    expect(nextMove({ origin: 'plan', status: 'cerrada', verifyOn: null, waitUntil: null }, { alive: true }, hoy)).toBeNull();
    expect([verifyDaysOf({ origin: 'solape', dedupeKey: 'solape:1:diferenciar' }), verifyDaysOf({ origin: 'solape', dedupeKey: 'solape:1:unir' }), verifyDaysOf({ origin: 'plan', dedupeKey: 'p' }, 45), verifyDaysOf({ origin: 'articulo', dedupeKey: 'a' })]).toEqual([28, 7, 45, 2]);
  });
  it('la espera termina en su fecha y «no es un problema» se respeta', () => {
    expect(nextMove({ origin: 'plan', status: 'esperando', verifyOn: null, waitUntil: hoy }, { alive: true }, hoy)?.status).toBe('pendiente');
    expect(nextMove({ origin: 'plan', status: 'no_problema', verifyOn: null, waitUntil: '2027-03-01' }, { alive: true }, hoy)).toBeNull();
    expect(nextMove({ origin: 'plan', status: 'pendiente', verifyOn: null, waitUntil: null }, { alive: false }, hoy)?.status).toBe('cerrada');
    // Una petición de ayuda no caduca sin respuesta.
    expect(nextMove({ origin: 'plan', status: 'esperando', waitReason: 'atascado', verifyOn: null, waitUntil: '2026-01-01' }, { alive: true }, hoy)).toBeNull();
  });
  it('la receta se parte en pasos sin cortar abreviaturas', () => {
    expect(stepsOf('Abre la página (p. ej. la portada). Cambia el título; guarda.')).toEqual(['Abre la página (p. ej. la portada)', 'Cambia el título', 'Guarda']);
    // Ningún paso de las recetas pasa de 24 palabras (contenido-interfaz).
    const fuente = readFileSync('lib/seo/plan/rules.ts', 'utf8');
    const recetas = [...fuente.matchAll(/technique: '(\w+)'/g)].map((m) => techniqueRecipe(m[1])).filter(Boolean);
    expect(recetas.length).toBeGreaterThan(30);
    expect(recetas.flatMap((r) => stepsOf(r)).filter((p) => p.split(/\s+/).length > 24)).toEqual([]);
  });
});
