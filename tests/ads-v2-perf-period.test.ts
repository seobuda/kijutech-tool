// ADS V2 · R2 / D2: solo se miden días maduros (sin hoy ni los 2 últimos días cerrados), y Datos (la lectura que usa
// ResumenTop), Rendimiento, Todas las cuentas y Por qué dan la misma cifra. Base real y aislada, sin red.
// Solo corre con ADS17_ISOLATED_DB=1 y una base kiju_f1_test_*. Datos ficticios; borra solo los tenants que crea.
// Las tarjetas secundarias de ResumenPanel se comprueban en ads-v2-panel-maturity.test.ts.
import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PERF_LEVELS } from '@/lib/ads/perf-rules';
import type { DatosQuery } from '@/lib/ads/datos';
import type { PeriodQuery } from '@/lib/ads/periodo';

vi.mock('server-only', () => ({}));

const NOW = new Date('2026-12-21T12:00:00Z');
const SENTINEL = 999;
const NATIVE_ID = '700001';

/** Todos los días entre dos fechas, ambas incluidas. */
const daysOf = (from: string, to: string) => {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('ADS V2 · periodo maduro en Rendimiento', () => {
  // Se cargan después de comprobar la base: nada se conecta antes.
  let db: (typeof import('@/lib/db/drizzle'))['db'];
  let schema: typeof import('@/lib/db/schema');
  let perfView: (typeof import('@/lib/ads/perf-views'))['perfView'];
  let datosView: (typeof import('@/lib/ads/datos-views'))['datosView'];
  let whyData: (typeof import('@/lib/ads/why-data'))['whyData'];
  let carteraPeriod: (typeof import('@/lib/ads/cartera-periodo'))['carteraPeriod'];
  let carteraPeriodOf: (typeof import('@/lib/ads/cartera-periodo'))['carteraPeriodOf'];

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

  async function datosReady(q: DatosQuery, accountId = accountA, now = NOW) {
    const v = await datosView(tenantA, accountId, q, now);
    if (v?.status !== 'ready') throw new Error('Se esperaban Datos con cifras.');
    return v;
  }

  async function whyReady(q: PeriodQuery, accountId = accountA, now = NOW) {
    const w = await whyData(tenantA, accountId, 'conversiones', 30, now, q);
    if (w?.status !== 'ready') throw new Error('Se esperaba un «¿por qué?» con cifras.');
    return w;
  }

  const accountRef = (id: string, timeZone = 'Europe/Madrid') => ({ id, currency: 'EUR', timeZone });

  /** Cuántas consultas `select` hace una lectura (las consultas son reales: solo se cuentan). */
  async function countSelects<T>(run: () => Promise<T>) {
    const select = vi.spyOn(db, 'select');
    select.mockClear();
    const value = await run();
    const selects = select.mock.calls.length;
    select.mockRestore();
    return { value, selects };
  }

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !/^\/kiju_f1_test_[a-z0-9_]+$/.test(new URL(url).pathname)) {
      throw new Error('POSTGRES_URL no apunta a una base aislada kiju_f1_test_*.');
    }
    ({ db } = await import('@/lib/db/drizzle'));
    schema = await import('@/lib/db/schema');
    ({ perfView } = await import('@/lib/ads/perf-views'));
    ({ datosView } = await import('@/lib/ads/datos-views'));
    ({ whyData } = await import('@/lib/ads/why-data'));
    ({ carteraPeriod, carteraPeriodOf } = await import('@/lib/ads/cartera-periodo'));
    const { tenants, adsAccounts, adsCampaigns, adsDailyCampaign, adsDailyCoverage, adsHourlyCampaign } = schema;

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
    // Los dos periodos de 30 días de cada cuenta, descargados enteros: sin huecos, la comparación es válida.
    const syncedAt = new Date('2026-12-21T12:00:00Z');
    await db.insert(adsDailyCoverage).values([
      ...daysOf('2026-10-20', '2026-12-18').map((day) => ({ tenantId: tenantA, accountId: accountA, day, complete: true, syncedAt })),
      ...daysOf('2026-10-19', '2026-12-17').map((day) => ({ tenantId: tenantA, accountId: accountLa, day, complete: true, syncedAt }))
    ]);
    await db.insert(adsHourlyCampaign).values({
      tenantId: tenantA, accountId: accountA, campaignId: campaignA, day: '2026-12-21', hour: 10, impressions: 50, clicks: 4, cost: '4.00', conversions: '3', syncedAt
    });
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
    { p: '90', from: '2026-09-20', days: 90, conversions: null }
  ])('últimos $p días: conserva la duración y acaba el 18 dic', async ({ p, from, days, conversions }) => {
    const v = await ready({ p });
    expect(v).toMatchObject({ state: 'ok', today: '2026-12-21', from, to: '2026-12-18', days });
    expect(v.period).toMatchObject({ key: p, from, to: '2026-12-18' });
    if (conversions === null) {
      // La semilla solo confirma 60 días: las 130 conversiones presentes no son el total de 90 días.
      expect(v.coverage).toEqual({ complete: false, coveredDays: 60, expectedDays: 90 });
      expect(v.totals).toBeNull();
      expect(v.rows[0].conversions).toBeNull();
    } else {
      expect(v.totals?.conversions).toBe(conversions);
    }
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
    expect(v).toMatchObject({ state: 'ok', from: '2026-12-01', to: '2026-12-01', days: 1, rows: [], totals: { cost: 0, conversions: 0 }, coverage: { complete: true, coveredDays: 1, expectedDays: 1 } });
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

  it('Datos/ResumenTop, Rendimiento, Todas las cuentas y Por qué dan 72 → 58 (−19 %)', async () => {
    const q = { p: '30' };
    const range = { from: '2026-11-19', to: '2026-12-18' };
    const previous = { prevFrom: '2026-10-20', prevTo: '2026-11-18' };

    const datos = await datosReady(q);
    const perf = await ready(q);
    const perfPrev = await ready({ desde: previous.prevFrom, hasta: previous.prevTo });
    const cartera = (await carteraPeriod(tenantA, carteraPeriodOf(q, NOW), [accountRef(accountA)], NOW)).periods[accountA];
    const why = await whyReady(q);

    expect(datos.period).toMatchObject({ ...range, ...previous, days: 30 });
    expect(perf).toMatchObject(range);
    expect(cartera).toMatchObject({ status: 'ready', maturity: { effective: { ...range, ...previous } } });
    expect(why.cur.period).toMatchObject({ ...range, ...previous });
    expect(why.prev?.period).toMatchObject({ from: previous.prevFrom, to: previous.prevTo });
    expect(why.gap).toBe(false);
    expect(why.view?.chain[0]).toMatchObject({ before: 72, after: 58 });

    const pairs = {
      datos: [datos.prevTotals?.m?.conversions, datos.totals.m?.conversions],
      rendimiento: [perfPrev.totals?.conversions, perf.totals?.conversions],
      cartera: [cartera.prev?.conversions, cartera.cur?.conversions],
      porque: [why.prev?.totals.m?.conversions, why.cur.totals.m?.conversions]
    };
    for (const [reader, [before, after]] of Object.entries(pairs)) {
      expect([before, after], reader).toEqual([72, 58]);
      expect(Math.round((Number(after) / Number(before) - 1) * 100), reader).toBe(-19);
    }
  });

  it('fechas a mano sin comparar: los tres lectores recortan al 18, conservan lo pedido y no dan periodo anterior', async () => {
    const q = { desde: '2026-12-10', hasta: '2026-12-20', comparar: '0' };
    const maturity = { trimmed: true, query: q, requested: { to: '2026-12-20', compare: false }, effective: { from: '2026-12-10', to: '2026-12-18' } };

    const datos = await datosReady({ ...q, vista: 'campanas' });
    expect(datos).toMatchObject({ maturity, prevDays: null, prevTotals: null, deltas: null });
    expect(datos.totals.m?.conversions).toBe(38);

    const cartera = (await carteraPeriod(tenantA, carteraPeriodOf(q, NOW), [accountRef(accountA)], NOW)).periods[accountA];
    expect(cartera).toMatchObject({ status: 'ready', maturity, prev: null });
    expect(cartera.cur?.conversions).toBe(38);

    // Por qué hace las mismas consultas que una sola lectura de Datos: no pide el periodo anterior.
    const single = await countSelects(() => datosReady({ ...q, vista: 'campanas' }));
    const why = await countSelects(() => whyReady(q));
    expect(why.value).toMatchObject({ maturity, prev: null, view: null, gap: false });
    expect(why.value.cur.totals.m?.conversions).toBe(38);
    expect(why.selects).toBe(single.selects);
  });

  it.each(['2026-12-01', '2026-12-02', '2026-12-03'])('este mes el %s: pendiente y sin consultar estadísticas', async (today) => {
    const now = new Date(`${today}T12:00:00Z`);
    const q = { p: 'mes' };
    const maturity = { status: 'pending', effective: null, readyOn: '2026-12-04' };

    // Solo la cuenta y sus campañas, en cualquier vista del periodo.
    for (const vista of ['dias', 'campanas', 'conversiones']) {
      const datos = await countSelects(() => datosView(tenantA, accountA, { ...q, vista }, now));
      expect(datos.value).toMatchObject({ status: 'pending', today, maturity, period: null, totals: null, prevTotals: null, byCampaign: null, byAction: null, hourly: null });
      expect(datos.value?.days).toEqual([]);
      expect(datos.value?.campaigns).toHaveLength(1);
      expect(datos.selects).toBe(2);
    }

    const why = await countSelects(() => whyData(tenantA, accountA, 'conversiones', 30, now, q));
    expect(why.value).toMatchObject({ status: 'pending', maturity, cur: { status: 'pending', period: null, totals: null }, prev: null, view: null, gap: false });
    expect(why.selects).toBe(2);

    const accounts = [accountRef(accountA), accountRef(accountLa, 'America/Los_Angeles')];
    const cartera = await countSelects(async () => carteraPeriod(tenantA, carteraPeriodOf(q, now), accounts, now));
    for (const { id } of accounts) expect(cartera.value.periods[id]).toMatchObject({ status: 'pending', maturity, cur: null, prev: null });
    expect(cartera.selects).toBe(0);
  });

  it('Por horas sigue enseñando el día de hoy aunque el periodo esté pendiente', async () => {
    const { value: v, selects } = await countSelects(() =>
      datosView(tenantA, accountA, { desde: '2026-12-19', hasta: '2026-12-21', dia: '2026-12-21', vista: 'horas' }, NOW)
    );
    expect(v).toMatchObject({ status: 'pending', period: null, totals: null });
    // `daily` es el contraste operativo de ese mismo día, no una cifra del periodo.
    expect(v?.hourly).toMatchObject({ day: '2026-12-21', daily: { cost: 10, clicks: 10, impressions: 100 } });
    const state = v?.hourly?.state;
    if (!state?.ok) throw new Error('Se esperaba el detalle por horas.');
    expect(state.rows.find((r) => r.hour === 10)?.m).toMatchObject({ cost: 4, conversions: 3 });
    // Cuenta, campañas y las 4 del día (horas, primer día, última descarga y contraste): ninguna del periodo.
    expect(selects).toBe(6);
  });

  it('Datos, Por qué y Todas las cuentas no dan cifras de una cuenta inexistente o de otro tenant', async () => {
    for (const q of [{ p: '30' }, { desde: '2026-12-19', hasta: '2026-12-21' }]) {
      for (const [tenantId, accountId] of [[tenantA, randomUUID()], [tenantA, accountB], [tenantB, accountA]]) {
        expect(await datosView(tenantId, accountId, q, NOW)).toBeNull();
        expect(await whyData(tenantId, accountId, 'conversiones', 30, NOW, q)).toBeNull();
      }
      // Aunque se le pase una cuenta ajena, puede devolver sus fechas, pero nunca sus cifras.
      const figures = await carteraPeriod(tenantA, carteraPeriodOf(q, NOW), [accountRef(accountB)], NOW);
      expect(figures.periods[accountB]?.cur ?? null).toBeNull();
      expect(figures.periods[accountB]?.prev ?? null).toBeNull();
      expect(JSON.stringify(figures)).not.toContain('5000');
    }
  });

  it('Los Ángeles: mismo corte local y misma cifra en Datos, Por qué y Todas las cuentas', async () => {
    const now = new Date('2026-12-21T00:30:00Z');
    const q = { p: '30' };
    const range = { from: '2026-11-18', to: '2026-12-17' };
    const datos = await datosReady(q, accountLa, now);
    const why = await whyReady(q, accountLa, now);
    const cartera = (await carteraPeriod(tenantA, carteraPeriodOf(q, now), [accountRef(accountLa, 'America/Los_Angeles')], now)).periods[accountLa];
    expect(datos).toMatchObject({ today: '2026-12-20', period: range });
    expect(why.cur).toMatchObject({ today: '2026-12-20', period: range });
    expect(cartera).toMatchObject({ status: 'ready', maturity: { today: '2026-12-20', effective: range } });
    expect([datos.totals.m?.conversions, why.cur.totals.m?.conversions, cartera.cur?.conversions]).toEqual([5, 5, 5]);
  });

  const round2 = (n: number) => Math.round(n * 100) / 100;

  /** Las filas de «Todas las cuentas» para una sola cuenta. */
  async function portfolioRows(tenantId: string, accountId: string, now = NOW) {
    const { portfolioView } = await import('@/lib/ads/views');
    return (await portfolioView(tenantId, now, accountId)).rows;
  }

  it('Todas las cuentas: 30 y 7 días maduros, línea base de los 90 anteriores y gasto del mes operativo', async () => {
    const rows = await portfolioRows(tenantA, accountA);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    // La semana anterior (5–11 dic) está cubierta: es un cero real, aunque el 19 y el 20 no tengan cobertura.
    expect(row).toMatchObject({ cost30: 20, conv30: 58, cpl30: round2(20 / 58), conv7: 38, conv7Prev: 0 });
    // De los 90 días anteriores (21 ago – 18 nov) solo hay datos del 18 nov.
    expect(row.target).toMatchObject({ kind: 'linea_base', value: round2(10 / 72) });
    // El gasto del mes no espera a que maduren los leads: 18, 19, 20 y 21 dic.
    expect(row.spentMonth).toBe(40);

    const datos = await datosReady({ p: '30' });
    const cartera = (await carteraPeriod(tenantA, carteraPeriodOf({ p: '30' }, NOW), [accountRef(accountA)], NOW)).periods[accountA];
    expect(cartera).toMatchObject({ status: 'ready', maturity: { effective: { from: '2026-11-19', to: '2026-12-18' } } });
    expect([datos.totals.m?.conversions, cartera.cur?.conversions]).toEqual([row.conv30, row.conv30]);
    expect([datos.totals.m?.cost, cartera.cur?.cost]).toEqual([row.cost30, row.cost30]);
  });

  it('Todas las cuentas: otro tenant no ve la cuenta ni suma sus métricas', async () => {
    const { adsDailyCampaign } = schema;
    const foreign = await db.select().from(adsDailyCampaign)
      .where(and(eq(adsDailyCampaign.tenantId, tenantB), eq(adsDailyCampaign.accountId, accountA)));
    // La fila ajena existe y cae dentro de los 30 días y de la semana anterior.
    expect(foreign.map((r) => [r.day, Number(r.conversions)])).toEqual([['2026-12-10', 5000]]);

    expect(await portfolioRows(tenantB, accountA)).toEqual([]);
    const [row] = await portfolioRows(tenantA, accountA);
    expect(row).toMatchObject({ cost30: 20, conv30: 58, conv7Prev: 0, spentMonth: 40 });
  });

  it('Todas las cuentas: la cobertura de otro tenant no da por descargada la semana anterior', async () => {
    const { adsDailyCoverage } = schema;
    const day = '2026-12-10';
    const coverageOf = (tenantId: string) =>
      and(eq(adsDailyCoverage.tenantId, tenantId), eq(adsDailyCoverage.accountId, accountA), eq(adsDailyCoverage.day, day));
    const saved = await db.select().from(adsDailyCoverage).where(coverageOf(tenantA));
    expect(saved).toHaveLength(1);
    expect((await portfolioRows(tenantA, accountA))[0].conv7Prev).toBe(0);

    try {
      // Solo cabe una fila por cuenta y día: la ajena ocupa el sitio de la propia.
      await db.delete(adsDailyCoverage).where(coverageOf(tenantA));
      await db.insert(adsDailyCoverage).values({ tenantId: tenantB, accountId: accountA, day, complete: true, syncedAt: NOW });
      const [row] = await portfolioRows(tenantA, accountA);
      expect(row.conv7Prev).toBeNull();
      expect(row.conv7).toBe(38);
    } finally {
      await db.delete(adsDailyCoverage).where(coverageOf(tenantB));
      // Si la fila propia no llegó a borrarse, no hay nada que restaurar.
      await db.insert(adsDailyCoverage).values(saved).onConflictDoNothing();
    }

    expect(await db.select().from(adsDailyCoverage).where(coverageOf(tenantA))).toEqual(saved);
    expect((await portfolioRows(tenantA, accountA))[0].conv7Prev).toBe(0);
  });

  it('Todas las cuentas: Los Ángeles corta por su día local', async () => {
    // 01:00 UTC del 21 son las 17:00 del 20 en Los Ángeles: el último día maduro es el 17, no el 18.
    const [row] = await portfolioRows(tenantA, accountLa, new Date('2026-12-21T01:00:00Z'));
    expect(row).toMatchObject({ cost30: 10, conv30: 5, conv7: 5 });
  });
});
