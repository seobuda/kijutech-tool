// Módulo Google Ads · relleno de fondo, cortacircuitos del cupo y avance de descarga (24 dic 2026).
//  - puro: tramos, partición de una cuenta grande, retención, esperas tras un fallo, histórico reciente siempre encolado;
//  - con la base de datos (empresas de prueba propias): el relleno cortado por su cupo sigue sin duplicar ni repetir tramos, no crea
//    lotes ni hallazgos y no se reabre; el cortacircuitos deja de llamar, prueba con una sola consulta y no frena a una persona.
// Sin internet: el relleno usa el simulador y el cortacircuitos, un `fetch` ficticio.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsApiUsage, adsDailyAdGroup, adsFindings, adsTermBatches, adsTermDaily, jobs, tenants } from '@/lib/db/schema';
import { oauthHandle, runQuery, type AdsConnection } from '@/lib/ads/client';
import { avanceDescarga, avancesDescarga, estadoPaso } from '@/lib/ads/avance-descarga';
import { runBackfill, terminosDesde } from '@/lib/ads/backfill';
import { avanzar, diasEntre, fallar, nuevaEtapa, partir, siguienteEtapa, tramoDe, type CursorMetricas, type Relleno } from '@/lib/ads/backfill-rules';
import { claimDetailTurn, releaseDetailTurn, replaceDetailFacts } from '@/lib/ads/detail-store';
import { patchSettingsState } from '@/lib/ads/findings-store';
import { BACKFILL_OPS_PER_DAY, historyToEnqueue, quotaDayBounds, RECENT_HISTORY_DAYS } from '@/lib/ads/quota';
import { claimPass, currentCut, nextCut, PROBE_LEASE_MS } from '@/lib/ads/quota-breaker';
import { Q } from '@/lib/ads/queries';
import { addDays, pacificDay, zonedParts } from '@/lib/ads/rules';
import { connectionFor, LIMITS, saveCredentials, saveGeneral } from '@/lib/ads/settings';
import { simQuery } from '@/lib/ads/sim';
import * as store from '@/lib/ads/store';
import { ADS_JOB, DETAIL_BUSY, snapshotDetail, syncMetrics } from '@/lib/ads/sync';
import { parseTermsDaily, TQ } from '@/lib/ads/term-queries';
import { termConversionsBefore } from '@/lib/ads/term-store';
import { syncTerms } from '@/lib/ads/terms';

const HOY = '2026-12-24';
const CORTE = addDays(HOY, -92);

describe('ads relleno: tramos (puro)', () => {
  it('va hacia atrás en tramos seguidos de 31 días como mucho hasta el objetivo, sin huecos ni solapes', () => {
    let e = nuevaEtapa(CORTE, addDays(HOY, -396));
    let anterior = CORTE;
    let n = 0;
    for (let t = tramoDe('busquedas', e, HOY, CORTE); t; t = tramoDe('busquedas', e, HOY, CORTE)) {
      expect(addDays(t.to, 1)).toBe(anterior);
      expect(diasEntre(t.from, t.to)).toBeLessThanOrEqual(31);
      anterior = t.from;
      e = avanzar(e, t, 1000, HOY);
      n++;
    }
    expect(anterior).toBe(addDays(HOY, -396));
    expect(e.hecho).toBe(true);
    expect(n).toBe(10);
  });

  it('cuenta grande: el tramo se mide por filas, se parte si se pasa y un solo día imposible cierra la etapa', () => {
    const e = nuevaEtapa(CORTE, addDays(HOY, -396), 5000);
    const t = tramoDe('busquedas', e, HOY, CORTE)!;
    expect(diasEntre(t.from, t.to)).toBe(5);
    const mitad = partir(e, t);
    expect(mitad).toMatchObject({ siguiente: e.siguiente, desde: e.desde, hecho: false, dias: 2 });
    const t2 = tramoDe('busquedas', mitad, HOY, CORTE)!;
    expect(diasEntre(t2.from, t2.to)).toBe(2);
    expect(avanzar(mitad, t2, 10, HOY).dias).toBe(4);
    const uno = { from: e.siguiente, to: e.siguiente };
    expect(partir(e, uno)).toMatchObject({ hecho: true, desde: e.desde, nota: expect.stringContaining('50.000') });
  });

  it('palabras: un tramo no mezcla los 92 días urgentes con lo de fondo', () => {
    const e = nuevaEtapa(addDays(HOY, -70), addDays(HOY, -396));
    expect(tramoDe('palabra', e, HOY, CORTE)).toEqual({ from: CORTE, to: addDays(HOY, -71) });
  });

  it('retención de 400 días: no se pide lo que la limpieza borraría, y lo terminado no se reabre', () => {
    const e = nuevaEtapa(addDays(HOY, -390), addDays(HOY, -396));
    const tarde = addDays(HOY, 5); // el objetivo ya queda a 401 días
    expect(tramoDe('busquedas', e, tarde, CORTE)).toEqual({ from: addDays(tarde, -399), to: e.siguiente });
    expect(tramoDe('busquedas', e, addDays(HOY, 30), CORTE)).toBeNull();
    const hecha = avanzar(e, { from: e.objetivo, to: e.siguiente }, 0, HOY);
    expect(tramoDe('busquedas', hecha, addDays(HOY, 60), CORTE)).toBeNull();
  });

  it('a la tercera falla espera un día y mientras tanto siguen las demás etapas', () => {
    const now = new Date('2026-12-24T10:00:00Z');
    let e = nuevaEtapa(CORTE, addDays(HOY, -396));
    for (let i = 0; i < 3; i++) e = fallar(e, 'Google no entiende la consulta', now);
    const hecha = { ...e, hecho: true };
    const r: Relleno = { creado: HOY, corte: CORTE, etapas: { horas: hecha, grupo: hecha, anuncio: hecha, busquedas: e, pmax: nuevaEtapa(CORTE, addDays(HOY, -396)) } };
    expect(siguienteEtapa(r, now)).toBe('pmax');
    expect(siguienteEtapa(r, new Date(now.getTime() + 25 * 3_600_000))).toBe('busquedas');
  });

  it('el tope del histórico antiguo no frena el histórico reciente de una cuenta nueva', () => {
    const o = { today: HOY, months: 37, oldCapSpent: true };
    expect(historyToEnqueue({}, o)).toBe('reciente');
    expect(historyToEnqueue({ nextTo: addDays(HOY, -100), done: false }, o)).toBe('reciente');
    const viejo = { nextTo: addDays(HOY, -11 - RECENT_HISTORY_DAYS), done: false };
    expect(historyToEnqueue(viejo, o)).toBeNull();
    expect(historyToEnqueue(viejo, { ...o, oldCapSpent: false })).toBe('antiguo');
    expect(historyToEnqueue({ done: true, months: 37, oldest: '2023-12-01' }, { ...o, oldCapSpent: false })).toBeNull();
    // Se suben los meses de una cuenta con el histórico corto: lo que falta aún es reciente.
    expect(historyToEnqueue({ done: true, months: 3, oldest: addDays(HOY, -100) }, o)).toBe('reciente');
  });

  it('avance: lo que está en marcha manda; sin cupo no es un fallo', () => {
    const x = { hecho: false, enMarcha: false, error: null, fallos: false, corte: false };
    expect(estadoPaso(x)).toBe('en_cola');
    expect(estadoPaso({ ...x, enMarcha: true, error: 'algo', fallos: true })).toBe('descargando');
    expect(estadoPaso({ ...x, error: 'Se ha llegado al 85 % del tope propio (…)', fallos: true })).toBe('sin_cupo');
    expect(estadoPaso({ ...x, corte: true })).toBe('sin_cupo');
    expect(estadoPaso({ ...x, error: 'Google no responde', fallos: true })).toBe('fallo');
  });
});

describe('ads cortacircuitos: esperas (puro)', () => {
  it('1, 2 y 4 horas, sin pasar del cambio de día del Pacífico; lo que diga Google, acotado', () => {
    const now = new Date('2026-12-24T10:00:00Z'); // 02:00 del Pacífico
    const horas = (c: { until: string }) => (Date.parse(c.until) - now.getTime()) / 3_600_000;
    const a = nextCut(null, now);
    const b = nextCut(a, now);
    expect([horas(a), horas(b), horas(nextCut(b, now)), horas(nextCut(nextCut(b, now), now))]).toEqual([1, 2, 4, 4]);
    expect(horas(nextCut(null, now, 60_000))).toBe(0.25);
    expect(horas(nextCut(null, now, 86_400_000))).toBe(4);
    const tarde = new Date('2026-12-25T07:30:00Z'); // 23:30 del Pacífico
    expect(Date.parse(nextCut(b, tarde).until)).toBe(quotaDayBounds(tarde).end.getTime() + 5 * 60_000);
    // Un corte de hace días no cuenta como insistencia.
    expect(nextCut({ ...b, at: '2026-12-20T00:00:00Z' }, now).strikes).toBe(1);
  });
  it('tope propio: 13.500 como máximo', () => {
    expect(LIMITS.dailyOpsBudget.max).toBe(13_500);
  });
});

const crear = async (slug: string) => {
  await db.delete(tenants).where(eq(tenants.slug, slug));
  const [t] = await db.insert(tenants).values({ name: `Prueba ${slug}`, slug }).returning();
  await saveCredentials(t.id, 'SIM', 'prueba');
  return t.id;
};

describe('ads cortacircuitos con base de datos', () => {
  const SLUG = 'ads-test-cortacircuitos';
  const CID = '1234567890';
  let tid = '';
  let conn: AdsConnection;
  let respuesta: () => Response;
  let llamadas = 0;
  const cupoAgotado = (JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/ads/error_quota_day.json'), 'utf8')) as { body: unknown }).body;
  const pedir = (person = false) => runQuery(conn, CID, Q.customer(), { person });

  beforeAll(async () => {
    tid = await crear(SLUG);
    conn = { tenantId: tid, mode: 'oauth', mccId: CID, apiVersion: 'v26', key: null, developerToken: null, dailyOpsBudget: 1000, oauth: oauthHandle({ clientId: 'c', clientSecret: 's', refreshToken: 'r', email: null }) };
  });
  afterAll(async () => {
    if (tid) await db.delete(tenants).where(eq(tenants.id, tid));
  });
  beforeEach(async () => {
    llamadas = 0;
    await patchSettingsState(tid, { googleQuota: null });
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
      if (String(url).includes('oauth2.googleapis.com')) return Response.json({ access_token: 'x', expires_in: 3600 });
      llamadas++;
      return respuesta();
    }));
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('tras un «cupo agotado» deja de llamar, y una persona sí llega a Google y, si va bien, reabre', async () => {
    respuesta = () => Response.json(cupoAgotado, { status: 429 });
    await expect(pedir()).rejects.toMatchObject({ code: 'cupo_dia' });
    expect(llamadas).toBe(1);
    const usadas = (await store.getUsage(tid, pacificDay())).operations;
    await expect(pedir()).rejects.toThrow(/Se vuelve a probar a las/);
    expect(llamadas).toBe(1);
    expect((await store.getUsage(tid, pacificDay())).operations).toBe(usadas); // lo frenado no gasta
    const corte = await currentCut(tid);
    await expect(pedir(true)).rejects.toMatchObject({ code: 'cupo_dia' });
    expect(llamadas).toBe(2);
    expect(await currentCut(tid)).toEqual(corte); // el intento de una persona no alarga la espera
    respuesta = () => Response.json([{ results: [] }]);
    await pedir(true);
    expect(await currentCut(tid)).toBeNull();
    await pedir();
    expect(llamadas).toBe(4);
  });

  it('al vencer prueba una sola consulta; si se cae, otra lo intenta a los 10 minutos; si falla, espera más', async () => {
    const vencido = { until: new Date(Date.now() - 1000).toISOString(), at: new Date(Date.now() - 3_600_000).toISOString(), strikes: 1 };
    await patchSettingsState(tid, { googleQuota: vencido });
    const turnos = await Promise.all([1, 2, 3, 4].map(() => claimPass(tid, vencido)));
    expect(turnos.filter(Boolean)).toHaveLength(1);
    const turno = (await currentCut(tid))!;
    expect(await claimPass(tid, turno)).toBeNull();
    expect(await claimPass(tid, turno, new Date(Date.now() + PROBE_LEASE_MS + 1000))).toMatchObject({ probe: true });

    await patchSettingsState(tid, { googleQuota: vencido });
    respuesta = () => Response.json(cupoAgotado, { status: 429 });
    await expect(pedir()).rejects.toMatchObject({ code: 'cupo_dia' });
    expect((await currentCut(tid))?.strikes).toBe(2);
    await patchSettingsState(tid, { googleQuota: vencido });
    respuesta = () => Response.json([{ results: [] }]);
    await pedir();
    expect(await currentCut(tid)).toBeNull();
  });
});

describe('ads relleno con base de datos (simulado)', () => {
  const SLUG = 'ads-test-relleno';
  const CID = '9990000002'; // Fontanería: 500 días de historia
  const day = pacificDay();
  let tid = '';
  let id = '';
  const cursor = async () => ((await store.getSyncState(tid, id, 'metricas'))?.cursor ?? {}) as CursorMetricas;
  const gastadas = async () => (await store.getUsage(tid, day)).byKind.fondo?.relleno ?? 0;

  beforeAll(async () => {
    tid = await crear(SLUG);
    // La descarga queda apagada: el trabajador de la app local no toca esta empresa.
    await saveGeneral(tid, { dailyOpsBudget: 13_500 }, 'prueba');
    await store.upsertAccount(tid, { customerId: CID, name: 'SIM', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: true });
    id = (await store.listAccounts(tid))[0].id;
    await syncMetrics(tid, id);
    await syncTerms(tid, id, { readOnlyRefresh: true });
  }, 60_000);
  afterAll(async () => {
    if (tid) await db.delete(tenants).where(eq(tenants.id, tid));
  });

  it('cortado por su tope y por tiempo, sigue donde se quedó: sin duplicar, sin lotes ni hallazgos, y al acabar no se reabre', async () => {
    const hoy = zonedParts(new Date(), 'Europe/Madrid').date;
    expect(await runBackfill(tid, { maxTramos: 2 })).toMatchObject({ tramos: 2, parado: 'tiempo' });
    const antes = (await cursor()).relleno!;
    expect(antes.etapas.horas?.hecho).toBe(true);

    // Quedan tres operaciones de su tope del día.
    const [u] = await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    const byKind = u.byKind as Record<string, Record<string, number>>;
    const poner = (relleno: number) => db.update(adsApiUsage).set({ byKind: { ...byKind, fondo: { ...byKind.fondo, relleno } } }).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    await poner(BACKFILL_OPS_PER_DAY - 3);
    expect(await runBackfill(tid)).toMatchObject({ tramos: 3, parado: 'cupo', motivo: expect.stringMatching(/tope propio/) });
    const cortado = (await cursor()).relleno!;
    expect(cortado.hecho).toBe(false);
    expect(await runBackfill(tid)).toMatchObject({ tramos: 0, parado: 'cupo' });
    expect((await cursor()).relleno!.etapas).toEqual(cortado.etapas); // sin cupo, el cursor no se mueve
    expect((await store.getSyncState(tid, id, 'metricas'))!.consecutiveFailures).toBe(0);

    await poner(0);
    expect(await runBackfill(tid)).toMatchObject({ parado: null });
    const fin = await cursor();
    expect(fin.relleno!.hecho).toBe(true);
    expect(fin.backfillSince).toBe(fin.relleno!.corte);
    // Los tramos ya hechos no se repiten: dos de horas y, como mucho, dos de grupos, dos de anuncios, trece de palabras y once de búsquedas.
    expect((await gastadas()) + 5).toBeLessThanOrEqual(30);

    const desde = addDays(hoy, -396);
    expect(await terminosDesde(tid, id)).toBe(desde);
    const claves = new Set(parseTermsDaily(simQuery(CID, TQ.daily(desde, addDays(hoy, -1)), new Date())).map((r) => `${r.campaignNativeId}|${r.adGroupNativeId}|${r.term}|${r.day}`));
    const filas = await db.select().from(adsTermDaily).where(and(eq(adsTermDaily.tenantId, tid), eq(adsTermDaily.accountId, id), eq(adsTermDaily.source, 'busqueda')));
    expect(claves.size).toBeGreaterThan(300);
    expect(filas.length).toBe(claves.size);
    expect((await termConversionsBefore(tid, id, addDays(hoy, -100))).size).toBeGreaterThan(0);

    expect(await db.select().from(adsTermBatches).where(eq(adsTermBatches.tenantId, tid))).toHaveLength(0);
    expect(await db.select().from(adsFindings).where(eq(adsFindings.tenantId, tid))).toHaveLength(0);
    const total = await gastadas();
    expect(await runBackfill(tid)).toEqual({ tramos: 0, filas: 0, parado: null });
    expect(await gastadas()).toBe(total);
  }, 120_000);

  it('avance: null en otra empresa, terminado en una cuenta antigua y con pasos pendientes en una nueva', async () => {
    expect(await avanceDescarga('00000000-0000-4000-8000-000000000001', id)).toBeNull();
    expect((await avanceDescarga(tid, id))?.terminado).toBe(true); // sin marca de alta
    await store.mergeSyncCursor(tid, id, 'metricas', { alta: { desde: new Date().toISOString() } });
    const a = (await avanceDescarga(tid, id))!;
    expect(a.terminado).toBe(false);
    expect(a.pasos.map((p) => p.paso)).toEqual(['campanas', 'busquedas', 'detalle', 'cambios', 'revision']);
    expect(a.pasos.map((p) => p.estado)).toEqual(['en_cola', 'hecho', 'hecho', 'en_cola', 'en_cola']);
    expect(a.pasos[0]).toMatchObject({ hecho: 0, objetivo: 14 });
    expect(a.pasos[4]).toMatchObject({ hecho: null, objetivo: null });
    expect(a).toMatchObject({ hechos: 2, campanasListas: false });
  });
});

describe('ads relleno con dos cuentas nuevas (simulado)', () => {
  const day = pacificDay();
  const hoy = zonedParts(new Date(), 'Europe/Madrid').date;
  let tid = '';
  let a = '';
  let b = '';
  const cursor = async (id: string) => ((await store.getSyncState(tid, id, 'metricas'))?.cursor ?? {}) as CursorMetricas & { detalleTurno?: string };

  beforeAll(async () => {
    tid = await crear('ads-test-relleno-dos');
    await saveGeneral(tid, { dailyOpsBudget: 13_500 }, 'prueba');
    for (const customerId of ['9990000002', '9990000003']) await store.upsertAccount(tid, { customerId, name: 'SIM', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: true });
    // Por id: así atiende el relleno a dos cuentas con la misma prioridad.
    [a, b] = (await store.listAccounts(tid)).map((x) => x.id).sort((x, y) => x.localeCompare(y));
    for (const id of [a, b]) {
      await syncMetrics(tid, id);
      await store.mergeSyncCursor(tid, id, 'metricas', { alta: { desde: new Date().toISOString() } });
    }
  }, 60_000);
  afterAll(async () => {
    if (tid) await db.delete(tenants).where(eq(tenants.id, tid));
  });

  it('avance agrupado: igual que de una en una, solo cuentas nuevas, y «descargando» solo la que se está tratando', async () => {
    const [j] = await db.insert(jobs).values({ tenantId: tid, kind: ADS_JOB.relleno, scopeId: '', status: 'en_curso', lockedBy: 'prueba', lockedAt: new Date(), heartbeatAt: new Date(), timeoutS: 900 }).returning();
    await patchSettingsState(tid, { rellenoCuenta: b });
    const m = await avancesDescarga(tid, [a, b, 'no-es-un-id']);
    const detalle = (id: string) => m.get(id)?.pasos.find((p) => p.paso === 'detalle')?.estado;
    expect([detalle(a), detalle(b)]).toEqual(['en_cola', 'descargando']);
    for (const id of [a, b]) expect(m.get(id)).toEqual(await avanceDescarga(tid, id));
    await db.delete(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.id, j.id)));
    expect((await avancesDescarga('00000000-0000-4000-8000-000000000001', [a, b])).size).toBe(0);
    const alta = (await cursor(a)).alta;
    await store.mergeSyncCursor(tid, a, 'metricas', { alta: { desde: '2020-01-01T00:00:00Z' } });
    expect([...(await avancesDescarga(tid, [a, b])).keys()]).toEqual([b]);
    await store.mergeSyncCursor(tid, a, 'metricas', { alta });
  }, 60_000);

  it('el detalle de una cuenta lo descarga uno cada vez, y dos sustituciones a la vez no chocan', async () => {
    const antes = (await cursor(a)).detail;
    const turnos = await Promise.all([claimDetailTurn(tid, a), claimDetailTurn(tid, a), claimDetailTurn(tid, a)]);
    const turno = turnos.find(Boolean)!;
    expect(turnos.filter(Boolean)).toHaveLength(1);
    const acc = (await store.getAccount(tid, a))!;
    const { conn } = await connectionFor(tid);
    expect(await snapshotDetail(tid, acc, conn!, hoy, { progress: async () => undefined })).toEqual({ skipped: DETAIL_BUSY });
    expect((await cursor(a)).detail).toEqual(antes);
    await releaseDetailTurn(tid, a, 'el turno de otro');
    expect((await cursor(a)).detalleTurno).toBe(turno);
    // Si el proceso cayó sin soltarlo, vence solo.
    const nuevo = await claimDetailTurn(tid, a, new Date(Date.now() + 3_600_000));
    expect(nuevo).not.toBeNull();
    await releaseDetailTurn(tid, a, nuevo!);
    expect((await cursor(a)).detalleTurno).toBeUndefined();

    const dia = '2020-02-01';
    const hechos = Array.from({ length: 40 }, (_, i) => ({ level: 'grupo' as const, day: dia, campaignNativeId: '1', adGroupNativeId: String(i + 1), entityId: String(i + 1), m: { impressions: 1, clicks: 1, cost: 1, conversions: 0, value: 0 } }));
    await Promise.all([1, 2, 3, 4].map(() => replaceDetailFacts(tid, a, 'grupo', dia, dia, hechos)));
    const filas = and(eq(adsDailyAdGroup.tenantId, tid), eq(adsDailyAdGroup.accountId, a), eq(adsDailyAdGroup.day, dia));
    expect(await db.select().from(adsDailyAdGroup).where(filas)).toHaveLength(40);
    await db.delete(adsDailyAdGroup).where(filas);
  }, 60_000);

  it('con el cupo de fondo gastado, la siguiente cuenta nueva recibe lo urgente en la misma vuelta', async () => {
    const corte = addDays(hoy, -92);
    const fin = { ...nuevaEtapa(hoy, corte), hecho: true };
    // A: lo urgente espera a mañana y lo que le toca es de fondo.
    await store.mergeSyncCursor(tid, a, 'metricas', {
      relleno: { creado: hoy, corte, etapas: { horas: { ...nuevaEtapa(hoy, addDays(hoy, -28)), reintentar: new Date(Date.now() + 86_400_000).toISOString() }, grupo: fin, anuncio: fin, palabra: fin, pmax: fin, busquedas: nuevaEtapa(corte, addDays(hoy, -396)) } }
    });
    const [u] = await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    const byKind = u.byKind as Record<string, Record<string, number>>;
    await db.update(adsApiUsage).set({ byKind: { ...byKind, fondo: { ...byKind.fondo, relleno: BACKFILL_OPS_PER_DAY } } }).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));

    const r = await runBackfill(tid);
    expect(r).toMatchObject({ parado: 'cupo', motivo: expect.stringMatching(/tope propio/) });
    expect((r as { tramos: number }).tramos).toBeGreaterThanOrEqual(5); // dos de horas y al menos uno por nivel de detalle
    const eb = (await cursor(b)).relleno!.etapas;
    expect(eb.horas?.hecho).toBe(true);
    for (const k of ['grupo', 'anuncio', 'palabra'] as const) expect(eb[k]!.siguiente < (await cursor(b)).relleno!.corte, k).toBe(true);
    expect(eb.palabra?.hecho).toBe(false); // el resto de palabras es de fondo: otro día
    expect((await cursor(a)).relleno!.etapas.busquedas?.siguiente).toBe(addDays(corte, -1));
    expect((await store.getUsage(tid, day)).byKind.fondo?.relleno).toBe(BACKFILL_OPS_PER_DAY);
    expect(((await store.getSettingsRow(tid))?.state as { rellenoCuenta?: string | null }).rellenoCuenta).toBeNull();
  }, 120_000);
});
