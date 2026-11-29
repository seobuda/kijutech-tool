// Módulo Google Ads, paso 5 (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md §15): lo que no se ve desde las métricas.
//  - reglas puras: el lead que no llega (latido de todos los canales, firmas b y c, conciliación), llamadas a cero y
//    perdidas, lanzamiento, cierres del cliente (aviso, reactivación y silencio), formulario caído (sin envío), medición
//    rota con la firma (a) del CRM, detección del formulario y su huella, traducción de las consultas;
//  - con la base de datos real y el RELOJ FIJO (independiente de la hora a la que se pase): descarga y evaluación completas
//    en modo simulado con un caso de cada cosa, cierres y casos de oro.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindings, adsRuleRuns, tenants } from '@/lib/db/schema';
import { DEFAULT_THRESHOLDS, KIND_INFO, measurementCrossCheck, ruleLandingDown, ruleMeasurementBroken, type AccountInput, type ActionIn, type CampaignIn, type ConversionIn, type DailyIn } from '@/lib/ads/finding-rules';
import { activeClosure, allRuleDefs, callStats, isFormAction, isOurCampaign, poissonCdf, ruleCalls, ruleClosures, ruleLaunch, ruleLeadDelivery, type CallRowIn, type CrmIn, type LeadDayIn } from '@/lib/ads/signal-rules';
import { detectForms, formCheckDue } from '@/lib/ads/form-check';
import { parseCalls, parseLeadForms, SQ } from '@/lib/ads/signal-queries';
import { addDays, SOURCES, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { GOLDEN_CATALOG } from '@/lib/ads/golden-labels';

const TODAY = '2026-11-25';
const YESTERDAY = '2026-11-24';
const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;
const days = (n: number, to = YESTERDAY) => Array.from({ length: n }, (_, i) => addDays(to, -i)).reverse();
const camp = (id: string, over: Partial<CampaignIn> = {}): CampaignIn => ({ nativeId: id, name: `Campaña ${id}`, status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: `b${id}`, startDate: '2025-01-01', endDate: null, adSchedule: null, ...over });
const FORM: ActionIn = { resourceName: 'customers/1/conversionActions/1', name: 'Formulario', primaryForGoal: true, includeInConversions: true, status: 'ENABLED', category: 'SUBMIT_LEAD_FORM', type: 'WEBPAGE' };
const CALL: ActionIn = { resourceName: 'customers/1/conversionActions/2', name: 'Llamada', primaryForGoal: true, includeInConversions: true, status: 'ENABLED', category: 'PHONE_CALL_LEAD', type: 'AD_CALL' };

function input(over: Partial<AccountInput> = {}): AccountInput {
  return {
    accountId: 'acc',
    name: 'Cuenta',
    status: 'ENABLED',
    currency: 'EUR',
    today: TODAY,
    hour: 12,
    now: new Date(`${TODAY}T11:00:00Z`),
    campaigns: [camp('1')],
    budgets: [{ nativeId: 'b1', amount: 50, period: 'DAILY', status: 'ENABLED' }],
    daily: [],
    covered: new Set(days(120)),
    hourly: [],
    hourlyDays: new Set(),
    hourlyThrough: null,
    policies: [],
    landing: [],
    changes: [],
    conversions: [],
    actions: [FORM, CALL],
    goal: null,
    health: { ...SANA },
    t: { ...DEFAULT_THRESHOLDS },
    ...over
  };
}

/** 120 días con 40 clics; formularios y llamadas al día según las funciones dadas. */
function series(form: (d: string, i: number) => number, call: (d: string, i: number) => number): { daily: DailyIn[]; conversions: ConversionIn[] } {
  const ds = days(120);
  return {
    daily: ds.map((d) => ({ campaignNativeId: '1', day: d, cost: 50, impressions: 1000, clicks: 40, conversions: form(d, 0) + call(d, 0) })),
    conversions: ds.flatMap((d, i) => [
      { conversionAction: FORM.resourceName, day: d, conversionsByConvDate: form(d, i) },
      { conversionAction: CALL.resourceName, day: d, conversionsByConvDate: call(d, i) }
    ])
  };
}

function crm(leads: (d: string) => LeadDayIn, over: Partial<CrmIn> = {}): CrmIn {
  return { provider: 'simulado', health: 'sana', lastOkAt: new Date(`${TODAY}T03:00:00Z`), lastError: null, dataFrom: addDays(TODAY, -120), completeThrough: YESTERDAY, days: days(120).map(leads), ...over };
}

describe('ads paso 5: el lead no llega (MED-17, MED-02, firmas b y c)', () => {
  const steady = series(() => 3, () => 2);
  it('sin CRM o con el CRM atrasado: «no comprobado», nunca «bien»', () => {
    expect(ruleLeadDelivery(input(steady)).outcome).toBe('no_comprobado');
    const r = ruleLeadDelivery(input({ ...steady, crm: crm((d) => ({ day: d, total: 4, paid: 3, google: 3 }), { health: 'atrasada' }) }));
    expect(r.outcome).toBe('no_comprobado');
    expect(r.reason).toMatch(/atrasado/);
  });

  it('todo normal: ok', () => {
    const r = ruleLeadDelivery(input({ ...steady, crm: crm((d) => ({ day: d, total: 4, paid: 3, google: 3 })) }));
    expect(r.outcome).toBe('ok');
    expect(r.findings).toEqual([]);
  });

  it('firma (b): Google cuenta formularios y al CRM no llega ninguno de ningún canal → interrupción', () => {
    const broken = addDays(YESTERDAY, -3);
    const r = ruleLeadDelivery(input({ ...steady, crm: crm((d) => (d >= broken ? { day: d, total: 0, paid: 0, google: 0 } : { day: d, total: 4, paid: 3, google: 3 })) }));
    expect(r.outcome).toBe('hallazgo');
    expect(r.findings[0]).toMatchObject({ kind: 'lead_no_llega', channel: 'interrupcion', causeKey: 'entrega:acc:latido' });
    expect(r.findings[0].data.branch).toBe('entrega');
    expect(r.findings[0].lines.join(' ')).toMatch(/Firma \(b\)/);
  });

  it('firma (c): ni Google ni el CRM reciben formularios → formulario o web', () => {
    const broken = addDays(YESTERDAY, -3);
    const s = series((d) => (d >= broken ? 0 : 3), () => 2);
    const r = ruleLeadDelivery(input({ ...s, crm: crm((d) => (d >= broken ? { day: d, total: 0, paid: 0, google: 0 } : { day: d, total: 4, paid: 3, google: 3 })) }));
    expect(r.findings[0].data.branch).toBe('formulario');
    expect(r.findings[0].lines.join(' ')).toMatch(/Firma \(c\)/);
  });

  it('un día suelto sin leads con poco volumen no es señal', () => {
    const r = ruleLeadDelivery(input({ ...steady, crm: crm((d) => ({ day: d, total: d === YESTERDAY ? 0 : 1, paid: 0, google: 0 })) }));
    expect(r.findings.filter((f) => f.causeKey.endsWith(':latido'))).toEqual([]);
  });

  it('conciliación: llega mucho menos de lo que cuenta Google (prueba de recuento) → parte', () => {
    const from7 = addDays(YESTERDAY, -6);
    const s = series(() => 4, () => 1);
    const r = ruleLeadDelivery(input({ ...s, crm: crm((d) => ({ day: d, total: d >= from7 ? 2 : 5, paid: d >= from7 ? 0 : 4, google: d >= from7 ? 0 : 4 })) }));
    const f = r.findings.find((x) => x.causeKey === 'entrega:acc:google');
    expect(f).toMatchObject({ channel: 'parte', kind: 'lead_no_llega' });
    // Con un día de Google Ads sin completar, la conciliación no se afirma y su hallazgo vivo no se resuelve.
    const covered = new Set(days(120));
    covered.delete(addDays(YESTERDAY, -2));
    expect(ruleLeadDelivery(input({ ...s, covered, crm: crm((d) => ({ day: d, total: 5, paid: 4, google: 4 })) })).uncheckedCauses).toContain('entrega:acc:google');
  });

  it('prueba de recuento: P(X ≤ c) de una Poisson', () => {
    expect(poissonCdf(0, 2)).toBeCloseTo(Math.exp(-2), 6);
    expect(poissonCdf(100, 2)).toBeCloseTo(1, 6);
    expect(poissonCdf(0, 0)).toBe(1);
  });
});

describe('ads paso 5: llamadas (LLA-03, LLA-01, NEG-03)', () => {
  it('llamadas a cero con los formularios normales → número de seguimiento', () => {
    const stop = addDays(YESTERDAY, -6);
    const s = series(() => 3, (d) => (d >= stop ? 0 : 3));
    const r = ruleCalls(input({ ...s, calls: { ok: true, error: null, syncedAt: null, from: null, to: null, rows: [] } }));
    expect(r.findings[0]).toMatchObject({ kind: 'llamadas', causeKey: 'llamadas_cero:acc', severity: 'alta' });
    expect(r.findings[0].title).toMatch(/número de seguimiento/);
  });

  it('llamadas y formularios a cero a la vez: no es esto (lo ven la medición y el lead)', () => {
    const stop = addDays(YESTERDAY, -6);
    const s = series((d) => (d >= stop ? 0 : 3), (d) => (d >= stop ? 0 : 3));
    const r = ruleCalls(input({ ...s, calls: { ok: true, error: null, syncedAt: null, from: null, to: null, rows: [] } }));
    expect(r.findings).toEqual([]);
    expect(r.reason).toMatch(/a la vez/);
  });

  it('se pierden más del 25 % de las llamadas en 14 días → «nadie coge», con franjas', () => {
    const rows: CallRowIn[] = days(14).flatMap((d) => [
      { day: d, hour: 10, campaignNativeId: '1', status: 'atendida' as const, n: 1, long: 1, durSum: 120 },
      { day: d, hour: 16, campaignNativeId: '1', status: 'perdida' as const, n: 1, long: 0, durSum: 0 }
    ]);
    const r = ruleCalls(input({ ...series(() => 3, () => 2), calls: { ok: true, error: null, syncedAt: null, from: null, to: YESTERDAY, rows } }));
    const few = ruleCalls(input({ ...series(() => 3, () => 2), calls: { ok: true, error: null, syncedAt: null, from: null, to: YESTERDAY, rows: rows.slice(0, 4) } }));
    expect(few.uncheckedCauses).toContain('llamadas_perdidas:acc'); // pocas llamadas: no se resuelve a ciegas
    const stale = ruleCalls(input({ ...series(() => 3, () => 2), calls: { ok: true, error: null, syncedAt: null, from: null, to: addDays(YESTERDAY, -5), rows } }));
    expect(stale.reason).toMatch(/atrasado/);
    const f = r.findings.find((x) => x.causeKey === 'llamadas_perdidas:acc')!;
    expect(f.title).toMatch(/14 de 28/);
    expect(f.lines.join(' ')).toMatch(/de 14 a 20: 14 de 14/);
    expect(callStats(rows, days(14)[0], YESTERDAY)).toMatchObject({ n: 28, missed: 14, long: 14 });
  });

  it('sin detalle de llamadas: esa parte queda sin comprobar (no se resuelve a ciegas)', () => {
    const r = ruleCalls(input(series(() => 3, () => 2)));
    expect(r.uncheckedCauses).toContain('llamadas_perdidas:acc');
    expect(r.reason).toMatch(/sin descargar/);
  });

  it('la medición rota ya no mira las acciones de llamada (las mira la regla 7)', () => {
    const stop = addDays(YESTERDAY, -6);
    const s = series(() => 3, (d) => (d >= stop ? 0 : 3));
    expect(ruleMeasurementBroken(input(s)).findings).toEqual([]);
  });
});

describe('ads paso 5: medición rota con el CRM (firma a) y el formulario (MED-16, MED-18)', () => {
  it('la evidencia dice si el CRM siguió recibiendo leads de anuncios', () => {
    const lines = measurementCrossCheck({ crm: crm((d) => ({ day: d, total: 4, paid: 3, google: 3 })), landing: [] }, addDays(YESTERDAY, -5), YESTERDAY);
    expect(lines.join(' ')).toMatch(/firma a/);
    expect(measurementCrossCheck({ crm: null, landing: [] }, YESTERDAY, YESTERDAY).join(' ')).toMatch(/Sin CRM/);
  });

  it('formulario que desaparece de una página con gasto (dos comprobaciones) → página de destino caída', () => {
    const l = { url: 'https://x.es/a', urlNormalized: 'https://x.es/a', cost7d: 70, clicks7d: 30, lastCheckAt: new Date(), lastCheckStatus: '200', lastCheckOk: true, consecutiveFailures: 0, campaignNativeIds: ['1'], formStatus: 'sin_formulario', formSeenAt: new Date('2026-11-23T10:00:00Z'), formFailures: 3, formSummary: {} };
    const r = ruleLandingDown(input({ landing: [l] }));
    expect(r.findings[0]).toMatchObject({ kind: 'landing_caida', causeKey: 'formulario:acc:https://x.es/a', channel: 'interrupcion' });
    expect(ruleLandingDown(input({ landing: [{ ...l, formFailures: 2 }] })).findings).toEqual([]);
    expect(ruleLandingDown(input({ landing: [{ ...l, formSeenAt: null }] })).findings).toEqual([]); // nunca tuvo: no es «caído»
  });

  it('detecta formularios, ignora el buscador y cambia la huella si cambian los campos', () => {
    const page = (f: string) => `<html><body>${f}<form role="search"><input name="s"></form><a href="tel:+34">Llamar</a></body></html>`;
    const a = detectForms(page('<form action="/enviar" method="post"><input name="nombre"><input type="email" name="correo"><button>Enviar</button></form>'), 'https://x.es/a');
    expect(a).toMatchObject({ status: 'con_formulario', summary: { forms: 1, fields: 2, tel: true, actionHosts: ['x.es'] } });
    const b = detectForms(page('<form action="/enviar" method="post"><input name="nombre"><button>Enviar</button></form>'), 'https://x.es/a');
    expect(b.fingerprint).not.toBe(a.fingerprint);
    expect(detectForms(page(''), 'https://x.es/a').status).toBe('sin_formulario');
    expect(detectForms('<html><body><iframe src="https://api.leadconnectorhq.com/widget/form/1"></iframe></body></html>', 'https://x.es').summary.providers).toEqual(['GoHighLevel']);
    expect(detectForms(null, 'https://x.es').status).toBe('no_comprobable');
    expect(detectForms('{"json":1}', 'https://x.es').status).toBe('no_comprobable');
  });

  it('la prueba del formulario va una vez al día, o cada hora si falló', () => {
    const now = new Date('2026-11-25T12:00:00Z');
    expect(formCheckDue({ formCheckedAt: null, formFailures: 0 }, now)).toBe(true);
    expect(formCheckDue({ formCheckedAt: new Date('2026-11-25T06:00:00Z'), formFailures: 0 }, now)).toBe(false);
    expect(formCheckDue({ formCheckedAt: new Date('2026-11-25T10:59:00Z'), formFailures: 1 }, now)).toBe(true);
    expect(formCheckDue({ formCheckedAt: new Date('2026-11-25T11:30:00Z'), formFailures: 1 }, now)).toBe(false);
  });
});

describe('ads paso 5: lanzamiento (EST-11) y cierres (EST-10)', () => {
  it('campaña nueva sin impresiones → «no arranca»; con gasto y sin lead → «sin el primer lead»', () => {
    const nueva = camp('9', { startDate: addDays(TODAY, -4), name: 'Nueva' });
    const old = series(() => 2, () => 0);
    const r = ruleLaunch(input({ ...old, campaigns: [camp('1'), nueva] }));
    expect(r.findings[0]).toMatchObject({ kind: 'lanzamiento', causeKey: 'lanzamiento:acc:9:arranque', campaignNativeId: '9' });
    const spend = days(4).map((d) => ({ campaignNativeId: '9', day: d, cost: 30, impressions: 400, clicks: 20, conversions: 0 }));
    const r2 = ruleLaunch(input({ ...old, daily: [...old.daily, ...spend], campaigns: [camp('1'), nueva] }));
    expect(r2.findings[0].causeKey).toBe('lanzamiento:acc:9:sin_lead');
    expect(ruleLaunch(input({ ...old, campaigns: [camp('1'), camp('9', { startDate: addDays(TODAY, -1) })] })).findings).toEqual([]); // menos de 2 días
  });

  it('cierre con los anuncios activos → aviso; «seguir» → nada; terminado y pausadas → reactivar', () => {
    const cl = { id: 'c1', startsOn: addDays(TODAY, -1), endsOn: addDays(TODAY, 5), reason: 'Vacaciones', plan: 'pausar' as const };
    const daily = days(30).map((d) => ({ campaignNativeId: '1', day: d, cost: 40, impressions: 500, clicks: 20, conversions: 1 }));
    const r = ruleClosures(input({ daily, closures: [cl] }));
    expect(r.findings[0]).toMatchObject({ kind: 'pausado_aportaba', causeKey: 'cierre:acc:c1', severity: 'alta' });
    expect(ruleClosures(input({ daily, closures: [{ ...cl, plan: 'seguir' }] })).findings).toEqual([]);
    const ended = { ...cl, startsOn: addDays(TODAY, -10), endsOn: addDays(TODAY, -2) };
    const r3 = ruleClosures(input({ daily: days(30, addDays(TODAY, -11)).map((d) => ({ campaignNativeId: '1', day: d, cost: 40, impressions: 500, clicks: 20, conversions: 1 })), campaigns: [camp('1', { status: 'PAUSED' })], closures: [ended] }));
    expect(r3.findings[0].causeKey).toBe('reactivar:acc:c1');
  });

  it('durante el cierre, las alarmas de parada, medición, leads, llamadas y lanzamiento callan', () => {
    const cl = { id: 'c1', startsOn: addDays(TODAY, -1), endsOn: addDays(TODAY, 5), reason: 'Vacaciones', plan: 'pausar' as const };
    const a = input({ closures: [cl], crm: crm((d) => ({ day: d, total: 0, paid: 0, google: 0 })) });
    expect(activeClosure(a)?.id).toBe('c1');
    const defs = allRuleDefs((d) => d.toISOString().slice(0, 10));
    for (const k of ['lead_no_llega', 'llamadas', 'medicion_rota', 'lanzamiento', 'campana_parada_desbocada']) {
      const r = defs.find((d) => d.kind === k)!.run(a);
      expect(r.outcome, k).toBe('no_comprobado');
      expect(r.reason, k).toMatch(/cierre del cliente/);
    }
    expect(defs.find((d) => d.kind === 'pausado_aportaba')!.run(a).findings[0].causeKey).toBe('cierre:acc:c1');
    // «Solo formulario»: los formularios siguen, así que su entrega no se calla.
    const solo = input({ closures: [{ ...cl, plan: 'solo_formulario' }], crm: crm((d) => ({ day: d, total: 0, paid: 0, google: 0 })) });
    expect(defs.find((d) => d.kind === 'lead_no_llega')!.run(solo).reason ?? '').not.toMatch(/cierre del cliente/);
  });
});

describe('ads paso 5: piezas puras', () => {
  it('la lista cerrada de hallazgos visibles sigue siendo de 15 (no crece)', () => {
    const ns = Object.values(KIND_INFO).map((k) => k.n);
    expect(Math.max(...ns)).toBeLessThanOrEqual(15);
    expect(new Set(ns).size).toBe(ns.length);
    expect(GOLDEN_CATALOG).toHaveLength(27);
  });

  it('acción de formulario frente a la de llamada', () => {
    expect(isFormAction(FORM)).toBe(true);
    expect(isFormAction(CALL)).toBe(false);
    expect(isFormAction({ category: 'CONTACT', type: 'WEBPAGE', name: 'Clic en WhatsApp' })).toBe(false);
  });

  it('EST-12: campaña de un UTM que no es de la cuenta', () => {
    const cs = [{ nativeId: '1100001', name: 'Búsqueda · Implantes' }];
    expect(isOurCampaign('busqueda-implantes', cs)).toBe(true);
    expect(isOurCampaign('1100001', cs)).toBe(true);
    expect(isOurCampaign('promo-blackfriday', cs)).toBe(false);
  });

  it('consultas de llamadas y formularios de Google: sin datos personales y traducción', () => {
    const q = SQ.calls('2026-11-01 00:00:00', '2026-11-24 23:59:59');
    expect(q.gaql).not.toMatch(/caller|area_code|country/i);
    expect(SQ.leadForms('2026-11-01 00:00:00', '2026-11-24 23:59:59').gaql).not.toMatch(/fields/i);
    expect(() => SQ.calls("2026-11-01' OR 1=1", '2026-11-24 23:59:59')).toThrow();
    const calls = parseCalls([
      { callView: { callStatus: 'RECEIVED', callDurationSeconds: '75', startCallDateTime: '2026-11-20 10:31:00' }, campaign: { id: '1' } },
      { callView: { callStatus: 'MISSED', callDurationSeconds: '0', startCallDateTime: '2026-11-20 10:50:00' }, campaign: { id: '1' } },
      { callView: { callStatus: 'UNKNOWN', callDurationSeconds: '0', startCallDateTime: '2026-11-20 10:55:00' }, campaign: { id: '1' } }
    ]);
    expect(calls).toEqual([
      { day: '2026-11-20', hour: 10, campaignNativeId: '1', status: 'atendida', n: 1, long: 1, durSum: 75 },
      { day: '2026-11-20', hour: 10, campaignNativeId: '1', status: 'perdida', n: 1, long: 0, durSum: 0 }
    ]);
    expect(parseLeadForms([{ leadFormSubmissionData: { submissionDateTime: '2026-11-20 09:00:00', campaign: 'customers/1/campaigns/22' } }])).toEqual([{ day: '2026-11-20', campaignNativeId: '22', n: 1 }]);
  });
});

// --- Con la base de datos y el reloj fijo -----------------------------------------------------------------------------

describe('ads paso 5: modo simulado completo con el reloj fijo (base de datos real, cuenta de prueba)', () => {
  const SLUG = 'ads-test-paso5';
  // Miércoles 25 nov 2026, 12:00 de Madrid: el día de ayer está cerrado pase la prueba a la hora que pase.
  const NOW = new Date('2026-11-25T11:00:00Z');
  const LATER = new Date('2026-11-25T11:05:00Z');
  let tid = '';
  let userId = 0;
  const cleanup = async () => {
    const [t] = await db.select().from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(tenants).where(eq(tenants.id, t.id));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads paso 5', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    userId = Number(u?.id ?? 0);
  });
  afterAll(cleanup);
  const findings = async () => db.select().from(adsFindings).where(eq(adsFindings.tenantId, tid));
  const accountId = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0].id;

  it('descarga, evalúa y encuentra un caso de cada cosa', async () => {
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync } = await import('@/lib/ads/sync');
    const { evaluateAll } = await import('@/lib/ads/findings');
    await saveCredentials(tid, 'SIM', 'prueba');
    // La descarga NO se enciende: así el trabajador de la app no descarga esta cuenta de prueba con la hora real a la vez
    // (la descarga completa de aquí no la necesita).
    await saveGeneral(tid, { historyMonths: 4, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    const s = await runFullSync(tid, { now: NOW });
    expect(s.errors).toEqual([]);
    await evaluateAll(tid, { mode: 'todas', now: LATER });
    const f = await findings();
    const keys = f.map((x) => x.causeKey);
    const [clinica, fontaneria, abogados, reformas, academia] = await Promise.all(['9990000001', '9990000002', '9990000003', '9990000004', '9990000005'].map(accountId));
    // 5: al CRM de Reformas no llega nada desde hace 4 días y Google Ads sí cuenta formularios (firma b).
    const lead = f.find((x) => x.causeKey === `entrega:${reformas}:latido`);
    expect(lead).toMatchObject({ kind: 'lead_no_llega', channel: 'interrupcion' });
    expect((lead!.evidence as { data: { branch: string } }).data.branch).toBe('entrega');
    // 7: Clínica, llamadas a cero con formularios normales; Abogados, la mitad de las llamadas perdidas.
    expect(keys).toContain(`llamadas_cero:${clinica}`);
    expect(keys).toContain(`llamadas_perdidas:${abogados}`);
    // 14: Abogados, campaña nueva que no arranca.
    expect(keys).toContain(`lanzamiento:${abogados}:3300003:arranque`);
    // 6: Academia cerrada por vacaciones con los anuncios activos.
    expect(f.find((x) => x.causeKey.startsWith(`cierre:${academia}:`))).toMatchObject({ kind: 'pausado_aportaba' });
    // 3: el formulario de la página de búsqueda de Academia ha desaparecido.
    expect(keys).toContain(`formulario:${academia}:https://sim5.example/5500001`);
    // 12: la medición rota de Fontanería lleva la firma (a) del CRM.
    const med = f.find((x) => x.kind === 'medicion_rota' && x.accountId === fontaneria);
    expect(((med?.evidence as { lines: string[] }).lines ?? []).join(' ')).toMatch(/firma a/);
    // Lo del paso 2 sigue ahí (las llamadas no tapan el cambio ajeno).
    expect(keys).toContain(`cambio:${clinica}:google`);
    expect(keys).toContain(`cambio:${abogados}:dueno.cliente@gmail.com`);
    // Durante el cierre, las alarmas de Academia callan.
    const runs = await db.select().from(adsRuleRuns).where(and(eq(adsRuleRuns.tenantId, tid), eq(adsRuleRuns.scopeKey, academia)));
    expect(runs.find((r) => r.rule === 'lead_no_llega')?.reason).toMatch(/cierre del cliente/);
  }, 300_000);

  it('expediente: CRM, formularios, llamadas, formularios de Google, otra cuenta y cierres', async () => {
    const { accountSignalsView } = await import('@/lib/ads/signals');
    const v = (await accountSignalsView(tid, await accountId('9990000001'), LATER))!;
    expect(v.crm).toMatchObject({ connected: true, provider: 'simulado' });
    expect(v.foreign.map((x) => x.name)).toEqual(['promo-blackfriday']);
    expect(v.forms.every((x) => x.status === 'con_formulario')).toBe(true);
    const fon = (await accountSignalsView(tid, await accountId('9990000002'), LATER))!;
    expect(fon.leadForms?.n30).toBeGreaterThan(0);
    const abo = (await accountSignalsView(tid, await accountId('9990000003'), LATER))!;
    expect(abo.calls?.missed14).toBeGreaterThan(0);
    const aca = (await accountSignalsView(tid, await accountId('9990000005'), LATER))!;
    expect(aca.closures).toHaveLength(1);
    expect(aca.forms.find((x) => x.url.endsWith('/5500001'))?.status).toBe('sin_formulario');
  });

  it('cierres: validación, alta y baja', async () => {
    const { addClosure, deleteClosure } = await import('@/lib/ads/signals');
    const acc = await accountId('9990000002');
    await expect(addClosure(tid, userId, acc, { startsOn: '2026-12-10', endsOn: '2026-12-01', reason: 'Fiestas', plan: 'pausar' }, TODAY)).rejects.toThrow(/antes/);
    await expect(addClosure(tid, userId, acc, { startsOn: '2026-12-01', endsOn: '2026-12-05', reason: 'x', plan: 'pausar' }, TODAY)).rejects.toThrow(/motivo/);
    await expect(addClosure(tid, userId, acc, { startsOn: '2026-12-01', endsOn: '2026-12-05', reason: 'Fiestas', plan: 'otro' }, TODAY)).rejects.toThrow(/anuncios/);
    await expect(addClosure(tid, userId, acc, { startsOn: '2026-11-01', endsOn: '2026-11-05', reason: 'Fiestas', plan: 'pausar' }, TODAY)).rejects.toThrow(/terminó/);
    const { id } = await addClosure(tid, userId, acc, { startsOn: '2026-12-01', endsOn: '2026-12-05', reason: 'Fiestas del pueblo', plan: 'solo_formulario' }, TODAY);
    expect((await deleteClosure(tid, id)).accountId).toBe(acc);
    await expect(deleteClosure(tid, id)).rejects.toThrow(/no encontrado/);
  });

  it('casos de oro: desde un hallazgo (con su foto) y «se escapó» a mano', async () => {
    const { saveGoldenCase, listGoldenCases, goldenSummary } = await import('@/lib/ads/signals');
    const f = (await findings()).find((x) => x.kind === 'lead_no_llega')!;
    await expect(saveGoldenCase(tid, userId, { findingId: f.id, caseType: 'acierto', outcome: 'corto' }, TODAY)).rejects.toThrow(/desenlace/);
    await expect(saveGoldenCase(tid, userId, { findingId: f.id, caseType: 'se_escapo', outcome: 'El webhook estaba caído desde el sábado' }, TODAY)).rejects.toThrow(/acierto o falsa alarma/);
    await saveGoldenCase(tid, userId, { findingId: f.id, caseType: 'acierto', outcome: 'El webhook estaba caído desde el sábado', catalogRef: 'lead_no_llega' }, TODAY);
    await saveGoldenCase(tid, userId, { findingId: f.id, caseType: 'acierto', outcome: 'El webhook estaba caído desde el sábado; arreglado el martes', catalogRef: 'lead_no_llega' }, TODAY); // no duplica
    await expect(saveGoldenCase(tid, userId, { caseType: 'se_escapo', title: 'Cerró en agosto', occurredOn: '2027-01-01', outcome: 'Los anuncios siguieron diez días' }, TODAY)).rejects.toThrow(/fecha/);
    await saveGoldenCase(tid, userId, { caseType: 'se_escapo', title: 'Cerró en agosto y nadie pausó', occurredOn: '2026-08-10', outcome: 'Los anuncios siguieron diez días y el cliente se quejó', expectedKind: 'pausado_aportaba', catalogRef: 'cerrado_con_anuncios' }, TODAY);
    const list = await listGoldenCases(tid);
    expect(list).toHaveLength(2);
    expect(list.find((x) => x.findingId === f.id)?.outcome).toMatch(/martes/);
    expect(await goldenSummary(tid)).toMatchObject({ total: 2, catalogCovered: 2, catalogTotal: 27, byType: { acierto: 1, se_escapo: 1 } });
  });
});
