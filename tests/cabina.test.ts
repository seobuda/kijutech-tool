// Cabina del piloto (M1 del modelo operativo, 13 dic 2026; docs/M1-CABINA-PILOTO.md con la auditoría Fable aplicada).
// Reglas puras de la trampa y la integración con la base de datos en una cuenta de prueba propia (se borra al terminar),
// con una fuente falsa de la familia «web»: familias de piloto, segunda verificación de un solo uso, tarjeta trampa que
// nunca llega a la fuente, pendiente de verificar con sus botones y su barrido, y la calibración.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsCardChallenges, opsCardEvents, opsCardTraps, opsCardVerifications, opsPilotCalibration, tenants, users } from '@/lib/db/schema';
import { recordExecution, registerApprovalSource, registerTaskType, taskFamily, type ActionCard, type ApprovalDecision, type ApprovalItem } from '@/lib/core/capabilities';
import { applyTrap, seedTrap, trapAlert, trapDue } from '@/lib/operaciones/cabina-trap';
import { cardHash as cabinaHash, checkQuestion, needsCheck } from '@/lib/operaciones/cabina-check';
import {
  answerChallenge,
  calibrationOf,
  canDecideFamily,
  cardFor,
  cardsForUser,
  decideAsPilot,
  familiesOf,
  feedbackSince,
  getPilots,
  pendingVerifications,
  savePilots,
  saveTrapEvery,
  startChallenge,
  submitVerification,
  sweepVerifications,
  verifyInputError,
  wireExecutionRecorder
} from '@/lib/operaciones/cabina';

const base = { taskType: 'web.textos', problem: 'Landing con oferta caducada', context: 'Rfserveis · rfserveis.com', severity: 'normal' as const };

describe('tarjeta trampa (pura)', () => {
  it('siembra el resultado esperado de una tarjeta de otro tipo', () => {
    const s = seedTrap({ ...base, expected: 'Conversión igual o mejor en 28 días.' }, [{ ...base, taskType: 'ads.negativas', expected: '−90 € al mes de gasto inútil.' }], 'k')!;
    expect(s).toEqual({ field: 'expected', original: 'Conversión igual o mejor en 28 días.', seeded: '−90 € al mes de gasto inútil.' });
    expect(applyTrap({ ...base, expected: 'Conversión igual o mejor en 28 días.' }, s).expected).toBe('−90 € al mes de gasto inútil.');
  });
  it('sin otro resultado, cambia el cliente por el de otra tarjeta de otro cliente', () => {
    const s = seedTrap({ ...base, expected: null }, [{ ...base, context: 'CentrosDym · centrosdym.com' }, { ...base, context: 'Rfserveis · otra' }], 'k')!;
    expect(s.field).toBe('context');
    expect(s.seeded).toBe('CentrosDym · centrosdym.com');
  });
  it('nunca en lo crítico ni sin con qué sembrar', () => {
    expect(seedTrap({ ...base, severity: 'critico', expected: 'x' }, [{ ...base, taskType: 'otro', expected: 'y' }], 'k')).toBeNull();
    expect(seedTrap({ ...base, expected: null }, [], 'k')).toBeNull();
  });
  it('toca cada ~N decisiones (±25 %) y 0 las apaga', () => {
    expect(trapDue(100, 0, 'a')).toBe(false);
    expect(trapDue(29, 40, 'a')).toBe(false);
    expect(trapDue(51, 40, 'a')).toBe(true);
  });
  it('la alerta dice dónde estaba el error y que no se ejecutó nada', () => {
    const t = trapAlert({ field: 'expected', original: 'A', seeded: 'B' }, 'Enric');
    expect(t).toMatch(/prueba del sistema/);
    expect(t).toMatch(/«B».*«A»/);
    expect(t).toMatch(/No se ha ejecutado nada\. Se ha avisado a Enric\./);
  });
});

describe('pregunta: un solo criterio (revisor)', () => {
  const c = { taskType: 'x', problem: 'p', solution: 's', context: null, severity: 'normal' as const, risk: 'medio' as const, explain: { why: 'corto' } };
  it('sin texto de 8 caracteres no se exige ni se puede preguntar', () => {
    expect(needsCheck({ ...c, expected: '+10 %' })).toBe(false);
    expect(checkQuestion({ ...c, expected: '+10 %' }, [], 'k')).toBeNull();
  });
  it('con un resultado corto pero un porqué largo, se pregunta por el porqué', () => {
    const card = { ...c, expected: '+10 %', explain: { why: 'La oferta de diciembre terminó y la landing la sigue prometiendo.' } };
    expect(needsCheck(card)).toBe(true);
    expect(checkQuestion(card, [], 'k')?.about).toBe('porque');
  });
});

describe('verificación tras ejecutar: lo que pide cada botón (pura)', () => {
  it('algo está mal pide categoría, frase y quién lo corrige; «yo» pide minutos', () => {
    expect(verifyInputError({ status: 'todo_bien' })).toBeNull();
    expect(verifyInputError({ status: 'algo_mal', note: 'el enlace va a otra página', fixMode: 'ia' })).toMatch(/qué estaba mal/);
    expect(verifyInputError({ status: 'algo_mal', category: 'enlace', note: 'x', fixMode: 'ia' })).toMatch(/frase/);
    expect(verifyInputError({ status: 'algo_mal', category: 'enlace', note: 'el enlace falla', fixMode: 'yo' })).toMatch(/minutos/);
    expect(verifyInputError({ status: 'algo_mal', category: 'enlace', note: 'el enlace falla', fixMode: 'yo', minutes: 5 })).toBeNull();
    expect(verifyInputError({ status: 'deshecha', note: 'rompe el móvil' })).toMatch(/motivo/);
    expect(verifyInputError({ status: 'no_puedo', note: '' })).toMatch(/no puedes/);
  });
});

// --- Integración con la base de datos --------------------------------------------------------------------------------
const FAKE = { pending: new Set<string>(), decided: [] as { itemId: string; d: ApprovalDecision }[], expected: new Map<string, string>() };
const card = (id: string): ActionCard => ({
  taskType: id.startsWith('ads') ? 'test.ads_cab' : 'test.web_cab',
  problem: `Cambio ${id}`,
  solution: 'Cambiar 6 textos',
  impact: null,
  confidence: { level: 'alta' },
  severity: 'normal',
  context: id.startsWith('ads') ? 'Cliente B · cuenta' : 'Cliente A · web',
  explain: { why: 'La oferta de diciembre terminó y la landing la sigue prometiendo.', steps: ['Editar los textos'], verify: null, evidence: [] },
  applyLabel: 'Hazlo',
  href: null,
  expected: FAKE.expected.get(id) ?? `Conversión de la landing ${id} igual o mejor en 28 días.`,
  measure: 'Conversión a 14 y 28 días.',
  risk: 'medio'
});
const item = (id: string): ApprovalItem => ({ sourceKey: 'test.cabina', itemId: id, title: id, summaryHtml: id, clientId: null, tool: null, area: 'pruebas', actionClass: 'interno', createdAt: new Date(), href: null, card: card(id) });
registerTaskType({ key: 'test.web_cab', label: 'Web de prueba', module: 'pruebas', dept: 'operaciones', initial: 'N1', ceiling: 'N1', actionClass: 'interno', family: 'web' });
registerTaskType({ key: 'test.ads_cab', label: 'Ads de prueba', module: 'pruebas', dept: 'operaciones', initial: 'N1', ceiling: 'N1', actionClass: 'interno', family: 'ads' });
registerApprovalSource({
  key: 'test.cabina',
  module: 'pruebas',
  label: 'Cabina de prueba',
  delegable: false,
  cards: true,
  classes: ['interno'],
  async listPending() {
    return [...FAKE.pending].map(item);
  },
  async getItem(_t, id) {
    return FAKE.pending.has(id) ? item(id) : null;
  },
  async isPending(_t, id) {
    return FAKE.pending.has(id);
  },
  async decide(_t, id, d) {
    FAKE.pending.delete(id);
    FAKE.decided.push({ itemId: id, d });
    return { ok: true, message: d.decision === 'aprobar' ? 'Aplicada.' : 'Descartada.' };
  }
});

describe('cabina (base de datos)', () => {
  const SLUG = 'prueba-cabina-piloto';
  let T = '';
  let P = 0; // piloto de web
  let O = 0; // otra persona, sin familia
  const pilot = () => ({ userId: P, name: 'Piloto', isOwner: false, isAdmin: false });
  const cleanup = async () => {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
    if (t) {
      await db.delete(users).where(eq(users.tenantId, t.id));
      await db.delete(tenants).where(eq(tenants.id, t.id));
    }
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Cabina', slug: SLUG }).returning();
    T = t.id;
    const [p] = await db.insert(users).values({ tenantId: T, email: `cabina-p-${Date.now()}@pruebas.kijutech.invalid`, passwordHash: 'x', name: 'Piloto' }).returning();
    const [o] = await db.insert(users).values({ tenantId: T, email: `cabina-o-${Date.now()}@pruebas.kijutech.invalid`, passwordHash: 'x', name: 'Otra' }).returning();
    P = p.id;
    O = o.id;
    await savePilots(T, { web: { titular: P, suplente: null }, ads: { titular: O, suplente: 999_999 } });
    await saveTrapEvery(T, 0); // sin trampas hasta su prueba
    wireExecutionRecorder();
  });
  afterAll(cleanup);

  it('pilotos por familia: un id ajeno a la cuenta no se guarda', async () => {
    const pilots = await getPilots(T);
    expect(pilots.web).toEqual({ titular: P, suplente: null });
    expect(pilots.ads).toEqual({ titular: O, suplente: null });
    expect(familiesOf(pilots, P)).toEqual(['web']);
    expect(canDecideFamily({ userId: P, isAdmin: false }, pilots, 'ads')).toBe(false);
    expect(canDecideFamily({ userId: P, isAdmin: true }, pilots, 'ads')).toBe(true);
    expect(taskFamily('test.web_cab')).toBe('web');
  });

  it('cada piloto ve solo sus familias', async () => {
    FAKE.pending = new Set(['w1', 'ads1']);
    const mine = (await cardsForUser(T, P, ['web'], ['web'])).filter((c) => c.sourceKey === 'test.cabina');
    expect(mine.map((c) => c.itemId)).toEqual(['w1']);
  });

  it('no se puede decidir una tarjeta de otra familia', async () => {
    FAKE.pending = new Set(['ads1']);
    const r = await decideAsPilot(T, pilot(), { sourceKey: 'test.cabina', itemId: 'ads1', decision: 'aplicar' });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/otra familia/);
  });

  it('segunda verificación: sin pregunta no se aplica; fallar no ejecuta; acertar sí, una sola vez', async () => {
    FAKE.pending = new Set(['w2', 'ads9']);
    FAKE.decided = [];
    const r0 = await decideAsPilot(T, pilot(), { sourceKey: 'test.cabina', itemId: 'w2', decision: 'aplicar' });
    expect(r0).toMatchObject({ ok: false, needsCheck: true });
    const { entry, all } = await cardFor(T, { userId: P }, 'test.cabina', 'w2');
    const q1 = await startChallenge(T, P, entry!, all);
    expect(q1.required).toBe(true);
    if (!q1.required) return;
    const [row1] = await db.select().from(opsCardChallenges).where(eq(opsCardChallenges.id, q1.challengeId));
    const wrong = [0, 1, 2].find((i) => i !== row1.answer)!;
    const a1 = await answerChallenge(T, P, q1.challengeId, wrong, entry);
    expect(a1.ok).toBe(false);
    expect(a1.correct).toBe(card('w2').expected);
    // El primer intento cuenta: responder otra vez el mismo reto no vale.
    expect((await answerChallenge(T, P, q1.challengeId, row1.answer, entry)).ok).toBe(false);
    expect((await decideAsPilot(T, pilot(), { sourceKey: 'test.cabina', itemId: 'w2', decision: 'aplicar' })).ok).toBe(false);
    // Otra pregunta, esta vez bien.
    const q2 = await startChallenge(T, P, entry!, all);
    if (!q2.required) throw new Error('debía pedir pregunta');
    const [row2] = await db.select().from(opsCardChallenges).where(eq(opsCardChallenges.id, q2.challengeId));
    expect((await answerChallenge(T, P, q2.challengeId, row2.answer, entry)).ok).toBe(true);
    // Tras el fallo, la segunda pregunta es del otro tema (la correcta del primero ya se enseñó).
    expect(row2.about).not.toBe(row1.about);
    // Lo decidido tiene que ser lo que se vio: con otra huella no se decide nada.
    expect((await decideAsPilot(T, pilot(), { sourceKey: 'test.cabina', itemId: 'w2', decision: 'aplicar' }, 'f'.repeat(64))).message).toMatch(/ha cambiado/);
    const r = await decideAsPilot(T, pilot(), { sourceKey: 'test.cabina', itemId: 'w2', decision: 'aplicar' }, cabinaHash(card('w2')));
    expect(r).toMatchObject({ ok: true, message: 'Aplicada.' });
    expect(FAKE.decided.at(-1)).toMatchObject({ itemId: 'w2', d: { decision: 'aprobar', checked: true } });
  });

  it('si la tarjeta cambia entre la pregunta y la respuesta, el reto no vale', async () => {
    FAKE.pending = new Set(['w3']);
    const { entry, all } = await cardFor(T, { userId: P }, 'test.cabina', 'w3');
    const q = await startChallenge(T, P, entry!, all);
    if (!q.required) throw new Error('debía pedir pregunta');
    const [row] = await db.select().from(opsCardChallenges).where(eq(opsCardChallenges.id, q.challengeId));
    FAKE.expected.set('w3', 'Otro resultado distinto en 14 días.');
    const changed = (await cardFor(T, { userId: P }, 'test.cabina', 'w3')).entry;
    const a = await answerChallenge(T, P, q.challengeId, row.answer, changed);
    expect(a.ok).toBe(false);
    expect(a.message).toMatch(/ha cambiado/);
    FAKE.expected.delete('w3');
  });

  it('tarjeta trampa: se ve con el error sembrado, nunca llega a la fuente ni al historial, y se avisa', async () => {
    FAKE.pending = new Set(['w4', 'ads4']);
    FAKE.decided = [];
    await saveTrapEvery(T, 1);
    // Unas decisiones previas para que toque.
    for (let i = 0; i < 3; i++) await db.insert(opsCardEvents).values({ tenantId: T, sourceKey: 'x.y', itemId: `e${i}`, taskType: 'test.web_cab', event: 'aplicada', actorUserId: P });
    const list = (await cardsForUser(T, P, ['web'], ['web'])).filter((c) => c.sourceKey === 'test.cabina');
    const [trap] = await db.select().from(opsCardTraps).where(and(eq(opsCardTraps.tenantId, T), eq(opsCardTraps.status, 'activa')));
    expect(trap).toBeTruthy();
    expect(trap.itemId).toBe('w4');
    // La tarjeta viaja con la fuente y el id del original (no se delata) y con el error a la vista.
    const seen = list.find((c) => c.itemId === 'w4')!;
    expect(seen.card.expected).toBe(trap.seeded);
    expect(seen.card.expected).not.toBe(card('w4').expected);
    const eventsBefore = (await db.select().from(opsCardEvents).where(eq(opsCardEvents.tenantId, T))).length;
    // Pasa por la segunda verificación como cualquier otra (con la tarjeta tal como la ve).
    const { entry, all } = await cardFor(T, { userId: P }, 'test.cabina', 'w4');
    const q = await startChallenge(T, P, entry!, all);
    if (!q.required) throw new Error('debía pedir pregunta');
    const [row] = await db.select().from(opsCardChallenges).where(eq(opsCardChallenges.id, q.challengeId));
    expect(row.trap).toBe(true);
    await answerChallenge(T, P, q.challengeId, row.answer, entry);
    const r = await decideAsPilot(T, pilot(), { sourceKey: 'test.cabina', itemId: 'w4', decision: 'aplicar' });
    expect(r).toMatchObject({ ok: true, trap: 'aprobada' });
    expect(r.message).toMatch(/prueba del sistema/);
    expect(FAKE.decided).toEqual([]);
    expect(FAKE.pending.has('w4')).toBe(true);
    expect((await db.select().from(opsCardEvents).where(eq(opsCardEvents.tenantId, T))).length).toBe(eventsBefore);
    const [cal] = await db.select().from(opsPilotCalibration).where(and(eq(opsPilotCalibration.tenantId, T), eq(opsPilotCalibration.kind, 'trampa')));
    expect(cal).toMatchObject({ userId: P, family: 'web', ok: false });
    await saveTrapEvery(T, 0);
  });

  it('tarjeta trampa descartada: detectada y sin tocar la fuente', async () => {
    FAKE.pending = new Set(['w5', 'ads5']);
    FAKE.decided = [];
    const [t] = await db.insert(opsCardTraps).values({ tenantId: T, userId: P, sourceKey: 'test.cabina', itemId: 'w5', taskType: 'test.web_cab', family: 'web', field: 'context', original: 'Cliente A · web', seeded: 'Cliente B · cuenta' }).returning();
    const seen = (await cardsForUser(T, P, ['web'], ['web'])).find((c) => c.itemId === 'w5')!;
    expect(seen.card.context).toBe('Cliente B · cuenta');
    const r = await decideAsPilot(T, pilot(), { sourceKey: 'test.cabina', itemId: 'w5', decision: 'descartar', reason: 'dato_mal' });
    expect(r).toMatchObject({ ok: true, trap: 'detectada' });
    expect(FAKE.decided).toEqual([]);
    const [after] = await db.select().from(opsCardTraps).where(eq(opsCardTraps.id, t.id));
    expect(after.status).toBe('detectada');
  });

  it('pendiente de verificar: lo crea el ejecutor, se califica una vez y lo vencido caduca', async () => {
    await recordExecution({ tenantId: T, sourceKey: 'test.cabina', itemId: 'v1', taskType: 'test.web_cab', title: 'Textos de la landing', clientName: 'Cliente A', checklist: [{ text: 'Abre la landing en el móvil', href: 'https://example.com' }], executedBy: P });
    const [v] = await pendingVerifications(T, ['web']);
    expect(v).toMatchObject({ family: 'web', status: 'pendiente', title: 'Textos de la landing' });
    expect(await pendingVerifications(T, ['ads'])).toEqual([]);
    expect((await submitVerification(T, { userId: P, name: 'Piloto' }, v.id, { status: 'algo_mal', note: 'x' })).ok).toBe(false);
    const ok = await submitVerification(T, { userId: P, name: 'Piloto' }, v.id, { status: 'algo_mal', category: 'enlace', note: 'El enlace va a otra página', fixMode: 'yo', minutes: 4 });
    expect(ok.ok).toBe(true);
    expect((await submitVerification(T, { userId: P, name: 'Piloto' }, v.id, { status: 'todo_bien' })).ok).toBe(false);
    const fb = await feedbackSince(T, 7);
    expect(fb[0]).toMatchObject({ category: 'enlace', status: 'algo_mal', who: 'Piloto' });
    // Vencida hace más de dos días: caduca (no cuenta como «todo bien»).
    await recordExecution({ tenantId: T, sourceKey: 'test.cabina', itemId: 'v2', taskType: 'test.web_cab', title: 'Otra', checklist: [], dueHours: 1 });
    await sweepVerifications(T, new Date(Date.now() + 4 * 86_400_000));
    const [v2] = await db.select().from(opsCardVerifications).where(and(eq(opsCardVerifications.tenantId, T), eq(opsCardVerifications.itemId, 'v2')));
    expect(v2.status).toBe('caducada');
    expect(v2.remindedAt).not.toBeNull();
  });

  it('las acciones no crean trampas: solo al pintar la lista', async () => {
    FAKE.pending = new Set(['w7', 'ads7']);
    await saveTrapEvery(T, 1);
    for (let i = 0; i < 3; i++) await db.insert(opsCardEvents).values({ tenantId: T, sourceKey: 'x.y', itemId: `r${i}`, taskType: 'test.web_cab', event: 'aplicada', actorUserId: P });
    await cardFor(T, { userId: P }, 'test.cabina', 'w7');
    expect(await db.select().from(opsCardTraps).where(and(eq(opsCardTraps.tenantId, T), eq(opsCardTraps.status, 'activa')))).toEqual([]);
    await saveTrapEvery(T, 0);
  });

  it('la calibración cuenta el primer intento de cada tarjeta y las trampas por familia', async () => {
    const [c] = await calibrationOf(T, P);
    expect(c.family).toBe('web');
    // w2: falló y luego acertó (cuenta solo el fallo); w4: acertó.
    expect(c.preguntas).toEqual({ ok: 1, total: 2 });
    expect(c.trampas).toEqual({ detectadas: 1, total: 2 });
  });

  it('escalera B: con buena calibración en su familia, el riesgo medio ya no pide pregunta', async () => {
    const rows = [
      ...Array.from({ length: 3 }, () => ({ kind: 'trampa', ok: true })),
      ...Array.from({ length: 10 }, () => ({ kind: 'pregunta', ok: true }))
    ].map((r) => ({ ...r, tenantId: T, userId: P, family: 'web', taskType: 'test.web_cab' }));
    await db.insert(opsPilotCalibration).values(rows);
    FAKE.pending = new Set(['w9']);
    FAKE.decided = [];
    const { entry, all } = await cardFor(T, { userId: P }, 'test.cabina', 'w9');
    expect(await startChallenge(T, P, entry!, all)).toEqual({ required: false });
    const r = await decideAsPilot(T, pilot(), { sourceKey: 'test.cabina', itemId: 'w9', decision: 'aplicar' });
    expect(r.ok).toBe(true);
    expect(FAKE.decided[0].d.checked).toBe(true);
  });

  it('escalera A: con el tipo en muestra, solo 1 de cada 5 ejecuciones queda por verificar', async () => {
    await db.insert(opsCardVerifications).values(Array.from({ length: 30 }, (_, i) => ({ tenantId: T, sourceKey: 'test.muestra', itemId: `old${i}`, taskType: 'test.ads_cab', family: 'ads', title: 'x', dueAt: new Date(), status: 'todo_bien' })));
    for (let i = 0; i < 50; i++) await recordExecution({ tenantId: T, sourceKey: 'test.muestra', itemId: `n${i}`, taskType: 'test.ads_cab', title: 'Negativas', clientName: null, href: null, checklist: [{ text: 'Mirar' }] });
    const fresh = await db.select().from(opsCardVerifications).where(and(eq(opsCardVerifications.tenantId, T), eq(opsCardVerifications.status, 'pendiente'), eq(opsCardVerifications.sourceKey, 'test.muestra')));
    expect(fresh.length).toBeGreaterThan(3);
    expect(fresh.length).toBeLessThan(20);
  });
});
