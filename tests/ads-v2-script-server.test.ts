import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

/**
 * Integración del guion y de la reunión mensual contra una base aislada; datos ficticios, sin red.
 * Ejecutar solo con ADS17_ISOLATED_DB=1 y POSTGRES_URL hacia kiju_f1_test_*.
 *
 * El margen incluye un control positivo de campaña limitada. La conservación del texto de incidencias también se
 * comprueba en ads-v2-meeting-coverage.test.ts.
 */
const CAMPAIGN = 'Campaña ficticia guion';
const DEC_1 = '2026-12-01';

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

describe.skipIf(process.env.ADS17_ISOLATED_DB !== '1')('Guion con cifras maduras en servidor (base aislada)', () => {
  let db: typeof import('@/lib/db/drizzle')['db'];
  let schema: typeof import('@/lib/db/schema');
  let views: typeof import('@/lib/ads/views');
  let revisionViews: typeof import('@/lib/ads/revision-views');
  const createdTenants: string[] = [];
  const fetchMock = vi.fn(async () => {
    throw new Error('Red no permitida en esta prueba.');
  });

  type Seeded = { tenantId: string; accountId: string };

  /** Tenant, cuenta y campaña propios. Todos los días tienen métricas; los de `holes` quedan sin cobertura. */
  async function seed(o: { from: string; to: string; holes?: string[]; timeZone?: string }): Promise<Seeded> {
    const tenantId = randomUUID();
    await db.insert(schema.tenants).values({ id: tenantId, name: `Prueba guion ${tenantId.slice(0, 8)}`, slug: `test-script-${tenantId}` });
    createdTenants.push(tenantId);
    const [acc] = await db
      .insert(schema.adsAccounts)
      .values({
        tenantId,
        customerId: `90000003${String(createdTenants.length).padStart(2, '0')}`,
        name: 'Cuenta ficticia guion',
        currency: 'EUR',
        timeZone: o.timeZone ?? 'Europe/Madrid',
        simulated: false,
        tracked: true,
        clientId: null
      })
      .returning();
    const campaignId = randomUUID();
    await db.insert(schema.adsCampaigns).values({
      id: campaignId,
      tenantId,
      accountId: acc.id,
      nativeId: '910000003',
      name: CAMPAIGN,
      channelType: 'SEARCH',
      status: 'ENABLED'
    });
    const days = daysBetween(o.from, o.to);
    await db
      .insert(schema.adsDailyCampaign)
      .values(days.map((day) => ({ tenantId, accountId: acc.id, campaignId, day, impressions: 100, clicks: 10, cost: '10', conversions: '1', conversionsValue: '0' })));
    await db
      .insert(schema.adsDailyCoverage)
      .values(
        days
          .filter((day) => !o.holes?.includes(day))
          .map((day) => ({ tenantId, accountId: acc.id, day, complete: true, syncedAt: new Date(`${o.to}T23:00:00Z`) }))
      );
    return { tenantId, accountId: acc.id };
  }

  async function setDays(s: Seeded, days: string[], cost: string, conversions: string) {
    const t = schema.adsDailyCampaign;
    await db
      .update(t)
      .set({ cost, conversions })
      .where(and(eq(t.tenantId, s.tenantId), eq(t.accountId, s.accountId), inArray(t.day, days)));
  }

  async function scriptAt(s: Seeded, iso: string) {
    const now = new Date(iso);
    const detail = await views.accountDetail(s.tenantId, s.accountId, now);
    if (!detail) throw new Error('Falta el detalle de la cuenta ficticia.');
    const script = await revisionViews.scriptView(s.tenantId, s.accountId, detail, now);
    if (!script) throw new Error('Falta el guion de la cuenta ficticia.');
    return script;
  }

  async function novemberAt(s: Seeded) {
    const view = await revisionViews.monthView(s.tenantId, s.accountId, '2026-11-01', new Date('2026-12-20T10:00:00Z'));
    if (!view) throw new Error('Falta el mes de la cuenta ficticia.');
    return view;
  }

  beforeAll(async () => {
    const url = process.env.POSTGRES_URL;
    if (!url || !/^\/kiju_f1_test_[a-z0-9_]+$/.test(new URL(url).pathname)) {
      throw new Error('POSTGRES_URL no apunta a una base aislada kiju_f1_test_*.');
    }
    // La base solo se importa después de comprobar que es la aislada.
    ({ db } = await import('@/lib/db/drizzle'));
    schema = await import('@/lib/db/schema');
    views = await import('@/lib/ads/views');
    revisionViews = await import('@/lib/ads/revision-views');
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
    // Solo los tenants creados aquí; sus cuentas y métricas caen en cascada.
    if (createdTenants.length) await db.delete(schema.tenants).where(inArray(schema.tenants.id, createdTenants));
  });

  it.each(['01', '02', '03'])('el día %s del mes aún no hay días maduros', async (day) => {
    const s = await seed({ from: '2026-11-01', to: `2026-12-${day}` });
    const script = await scriptAt(s, `2026-12-${day}T10:00:00Z`);
    expect(script.monthConv).toBeNull();
    expect(script.monthPeriod).toBeNull();
  });

  it('el día 4 cuenta un solo día maduro y no suma los días recientes', async () => {
    const s = await seed({ from: '2026-11-01', to: '2026-12-04' });
    await setDays(s, [DEC_1], '10', '2');
    await setDays(s, ['2026-12-02', '2026-12-03', '2026-12-04'], '10', '999');
    const script = await scriptAt(s, '2026-12-04T10:00:00Z');
    expect(script.monthConv).toBe(2);
    expect(script.monthPeriod).toEqual({ from: DEC_1, to: DEC_1 });
  });

  it('un hueco interior deja la cifra pendiente y conserva las fechas', async () => {
    const s = await seed({ from: '2026-11-01', to: '2026-12-10', holes: ['2026-12-04'] });
    const script = await scriptAt(s, '2026-12-10T10:00:00Z');
    expect(script.monthConv).toBeNull();
    expect(script.monthPeriod).toEqual({ from: DEC_1, to: '2026-12-07' });
  });

  it('un cero con cobertura completa es cero, no pendiente', async () => {
    const s = await seed({ from: '2026-11-01', to: '2026-12-10' });
    await setDays(s, daysBetween(DEC_1, '2026-12-07'), '10', '0');
    const script = await scriptAt(s, '2026-12-10T10:00:00Z');
    expect(script.monthConv).toBe(0);
    expect(script.monthPeriod).toEqual({ from: DEC_1, to: '2026-12-07' });
  });

  it('usa el mes local de cada cuenta en el mismo instante', async () => {
    const instant = '2026-11-30T20:00:00Z'; // Tokio: 1 dic. Los Ángeles: 30 nov.
    const range = { from: '2026-10-01', to: '2026-11-30' };
    const tokyo = await scriptAt(await seed({ ...range, timeZone: 'Asia/Tokyo' }), instant);
    const la = await scriptAt(await seed({ ...range, timeZone: 'America/Los_Angeles' }), instant);
    expect(tokyo.monthConv).toBeNull();
    expect(tokyo.monthPeriod).toBeNull();
    expect(la.monthConv).toBe(27);
    expect(la.monthPeriod).toEqual({ from: '2026-11-01', to: '2026-11-27' });
  });

  it.each([
    ['30 días', '2026-11-25'],
    ['7 días (y por tanto 30)', '2026-12-14']
  ])('no propone margen si falta cobertura en %s', async (_label, hole) => {
    const s = await seed({ from: '2026-11-01', to: '2026-12-20', holes: [hole] });
    const before = await scriptAt(s, '2026-12-20T10:00:00Z');
    expect(before.margin.blocked).toContain('Faltan días');
    expect(before.margin.items).toEqual([]);
    expect(JSON.stringify(before.margin)).not.toContain(CAMPAIGN);
    // Bloqueado: las cifras parciales de la ventana no influyen en el resultado.
    await setDays(s, daysBetween('2026-11-18', '2026-12-17'), '1', '50');
    const after = await scriptAt(s, '2026-12-20T10:00:00Z');
    expect(after.margin).toEqual(before.margin);
  });

  it('con cobertura completa conserva una oportunidad real de margen', async () => {
    const s = await seed({ from: '2026-10-01', to: '2026-12-20' });
    const [campaign] = await db.select().from(schema.adsCampaigns).where(and(eq(schema.adsCampaigns.tenantId, s.tenantId), eq(schema.adsCampaigns.accountId, s.accountId)));
    await db.insert(schema.adsCampaignStatusDaily).values({ tenantId: s.tenantId, accountId: s.accountId, campaignId: campaign.id, day: '2026-12-20', status: 'ENABLED', primaryStatus: 'LIMITED', primaryStatusReasons: ['BUDGET_CONSTRAINED'] });
    const script = await scriptAt(s, '2026-12-20T10:00:00Z');
    expect(script.margin.blocked).toBeNull();
    expect(script.margin.items).toEqual([expect.objectContaining({ name: CAMPAIGN })]);
  });

  it('la ficha mensual no publica sumas si falta un día del intervalo', async () => {
    const s = await seed({ from: '2026-10-01', to: '2026-12-20', holes: ['2026-11-15'] });
    const line = (await novemberAt(s)).meeting.split('\n').find((value) => value.startsWith('Este mes:'));
    expect(line).toContain('cifras pendientes, cobertura incompleta');
    expect(line).toContain('2026-11-01 al 2026-11-30');
    expect(line).not.toMatch(/€|CPL|leads|proyección/);
    await setDays(s, daysBetween('2026-11-01', '2026-11-30'), '33', '7');
    expect((await novemberAt(s)).meeting.split('\n').find((value) => value.startsWith('Este mes:'))).toBe(line);
  });

  it('la ficha mensual sí publica un cero con todos los días cubiertos', async () => {
    const s = await seed({ from: '2026-10-01', to: '2026-12-20' });
    await setDays(s, daysBetween('2026-11-01', '2026-11-30'), '0', '0');
    const line = (await novemberAt(s)).meeting.split('\n').find((value) => value.startsWith('Este mes:'));
    expect(line).toContain('datos del 2026-11-01 al 2026-11-30');
    expect(line).toContain('0 leads');
    expect(line).toContain('0');
    expect(line).not.toContain('pendientes');
  });

  it.each([
    ['actual', '2026-12-01'],
    ['anterior', '2026-11-01']
  ])('la reunión no compara si hay un hueco en el periodo %s', async (_label, hole) => {
    const range = { from: '2026-10-01', to: '2026-12-20' };
    const previous = daysBetween('2026-10-19', '2026-11-17');
    const full = await seed(range);
    const partial = await seed({ ...range, holes: [hole] });
    const fullBefore = await novemberAt(full);
    const partialBefore = await novemberAt(partial);
    await setDays(full, previous, '40', '7');
    await setDays(partial, previous, '40', '7');
    // Control: con todo cubierto, el mes anterior sí influye en el texto.
    const diagnosisOf = (text: string) => text.split('SI PREGUNTA')[1];
    expect(diagnosisOf((await novemberAt(full)).meeting)).not.toBe(diagnosisOf(fullBefore.meeting));
    // Con un hueco interior no influye, aunque los extremos estén completos.
    expect(diagnosisOf((await novemberAt(partial)).meeting)).toBe(diagnosisOf(partialBefore.meeting));
    expect(diagnosisOf(partialBefore.meeting)).toContain('Pendiente: faltan datos');
    expect(Object.keys(partialBefore).sort()).toEqual(Object.keys(fullBefore).sort());
  });
});
