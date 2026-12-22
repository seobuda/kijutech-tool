import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PeriodQuery } from '@/lib/ads/periodo';

vi.mock('server-only', () => ({}));

type PerfViewFn = (typeof import('@/lib/ads/perf-views'))['perfView'];
type PerfQuery = Parameters<PerfViewFn>[2];

/** 21 dic en Madrid: el periodo maduro de 30 días es 19 nov – 18 dic. */
const NOW = new Date('2026-12-21T12:00:00Z');
/** Todavía 20 dic en Los Ángeles: el periodo maduro es 18 nov – 17 dic. */
const NOW_LA = new Date('2026-12-21T01:00:00Z');
const NATIVE_ID = '700011';
const CUSTOM_30: PeriodQuery = { desde: '2026-11-19', hasta: '2026-12-18' };

// Cuotas sintéticas, todas distintas para saber de dónde sale cada cifra.
const EXACT = 0.25;
const EXACT_LA = 0.125;
const DAILY = 0.5;
const INCOMPATIBLE = 0.75;
const IMMATURE = 0.9;

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('ADS V2 · cuota de impresiones del periodo maduro', () => {
  // Se cargan después de comprobar la base: nada se conecta antes.
  let db: (typeof import('@/lib/db/drizzle'))['db'];
  let schema: typeof import('@/lib/db/schema');
  let perfView: PerfViewFn;
  let portfolioShares: (typeof import('@/lib/ads/share-views'))['portfolioShares'];

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const accountA = randomUUID();
  const accountLa = randomUUID();
  const campaignA = randomUUID();
  const campaignLa = randomUUID();
  const createdTenants: string[] = [];
  const fetchMock = vi.fn(() => {
    throw new Error('Esta prueba no puede llamar a la red.');
  });

  const daily = (accountId: string, campaignId: string, day: string, share: number) => ({
    tenantId: tenantA,
    accountId,
    campaignId,
    day,
    cost: '10.00',
    impressions: 100,
    clicks: 10,
    conversions: '1',
    conversionsValue: '0',
    ext: {
      searchImpressionShare: share,
      searchRankLostImpressionShare: 0.3,
      searchBudgetLostImpressionShare: 0.2,
      searchTopImpressionShare: 0.4
    }
  });

  const photo = (accountId: string, snapshotDay: string, windowFrom: string, windowTo: string, share: number) => ({
    tenantId: tenantA,
    accountId,
    campaignNativeId: NATIVE_ID,
    snapshotDay,
    windowDays: 30,
    windowFrom,
    windowTo,
    impressions: 100,
    clicks: 10,
    impressionShare: String(share),
    budgetLost: '0.05',
    rankLost: '0.15',
    topShare: '0.12',
    absTopShare: '0.08'
  });

  /** La vista con cifras; falla si no existe o está pendiente. */
  async function ready(query: PerfQuery, accountId = accountA, now = NOW) {
    const v = await perfView(tenantA, accountId, query, now);
    if (!v || v.state === 'pendiente') throw new Error('Se esperaba una vista con cifras.');
    return v;
  }

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !/^\/kiju_f1_test_[a-z0-9_]+$/.test(new URL(url).pathname)) {
      throw new Error('POSTGRES_URL no apunta a una base aislada kiju_f1_test_*.');
    }
    ({ db } = await import('@/lib/db/drizzle'));
    schema = await import('@/lib/db/schema');
    ({ perfView } = await import('@/lib/ads/perf-views'));
    ({ portfolioShares } = await import('@/lib/ads/share-views'));
    const { tenants, adsAccounts, adsCampaigns, adsDailyCampaign, adsCampaignShare, adsDailyCoverage } = schema;

    for (const id of [tenantA, tenantB]) {
      await db.insert(tenants).values({ id, name: `Prueba cuota ${id.slice(0, 8)}`, slug: `test-share-views-${id}` });
      createdTenants.push(id);
    }
    const account = { tenantId: tenantA, currency: 'EUR', simulated: false, tracked: true, clientId: null };
    await db.insert(adsAccounts).values([
      { ...account, id: accountA, customerId: '9000000011', name: 'Cuenta ficticia Madrid', timeZone: 'Europe/Madrid' },
      { ...account, id: accountLa, customerId: '9000000012', name: 'Cuenta ficticia Los Ángeles', timeZone: 'America/Los_Angeles' }
    ]);
    const campaign = { tenantId: tenantA, nativeId: NATIVE_ID, name: 'Campaña ficticia', channelType: 'SEARCH', status: 'ENABLED' };
    await db.insert(adsCampaigns).values([
      { ...campaign, id: campaignA, accountId: accountA },
      { ...campaign, id: campaignLa, accountId: accountLa }
    ]);
    await db.insert(adsDailyCampaign).values([
      daily(accountA, campaignA, '2026-11-19', DAILY),
      daily(accountA, campaignA, '2026-12-18', DAILY),
      // Días inmaduros: si entraran, la cuota de 14 días dejaría de ser 0,5.
      daily(accountA, campaignA, '2026-12-19', IMMATURE),
      daily(accountA, campaignA, '2026-12-20', IMMATURE),
      daily(accountLa, campaignLa, '2026-12-17', DAILY),
      // El 18 dic ya es maduro en Madrid, pero no en Los Ángeles.
      daily(accountLa, campaignLa, '2026-12-18', IMMATURE),
      // Fila de otro tenant sobre la misma cuenta: nunca debe leerse desde el tenant A.
      { ...daily(accountA, campaignA, '2026-12-10', IMMATURE), tenantId: tenantB, conversions: '5000' }
    ]);
    await db.insert(adsDailyCoverage).values([
      { tenantId: tenantA, accountId: accountA, day: '2026-12-18', complete: true, syncedAt: new Date() },
      // Cobertura de otro tenant: no puede dar por cubierto el día 10 en el tenant A.
      { tenantId: tenantB, accountId: accountA, day: '2026-12-10', complete: true, syncedAt: new Date() }
    ]);
    await db.insert(adsCampaignShare).values([
      photo(accountA, '2026-12-20', '2026-11-19', '2026-12-18', EXACT),
      // Más reciente, pero de otra ventana: no vale para el periodo maduro.
      photo(accountA, '2026-12-21', '2026-11-21', '2026-12-20', INCOMPATIBLE),
      photo(accountLa, '2026-12-19', '2026-11-18', '2026-12-17', EXACT_LA)
    ]);
  });

  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  afterAll(async () => {
    // Solo los tenants creados aquí; sus filas caen en cascada.
    if (createdTenants.length) await db.delete(schema.tenants).where(inArray(schema.tenants.id, createdTenants));
  });

  it('30 días: usa la foto de la ventana exacta, no la más reciente', async () => {
    const v = await ready({ level: 'campanas', days: 30 });
    expect(v.from).toBe('2026-11-19');
    expect(v.to).toBe('2026-12-18');
    expect(v.rows).toHaveLength(1);
    expect(v.rows[0]).toMatchObject({ id: NATIVE_ID, is: EXACT });
    expect(v.shareDay).toBe('2026-12-20');
  });

  it('periodo a medida con las mismas fechas: misma foto y misma cuota', async () => {
    const v = await ready({ level: 'campanas', days: 30, period: CUSTOM_30 });
    expect(v.from).toBe('2026-11-19');
    expect(v.to).toBe('2026-12-18');
    expect(v.rows).toHaveLength(1);
    expect(v.rows[0]).toMatchObject({ id: NATIVE_ID, is: EXACT });
    expect(v.shareDay).toBe('2026-12-20');
  });

  it('14 días: sin foto compatible usa solo los días maduros y no declara día de foto', async () => {
    const v = await ready({ level: 'campanas', days: 14 });
    expect(v.from).toBe('2026-12-05');
    expect(v.to).toBe('2026-12-18');
    expect(v.rows).toHaveLength(1);
    expect(v.rows[0]).toMatchObject({ id: NATIVE_ID, is: DAILY, absTop: null });
    expect(v.shareDay).toBeNull();
  });

  it('la cartera da la misma cuota que Campañas', async () => {
    const result = await portfolioShares(tenantA, [accountA], NOW);
    expect(Object.keys(result)).toEqual([accountA]);
    expect(result[accountA]).toMatchObject({ is: EXACT });
  });

  it('la ventana se calcula con la zona horaria de la cuenta', async () => {
    const v = await ready({ level: 'campanas', days: 30 }, accountLa, NOW_LA);
    expect(v.from).toBe('2026-11-18');
    expect(v.to).toBe('2026-12-17');
    expect(v.rows).toHaveLength(1);
    expect(v.rows[0]).toMatchObject({ id: NATIVE_ID, is: EXACT_LA });
    expect(v.shareDay).toBe('2026-12-19');
  });

  it('otro tenant no obtiene la cuenta ni su cuota de cartera', async () => {
    expect(await perfView(tenantB, accountA, { level: 'campanas', days: 30 }, NOW)).toBeNull();
    expect(await portfolioShares(tenantB, [accountA], NOW)).toEqual({});
  });

  it('la base del plan usa la foto de la ventana pedida, no la más reciente', async () => {
    const { loadPlanBase } = await import('@/lib/ads/plan-store');
    const base = await loadPlanBase(tenantA, accountA, '2026-11-01', new Date('2026-11-01T00:00:00Z'), {
      from: '2026-11-19',
      to: '2026-12-18'
    });
    expect(base.campaigns).toHaveLength(1);
    expect(base.campaigns[0].share30).toMatchObject({ is: EXACT, snapshotDay: '2026-12-20' });
  });

  it('la base del plan no mezcla días ni cobertura de otro tenant', async () => {
    const { loadPlanBase } = await import('@/lib/ads/plan-store');
    const base = await loadPlanBase(tenantA, accountA, '2026-11-01', new Date('2026-11-01T00:00:00Z'), {
      from: '2026-11-19',
      to: '2026-12-18'
    });
    const days = [...base.daily.map((d) => d.day), ...base.history.map((d) => d.day)];
    const conversions = [
      ...base.daily.map((d) => Number(d.conversions)),
      ...base.history.map((d) => Number(d.conversions))
    ];
    // Los datos propios sí están: la ausencia de los ajenos no se debe a una lectura vacía.
    expect(days).toContain('2026-12-18');
    expect(days).not.toContain('2026-12-10');
    expect(conversions).not.toContain(5000);
    expect(base.covered.has('2026-12-18')).toBe(true);
    expect(base.covered.has('2026-12-10')).toBe(false);
  });
});
