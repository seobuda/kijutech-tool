// Google Ads · carga de la pantalla Hoy (deuda «carga de Hoy sin medir», 4 dic; arreglada el 10 dic 2026).
// Hoy pide en la misma petición la bandeja (`todayView`), la salud de la cartera (`portfolioView`) y las cifras de 7 días
// (`carteraPeriod`). Antes cada una leía por su cuenta ajustes, cobertura, cuentas, hallazgos y pasadas de las reglas;
// ahora `hoyScreenData` las lee una vez. Esta prueba, con la base de datos real y una cuenta simulada propia:
//  - cuenta las consultas a PostgreSQL de las dos formas (espía sobre `client.unsafe`, por donde pasa toda consulta de
//    Drizzle) y exige que la compartida haga menos;
//  - exige que lo que se pinta sea IDÉNTICO (mismo `now`);
//  - con una cuenta en la zona de Santo Domingo y de madrugada en Madrid, sus cifras de 7 días son las de su propio
//    periodo (deuda de la zona horaria, mismo día).
// Las cifras salen por consola («[hoy] …») para el documento de sesión. La cuenta de prueba se borra al terminar.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { client, db } from '@/lib/db/drizzle';
import { adsAccounts, adsDailyCampaign, tenants } from '@/lib/db/schema';

const SLUG = 'prueba-ads-hoy-carga';

async function counted<T>(fn: () => Promise<T>): Promise<{ v: T; queries: number; ms: number }> {
  const spy = vi.spyOn(client, 'unsafe');
  const t0 = performance.now();
  try {
    const v = await fn();
    return { v, queries: spy.mock.calls.length, ms: Math.round(performance.now() - t0) };
  } finally {
    spy.mockRestore();
  }
}

describe('Google Ads · Hoy: lecturas comunes compartidas y zona horaria de cada cuenta', () => {
  let tid = '';
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync } = await import('@/lib/ads/sync');
    const { evaluateAll } = await import('@/lib/ads/findings');
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads carga de Hoy', slug: SLUG }).returning();
    tid = t.id;
    await saveCredentials(tid, 'SIM', 'prueba');
    // Sin encender la descarga: el trabajador de la app local no recoge trabajos de esta cuenta mientras corre la prueba.
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 3, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    const s = await runFullSync(tid);
    expect(s.errors).toEqual([]);
    await evaluateAll(tid, { mode: 'todas' });
  }, 240_000);
  afterAll(cleanup);

  it('hoyScreenData pinta lo mismo que las tres lecturas por separado, con menos consultas', async () => {
    const { hoyScreenData, todayView, portfolioView } = await import('@/lib/ads/views');
    const { carteraPeriod, carteraPeriodOf } = await import('@/lib/ads/cartera-periodo');
    const now = new Date();
    // Calienta conexiones y planes de consulta (la primera pasada no se mide).
    await hoyScreenData(tid, now);
    const before = await counted(() => Promise.all([todayView(tid, now), portfolioView(tid, now), carteraPeriod(tid, carteraPeriodOf({ p: '7' }, now), undefined, now)]));
    const after = await counted(() => hoyScreenData(tid, now));
    console.log(`[hoy] consultas por carga: antes ${before.queries} (${before.ms} ms), ahora ${after.queries} (${after.ms} ms)`);
    const [full, portfolio, week] = before.v;
    // El uso de la API de hoy (operaciones por tipo, errores) es un contador en vivo: la app en marcha lo sube con su sonda
    // de fondo entre las dos lecturas, así que fallaba 1 de cada 3 veces. Se compara todo lo demás.
    const live = <T extends { coverage: object }>(v: T) => ({ ...v, coverage: { ...v.coverage, usage: '(uso en vivo)' } });
    expect(live(after.v.full)).toEqual(live(full));
    expect(after.v.portfolio && live(after.v.portfolio)).toEqual(portfolio && live(portfolio));
    expect(after.v.week).toEqual(week);
    expect(after.v.full.accounts.length).toBeGreaterThan(0);
    expect(after.queries).toBeLessThan(before.queries);
  }, 120_000);

  it('Cartera y Revisión: hasta el día 9 no hay proyección ni ritmo; el gasto del mes sí se ve', async () => {
    const { portfolioView } = await import('@/lib/ads/views');
    const mes = new Date().toISOString().slice(0, 8);
    const [dia9, dia10] = await Promise.all(['09', '10'].map((d) => portfolioView(tid, new Date(`${mes}${d}T12:00:00Z`))));
    expect(dia9.rows.length).toBeGreaterThan(0);
    for (const r of dia9.rows) expect(r, r.name).toMatchObject({ paceEarly: true, projection: null, paceRatio: null });
    for (const r of dia10.rows) {
      expect(r.paceEarly, r.name).toBe(false);
      expect(r.projection, r.name).toEqual(expect.any(Number));
      if (r.reference) expect(r.paceRatio, r.name).toEqual(expect.any(Number));
    }
    expect(dia10.rows.some((r) => r.reference), 'alguna cuenta con presupuesto, o no se prueba el ritmo').toBe(true);
  }, 120_000);

  it('una cuenta de Santo Domingo, de madrugada en Madrid: sus 7 días maduros son los de su propio «hoy», sin días que falten', async () => {
    const { hoyScreenData } = await import('@/lib/ads/views');
    const { zonedParts, addDays } = await import('@/lib/ads/rules');
    const real = new Date();
    const madridToday = zonedParts(real, 'Europe/Madrid').date;
    // Las 03:00 de hoy en Madrid (horario de invierno, UTC+1) = las 22:00 de ayer en Santo Domingo (UTC−4).
    const now = new Date(`${madridToday}T02:00:00Z`);
    const sdToday = zonedParts(now, 'America/Santo_Domingo').date;
    expect(sdToday).toBe(addDays(madridToday, -1));
    const accs = (await db.select().from(adsAccounts).where(eq(adsAccounts.tenantId, tid))).filter((a) => a.tracked);
    const sd = accs[0];
    await db.update(adsAccounts).set({ timeZone: 'America/Santo_Domingo' }).where(eq(adsAccounts.id, sd.id));
    try {
      const { week } = await hoyScreenData(tid, now);
      expect(week).not.toBeNull();
      // Su periodo: 7 días maduros, sin SU hoy ni los 2 últimos días cerrados (de hoy − 9 a hoy − 3), y los 7 anteriores.
      // Las fechas se calculan aquí a mano, sin el helper del producto.
      const maduros = (today: string) => ({ from: addDays(today, -9), to: addDays(today, -3), prevFrom: addDays(today, -16), prevTo: addDays(today, -10) });
      const { from, to } = maduros(sdToday);
      const [sum] = await db
        .select({ cost: sql<string>`coalesce(sum(${adsDailyCampaign.cost}), 0)` })
        .from(adsDailyCampaign)
        .where(and(eq(adsDailyCampaign.tenantId, tid), eq(adsDailyCampaign.accountId, sd.id), gte(adsDailyCampaign.day, from), lte(adsDailyCampaign.day, to)));
      const p = week!.periods[sd.id];
      expect(p.status).toBe('ready');
      expect(p.maturity?.effective).toMatchObject({ ...maduros(sdToday), days: 7 });
      expect(p.gapCur, 'sus 7 días maduros están completos: no falta ninguno').toBe(0);
      expect(p.gapPrev, 'los 7 anteriores también').toBe(0);
      expect(p.cur!.cost).toBeCloseTo(Number(sum.cost), 1);
      // Las demás cuentas (Madrid) usan el «hoy» de Madrid: su periodo va un día por delante y ya no hay rango común.
      expect(week!.range).toBeNull();
      const { carteraPeriod, carteraPeriodOf } = await import('@/lib/ads/cartera-periodo');
      const plain = await carteraPeriod(tid, carteraPeriodOf({ p: '7' }, now), accs.filter((a) => a.id !== sd.id).map((a) => ({ id: a.id, currency: a.currency })), now);
      for (const a of accs.filter((x) => x.id !== sd.id)) {
        expect(week!.periods[a.id], a.name ?? a.id).toEqual(plain.periods[a.id]);
        expect(week!.periods[a.id].maturity?.effective, a.name ?? a.id).toMatchObject({ ...maduros(madridToday), days: 7 });
      }
    } finally {
      await db.update(adsAccounts).set({ timeZone: sd.timeZone }).where(eq(adsAccounts.id, sd.id));
    }
  }, 120_000);
});
