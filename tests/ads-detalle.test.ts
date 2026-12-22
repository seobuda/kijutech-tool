// Rediseño Ads · E6 (2 dic 2026, migración 0099; docs/ads/REDISENO-ADS.md §9 «Datos nuevos»): rendimiento diario por grupo,
// palabra clave y anuncio, y la foto de 30 días de lo no sumable.
//  - Puro: traducción de las filas de Google (hechos, dimensión, cuotas con centinelas), cupo y sonda.
//  - Simulado: la suma de las piezas cuadra con la campaña.
//  - Base de datos (cuenta de prueba propia que se borra al terminar): dentro de las métricas, una vez al día, 6 operaciones
//    de tipo «detalle»; al volver a descargar se sustituye el tramo entero.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsApiUsage, adsDailyAd, adsDailyAdGroup, adsDailyCampaign, adsDailyKeyword, adsDetailEntity, adsDetailWindow, tenants } from '@/lib/db/schema';
import { DQX, parseDetailDaily, parseDetailWindow } from '@/lib/ads/detail-queries';
import { kindForQuery, KIND_CLASS, readByKind } from '@/lib/ads/quota';
import { probeEntries } from '@/lib/ads/compat';
import { simQuery } from '@/lib/ads/sim';
import { addDays, pacificDay, zonedParts } from '@/lib/ads/rules';

describe('Ads E6 · traducción de las filas de Google', () => {
  it('grupo: hechos y dimensión; una fila partida en dos se suma', () => {
    const row = { campaign: { id: '1' }, adGroup: { id: '11', name: 'Implantes', status: 'ENABLED' }, segments: { date: '2026-11-30' }, metrics: { impressions: '100', clicks: '10', costMicros: '12500000', conversions: 2, conversionsValue: 0 } };
    const { facts, entities } = parseDetailDaily('grupo', [row, row]);
    expect(facts).toEqual([{ level: 'grupo', day: '2026-11-30', campaignNativeId: '1', adGroupNativeId: '11', entityId: '', m: { impressions: 200, clicks: 20, cost: 25, conversions: 4, value: 0 } }]);
    expect(entities).toEqual([expect.objectContaining({ level: 'grupo', entityId: '', name: 'Implantes', status: 'ENABLED' })]);
  });
  it('palabra: el id de criterio solo es único dentro de su grupo (misma palabra en dos grupos = dos piezas)', () => {
    const kw = (g: string) => ({ campaign: { id: '1' }, adGroup: { id: g }, adGroupCriterion: { criterionId: '700', status: 'ENABLED', keyword: { text: 'implantes', matchType: 'PHRASE' } }, segments: { date: '2026-11-30' }, metrics: { impressions: '5', clicks: '1', costMicros: '1000000', conversions: 0 } });
    const { facts, entities } = parseDetailDaily('palabra', [kw('11'), kw('12')]);
    expect(facts.map((f) => `${f.adGroupNativeId}|${f.entityId}`)).toEqual(['11|700', '12|700']);
    expect(entities.map((e) => e.matchType)).toEqual(['PHRASE', 'PHRASE']);
  });
  it('anuncio: tipo, eficacia, URL final y el primer título para reconocerlo; sin id o sin fecha, fuera', () => {
    const ad = { campaign: { id: '1' }, adGroup: { id: '11' }, adGroupAd: { status: 'ENABLED', adStrength: 'GOOD', ad: { id: '99', type: 'RESPONSIVE_SEARCH_AD', finalUrls: ['https://x.example/'], responsiveSearchAd: { headlines: [{ text: 'Implantes en Bilbao' }] } } }, segments: { date: '2026-11-30' }, metrics: { impressions: '5' } };
    const { facts, entities } = parseDetailDaily('anuncio', [ad, { ...ad, adGroupAd: { ad: {} } }, { ...ad, segments: {} }]);
    expect(facts).toHaveLength(1);
    expect(entities[0]).toMatchObject({ entityId: '99', name: 'Implantes en Bilbao', adType: 'RESPONSIVE_SEARCH_AD', adStrength: 'GOOD', finalUrl: 'https://x.example/' });
  });
  it('ventana: cuotas como fracciones, los centinelas tal cual y lo que está fuera de 0-1 es «sin dato»', () => {
    const rows = parseDetailWindow('palabra', [{ campaign: { id: '1' }, adGroup: { id: '11' }, adGroupCriterion: { criterionId: '700' }, metrics: { impressions: '50', clicks: '4', searchImpressionShare: 0.0999, searchTopImpressionShare: 0.6, searchAbsoluteTopImpressionShare: 2, searchRankLostImpressionShare: 0.9001 } }]);
    expect(rows).toEqual([{ level: 'palabra', adGroupNativeId: '11', entityId: '700', impressions: 50, clicks: 4, is: 0.0999, top: 0.6, absTop: null, rankLost: 0.9001 }]);
  });
  it('las consultas piden solo filas con impresiones, van en el cupo «detalle» (diaria) y en la sonda', () => {
    for (const q of [DQX.adGroupDaily('2026-11-01', '2026-11-30'), DQX.keywordDaily('2026-11-01', '2026-11-30'), DQX.adDaily('2026-11-01', '2026-11-30')]) {
      expect(q.gaql).toMatch(/metrics\.impressions > 0/);
      expect(kindForQuery(q.key)).toBe('detalle');
    }
    expect(DQX.adGroupWindow('2026-11-01', '2026-11-30', 30).gaql).not.toMatch(/segments\.date,|SELECT[^F]*segments\.date/);
    expect(KIND_CLASS.detalle).toBe('diaria');
    const keys = probeEntries('1', new Date('2026-12-01T12:00:00Z')).map((e) => e.key);
    for (const k of ['detail_ad_group_daily', 'detail_keyword_daily', 'detail_ad_daily', 'detail_ad_group_window', 'detail_keyword_window']) expect(keys).toContain(k);
  });
  it('fecha que no es AAAA-MM-DD: la consulta no se construye', () => {
    expect(() => DQX.adGroupDaily("2026-11-01' OR 1=1", '2026-11-30')).toThrow(/Fecha no válida/);
  });
});

describe('Ads E6 · tramo de cada nivel (revisor: rellena los huecos)', () => {
  it('sin éxito previo, 32 días; al día, los 4 últimos; tras fallar 10 días, desde 3 antes del último bueno; nunca más de 32', async () => {
    const { detailRange } = await import('@/lib/ads/sync');
    expect(detailRange('2026-12-02', null)).toEqual({ from: '2026-10-31', to: '2026-12-01' });
    expect(detailRange('2026-12-02', '2026-12-01')).toEqual({ from: '2026-11-28', to: '2026-12-01' });
    expect(detailRange('2026-12-02', '2026-11-21')).toEqual({ from: '2026-11-18', to: '2026-12-01' });
    expect(detailRange('2026-12-02', '2026-09-01')).toEqual({ from: '2026-10-31', to: '2026-12-01' });
  });
});

describe('Ads E6 · simulado', () => {
  it('la suma de los grupos y de las palabras cuadra con la campaña de Búsqueda (mismo día)', () => {
    const now = new Date();
    const day = addDays(zonedParts(now, 'Europe/Madrid').date, -3);
    const camp = simQuery('9990000003', { key: 'campaign_daily', gaql: 'x', params: { from: day, to: day } }, now).filter((r) => (r.campaign as { advertisingChannelType: string }).advertisingChannelType === 'SEARCH');
    const groups = parseDetailDaily('grupo', simQuery('9990000003', DQX.adGroupDaily(day, day), now)).facts;
    const kws = parseDetailDaily('palabra', simQuery('9990000003', DQX.keywordDaily(day, day), now)).facts;
    const ads = parseDetailDaily('anuncio', simQuery('9990000003', DQX.adDaily(day, day), now)).facts;
    for (const c of camp) {
      const id = String((c.campaign as { id: string }).id);
      const cost = Number((c.metrics as { costMicros: string }).costMicros) / 1e6;
      if (cost <= 0) continue;
      const sum = (list: typeof groups) => list.filter((f) => f.campaignNativeId === id).reduce((s, f) => s + f.m.cost, 0);
      expect(Math.abs(sum(groups) - cost)).toBeLessThan(0.05);
      expect(Math.abs(sum(kws) - cost)).toBeLessThan(0.05);
      expect(Math.abs(sum(ads) - cost)).toBeLessThan(0.05);
    }
    expect(groups.length).toBeGreaterThan(0);
  });
});

describe('Ads E6 · descarga diaria (simulado, base de datos real)', () => {
  const SLUG = 'ads-test-e6-detalle';
  let tid = '';
  const cleanup = async () => {
    const [t] = await db.select().from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(tenants).where(eq(tenants.id, t.id));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads E6 detalle', slug: SLUG }).returning();
    tid = t.id;
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    await saveCredentials(tid, 'SIM', 'prueba');
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 3 }, 'prueba');
    const store = await import('@/lib/ads/store');
    await store.upsertAccount(tid, { customerId: '9990000003', name: 'SIM · Abogados Laboral', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: true });
  });
  afterAll(cleanup);

  it('dentro de las métricas, una vez al día: 32 días la primera vez, 6 operaciones «detalle» (con dispositivo y red); cuadra con la campaña', async () => {
    const store = await import('@/lib/ads/store');
    const { syncStructure, syncMetrics } = await import('@/lib/ads/sync');
    const acc = (await store.listAccounts(tid))[0];
    const noon = new Date(`${zonedParts(new Date(), 'Europe/Madrid').date}T12:30:00Z`);
    const day = zonedParts(noon, 'Europe/Madrid').date;
    await syncStructure(tid, acc.id, { now: noon });
    await syncMetrics(tid, acc.id, { now: noon });
    const usage = async () => readByKind((await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, pacificDay(noon)))))[0]?.byKind).diaria?.detalle ?? 0;
    expect(await usage()).toBe(6);
    const groups = await db.select().from(adsDailyAdGroup).where(eq(adsDailyAdGroup.accountId, acc.id));
    expect(groups.length).toBeGreaterThan(0);
    expect(groups.every((g) => g.day >= addDays(day, -32) && g.day <= addDays(day, -1))).toBe(true);
    expect((await db.select().from(adsDailyKeyword).where(eq(adsDailyKeyword.accountId, acc.id))).length).toBeGreaterThan(0);
    expect((await db.select().from(adsDailyAd).where(eq(adsDailyAd.accountId, acc.id))).length).toBeGreaterThan(0);
    const ents = await db.select().from(adsDetailEntity).where(eq(adsDetailEntity.accountId, acc.id));
    expect(new Set(ents.map((e) => e.level))).toEqual(new Set(['grupo', 'palabra', 'anuncio']));
    expect(ents.find((e) => e.level === 'palabra')?.name).toBeTruthy();
    const win = await db.select().from(adsDetailWindow).where(eq(adsDetailWindow.accountId, acc.id));
    expect(new Set(win.map((w) => w.level))).toEqual(new Set(['grupo', 'palabra']));
    expect(win.every((w) => w.snapshotDay === day && w.windowDays === 30)).toBe(true);
    // R2: grupos y palabras usan la misma ventana madura de 30 días; el día de la foto sigue siendo el real.
    expect(win.map((w) => [w.windowFrom, w.windowTo])).toEqual(win.map(() => [addDays(day, -32), addDays(day, -3)]));
    expect(win.every((w) => addDays(w.windowFrom, w.windowDays - 1) === w.windowTo)).toBe(true);
    // Cuadra con la campaña: coste de un día cerrado.
    const d = addDays(day, -2);
    const camp = await db.select().from(adsDailyCampaign).where(and(eq(adsDailyCampaign.accountId, acc.id), eq(adsDailyCampaign.day, d)));
    const campCost = camp.reduce((s, r) => s + Number(r.cost), 0);
    const groupCost = groups.filter((g) => g.day === d).reduce((s, g) => s + Number(g.cost), 0);
    if (campCost > 0) expect(Math.abs(groupCost - campCost) / campCost).toBeLessThan(0.35); // PMax no tiene grupos
    expect((await store.getSyncState(tid, acc.id, 'metricas'))?.cursor).toMatchObject({ detail: { day, ok: true, since: addDays(day, -32), matureWindowDays: 32 } });
    // Segunda pasada del mismo día: no repite.
    await syncMetrics(tid, acc.id, { now: new Date(noon.getTime() + 3_600_000) });
    expect(await usage()).toBe(6);
  }, 120_000);

  it('al día siguiente solo pide los 4 últimos días y sustituye el tramo entero (sin filas viejas)', async () => {
    const store = await import('@/lib/ads/store');
    const { snapshotDetail } = await import('@/lib/ads/sync');
    const { connectionFor } = await import('@/lib/ads/settings');
    const acc = (await store.listAccounts(tid))[0];
    const today = zonedParts(new Date(), 'Europe/Madrid').date;
    const tomorrow = addDays(today, 1);
    // Una fila falsa dentro del tramo que se vuelve a pedir: tiene que desaparecer.
    await db.insert(adsDailyAdGroup).values({ tenantId: tid, accountId: acc.id, day: addDays(tomorrow, -2), campaignNativeId: '3300001', adGroupNativeId: 'fantasma', impressions: 1, cost: '1' });
    const { conn } = await connectionFor(tid);
    const r = await snapshotDetail(tid, acc, conn!, tomorrow, { now: new Date(`${tomorrow}T12:30:00Z`) });
    expect(r).toMatchObject({ errors: {} });
    const ghost = await db.select().from(adsDailyAdGroup).where(and(eq(adsDailyAdGroup.accountId, acc.id), eq(adsDailyAdGroup.adGroupNativeId, 'fantasma')));
    expect(ghost).toEqual([]);
    expect((await store.getSyncState(tid, acc.id, 'metricas'))?.cursor).toMatchObject({ detail: { day: tomorrow, since: addDays(today, -32), matureWindowDays: 32, lastOk: { grupo: today, palabra: today, anuncio: today } } });
  }, 60_000);

  it('cuenta antigua sin la marca de 32 días: un fallo parcial no marca ni amplía; al salir bien los tres niveles, recupera 32 y vuelve al refresco corto', async () => {
    const store = await import('@/lib/ads/store');
    const client = await import('@/lib/ads/client');
    const { snapshotDetail } = await import('@/lib/ads/sync');
    const { connectionFor } = await import('@/lib/ads/settings');
    const acc = (await store.listAccounts(tid))[0];
    const { conn } = await connectionFor(tid);
    type Detail = { day?: string; ok?: boolean; since?: string | null; matureWindowDays?: number; lastOk?: Record<string, string> };
    const readDetail = async (): Promise<Detail> => ((await store.getSyncState(tid, acc.id, 'metricas'))?.cursor as { detail?: Detail } | undefined)?.detail ?? {};

    // Días posteriores a los de las pruebas anteriores, para que no se salten por «ya intentada hoy».
    const today = zonedParts(new Date(), 'Europe/Madrid').date;
    const failDay = addDays(today, 2);
    const okDay = addDays(today, 3);
    const nextDay = addDays(today, 4);

    // Cursor como el de antes de la regla: sin marca y con una cobertura más corta. El resto de propiedades se conserva.
    const { matureWindowDays: _marca, ...previous } = await readDetail();
    const oldSince = addDays(today, -10);
    await store.mergeSyncCursor(tid, acc.id, 'metricas', { detail: { ...previous, since: oldSince } });
    const before = await readDetail();
    expect(before.matureWindowDays).toBeUndefined();
    expect(before).toMatchObject({ since: oldSince, lastOk: { grupo: today, palabra: today, anuncio: today } });

    const keywordKey = DQX.keywordDaily(today, today).key;
    let failKeyword = false;
    let now = new Date();
    let calls: unknown[] = [];
    const spy = vi.spyOn(client, 'runQuery').mockImplementation(async (_conn, customerId, query) => {
      calls.push(query);
      if (failKeyword && query.key === keywordKey) throw new Error('fallo simulado en palabras');
      return simQuery(customerId, query, now);
    });
    const run = async (day: string) => {
      calls = [];
      now = new Date(`${day}T12:30:00Z`);
      return snapshotDetail(tid, acc, conn!, day, { now });
    };
    const levelQueries = (from: string, to: string) => [DQX.adGroupDaily(from, to), DQX.keywordDaily(from, to), DQX.adDaily(from, to)];

    try {
      // 1) Falla «palabra»: los tres niveles piden 32 días, pero ni marca ni cobertura común avanzan.
      failKeyword = true;
      const failed = await run(failDay);
      expect(failed).toHaveProperty('errors.palabra');
      expect(calls).toHaveLength(6);
      expect(calls.slice(0, 3)).toEqual(levelQueries(addDays(failDay, -32), addDays(failDay, -1)));
      const afterFail = await readDetail();
      expect(afterFail.matureWindowDays).toBeUndefined();
      expect(afterFail).toMatchObject({
        day: failDay,
        ok: false,
        since: oldSince,
        lastOk: { grupo: addDays(failDay, -1), palabra: today, anuncio: addDays(failDay, -1) }
      });

      // 2) Al día siguiente salen bien los tres: se vuelven a pedir los 32 días en todos, también en los que ya habían ido bien.
      failKeyword = false;
      const recovered = await run(okDay);
      expect(recovered).toMatchObject({ errors: {} });
      expect(calls).toHaveLength(6);
      expect(calls.slice(0, 3)).toEqual(levelQueries(addDays(okDay, -32), addDays(okDay, -1)));
      const okTo = addDays(okDay, -1);
      expect(await readDetail()).toMatchObject({
        day: okDay,
        ok: true,
        since: addDays(okDay, -32),
        matureWindowDays: 32,
        lastOk: { grupo: okTo, palabra: okTo, anuncio: okTo }
      });

      // 3) Con la marca, refresco normal. El último día bueno es anteayer: 3 días antes de él es hoy − 5 (detailRange toma
      // lo que empiece antes entre eso y los 4 últimos días).
      const refreshed = await run(nextDay);
      expect(refreshed).toMatchObject({ errors: {} });
      expect(calls).toHaveLength(6);
      expect(calls.slice(0, 3)).toEqual(levelQueries(addDays(nextDay, -5), addDays(nextDay, -1)));
      expect(await readDetail()).toMatchObject({ day: nextDay, ok: true, since: addDays(okDay, -32), matureWindowDays: 32 });
    } finally {
      spy.mockRestore();
    }
  }, 120_000);
});

describe('Ads · bloque 3: 90 días bajo petición', () => {
  it('trabajo de fondo registrado, acción con permiso de edición y botón solo con el detalle a medias', () => {
    const reg = readFileSync(join(process.cwd(), 'lib/ads/register.ts'), 'utf8');
    expect(reg).toContain('kind: ADS_JOB.detalle90');
    const act = readFileSync(join(process.cwd(), 'lib/ads/detail-actions.ts'), 'utf8');
    expect(act).toContain("requirePermission('edit')");
    const sync = readFileSync(join(process.cwd(), 'lib/ads/sync.ts'), 'utf8');
    expect(sync).toContain("cls: 'fondo' as const");
    expect(sync).toContain('{ onlyMissing: true }');
    expect(sync).toContain('backfillSince: target');
    expect(sync).toContain('sin `tracked`: un relleno opcional no cuenta como fallo');
  });
});
