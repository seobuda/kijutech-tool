import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

/**
 * Integración de weekData contra una base aislada; nunca toca cuentas reales ni la red.
 * Ejecutar solo con ADS17_ISOLATED_DB=1 y POSTGRES_URL hacia kiju_f1_test_*.
 *
 * Contrato: un tramo sin cobertura completa devuelve null, nunca una suma parcial ni un 0.
 * Los casos de hueco fallan mientras weekData sume sin consultar la cobertura.
 */
// Lunes 21 a la 01:30 en Madrid; todavía domingo 20 en Los Ángeles.
const NOW = new Date('2026-12-21T00:30:00Z');
// Ochenta días para cubrir también la comparación 30/30 del riesgo de baja.
const DAYS = Array.from({ length: 80 }, (_, i) => new Date(Date.UTC(2026, 9, 2 + i)).toISOString().slice(0, 10));

const MADRID = {
  timeZone: 'Europe/Madrid',
  statsPeriod: { from: '2026-12-14', to: '2026-12-18', prevFrom: '2026-12-07', prevTo: '2026-12-11' },
  cost: 50,
  conversions: 15,
  prevConversions: 10
};
const LOS_ANGELES = {
  timeZone: 'America/Los_Angeles',
  statsPeriod: { from: '2026-12-14', to: '2026-12-17', prevFrom: '2026-12-07', prevTo: '2026-12-10' },
  cost: 40,
  conversions: 12,
  prevConversions: 8
};
type Zone = typeof MADRID;

interface SeedOptions {
  /** Días sin fila de cobertura. */
  uncovered?: string[];
  /** Días con fila de cobertura incompleta. */
  incomplete?: string[];
  /** Días sin filas de campaña: con cobertura completa equivalen a cero real. */
  withoutActivity?: string[];
}

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('Semana en servidor (base aislada)', () => {
  let db: typeof import('@/lib/db/drizzle')['db'];
  let schema: typeof import('@/lib/db/schema');
  let revision: typeof import('@/lib/ads/revision');
  const createdTenants: string[] = [];
  const fetchMock = vi.fn(async () => {
    throw new Error('Red no permitida en esta prueba.');
  });

  /** 10 € y 3 conversiones por día actual, 2 por día previo; cualquier otro día lleva un centinela. */
  function metricsFor(day: string, { statsPeriod: p }: Zone) {
    if (day >= p.from && day <= p.to) return { cost: '10', conversions: '3' };
    if (day >= p.prevFrom && day <= p.prevTo) return { cost: '10', conversions: '2' };
    return { cost: '999', conversions: '99' };
  }

  /** Cada caso crea su propio tenant, cuenta, campaña, métricas y cobertura. */
  async function seed(zone: Zone, options: SeedOptions = {}): Promise<{ tenantId: string; accountId: string }> {
    const { uncovered = [], incomplete = [], withoutActivity = [] } = options;
    const { tenants, adsAccounts, adsCampaigns, adsDailyCampaign, adsDailyCoverage } = schema;
    const tenantId = randomUUID();
    await db.insert(tenants).values({ id: tenantId, name: `Prueba semana ${tenantId.slice(0, 8)}`, slug: `test-week-${tenantId}` });
    createdTenants.push(tenantId);

    const [acc] = await db
      .insert(adsAccounts)
      .values({
        tenantId,
        customerId: `90000003${String(createdTenants.length).padStart(2, '0')}`,
        name: `Cuenta ficticia ${zone.timeZone}`,
        currency: 'EUR',
        timeZone: zone.timeZone,
        simulated: false,
        tracked: true,
        clientId: null
      })
      .returning();
    const campaignId = randomUUID();
    await db.insert(adsCampaigns).values({
      id: campaignId,
      tenantId,
      accountId: acc.id,
      nativeId: '910000002',
      name: 'Campaña ficticia',
      channelType: 'SEARCH',
      status: 'ENABLED'
    });
    await db.insert(adsDailyCampaign).values(
      DAYS.filter((day) => !withoutActivity.includes(day)).map((day) => ({
        tenantId,
        accountId: acc.id,
        campaignId,
        day,
        impressions: 100,
        clicks: 10,
        ...metricsFor(day, zone),
        conversionsValue: '0'
      }))
    );
    await db.insert(adsDailyCoverage).values(
      DAYS.filter((day) => !uncovered.includes(day)).map((day) => ({
        tenantId,
        accountId: acc.id,
        day,
        complete: !incomplete.includes(day),
        syncedAt: NOW
      }))
    );
    return { tenantId, accountId: acc.id };
  }

  /** Lee la semana y comprueba lo que nunca depende de la madurez ni de la cobertura. */
  async function readWeek({ tenantId, accountId }: { tenantId: string; accountId: string }) {
    const week = await revision.weekData(tenantId, NOW, false);
    // La parte operativa sigue con la semana natural completa.
    expect(week).toMatchObject({ from: '2026-12-14', to: '2026-12-20' });
    expect(week.accounts).toHaveLength(1);
    expect(week.accounts[0]).toMatchObject({
      accountId,
      changes: { agencia: 0, cliente: 0, google: 0 },
      openFindings: 0,
      urgent: 0,
      overduePendings: 0
    });
    expect(week.lines.join('\n')).not.toMatch(/\b(?:NaN|null|undefined)\b/);
    return week.accounts[0];
  }

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !/^\/kiju_f1_test_[a-z0-9_]+$/.test(new URL(url).pathname)) {
      throw new Error('POSTGRES_URL no apunta a una base aislada kiju_f1_test_*.');
    }
    // La base solo se importa después de comprobar que es la aislada.
    ({ db } = await import('@/lib/db/drizzle'));
    schema = await import('@/lib/db/schema');
    revision = await import('@/lib/ads/revision');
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
    // Cuentas, campañas, métricas y cobertura se borran en cascada con su tenant.
    if (createdTenants.length) await db.delete(schema.tenants).where(inArray(schema.tenants.id, createdTenants));
  });

  it.each([MADRID, LOS_ANGELES])('usa solo días maduros según la fecha local de $timeZone', async (zone) => {
    const account = await readWeek(await seed(zone));

    expect(account).toMatchObject({
      statsPeriod: zone.statsPeriod,
      cost: zone.cost,
      conversions: zone.conversions,
      prevConversions: zone.prevConversions
    });
  });

  it.each<[string, SeedOptions]>([
    ['sin fila de cobertura', { uncovered: ['2026-12-16'] }],
    ['con cobertura incompleta', { incomplete: ['2026-12-16'] }]
  ])('no da cifras actuales si hay un día %s y conserva las previas', async (_label, options) => {
    const account = await readWeek(await seed(MADRID, options));

    expect(account).toMatchObject({ statsPeriod: MADRID.statsPeriod, cost: null, conversions: null, prevConversions: 10 });
  });

  it.each<[string, SeedOptions]>([
    ['sin fila de cobertura', { uncovered: ['2026-12-09'] }],
    ['con cobertura incompleta', { incomplete: ['2026-12-09'] }]
  ])('no da la cifra previa si hay un día %s y conserva las actuales', async (_label, options) => {
    const account = await readWeek(await seed(MADRID, options));

    expect(account).toMatchObject({ statsPeriod: MADRID.statsPeriod, cost: 50, conversions: 15, prevConversions: null });
  });

  it('devuelve cero, no null, cuando hay cobertura completa sin actividad', async () => {
    const { from, to, prevFrom, prevTo } = MADRID.statsPeriod;
    const withoutActivity = DAYS.filter((day) => (day >= from && day <= to) || (day >= prevFrom && day <= prevTo));
    const account = await readWeek(await seed(MADRID, { withoutActivity }));

    expect(account).toMatchObject({ statsPeriod: MADRID.statsPeriod, cost: 0, conversions: 0, prevConversions: 0 });
  });

  it('ignora los huecos de los días inmaduros', async () => {
    const account = await readWeek(await seed(MADRID, { uncovered: ['2026-12-19', '2026-12-20'] }));

    expect(account).toMatchObject({ cost: 50, conversions: 15, prevConversions: 10 });
    expect(account.churnStatsPending).toBe(false);
  });

  it('propaga el riesgo pendiente si falta un día antiguo aunque las dos semanas estén completas', async () => {
    const fixture = await seed(MADRID, { uncovered: ['2026-11-01'] });
    const account = await readWeek(fixture);
    expect(account).toMatchObject({ cost: 50, conversions: 15, prevConversions: 10, churnStatsPending: true });
    const { weeklyAccountText } = await import('@/lib/ads/revision-rules');
    expect(weeklyAccountText({ ...account, conversions: 10, prevConversions: 10, openFindings: 0, urgent: 0, overduePendings: 0, changes: { agencia: 0, cliente: 0, google: 0 }, churn: 'verde' })).toContain('Riesgo de baja por completar');
  });

  it('el riesgo ignora conversiones inmaduras que invertirían la tendencia', async () => {
    const fixture = await seed(MADRID);
    const table = schema.adsDailyCampaign;
    const own = and(eq(table.tenantId, fixture.tenantId), eq(table.accountId, fixture.accountId));
    await db.update(table).set({ conversions: '1' }).where(own);
    await db.update(table).set({ conversions: '0' }).where(and(own, inArray(table.day, DAYS.filter(day => day >= '2026-11-19' && day <= '2026-12-18'))));
    await db.update(table).set({ conversions: '999' }).where(and(own, inArray(table.day, ['2026-12-19', '2026-12-20'])));
    const [acc] = await db.select().from(schema.adsAccounts).where(eq(schema.adsAccounts.id, fixture.accountId));
    const data = await revision.loadAccountData(fixture.tenantId, acc, NOW, 100);
    const risk = await revision.churnFor(fixture.tenantId, data, NOW);
    expect(risk.statsPending).toBe(false);
    expect(risk.signals.map(signal => signal.key)).toContain('leads_bajan');
  });

  it('un hueco el día 18 afecta a Madrid, pero no a Los Ángeles, donde aún no ha madurado', async () => {
    const options: SeedOptions = { uncovered: ['2026-12-18'] };
    const madrid = await readWeek(await seed(MADRID, options));
    const losAngeles = await readWeek(await seed(LOS_ANGELES, options));

    expect(madrid).toMatchObject({ cost: null, conversions: null, prevConversions: 10 });
    expect(losAngeles).toMatchObject({ cost: 40, conversions: 12, prevConversions: 8 });
  });
});
