// Modelo operativo M1, tanda 2 (13 dic 2026): las negativas seguras del lote como tarjeta del piloto de Ads.
// Plantilla pura y la fuente con la base de datos en una cuenta de prueba propia (se borra al terminar): una tarjeta por
// lote abierto, solo R1 de campaña y sin aplicar; aprobar exige la pregunta y la decisión desde el panel; aprobar y
// descartar hacen lo mismo que Términos. Nunca escribe en Google Ads.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsTermBatches, adsTermProposals, adsWriteLog, tenants, users } from '@/lib/db/schema';
import { adsNegativesCard } from '@/lib/ads/action-card';
import { registerAdsNegativesSource } from '@/lib/ads/approval-source';
import { approvalSource, taskFamily } from '@/lib/core/capabilities';
import { decideCard, listCards } from '@/lib/operaciones/cards';
import { needsCheck } from '@/lib/operaciones/cabina-check';

const sp = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ');
const base = { batchId: 'b', accountId: 'a', accountName: 'Cuenta X', currency: 'EUR', periodFrom: '2026-11-14', periodTo: '2026-12-13', motiveLabel: (m: string) => m };

describe('tarjeta de negativas (pura)', () => {
  it('dice cuánto se ha gastado, qué se aprueba, el resultado esperado y pide la pregunta', () => {
    const c = adsNegativesCard({ ...base, proposals: [{ text: 'trabajo fontanero', matchType: 'PHRASE', motive: 'empleo_curso', cost: 30, clicks: 6 }, { text: 'fontanero gratis', matchType: 'PHRASE', motive: 'gratis', cost: 15, clicks: 3 }] });
    expect(c.taskType).toBe('ads.negativas');
    expect(sp(c.problem)).toBe('2 búsquedas sin ventas han gastado 45 € en 30 días');
    expect(c.solution).toBe('Aprobar 2 negativas: «trabajo fontanero», «fontanero gratis»');
    expect(sp(c.expected)).toMatch(/45 € menos al mes/);
    expect(c.risk).toBe('medio');
    expect(needsCheck(c)).toBe(true);
    expect(sp(c.explain.evidence[0])).toBe('trabajo fontanero [frase] · 30 € · 6 clics · empleo_curso');
    expect(c.href).toBe('/dashboard/ads/cuentas/a/terminos');
  });

});

describe('fuente ads.negativas (base de datos)', () => {
  const SLUG = 'prueba-negativas-tarjeta';
  let T = '';
  let U = 0;
  let B = '';
  const cleanup = async () => {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
    if (t) {
      await db.delete(users).where(eq(users.tenantId, t.id));
      await db.delete(tenants).where(eq(tenants.id, t.id));
    }
  };
  beforeAll(async () => {
    registerAdsNegativesSource();
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba negativas', slug: SLUG }).returning();
    T = t.id;
    const [u] = await db.insert(users).values({ tenantId: T, email: `negativas-${Date.now()}@pruebas.kijutech.invalid`, passwordHash: 'x', name: 'Piloto Ads' }).returning();
    U = u.id;
    const [a] = await db.insert(adsAccounts).values({ tenantId: T, customerId: '9990009901', name: 'Cuenta real de prueba', tracked: true, currency: 'EUR' }).returning();
    const [b] = await db.insert(adsTermBatches).values({ tenantId: T, accountId: a.id, periodFrom: '2026-11-14', periodTo: '2026-12-13' }).returning();
    B = b.id;
    const p = { tenantId: T, batchId: B, accountId: a.id, matchType: 'PHRASE', level: 'campana', campaignNativeId: '123', currency: 'EUR' };
    await db.insert(adsTermProposals).values([
      { ...p, motive: 'empleo_curso', text: 'trabajo fontanero', cost: '30', clicks: 6 },
      { ...p, motive: 'gratis', text: 'fontanero gratis', cost: '15', clicks: 3 },
      // No salen: riesgo R2, ya decidida o de cuenta.
      { ...p, motive: 'ngrama', risk: 'R2', text: 'barato', cost: '50', clicks: 9 },
      { ...p, motive: 'gratis', text: 'casero', cost: '5', clicks: 1, decision: 'aprobada', decidedBy: null },
      { ...p, motive: 'gratis', text: 'cuenta entera', level: 'cuenta', cost: '5', clicks: 1 }
    ]);
  });
  afterAll(cleanup);

  const card = async () => (await listCards(T)).find((c) => c.sourceKey === 'ads.negativas');

  it('una tarjeta por lote con solo las R1 de campaña pendientes, en la familia de Ads', async () => {
    const c = await card();
    expect(c?.itemId).toBe(B);
    expect(sp(c?.card.problem)).toMatch(/^2 búsquedas sin ventas han gastado 45 €/);
    expect(taskFamily(c!.card.taskType)).toBe('ads');
  });

  it('aprobar sin la pregunta no hace nada; la fuente tampoco acepta sin comprobar ni fuera del panel', async () => {
    const r = await decideCard(T, { userId: U, name: 'Piloto Ads', isOwner: false }, { sourceKey: 'ads.negativas', itemId: B, decision: 'aplicar' });
    expect(r).toMatchObject({ ok: false, needsCheck: true });
    const src = approvalSource('ads.negativas')!;
    expect((await src.decide(T, B, { decision: 'aprobar', byName: 'x', via: 'panel', how: 'dueno', userId: U })).ok).toBe(false);
    expect((await src.decide(T, B, { decision: 'aprobar', byName: 'x', via: 'telegram', how: 'dueno', userId: U, checked: true })).ok).toBe(false);
    expect((await src.decide(T, B, { decision: 'aprobar', byName: 'x', via: 'plazo', how: 'plazo', checked: true })).ok).toBe(false);
  });

  it('aprobar con la pregunta las aprueba en el lote (como Términos) y no escribe en Google Ads', async () => {
    const r = await decideCard(T, { userId: U, name: 'Piloto Ads', isOwner: false }, { sourceKey: 'ads.negativas', itemId: B, decision: 'aplicar' }, { checked: true });
    expect(r.ok).toBe(true);
    const rows = await db.select().from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, T), eq(adsTermProposals.decision, 'aprobada')));
    expect(rows.map((x) => x.text).sort()).toEqual(['casero', 'fontanero gratis', 'trabajo fontanero']);
    expect(rows.find((x) => x.text === 'trabajo fontanero')?.decidedBy).toBe(U);
    expect(await db.select().from(adsWriteLog).where(eq(adsWriteLog.tenantId, T))).toEqual([]);
    expect(await card()).toBeUndefined();
  });

  it('«Ahora no» y «Ya está hecho» no sacan nada del lote', async () => {
    const [x] = await db.select().from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, T), eq(adsTermProposals.text, 'trabajo fontanero')));
    await db.update(adsTermProposals).set({ decision: 'pendiente', decidedBy: null, decidedAt: null }).where(eq(adsTermProposals.id, x.id));
    for (const reason of ['ahora_no', 'ya_hecho'] as const) {
      const r = await decideCard(T, { userId: U, name: 'Piloto Ads', isOwner: false }, { sourceKey: 'ads.negativas', itemId: B, decision: 'descartar', reason });
      expect(r.ok).toBe(false);
    }
    const [same] = await db.select().from(adsTermProposals).where(eq(adsTermProposals.id, x.id));
    expect(same.decision).toBe('pendiente');
  });

  it('descartar las saca del lote con el motivo', async () => {
    const [x] = await db.select().from(adsTermProposals).where(and(eq(adsTermProposals.tenantId, T), eq(adsTermProposals.text, 'trabajo fontanero')));
    await db.update(adsTermProposals).set({ decision: 'pendiente', decidedBy: null, decidedAt: null }).where(eq(adsTermProposals.id, x.id));
    const r = await decideCard(T, { userId: U, name: 'Piloto Ads', isOwner: false }, { sourceKey: 'ads.negativas', itemId: B, decision: 'descartar', reason: 'no_encaja' });
    expect(r.ok).toBe(true);
    const [after] = await db.select().from(adsTermProposals).where(eq(adsTermProposals.id, x.id));
    expect(after.decision).toBe('excluida');
    expect(after.decisionReason).toBe('No encaja con este cliente');
  });

  it('con más de 12, la tarjeta enseña y aprueba solo 12 (las de más gasto)', async () => {
    const [b] = await db.select().from(adsTermBatches).where(eq(adsTermBatches.id, B));
    const rows = Array.from({ length: 15 }, (_, k) => ({ tenantId: T, batchId: B, accountId: b.accountId, matchType: 'PHRASE', level: 'campana', campaignNativeId: '123', currency: 'EUR', motive: 'gratis', text: `gratis ${k}`, cost: String(100 - k), clicks: 1 }));
    await db.insert(adsTermProposals).values(rows);
    const c = await card();
    expect(c?.card.explain.evidence).toHaveLength(12);
    const r = await decideCard(T, { userId: U, name: 'Piloto Ads', isOwner: false }, { sourceKey: 'ads.negativas', itemId: B, decision: 'aplicar' }, { checked: true });
    expect(r.ok).toBe(true);
    const left = await db.select().from(adsTermProposals).where(and(eq(adsTermProposals.batchId, B), eq(adsTermProposals.decision, 'pendiente')));
    expect(left.map((x) => x.text).filter((t) => t.startsWith('gratis ')).sort()).toEqual(['gratis 12', 'gratis 13', 'gratis 14']);
  });
});
