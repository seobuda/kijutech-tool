// Módulo Google Ads · lote 3A «Cupo y descarga» (29 nov 2026; docs/ads/PLAN-HASTA-CUENTA-REAL.md R1, R2, R3, R5, R7, R8
// y N4). Todo en modo simulado y con cuentas de prueba propias que se borran al terminar:
//  - puro: clases y techos, tipo de trabajo por consulta, previsión del día, ventana tras el reinicio del cupo y pasadas de
//    métricas con los cambios de hora (de Madrid y del Pacífico), tramos del repaso y tiempo máximo por petición;
//  - el PRIMER DÍA con 25 cuentas y un tope propio de 2.500: la vigilancia de la mañana cabe entera y lo aplazable
//    (histórico antiguo, un bucle de reintentos) se aplaza;
//  - un rechazo no cuenta (R8), y el desglose por clase cuadra con el total;
//  - un corte a mitad del histórico (por su tope) se retoma sin duplicar filas ni repetir tramos hechos;
//  - la sonda cortada por el cupo sigue desde donde se quedó;
//  - la versión mínima de respaldo de las métricas, el repaso de conversiones tardías y las cuentas reales sin seguir.
import { quietAdsTenant } from './mocks/ads-quiet';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, between, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsApiUsage, adsCampaigns, adsDailyCampaign, adsDailyCoverage, adsSyncState, jobs, jobSchedules, tenants } from '@/lib/db/schema';
import { AdsApiError, requestSignal, runQuery, type AdsConnection, type QueryOpts } from '@/lib/ads/client';
import {
  activationCost,
  classCap,
  dueMetricSlot,
  firstRunInQuotaWindow,
  forecastDay,
  kindForQuery,
  KIND_CLASS,
  quotaDayBounds,
  readByKind,
  REGIME_TOTAL_PER_ACCOUNT,
  rejectionMessage,
  type QuotaKind
} from '@/lib/ads/quota';
import { problemsText, waitsForQuota } from '@/lib/ads/glossary';
import { addDays, pacificDay, structureIsFresh, structureNeedsRetry, zonedParts } from '@/lib/ads/rules';
import { connectionFor, saveCredentials, saveGeneral } from '@/lib/ads/settings';
import { ADS_JOB, repasoRanges, syncHistoryChunk, syncMetrics, syncRepaso, syncSchedules } from '@/lib/ads/sync';
import { probeEntries, readCompat, runProbeNow } from '@/lib/ads/compat';
import { patchSettingsState } from '@/lib/ads/findings-store';
import { parseCampaignDaily, Q, type AdsQuery } from '@/lib/ads/queries';
import { SIM_UNRECOGNIZED_FIELDS, simQuery } from '@/lib/ads/sim';
import * as store from '@/lib/ads/store';

describe('ads 3A: clases de cupo (puro)', () => {
  it('techos por clase y tipo de trabajo deducido de la consulta', () => {
    expect([classCap(2500, 'vigilancia'), classCap(2500, 'diaria'), classCap(2500, 'fondo')]).toEqual([2500, 2125, 1500]);
    expect(classCap(0, 'fondo')).toBe(1);
    const k = (key: string) => kindForQuery(key);
    expect([k('campaign_hourly'), k('campaign_daily'), k('change_events'), k('customer_clients'), k('campaigns')]).toEqual(['latido', 'metricas', 'cambios', 'descubrir', 'estructura']);
    expect([k('audit_networks'), k('terms_daily'), k('signal_calls'), k('plan_ads'), k('diag_conversion_lag'), k('write_campaigns')]).toEqual(['auditoria', 'terminos', 'senales', 'planificacion', 'diagnostico', 'escritura']);
    // Las lecturas de la escritura (pausa de emergencia) son vigilancia: su reserva propia no se recorta.
    expect([KIND_CLASS.escritura, KIND_CLASS.latido, KIND_CLASS.estructura, KIND_CLASS.historico, KIND_CLASS.sonda]).toEqual(['vigilancia', 'vigilancia', 'diaria', 'fondo', 'fondo']);
    expect(readByKind({ vigilancia: { latido: 3, raro: 9 }, otra: { x: 1 }, aplazadas: { historico: '2' } })).toEqual({ vigilancia: { latido: 3 }, aplazadas: { historico: 2 } });
  });

  it('no extrapola la auditoría de la mañana como si se repitiera cada hora',()=>{
    const now=new Date('2026-12-18T10:00:00Z');
    const f=forecastDay({now,budget:6500,used:890,trackedAccounts:29,
      byKind:{vigilancia:{latido:79},diaria:{auditoria:342,planificacion:210,terminos:86,repaso:57,senales:38,estructura:12},fondo:{sonda:66}}});
    expect(f.atThisPace).toBe(1759);
    expect(f.projected).toBeGreaterThanOrEqual(f.used);
    expect(f.projected).toBeLessThan(6500);
    expect(f.verdict).toBe('holgado');
  });

  it('previsión del día: holgado, justo y no cabe (estimación con el régimen de las cuentas seguidas)', () => {
    const now = new Date('2026-11-29T20:00:00Z'); // 12:00 del Pacífico: medio día de cupo
    const f = (used: number, tracked: number) => forecastDay({ now, budget: 2500, used, byKind: { vigilancia: { latido: used } }, trackedAccounts: tracked });
    expect(f(200, 2).verdict).toBe('holgado');
    expect(f(1200, 25)).toMatchObject({ verdict: 'justo', elapsed: 0.5, morningReserve: 375 });
    expect(f(2000, 25).verdict).toBe('no_cabe');
    expect(f(1000, 25).projected).toBe(Math.round(1000 + 25 * REGIME_TOTAL_PER_ACCOUNT * 0.5));
    expect(f(10, 0).unclassified).toBe(0);
    // Régimen por cuenta contado en el código el 24 dic, con el detalle por grupo, palabra y anuncio (antes faltaba).
    expect(REGIME_TOTAL_PER_ACCOUNT).toBeGreaterThanOrEqual(95);
    expect(REGIME_TOTAL_PER_ACCOUNT).toBeLessThanOrEqual(105);
    expect(activationCost(37)).toMatchObject({ regime: REGIME_TOTAL_PER_ACCOUNT, deferrable: 24 });
  });

  it('cambio de hora: el día del cupo y la ventana de las 09:15 siguen a la medianoche del Pacífico', () => {
    const madrid = (d: Date) => zonedParts(d, 'Europe/Madrid');
    const hm = (d: Date) => `${String(madrid(d).hour).padStart(2, '0')}:${String(madrid(d).minute).padStart(2, '0')}`;
    // Invierno en los dos sitios: el cupo se reinicia a las 09:00 de Madrid.
    expect(pacificDay(new Date('2026-11-29T07:59:59Z'))).toBe('2026-11-28');
    expect(pacificDay(new Date('2026-11-29T08:00:00Z'))).toBe('2026-11-29');
    expect(hm(quotaDayBounds(new Date('2026-11-29T12:00:00Z')).start)).toBe('09:00');
    expect(hm(firstRunInQuotaWindow(new Date('2026-11-29T05:00:00Z'), 0))).toBe('09:15');
    expect(hm(firstRunInQuotaWindow(new Date('2026-11-29T05:00:00Z'), 179))).toBe('12:14');
    // Semanas de desfase (EE. UU. ya cambió y Europa aún no, o al revés): el cupo se reinicia a las 08:00 de Madrid.
    expect(hm(quotaDayBounds(new Date('2026-03-10T12:00:00Z')).start)).toBe('08:00');
    expect(hm(firstRunInQuotaWindow(new Date('2026-03-10T03:00:00Z'), 0))).toBe('08:15');
    expect(hm(quotaDayBounds(new Date('2026-10-27T12:00:00Z')).start)).toBe('08:00');
    // Día de 23 horas en el Pacífico (8 mar 2026): el día del cupo mide lo que mide.
    const b = quotaDayBounds(new Date('2026-03-08T18:00:00Z'));
    expect((b.end.getTime() - b.start.getTime()) / 3_600_000).toBe(23);
    // Dentro de la ventana: si su minuto ya pasó, ahora; fuera, la de mañana.
    const inside = new Date('2026-11-29T09:00:00Z');
    expect(firstRunInQuotaWindow(inside, 0).getTime()).toBe(inside.getTime());
    expect(firstRunInQuotaWindow(inside, 120).toISOString()).toBe('2026-11-29T10:15:00.000Z');
    expect(firstRunInQuotaWindow(new Date('2026-11-29T12:00:00Z'), 0).toISOString()).toBe('2026-11-30T08:15:00.000Z');
  });

  it('cambio de hora: las tres pasadas de métricas salen una vez al día, también los domingos del cambio', () => {
    for (const [from, to] of [
      ['2026-10-24T22:30:00Z', '2026-10-26T21:00:00Z'],
      ['2026-03-28T23:30:00Z', '2026-03-30T20:00:00Z']
    ]) {
      const done: Record<string, string> = {};
      const fired: string[] = [];
      for (let t = Date.parse(from); t <= Date.parse(to); t += 5 * 60_000) {
        const slot = dueMetricSlot(new Date(t), done);
        if (slot) {
          done[slot.key] = slot.date;
          fired.push(`${slot.date} ${slot.key}`);
        }
      }
      const days = [...new Set(fired.map((x) => x.slice(0, 10)))];
      expect(days.length, from).toBe(2);
      for (const d of days) expect(fired.filter((x) => x.startsWith(d)).map((x) => x.slice(11)), `${from} ${d}`).toEqual(['manana', 'mediodia', 'tarde']);
    }
    // Servidor parado por la mañana: a las 14:00 solo sale la de mediodía, y la de la mañana ya no sale ese día.
    const done: Record<string, string> = {};
    const s = dueMetricSlot(new Date('2026-11-30T13:00:00Z'), done);
    expect(s).toEqual({ key: 'mediodia', date: '2026-11-30' });
    done.mediodia = s!.date;
    expect(dueMetricSlot(new Date('2026-11-30T13:30:00Z'), done)).toBeNull();
  });

  it('estructura: una pasada aplazada por cupo se repite al cambiar el día de cupo, no 24 h después', () => {
    const madrid = (dia: number, hora: string) => new Date(`2026-12-${String(dia).padStart(2, '0')}T${hora}:00+01:00`);
    // El caso real: última buena el 17 a las 07:57 y, desde entonces, cada día un intento a las 07:57 con el cupo gastado.
    const alicante = { lastOkAt: madrid(17, '07:57'), lastAttemptAt: madrid(24, '07:57') };
    expect(structureNeedsRetry(alicante, madrid(24, '08:30'))).toBe(false); // mismo día de cupo: aún no hay
    expect(structureNeedsRetry(alicante, madrid(24, '09:00'))).toBe(true); // recién reiniciado
    // Simulación de una semana con el cupo agotado de 02:00 a 09:00: nunca pasa de 28 h sin una buena.
    let st: { lastOkAt: Date; lastAttemptAt: Date } = { lastOkAt: madrid(10, '07:57'), lastAttemptAt: madrid(10, '07:57') };
    let peor = 0;
    for (let t = madrid(10, '08:00').getTime(); t < madrid(17, '12:00').getTime(); t += 3_600_000) {
      const now = new Date(t);
      const hora = zonedParts(now, 'Europe/Madrid').hour;
      if (hora === 8 || structureNeedsRetry(st, now)) st = hora >= 2 && hora < 9 ? { ...st, lastAttemptAt: now } : { lastOkAt: now, lastAttemptAt: now };
      peor = Math.max(peor, (t - st.lastOkAt.getTime()) / 3_600_000);
    }
    expect(peor).toBeLessThanOrEqual(28);
  });

  it('estructura: fallos, trabajos perdidos y pasadas que sobran', () => {
    const now = new Date('2026-12-24T18:00:00Z');
    const hace = (h: number) => new Date(now.getTime() - h * 3_600_000);
    expect(structureNeedsRetry({ lastOkAt: hace(24.5), lastAttemptAt: hace(24.5) }, now)).toBe(false); // la de hoy va con su margen
    expect(structureNeedsRetry({ lastOkAt: hace(30), lastAttemptAt: hace(30) }, now)).toBe(true); // el trabajo murió sin anotar nada
    expect(structureNeedsRetry({ lastOkAt: hace(26), lastAttemptAt: hace(2) }, now)).toBe(false);
    expect(structureNeedsRetry({ lastOkAt: hace(30), lastAttemptAt: hace(6) }, now)).toBe(true);
    expect(structureNeedsRetry({ lastOkAt: null, lastAttemptAt: hace(7) }, now)).toBe(true);
    expect(structureNeedsRetry(null, now)).toBe(false); // recién dada de alta: su primera pasada ya está puesta
    expect(structureIsFresh({ lastOkAt: hace(5), lastAttemptAt: hace(5) }, now)).toBe(true);
    expect(structureIsFresh({ lastOkAt: hace(7), lastAttemptAt: hace(1) }, now)).toBe(false);
    expect(structureIsFresh(null, now)).toBe(false);
  });

  it('la pantalla dice que es el cupo, y no solo «atrasada»', () => {
    const cupo = rejectionMessage(2500, 'diaria', null);
    const f = (source: string, health: string, lastError: string | null) => ({ source, label: source, health, lastError });
    // El motivo se dice una vez para todo lo que espera al cupo, y lo caído va primero.
    expect(problemsText([f('metricas', 'atrasada', cupo), f('cambios', 'atrasada', cupo)])).toEqual(['Aplazado por el cupo diario: métricas, cambios']);
    expect(problemsText([f('estructura', 'atrasada', cupo), f('cambios', 'atrasada', null), f('metricas', 'caida', 'Google Ads no responde ahora mismo; se reintenta solo.')])).toEqual([
      'Descarga caída: métricas', 'Descarga atrasada: cambios', 'Aplazado por el cupo diario: configuración'
    ]);
    expect(problemsText([f('metricas', 'sin_datos', null)])).toEqual(['Sin datos: métricas']);
    expect(problemsText([])).toEqual([]);
    // Tres fallos y después un aplazamiento por cupo: la nota pisa el error, pero la fuente sigue caída y así se dice.
    const tapada = { health: 'caida', lastError: rejectionMessage(2500, 'diaria', null) };
    expect(problemsText([{ source: 'metricas', label: 'métricas diarias', ...tapada }])).toEqual(['Descarga caída: métricas']);
    expect(waitsForQuota(tapada)).toBe(false);
  });

  it('repaso: semanal de −45 a −11 y, una vez al mes, de −90 a −46', () => {
    expect(repasoRanges('2026-11-29', null)).toEqual({ weekly: { from: '2026-10-15', to: '2026-11-18' }, deep: { from: '2026-08-31', to: '2026-10-14' }, month: '2026-11' });
    expect(repasoRanges('2026-11-29', '2026-11').deep).toBeNull();
    expect(repasoRanges('2026-12-01', '2026-11').deep).not.toBeNull();
  });

  it('R3: cada petición tiene su tiempo máximo aunque el trabajo pase su propia señal', async () => {
    const job = new AbortController();
    const s = requestSignal(job.signal, 30);
    expect(s.aborted).toBe(false);
    await new Promise((r) => setTimeout(r, 60));
    expect(s.aborted).toBe(true);
    expect(job.signal.aborted).toBe(false);
    const job2 = new AbortController();
    const s2 = requestSignal(job2.signal, 60_000);
    job2.abort();
    expect(s2.aborted).toBe(true);
  });
});

describe('ads 3A: con el simulador y la base de datos real', () => {
  const SLUG = 'ads-test-3a-cupo';
  let tid = '';
  let conn: AdsConnection;
  let accountId = '';
  const CID = '9990000001';
  const cleanup = async () => {
    const [t] = await db.select().from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(tenants).where(eq(tenants.id, t.id));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads 3A cupo', slug: SLUG }).returning();
    tid = t.id;
    await saveCredentials(tid, 'SIM', 'prueba');
    await saveGeneral(tid, { historyMonths: 12 }, 'prueba');
    // Las cuentas se dan de alta a mano (sin «descubrir»): así no se encola nada que pueda tomar otro trabajador.
    for (const id of ['9990000001', '9990000004']) {
      await store.upsertAccount(tid, { customerId: id, name: `SIM ${id}`, currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: true });
    }
    accountId = (await store.listAccounts(tid)).find((a) => a.customerId === CID)!.id;
    conn = (await connectionFor(tid)).conn!;
  });
  afterAll(async () => {
    SIM_UNRECOGNIZED_FIELDS.splice(2);
    await cleanup();
  });
  const usageOf = async (day: string) => {
    const [r] = await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    return { operations: r?.operations ?? 0, byKind: readByKind(r?.byKind) };
  };

  it('cuentas reales nuevas: sin seguir (se activan en Ajustes); simuladas, seguidas', async () => {
    const real = await store.upsertAccount(tid, { customerId: '1234567890', name: 'Real', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: false });
    expect(real).toMatchObject({ created: true, account: { tracked: false } });
    // Pausada y reactivada en Google: una real tampoco vuelve a seguirse sola.
    await store.upsertAccount(tid, { customerId: '1234567890', name: 'Real', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'SUSPENDED', isTest: false, simulated: false });
    expect((await store.upsertAccount(tid, { customerId: '1234567890', name: 'Real', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: false })).account.tracked).toBe(false);
    expect((await store.listAccounts(tid)).find((a) => a.customerId === CID)?.tracked).toBe(true);
  });

  it('PRIMER DÍA con 25 cuentas y un tope propio ajustado (2.500): la vigilancia de la mañana cabe entera y lo aplazable se aplaza', async () => {
    // Un día de cupo propio, lejos de los demás (2030-01-15 del Pacífico: de las 09:00 de Madrid a las 09:00 del 16).
    const at = (madrid: string) => new Date(`${madrid}+01:00`);
    const day = pacificDay(at('2030-01-15T10:00:00'));
    expect(day).toBe('2030-01-15');
    const NOBODY = '9990000077'; // el simulador responde vacío a una cuenta que no existe: solo se mide el cupo
    const log: { kind: QuotaKind; ok: boolean }[] = [];
    const ask = async (when: string, q: AdsQuery, opts: QueryOpts = {}) => {
      try {
        await runQuery(conn, NOBODY, q, { ...opts, now: at(when) });
        log.push({ kind: opts.kind ?? kindForQuery(q.key), ok: true });
        return true;
      } catch (e) {
        if (!(e instanceof AdsApiError) || e.code !== 'cupo_propio') throw e;
        log.push({ kind: opts.kind ?? kindForQuery(q.key), ok: false });
        return false;
      }
    };
    const fake = (key: string): AdsQuery => ({ key: key as AdsQuery['key'], gaql: 'SELECT campaign.id FROM campaign', params: {} });
    const D = (from: string) => Q.campaignDaily(from, from);
    const N = 25;
    // 09:00 · Se activan las 25 cuentas: estructura y un primer trozo del histórico (diaria); el antiguo, de fondo con su tope.
    for (let a = 0; a < N; a++) {
      for (let i = 0; i < 12; i++) await ask('2030-01-15T09:05:00', Q.customer());
      for (let i = 0; i < 6; i++) await ask('2030-01-15T09:06:00', D('2029-10-01'), { kind: 'historico_reciente' });
      for (let c = 0; c < 11; c++) if (!(await ask('2030-01-15T09:07:00', D('2028-01-01'), { kind: 'historico', kindCap: 300 }))) break;
    }
    // 09:15-12:15 · Primera auditoría, planificación, términos y señales (diaria).
    for (let a = 0; a < N; a++) {
      for (let i = 0; i < 14; i++) await ask('2030-01-15T10:00:00', fake('audit_campaigns'));
      for (let i = 0; i < 13; i++) await ask('2030-01-15T11:00:00', fake('plan_ads'));
      for (let i = 0; i < 4; i++) await ask('2030-01-15T11:30:00', fake('terms_keywords'));
      for (let i = 0; i < 2; i++) await ask('2030-01-15T12:00:00', fake('signal_lead_forms'));
    }
    // El día: latido de 09:00 a 23:00, métricas a las 13:00 y 19:00, cambios cada 6 h.
    for (let h = 9; h < 23; h++) for (let a = 0; a < N; a++) await ask(`2030-01-15T${String(h).padStart(2, '0')}:10:00`, Q.campaignHourly('2030-01-15'));
    for (const hh of ['13', '19']) for (let a = 0; a < N; a++) for (const q of [D('2030-01-15'), Q.conversionDaily('2030-01-15', '2030-01-15'), Q.customerDaily('2030-01-15', '2030-01-15'), Q.campaignStatus(), Q.campaignBiddingStatus()]) await ask(`2030-01-15T${hh}:05:00`, q);
    for (const hh of ['12', '18']) for (let a = 0; a < N; a++) await ask(`2030-01-15T${hh}:20:00`, Q.changeEvents('2030-01-15 00:00:00', '2030-01-15 12:00:00'));
    // 03:00 · Algo se desboca de noche: reintentos de un trabajo diario y el histórico que vuelve a intentarlo.
    const nightFrom = log.length;
    for (let i = 0; i < 400; i++) await ask('2030-01-16T03:00:00', fake('audit_networks'));
    for (let i = 0; i < 50; i++) await ask('2030-01-16T03:30:00', D('2028-01-01'), { kind: 'historico', kindCap: 300 });
    for (let i = 0; i < 30; i++) await ask('2030-01-16T04:00:00', fake('audit_campaigns'), { cls: 'fondo' });
    const night = log.slice(nightFrom);
    const beforeMorning = (await usageOf(day)).operations;
    // 06:30-09:00 · La vigilancia de la mañana: métricas, cambios y latidos de las 07:00 y 08:00, todo de las 25.
    const morning: boolean[] = [];
    for (let a = 0; a < N; a++) for (const q of [D('2030-01-16'), Q.conversionDaily('2030-01-16', '2030-01-16'), Q.customerDaily('2030-01-16', '2030-01-16'), Q.campaignStatus(), Q.campaignBiddingStatus(), Q.changeEvents('2030-01-16 00:00:00', '2030-01-16 06:30:00')]) morning.push(await ask('2030-01-16T06:31:00', q));
    for (const hh of ['07', '08']) for (let a = 0; a < N; a++) morning.push(await ask(`2030-01-16T${hh}:05:00`, Q.campaignHourly('2030-01-16')));

    const u = await usageOf(day);
    const vig = log.filter((l) => KIND_CLASS[l.kind] === 'vigilancia');
    // Lo crítico cabe: ni una consulta de vigilancia rechazada en todo el día, tampoco la mañana.
    expect(vig.filter((l) => !l.ok)).toEqual([]);
    expect(morning.every(Boolean)).toBe(true);
    // El primer día con 25 cuentas no cabe entero (plan R2): lo diario llegó a su techo de día y de noche no pasó nada
    // aplazable; lo que quedaba bastó para la mañana.
    expect(night.filter((l) => l.ok)).toEqual([]);
    expect(log.filter((l) => KIND_CLASS[l.kind] !== 'vigilancia' && !l.ok).length).toBeGreaterThan(0);
    expect(2500 - beforeMorning).toBeGreaterThanOrEqual(morning.length);
    expect(u.operations).toBeLessThanOrEqual(2500);
    // Lo aplazable se aplaza: el histórico antiguo para en su tope (300) y el bucle de la noche se corta.
    expect(u.byKind.fondo?.historico ?? 0).toBeLessThanOrEqual(300);
    expect(u.byKind.aplazadas?.historico ?? 0).toBeGreaterThan(0);
    expect(u.byKind.aplazadas?.auditoria ?? 0).toBeGreaterThan(300);
    // R8: los rechazos no cuentan y el desglose cuadra con el total.
    const classified = ['vigilancia', 'diaria', 'fondo'].reduce((s, c) => s + Object.values(u.byKind[c as 'vigilancia'] ?? {}).reduce((a, b) => a + (b ?? 0), 0), 0);
    expect(classified).toBe(u.operations);
    expect(log.filter((l) => l.ok).length).toBe(u.operations);
    // El rechazo del histórico dice que es su tope; el del bucle, que lo diario se reserva para la vigilancia.
    await expect(runQuery(conn, NOBODY, D('2028-01-01'), { now: at('2030-01-16T05:00:00'), kind: 'historico', kindCap: 300 })).rejects.toThrow(/tope propio/);
    await expect(runQuery(conn, NOBODY, fake('audit_networks'), { now: at('2030-01-16T05:00:00') })).rejects.toThrow(/85 % del tope propio/);
  }, 180_000);

  it('un corte a mitad del histórico (su tope del día) se retoma sin duplicar filas ni repetir tramos', async () => {
    const today = zonedParts(new Date(), 'Europe/Madrid').date;
    const day = pacificDay();
    await patchSettingsState(tid, { historyOpsPerDay: 4 });
    await saveGeneral(tid, { historyMonths: 24 }, 'prueba');
    const results: Record<string, unknown>[] = [];
    for (let i = 0; i < 10; i++) {
      const r = (await syncHistoryChunk(tid, accountId)) as Record<string, unknown>;
      results.push(r);
      if (r.done || r.skipped) break;
    }
    // Cinco tramos recientes (14 meses, diaria), uno antiguo entero (3 de 4) y el siguiente cortado tras su primera consulta.
    const cut = results[results.length - 1];
    expect(cut.skipped).toMatch(/Histórico antiguo: ya ha gastado hoy sus 4 operaciones/);
    let cursor = (await store.getSyncState(tid, accountId, 'historico'))!.cursor as { chunks: number; done?: boolean; oldest: string; nextTo: string };
    expect(cursor.chunks).toBe(6);
    expect(cursor.done).toBe(false);
    let u = await usageOf(day);
    expect(u.byKind.diaria?.historico_reciente).toBe(15);
    expect(u.byKind.fondo?.historico).toBe(4);
    expect(u.byKind.aplazadas?.historico).toBeGreaterThanOrEqual(1);
    // Se retoma (otro día o con más tope): el tramo cortado se repite entero, los hechos no.
    await patchSettingsState(tid, { historyOpsPerDay: 100 });
    for (let i = 0; i < 10; i++) {
      const r = (await syncHistoryChunk(tid, accountId)) as Record<string, unknown>;
      if (r.done || r.skipped) break;
    }
    cursor = (await store.getSyncState(tid, accountId, 'historico'))!.cursor as typeof cursor;
    expect(cursor.done).toBe(true);
    u = await usageOf(day);
    expect(u.byKind.fondo?.historico).toBe(4 + 3 * (cursor.chunks - 6));
    // Sin duplicados ni huecos: las filas guardadas son exactamente las que da el simulador para todo el tramo.
    const latest = addDays(today, -10);
    const expected = parseCampaignDaily(simQuery(CID, Q.campaignDaily(cursor.oldest, latest), new Date()));
    const saved = await db.select().from(adsDailyCampaign).where(and(eq(adsDailyCampaign.accountId, accountId), between(adsDailyCampaign.day, cursor.oldest, latest)));
    expect(saved.length).toBe(expected.length);
    const coverage = await db.select().from(adsDailyCoverage).where(and(eq(adsDailyCoverage.accountId, accountId), between(adsDailyCoverage.day, cursor.oldest, latest)));
    expect(new Set(coverage.map((c) => c.day)).size).toBe(coverage.length);
    expect(coverage.length).toBe((Date.parse(latest) - Date.parse(cursor.oldest)) / 86_400_000 + 1);
  }, 120_000);

  it('la sonda cortada por el cupo sigue desde donde se quedó, sin repetir lo probado', async () => {
    const day = pacificDay();
    // La segunda cuenta es la de más gasto en Performance Max (Reformas en el simulador): necesita sus métricas.
    const pmax = (await store.listAccounts(tid)).find((a) => a.customerId === '9990000004')!;
    await syncMetrics(tid, pmax.id);
    const entries = probeEntries(CID, new Date()).length;
    const fondoCap = classCap(conn.dailyOpsBudget, 'fondo');
    const [row] = await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    const realOps = row.operations;
    // Que solo quepan 20 consultas de fondo.
    await db.update(adsApiUsage).set({ operations: fondoCap - 20 }).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    const first = await runProbeNow(tid, accountId, 'prueba');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state).toMatchObject({ complete: false, inProgress: false, queries: 20, stoppedReason: expect.stringMatching(/60 % del tope propio/) });
    const sondaBefore = (await usageOf(day)).byKind.fondo?.sonda ?? 0;
    await db.update(adsApiUsage).set({ operations: realOps }).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    const second = await runProbeNow(tid, accountId, 'prueba');
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.state).toMatchObject({ complete: true, queries: entries });
    expect(second.state.startedAt).toBe(first.state.startedAt);
    const secondPass = second.state.results.filter((r) => r.second).length;
    // Solo lo que faltaba, más lo que se repitió en la segunda cuenta (lo que pasó sin filas en la primera).
    expect(((await usageOf(day)).byKind.fondo?.sonda ?? 0) - sondaBefore).toBe(entries - 20 + secondPass);
    expect(second.state.secondCustomerId).toBeTruthy();
    expect(readCompat((await store.getSettingsRow(tid))?.state)?.complete).toBe(true);
  }, 120_000);

  it('R7: si Google rechaza un campo de las métricas, entra la versión mínima, se anota y al día siguiente se vuelve a probar la completa', async () => {
    const day = pacificDay();
    const metricas = async () => (await usageOf(day)).byKind.vigilancia?.metricas ?? 0;
    SIM_UNRECOGNIZED_FIELDS.push('metrics.search_impression_share');
    try {
      let before = await metricas();
      await syncMetrics(tid, accountId);
      expect((await metricas()) - before).toBe(6); // la completa (rechazada) + la mínima + 4
      expect(await store.getSyncState(tid, accountId, 'metricas')).toMatchObject({ consecutiveFailures: 0, lastError: null, cursor: expect.objectContaining({ minimal_campaign_daily: day, minimal_conversion_daily: null }) });
      expect(((await store.getSettingsRow(tid))?.state as { minimalQueries?: Record<string, string> }).minimalQueries).toEqual({ campaign_daily: day });
      // El mismo día ya no se gasta la completa en cada pasada.
      before = await metricas();
      await syncMetrics(tid, accountId);
      expect((await metricas()) - before).toBe(5);
    } finally {
      SIM_UNRECOGNIZED_FIELDS.splice(2);
    }
    // Al día siguiente se prueba la completa primero; si pasa, se quita la marca.
    const tomorrow = new Date(Date.now() + 86_400_000);
    await syncMetrics(tid, accountId, { now: tomorrow });
    expect(((await store.getSettingsRow(tid))?.state as { minimalQueries?: Record<string, string> }).minimalQueries).toEqual({});
    expect((await store.getSyncState(tid, accountId, 'metricas'))!.cursor).toMatchObject({ minimal_campaign_daily: null });
    // Tres pasadas al día: la fuente se da por atrasada a las 16 h.
    expect((await store.getSyncState(tid, accountId, 'metricas'))!.expectedEveryMinutes).toBe(480);
    // Con la variante mínima, lo que no trae (null) no borra lo ya guardado y las cuotas se fusionan (revisor).
    const [row] = await db.select().from(adsDailyCampaign).where(eq(adsDailyCampaign.accountId, accountId)).limit(1);
    const ids = new Map([[(await db.select().from(adsCampaigns).where(eq(adsCampaigns.id, row.campaignId)))[0].nativeId, row.campaignId]]);
    const nativeId = [...ids.keys()][0];
    const base = { nativeId, name: null, status: null, channelType: null, day: row.day, cost: 1, impressions: 10, clicks: 2, ext: {} };
    await store.upsertDailyCampaign(tid, accountId, [{ ...base, conversions: 1, conversionsValue: 50, allConversions: 2, conversionsByConvDate: 1, ext: { searchImpressionShare: 0.4 } }], ids);
    await store.upsertDailyCampaign(tid, accountId, [{ ...base, cost: 3, conversions: 2, conversionsValue: null, allConversions: null, conversionsByConvDate: null }], ids, true);
    const [after] = await db.select().from(adsDailyCampaign).where(eq(adsDailyCampaign.id, row.id));
    expect(after).toMatchObject({ cost: '3.00', conversions: '2.0000', conversionsValue: '50.00', allConversions: '2.0000', conversionsByConvDate: '1.0000', ext: { searchImpressionShare: 0.4 } });
  }, 60_000);

  it('R5: el repaso vuelve a pedir −45 a −11 (y una vez al mes −90 a −46) como «diaria» y guarda cuánto cambió', async () => {
    const day = pacificDay();
    const before = (await usageOf(day)).byKind.diaria?.repaso ?? 0;
    const r1 = (await syncRepaso(tid, accountId)) as { ranges: number; convDelta: number };
    expect(r1.ranges).toBe(2);
    expect(typeof r1.convDelta).toBe('number');
    const r2 = (await syncRepaso(tid, accountId)) as { ranges: number };
    expect(r2.ranges).toBe(1);
    expect(((await usageOf(day)).byKind.diaria?.repaso ?? 0) - before).toBe(9);
    const cur = (await store.getSyncState(tid, accountId, 'metricas'))!.cursor as { repaso?: { deepMonth: string; ranges: unknown[] } };
    expect(cur.repaso?.deepMonth).toBe(zonedParts(new Date(), 'Europe/Madrid').date.slice(0, 7));
    expect(cur.repaso?.ranges).toHaveLength(1);
    // Aplazado por cupo: no espera una semana, se reprograma para la ventana del próximo reinicio (revisor).
    const [u] = await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    await db.update(adsApiUsage).set({ operations: 100_000 }).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
    try {
      const r3 = (await syncRepaso(tid, accountId)) as { skipped?: string; ranges: number };
      expect(r3).toMatchObject({ ranges: 0, skipped: expect.stringMatching(/tope propio/) });
      const queued = await db.select().from(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.dedupeKey, `${ADS_JOB.repaso}:${accountId}:aplazado`)));
      expect(queued).toHaveLength(1);
      expect(queued[0].runAt.getTime()).toBeGreaterThan(Date.now());
    } finally {
      await db.update(adsApiUsage).set({ operations: u.operations }).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, day)));
      await db.delete(jobs).where(eq(jobs.tenantId, tid));
    }
  }, 60_000);

  it('procesos: las métricas van por reloj (sin programación periódica) y lo diario pesado arranca en la ventana del cupo', async () => {
    await saveGeneral(tid, { syncEnabled: true }, 'prueba');
    await quietAdsTenant(tid); // sin el trabajador local en paralelo (tests/mocks/ads-quiet.ts)
    try {
      await syncSchedules(tid);
      const rows = await db.select().from(jobSchedules).where(and(eq(jobSchedules.tenantId, tid), eq(jobSchedules.scopeId, accountId)));
      const by = new Map(rows.map((r) => [r.processKey, r]));
      expect(by.has(ADS_JOB.sincronizar)).toBe(false);
      expect(by.get(ADS_JOB.repaso)?.everyMinutes).toBe(10080);
      for (const k of [ADS_JOB.auditar, ADS_JOB.terminos, ADS_JOB.senales, ADS_JOB.planificar, ADS_JOB.repaso]) {
        const next = by.get(k)!.nextRunAt;
        // Dentro de las 3 horas que siguen al reinicio del cupo (00:15-03:15 del Pacífico).
        const minutes = (next.getTime() - quotaDayBounds(next).start.getTime()) / 60_000;
        expect(minutes >= 15 && minutes < 195, `${k} ${next.toISOString()}`).toBe(true);
      }
      // Una cuenta recién seguida tiene su pasada de métricas ya, sin esperar al reloj (revisor).
      expect(await db.select().from(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.dedupeKey, `${ADS_JOB.sincronizar}:${accountId}:alta`)))).toHaveLength(1);
      // Cuenta nueva: la estructura y los cambios salen en minutos, y las búsquedas y la auditoría tienen una pasada suelta.
      for (const k of [ADS_JOB.estructura, ADS_JOB.cambios]) expect(by.get(k)!.nextRunAt.getTime(), k).toBeLessThan(Date.now() + 7 * 60_000);
      const sueltos = await db.select().from(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.scopeId, accountId)));
      for (const k of [ADS_JOB.terminos, ADS_JOB.auditar]) expect(sueltos.find((j) => j.dedupeKey === `${k}:${accountId}:alta`)?.runAt.getTime(), k).toBeLessThan(Date.now() + 31 * 60_000);
      // Un solo trabajo de relleno para toda la agencia.
      expect(await db.select().from(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.kind, ADS_JOB.relleno)))).toHaveLength(1);
      // Estructura perdida (24 dic): en pausa no se pide; en marcha, una sola vez por cuenta y la más atrasada primero.
      const otra = (await store.listAccounts(tid)).find((a) => a.customerId === '9990000004')!.id;
      for (const [id, horas] of [[accountId, 40], [otra, 170]] as const) {
        const vieja = new Date(Date.now() - horas * 3_600_000);
        await store.markSyncOk(tid, id, 'estructura');
        await db.update(adsSyncState).set({ lastOkAt: vieja, lastAttemptAt: vieja }).where(and(eq(adsSyncState.accountId, id), eq(adsSyncState.source, 'estructura')));
      }
      const programa = and(eq(jobSchedules.tenantId, tid), eq(jobSchedules.processKey, ADS_JOB.estructura));
      const repescas = async () => (await db.select().from(jobs).where(and(eq(jobs.tenantId, tid), eq(jobs.kind, ADS_JOB.estructura)))).sort((x, y) => x.runAt.getTime() - y.runAt.getTime());
      await db.update(jobSchedules).set({ pausedUntil: new Date(Date.now() + 86_400_000) }).where(programa);
      await syncSchedules(tid);
      expect(await repescas()).toHaveLength(0);
      await db.update(jobSchedules).set({ pausedUntil: null, nextRunAt: new Date(Date.now() + 86_400_000) }).where(programa);
      await syncSchedules(tid);
      await syncSchedules(tid);
      const r = await repescas();
      expect(new Set(r.map((x) => x.scopeId)).size).toBe(r.length);
      expect(r.map((x) => x.scopeId)).toEqual([otra, accountId]);
      expect(r.every((x) => x.priority === 2)).toBe(true);
    } finally {
      await saveGeneral(tid, { syncEnabled: false }, 'prueba');
      await syncSchedules(tid);
      await db.delete(jobs).where(eq(jobs.tenantId, tid));
    }
  });
});
