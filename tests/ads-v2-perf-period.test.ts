// ADS V2 · R2 / D2: Rendimiento mide solo días maduros (sin hoy ni los 2 últimos días cerrados). Base real y aislada, sin red.
// Solo corre con ADS17_ISOLATED_DB=1 y una base kiju_f1_test_*. Datos ficticios; borra solo los tenants que crea.
// Pendiente (fuera de este archivo): la igualdad de cifras con Resumen, Todas las cuentas y Por qué, cuando estén migradas.
import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PERF_LEVELS } from '@/lib/ads/perf-rules';
import type { PeriodQuery } from '@/lib/ads/periodo';

vi.mock('server-only', () => ({}));

const NOW = new Date('2026-12-21T12:00:00Z');
const SENTINEL = 999;
const NATIVE_ID = '700001';

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('ADS V2 · periodo maduro en Rendimiento', () => {
  // Se cargan después de comprobar la base: nada se conecta antes.
  let db: (typeof import('@/lib/db/drizzle'))['db'];
  let schema: typeof import('@/lib/db/schema');
  let perfView: (typeof import('@/lib/ads/perf-views'))['perfView'];

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const accountA = randomUUID();
  const accountLa = randomUUID();
  const accountB = randomUUID();
  const campaignA = randomUUID();
  const campaignLa = randomUUID();
  const campaignB = randomUUID();
  const createdTenants: string[] = [];
  const fetchMock = vi.fn(() => {
    throw new Error('Esta prueba no puede llamar a la red.');
  });

  const daily = (tenantId: string, accountId: string, campaignId: string, day: string, conversions: number) => ({
    tenantId, accountId, campaignId, day, cost: '10.00', impressions: 100, clicks: 10, conversions: String(conversions), conversionsValue: '0'
  });

  /** La vista con cifras; falla si no existe o está pendiente. */
  async function ready(period?: PeriodQuery, accountId = accountA, now = NOW) {
    const v = await perfView(tenantA, accountId, { level: 'campanas', days: 30, period }, now);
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
    const { tenants, adsAccounts, adsCampaigns, adsDailyCampaign } = schema;

    for (const id of [tenantA, tenantB]) {
      await db.insert(tenants).values({ id, name: `Prueba periodo ${id.slice(0, 8)}`, slug: `test-perf-period-${id}` });
      createdTenants.push(id);
    }
    const account = { currency: 'EUR', simulated: false, tracked: true, clientId: null };
    await db.insert(adsAccounts).values([
      { ...account, id: accountA, tenantId: tenantA, customerId: '9000000001', name: 'Cuenta ficticia Madrid', timeZone: 'Europe/Madrid' },
      { ...account, id: accountLa, tenantId: tenantA, customerId: '9000000002', name: 'Cuenta ficticia Los Ángeles', timeZone: 'America/Los_Angeles' },
      { ...account, id: accountB, tenantId: tenantB, customerId: '9000000003', name: 'Cuenta ficticia ajena', timeZone: 'Europe/Madrid' }
    ]);
    const campaign = { nativeId: NATIVE_ID, name: 'Campaña ficticia', channelType: 'SEARCH', status: 'ENABLED' };
    await db.insert(adsCampaigns).values([
      { ...campaign, id: campaignA, tenantId: tenantA, accountId: accountA },
      { ...campaign, id: campaignLa, tenantId: tenantA, accountId: accountLa },
      { ...campaign, id: campaignB, tenantId: tenantB, accountId: accountB }
    ]);
    await db.insert(adsDailyCampaign).values([
      daily(tenantA, accountA, campaignA, '2026-11-18', 72),
      daily(tenantA, accountA, campaignA, '2026-11-19', 20),
      daily(tenantA, accountA, campaignA, '2026-12-18', 38),
      daily(tenantA, accountA, campaignA, '2026-12-19', SENTINEL),
      daily(tenantA, accountA, campaignA, '2026-12-20', SENTINEL),
      daily(tenantA, accountA, campaignA, '2026-12-21', SENTINEL),
      daily(tenantA, accountLa, campaignLa, '2026-12-17', 5),
      daily(tenantA, accountLa, campaignLa, '2026-12-18', SENTINEL),
      daily(tenantB, accountB, campaignB, '2026-12-10', 5000),
      // Misma cuenta y campaña, otro tenant: solo la deja fuera el filtro por tenant de las métricas.
      daily(tenantB, accountA, campaignA, '2026-12-10', 5000)
    ]);
  });

  beforeEach(() => {
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    const calls = fetchMock.mock.calls.length;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(calls).toBe(0);
  });

  afterAll(async () => {
    if (createdTenants.length) await db.delete(schema.tenants).where(inArray(schema.tenants.id, createdTenants));
  });

  it.each([
    { p: '7', from: '2026-12-12', days: 7, conversions: 38 },
    { p: '14', from: '2026-12-05', days: 14, conversions: 38 },
    { p: '30', from: '2026-11-19', days: 30, conversions: 58 },
    { p: '90', from: '2026-09-20', days: 90, conversions: 130 }
  ])('últimos $p días: conserva la duración y acaba el 18 dic', async ({ p, from, days, conversions }) => {
    const v = await ready({ p });
    expect(v).toMatchObject({ state: 'ok', today: '2026-12-21', from, to: '2026-12-18', days });
    expect(v.period).toMatchObject({ key: p, from, to: '2026-12-18' });
    expect(v.totals?.conversions).toBe(conversions);
  });

  it('sin periodo aplica la misma regla y da la misma cifra', async () => {
    const v = await ready();
    expect(v).toMatchObject({ period: null, from: '2026-11-19', to: '2026-12-18', days: 30 });
    expect(v.maturity?.status).toBe('ready');
    expect(v.totals?.conversions).toBe(58);
  });

  it('compara 58 con las 72 del periodo anterior: −19 %', async () => {
    const current = await ready({ p: '30' });
    expect(current.period).toMatchObject({ prevFrom: '2026-10-20', prevTo: '2026-11-18' });
    const previous = await ready({ desde: current.period?.prevFrom, hasta: current.period?.prevTo });
    expect(previous).toMatchObject({ from: '2026-10-20', to: '2026-11-18', days: 30 });
    expect(previous.totals?.conversions).toBe(72);
    expect(Math.round((Number(current.totals?.conversions) / Number(previous.totals?.conversions) - 1) * 100)).toBe(-19);
  });

  it('un noviembre ya maduro no pierde sus 2 últimos días', async () => {
    for (const q of [{ p: 'mes_pasado' }, { desde: '2026-11-01', hasta: '2026-11-30' }]) {
      const v = await ready(q);
      expect(v).toMatchObject({ from: '2026-11-01', to: '2026-11-30', days: 30 });
      expect(v.maturity).toMatchObject({ trimmed: false, excluded: null });
      expect(v.totals?.conversions).toBe(92);
    }
  });

  it('unas fechas a mano se recortan al medir, pero el enlace conserva lo pedido y comparar=0', async () => {
    const q = { desde: '2026-12-10', hasta: '2026-12-20', comparar: '0' };
    const v = await ready(q);
    expect(v).toMatchObject({ from: '2026-12-10', to: '2026-12-18', days: 9 });
    expect(v.maturity).toMatchObject({ trimmed: true, query: q, requested: { from: '2026-12-10', to: '2026-12-20', compare: false } });
    expect(v.totals?.conversions).toBe(38);
    expect(v.rows).toHaveLength(1);
    const href = new URL(String(v.rows[0].href), 'http://localhost');
    expect(Object.fromEntries(href.searchParams)).toMatchObject(q);
    expect([...href.searchParams.values()]).toContain(NATIVE_ID);
  });

  it.each([
    { name: 'este mes, día 1', q: { p: 'mes' }, today: '2026-12-01', readyOn: '2026-12-04' },
    { name: 'este mes, día 2', q: { p: 'mes' }, today: '2026-12-02', readyOn: '2026-12-04' },
    { name: 'este mes, día 3', q: { p: 'mes' }, today: '2026-12-03', readyOn: '2026-12-04' },
    { name: 'del 19 al 21 dic', q: { desde: '2026-12-19', hasta: '2026-12-21' }, today: '2026-12-21', readyOn: '2026-12-22' }
  ])('pendiente en todos los niveles sin leer métricas: $name', async ({ q, today, readyOn }) => {
    const select = vi.spyOn(db, 'select');
    for (const level of PERF_LEVELS) {
      select.mockClear();
      const v = await perfView(tenantA, accountA, { level, days: 30, period: q }, new Date(`${today}T12:00:00Z`));
      // Un objeto, no null: la página solo da 404 con null.
      expect(v).toMatchObject({ state: 'pendiente', accountId: accountA, level, today, maturity: { status: 'pending', effective: null, query: q, readyOn } });
      for (const key of ['from', 'to', 'rows', 'totals']) expect(v).not.toHaveProperty(key);
      // Solo la consulta de la cuenta: ni objetivo, ni campañas, ni métricas, ni estado de descarga.
      expect(select).toHaveBeenCalledTimes(1);
    }
  });

  it('el día 4 este mes ya tiene su primer día maduro', async () => {
    const v = await ready({ p: 'mes' }, accountA, new Date('2026-12-04T12:00:00Z'));
    expect(v).toMatchObject({ state: 'ok', from: '2026-12-01', to: '2026-12-01', days: 1, rows: [], totals: null });
  });

  it('una cuenta inexistente o de otro tenant da null, también con un periodo pendiente', async () => {
    const pending = { desde: '2026-12-19', hasta: '2026-12-21' };
    for (const period of [{ p: '30' }, pending]) {
      expect(await perfView(tenantA, randomUUID(), { level: 'campanas', days: 30, period }, NOW)).toBeNull();
      expect(await perfView(tenantA, accountB, { level: 'campanas', days: 30, period }, NOW)).toBeNull();
      expect(await perfView(tenantB, accountA, { level: 'campanas', days: 30, period }, NOW)).toBeNull();
    }
  });

  it('hoy es el día local de cada cuenta, no el del servidor', async () => {
    const now = new Date('2026-12-21T00:30:00Z');
    const madrid = await ready({ p: '30' }, accountA, now);
    const la = await ready({ p: '30' }, accountLa, now);
    expect(madrid).toMatchObject({ today: '2026-12-21', from: '2026-11-19', to: '2026-12-18' });
    expect(la).toMatchObject({ today: '2026-12-20', from: '2026-11-18', to: '2026-12-17' });
    expect(madrid.totals?.conversions).toBe(58);
    expect(la.totals?.conversions).toBe(5);
  });
});
