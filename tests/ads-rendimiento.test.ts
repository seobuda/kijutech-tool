// Rediseño Ads · E7 (2 dic 2026; docs/ads/REDISENO-ADS.md §5 y §9): la mesa de trabajo «Rendimiento».
//  - Puro: los ratios se recalculan de las sumas (nunca se suman), sin denominador no hay ratio, palabras de Google en
//    español, nivel y periodo de la URL.
//  - Base de datos (cuenta simulada propia que se borra al terminar): antes de la descarga de detalle, «sin descargar»; después,
//    los cuatro niveles con nombres, totales que cuadran y las cuotas de 30 días; el nivel de calidad en las palabras.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { tenants } from '@/lib/db/schema';
import { addPerf, derivePerf, labelOf, MATCH_LABEL, parsePerfQuery, perfHref, shareNum, STRENGTH_LABEL, ZERO_PERF } from '@/lib/ads/perf-rules';
import { addDays, zonedParts } from '@/lib/ads/rules';

describe('Ads E7 · reglas de la mesa de trabajo', () => {
  it('los ratios se recalculan de las sumas: dos filas con CTR 10 % y 1 % no dan 5,5 %', () => {
    const a = { impressions: 100, clicks: 10, cost: 10, conversions: 1, value: 0 };
    const b = { impressions: 900, clicks: 9, cost: 9, conversions: 0, value: 0 };
    const t = derivePerf(addPerf(addPerf(ZERO_PERF, a), b));
    expect(t.ctr).toBeCloseTo(19 / 1000);
    expect(t.cpl).toBe(19);
    expect(t.convRate).toBeCloseTo(1 / 19);
  });
  it('sin denominador no hay ratio (null = «—»): con gasto y sin conversiones el CPL no es 0', () => {
    expect(derivePerf({ impressions: 0, clicks: 0, cost: 0, conversions: 0, value: 0 })).toMatchObject({ ctr: null, cpc: null, cpl: null, convRate: null });
    expect(derivePerf({ impressions: 50, clicks: 5, cost: 20, conversions: 0, value: 0 }).cpl).toBeNull();
  });
  it('palabras de Google en español; lo desconocido tal cual y «UNSPECIFIED» como sin dato', () => {
    expect(labelOf(MATCH_LABEL, 'PHRASE')).toBe('Frase');
    expect(labelOf(STRENGTH_LABEL, 'POOR')).toBe('Baja');
    expect(labelOf(STRENGTH_LABEL, 'UNSPECIFIED')).toBeNull();
    expect(labelOf(MATCH_LABEL, 'NUEVA')).toBe('NUEVA');
    expect(labelOf(MATCH_LABEL, null)).toBeNull();
  });
  it('cuota guardada: fracción o «sin dato»; el centinela de Google se conserva', () => {
    expect(shareNum('0.0999')).toBe(0.0999);
    expect(shareNum(null)).toBeNull();
    expect(shareNum('1.5')).toBeNull();
  });
  it('nivel y periodo de la URL con sus valores por defecto; enlace sin parámetros por defecto', () => {
    expect(parsePerfQuery({})).toEqual({ level: 'campanas', days: 30 });
    expect(parsePerfQuery({ nivel: 'palabras', p: '7' })).toEqual({ level: 'palabras', days: 7 });
    expect(parsePerfQuery({ nivel: 'x', p: '45' })).toEqual({ level: 'campanas', days: 30 });
    expect(perfHref('a', 'campanas', 30)).toBe('/dashboard/ads/cuentas/a/rendimiento');
    expect(perfHref('a', 'anuncios', 90)).toBe('/dashboard/ads/cuentas/a/rendimiento?nivel=anuncios&p=90');
  });
});

describe('Ads E7 · la mesa de trabajo con la cuenta simulada (base de datos real)', () => {
  const SLUG = 'ads-test-e7-rendimiento';
  let tid = '';
  const cleanup = async () => {
    const [t] = await db.select().from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(tenants).where(eq(tenants.id, t.id));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads E7 rendimiento', slug: SLUG }).returning();
    tid = t.id;
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    await saveCredentials(tid, 'SIM', 'prueba');
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 3 }, 'prueba');
    const store = await import('@/lib/ads/store');
    await store.upsertAccount(tid, { customerId: '9990000002', name: 'SIM · Fontanería', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: true });
  });
  afterAll(cleanup);

  it('antes de la descarga de detalle, «sin descargar»; después, los cuatro niveles con nombres y totales', async () => {
    const store = await import('@/lib/ads/store');
    const { syncStructure, syncMetrics } = await import('@/lib/ads/sync');
    const { perfView } = await import('@/lib/ads/perf-views');
    const acc = (await store.listAccounts(tid))[0];
    const morning = new Date(`${zonedParts(new Date(), 'Europe/Madrid').date}T06:00:00Z`); // 7:00 de Madrid
    await syncStructure(tid, acc.id, { now: morning });
    await syncMetrics(tid, acc.id, { now: morning });
    expect((await perfView(tid, acc.id, { level: 'palabras', days: 30 }, morning))?.state).toBe('sin_descargar');
    const camps = (await perfView(tid, acc.id, { level: 'campanas', days: 30 }, morning))!;
    expect(camps.state).toBe('ok');
    expect(camps.rows.length).toBeGreaterThan(0);
    expect(camps.rows[0]).toHaveProperty('href');

    const noon = new Date(`${zonedParts(new Date(), 'Europe/Madrid').date}T12:30:00Z`);
    await syncMetrics(tid, acc.id, { now: noon });
    const groups = (await perfView(tid, acc.id, { level: 'grupos', days: 30 }, noon))!;
    expect(groups.state).toBe('ok');
    expect(groups.rows.every((r) => typeof r.name === 'string' && String(r.name).startsWith('Grupo'))).toBe(true);
    const sum = groups.rows.reduce((s, r) => s + Number(r.cost), 0);
    expect(Math.abs(sum - Number(groups.totals!.cost))).toBeLessThan(0.05);
    expect(groups.shareDay).toBe(zonedParts(noon, 'Europe/Madrid').date);
    // La primera descarga trae 32 días (desde hoy − 32), justo donde empiezan los 30 días maduros: el periodo está cubierto
    // entero y la vista no tiene nada que avisar.
    const localToday = zonedParts(noon, 'Europe/Madrid').date;
    expect(groups.coverageFrom).toBeNull();
    expect(groups.from).toBe(addDays(localToday, -32));
    // Revisor E7: con 90 días, avisa desde cuándo hay datos (no suma en silencio solo los descargados).
    const g90 = (await perfView(tid, acc.id, { level: 'grupos', days: 90 }, noon))!;
    expect(g90.coverageFrom).not.toBeNull();

    const kws = (await perfView(tid, acc.id, { level: 'palabras', days: 30 }, noon))!;
    expect(kws.rows.map((r) => r.name)).toEqual(expect.arrayContaining(['fontanero urgente', 'desatascos']));
    expect(kws.rows.find((r) => r.name === 'fontanero urgente')).toMatchObject({ match: 'Frase' });
    expect(kws.rows.some((r) => r.is === 0.0999)).toBe(true); // «menos del 10 %» llega tal cual; la tabla lo traduce
    expect(String(kws.rows[0].sub)).toContain(' › ');

    // Panel de la cuenta (4 dic): su consulta agregada propia da las mismas cifras que esta tabla, palabra a palabra, y solo
    // pone nombre a las que enseña (las 5 de más gasto). Lo mismo con el reparto por dispositivo y red.
    const { resumenPanel } = await import('@/lib/ads/resumen-panel');
    const { topKeywords } = await import('@/lib/ads/resumen-panel-rules');
    const panel = await resumenPanel(tid, acc.id, noon);
    expect(panel.keywords).toMatchObject({ state: 'ok', from: kws.from, to: kws.to, coverageFrom: kws.coverageFrom, lastDay: kws.lastDay });
    const byId = new Map(kws.rows.map((r) => [r.id, r]));
    expect(panel.keywords!.rows.length).toBe(kws.rows.length);
    for (const k of panel.keywords!.rows) {
      expect(Math.abs(k.cost - Number(byId.get(k.id)?.cost)), k.id).toBeLessThan(0.005);
      expect(Math.abs(k.conversions - Number(byId.get(k.id)?.conversions)), k.id).toBeLessThan(0.005);
      expect(k.clicks, k.id).toBe(Number(byId.get(k.id)?.clicks));
    }
    const top = topKeywords(panel.keywords!.rows);
    expect(top.items.length).toBeGreaterThan(0);
    for (const k of top.items) expect(k.name, k.id).toBe(byId.get(k.id)?.name);
    expect(panel.keywords!.rows.filter((k) => k.name !== '').length).toBe(top.items.length);
    const segs = (await perfView(tid, acc.id, { level: 'dispositivos', days: 30 }, noon))!;
    expect(panel.segments?.state).toBe(segs.state === 'ok' ? 'ok' : 'sin_descargar');
    expect(Math.abs((panel.segments?.rows ?? []).reduce((s, r) => s + r.cost, 0) - Number(segs.totals?.cost ?? 0))).toBeLessThan(0.05);
    expect((panel.segments?.rows ?? []).reduce((s, r) => s + r.impressions, 0)).toBe(Number(segs.totals?.impressions ?? 0));

    const ads = (await perfView(tid, acc.id, { level: 'anuncios', days: 30 }, noon))!;
    expect(ads.rows.length).toBeGreaterThan(0);
    expect(ads.rows[0]).toMatchObject({ adType: 'Adaptable de búsqueda' });
    expect(['Baja', 'Buena']).toContain(ads.rows[0].strength);
  }, 120_000);

  it('si la primera descarga queda a medias, los niveles que bajaron bien dicen cuál falló', async () => {
    const { perfView } = await import('@/lib/ads/perf-views');
    const { TablaNivel } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/campanas/niveles');
    const store = await import('@/lib/ads/store');
    const { account } = await store.upsertAccount(tid, { customerId: '9990000003', name: 'SIM · A medias', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: true });
    const id = account.id;
    await store.markSyncOk(tid, id, 'metricas', { cursor: { detail: { since: null, lastOk: { grupo: '2026-12-23' }, errors: { palabra: 'cupo agotado' } } } });
    const ver = async (level: 'grupos' | 'palabras' | 'anuncios') => (await perfView(tid, id, { level, days: 30 }))!;
    const texto = async (level: 'grupos' | 'palabras') => renderToStaticMarkup((await TablaNivel({ v: await ver(level), level, tipo: null, cuenta: { id, name: 'A medias', simulated: true }, revisar: undefined }))!);
    expect(await ver('grupos')).toMatchObject({ state: 'sin_descargar', levelError: null, blockedBy: [{ level: 'palabras', error: 'cupo agotado' }] });
    expect(await texto('grupos')).toContain('La primera descarga quedó a medias: falló la de palabras clave. Se reintenta solo.');
    const palabras = await ver('palabras');
    expect(palabras.levelError).toBe('cupo agotado');
    expect(palabras.blockedBy).toBeUndefined();
    expect(await texto('palabras')).toContain('La última descarga falló.');
    // Sin haber bajado nunca ni error propio, no se inventa un motivo.
    expect(await ver('anuncios')).toMatchObject({ state: 'sin_descargar', levelError: null });
    expect((await ver('anuncios')).blockedBy).toBeUndefined();
  }, 60_000);

  it('otra cuenta (otro tenant) no se ve', async () => {
    const { perfView } = await import('@/lib/ads/perf-views');
    const store = await import('@/lib/ads/store');
    const acc = (await store.listAccounts(tid))[0];
    expect(await perfView('00000000-0000-4000-8000-000000000000', acc.id, { level: 'campanas', days: 30 })).toBeNull();
  });
});

describe('Ads · bloque 3: Rendimiento suma términos y dispositivos', () => {
  it('seis niveles, con su etiqueta y su enlace', async () => {
    const { PERF_LEVELS, PERF_LEVEL_LABEL, parsePerfQuery, perfHref } = await import('@/lib/ads/perf-rules');
    expect(PERF_LEVELS).toEqual(['campanas', 'grupos', 'palabras', 'anuncios', 'terminos', 'dispositivos']);
    expect(PERF_LEVEL_LABEL.terminos).toBe('Términos de búsqueda');
    expect(parsePerfQuery({ nivel: 'dispositivos' }).level).toBe('dispositivos');
    expect(perfHref('a', 'terminos', 30)).toBe('/dashboard/ads/cuentas/a/rendimiento?nivel=terminos');
  });
});
