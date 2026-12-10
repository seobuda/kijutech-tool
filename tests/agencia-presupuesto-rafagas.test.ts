// Tanda 2 (decisión (b) del informe de la noche del 11 dic): el tope duro de gasto de IA aguanta las ráfagas.
// Antes, 15 llamadas seguidas con un tope de 3 $ gastaban 4,50 $: la caché de 60 s no veía lo gastado y las llamadas en
// curso (ai_jobs en «processing», sin coste todavía) contaban cero. Ahora:
//   1. getSpend suma las llamadas en curso recientes con un coste prudente (p90 del historial de la cuenta).
//   2. assertBudget suma en la caché local el coste prudente de cada llamada admitida y relee la base al llegar al tope.
//   3. Apagado: nada cambia (siempre deja pasar).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiJobs, tenants } from '@/lib/db/schema';
import { setSwitchReader } from '@/lib/core/capabilities';
import {
  _resetBudgetCache,
  assertBudget,
  DEFAULT_CALL_USD,
  getSpend,
  INFLIGHT_WINDOW_MIN,
  isBudgetError,
  needsSpendRead,
  perCallEstimate,
  UNPRICED_CALL_USD
} from '@/lib/ai/budget';

describe('reglas puras', () => {
  it('coste por llamada: p90 del historial, con suelo; sin historial, el valor por defecto', () => {
    expect(perCallEstimate(null)).toBe(DEFAULT_CALL_USD);
    expect(perCallEstimate(0.3)).toBe(0.3);
    expect(perCallEstimate(0.0001)).toBe(UNPRICED_CALL_USD);
  });

  it('una estimación local que llega al tope obliga a releer, nunca corta por sí sola', () => {
    const caps = { dailyUsd: 3, monthlyUsd: 100 };
    const base = { spend: { dayUsd: 1, monthUsd: 1 }, spendAt: 1000, perCallSettled: true, caps };
    expect(needsSpendRead({ ...base, localUsd: 0 }, 1500)).toBe(false);
    expect(needsSpendRead({ ...base, localUsd: 1.5 }, 1500)).toBe(false);
    expect(needsSpendRead({ ...base, localUsd: 2 }, 1500)).toBe(true); // 1 + 2 = tope
    expect(needsSpendRead({ ...base, localUsd: 0.1, perCallSettled: false }, 1500)).toBe(true); // cuenta nueva: aprende
    expect(needsSpendRead({ ...base, spend: null, localUsd: 0 }, 1500)).toBe(true);
  });
});

const SLUG = 'test-agencia-presupuesto-rafagas';
const SW: Record<string, { on: boolean; cfg: Record<string, unknown> }> = {};

describe('con base de datos', () => {
  let T = '';
  const wipeJobs = () => db.delete(aiJobs).where(eq(aiJobs.tenantId, T));
  const cleanup = async () => {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(aiJobs).where(eq(aiJobs.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  /** Una llamada «real» de la prueba: pasa por el tope y, si entra, deja su coste en ai_jobs. */
  const call = async (usd: number, status: 'completed' | 'processing' = 'completed') => {
    try {
      await assertBudget(T);
    } catch (e) {
      if (isBudgetError(e)) return false;
      throw e;
    }
    await db.insert(aiJobs).values(
      status === 'completed'
        ? { tenantId: T, function: 'rafaga', status, estimatedCost: usd.toFixed(6), inputTokens: 100, outputTokens: 10, completedAt: new Date() }
        : { tenantId: T, function: 'rafaga', status }
    );
    return true;
  };

  beforeAll(async () => {
    setSwitchReader(async (_t, key) => SW[key] ?? { on: false, cfg: {} });
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba tope en ráfagas', slug: SLUG }).returning();
    T = t.id;
  });
  afterAll(async () => {
    await cleanup();
    for (const k of Object.keys(SW)) delete SW[k];
    _resetBudgetCache();
  });

  it('las llamadas en curso recientes cuentan con el p90 del historial; las muertas (más de 15 min) no', async () => {
    await wipeJobs();
    const now = Date.now();
    await db.insert(aiJobs).values([
      // Historial con precio: p90 de [0,10 … 0,50] = 0,46.
      ...[0.1, 0.2, 0.3, 0.4, 0.5].map((usd) => ({ tenantId: T, function: 'h', status: 'completed', estimatedCost: usd.toFixed(6), completedAt: new Date() })),
      { tenantId: T, function: 'en_curso', status: 'processing', createdAt: new Date(now - 60_000) },
      { tenantId: T, function: 'muerta', status: 'processing', createdAt: new Date(now - (INFLIGHT_WINDOW_MIN + 5) * 60_000) }
    ]);
    const s = await getSpend(T);
    expect(s.perCallFromHistory).toBe(true);
    expect(s.perCallUsd).toBeCloseTo(0.46, 3);
    expect(s.inFlightCalls).toBe(1);
    expect(s.dayUsd).toBeCloseTo(1.5 + 0.46, 3);
  });

  it('sin historial con precio, la llamada en curso cuenta con el valor por defecto', async () => {
    await wipeJobs();
    await db.insert(aiJobs).values({ tenantId: T, function: 'en_curso', status: 'processing' });
    const s = await getSpend(T);
    expect(s.perCallFromHistory).toBe(false);
    expect(s.dayUsd).toBeCloseTo(DEFAULT_CALL_USD, 6);
  });

  it('encendido: una ráfaga de 15 llamadas de 0,25 $ con tope de 1 $ no pasa del tope más una llamada', async () => {
    await wipeJobs();
    SW.agencia_presupuesto = { on: true, cfg: { hardDailyUsd: 1, hardMonthlyUsd: 500 } };
    _resetBudgetCache();
    let ok = 0;
    for (let i = 0; i < 15; i++) if (await call(0.25)) ok++;
    const s = await getSpend(T);
    expect(s.dayUsd).toBeLessThanOrEqual(1 + 0.25 + 1e-9);
    expect(ok).toBeLessThan(15);
  });

  it('encendido: una ráfaga de llamadas que siguen en curso también se para (cuentan con su coste prudente)', async () => {
    await wipeJobs();
    // Historial de ayer: llamadas de 0,20 $ (no suman al día, sí al p90).
    const yesterday = new Date(Date.now() - 26 * 3600_000);
    await db.insert(aiJobs).values([0.2, 0.2, 0.2].map((usd) => ({ tenantId: T, function: 'h', status: 'completed', estimatedCost: usd.toFixed(6), createdAt: yesterday, completedAt: yesterday })));
    SW.agencia_presupuesto = { on: true, cfg: { hardDailyUsd: 1, hardMonthlyUsd: 500 } };
    _resetBudgetCache();
    let ok = 0;
    for (let i = 0; i < 15; i++) if (await call(0, 'processing')) ok++;
    expect(ok).toBeLessThanOrEqual(5); // 5 × 0,20 = 1 $
    expect(ok).toBeGreaterThanOrEqual(4);
  });

  it('apagado: nada cambia, entran todas', async () => {
    await wipeJobs();
    delete SW.agencia_presupuesto;
    _resetBudgetCache();
    let ok = 0;
    for (let i = 0; i < 15; i++) if (await call(0.25)) ok++;
    expect(ok).toBe(15);
  });
});
