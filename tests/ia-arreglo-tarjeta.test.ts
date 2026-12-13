// Modelo operativo M2 (13 dic 2026): los arreglos de prompt examinados como tarjeta de la familia «I+D IA».
// Plantilla pura y la fuente con la base de datos (cuenta de prueba propia y un prompt de prueba, borrados al terminar):
// solo arreglos en «propuesta»; aplicar exige la pregunta, panel y persona; aplica con la versión base; descartar
// devuelve el problema a abierto.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiFixProposals, aiPrompts, aiQualityIssues, tenants, users } from '@/lib/db/schema';
import { aiFixCard, promptDiff, registerFixApprovalSource } from '@/lib/ai/quality/approval-source';
import { answerChallenge, cardFor, decideAsPilot, savePilots, startChallenge } from '@/lib/operaciones/cabina';
import { opsCardChallenges } from '@/lib/db/schema';
import { approvalSource, taskFamily } from '@/lib/core/capabilities';
import { decideCard, listCards } from '@/lib/operaciones/cards';
import { needsCheck } from '@/lib/operaciones/cabina-check';

const KEY = 'test_cabina_arreglo';

describe('tarjeta del arreglo (pura)', () => {
  it('dice el fallo, el prompt, el examen y pide la pregunta', () => {
    const c = aiFixCard({ id: 'x', promptKey: 'ops_note', baseVersion: 3, rationale: 'El prompt no dice que la fecha es obligatoria.', scoreBefore: '0.600', scoreAfter: '0.900', proposedSystem: 'Eres útil.\nLa fecha es obligatoria.', proposedUser: '{nota}' }, { title: 'Encargos sin fecha', deliverableType: 'encargo', occurrences: 4 }, { system: 'Eres útil.\nSé breve.', user: '{nota}' });
    expect(c.explain.evidence).toContain('Instrucciones + La fecha es obligatoria.');
    expect(c.explain.evidence).toContain('Instrucciones − Sé breve.');
    expect(promptDiff({ system: 'a', user: 'b' }, { system: 'a ', user: 'b' })).toEqual(['El texto del prompt no cambia.']);
    expect(promptDiff({ system: 'a\nb', user: 'u' }, { system: 'b\na', user: 'u' })[0]).toMatch(/orden/);
    const many = Array.from({ length: 45 }, (_, i) => `l${i}`).join('\n');
    expect(promptDiff({ system: '', user: 'u' }, { system: many, user: 'u' }).at(-1)).toMatch(/y 5 líneas más/);
    expect(c.problem).toBe('Encargos sin fecha (4 veces)');
    expect(c.solution).toBe('Aplicar el arreglo del prompt «ops_note» (versión 4)');
    expect(c.impact?.text).toBe('Examen 60 % → 90 %');
    expect(c.risk).toBe('alto');
    expect(needsCheck(c)).toBe(true);
    expect(taskFamily('ia.arreglo_prompt')).toBe('operaciones'); // sin registrar todavía
  });
});

describe('fuente ia.arreglo (base de datos)', () => {
  const SLUG = 'prueba-ia-arreglo';
  let T = '';
  let U = 0;
  let A = 0;
  let P1 = '';
  let P2 = '';
  let I2 = '';
  const cleanup = async () => {
    await db.delete(aiPrompts).where(eq(aiPrompts.key, KEY));
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
    if (t) {
      await db.delete(users).where(eq(users.tenantId, t.id));
      await db.delete(tenants).where(eq(tenants.id, t.id));
    }
  };
  beforeAll(async () => {
    registerFixApprovalSource();
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba arreglo IA', slug: SLUG }).returning();
    T = t.id;
    const [u] = await db.insert(users).values({ tenantId: T, email: `arreglo-${Date.now()}@pruebas.kijutech.invalid`, passwordHash: 'x', name: 'Eury de prueba' }).returning();
    U = u.id;
    const [a] = await db.insert(users).values({ tenantId: T, email: `arreglo-admin-${Date.now()}@pruebas.kijutech.invalid`, passwordHash: 'x', name: 'Admin no piloto' }).returning();
    A = a.id;
    await savePilots(T, { ia: { titular: U, suplente: null }, ads: { titular: A, suplente: null } });
    await db.insert(aiPrompts).values({ key: KEY, name: 'Prueba', systemPrompt: 'viejo', userPromptTemplate: 'viejo {x}', version: 2 });
    const issue = { tenantId: T, deliverableType: 'encargo', criterionKey: 'fecha', title: 'Encargos sin fecha', occurrences: 3 };
    const [i1] = await db.insert(aiQualityIssues).values({ ...issue, signature: 'a' }).returning();
    const [i2] = await db.insert(aiQualityIssues).values({ ...issue, signature: 'b', title: 'Otro fallo' }).returning();
    I2 = i2.id;
    const fix = { tenantId: T, promptKey: KEY, baseVersion: 2, proposedSystem: 'nuevo', proposedUser: 'nuevo {x}', rationale: 'Falta pedir la fecha.', scoreBefore: '0.500', scoreAfter: '0.900', status: 'propuesta' };
    P1 = (await db.insert(aiFixProposals).values({ ...fix, issueId: i1.id }).returning())[0].id;
    P2 = (await db.insert(aiFixProposals).values({ ...fix, issueId: i2.id }).returning())[0].id;
    await db.insert(aiFixProposals).values({ ...fix, issueId: i1.id, status: 'preparando' });
  });
  afterAll(cleanup);

  it('solo los arreglos examinados, en la familia I+D IA', async () => {
    const cards = (await listCards(T)).filter((c) => c.sourceKey === 'ia.arreglo');
    expect(cards.map((c) => c.itemId).sort()).toEqual([P1, P2].sort());
    expect(taskFamily(cards[0].card.taskType)).toBe('ia');
  });

  it('sin la pregunta, fuera del panel o sin persona no se aplica', async () => {
    expect(await decideCard(T, { userId: U, name: 'Eury', isOwner: false }, { sourceKey: 'ia.arreglo', itemId: P1, decision: 'aplicar' })).toMatchObject({ ok: false, needsCheck: true });
    const src = approvalSource('ia.arreglo')!;
    expect((await src.decide(T, P1, { decision: 'aprobar', byName: 'x', via: 'telegram', how: 'dueno', userId: U, checked: true })).ok).toBe(false);
    expect((await src.decide(T, P1, { decision: 'aprobar', byName: 'x', via: 'plazo', how: 'plazo', checked: true })).ok).toBe(false);
    const [prompt] = await db.select().from(aiPrompts).where(eq(aiPrompts.key, KEY));
    expect(prompt.version).toBe(2);
  });

  it('desde la cabina, solo el piloto de I+D IA o un super_admin: ni un admin ni el piloto de otra familia', async () => {
    const admin = { userId: A, name: 'Admin', isOwner: false, isAdmin: true, isSuperAdmin: false };
    expect(await decideAsPilot(T, admin, { sourceKey: 'ia.arreglo', itemId: P1, decision: 'aplicar' })).toMatchObject({ ok: false, message: 'Esta tarjeta es de otra familia de trabajo.' });
    expect((await decideAsPilot(T, { ...admin, isAdmin: false }, { sourceKey: 'ia.arreglo', itemId: P1, decision: 'descartar', reason: 'no_problema' })).ok).toBe(false);
    const sup = await decideAsPilot(T, { ...admin, isSuperAdmin: true }, { sourceKey: 'ia.arreglo', itemId: P1, decision: 'aplicar' });
    expect(sup).toMatchObject({ ok: false, needsCheck: true }); // pasa la familia; le falta la pregunta
  });

  it('el piloto aplica tras acertar la pregunta y el prompt cambia; el segundo arreglo sobre la misma versión ya no se aplica', async () => {
    const eury = { userId: U, name: 'Eury', isOwner: false, isAdmin: false, isSuperAdmin: false };
    const { entry, all } = await cardFor(T, { userId: U }, 'ia.arreglo', P1);
    expect(entry?.family).toBe('ia');
    const q = await startChallenge(T, U, entry!, all);
    if (!q.required) throw new Error('debía pedir pregunta (riesgo alto)');
    const [row] = await db.select().from(opsCardChallenges).where(eq(opsCardChallenges.id, q.challengeId));
    expect((await answerChallenge(T, U, q.challengeId, row.answer, entry)).ok).toBe(true);
    const r = await decideAsPilot(T, eury, { sourceKey: 'ia.arreglo', itemId: P1, decision: 'aplicar' });
    expect(r.ok).toBe(true);
    const [prompt] = await db.select().from(aiPrompts).where(eq(aiPrompts.key, KEY));
    expect(prompt).toMatchObject({ version: 3, systemPrompt: 'nuevo', updatedBy: U });
    const r2 = await decideCard(T, { userId: U, name: 'Eury', isOwner: false }, { sourceKey: 'ia.arreglo', itemId: P2, decision: 'aplicar' }, { checked: true });
    expect(r2.ok).toBe(false);
    expect(r2.message).toMatch(/ha cambiado/);
  });

  it('descartar devuelve el problema a abierto', async () => {
    const r = await decideCard(T, { userId: U, name: 'Eury', isOwner: false }, { sourceKey: 'ia.arreglo', itemId: P2, decision: 'descartar', reason: 'no_problema' });
    expect(r.ok).toBe(true);
    const [i] = await db.select().from(aiQualityIssues).where(eq(aiQualityIssues.id, I2));
    expect(i.status).toBe('abierta');
  });
});
