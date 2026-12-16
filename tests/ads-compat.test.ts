// Módulo Google Ads · mejora D2 (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md «Mejora D2»): un campo mal nombrado ya no
// tumba la vigilancia.
//  - puro: la consulta de campañas y la foto de estado sin campos dudosos, las consultas aisladas y su unión con lo
//    guardado, la variante de respaldo de las fechas, la regla de lanzamiento «sin comprobar» sin fechas, la lista de la
//    sonda (todas las consultas, LIMIT 1) y su resumen;
//  - con la base de datos real (cuenta de prueba propia que se borra al terminar) y el simulador: la sonda al descubrir la
//    primera cuenta, su rama de error (campo no reconocido del simulador), el cupo, y la fuente «estructura»/«métricas»
//    sana aunque fallen las consultas aisladas.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { aroundAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsApiUsage, adsCampaigns, adsCampaignStatusDaily, adsSyncState, jobs, tenants } from '@/lib/db/schema';
import { CAMPAIGN_DATES_VARIANTS, mergeBiddingStatus, mergeCampaignExtras, parseCampaignDates, parseCampaignTargets, Q, type CampaignInfo, type StatusRow } from '@/lib/ads/queries';
import { AdsApiError, isUnrecognizedFieldError, runQueryVariants, translateApiError } from '@/lib/ads/client';
import { pickProbeAccounts, PROBE_JOB, probeEntries, preferredDatesVariant, queueProbeNow, readCompat, runProbeNow, summarizeProbe, withLimit1, type CompatResult } from '@/lib/ads/compat';
import { DEFAULT_THRESHOLDS, type AccountInput, type CampaignIn } from '@/lib/ads/finding-rules';
import { ruleLaunch } from '@/lib/ads/signal-rules';
import { addDays, pacificDay, SOURCES, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { SIM_UNRECOGNIZED_FIELDS } from '@/lib/ads/sim';
import { connectionFor, saveCredentials, saveGeneral } from '@/lib/ads/settings';
import { discoverAccounts, syncMetrics, syncStructure } from '@/lib/ads/sync';
import { loadAccountRaw, patchSettingsState } from '@/lib/ads/findings-store';
import * as store from '@/lib/ads/store';

// El trabajador local puede reclamar la sonda incluso antes de que la prueba aplace la cola.
// Todos los módulos de esta suite usan la misma transacción real, invisible para el trabajador.
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const scope = vi.hoisted(() => ({ tx: null as Tx | null }));
vi.mock('@/lib/db/drizzle', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/db/drizzle')>();
  return {
    ...real,
    get db() {
      return scope.tx ?? real.db;
    }
  };
});

const fixture = (name: string) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ads', name), 'utf8'));

const camp = (id: string, over: Partial<CampaignInfo> = {}): CampaignInfo => ({
  nativeId: id,
  name: `C${id}`,
  status: 'ENABLED',
  servingStatus: 'SERVING',
  primaryStatus: 'ELIGIBLE',
  primaryStatusReasons: [],
  channelType: 'SEARCH',
  channelSubtype: null,
  biddingStrategyType: 'MAXIMIZE_CONVERSIONS',
  biddingStrategyNativeId: null,
  budgetNativeId: null,
  targetCpa: null,
  targetRoas: null,
  startDate: null,
  endDate: null,
  ...over
});

describe('ads D2: consultas sin campos dudosos y consultas aisladas (puro)', () => {
  it('la consulta de campañas y la foto de estado ya no llevan los campos dudosos', () => {
    expect(Q.campaigns().gaql).not.toMatch(/start_date|end_date|target_cpa|target_roas/);
    expect(Q.campaignStatus().gaql).not.toMatch(/bidding_strategy_system_status/);
    expect(Q.campaignDates('date').gaql).toMatch(/campaign\.start_date, campaign\.end_date /);
    expect(Q.campaignDates('date_time').gaql).toMatch(/campaign\.start_date_time, campaign\.end_date_time /);
    expect(Q.campaignTargets().gaql).toMatch(/maximize_conversion_value\.target_roas/);
    expect(Q.campaignBiddingStatus().gaql).toMatch(/bidding_strategy_system_status/);
    expect(CAMPAIGN_DATES_VARIANTS).toEqual(['date', 'date_time']);
  });

  it('las fechas se leen de las dos variantes y los objetivos de los cuatro sitios', () => {
    const d = parseCampaignDates([{ campaign: { id: '1', startDate: '2026-11-01', endDate: '2026-12-31' } }, { campaign: { id: '2', startDateTime: '2026-10-05 00:00:00' } }]);
    expect(d.get('1')).toEqual({ startDate: '2026-11-01', endDate: '2026-12-31' });
    expect(d.get('2')).toEqual({ startDate: '2026-10-05', endDate: null });
    const t = parseCampaignTargets([{ campaign: { id: '1', targetCpa: { targetCpaMicros: '35000000' } } }, { campaign: { id: '2', maximizeConversionValue: { targetRoas: 4 } } }]);
    expect(t.get('1')).toEqual({ targetCpa: 35, targetRoas: null });
    expect(t.get('2')).toEqual({ targetCpa: null, targetRoas: 4 });
  });

  it('si las fechas fallan: se mantiene lo guardado y cada campaña lleva el error literal; si pasan, sin error', () => {
    const prev = new Map([['1', { startDate: '2026-01-01', endDate: null, targetCpa: 20, targetRoas: null }]]);
    const failed = mergeCampaignExtras([camp('1'), camp('2')], { dates: null, datesError: 'Google no entiende… [queryError.UNRECOGNIZED_FIELD]', targets: new Map([['1', { targetCpa: 30, targetRoas: null }]]) }, prev);
    expect(failed[0]).toMatchObject({ startDate: '2026-01-01', targetCpa: 30, datesError: expect.stringMatching(/UNRECOGNIZED_FIELD/) });
    expect(failed[1]).toMatchObject({ startDate: null, targetCpa: null, datesError: expect.any(String) });
    const ok = mergeCampaignExtras([camp('1')], { dates: new Map([['1', { startDate: '2026-11-20', endDate: null }]]), datesError: null, targets: null }, prev);
    expect(ok[0]).toMatchObject({ startDate: '2026-11-20', targetCpa: 20, datesError: null });
    const st: StatusRow = { nativeId: '1', name: null, status: 'ENABLED', channelType: 'SEARCH', primaryStatus: null, primaryStatusReasons: [], servingStatus: null, biddingStatus: null, budgetAmount: null };
    expect(mergeBiddingStatus([st], new Map([['1', 'LEARNING_NEW']]))[0].biddingStatus).toBe('LEARNING_NEW');
    expect(mergeBiddingStatus([st], null)[0].biddingStatus).toBeNull();
  });

  it('«campo no reconocido» se distingue de los demás errores (contrato escrito desde la documentación)', () => {
    expect(isUnrecognizedFieldError(translateApiError(400, fixture('error_query.json').body))).toBe(true);
    expect(isUnrecognizedFieldError(translateApiError(403, fixture('error_permission.json').body))).toBe(false);
    expect(isUnrecognizedFieldError(new AdsApiError('consulta', 'x', 'queryError.EXPECTED_FILTERS_ON_DATE_RANGE'))).toBe(false);
    expect(isUnrecognizedFieldError(new Error('x'))).toBe(false);
  });

  it('regla de lanzamiento: sin fechas leídas dice «sin comprobar» con el error, nunca «todo bien»', () => {
    const TODAY = '2026-11-25';
    const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;
    const c = (over: Partial<CampaignIn> = {}): CampaignIn => ({ nativeId: '9', name: 'Nueva', status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: null, startDate: null, endDate: null, adSchedule: null, ...over });
    const input = (campaigns: CampaignIn[]): AccountInput => ({
      accountId: 'acc', name: 'Cuenta', status: 'ENABLED', currency: 'EUR', today: TODAY, hour: 12, now: new Date(`${TODAY}T11:00:00Z`), campaigns, budgets: [], daily: [],
      covered: new Set(Array.from({ length: 30 }, (_, i) => addDays(TODAY, -1 - i))), hourly: [], hourlyDays: new Set(), hourlyThrough: null, policies: [], landing: [], changes: [], conversions: [], actions: [], goal: null, health: { ...SANA }, t: { ...DEFAULT_THRESHOLDS }
    });
    const r = ruleLaunch(input([c({ datesError: 'Google no entiende una consulta [queryError.UNRECOGNIZED_FIELD]' })]));
    expect(r).toMatchObject({ outcome: 'no_comprobado', findings: [] });
    expect(r.reason).toMatch(/fechas de inicio.*UNRECOGNIZED_FIELD/);
    expect(ruleLaunch(input([c({ startDate: addDays(TODAY, -4) })])).outcome).not.toBe('no_comprobado');
  });
});

describe('ads D2: sonda de compatibilidad (puro)', () => {
  it('cubre todas las familias, las dos variantes de las fechas, y todo va con LIMIT 1', () => {
    const list = probeEntries('9990000001', new Date('2026-11-25T11:00:00Z'));
    expect(new Set(list.map((e) => e.family))).toEqual(new Set(['Q', 'AQ', 'TQ', 'SQ', 'PQ', 'DQ', 'WQ', 'RQ']));
    expect(list.map((e) => e.id)).toEqual(expect.arrayContaining(['campaign_dates:date', 'campaign_dates:date_time', 'campaigns', 'audit_automation', 'write_ad_urls', 'diag_conversion_lag']));
    expect(new Set(list.map((e) => e.id)).size).toBe(list.length);
    expect(list.length).toBeGreaterThanOrEqual(60);
    for (const e of list) expect(e.query.gaql, e.id).toMatch(/ LIMIT 1$/);
    expect(list.filter((e) => /LIMIT/.test(e.query.gaql.replace(/ LIMIT 1$/, '')))).toEqual([]); // nunca dos LIMIT
    expect(list.find((e) => e.id === 'customer_clients')?.target).toBe('mcc');
    expect(list.find((e) => e.id === 'campaigns')?.critical).toBe(true);
    expect(list.find((e) => e.id === 'campaign_dates:date')?.critical).toBe(false);
  });

  it('LIMIT 1 sustituye al que hubiera', () => {
    expect(withLimit1('SELECT a FROM b')).toBe('SELECT a FROM b LIMIT 1');
    expect(withLimit1('SELECT a FROM b ORDER BY a LIMIT 10000 ')).toBe('SELECT a FROM b ORDER BY a LIMIT 1');
  });

  it('resumen y variante preferida de las fechas', () => {
    const r = (id: string, ok: boolean | null): CompatResult => ({ id, key: id.split(':')[0], family: 'Q', affects: '', critical: false, ok, rows: false, error: null, googleCode: null });
    const s = summarizeProbe([r('campaign_dates:date', false), r('campaign_dates:date_time', true), r('x', null)]);
    expect(s).toEqual({ queries: 2, passed: 1, failed: 1, preferred: { campaign_dates: 'date_time' } });
    expect(summarizeProbe([r('campaign_dates:date', true), r('campaign_dates:date_time', true)]).preferred.campaign_dates).toBe('date');
    expect(preferredDatesVariant({ compat: { results: [], preferred: { campaign_dates: 'date_time' } } })).toBe('date_time');
    expect(preferredDatesVariant({})).toBe('date');
    expect(readCompat({ compat: 'basura' })).toBeNull();
  });
});

describe('ads D2: con el simulador y la base de datos real (cuenta de prueba)', () => {
  let tid = '';
  aroundAll(async (runSuite) => {
    const rollback = new Error('Fin de la prueba de compatibilidad');
    try {
      await db.transaction(async (tx) => {
        scope.tx = tx;
        const [t] = await tx.insert(tenants).values({ name: 'Prueba Google Ads D2', slug: `ads-test-d2-${randomUUID()}` }).returning();
        tid = t.id;
        await saveCredentials(tid, 'SIM', 'prueba');
        await saveGeneral(tid, { syncEnabled: true, historyMonths: 1 }, 'prueba');
        await runSuite();
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      scope.tx = null;
    }
  });
  /** La sonda no se repite en menos de un minuto: las pruebas envejecen la anterior. */
  const ageCompat = async () => {
    const c = readCompat((await store.getSettingsRow(tid))?.state);
    if (c) await patchSettingsState(tid, { compat: { ...c, at: '2000-01-01T00:00:00.000Z' } });
  };
  const usage = async () => (await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, pacificDay()))))[0]?.operations ?? 0;

  const probeJobs = async () => db.select().from(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.kind, PROBE_JOB)));

  it('al descubrir la primera cuenta se encola la sonda (lote 3A): la rama de error guarda el error literal y la variante de respaldo pasa', async () => {
    const before = await usage();
    await discoverAccounts(tid);
    // Ya no corre dentro de «descubrir»: queda un trabajo «ads.sonda» en la cola, y lo ejecuta el trabajador.
    expect((await probeJobs()).filter((j) => j.status === 'pendiente')).toHaveLength(1);
    const { db: observer } = await vi.importActual<typeof import('@/lib/db/drizzle')>('@/lib/db/drizzle');
    expect(await observer.select({ kind: jobs.kind }).from(jobs).where(eq(jobs.tenantId, tid))).toHaveLength(0);
    expect(readCompat((await store.getSettingsRow(tid))?.state)).toBeNull();
    await db.delete(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.kind, PROBE_JOB)));
    const run = await runProbeNow(tid, null, 'sistema (primera cuenta o versión nueva)');
    expect(run.ok).toBe(true);
    const compat = readCompat((await store.getSettingsRow(tid))?.state);
    expect(compat).not.toBeNull();
    expect(compat!).toMatchObject({ mode: 'sim', apiVersion: 'v26', complete: true, preferred: { campaign_dates: 'date_time' } });
    const byId = new Map(compat!.results.map((r) => [r.id, r]));
    expect(byId.get('campaign_dates:date')).toMatchObject({ ok: false, googleCode: 'queryError.UNRECOGNIZED_FIELD', error: expect.stringMatching(/campaign\.start_date/) });
    expect(byId.get('campaign_dates:date_time')).toMatchObject({ ok: true, rows: true });
    expect(compat!.results.filter((r) => r.critical && r.ok !== true)).toEqual([]); // las diarias, todas
    expect(compat!.failed).toBe(1);
    // Cada consulta cuenta en el cupo (más la lista de cuentas del descubrimiento).
    expect((await usage()) - before).toBeGreaterThanOrEqual(compat!.queries + 1);
    // Dos cuentas: la segunda (la de PMax) solo repite lo que pasó sin filas en la primera.
    expect(compat!.inProgress).toBe(false);
    // Un segundo descubrimiento con la misma versión no la vuelve a encolar.
    await discoverAccounts(tid);
    expect(await probeJobs()).toHaveLength(0);
  });

  it('la descarga usa la variante que pasó: estructura sana y fechas guardadas', async () => {
    const acc = (await store.listAccounts(tid, { trackedOnly: true })).find((a) => a.customerId === '9990000001')!;
    await syncStructure(tid, acc.id);
    const st = await store.getSyncState(tid, acc.id, 'estructura');
    expect(st).toMatchObject({ consecutiveFailures: 0, lastError: null });
    const camps = await db.select().from(adsCampaigns).where(eq(adsCampaigns.accountId, acc.id));
    expect(camps.length).toBeGreaterThan(0);
    expect(camps.every((c) => c.startDate && !(c.attrs as { datesError?: string }).datesError)).toBe(true);
  });

  it('aislamiento: si fallan las dos variantes de fechas y el estado de Smart Bidding, estructura y métricas siguen sanas', async () => {
    const acc = (await store.listAccounts(tid, { trackedOnly: true })).find((a) => a.customerId === '9990000001')!;
    const before = new Map((await db.select().from(adsCampaigns).where(eq(adsCampaigns.accountId, acc.id))).map((c) => [c.nativeId, c.startDate]));
    SIM_UNRECOGNIZED_FIELDS.push('campaign.start_date_time', 'campaign.bidding_strategy_system_status');
    try {
      const { conn } = await connectionFor(tid);
      await expect(runQueryVariants(conn!, acc.customerId, CAMPAIGN_DATES_VARIANTS.map((v) => Q.campaignDates(v)))).rejects.toMatchObject({ code: 'consulta', googleCode: 'queryError.UNRECOGNIZED_FIELD' });

      await syncStructure(tid, acc.id);
      expect(await store.getSyncState(tid, acc.id, 'estructura')).toMatchObject({ consecutiveFailures: 0, lastError: null });
      const camps = await db.select().from(adsCampaigns).where(eq(adsCampaigns.accountId, acc.id));
      // Se mantienen las fechas guardadas y cada campaña lleva el error literal.
      for (const c of camps.filter((x) => x.status !== 'REMOVED')) {
        expect(c.startDate).toBe(before.get(c.nativeId));
        expect((c.attrs as { datesError?: string }).datesError).toMatch(/UNRECOGNIZED_FIELD/);
      }
      // La regla de lanzamiento lo ve (desde la base) y dice «sin comprobar».
      const raw = await loadAccountRaw(acc.id, addDays(pacificDay(), -30), addDays(pacificDay(), -1), new Date(Date.now() - 86_400_000));
      expect(raw.campaigns.some((c) => c.datesError)).toBe(true);

      await syncMetrics(tid, acc.id);
      expect(await store.getSyncState(tid, acc.id, 'metricas')).toMatchObject({ consecutiveFailures: 0, lastError: null });
      const statuses = await db.select().from(adsCampaignStatusDaily).where(eq(adsCampaignStatusDaily.accountId, acc.id));
      expect(statuses.length).toBeGreaterThan(0);

      // Bajo demanda (lo que hace el botón de Ajustes): un clic justo después de otra sonda no lanza otra.
      await runProbeNow(tid, acc.id, 'prueba');
      expect(await queueProbeNow(tid, acc.id, 'prueba')).toMatchObject({ ok: false, error: expect.stringMatching(/espera un minuto/) });
      await ageCompat();
      // El botón la encola; un segundo clic con una en cola no encola otra.
      expect(await queueProbeNow(tid, acc.id, 'prueba')).toMatchObject({ ok: true });
      expect(await queueProbeNow(tid, acc.id, 'prueba')).toMatchObject({ ok: false, error: expect.stringMatching(/en cola o en marcha/) });
      await db.delete(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.kind, PROBE_JOB)));
      // La tabla dice qué falla y la variante preferida desaparece.
      const r = await runProbeNow(tid, acc.id, 'prueba');
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.state.results.filter((x) => x.ok === false).map((x) => x.id).sort()).toEqual(['campaign_bidding_status', 'campaign_dates:date', 'campaign_dates:date_time']);
        expect(r.state.preferred.campaign_dates).toBeNull();
        expect(r.state.by).toBe('prueba');
      }
    } finally {
      SIM_UNRECOGNIZED_FIELDS.splice(2);
    }
    // Vuelve a pasar: el error desaparece de las campañas.
    await syncStructure(tid, acc.id);
    const camps = await db.select().from(adsCampaigns).where(eq(adsCampaigns.accountId, acc.id));
    expect(camps.some((c) => (c.attrs as { datesError?: string }).datesError)).toBe(false);
  });

  it('P1-1: la segunda cuenta de la sonda se puede elegir (distinta de la primera y del modo actual)', async () => {
    const accs = (await store.listAccounts(tid, { simulated: true })).filter((a) => a.status === 'ENABLED');
    expect(accs.length).toBeGreaterThanOrEqual(2);
    const [a, b] = accs;
    const pick = await pickProbeAccounts(tid, true, a.id, new Date(), b.id);
    expect(pick?.first.id).toBe(a.id);
    expect(pick?.second?.id).toBe(b.id);
    // Igual a la primera o inexistente: no hay pareja.
    expect(await pickProbeAccounts(tid, true, a.id, new Date(), a.id)).toBeNull();
    expect(await pickProbeAccounts(tid, true, a.id, new Date(), '00000000-0000-0000-0000-000000000000')).toBeNull();
    // El botón valida antes de encolar.
    await ageCompat();
    expect(await queueProbeNow(tid, a.id, 'prueba', a.id)).toMatchObject({ ok: false, error: expect.stringMatching(/distinta de la primera/) });
    expect(await queueProbeNow(tid, null, 'prueba', b.id)).toMatchObject({ ok: false, error: expect.stringMatching(/primera cuenta/) });
    // Una sonda que dejó en cola una prueba anterior haría responder «ya hay una en cola» (prueba frágil, 14 dic).
    await db.delete(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.kind, PROBE_JOB)));
    expect(await queueProbeNow(tid, a.id, 'prueba', b.id)).toMatchObject({ ok: true });
    const [job] = (await probeJobs()).filter((j) => j.status === 'pendiente');
    expect(job.payload).toMatchObject({ accountId: a.id, secondAccountId: b.id });
    await db.delete(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.kind, PROBE_JOB)));
  });

  it('el cupo propio corta la sonda: queda incompleta y lo que falta, sin probar', async () => {
    const day = pacificDay();
    await db.update(adsApiUsage).set({ operations: 100_000 }).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    try {
      await ageCompat();
      const r = await runProbeNow(tid, null, 'prueba');
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.state.complete).toBe(false);
        expect(r.state.stoppedReason).toMatch(/tope propio/);
        expect(r.state.results.every((x) => x.ok === null)).toBe(true);
      }
    } finally {
      await db.update(adsApiUsage).set({ operations: 0 }).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    }
    const sync = await db.select().from(adsSyncState).where(eq(adsSyncState.tenantId, tid));
    expect(sync.length).toBeGreaterThan(0);
  });
});
