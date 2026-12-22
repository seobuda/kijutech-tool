// ADS V2 · R2 / D2: el panel del Resumen mide sus estadísticas solo en días maduros (sin hoy ni los 2 últimos días
// cerrados) y conserva lo operativo (cambios, calidad, páginas de destino, recomendaciones) con las fechas pedidas.
// Base real y aislada, sin red. Solo corre con ADS17_ISOLATED_DB=1 y una base kiju_f1_test_*. Datos ficticios; borra solo
// los tenants que crea.
import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PeriodQuery } from '@/lib/ads/periodo';

vi.mock('server-only', () => ({}));

const NOW = new Date('2026-12-21T12:00:00Z');
const SENTINEL = 999;
const POISON = 5000;
const SEARCH_ID = '700001';
const PMAX_ID = '700002';

const sum = <T>(rows: T[] | undefined, pick: (row: T) => number) => (rows ?? []).reduce((total, row) => total + pick(row), 0);

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('ADS V2 · periodo maduro en el panel del Resumen', () => {
  // Se cargan después de comprobar la base: nada se conecta antes.
  let db: (typeof import('@/lib/db/drizzle'))['db'];
  let schema: typeof import('@/lib/db/schema');
  let resumenPanel: (typeof import('@/lib/ads/resumen-panel'))['resumenPanel'];

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const accountA = randomUUID();
  const accountB = randomUUID();
  const createdTenants: string[] = [];
  const fetchMock = vi.fn(() => {
    throw new Error('Esta prueba no puede llamar a la red.');
  });

  const keyword = (tenantId: string, accountId: string, day: string, cost: number, conversions: number, criterionId = '900001') => ({
    tenantId, accountId, day, campaignNativeId: SEARCH_ID, adGroupNativeId: '800001', criterionId, impressions: 100, clicks: 10, cost: String(cost), conversions: String(conversions)
  });
  const segment = (tenantId: string, accountId: string, day: string, campaignNativeId: string, network: string, cost: number, conversions: number, device = 'MOBILE') => ({
    tenantId, accountId, day, campaignNativeId, device, network, impressions: 100, clicks: 10, cost: String(cost), conversions: String(conversions)
  });
  const change = (tenantId: string, accountId: string, day: string) => ({
    tenantId, accountId, eventResourceName: `customers/ficticio/changeEvents/${randomUUID()}`, resourceType: 'CAMPAIGN', operation: 'UPDATE',
    changeAt: new Date(`${day}T10:00:00Z`), changeAtLocal: `${day} 11:00:00`
  });

  /** El panel con cifras; falla si está pendiente. */
  async function ready(q?: PeriodQuery) {
    const p = await resumenPanel(tenantA, accountA, NOW, q);
    if (p.status !== 'ready') throw new Error('Se esperaba un panel con cifras.');
    return p;
  }

  /** Las tablas que lee una carga. Solo observa `from`: las consultas y sus resultados son los reales. */
  async function tablesRead<T>(run: () => Promise<T>) {
    const tables: unknown[] = [];
    const builder: { from: (table: unknown) => unknown } = Object.getPrototypeOf(db.select());
    const original = builder.from;
    const spy = vi.spyOn(builder, 'from').mockImplementation(function (this: unknown, table: unknown) {
      tables.push(table);
      return Reflect.apply(original, this, [table]);
    });
    try {
      return { value: await run(), tables };
    } finally {
      spy.mockRestore();
    }
  }

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !/^\/kiju_f1_test_[a-z0-9_]+$/.test(new URL(url).pathname)) {
      throw new Error('POSTGRES_URL no apunta a una base aislada kiju_f1_test_*.');
    }
    ({ db } = await import('@/lib/db/drizzle'));
    schema = await import('@/lib/db/schema');
    ({ resumenPanel } = await import('@/lib/ads/resumen-panel'));
    const { tenants, adsAccounts, adsCampaigns, adsSyncState, adsDailyKeyword, adsDailySegment, adsChangeEvents } = schema;

    for (const id of [tenantA, tenantB]) {
      await db.insert(tenants).values({ id, name: `Prueba panel ${id.slice(0, 8)}`, slug: `test-panel-maturity-${id}` });
      createdTenants.push(id);
    }
    const account = { currency: 'EUR', timeZone: 'Europe/Madrid', simulated: false, tracked: true };
    await db.insert(adsAccounts).values([
      { ...account, id: accountA, tenantId: tenantA, customerId: '9100000001', name: 'Cuenta ficticia' },
      { ...account, id: accountB, tenantId: tenantB, customerId: '9100000002', name: 'Cuenta ficticia ajena' }
    ]);
    const owners = [{ tenantId: tenantA, accountId: accountA }, { tenantId: tenantB, accountId: accountB }];
    await db.insert(adsCampaigns).values(
      owners.flatMap((o) => [
        { ...o, nativeId: SEARCH_ID, name: 'Búsqueda ficticia', channelType: 'SEARCH', status: 'ENABLED' },
        { ...o, nativeId: PMAX_ID, name: 'Pmax ficticia', channelType: 'PERFORMANCE_MAX', status: 'ENABLED' }
      ])
    );
    const cursor = { detail: { since: '2026-10-01', segmentSince: '2026-10-01', lastOk: { palabra: '2026-12-20', segmento: '2026-12-20' } } };
    await db.insert(adsSyncState).values(owners.map((o) => ({ ...o, scopeKey: o.accountId, source: 'metricas', cursor })));

    await db.insert(adsDailyKeyword).values([
      // El 18 nov queda justo fuera de los 30 días (19 nov – 18 dic).
      keyword(tenantA, accountA, '2026-11-18', 7, 1),
      keyword(tenantA, accountA, '2026-12-18', 10, 2),
      keyword(tenantA, accountA, '2026-12-19', SENTINEL, SENTINEL),
      keyword(tenantA, accountA, '2026-12-20', SENTINEL, SENTINEL),
      keyword(tenantB, accountB, '2026-12-18', POISON, POISON),
      // Misma cuenta, otro tenant: solo la deja fuera el filtro por tenant.
      keyword(tenantB, accountA, '2026-12-18', POISON, POISON, '900002')
    ]);
    await db.insert(adsDailySegment).values([
      segment(tenantA, accountA, '2026-12-18', SEARCH_ID, 'SEARCH', 10, 2),
      segment(tenantA, accountA, '2026-12-18', PMAX_ID, 'MIXED', 20, 3),
      ...['2026-12-19', '2026-12-20'].flatMap((day) => [
        segment(tenantA, accountA, day, SEARCH_ID, 'SEARCH', SENTINEL, SENTINEL),
        segment(tenantA, accountA, day, PMAX_ID, 'MIXED', SENTINEL, SENTINEL)
      ]),
      segment(tenantB, accountB, '2026-12-18', PMAX_ID, 'MIXED', POISON, POISON),
      segment(tenantB, accountA, '2026-12-18', PMAX_ID, 'MIXED', POISON, POISON, 'TABLET')
    ]);
    await db.insert(adsChangeEvents).values([
      change(tenantA, accountA, '2026-12-19'),
      change(tenantA, accountA, '2026-12-20'),
      change(tenantB, accountB, '2026-12-19')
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

  it('sin periodo y con 30 días: las estadísticas van del 19 nov al 18 dic', async () => {
    for (const q of [undefined, { p: '30' }]) {
      const p = await ready(q);
      expect(p.period).toMatchObject({ key: '30', from: '2026-11-19', to: '2026-12-18', days: 30, mature: true, q: { p: '30' } });
      expect(p.keywords).toMatchObject({ state: 'ok', from: '2026-11-19', to: '2026-12-18' });
      expect(sum(p.keywords?.rows, (r) => r.cost)).toBe(10);
      expect(sum(p.keywords?.rows, (r) => r.conversions)).toBe(2);
      expect(p.segments?.state).toBe('ok');
      expect(sum(p.segments?.rows, (r) => r.cost)).toBe(30);
      expect(p.pmax?.state).toBe('ok');
      expect(sum(p.pmax?.rows, (r) => r.cost)).toBe(20);
      expect(sum(p.pmax?.rows, (r) => r.conversions)).toBe(3);
      // Sin periodo elegido, los cambios usan su ventana operativa hasta ahora.
      if (q) expect(p.changesPeriod).toMatchObject({ key: '30', mature: false });
      else expect(p.changesPeriod).toBeNull();
      expect(p.changes).toMatchObject([{ resourceType: 'CAMPAIGN', operation: 'UPDATE', n: 2 }]);
    }
  });

  it('fechas a mano: mide hasta el 18, enlaza con lo pedido y cuenta los cambios hasta el 20', async () => {
    const q = { desde: '2026-12-10', hasta: '2026-12-20', comparar: '0' };
    const p = await ready(q);
    expect(p.maturity).toMatchObject({ trimmed: true, query: q });
    expect(p.period).toMatchObject({ from: '2026-12-10', to: '2026-12-18', days: 9, mature: true, q });
    expect(sum(p.keywords?.rows, (r) => r.cost)).toBe(10);
    expect(sum(p.segments?.rows, (r) => r.cost)).toBe(30);
    expect(sum(p.pmax?.rows, (r) => r.cost)).toBe(20);
    expect(p.changesPeriod).toMatchObject({ from: '2026-12-10', to: '2026-12-20', mature: false, q });
    expect(p.changes).toMatchObject([{ resourceType: 'CAMPAIGN', operation: 'UPDATE', n: 2 }]);
  });

  it('sin días maduros no consulta estadísticas, pero conserva lo operativo', async () => {
    const { adsDailyKeyword, adsDailySegment, adsDailyCampaign, adsDailyCoverage } = schema;
    const statTables: unknown[] = [adsDailyKeyword, adsDailySegment, adsDailyCampaign, adsDailyCoverage];
    // Control: con días maduros, el observador sí ve las cuatro tablas.
    const control = await tablesRead(() => ready({ p: '30' }));
    for (const table of statTables) expect(control.tables.includes(table)).toBe(true);

    const q = { desde: '2026-12-19', hasta: '2026-12-21' };
    const { value: p, tables } = await tablesRead(() => resumenPanel(tenantA, accountA, NOW, q));
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.filter((table) => statTables.includes(table))).toHaveLength(0);

    expect(p).toMatchObject({ status: 'pending', period: null, keywords: null, segments: null, pmax: null });
    expect(p.maturity).toMatchObject({ status: 'pending', effective: null, readyOn: '2026-12-22' });
    expect(p.why).toMatchObject({ periodLabel: 'Sin días maduros', hasPrev: false, campaigns: [], chain: null, headline: null });
    expect(p.changesPeriod).toMatchObject({ from: '2026-12-19', to: '2026-12-21', mature: false });
    expect(p.changes).toMatchObject([{ resourceType: 'CAMPAIGN', operation: 'UPDATE', n: 2 }]);
    // Leído y vacío, no fallido: null significaría que la lectura ha fallado.
    expect(p.audit).not.toBeNull();
    expect(p.quality).toMatchObject({ rows: [] });
    expect(p.landings).toEqual([]);
    expect(p.recommendations).toEqual({ state: 'sin_descargar' });
  });

  it('una cuenta inexistente o de otro tenant da error: no se inventa qué días están maduros', async () => {
    for (const q of [undefined, { p: '30' }, { desde: '2026-12-19', hasta: '2026-12-21' }]) {
      await expect(resumenPanel(tenantA, randomUUID(), NOW, q)).rejects.toThrow('No se pudo leer la cuenta');
      await expect(resumenPanel(tenantA, accountB, NOW, q)).rejects.toThrow('No se pudo leer la cuenta');
      await expect(resumenPanel(tenantB, accountA, NOW, q)).rejects.toThrow('No se pudo leer la cuenta');
    }
  });

  it('un periodo ya maduro no pierde sus últimos días', async () => {
    // La única cifra de noviembre está en el último día del rango: si se recortara, saldría 0.
    const custom = await ready({ desde: '2026-11-01', hasta: '2026-11-18' });
    expect(custom.period).toMatchObject({ from: '2026-11-01', to: '2026-11-18', days: 18, mature: true });
    expect(sum(custom.keywords?.rows, (r) => r.cost)).toBe(7);

    const month = await ready({ p: 'mes_pasado' });
    expect(month.period).toMatchObject({ key: 'mes_pasado', from: '2026-11-01', to: '2026-11-30', days: 30 });
    expect(sum(month.keywords?.rows, (r) => r.cost)).toBe(7);

    for (const p of [custom, month]) {
      expect(p.maturity).toMatchObject({ trimmed: false, excluded: null });
      expect(p.changes).toEqual([]);
    }
  });

  it('comparar=0 quita el periodo anterior y la cadena, no las cifras', async () => {
    const on = await ready({ p: '30' });
    const off = await ready({ p: '30', comparar: '0' });
    expect(on.why?.hasPrev).toBe(true);
    expect(off.maturity.requested.compare).toBe(false);
    expect(off.why).toMatchObject({ hasPrev: false, chain: null, headline: null });
    expect(off.period).toMatchObject({ from: '2026-11-19', to: '2026-12-18', q: { p: '30', comparar: '0' } });
    expect(sum(off.keywords?.rows, (r) => r.cost)).toBe(10);
  });

  it('comparar=0 sin periodo: no compara y los cambios conservan su ventana hasta ahora', async () => {
    const p = await ready({ comparar: '0' });
    expect(p.maturity.requested.compare).toBe(false);
    expect(p.maturity.effective).toMatchObject({ from: '2026-11-19', to: '2026-12-18', days: 30, compare: false });
    expect(p.why).toMatchObject({ hasPrev: false, chain: null });
    expect(sum(p.keywords?.rows, (r) => r.cost)).toBe(10);
    expect(p.changesPeriod).toBeNull();
    expect(p.changes).toMatchObject([{ resourceType: 'CAMPAIGN', operation: 'UPDATE', n: 2 }]);
  });
});
