import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** Cuota que devuelve `bestShare` mientras no sea null, y los argumentos con que se le llama. */
const shareState = vi.hoisted(() => ({ forced: null as Record<string, unknown> | null, calls: [] as unknown[][] }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/ads/share', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/ads/share')>();
  return {
    ...original,
    bestShare: (...args: Parameters<typeof original.bestShare>) => {
      shareState.calls.push(args);
      return shareState.forced ?? original.bestShare(...args);
    }
  };
});

/**
 * Cobertura de perfView en campañas contra una base aislada; nunca toca cuentas reales ni la red.
 * Ejecutar solo con ADS17_ISOLATED_DB=1 y POSTGRES_URL hacia kiju_f1_test_*.
 *
 * Contrato: con días sin descargar, cifras y totales null y todas las campañas presentes; con todo descargado, cifras exactas
 * y ceros reales. Las cuotas no dependen de esa cobertura: aquí se fija el resultado de `bestShare` (no se prueba su cálculo
 * ni la lectura de sus fotos) y se comprueba que llega intacto a las filas.
 */
const NOW = new Date('2026-12-21T00:30:00Z');
const TODAY = '2026-12-21';
const shift = (day: string, amount: number) => new Date(Date.parse(`${day}T00:00:00Z`) + amount * 86_400_000).toISOString().slice(0, 10);
// 120 días hasta ayer, incluidos los 2 últimos, que aún no son maduros.
const DAYS = Array.from({ length: 120 }, (_, i) => shift(TODAY, i - 120));

const ACTIVE = '910000101';
const PAUSED = '910000102';
const METRICS = ['impressions', 'clicks', 'ctr', 'cpc', 'cost', 'conversions', 'convRate', 'cpl'];
const NULL_METRICS = Object.fromEntries(METRICS.map((key) => [key, null]));
const SHARES = ['is', 'top', 'absTop', 'rankLost', 'budgetLost'];

interface SeedOptions {
  /** Primer día con fila de cobertura. */
  coveredFrom?: string;
  /** Días sin fila de cobertura. */
  uncovered?: string[];
  /** Días con fila de cobertura incompleta. */
  incomplete?: string[];
  /** false: ninguna campaña tiene filas diarias. */
  activity?: boolean;
}

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('Cobertura de campañas en Rendimiento (base aislada)', () => {
  let db: typeof import('@/lib/db/drizzle')['db'];
  let schema: typeof import('@/lib/db/schema');
  let perf: typeof import('@/lib/ads/perf-views');
  let periodo: typeof import('@/lib/ads/periodo');
  const createdTenants: string[] = [];
  const fetchMock = vi.fn(async () => {
    throw new Error('Red no permitida en esta prueba.');
  });

  /** Periodo maduro según la regla única de periodo.ts. */
  function effective(days: number) {
    const period = periodo.maturePeriod(undefined, TODAY, days).effective;
    if (!period) throw new Error('El periodo de prueba no tiene días maduros.');
    return period;
  }

  async function createTenant() {
    const tenantId = randomUUID();
    await db.insert(schema.tenants).values({ id: tenantId, name: `Prueba cobertura ${tenantId.slice(0, 8)}`, slug: `test-perf-${tenantId}` });
    createdTenants.push(tenantId);
    return tenantId;
  }

  /** Una campaña con 100 impresiones, 10 clics, 20 € y 2 conversiones al día, y otra en pausa sin actividad. */
  async function seed({ coveredFrom = DAYS[0], uncovered = [], incomplete = [], activity = true }: SeedOptions = {}) {
    const { adsAccounts, adsCampaigns, adsDailyCampaign, adsDailyCoverage } = schema;
    const tenantId = await createTenant();
    const [acc] = await db
      .insert(adsAccounts)
      .values({
        tenantId,
        customerId: `90000017${String(createdTenants.length).padStart(2, '0')}`,
        name: 'Cuenta ficticia',
        currency: 'EUR',
        timeZone: 'Europe/Madrid',
        simulated: false,
        tracked: true,
        clientId: null
      })
      .returning();
    const campaignId = randomUUID();
    await db.insert(adsCampaigns).values([
      { id: campaignId, tenantId, accountId: acc.id, nativeId: ACTIVE, name: 'Campaña activa', channelType: 'SEARCH', status: 'ENABLED' },
      { id: randomUUID(), tenantId, accountId: acc.id, nativeId: PAUSED, name: 'Campaña en pausa', channelType: 'SEARCH', status: 'PAUSED' }
    ]);
    if (activity) {
      const lastMature = effective(30).to;
      await db.insert(adsDailyCampaign).values(
        DAYS.map((day) => ({
          tenantId,
          accountId: acc.id,
          campaignId,
          day,
          impressions: 100,
          clicks: 10,
          // Los días aún no maduros llevan un centinela que no debe sumarse.
          cost: day <= lastMature ? '20' : '999',
          conversions: day <= lastMature ? '2' : '99',
          conversionsValue: '0'
        }))
      );
    }
    await db.insert(adsDailyCoverage).values(
      DAYS.filter((day) => day >= coveredFrom && !uncovered.includes(day)).map((day) => ({
        tenantId,
        accountId: acc.id,
        day,
        complete: !incomplete.includes(day),
        syncedAt: NOW
      }))
    );
    return { tenantId, accountId: acc.id };
  }

  async function readView({ tenantId, accountId }: { tenantId: string; accountId: string }, days: number) {
    const view = await perf.perfView(tenantId, accountId, { level: 'campanas', days }, NOW);
    if (!view) throw new Error('La cuenta de prueba no existe.');
    const { from, to } = effective(days);
    expect(view).toMatchObject({ state: 'ok', level: 'campanas', from, to });
    return view;
  }

  type View = Awaited<ReturnType<typeof readView>>;

  function expectNoFigures(view: View, coveredDays: number, expectedDays: number) {
    expect(view.coverage).toEqual({ complete: false, coveredDays, expectedDays });
    expect(view.totals).toBeNull();
    expect(view.rows.map((row) => row.id).sort()).toEqual([ACTIVE, PAUSED]);
    for (const row of view.rows) {
      expect(row).toMatchObject(NULL_METRICS);
      expect(row.name).toBe(row.id === ACTIVE ? 'Campaña activa' : 'Campaña en pausa');
      expect(row.href).toContain(row.id);
      // Estado y canal.
      expect(row.sub).toMatch(/^.+ · Búsqueda$/);
    }
  }

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !/^\/kiju_f1_test_[a-z0-9_]+$/.test(new URL(url).pathname)) {
      throw new Error('POSTGRES_URL no apunta a una base aislada kiju_f1_test_*.');
    }
    // La base solo se importa después de comprobar que es la aislada.
    ({ db } = await import('@/lib/db/drizzle'));
    schema = await import('@/lib/db/schema');
    periodo = await import('@/lib/ads/periodo');
    perf = await import('@/lib/ads/perf-views');
  });

  beforeEach(() => {
    shareState.forced = null;
    shareState.calls = [];
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  afterAll(async () => {
    // Cuentas, campañas, métricas y cobertura se borran en cascada con su tenant.
    if (createdTenants.length) await db.delete(schema.tenants).where(inArray(schema.tenants.id, createdTenants));
  });

  it('no da cifras de 90 días si solo hay 60 cubiertos', async () => {
    const { to, days } = effective(90);
    const view = await readView(await seed({ coveredFrom: shift(to, -59) }), 90);

    expectNoFigures(view, 60, days);
  });

  it.each(['uncovered', 'incomplete'] as const)('no da cifras con un día interior sin completar (%s)', async (kind) => {
    const { to, days } = effective(30);
    const view = await readView(await seed({ [kind]: [shift(to, -10)] }), 30);

    expectNoFigures(view, days - 1, days);
  });

  it('no completa el hueco con una fila de cobertura de otro tenant', async () => {
    const { to, days } = effective(30);
    const gap = shift(to, -10);
    const account = await seed({ uncovered: [gap] });
    const otherTenantId = await createTenant();
    await db.insert(schema.adsDailyCoverage).values({ tenantId: otherTenantId, accountId: account.accountId, day: gap, complete: true, syncedAt: NOW });

    expectNoFigures(await readView(account, 30), days - 1, days);
  });

  it('da cifras exactas con el intervalo completo, aunque falten días fuera de él', async () => {
    const { from, to, days } = effective(30);
    const view = await readView(await seed({ uncovered: [shift(from, -1), shift(to, 1)] }), 30);
    const figures = { impressions: 100 * days, clicks: 10 * days, cost: 20 * days, conversions: 2 * days, cpc: 2, cpl: 10 };

    expect(view.coverage).toEqual({ complete: true, coveredDays: days, expectedDays: days });
    // Como hasta ahora, la campaña sin actividad no sale.
    expect(view.rows).toHaveLength(1);
    expect(view.rows[0]).toMatchObject({ id: ACTIVE, ...figures });
    expect(view.totals).toMatchObject({ id: 'total', ...figures });
  });

  it('da cero real en los totales si el intervalo está cubierto y no hubo actividad', async () => {
    const { days } = effective(30);
    const view = await readView(await seed({ activity: false }), 30);

    expect(view.coverage).toEqual({ complete: true, coveredDays: days, expectedDays: days });
    expect(view.rows).toEqual([]);
    expect(view.totals).toEqual({ id: 'total', impressions: 0, clicks: 0, cost: 0, conversions: 0, ctr: null, cpc: null, convRate: null, cpl: null });
  });

  it('conserva las mismas cuotas con y sin cobertura completa', async () => {
    const { from, to, days } = effective(30);
    shareState.forced = { source: 'dias', is: 0.12, top: 0.34, absTop: 0.21, rankLost: 0.7, budgetLost: 0.18 };
    const complete = await readView(await seed(), 30);
    const partial = await readView(await seed({ uncovered: [shift(to, -10)] }), 30);

    expectNoFigures(partial, days - 1, days);
    const sharesOf = (view: View) => {
      const row = view.rows.find((r) => r.id === ACTIVE);
      return SHARES.map((key) => row?.[key]);
    };
    for (const value of sharesOf(complete)) expect(value).toEqual(expect.any(Number));
    expect(new Set(sharesOf(complete)).size).toBe(SHARES.length);
    expect(sharesOf(partial)).toEqual(sharesOf(complete));
    // Siempre se piden para los extremos exactos del periodo efectivo.
    expect(shareState.calls.length).toBeGreaterThan(0);
    for (const args of shareState.calls) expect(args.slice(2, 4)).toEqual([from, to]);
  });
});
