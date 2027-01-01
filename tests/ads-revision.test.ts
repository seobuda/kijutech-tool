// Módulo Google Ads, paso 7 (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md «Paso revision»): guion de revisión, acuerdo de
// objetivos (NEG-01), cierre de mes (INF-07), previsión con rango y su error (PLAN-01, ESC-05), registro de valor (AGE-04),
// riesgo de baja (AGE-02), informe al cliente (INF-03), aviso (INF-04), ficha de reunión (INF-08) y resumen semanal (INF-02).
//  - Puros: la fórmula del CPL máximo con el ejemplo de la investigación (50 €), validaciones, cuadre y banda, reparto de
//    presupuestos con cierres, binomial negativa, estacionalidad, previsión sin datos, error publicado, riesgo de baja,
//    regla de honestidad, textos (seis bloques, sin CTR ni cuota) y resumen de la semana.
//  - Con la base de datos (cuenta de prueba propia que se borra al terminar): rutina diaria en modo simulado (cierres,
//    previsiones reconstruidas con su error, borrador del informe), acuerdo con versiones en una cuenta no simulada, y el
//    informe que NO sale sin un contacto (y nunca sin aprobación).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsClientReports, adsDailyCoverage, adsForecasts, adsGoals, adsMonthCloses, clientMessages, clients, tenants } from '@/lib/db/schema';
import { mesAsentado, previousMonthMadrid, settledNow } from './ads-reloj';

mesAsentado();
import {
  agreementCpl,
  agreementProblem,
  budgetProposal,
  churnRisk,
  clientNoticeText,
  clientReportText,
  closeMonth,
  emptyAgreement,
  forecastMonth,
  marginItems,
  monthlyAggregates,
  nbQuantiles,
  reviewTriggers,
  scoreForecast,
  seasonIndex,
  valueLog,
  weeklyLines,
  type AgreementForm,
  type ReportInput
} from '@/lib/ads/revision-rules';

const svc = (name: string, ticket: number, margin: number, closeRate: number, share: number | null = null) => ({ name, ticket, margin, closeRate, recurrence: 1, share, capacityPerWeek: null, quality: { ticket: 'cliente' as const, margin: 'cliente' as const, closeRate: 'cliente' as const, recurrence: 'cliente' as const } });
const form = (x: Partial<AgreementForm> = {}): AgreementForm => ({ ...emptyAgreement('2026-11-29'), services: [svc('Reforma', 8000, 0.25, 0.1)], investShare: 0.3, agencyFeeMonthly: 200, budgetUsual: 1000, agreedWith: 'Dueño', ...x });
const days = (from: string, n: number, f: (i: number) => { cost: number; conversions: number }) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(`${from}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return { day: d.toISOString().slice(0, 10), ...f(i) };
  });

describe('Google Ads · acuerdo de objetivos (NEG-01, fórmula 2.2)', () => {
  it('el ejemplo de la investigación: reforma de 8.000 €, 25 %, 1 de 10, 30 % y 200 € de cuota con 20 leads → 50 €', () => {
    const r = agreementCpl(form(), 20);
    expect(r.ok).toBe(true);
    expect(r.leadValue).toBe(200);
    expect(r.cplGross).toBe(60);
    expect(r.feePerLead).toBe(10);
    expect(r.cplMax).toBe(50);
    expect(r.quality).toBe('cliente');
  });
  it('varios servicios se ponderan por su parte; la calidad es la peor; recurrencia', () => {
    const r = agreementCpl(form({ services: [svc('A', 1000, 0.5, 0.2, 0.5), { ...svc('B', 100, 0.5, 0.5, null), recurrence: 4, quality: { ticket: 'sector' } }], agencyFeeMonthly: null }), null);
    expect(r.services.map((s) => s.leadValue)).toEqual([100, 100]);
    expect(r.leadValue).toBe(100);
    expect(r.cplMax).toBe(30);
    expect(r.quality).toBe('sector');
  });
  it('dice por qué no se puede calcular (sin cierre, cuota sin leads, cuota que se lo come todo)', () => {
    expect(agreementCpl(form({ services: [svc('X', 8000, 0.25, 0)] }), 20).error).toMatch(/tasa de cierre/);
    expect(agreementCpl(form(), null).error).toMatch(/ningún lead/);
    expect(agreementCpl(form({ agencyFeeMonthly: 2000 }), 20).error).toMatch(/se come/);
    expect(agreementCpl(form({ services: [svc('A', 1, 1, 1, 0.8), svc('B', 1, 1, 1, 0.5)] }), 20).error).toMatch(/100 %/);
  });
  it('validación: presupuesto habitual, banda coherente, calendario y con quién se pactó', () => {
    expect(agreementProblem(form())).toBeNull();
    expect(agreementProblem(form({ budgetUsual: null }))).toMatch(/habitual/);
    expect(agreementProblem(form({ budgetMin: 2000 }))).toMatch(/mínimo/);
    expect(agreementProblem(form({ agreedWith: ' ' }))).toMatch(/quién/);
    expect(agreementProblem(form({ calendar: [{ from: '2026-12-10', to: '2026-12-01', kind: 'cierre', note: '' }] }))).toMatch(/calendario/);
  });
  it('disparadores de revisión: provisional de 90 días, 6 meses, dos meses fuera de banda', () => {
    expect(reviewTriggers(null, '2026-11-29', [])[0].key).toBe('sin_acuerdo');
    expect(reviewTriggers({ kind: 'provisional', validFrom: '2026-08-01' }, '2026-11-29', []).map((t) => t.key)).toEqual(['provisional_90']);
    expect(reviewTriggers({ kind: 'acordado', validFrom: '2026-05-01' }, '2026-11-29', []).map((t) => t.key)).toEqual(['seis_meses']);
    const out = [
      { month: '2026-10-01', verdict: 'por_encima', stage: 'final' },
      { month: '2026-09-01', verdict: 'por_debajo', stage: 'final' }
    ];
    expect(reviewTriggers({ kind: 'acordado', validFrom: '2026-10-01' }, '2026-11-29', out).map((t) => t.key)).toEqual(['dos_meses_fuera']);
  });
});

describe('Google Ads · cierre de mes (INF-07)', () => {
  const daily = days('2026-11-01', 28, () => ({ cost: 40, conversions: 1 }));
  const covered = new Set(daily.map((d) => d.day));
  it('previo (mes en curso): proyección y banda ±10 % sin acuerdo', () => {
    const c = closeMonth({ month: '2026-11-01', today: '2026-11-26', daily, covered, reference: { amount: 1000, mode: 'presupuestos' }, band: null });
    expect(c.status).toBe('ready');
    expect(c.stage).toBe('previo');
    expect(c.calendarFinished).toBe(false);
    expect(c.monthMature).toBe(false);
    expect(c.effective).toEqual({ from: '2026-11-01', to: '2026-11-23' });
    expect(c.spend).toBe(920);
    expect(c.projection).toBe(1200);
    expect(c.band).toEqual({ min: 900, max: 1100 });
    expect(c.verdict).toBe('por_encima');
    expect(c.complete).toBe(true);
  });
  it('previo (mes terminado en el calendario, aún sin madurar): sigue siendo parcial', () => {
    const c = closeMonth({ month: '2026-11-01', today: '2026-12-02', daily, covered, reference: { amount: 1100, mode: 'acuerdo' }, band: { min: 1000, max: 1300 } });
    expect(c.status).toBe('ready');
    expect(c.stage).toBe('previo');
    expect(c.calendarFinished).toBe(true);
    expect(c.monthMature).toBe(false);
    expect(c.effective).toEqual({ from: '2026-11-01', to: '2026-11-29' });
    // 28 días con 40 €; el 29 es maduro pero no está descargado.
    expect(c.spend).toBe(1120);
    expect(c.missingDays).toBe(1);
    expect(c.complete).toBe(false);
    expect(c.projection).toBeCloseTo(1158.62, 2);
  });
  it('final (mes terminado): días sin confirmar y banda del acuerdo', () => {
    const c = closeMonth({ month: '2026-11-01', today: '2026-12-03', daily, covered, reference: { amount: 1100, mode: 'acuerdo' }, band: { min: 1000, max: 1300 } });
    expect(c.status).toBe('ready');
    expect(c.stage).toBe('final');
    expect(c.calendarFinished).toBe(true);
    expect(c.monthMature).toBe(true);
    expect(c.effective).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(c.spend).toBe(1120);
    expect(c.missingDays).toBe(2);
    expect(c.complete).toBe(false);
    expect(c.verdict).toBe('en_banda');
    expect(c.cpl).toBe(40);
  });
  it('propuesta de presupuestos: reparte lo pactado sobre los días que el cliente atiende', () => {
    const p = budgetProposal({
      month: '2026-12-01',
      monthly: 1300,
      mode: 'acuerdo',
      budgets: [
        { nativeId: 'b1', name: 'Principal', amount: 30, period: 'DAILY', status: 'ENABLED', campaigns: ['A', 'B'], shared: true },
        { nativeId: 'b2', name: 'Marca', amount: 10, period: 'DAILY', status: 'ENABLED', campaigns: ['C'], shared: false },
        { nativeId: 'b3', name: 'Parada', amount: 50, period: 'DAILY', status: 'REMOVED', campaigns: ['D'], shared: false }
      ],
      calendar: [{ from: '2026-12-24', to: '2026-12-29', kind: 'cierre', note: 'Navidad' }],
      deviation: 0.2
    });
    expect(p.openDays).toBe(25);
    expect(p.lines.map((l) => l.proposed)).toEqual([39, 13]);
    expect(p.notes.join(' ')).toMatch(/cierra 6 día/);
    expect(p.notes.join(' ')).toMatch(/frente a lo pactado; la propuesta no lo compensa/);
    // Sin acuerdo no hay nada «pactado» con lo que comparar.
    const sin = budgetProposal({ month: '2026-12-01', monthly: 930, mode: 'presupuestos', budgets: [{ nativeId: 'b1', name: 'Principal', amount: 30, period: 'DAILY', status: 'ENABLED', campaigns: ['A'], shared: false }], calendar: [], deviation: 0.2 });
    expect(sin.notes.join(' ')).toMatch(/frente a los presupuestos del mes/);
    expect(sin.notes.join(' ')).not.toMatch(/pactado/);
    expect(p.notes.join(' ')).toMatch(/compartidos/);
  });
});

describe('Google Ads · previsión con rango (PLAN-01, ESC-05)', () => {
  it('binomial negativa: con k grande se parece a Poisson; con k pequeño el rango se abre', () => {
    const [p10, p50, p90] = nbQuantiles(10, 1e6, [0.1, 0.5, 0.9]);
    expect(p50).toBe(10);
    expect(p10).toBe(6);
    expect(p90).toBe(14);
    const wide = nbQuantiles(10, 2, [0.1, 0.9]);
    expect(wide[0]).toBeLessThan(p10);
    expect(wide[1]).toBeGreaterThan(p90);
    expect(nbQuantiles(0, 2, [0.5])).toEqual([0]);
  });
  it('estacionalidad propia: el mismo mes de otro año frente a los 12 meses de alrededor; sin historia, 1', () => {
    const daily = days('2024-06-01', 640, (i) => {
      const m = new Date(Date.UTC(2024, 5, 1 + i)).getUTCMonth();
      return { cost: 10, conversions: m === 11 ? 0.15 : 0.3 };
    });
    const months = monthlyAggregates(daily, new Set(daily.map((d) => d.day)));
    const s = seasonIndex(months, '2025-12-01');
    expect(s.years).toBe(1);
    expect(s.index).toBeLessThan(0.6 + 0.01);
    expect(seasonIndex(months.slice(-3), '2025-12-01').index).toBe(1);
  });
  it('sin 5 conversiones no hay cifra; con datos, rango y nota; el error se publica', () => {
    const none = forecastMonth({ month: '2026-12-01', spendPlanned: 1000, base: { cost: 900, conversions: 3, from: 'x', to: 'y' }, months: [], season: { index: 1, note: '' }, openFraction: 1 });
    expect(none.ok).toBe(false);
    expect(none.p50).toBeNull();
    const f = forecastMonth({ month: '2026-12-01', spendPlanned: 1000, base: { cost: 1000, conversions: 25, from: 'x', to: 'y' }, months: [], season: { index: 1, note: 'sin estacionalidad' }, openFraction: 0.8 });
    expect(f.ok).toBe(true);
    // Media 20 (1.000 × 25/1.000 × 0,8) y k = 2 (sin meses): la mediana queda por debajo de la media (cola larga).
    expect(f.p50).toBeGreaterThanOrEqual(14);
    expect(f.p50).toBeLessThanOrEqual(19);
    expect(f.p10!).toBeLessThan(f.p50!);
    expect(f.p90!).toBeGreaterThan(f.p50!);
    expect(f.note).toMatch(/80 %/);
    expect(scoreForecast({ p10: 10, p50: 20, p90: 30 }, 25)).toEqual({ errorPct: 0.25, inRange: true });
    expect(scoreForecast({ p10: 10, p50: 20, p90: 30 }, 35).inRange).toBe(false);
  });
});

describe('Google Ads · margen, riesgo de baja, registro de valor y textos', () => {
  it('margen: la medición rota y la capacidad llena cierran la puerta; si no, las limitadas por presupuesto dentro del objetivo', () => {
    const camps = [
      { nativeId: '1', name: 'Buena', limitedByBudget: true, budgetLostShare: 0.3, cost30: 300, conv30: 10 },
      { nativeId: '2', name: 'Cara', limitedByBudget: true, budgetLostShare: 0.4, cost30: 600, conv30: 10 },
      { nativeId: '3', name: 'Libre', limitedByBudget: false, budgetLostShare: 0, cost30: 100, conv30: 10 }
    ];
    expect(marginItems({ campaigns: camps, targetCpl: 40, measurement: 'rota', capacityPerWeek: null, leadsPerWeek: 1, currency: 'EUR' }).blocked).toMatch(/rota/);
    expect(marginItems({ campaigns: camps, targetCpl: 40, measurement: 'sana', capacityPerWeek: 5, leadsPerWeek: 6, currency: 'EUR' }).blocked).toMatch(/capacidad/);
    const m = marginItems({ campaigns: camps, targetCpl: 40, measurement: 'sana', capacityPerWeek: 10, leadsPerWeek: 6, currency: 'EUR' });
    expect(m.items.map((x) => x.name)).toEqual(['Buena']);
  });
  it('riesgo de baja: verde sin señales; rojo con CPL alto dos meses y leads a la baja', () => {
    const base = { closes: [], conv30: 10, convPrev30: 10, clientBudgetChanges30: 0, newUsers30: [], overduePendings: 0, reportUnsentDays: null };
    expect(churnRisk(base).level).toBe('verde');
    const r = churnRisk({ ...base, conv30: 5, closes: [{ month: '2026-10-01', stage: 'final', cpl: 60, targetCpl: 50 }, { month: '2026-09-01', stage: 'final', cpl: 55, targetCpl: 50 }] });
    expect(r.level).toBe('rojo');
    expect(churnRisk({ ...base, newUsers30: ['dueno@cliente.es'] }).level).toBe('ambar');
  });
  it('regla de honestidad: gasto expuesto solo de hechos; términos excluidos como rango no concluyente', () => {
    const v = valueLog({
      currency: 'EUR',
      incidents: [
        { kind: 'landing_caida', label: 'Página caída', title: 'Landing de implantes caída', firstSeenAt: '2026-11-03T08:00:00Z', resolvedAt: '2026-11-03T14:00:00Z', exposure: 85 },
        { kind: 'cambio_ajeno', label: 'Cambio ajeno', title: 'El cliente cambió un presupuesto', firstSeenAt: '2026-11-05T08:00:00Z', resolvedAt: null, exposure: 300 }
      ],
      negatives: { count: 4, costBefore30: 120 },
      auditFixed: ['Socios de búsqueda apagados'],
      agencyChanges: 3,
      minutes: 90
    });
    expect(v.facts).toBe(1);
    expect(v.lines[0]).toMatch(/6 h.*85 EUR.*hecho medido/);
    expect(v.lines[1]).not.toMatch(/expuesto/);
    expect(v.lines.join(' ')).toMatch(/entre 0 y esa cifra.*no es concluyente/);
    expect(v.lines.join(' ')).not.toMatch(/ahorrado/);
  });
  it('informe al cliente: seis bloques, marca aparte, automático sin desglose, previsión como rango, nada de CTR ni cuota', () => {
    const r: ReportInput = {
      clientName: 'Clínica Norte',
      accountName: 'Clínica',
      month: '2026-11-01',
      currency: 'EUR',
      goal: { kind: 'acordado', cpl: 40, budget: 2000, outcome: 'citas' },
      close: { spend: 1900, conversions: 50, cpl: 38, complete: true, missingDays: 0, verdict: 'en_banda' },
      prevMonth: { conversions: 45, spend: 1850 },
      measurementBroken: false,
      split: { nonBrand: { cost: 1200, conversions: 30 }, brand: { cost: 100, conversions: 8 }, automatic: { cost: 600, conversions: 12 }, termsAvailable: true, automaticNames: ['PMax · Clínica'] },
      value: ['Negativas aplicadas'],
      outside: [],
      forecast: { p10: 35, p50: 48, p90: 60, note: '', month: '2026-12-01' },
      lastForecastLine: 'noviembre de 2026: previmos entre 40 y 60 y fueron 50.',
      asks: ['Arreglar el formulario (te lo pedimos el 2026-11-10).']
    };
    const t = clientReportText(r);
    const empty = clientReportText({...r, close:{...r.close, complete:false, missingDays:30, spend:0, conversions:0, cpl:null}});
    expect(empty.body).toContain('Faltan los datos de todo el mes');
    expect(empty.body).not.toMatch(/0 citas con 0 EUR|funcionado con normalidad/);
    const partial = clientReportText({...r, close:{...r.close, complete:false, missingDays:1}});
    expect(partial.body).toContain('Resultado provisional');
    expect(partial.body).not.toContain('Dentro del objetivo');
    expect(clientReportText({...r,measurementBroken:true}).body).not.toContain('Dentro del objetivo');
    for (const b of ['1. OBJETIVO', '2. DE DÓNDE', '3. QUÉ HEMOS HECHO', '4. QUÉ HEMOS VISTO', '5. QUÉ ESPERAMOS', '6. LO QUE NECESITAMOS']) expect(t.body).toContain(b);
    expect(t.body).toMatch(/cada cita cueste como mucho 40 EUR/);
    expect(t.body).toMatch(/marca.*defensa/);
    expect(t.body).toMatch(/sin desglose.*no está probado/);
    expect(t.body).toMatch(/entre 35 y 60/);
    expect(t.body).not.toMatch(/\bCTR\b|cuota de impresiones/i);
    expect(t.subject).toBe('Clínica Norte: resumen de Google Ads de noviembre de 2026');
  });
  it('aviso al cliente: solo de lo suyo (web, medición, cuenta sin servir) y sin jerga', () => {
    expect(clientNoticeText({ clientName: 'X', kind: 'cambio_ajeno', title: 't', lines: [] })).toBeNull();
    const n = clientNoticeText({ clientName: 'X', kind: 'landing_caida', title: 't', lines: ['La URL devuelve 404', 'CTR 4 %'] })!;
    expect(n.body).toMatch(/no carga/);
    expect(n.body).not.toMatch(/CTR/);
  });
  it('resumen de la semana: solo las cuentas con algo que decir', () => {
    const quiet = { name: 'Tranquila', currency: 'EUR', cost: 100, conversions: 5, prevConversions: 5, changes: { agencia: 2, cliente: 0, google: 0 }, openFindings: 0, urgent: 0, overduePendings: 0, churn: 'verde' as const };
    const w = weeklyLines([quiet, { ...quiet, name: 'Movida', conversions: 2, changes: { agencia: 0, cliente: 1, google: 0 } }]);
    expect(w.quiet).toBe(1);
    expect(w.lines).toHaveLength(1);
    expect(w.lines[0]).toMatch(/^Movida: .*leads -60 %.*1 del cliente/);
  });
});

describe('Google Ads · revisión con la base de datos (modo simulado y una cuenta real de prueba)', () => {
  const SLUG = 'prueba-ads-paso7-revision';
  let tid = '';
  let user = { id: 0, name: 'Prueba', email: 'prueba@kijutech.com' };
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads paso 7', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    user = { ...user, id: Number(u?.id ?? 0) };
  });
  afterAll(cleanup);
  const accountId = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0].id;

  it('rutina diaria en simulado: cierres, previsiones reconstruidas con su error y borrador del informe; sin enviar nada', async () => {
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync, syncSchedules } = await import('@/lib/ads/sync');
    const { runRevisionDaily, closeMonthFinal, saveReportDraft, sendReportToApproval, refreshNow } = await import('@/lib/ads/revision');
    const { monthView, scriptView, agreementView } = await import('@/lib/ads/revision-views');
    const { accountDetail } = await import('@/lib/ads/views');
    await saveCredentials(tid, 'SIM', 'prueba');
    // Descarga sin encender la descarga: así el planificador de la app local (con la imagen anterior y la misma base)
    // no recoge trabajos de esta cuenta de prueba mientras corre la prueba (causa de fallos intermitentes).
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 9, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    // Hora fija para toda la pasada: el día 1 de madrugada el último día del mes anterior aún no está cerrado y el mes no
    // se puede cerrar (ver tests/ads-reloj.ts). El mes anterior es el de Madrid, no el de UTC.
    const now = settledNow();
    expect((await runFullSync(tid, { now })).errors).toEqual([]);
    await saveGeneral(tid, { syncEnabled: false }, 'prueba');
    await syncSchedules(tid);
    const r = await runRevisionDaily(tid, now);
    expect(r.errors).toBe(0);
    expect(r.accounts).toBeGreaterThanOrEqual(5);
    const clinica = await accountId('9990000001');
    const prev = previousMonthMadrid(now);
    const [close] = await db.select().from(adsMonthCloses).where(and(eq(adsMonthCloses.accountId, clinica), eq(adsMonthCloses.month, prev)));
    expect(close.stage).toBe('final');
    expect(close.referenceMode).toBe('acuerdo');
    expect(Number(close.referenceAmount)).toBe(2100);
    const fcs = await db.select().from(adsForecasts).where(eq(adsForecasts.accountId, clinica));
    expect(fcs.length).toBeGreaterThanOrEqual(3);
    expect(fcs.some((f) => f.scoredAt && (f.inputs as Record<string, unknown>).retro === true)).toBe(true);
    const [rep] = await db.select().from(adsClientReports).where(and(eq(adsClientReports.accountId, clinica), eq(adsClientReports.month, prev)));
    expect(rep.status).toBe('borrador');
    expect(rep.body).toContain('6. LO QUE NECESITAMOS DE TI');
    expect(rep.body).toContain('Clínica dental Norte');
    // La previsión no se rehace (así el error publicado es honesto) y el borrador editado no se pisa.
    const before = fcs.map((f) => `${f.month}:${f.p50}`).sort();
    await saveReportDraft(tid, user, clinica, prev, rep.subject, `${rep.body}\n\nNota a mano.`);
    await refreshNow(tid, clinica, now);
    const after = (await db.select().from(adsForecasts).where(eq(adsForecasts.accountId, clinica))).map((f) => `${f.month}:${f.p50}`).sort();
    expect(after.filter((x) => before.includes(x))).toHaveLength(before.length);
    const [rep2] = await db.select().from(adsClientReports).where(eq(adsClientReports.id, rep.id));
    expect(rep2.body).toContain('Nota a mano.');
    expect(rep2.edited).toBe(true);
    // Simulado: nunca se pasa a aprobación (no hay cliente).
    await expect(sendReportToApproval(tid, user, clinica, prev)).rejects.toThrow(/simulada/);
    // Cerrar el mes congela el cierre.
    const m = await closeMonthFinal(tid, user, clinica, prev, { invoice: Number(close.spend) + 5, notes: 'prueba' }, now);
    expect(m.message).toMatch(/difiere/);
    const [closed] = await db.select().from(adsMonthCloses).where(eq(adsMonthCloses.id, close.id));
    expect(closed.status).toBe('cerrado');
    await expect(closeMonthFinal(tid, user, clinica, prev, { invoice: null, notes: null }, now)).rejects.toThrow(/ya está cerrado/);
    // Pantallas.
    const mv = await monthView(tid, clinica, prev, now);
    expect(mv?.finished).toBe(true);
    expect(mv?.report.body).toContain('Nota a mano.');
    expect(mv?.meeting).toContain('FICHA DE REUNIÓN');
    const det = await accountDetail(tid, clinica, now);
    const sv = await scriptView(tid, clinica, det!, now);
    expect(sv?.goal.kind).toBe('acordado');
    expect(sv?.goal.source).toBe('simulado');
    const abogados = await accountId('9990000003');
    const det3 = await accountDetail(tid, abogados, now);
    const sv3 = await scriptView(tid, abogados, det3!, now);
    expect(sv3?.triggers.map((t) => t.key)).toContain('provisional_90');
    expect(sv3?.margin.items.length ?? 0).toBeGreaterThanOrEqual(0);
    // El gestor no ve la cuota de agencia; el administrador sí.
    expect((await agreementView(tid, clinica, false, now))?.form.agencyFeeMonthly).toBeNull();
    expect((await agreementView(tid, clinica, true, now))?.form.agencyFeeMonthly).toBe(300);
  }, 240_000);

  it('acuerdo con versiones en una cuenta real de prueba, y el informe no sale sin contacto ni sin aprobación', async () => {
    const { saveAgreement, sendReportToApproval, saveReportDraft, AdsRevisionError } = await import('@/lib/ads/revision');
    const [client] = await db.insert(clients).values({ tenantId: tid, name: 'Cliente de prueba paso 7' }).returning();
    const [acc] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '1112223334', name: 'Cuenta real de prueba', currency: 'EUR', timeZone: 'Europe/Madrid', clientId: client.id, linkedBy: 'manual', simulated: false }).returning();
    const f = form({ agencyFeeMonthly: null });
    const v1 = await saveAgreement(tid, user, acc.id, f, { isAdmin: true, reason: null });
    expect(v1).toEqual({ version: 1, cplMax: 60 });
    await expect(saveAgreement(tid, user, acc.id, { ...f, investShare: 0.25 }, { isAdmin: false, reason: null })).rejects.toThrow(AdsRevisionError);
    const v2 = await saveAgreement(tid, user, acc.id, { ...f, investShare: 0.25, agencyFeeMonthly: 999 }, { isAdmin: false, reason: 'el cliente sube precios' });
    expect(v2.version).toBe(2);
    expect(v2.cplMax).toBe(50);
    const goals = await db.select().from(adsGoals).where(eq(adsGoals.clientId, client.id));
    const g2 = goals.find((g) => g.version === 2)!;
    expect(g2.kind).toBe('acordado');
    expect(g2.changeReason).toBe('el cliente sube precios');
    // Un gestor (no administrador) no cambia la cuota: se conserva la anterior (ninguna).
    expect((g2.agreement as Record<string, unknown>).agencyFeeMonthly).toBeNull();
    // Informe: sin contacto que reciba «informes», no se crea ningún mensaje.
    // Mes sintético descargado sin actividad: la barrera de madurez permite llegar a la de destinatarios.
    const reportNow = new Date('2026-12-03T12:00:00Z');
    await db.insert(adsDailyCoverage).values(days('2026-10-01', 31, () => ({ cost: 0, conversions: 0 }))
      .map(({ day }) => ({ tenantId: tid, accountId: acc.id, day, complete: true, syncedAt: reportNow })));
    await saveReportDraft(tid, user, acc.id, '2026-10-01', 'Cliente: resumen', 'Texto de prueba del informe del mes, suficientemente largo.');
    await expect(sendReportToApproval(tid, user, acc.id, '2026-10-01', reportNow)).rejects.toThrow(/contacto/);
    expect(await db.select().from(clientMessages).where(eq(clientMessages.clientId, client.id))).toHaveLength(0);
  }, 60_000);
});
