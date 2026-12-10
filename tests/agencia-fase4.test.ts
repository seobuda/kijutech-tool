// Agencia autónoma, fase 4 (11 dic 2026): objetivos con juez y topes por periodo, tablero, órdenes del periodo, proyecto
// propio y la base del bloque H. Sin IA ni APIs reales: pasos, métrica, herramienta de trabajo y juez simulados.
// El escenario «posicionar web propia X» es el criterio del paso 4.3 en modo simulado.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '@/lib/db/drizzle';
import { agtBoardCards, agtGoalMetrics, agtGoals, agtGoalTurns, agtPrograms, clients, jobs, jobSchedules, projects, tenants, users, type AgtGoal } from '@/lib/db/schema';
import {
  _unregisterGoalStepKind,
  goalStepKind,
  registerGoalMetric,
  registerGoalStepKind,
  registerWorkSource,
  setChangeProposer,
  setSwitchReader,
  workSource,
  type GoalStepKind,
  type WorkSource
} from '@/lib/core/capabilities';
import {
  blockTransition,
  capVerdict,
  codeVerdict,
  combineVerdicts,
  cycleBatch,
  failStartTransition,
  GOAL_TEMPLATES,
  isoWeekKey,
  nextPeriodStartDate,
  parseJudge,
  periodKey,
  periodStartDate,
  planFromTemplate,
  readyCards,
  summarizeBoard
} from '@/lib/agentes/goals/rules';
import { activateGoal, cancelGoal, createGoal, createProgram, GoalError, setProgramStatus, type GoalInput } from '@/lib/agentes/goals/store';
import { blockCard, createCard, failStart, goalCards } from '@/lib/agentes/goals/board';
import { runApprovedStep, runGoalTurn, type JudgeInput } from '@/lib/agentes/goals/runner';
import { ensureGoalSchedules, goalsTick } from '@/lib/agentes/goals/register';
import { runProgramsTick } from '@/lib/agentes/goals/programs';
import { setProjectOwn } from '@/lib/projects/own';
import { articleQueue, buildStructure, intentOf, linkPlan } from '@/lib/seo/goal-rules';
import { AUTOMATIONS } from '@/lib/operaciones/automations';
import { _resetBudgetCache } from '@/lib/ai/budget';

const S = { type: 'object' as const, properties: {} };
const ROOT = path.resolve(__dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// --- Reglas puras ------------------------------------------------------------------------------------------------

describe('reglas puras de objetivos', () => {
  it('periodos: clave y comienzo (hora de Madrid)', () => {
    const d = new Date('2027-01-06T10:00:00Z'); // miércoles
    expect(periodKey(d, 'dia')).toBe('2027-01-06');
    expect(periodKey(d, 'mes')).toBe('2027-01');
    expect(periodKey(d, 'semana')).toBe(isoWeekKey('2027-01-06'));
    expect(periodStartDate(d, 'semana')).toBe('2027-01-04');
    expect(nextPeriodStartDate(d, 'semana')).toBe('2027-01-11');
    expect(nextPeriodStartDate(d, 'mes')).toBe('2027-02-01');
    // 23:30 UTC del 31 dic ya es 1 de enero en Madrid.
    expect(periodKey(new Date('2026-12-31T23:30:00Z'), 'mes')).toBe('2027-01');
  });

  it('topes: de por vida para el objetivo; del periodo y globales esperan', () => {
    const base = { turnsUsed: 0, maxTurns: 10, spentUsd: 0, maxUsd: 5, periodTurns: 0, periodMaxTurns: 3, periodUsd: 0, periodMaxUsd: 1, globalDayUsd: 0, globalDailyUsd: 3, globalMonthUsd: 0, globalMonthlyUsd: 20 };
    expect(capVerdict(base).ok).toBe(true);
    expect(capVerdict({ ...base, turnsUsed: 10 })).toMatchObject({ ok: false, scope: 'vida' });
    expect(capVerdict({ ...base, spentUsd: 5 })).toMatchObject({ ok: false, scope: 'vida' });
    expect(capVerdict({ ...base, periodTurns: 3 })).toMatchObject({ ok: false, scope: 'periodo' });
    expect(capVerdict({ ...base, periodUsd: 1.2 })).toMatchObject({ ok: false, scope: 'periodo' });
    expect(capVerdict({ ...base, globalDayUsd: 3 })).toMatchObject({ ok: false, scope: 'global_dia' });
    expect(capVerdict({ ...base, globalMonthUsd: 25 })).toMatchObject({ ok: false, scope: 'global_mes' });
  });

  it('veredicto: la métrica cumplida manda; el juez no cierra lo que el código no da por hecho', () => {
    const board = { runnable: 0, agentRunning: 0, humanOpen: 0, review: 0, blocked: 0, scheduledNext: null, open: 0 };
    const metric = { key: 'm', op: '>=' as const, target: 10 };
    expect(codeVerdict({ metric, value: 12, board: { ...board, runnable: 3 }, progressed: true }).verdict).toBe('hecho');
    expect(codeVerdict({ metric, value: 2, board: { ...board, humanOpen: 1 }, progressed: false }).verdict).toBe('esperar');
    expect(codeVerdict({ metric, value: 2, board: { ...board, blocked: 1 }, progressed: false }).verdict).toBe('bloqueado');
    expect(codeVerdict({ metric: null, value: null, board, progressed: true }).verdict).toBe('hecho');
    const seguir = { verdict: 'seguir' as const, reason: 'x' };
    expect(combineVerdicts(seguir, { verdict: 'hecho', reason: 'yo creo' }, { progressed: true }).verdict).toBe('seguir');
    expect(combineVerdicts(seguir, { verdict: 'bloqueado', reason: 'bucle' }, { progressed: false }).verdict).toBe('bloqueado');
    expect(parseJudge({ veredicto: 'Esperar', motivo: 'm' })).toEqual({ verdict: 'esperar', reason: 'm' });
    expect(parseJudge({ veredicto: 'borrar todo' })).toBeNull();
  });

  it('tablero: dependencias, fechas programadas, triaje y fallos al arrancar', () => {
    const now = new Date('2027-01-04T09:00:00Z');
    const c = (id: string, over: Record<string, unknown> = {}) => ({ id, status: 'pendiente', assigneeType: 'agente', dependsOn: [] as string[], scheduledFor: null as Date | null, position: 0, refId: null, claimedAt: null, ...over });
    const cards = [c('a', { status: 'hecha' }), c('b', { dependsOn: ['a'], position: 1 }), c('x', { dependsOn: ['b'], position: 2 }), c('d', { position: 3, scheduledFor: new Date('2027-01-11T09:00:00Z') })];
    expect(readyCards(cards, now).map((x) => x.id)).toEqual(['b']);
    expect(summarizeBoard(cards, now).scheduledNext?.toISOString()).toBe('2027-01-11T09:00:00.000Z');
    const first = blockTransition({ blockSignature: null, sameBlockCount: 0 }, 'falta_info', 'Falta el dominio 1');
    expect(first.status).toBe('bloqueada');
    expect(blockTransition({ blockSignature: first.signature, sameBlockCount: 1 }, 'falta_info', 'Falta el dominio 2').status).toBe('triaje');
    expect(failStartTransition(0).status).toBe('pendiente');
    expect(failStartTransition(1).status).toBe('bloqueada');
  });

  it('plantilla web_propia: artículos semanales programados y ciclo de mejora', () => {
    const t = GOAL_TEMPLATES.web_propia;
    const start = new Date('2027-01-04T09:00:00Z');
    const plan = planFromTemplate(t, start);
    const arts = plan.filter((p) => p.step === 'seo.articulo');
    expect(arts).toHaveLength(4);
    expect(arts.map((a) => a.scheduledFor?.toISOString() ?? null)).toEqual([null, '2027-01-11T09:00:00.000Z', '2027-01-18T09:00:00.000Z', '2027-01-25T09:00:00.000Z']);
    expect(plan.find((p) => p.step === 'web.crear_sitio')?.dependsOn).toEqual(['estructura']);
    expect(cycleBatch(t, start, 4, 20).map((x) => x.input.indice)).toEqual([4, 5, 6, 7]);
  });

  it('SEO: estructura transaccional/informativa con pilares y satélites, enlazado y cola de artículos (sin IA)', () => {
    expect(intentOf({ keyword: 'cómo elegir dentista', volume: 10 })).toBe('informativa');
    expect(intentOf({ keyword: 'dentista madrid precio', volume: 10 })).toBe('transaccional');
    const s = buildStructure([
      { keyword: 'implantes dentales madrid', volume: 900 },
      { keyword: 'ortodoncia invisible precio', volume: 700 },
      { keyword: 'cuánto duran los implantes dentales', volume: 300 },
      { keyword: 'qué es la ortodoncia invisible', volume: 250 },
      { keyword: 'consejos higiene bucal', volume: 100 }
    ]);
    expect(s.pillars.map((p) => p.keyword)).toEqual(['implantes dentales madrid', 'ortodoncia invisible precio']);
    expect(s.pillars[0].satellites.map((x) => x.keyword)).toContain('cuánto duran los implantes dentales');
    expect(s.informational.map((x) => x.keyword)).toEqual(['consejos higiene bucal']);
    expect(articleQueue(s)[0]).toBe('cuánto duran los implantes dentales');
    const links = linkPlan(s);
    expect(links.some((l) => l.from === '/' && l.to === '/implantes-dentales-madrid/')).toBe(true);
  });

  it('M10 en el código: el turno nunca encola el siguiente y su trabajo es uno a la vez, un intento y con tiempo máximo', () => {
    const runner = read('lib/agentes/goals/runner.ts');
    expect(runner).not.toMatch(/enqueueJob/);
    const reg = read('lib/agentes/goals/register.ts');
    expect(reg).toMatch(/kind: GOAL_JOBS\.turno,\s*timeoutS: TURN_TIMEOUT_S,\s*maxConcurrent: 1,\s*maxAttempts: 1/);
    // G4: assertBudget antes del turno y de cada paso.
    expect((runner.match(/assertBudget\(/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('interruptor apagado por defecto y en el mapa de Operaciones', () => {
    const def = AUTOMATIONS.find((a) => a.key === 'agencia_objetivos');
    expect(def?.defaultEnabled).toBe(false);
    expect(read('lib/operaciones/process-map.ts')).toContain("automation: 'agencia_objetivos'");
  });

  it('Agentes no importa SEO: los pasos llegan por el registro del núcleo', () => {
    for (const f of ['runner.ts', 'store.ts', 'board.ts', 'programs.ts', 'register.ts', 'rules.ts']) expect(read(`lib/agentes/goals/${f}`)).not.toMatch(/@\/lib\/seo\//);
    expect(read('lib/seo/goal-steps.ts')).not.toMatch(/@\/lib\/agentes\//);
  });
});

// --- Con base de datos -------------------------------------------------------------------------------------------

describe('objetivos con base de datos', () => {
  const SLUG = 'prueba-agencia-fase4';
  let T = '';
  let USER = 0;
  let CLIENT = '';
  let OWN = '';
  let OTHER = '';
  const SW: Record<string, { on: boolean; cfg: Record<string, unknown> }> = {};
  const goalOn = (cfg: Record<string, unknown> = {}) => {
    SW.agencia_objetivos = { on: true, cfg: { turnEveryMin: 60, maxTurns: 20, goalUsd: 5, globalMonthlyUsd: 20, globalDailyUsd: 3, ...cfg } };
  };
  const goalOff = () => {
    SW.agencia_objetivos = { on: false, cfg: {} };
  };

  // Herramienta de trabajo simulada (ClickUp): crea tareas y dice cuáles están hechas.
  const tasks = new Map<string, { title: string; done: boolean }>();
  let seq = 0;
  const fakeWork = {
    createTask: async (_t: string, input: { title: string; dedupeKey?: string | null }) => {
      const ref = `sim-${++seq}`;
      tasks.set(ref, { title: input.title, done: false });
      return { ok: true, ref, url: `https://example.invalid/${ref}`, message: 'ok' };
    },
    requestStatus: async (_t: string, refs: string[]) => refs.filter((r) => tasks.has(r)).map((r) => ({ ref: r, doneAt: tasks.get(r)!.done ? '2027-01-04' : null, cancelled: false }))
  } as unknown as WorkSource;
  let prevWork: WorkSource | null = null;
  const prevSteps = new Map<string, GoalStepKind | null>();

  // Pasos SEO simulados (las mismas claves que registra SEO; DataForSEO, IA y WordPress, de mentira).
  const metric = { value: 0 };
  const simSteps: GoalStepKind[] = [
    { key: 'seo.palabras_clave', module: 'seo', title: 'Palabras clave', description: '', actionClass: 'preparar', inputSchema: S, run: async () => ({ status: 'hecho', output: '[{"keyword":"x","volume":10}]', costUsd: 0.09 }) },
    { key: 'seo.estructura', module: 'seo', title: 'Estructura', description: '', actionClass: 'preparar', inputSchema: S, run: async (_c, input) => ({ status: 'hecho', output: `estructura con ${(input.deps as unknown[]).length} dependencias`, costUsd: 0 }) },
    { key: 'seo.enlazado', module: 'seo', title: 'Enlazado', description: '', actionClass: 'preparar', inputSchema: S, run: async () => ({ status: 'hecho', output: 'enlazado', costUsd: 0 }) },
    { key: 'seo.linkbuilding', module: 'seo', title: 'Linkbuilding', description: '', actionClass: 'preparar', inputSchema: S, run: async () => ({ status: 'necesita_persona', output: 'plan', costUsd: 0, humanTask: { title: 'Linkbuilding', instructions: 'haz enlaces' } }) },
    { key: 'seo.alta_search_console', module: 'seo', title: 'Alta GSC', description: '', actionClass: 'preparar', inputSchema: S, run: async () => ({ status: 'necesita_persona', output: 'alta', costUsd: 0, humanTask: { title: 'Alta en Search Console', instructions: 'verifica' } }) },
    {
      key: 'seo.articulo',
      module: 'seo',
      title: 'Artículo',
      description: '',
      actionClass: 'preparar',
      effectsWeb: true,
      inputSchema: S,
      run: async (_c, input) => ({ status: 'en_curso', output: 'brief pedido', ref: { kind: 'sim_brief', id: `b${String(input.indice)}` }, costUsd: 0.05 }),
      verify: async () => ({ status: 'ok', detail: 'borrador', output: 'borrador listo', costUsd: 0.08 })
    },
    { key: 'seo.medir', module: 'seo', title: 'Medir', description: '', actionClass: 'leer', inputSchema: S, run: async () => ({ status: 'hecho', output: `clics ${metric.value}`, costUsd: 0 }) }
  ];
  const judgeCalls: JudgeInput[] = [];
  const judge = async (_t: string, input: JudgeInput) => {
    judgeCalls.push(input);
    return { verdict: 'seguir' as const, reason: 'Sigue el plan.', model: 'simulado', costUsd: 0.001 };
  };

  const cleanup = async () => {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
    if (!t) return;
    await db.delete(jobs).where(eq(jobs.tenantId, t.id));
    await db.delete(jobSchedules).where(eq(jobSchedules.tenantId, t.id));
    await db.delete(agtGoals).where(eq(agtGoals.tenantId, t.id));
    await db.delete(agtPrograms).where(eq(agtPrograms.tenantId, t.id));
    await db.delete(projects).where(eq(projects.tenantId, t.id));
    await db.delete(clients).where(eq(clients.tenantId, t.id));
    await db.delete(users).where(eq(users.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  };

  const input = (over: Partial<GoalInput> = {}): GoalInput => ({ title: 'Objetivo de prueba', objective: 'probar', template: null, projectId: OWN, metric: { key: 'sim.clics', op: '>=', target: 1000 }, deadline: null, period: 'semana', periodMaxTurns: 20, periodMaxUsd: 5, maxTurns: 200, maxUsd: 50, ...over });
  const goal = async (id: string): Promise<AgtGoal> => (await db.select().from(agtGoals).where(eq(agtGoals.id, id)))[0];
  const startAt = async (id: string, at: Date) => db.update(agtGoals).set({ nextRunAt: at }).where(eq(agtGoals.id, id));

  beforeAll(async () => {
    await cleanup();
    setSwitchReader(async (_t, key) => SW[key] ?? { on: false, cfg: {} });
    _resetBudgetCache();
    goalOff();
    const [t] = await db.insert(tenants).values({ name: 'Pruebas agencia fase 4', slug: SLUG }).returning();
    T = t.id;
    const [u] = await db.insert(users).values({ tenantId: T, name: 'Prueba', email: `fase4-${Date.now()}@example.invalid`, passwordHash: 'x' }).returning();
    USER = u.id;
    const [c] = await db.insert(clients).values({ tenantId: T, name: 'Kijutech (propio)' }).returning();
    CLIENT = c.id;
    const [p1] = await db.insert(projects).values({ tenantId: T, name: 'Web propia X', clientId: CLIENT, createdBy: USER, isOwn: true, domain: 'webpropia.example' }).returning();
    OWN = p1.id;
    const [p2] = await db.insert(projects).values({ tenantId: T, name: 'Web de un cliente', clientId: CLIENT, createdBy: USER }).returning();
    OTHER = p2.id;
    prevWork = workSource();
    registerWorkSource(fakeWork);
    for (const s of simSteps) {
      prevSteps.set(s.key, goalStepKind(s.key));
      registerGoalStepKind(s);
    }
    prevSteps.set('web.crear_sitio', goalStepKind('web.crear_sitio'));
    _unregisterGoalStepKind('web.crear_sitio');
    registerGoalMetric('sim.clics', 'Clics simulados', async () => ({ value: metric.value, asOf: '2027-01-01', detail: `${metric.value} clics` }));
  });

  afterAll(async () => {
    registerWorkSource(prevWork as WorkSource);
    for (const [k, v] of prevSteps) {
      if (v) registerGoalStepKind(v);
      else _unregisterGoalStepKind(k);
    }
    setChangeProposer(null as never);
    await cleanup();
  });

  it('apagado = idéntico: ni turnos, ni proceso periódico, ni objetivos del periodo', async () => {
    goalOff();
    const g = await createGoal(T, input(), { id: USER });
    await activateGoal(T, g.id, { id: USER });
    const before = await goal(g.id);
    expect(await runGoalTurn(T, g.id, { judge })).toEqual({ ran: false, reason: expect.stringMatching(/apagado/) });
    expect(await goalsTick(T)).toEqual({ apagado: true });
    expect(await ensureGoalSchedules(T)).toBe(false);
    const after = await goal(g.id);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(after.turnsUsed).toBe(0);
    expect(await goalCards(T, g.id)).toHaveLength(0);
    expect(await db.select().from(jobSchedules).where(eq(jobSchedules.tenantId, T))).toHaveLength(0);
    expect(await db.select().from(jobs).where(eq(jobs.tenantId, T))).toHaveLength(0);
    await cancelGoal(T, g.id, 'prueba');
  });

  it('proyecto propio: crear, activar y correr solo sobre proyectos propios (en el servidor)', async () => {
    goalOn();
    await expect(createGoal(T, input({ projectId: OTHER }), { id: USER })).rejects.toBeInstanceOf(GoalError);
    await expect(createGoal(T, input({ projectId: null, template: 'web_propia' }), { id: USER })).rejects.toThrow(/proyecto propio/);
    await expect(createProgram(T, { title: 'Orden ajena', instructions: '', projectId: OTHER, period: 'mes', template: null, objective: '', metric: null, periodMaxTurns: null, periodMaxUsd: null }, { id: USER })).rejects.toBeInstanceOf(GoalError);
    // Un objetivo creado sobre el propio deja de poder activarse (y de correr) si el proyecto deja de serlo.
    const g = await createGoal(T, input(), { id: USER });
    await setProjectOwn(T, OWN, false);
    await expect(activateGoal(T, g.id, { id: USER })).rejects.toBeInstanceOf(GoalError);
    await setProjectOwn(T, OWN, true);
    await activateGoal(T, g.id, { id: USER });
    const at = new Date('2027-01-04T09:00:00Z');
    await startAt(g.id, at);
    await setProjectOwn(T, OWN, false);
    expect(await runGoalTurn(T, g.id, { now: () => at, judge })).toMatchObject({ ran: false, reason: 'Proyecto no propio' });
    expect((await goal(g.id)).status).toBe('bloqueado');
    await setProjectOwn(T, OWN, true);
    // Paso aprobado con efectos en la web: si el proyecto no es propio, no se ejecuta.
    let ran = false;
    registerGoalStepKind({ key: 'sim.publicar_web', module: 'sim', title: 'Publicar', description: '', actionClass: 'publicar', effectsWeb: true, inputSchema: S, run: async () => ((ran = true), { status: 'hecho', output: 'publicado', costUsd: 0 }) });
    await activateGoal(T, g.id, { id: USER });
    const card = await createCard({ tenantId: T, goalId: g.id, title: 'Publicar', stepKind: 'sim.publicar_web', createdBy: 'prueba' });
    await db.update(agtBoardCards).set({ status: 'revision' }).where(eq(agtBoardCards.id, card.id));
    await setProjectOwn(T, OWN, false);
    expect(await runApprovedStep(T, { goalId: g.id, cardId: card.id, step: 'sim.publicar_web' }, 'Enric')).toMatchObject({ ok: false, content: expect.stringMatching(/propio/) });
    expect(ran).toBe(false);
    await setProjectOwn(T, OWN, true);
    _unregisterGoalStepKind('sim.publicar_web');
    await cancelGoal(T, g.id, 'prueba');
  });

  it('proyecto propio: si cambia de cliente, el objetivo se para; sin plantilla ni métrica no hay objetivo', async () => {
    goalOn();
    await expect(createGoal(T, input({ metric: null }), { id: USER })).rejects.toThrow(/plantilla o una métrica/);
    const g = await createGoal(T, input({ title: 'Cambio de cliente' }), { id: USER });
    await activateGoal(T, g.id, { id: USER });
    const at = new Date('2027-01-04T09:00:00Z');
    await startAt(g.id, at);
    const [otro] = await db.insert(clients).values({ tenantId: T, name: 'Cliente real' }).returning();
    await db.update(projects).set({ clientId: otro.id }).where(eq(projects.id, OWN));
    expect((await runGoalTurn(T, g.id, { now: () => at, judge: null })).ran).toBe(false);
    expect((await goal(g.id)).lastReason).toMatch(/cambió de cliente/);
    await db.update(projects).set({ clientId: CLIENT }).where(eq(projects.id, OWN));
    // Y al editar el proyecto, cambiar el cliente le quita la marca de propio.
    expect(read('lib/projects/actions.ts')).toMatch(/project\.isOwn && project\.clientId !== client\.id \? \{ isOwn: false \}/);
    await cancelGoal(T, g.id, 'prueba');
  });

  it('clases de acción: «publicar» se propone al dueño (o se bloquea sin motor) y nunca corre sola', async () => {
    goalOn();
    let ran = 0;
    registerGoalStepKind({ key: 'sim.enviar', module: 'sim', title: 'Enviar', description: '', actionClass: 'enviar', inputSchema: S, run: async () => ((ran += 1), { status: 'hecho', output: 'enviado', costUsd: 0 }) });
    const g = await createGoal(T, input(), { id: USER });
    await activateGoal(T, g.id, { id: USER });
    const at = new Date('2027-01-04T09:00:00Z');
    await startAt(g.id, at);
    const c1 = await createCard({ tenantId: T, goalId: g.id, title: 'Enviar algo', stepKind: 'sim.enviar', createdBy: 'prueba' });
    setChangeProposer(null as never);
    await runGoalTurn(T, g.id, { now: () => at, judge: null });
    expect((await goalCards(T, g.id)).find((c) => c.id === c1.id)?.status).toBe('bloqueada');
    // Con motor: queda «esperando aprobación» y el paso no se ha ejecutado.
    const proposals: string[] = [];
    setChangeProposer(async (_ctx, tool) => (proposals.push(tool), { ok: true, content: 'Propuesto' }));
    const c2 = await createCard({ tenantId: T, goalId: g.id, title: 'Enviar otra cosa', stepKind: 'sim.enviar', createdBy: 'prueba', position: 1 });
    const at2 = new Date(at.getTime() + 2 * 3_600_000);
    await startAt(g.id, at2);
    await db.update(agtGoals).set({ status: 'activo', wakeAt: null }).where(eq(agtGoals.id, g.id));
    await runGoalTurn(T, g.id, { now: () => at2, judge: null });
    expect(proposals).toEqual(['paso_objetivo']);
    expect((await goalCards(T, g.id)).find((c) => c.id === c2.id)?.status).toBe('revision');
    expect(ran).toBe(0);
    // Al aprobarlo (ejecutor), sí corre.
    expect(await runApprovedStep(T, { goalId: g.id, cardId: c2.id, step: 'sim.enviar' }, 'Enric')).toMatchObject({ ok: true });
    expect(ran).toBe(1);
    setChangeProposer(null as never);
    _unregisterGoalStepKind('sim.enviar');
    await cancelGoal(T, g.id, 'prueba');
  });

  it('bloqueos: el mismo dos veces va a triaje; dos fallos al arrancar bloquean', async () => {
    const g = await createGoal(T, input(), { id: USER });
    const c = await createCard({ tenantId: T, goalId: g.id, title: 'x', stepKind: 'seo.enlazado', createdBy: 'prueba' });
    await failStart(T, c.id, 'error 1', 'prueba');
    expect((await goalCards(T, g.id))[0].status).toBe('pendiente');
    await failStart(T, c.id, 'error 2', 'prueba');
    expect((await goalCards(T, g.id))[0].status).toBe('bloqueada');
    const d = await createCard({ tenantId: T, goalId: g.id, title: 'y', stepKind: 'seo.enlazado', createdBy: 'prueba' });
    await blockCard(T, d.id, 'falta_info', 'Falta el dominio', 'prueba');
    await db.update(agtBoardCards).set({ status: 'pendiente' }).where(eq(agtBoardCards.id, d.id));
    await blockCard(T, d.id, 'falta_info', 'Falta el dominio', 'prueba');
    expect((await goalCards(T, g.id)).find((x) => x.id === d.id)?.status).toBe('triaje');
    await cancelGoal(T, g.id, 'prueba');
  });

  it('topes: de por vida → sin presupuesto; del periodo → espera al lunes siguiente', async () => {
    goalOn();
    const at = new Date('2027-01-06T09:00:00Z'); // miércoles
    const life = await createGoal(T, input({ title: 'Tope de vida', maxTurns: 1 }), { id: USER });
    await activateGoal(T, life.id, { id: USER });
    await startAt(life.id, at);
    expect((await runGoalTurn(T, life.id, { now: () => at, judge: null })).ran).toBe(true);
    const at2 = new Date(at.getTime() + 2 * 3_600_000);
    await db.update(agtGoals).set({ nextRunAt: at2, wakeAt: null, status: 'activo' }).where(eq(agtGoals.id, life.id));
    expect((await runGoalTurn(T, life.id, { now: () => at2, judge: null })).ran).toBe(false);
    expect((await goal(life.id)).status).toBe('sin_presupuesto');

    const per = await createGoal(T, input({ title: 'Tope del periodo', periodMaxTurns: 1, period: 'semana' }), { id: USER });
    await activateGoal(T, per.id, { id: USER });
    await startAt(per.id, at);
    expect((await runGoalTurn(T, per.id, { now: () => at, judge: null })).ran).toBe(true);
    await db.update(agtGoals).set({ nextRunAt: at2, wakeAt: null, status: 'activo' }).where(eq(agtGoals.id, per.id));
    expect((await runGoalTurn(T, per.id, { now: () => at2, judge: null })).ran).toBe(false);
    const g = await goal(per.id);
    expect(g.status).toBe('esperando');
    expect(g.wakeAt?.toISOString()).toBe('2027-01-11T06:00:00.000Z');
    // Antes de la fecha no corre aunque alguien lo intente; el lunes, sí (periodo nuevo).
    expect((await runGoalTurn(T, per.id, { now: () => new Date('2027-01-10T20:00:00Z'), judge: null })).ran).toBe(false);
    expect((await runGoalTurn(T, per.id, { now: () => new Date('2027-01-11T07:00:00Z'), judge: null })).ran).toBe(true);
    await cancelGoal(T, life.id, 'prueba');
    await cancelGoal(T, per.id, 'prueba');
  });

  it('tope global del día: todos los objetivos esperan a mañana', async () => {
    goalOn({ globalDailyUsd: 1 });
    const at = new Date('2027-01-07T09:00:00Z');
    const g = await createGoal(T, input({ title: 'Global' }), { id: USER });
    await activateGoal(T, g.id, { id: USER });
    await db.insert(agtGoalTurns).values({ tenantId: T, goalId: g.id, n: 0, agentKey: 'principal', summary: 'gasto previo', steps: [], costUsd: '1.5', verdict: 'seguir', judgeCostUsd: '0', createdAt: at });
    await startAt(g.id, at);
    expect((await runGoalTurn(T, g.id, { now: () => at, judge: null })).ran).toBe(false);
    const row = await goal(g.id);
    expect(row.status).toBe('esperando');
    expect(row.wakeAt?.toISOString()).toBe('2027-01-08T06:00:00.000Z');
    await cancelGoal(T, g.id, 'prueba');
    goalOn();
  });

  it('órdenes: crean el objetivo del periodo (una vez) y cierran el del periodo anterior', async () => {
    goalOn();
    const p = await createProgram(T, { title: 'Artículos del mes', instructions: 'cuatro artículos', projectId: OWN, period: 'mes', template: null, objective: 'publicar 4', metric: null, periodMaxTurns: 5, periodMaxUsd: 2 }, { id: USER });
    expect(await runProgramsTick(T, new Date('2027-01-05T09:00:00Z'))).toEqual({ created: 0, closed: 0 }); // borrador: nada
    expect(await setProgramStatus(T, p.id, 'activo', { id: USER })).toBe(true);
    expect(await runProgramsTick(T, new Date('2027-01-05T09:00:00Z'))).toEqual({ created: 1, closed: 0 });
    expect(await runProgramsTick(T, new Date('2027-01-20T09:00:00Z'))).toEqual({ created: 0, closed: 0 });
    expect(await runProgramsTick(T, new Date('2027-02-02T09:00:00Z'))).toEqual({ created: 1, closed: 1 });
    const rows = await db.select().from(agtGoals).where(eq(agtGoals.programId, p.id));
    expect(rows.map((r) => `${r.periodKey}:${r.status}`).sort()).toEqual(['2027-01:fallido', '2027-02:activo']);
    expect(rows.every((r) => r.periodMaxTurns === 5)).toBe(true);
    await setProgramStatus(T, p.id, 'retirado', { id: USER });
    for (const r of rows) await cancelGoal(T, r.id, 'prueba');
  });

  it('el proceso periódico encola los turnos que tocan, con clave única (nunca dos a la vez)', async () => {
    goalOn();
    const g = await createGoal(T, input({ title: 'Cola' }), { id: USER });
    await activateGoal(T, g.id, { id: USER });
    const r1 = await goalsTick(T);
    expect(r1.queued).toBeGreaterThanOrEqual(1);
    const r2 = await goalsTick(T);
    expect(r2.queued).toBe(0);
    const queued = await db.select().from(jobs).where(and(eq(jobs.tenantId, T), eq(jobs.kind, 'agt.objetivo_turno')));
    expect(queued.filter((j) => (j.payload as { goalId?: string }).goalId === g.id)).toHaveLength(1);
    expect(await ensureGoalSchedules(T)).toBe(true);
    await db.delete(jobs).where(eq(jobs.tenantId, T));
    await cancelGoal(T, g.id, 'prueba');
  });

  it('escenario simulado «posicionar web propia X»: varios turnos, espera por fecha, tareas de persona, topes y para al cumplirse', async () => {
    goalOn();
    metric.value = 0;
    tasks.clear();
    judgeCalls.length = 0;
    const g0 = await createGoal(T, input({ title: 'Posicionar web propia X', template: 'web_propia', metric: { key: 'sim.clics', op: '>=', target: 10 }, period: 'semana', periodMaxTurns: 20, periodMaxUsd: 5 }), { id: USER });
    expect(g0.status).toBe('propuesto');
    await activateGoal(T, g0.id, { id: USER });
    const T0 = new Date('2027-01-04T09:00:00Z'); // lunes
    await startAt(g0.id, T0);
    const turn = (at: Date) => runGoalTurn(T, g0.id, { now: () => at, judge });
    const plus = (ms: number) => new Date(T0.getTime() + ms);
    const H = 3_600_000;

    // Turno 1: crea el plan (11 tarjetas) y hace la investigación de palabras clave.
    const t1 = await turn(T0);
    expect(t1).toMatchObject({ ran: true, n: 1, verdict: 'seguir' });
    expect(await goalCards(T, g0.id)).toHaveLength(11);
    // Antes de su fecha (next_run_at = +60 min) no corre otro turno.
    expect((await turn(plus(30 * 60_000))).ran).toBe(false);
    // Turno 2: estructura (recibe la salida de palabras clave por dependencias).
    expect(await turn(plus(1.1 * H))).toMatchObject({ ran: true, n: 2 });
    // Turno 3: web.crear_sitio no está registrado → tarea de persona; enlazado, hecho. Luego espera a la persona.
    const t3 = await turn(plus(2.2 * H));
    expect(t3).toMatchObject({ ran: true, n: 3, verdict: 'esperar', status: 'esperando' });
    expect([...tasks.values()].map((x) => x.title)).toEqual(['Web Astro a revisión de Enric']);
    const w3 = (await goal(g0.id)).wakeAt!;
    expect(w3.getTime()).toBe(plus(2.2 * H).getTime() + 6 * H);
    // Esperando: antes de wake_at no corre aunque se intente.
    expect((await turn(plus(4 * H))).ran).toBe(false);
    // La persona termina la web. Turno 4 (al despertar): alta en GSC y linkbuilding (personas) y artículo 1 (en curso).
    tasks.get('sim-1')!.done = true;
    const t4 = await turn(w3);
    expect(t4).toMatchObject({ ran: true, n: 4, verdict: 'esperar' });
    expect([...tasks.values()].map((x) => x.title).sort()).toEqual(['Alta en Search Console', 'Linkbuilding', 'Web Astro a revisión de Enric']);
    // Turno 5 (+60 min, hay un paso de agente en marcha): el artículo 1 queda en borrador.
    const w4 = (await goal(g0.id)).wakeAt!;
    expect(w4.getTime()).toBe(w3.getTime() + H);
    await turn(w4);
    const art1 = (await goalCards(T, g0.id)).find((c) => c.title === 'Artículo semanal 1')!;
    expect(art1.status).toBe('hecha');
    // Las personas terminan; turno 6: medir. Después, espera al siguiente artículo programado (lunes que viene).
    for (const v of tasks.values()) v.done = true;
    const w5 = (await goal(g0.id)).wakeAt!;
    const t6 = await turn(w5);
    expect(t6).toMatchObject({ ran: true, verdict: 'esperar' });
    const g6 = await goal(g0.id);
    expect(g6.wakeReason).toBe('Siguiente paso programado');
    expect(g6.wakeAt?.toISOString()).toBe(plus(7 * 24 * H).toISOString());
    // La métrica sube por encima del objetivo: el turno del lunes corre el artículo 2 y el objetivo se da por logrado.
    metric.value = 12;
    const t7 = await turn(g6.wakeAt!);
    expect(t7).toMatchObject({ ran: true, verdict: 'hecho', status: 'logrado' });
    const done = await goal(g0.id);
    expect(done.status).toBe('logrado');
    expect(done.finishedAt).toBeTruthy();
    // Ya no corre más.
    expect((await turn(plus(30 * 24 * H))).ran).toBe(false);
    // Gasto (G4): palabras clave 0,09 + artículos (0,05 + 0,08 + 0,05). El juez solo se llama cuando puede cambiar algo
    // («seguir» sin avance): en este escenario todos los turnos avanzan o esperan, así que no se le llama (sin gasto).
    const turns = await db.select().from(agtGoalTurns).where(eq(agtGoalTurns.goalId, g0.id));
    expect(turns).toHaveLength(done.turnsUsed);
    const sum = turns.reduce((s, t) => s + Number(t.costUsd) + Number(t.judgeCostUsd), 0);
    expect(Number(done.spentUsd)).toBeCloseTo(sum, 5);
    expect(sum).toBeCloseTo(0.09 + 0.05 + 0.08 + 0.05, 5);
    expect(judgeCalls).toHaveLength(0);
    // Serie de la métrica: un punto por turno con la fecha del dato.
    const series = await db.select().from(agtGoalMetrics).where(eq(agtGoalMetrics.goalId, g0.id));
    expect(series).toHaveLength(done.turnsUsed);
    expect(series.map((s) => s.value).at(-1)).toBe(12);
    // Respeta topes por periodo: ningún periodo superó sus turnos.
    expect(turns.filter((t) => t.createdAt < plus(7 * 24 * H)).length).toBeLessThanOrEqual(20);
    const open = await db.select().from(agtBoardCards).where(and(eq(agtBoardCards.goalId, g0.id), inArray(agtBoardCards.status, ['hecha'])));
    expect(open.length).toBeGreaterThanOrEqual(8);
  });
});
