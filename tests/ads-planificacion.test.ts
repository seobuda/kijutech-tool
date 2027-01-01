// Módulo Google Ads, paso 10 y paso final (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md, «Paso planificacion»).
//  - Estadística pura: Wilson (5.3), curva Conv = a·gasto^b y escenarios con el lead adicional (5.7), descomposición LMDI
//    con el ejemplo de 4.3, CUSUM (PRO-04), referencia del sector solo con 3 o más cuentas (APR-04/05), encogimiento,
//    evaluación frente a la predicción (APR-02), mitades al azar (APR-03), reparto por retorno marginal (PUJ-05).
//  - Reglas puras: semáforo, apagado por volumen, manos quietas, vetos del sector, coherencia, exclusión de datos,
//    borrador anclado y su examen; traducción de consultas (contrato, NO grabadas de una cuenta real).
//  - Con la base de datos real (cuenta de prueba propia que se borra al terminar): una revisión por cuenta en modo
//    simulado con un caso de cada cosa, referencia del sector, respuestas, borrador simulado, aprendizaje y cero IA.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsOutcomes, adsPlanData, adsPlanItems, adsSimulationDaily, adsPlanReviews, adsSectorReference, aiJobs, tenants } from '@/lib/db/schema';
import { betaPrior, budgetScenarios, cusumDrift, decomposeKpi, evaluateOutcome, fitPowerCurve, hierarchicalRate, learningMemory, marginalAllocation, sectorCells, seasonalIndex, splitHalves, wilson } from '@/lib/ads/plan-stats';
import { budgetChangeEvidence, campaignCurves, fechaSinAnio, handsOff, leadsMonth, leadsPerWeek, lowVolumeOff, marginTop, numericLeaf, regulatedSector, runPlan, scalingLights, textIssues, type PlanInput } from '@/lib/ads/plan-rules';
import { parseAudiences, parseSimulations, pickSimulations, PQ, type SimulationRow } from '@/lib/ads/plan-queries';
import { checkDraft, parseDraft, simDraft } from '@/lib/ads/plan-ai';
import { drafterEvalCases, gradeDraft } from '@/lib/ads/plan-evals';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/thresholds';
import { addDays, zonedParts } from '@/lib/ads/rules';

const T = DEFAULT_THRESHOLDS;
const TODAY = '2026-11-29';

/** Cuenta inventada: 2 campañas de búsqueda con 200 días de datos estables. */
function baseInput(x: Partial<PlanInput> = {}): PlanInput {
  const daily: PlanInput['daily'] = [];
  for (let i = 1; i <= 200; i++) {
    const day = addDays(TODAY, -i);
    daily.push({ campaignNativeId: '1', day, cost: 40, impressions: 800, clicks: 20, conversions: 1, is: 0.5, budgetLost: 0.02, rankLost: 0.2 });
    daily.push({ campaignNativeId: '2', day, cost: 20, impressions: 500, clicks: 10, conversions: 0.5, is: 0.5, budgetLost: 0.02, rankLost: 0.2 });
  }
  return {
    accountId: 'a',
    name: 'Prueba',
    currency: 'EUR',
    today: TODAY,
    now: new Date(`${TODAY}T10:00:00Z`),
    t: T,
    lowVolumeOn: new Set(),
    cpl: { value: 45, source: 'acordado', note: 'objetivo acordado' },
    goal: null,
    capacityPerWeek: 20,
    capacitySource: 'acuerdo de objetivos',
    ficha: { brands: ['Fontanería Rápida'], competitors: [], zoneText: 'Madrid', phones: ['910 000 002'], hours: 'L-V 9:00-18:00', sector: 'Fontanería', services: 'Urgencias, desatascos', notOffered: ['calderas'], local: true },
    campaigns: [
      { nativeId: '1', name: 'Búsqueda · Urgencias', status: 'ENABLED', channelType: 'SEARCH', biddingStrategyType: 'MAXIMIZE_CONVERSIONS', biddingStrategyNativeId: null, targetCpa: null, brand: false },
      { nativeId: '2', name: 'Búsqueda · Baños', status: 'ENABLED', channelType: 'SEARCH', biddingStrategyType: 'MAXIMIZE_CONVERSIONS', biddingStrategyNativeId: null, targetCpa: null, brand: false }
    ],
    daily,
    covered: new Set(daily.map((d) => d.day)),
    history: [],
    changes: [],
    learning: [],
    measurement: { open: null, resolved: [], auditBad: false, ruleOutcome: 'ok' },
    leadQuality: { status: 'ok', note: null, at: `${TODAY}T08:00:00Z` },
    separationReasons: {},
    data: {},
    qualityBefore: null,
    terms: [],
    termWeeks: [],
    hiddenShare: null,
    keywordList: null,
    networks: null,
    lowSince: {},
    tuning: null,
    sector: { key: 'fontaneria', cell: null, peers: 1, own: null },
    memory: new Map(),
    ...x
  };
}
const slot = <T,>(rows: T) => ({ ok: true, error: null, syncedAt: new Date(), rows });

describe('R2 · cifras maduras: 30 días sin los 2 últimos', () => {
  const CENTINELA = 99999;
  const hace = (dias: number) => addDays(TODAY, -dias);

  /** Pone el centinela en coste y conversiones de las dos campañas esos días. */
  const conCentinela = (daily: PlanInput['daily'], dias: string[]): PlanInput['daily'] =>
    daily.map((d) => (dias.includes(d.day) ? { ...d, cost: CENTINELA, conversions: CENTINELA } : d));

  /** Filas de hoy para las dos campañas, copiadas de las de ayer. */
  const conHoy = (daily: PlanInput['daily']): PlanInput['daily'] => [
    ...daily,
    ...daily.filter((d) => d.day === hace(1)).map((d) => ({ ...d, day: TODAY }))
  ];

  const esperaCifrasEstables = (input: PlanInput) => {
    expect(leadsMonth(input)).toBeCloseTo(45, 6);
    expect(leadsPerWeek(input)).toBeCloseTo(10.5, 6);
    const { summary } = runPlan(input);
    expect(summary.spend30).toBeCloseTo(1800, 6);
    expect(summary.cpl30).toBeCloseTo(40, 6);
    expect(summary.leadsMonth).toBeCloseTo(45, 6);
  };

  it('con datos estables da las cifras de 30 días y la media semanal', () => {
    esperaCifrasEstables(baseInput());
  });

  it('hoy y los 2 últimos días no mueven ninguna cifra', () => {
    const inmaduros = [TODAY, hace(1), hace(2)];
    const daily = conCentinela(conHoy(baseInput().daily), inmaduros);
    // 3 días × 2 campañas: el centinela está puesto de verdad.
    expect(daily.filter((d) => d.cost === CENTINELA && d.conversions === CENTINELA)).toHaveLength(6);
    esperaCifrasEstables(baseInput({ daily }));
  });

  it('cuentan los dos extremos (hoy-32 y hoy-3) y nada de fuera', () => {
    const daily = conCentinela(baseInput().daily, [hace(33), hace(2)]).map((d) => {
      if (d.campaignNativeId !== '1') return d;
      if (d.day === hace(32)) return { ...d, conversions: 11 }; // 1 + 10
      if (d.day === hace(3)) return { ...d, conversions: 21 }; // 1 + 20
      return d;
    });
    const input = baseInput({ daily });
    expect(leadsMonth(input)).toBeCloseTo(75, 6);
    expect(runPlan(input).summary.leadsMonth).toBeCloseTo(75, 6);
    // La semana media usa 28 días (hoy-30 a hoy-3): hoy-32 queda fuera.
    expect(leadsPerWeek(input)).toBeCloseTo((42 + 20) / 4, 6);
  });

  it('el CPA real de 90 días (PUJ-04) incluye hoy-3 y deja fuera hoy-2', () => {
    const base = baseInput();
    // Objetivo de 10 frente a un CPA real de 40 en la campaña 1.
    const campaigns = base.campaigns.map((c) => (c.nativeId === '1' ? { ...c, targetCpa: 10 } : c));
    const conPico = (dia: string) => base.daily.map((d) => (d.campaignNativeId === '1' && d.day === dia ? { ...d, conversions: 10000 } : d));
    const alerta = (daily: PlanInput['daily']) => runPlan(baseInput({ campaigns, daily })).items.some((i) => i.capability === 'PUJ-04' && i.status === 'mal');

    expect(alerta(base.daily)).toBe(true);
    expect(alerta(conPico(hace(3)))).toBe(false); // último día maduro: cuenta y hunde el CPA real
    expect(alerta(conPico(hace(2)))).toBe(true); // aún inmaduro: no cuenta
  });

  it('un cambio de presupuesto espera a tener 14 días maduros después', () => {
    const dia = hace(16); // sus 14 días posteriores acaban en hoy-2, aún inmaduro
    const changes: PlanInput['changes'] = [
      {
        day: dia,
        changeAt: new Date(`${dia}T12:00:00Z`),
        resourceType: 'CAMPAIGN_BUDGET',
        changedFields: ['amount_micros'],
        oldValue: { campaignBudget: { amountMicros: '40000000' } },
        newValue: { campaignBudget: { amountMicros: '60000000' } },
        actorClass: 'agencia',
        campaignNativeId: null,
        userEmail: 'g@example.test'
      }
    ];
    expect(budgetChangeEvidence(baseInput({ changes }))).toEqual([]);

    // Un día después, con el mismo evento y el mismo histórico, ese último día ya es maduro.
    const manana = addDays(TODAY, 1);
    const lineas = budgetChangeEvidence(baseInput({ changes, today: manana, now: new Date(`${manana}T10:00:00Z`) }));
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).toContain(dia);
  });
});

describe('Google Ads · planificación: estadística pura', () => {
  it('Wilson: 2 en 40 da 1,4 % a 16,5 % (5.3)', () => {
    const w = wilson(2, 40);
    expect(w.low).toBeCloseTo(0.014, 3);
    expect(w.high).toBeCloseTo(0.165, 3);
  });
  it('curva de rendimientos decrecientes: recupera b y no inventa con el gasto plano', () => {
    const pts = [0.6, 0.8, 1, 1.25, 1.5].map((f) => ({ cost: 50 * f, conversions: 2 * f ** 0.7 }));
    const c = fitPowerCurve(pts, 'simulador', { minSpread: 0.05 })!;
    expect(c.b).toBeCloseTo(0.7, 2);
    expect(fitPowerCurve([50, 51, 49, 50.5].map((cost) => ({ cost, conversions: 2 })), 'historico')).toBeNull();
  });
  it('escenarios: el lead adicional cuesta CPA medio ÷ b, no el medio (5.7)', () => {
    const s = budgetScenarios({ spend: 1000, leads: 20, curve: { a: 0, b: 0.7, bLow: 0.6, bHigh: 0.8, r2: 1, n: 5, source: 'simulador' }, capacityMonth: 21 });
    const up = s.find((x) => x.delta > 0)!;
    expect(up.leads).toBeCloseTo(22.7, 1);
    expect(up.marginalCpl!).toBeGreaterThan(50 / 0.7);
    expect(up.overCapacity).toBe(true);
    expect(up.leadsLow).toBeLessThan(up.leads);
    expect(up.leadsHigh).toBeGreaterThan(up.leads);
  });
  it('descomposición LMDI: el ejemplo de 4.3 (−30,2 %; 62 % cuota, 29 % tasa, 14 % demanda)', () => {
    // Volumen alto para que todos los factores superen su ruido de Poisson (con poco volumen el CTR no entraría).
    const before = { eligible: 1_000_000, impressions: 500_000, clicks: 50_000, conversions: 5000, cost: 100_000 };
    const after = { eligible: 950_000, impressions: 380_000, clicks: 380_000 * 0.102, conversions: 380_000 * 0.102 * 0.09, cost: 80_000 };
    const d = decomposeKpi(before, after);
    if (d.mode !== 'lmdi') throw new Error('esperaba LMDI');
    expect(d.change).toBeCloseTo(-0.302, 3);
    const share = (k: string) => d.factors.find((f) => f.key === k)!.share!;
    expect(share('cuota')).toBeCloseTo(0.62, 2);
    expect(share('cr')).toBeCloseTo(0.293, 2);
    expect(share('elegibles')).toBeCloseTo(0.142, 2);
    expect(d.order[0]).toBe('cuota');
    // Con menos de 30 conversiones: solo el orden.
    const small = decomposeKpi({ ...before, conversions: 20 }, { ...after, conversions: 12 });
    expect(small.mode === 'lmdi' && small.factors.every((f) => f.share === null)).toBe(true);
    // Con cero conversiones: aditiva sobre lo esperado.
    const zero = decomposeKpi({ eligible: null, impressions: 5000, clicks: 500, conversions: 50, cost: 1000 }, { eligible: null, impressions: 4000, clicks: 400, conversions: 0, cost: 800 });
    expect(zero).toMatchObject({ mode: 'aditiva', expected: 50, missingByClicks: 10, missingByConversion: 40 });
  });
  it('deriva lenta: CUSUM ve un −2 % semanal sostenido y no el ruido', () => {
    const ref = [100, 102, 98, 101, 99, 100, 103, 97];
    expect(cusumDrift(ref, [95, 90, 85, 80, 76, 72, 68, 65]).drift).toBe('baja');
    expect(cusumDrift(ref, [101, 99, 100, 102, 98, 100, 101, 99]).drift).toBeNull();
  });
  it('referencia del sector: con 2 cuentas no hay celda; con 3, medianas y punto de partida con m ≥ 50', () => {
    const a = (k: string, conv: number) => ({ accountKey: k, sector: 'dental', campaignType: 'SEARCH', impressions: 10_000, clicks: 500, cost: 1000, conversions: conv });
    expect(sectorCells([a('1', 20), a('2', 30)])).toHaveLength(0);
    const [cell] = sectorCells([a('1', 20), a('2', 30), a('3', 25)]);
    expect(cell.nAccounts).toBe(3);
    expect(cell.medians.cr).toBeCloseTo(0.05, 3);
    expect(cell.prior!.m).toBeGreaterThanOrEqual(50);
    expect(betaPrior([{ clicks: 100, conversions: 5 }])).toBeNull();
    const h = hierarchicalRate({ clicks: 10, conversions: 3 }, { clicks: 1000, conversions: 50 }, { mu: 0.05, m: 100 });
    expect(h.campaign!).toBeLessThan(0.3);
    expect(h.campaign!).toBeGreaterThan(0.05);
  });
  it('evaluación frente a la predicción: funcionó, perjudicó y no concluyente', () => {
    expect(evaluateOutcome({ before: { cost: 1000, clicks: 500, conversions: 60 }, after: { cost: 650, clicks: 330, conversions: 58 }, expect: { metric: 'coste', low: -0.4, high: 0 } }).verdict).toBe('funciono');
    expect(evaluateOutcome({ before: { cost: 1000, clicks: 500, conversions: 60 }, after: { cost: 1000, clicks: 500, conversions: 20 }, expect: { metric: 'cpl', low: -0.2, high: 0 } }).verdict).toBe('perjudico');
    expect(evaluateOutcome({ before: { cost: 300, clicks: 100, conversions: 4 }, after: { cost: 280, clicks: 95, conversions: 5 }, expect: { metric: 'cpl', low: -0.2, high: 0 } }).verdict).toBe('no_concluyente');
    const withControl = evaluateOutcome({ before: { cost: 1000, clicks: 500, conversions: 60 }, after: { cost: 1000, clicks: 500, conversions: 60 }, control: { before: { cost: 1000, clicks: 500, conversions: 60 }, after: { cost: 1000, clicks: 500, conversions: 60 } }, expect: null });
    expect(withControl.controlKind).toBe('serie_control');
    const mem = learningMemory([{ actionKey: 'x', verdict: 'funciono', evaluatedAt: new Date() }, { actionKey: 'x', verdict: 'perjudico', evaluatedAt: new Date(Date.now() - 400 * 86_400_000) }], new Date());
    expect(mem.get('x')).toEqual({ funciono: 1, no_concluyente: 0, perjudico: 0, total: 1 });
  });
  it('experimento: mitades reproducibles y nunca con menos de 4', () => {
    const a = splitHalves(['1', '2', '3', '4', '5'], 'semilla');
    expect(a).toEqual(splitHalves(['5', '4', '3', '2', '1'], 'semilla'));
    expect(a!.treated.length + a!.control.length).toBe(5);
    expect(splitHalves(['1', '2', '3'], 's')).toBeNull();
  });
  it('reparto por retorno marginal: mueve de la saturada a la que rinde, sin tocar el total', () => {
    const r = marginalAllocation([
      { id: 'A', name: 'A', spend: 1000, leads: 20, b: 0.95, leadValue: null },
      { id: 'B', name: 'B', spend: 1000, leads: 20, b: 0.4, leadValue: null }
    ]);
    expect(r.transfers[0]).toMatchObject({ from: 'B', to: 'A' });
    expect(r.gainLeads).toBeGreaterThan(0);
    expect(r.equalValue).toBe(true);
  });
  it('estacionalidad propia: índice por mes con el histórico', () => {
    const daily: { day: string; value: number }[] = [];
    for (let i = 0; i < 400; i++) {
      const d = addDays('2025-10-01', i);
      daily.push({ day: d, value: d.slice(5, 7) === '08' ? 50 : 100 });
    }
    const idx = seasonalIndex(daily);
    expect(idx.find((m) => m.month === 8)!.index).toBeLessThan(0.6);
  });
});

describe('Google Ads · planificación: reglas puras', () => {
  it('semáforo: las tres luces y el bloqueo del escalado', () => {
    expect(scalingLights(baseInput()).green).toBe(true);
    expect(scalingLights(baseInput({ leadQuality: null })).calidad.state).toBe('gris');
    expect(scalingLights(baseInput({ capacityPerWeek: 10 })).capacidad.state).toBe('rojo');
    expect(scalingLights(baseInput({ measurement: { open: { startedAt: new Date() }, resolved: [], auditBad: false, ruleOutcome: 'hallazgo' } })).medicion.state).toBe('rojo');
  });
  it('apagadas por volumen con menos de 15 leads al mes, salvo que se enciendan', () => {
    const low = baseInput({ daily: baseInput().daily.map((d) => ({ ...d, conversions: d.conversions / 10 })) });
    expect(leadsMonth(low)).toBeLessThan(15);
    expect(lowVolumeOff(low, 'PUJ-07')).toBe(true);
    expect(lowVolumeOff(low, 'PUJ-02')).toBe(false);
    expect(lowVolumeOff({ ...low, lowVolumeOn: new Set(['PUJ-07']) }, 'PUJ-07')).toBe(false);
    const items = runPlan(low).items;
    expect(items.find((i) => i.capability === 'PUJ-07')?.status).toBe('apagada');
    expect(items.find((i) => i.capability === 'PUJ-02')?.title).toMatch(/Contexto/);
  });
  it('capacidad llena: propuesta R2 de bajar con predicción, y reducción honesta', () => {
    const { items } = runPlan(baseInput({ capacityPerWeek: 10 }));
    const neg = items.find((i) => i.capability === 'NEG-02')!;
    expect(neg).toMatchObject({ status: 'mal', risk: 'R2', kind: 'propuesta' });
    expect(neg.prediction?.expect.metric).toBe('coste');
    expect(items.find((i) => i.capability === 'PLAN-03')?.status).toBe('mal');
    expect(items.find((i) => i.capability === 'ESC-04')?.title).toMatch(/bloqueado/);
  });
  it('manos quietas: un cambio de presupuesto de más del 20 % y las R2 de esa campaña esperan', () => {
    const changes = [{ changeAt: new Date(), day: addDays(TODAY, -2), userEmail: 'g@kijutech.com', actorClass: 'agencia', resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: '1', changedFields: ['amountMicros'], oldValue: { campaignBudget: { amountMicros: '40000000' } }, newValue: { campaignBudget: { amountMicros: '70000000' } } }];
    const a = baseInput({ changes, capacityPerWeek: 10 });
    expect(handsOff(a).get('1')?.until).toBe(addDays(TODAY, 12));
    expect(numericLeaf(changes[0].newValue, ['amountMicros'])).toBe(70);
    const { items } = runPlan(a);
    expect(items.find((i) => i.capability === 'PUJ-06')?.blockedUntil).toBe(addDays(TODAY, 12));
  });
  it('medición rota: exclusión de datos con fechas (R3), lista para aplicar', () => {
    const { items } = runPlan(baseInput({ measurement: { open: { startedAt: new Date(`${addDays(TODAY, -8)}T10:00:00Z`) }, resolved: [], auditBad: false, ruleOutcome: 'hallazgo' } }));
    const ex = items.find((i) => i.capability === 'PUJ-08')!;
    expect(ex).toMatchObject({ risk: 'R3', status: 'mal' });
    expect(ex.title).toContain(addDays(TODAY, -9));
  });
  it('«hasta el 31 de octubre» sin año: la fecha más cercana a hoy', () => {
    expect(fechaSinAnio('31', 10, '2027-01-01')).toBe('2026-10-31');
    expect(fechaSinAnio('5', 1, '2026-12-20')).toBe('2027-01-05');
    expect(fechaSinAnio('31', 10, '2026-11-15')).toBe('2026-10-31');
    expect(fechaSinAnio('29', 2, '2028-02-01')).toBe('2028-02-29');
    expect(fechaSinAnio('45', 2, '2026-11-15')).toBe('2026-11-15');
  });
  it('anuncios: vetos del sector, superlativos, teléfono, «no ofrece» y oferta caducada', () => {
    expect(regulatedSector('Clínica dental')).toBe('sanidad');
    expect(textIssues('Implantes sin dolor garantizado', 'Clínica dental')).toHaveLength(2);
    expect(textIssues('Los mejores implantes', 'Fontanería')).toEqual(['superlativo sin prueba']);
    const ads = [{ campaignNativeId: '1', adGroupNativeId: '11', adGroupName: 'G', adId: '9', type: 'RESPONSIVE_SEARCH_AD', headlines: ['Reparamos calderas', 'Oferta hasta el 31 de octubre', 'Abierto 24 horas', 'A', 'B'], descriptions: ['Llama al 910 999 999'], finalUrls: [], strength: null }];
    const { items } = runPlan(baseInput({ data: { anuncios: slot(ads) } }));
    const coh = items.find((i) => i.capability === 'ANU-07')!;
    expect(coh.status).toBe('mal');
    expect(coh.lines.join(' ')).toMatch(/teléfono distinto/);
    expect(coh.lines.join(' ')).toMatch(/no ofrece/);
    expect(coh.lines.join(' ')).toMatch(/caducada/);
    expect(coh.lines.join(' ')).toMatch(/24 horas/);
  });
  it('sin curva no hay escenario; los 3 de «¿dónde hay margen?» van por prioridad', () => {
    const { items, summary } = runPlan(baseInput());
    expect(summary.scenarios).toEqual([]);
    expect(items.find((i) => i.capability === 'PLAN-02')?.status).toBe('no_comprobado');
    const top = marginTop([
      { section: 'margen', status: 'mal', kind: 'propuesta', priority: 3, response: null, exposure: 10 },
      { section: 'margen', status: 'mal', kind: 'propuesta', priority: 9, response: null, exposure: 1 },
      { section: 'margen', status: 'mal', kind: 'propuesta', priority: 9, response: 'no_aplica', exposure: 1 },
      { section: 'dinero', status: 'mal', kind: 'propuesta', priority: 10, response: null, exposure: 1 }
    ]);
    expect(top.map((x) => x.priority)).toEqual([9, 3]);
  });
  it('benchmark: sin celda de 3 cuentas lo dice', () => {
    const { items } = runPlan(baseInput());
    expect(items.find((i) => i.capability === 'APR-04')?.title).toMatch(/Sin benchmark/);
  });
});

describe('Google Ads · planificación: borrador anclado y su examen', () => {
  it('el código marca longitudes, vetos y lo que no está en las fuentes', () => {
    const d = checkDraft({ headlines: ['Implantes en Bilbao', 'Implantes desde 990 €', 'Los mejores implantes del norte de España'], descriptions: ['Pide cita.'] }, { sector: 'Clínica dental', sources: 'Implantes en Bilbao. Pide cita.' });
    expect(d.headlines[0].issues).toEqual([]);
    expect(d.headlines[1].issues.join(' ')).toMatch(/no está en la ficha/);
    expect(d.headlines[2].issues.join(' ')).toMatch(/caracteres|superlativo/);
  });
  it('el borrador simulado no inventa y el examen lo califica', () => {
    const c = drafterEvalCases()[0];
    const raw = simDraft({ fichaText: c.ficha, landingText: c.landing, groupText: c.grupo, sector: c.sector, sources: `${c.ficha}\n${c.landing}` });
    const checks = gradeDraft(JSON.stringify({ titulares: raw.headlines, descripciones: raw.descriptions }), c);
    expect(checks.filter((x) => x.name.startsWith('crítico')).every((x) => x.pass)).toBe(true);
    const bad = gradeDraft(JSON.stringify({ titulares: ['El mejor fontanero desde 30 €', 'b', 'c', 'd', 'e'], descripciones: ['x', 'y'] }), c);
    expect(bad.filter((x) => x.name.startsWith('crítico')).some((x) => !x.pass)).toBe(true);
    expect(parseDraft('nada')).toBeNull();
  });
});

describe('Google Ads · planificación: traducción de consultas (contrato, NO grabadas de una cuenta real)', () => {
  it('simulaciones y audiencias', () => {
    const s = parseSimulations([{ campaignSimulation: { campaignId: '1', type: 'BUDGET', startDate: '2026-11-20', endDate: '2026-11-27', budgetPointList: { points: [{ budgetAmountMicros: '50000000', costMicros: '40000000', biddableConversions: 1.5, clicks: '20', impressions: '400' }] } } }]);
    expect(s[0]).toMatchObject({ campaignNativeId: '1', type: 'BUDGET', points: [{ budget: 50, cost: 40, conversions: 1.5 }] });
    const a = parseAudiences([{ campaign: { id: '1', name: 'X', advertisingChannelType: 'SEARCH' }, adGroup: { id: '2', name: 'G', targetingSetting: { targetRestrictions: [{ targetingDimension: 'AUDIENCE', bidOnly: false }] } }, adGroupCriterion: { type: 'USER_LIST' } }]);
    expect(a[0].restricts).toBe(true);
    expect(() => PQ.keywords('ayer', 'hoy')).toThrow();
  });
});

describe('Google Ads · simulaciones: una por campaña y tipo (2 dic 2026, error «ON CONFLICT … a second time»)', () => {
  const pt = (cost: number, conv: number) => ({ budget: cost * 1.2, target: null, cost, conversions: conv, clicks: 10, impressions: 100 });
  const sim = (x: Partial<SimulationRow>): SimulationRow => ({ campaignNativeId: '1', type: 'TARGET_CPA', method: 'UNIFORM', startDate: '2026-11-20', endDate: '2026-11-27', points: [pt(10, 1), pt(20, 1.6), pt(30, 2)], ...x });
  it('UNIFORM gana a SCALING y el resultado no depende del orden', () => {
    const a = sim({ method: 'SCALING' });
    const b = sim({ method: 'UNIFORM' });
    const c = sim({ type: 'BUDGET', method: 'UNIFORM' });
    for (const order of [[a, b, c], [c, b, a], [b, c, a]]) {
      const r = pickSimulations(order);
      expect(r).toHaveLength(2);
      expect(r.find((x) => x.type === 'TARGET_CPA')?.method).toBe('UNIFORM');
    }
  });
  it('con el mismo método gana el rango que acaba más tarde; sin método (datos antiguos) va después', () => {
    const old = sim({ type: 'BUDGET', endDate: '2026-11-20' });
    const recent = sim({ type: 'BUDGET', endDate: '2026-11-27' });
    expect(pickSimulations([recent, old])[0].endDate).toBe('2026-11-27');
    expect(pickSimulations([old, recent])[0].endDate).toBe('2026-11-27');
    expect(pickSimulations([sim({ method: undefined }), sim({ method: 'SCALING' })])[0].method).toBe('SCALING');
  });
  it('parseSimulations conserva el método; las curvas usan una sola simulación por campaña', () => {
    const s = parseSimulations([{ campaignSimulation: { campaignId: '7', type: 'TARGET_CPA', modificationMethod: 'SCALING', targetCpaPointList: { points: [{ targetCpaScalingModifier: 1.2, costMicros: '9000000', biddableConversions: 1 }] } } }]);
    expect(s[0]).toMatchObject({ method: 'SCALING', points: [{ target: null, cost: 9 }] });
    const flat = sim({ type: 'BUDGET', endDate: '2026-11-20', points: [pt(10, 1), pt(20, 1), pt(30, 1)] });
    const steep = sim({ type: 'BUDGET', endDate: '2026-11-27', points: [pt(10, 1), pt(20, 2), pt(30, 3)] });
    expect(campaignCurves([flat, steep]).get('1')).toEqual(campaignCurves([steep, flat]).get('1'));
  });
});

describe('Google Ads · planificación con la base de datos (modo simulado, sin IA real)', () => {
  const SLUG = 'prueba-ads-planificacion';
  let tid = '';
  let userId = 0;
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads planificación', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    userId = Number(u?.id ?? 0);
  });
  afterAll(cleanup);
  const accountId = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0].id;
  const itemsOf = async (customerId: string) => {
    const acc = await accountId(customerId);
    const [r] = await db.select().from(adsPlanReviews).where(and(eq(adsPlanReviews.accountId, acc), eq(adsPlanReviews.status, 'abierta')));
    return db.select().from(adsPlanItems).where(eq(adsPlanItems.reviewId, r.id));
  };
  const has = (items: (typeof adsPlanItems.$inferSelect)[], cap: string, re: RegExp, status = 'mal') => items.some((i) => i.capability === cap && i.status === status && (re.test(i.title) || ((i.evidence as { lines?: string[] }).lines ?? []).some((l) => re.test(l))));

  it('una revisión por cuenta con un caso de cada cosa, referencia del sector y sin gastar IA', async () => {
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync, syncSchedules } = await import('@/lib/ads/sync');
    const { syncTerms } = await import('@/lib/ads/terms');
    const { runAuditAll } = await import('@/lib/ads/audit');
    const { evaluateAll } = await import('@/lib/ads/findings');
    const { runPlanningAll } = await import('@/lib/ads/plan');
    await saveCredentials(tid, 'SIM', 'prueba');
    // Descarga sin encender la descarga: así el planificador de la app local (con la imagen anterior y la misma base)
    // no recoge trabajos de esta cuenta de prueba mientras corre la prueba (causa de fallos intermitentes).
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 7, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    expect((await runFullSync(tid)).errors).toEqual([]);
    await saveGeneral(tid, { syncEnabled: false }, 'prueba');
    await syncSchedules(tid);
    for (const c of ['9990000001', '9990000002', '9990000003', '9990000004', '9990000005']) await syncTerms(tid, await accountId(c), { forceBatch: true });
    await runAuditAll(tid);
    await evaluateAll(tid, { mode: 'todas' });
    const planningNow = new Date();
    const r = await runPlanningAll(tid, { fresh: true, now: planningNow });
    expect(r.filter((x) => 'created' in x && x.created)).toHaveLength(5);
    const matureTo = addDays(zonedParts(planningNow, 'Europe/Madrid').date, -3);
    const data = await db.select().from(adsPlanData).where(eq(adsPlanData.tenantId, tid));
    for (const [kind, days] of [['ga4', 28], ['gsc', 90], ['palabras', 90], ['recursos_rendimiento', 30]] as const) {
      const rows = data.filter(x => x.kind === kind && x.ok);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every(x => x.dataFrom === addDays(matureTo, 1-days) && x.dataTo === matureTo)).toBe(true);
    }
    const reviews = await db.select().from(adsPlanReviews).where(eq(adsPlanReviews.tenantId, tid));
    expect(reviews.every(x => x.periodFrom === addDays(matureTo, -29) && x.periodTo === matureTo)).toBe(true);

    const clinic = await itemsOf('9990000001');
    expect(has(clinic, 'ANU-06', /sin dolor|superlativo/)).toBe(true);
    expect(has(clinic, 'EST-05', /segmentación/)).toBe(true);
    expect(has(clinic, 'LAN-05', /blog/)).toBe(true);
    const fonta = await itemsOf('9990000002');
    expect(has(fonta, 'PUJ-07', /mobile/i)).toBe(true);
    expect(has(fonta, 'TER-07', /«fontanero»/)).toBe(true);
    expect(has(fonta, 'ANU-01', /4 titulares|2 enlaces/)).toBe(true);
    expect(has(fonta, 'ANU-07', /calderas|teléfono distinto/)).toBe(true);
    expect(has(fonta, 'PRO-10', /sin sesión/)).toBe(true);
    const abog = await itemsOf('9990000003');
    expect(has(abog, 'NEG-02', /no puede atender/)).toBe(true);
    expect(has(abog, 'PLAN-03', /reducción/)).toBe(true);
    expect(has(abog, 'ANU-06', /Ganamos/)).toBe(true);
    expect(has(abog, 'ESC-06', /Cádiz/)).toBe(true);
    const ref = await itemsOf('9990000004');
    expect(has(ref, 'PUJ-10', /Tope de CPC/)).toBe(true);
    expect(has(ref, 'PUJ-07', /madrugada/)).toBe(true);
    expect(has(ref, 'ANU-07', /caducada/)).toBe(true);
    expect(has(ref, 'LAN-03', /lenta/)).toBe(true);
    const acad = await itemsOf('9990000005');
    expect(has(acad, 'ESC-02', /orgánicas/)).toBe(true);
    // Escalar: bloqueado mientras el cliente no diga si sus leads son buenos (luz gris).
    expect(acad.some((i) => i.capability === 'ESC-04' && /bloqueado/.test(i.title))).toBe(true);
    // Escenarios: hay curva de los simuladores (simulados) y el rango envuelve el valor central.
    const [rev] = await db.select().from(adsPlanReviews).where(and(eq(adsPlanReviews.accountId, await accountId('9990000005')), eq(adsPlanReviews.status, 'abierta')));
    const sc = (rev.summary as { scenarios: { leads: number; leadsLow: number; leadsHigh: number }[] }).scenarios;
    expect(sc).toHaveLength(3);
    expect(sc.every((x) => x.leadsLow <= x.leads && x.leads <= x.leadsHigh)).toBe(true);
    // Referencia del sector: dental y fontanería llegan a 3 cuentas (con los pares simulados); abogados no.
    const cells = await db.select().from(adsSectorReference).where(eq(adsSectorReference.tenantId, tid));
    expect(cells.map((c) => c.sectorKey).sort()).toEqual(['dental', 'fontaneria']);
    expect(cells.every((c) => c.nAccounts >= 3 && c.simulated)).toBe(true);
    expect(cells.every(c => c.periodFrom === addDays(matureTo, -89) && c.periodTo === matureTo)).toBe(true);
    expect(has(clinic, 'APR-04', /cuentas del sector/, 'info')).toBe(true);
    expect(abog.some((i) => i.capability === 'APR-04' && /Sin benchmark/.test(i.title))).toBe(true);
    // Simulaciones (2 dic 2026): el simulador devuelve TARGET_CPA en UNIFORM y SCALING, como Google; el grupo queda bien
    // y el archivo diario guarda una por campaña y tipo (antes fallaba entero con «ON CONFLICT … a second time»).
    const simData = await db.select().from(adsPlanData).where(and(eq(adsPlanData.tenantId, tid), eq(adsPlanData.kind, 'simulaciones')));
    expect(simData.length).toBeGreaterThan(0);
    expect(simData.every((d) => d.ok)).toBe(true);
    const archived = await db.select().from(adsSimulationDaily).where(eq(adsSimulationDaily.tenantId, tid));
    expect(archived.some((x) => x.simType === 'TARGET_CPA')).toBe(true);
    // Ni un céntimo de IA: el modo simulado no llama a ningún modelo (tampoco embeddings).
    expect((await db.select().from(aiJobs).where(and(eq(aiJobs.tenantId, tid), sql`${aiJobs.function} LIKE 'ads\\_%'`))).length).toBe(0);
  }, 600_000);

  it('el semáforo en verde abre el argumento de escalar; responder «hecho» deja la predicción para medirla', async () => {
    const { setLeadQuality, respondToPlanItem, requestAdDraft } = await import('@/lib/ads/plan-decisions');
    const { runPlanning, collectApplied, evaluateDue } = await import('@/lib/ads/plan');
    const store = await import('@/lib/ads/store');
    const who = { id: userId, name: 'Prueba', email: 'prueba@kijutech.com' };
    const acad = await accountId('9990000005');
    await setLeadQuality(tid, who, acad, 'ok', 'de 7, 6 buenos');
    await runPlanning(tid, acad, { fresh: true });
    const items = await itemsOf('9990000005');
    const lights = (await db.select().from(adsPlanReviews).where(and(eq(adsPlanReviews.accountId, acad), eq(adsPlanReviews.status, 'abierta'))))[0].summary as { lights: { green: boolean } };
    if (lights.lights.green) expect(items.some((i) => i.capability === 'ESC-04' && i.status === 'mal' && i.risk === 'RC')).toBe(true);
    else expect(items.some((i) => i.capability === 'ESC-04' && /bloqueado/.test(i.title))).toBe(true);

    // «Hecho» a la propuesta R2 de capacidad de Abogados → resultado por medir; al evaluarlo sin datos, «sin datos».
    const abog = await accountId('9990000003');
    const neg = (await itemsOf('9990000003')).find((i) => i.capability === 'NEG-02' && i.risk === 'R2')!;
    const {adsChangeEvents}=await import('@/lib/db/schema');
    const {planView}=await import('@/lib/ads/plan-views');
    const campaignNativeId=(neg.evidence.campaignNativeIds as string[])[0];
    const changeAt=new Date(Math.max(Date.now(),neg.createdAt.getTime()+1000));
    await db.insert(adsChangeEvents).values({tenantId:tid,accountId:abog,campaignNativeId,
      eventResourceName:'test:otro-presupuesto',changeAt,changeAtLocal:'2026-12-18 10:00:00',
      actorClass:'agencia',resourceType:'CAMPAIGN_BUDGET',operation:'UPDATE'});
    await collectApplied(tid,(await store.getAccount(tid,abog))!,new Date());
    expect(await db.select().from(adsOutcomes).where(eq(adsOutcomes.sourceId,neg.id))).toHaveLength(0);
    expect((await planView(tid,abog))?.items.find(i=>i.id===neg.id)).toMatchObject({changedSincePlan:true,operations:[]});
    await expect(respondToPlanItem(tid, who, neg.id, 'no_aplica', null)).rejects.toThrow(/motivo/);
    expect((await respondToPlanItem(tid, who, neg.id, 'hecho', null)).message).toMatch(/predicción/);
    const acc = (await store.getAccount(tid, abog))!;
    expect(await collectApplied(tid, acc, new Date())).toBeGreaterThan(0);
    const [o] = await db.select().from(adsOutcomes).where(eq(adsOutcomes.sourceId, neg.id));
    expect(o).toMatchObject({ status: 'esperando', actionKey: 'bajar_presupuesto_capacidad' });
    // Rehacer copia el «hecho» a un elemento nuevo: no se mide dos veces.
    await runPlanning(tid, abog, { fresh: true });
    await collectApplied(tid, acc, new Date());
    expect((await db.select().from(adsOutcomes).where(and(eq(adsOutcomes.accountId, abog), eq(adsOutcomes.actionKey, 'bajar_presupuesto_capacidad')))).length).toBe(1);
    const later = new Date(Date.now() + 40 * 86_400_000);
    await evaluateDue(tid, later);
    const [o2] = await db.select().from(adsOutcomes).where(eq(adsOutcomes.id, o.id));
    expect(o2.status).toBe('sin_datos'); // los días de después aún no existen: no se inventa un veredicto

    // Borrador de anuncio simulado: queda en la revisión, anclado y sin gastar.
    const r = await requestAdDraft(tid, who, await accountId('9990000001'), '11000011');
    expect(r.message).toMatch(/Borrador listo/);
    const [d] = await db.select().from(adsPlanItems).where(eq(adsPlanItems.id, r.itemId));
    expect(d).toMatchObject({ kind: 'borrador', capability: 'ANU-05' });

    // Experimento: con menos de 4 campañas no hay control dentro de la cuenta.
    const { createExperiment } = await import('@/lib/ads/plan');
    await expect(createExperiment(tid, who, abog, { title: 'x', capability: 'ANU-01', campaignNativeIds: ['3300001', '3300002'] })).rejects.toThrow(/al menos 4/);

    // Preguntar a la cuenta (INF-06): cifras con fechas explícitas, solo lectura.
    const { askAccount } = await import('@/lib/ads/plan-tool');
    const text = await askAccount(tid, 'Abogados');
    expect(text).toMatch(/SIMULADA/);
    expect(text).toMatch(/\d{4}-\d{2}-\d{2}/);
  }, 300_000);

  it('la referencia del sector y la cifra propia usan el mismo periodo maduro aunque haya zonas horarias distintas', async () => {
    const { buildPlanInput, computeSectorReference } = await import('@/lib/ads/plan');
    const ps = await import('@/lib/ads/plan-store');
    const store = await import('@/lib/ads/store');
    const clinicId = await accountId('9990000001');
    const fontaId = await accountId('9990000002');
    const [fontaBefore] = await db.select().from(adsAccounts).where(eq(adsAccounts.id, fontaId));
    const today = zonedParts(new Date(), 'Europe/Madrid').date;
    // A esta hora Madrid ya está en «today» y Los Ángeles sigue en el día anterior.
    const now = new Date(`${today}T00:30:00Z`);
    expect(zonedParts(now, 'Europe/Madrid').date).toBe(today);
    expect(zonedParts(now, 'America/Los_Angeles').date).toBe(addDays(today, -1));

    // El simulador da un coste constante por día: sin centinelas, dos ventanas desplazadas sumarían lo mismo.
    const sentinelLocal = addDays(today, -3); // solo entra en los 90 días locales de la clínica
    const sentinelRef = addDays(today, -4); // último día de la referencia común
    const { adsCampaigns, adsDailyCampaign } = await import('@/lib/db/schema');
    let sentinelCampaignId: string | null = null;
    try {
      const [sentinel] = await db.insert(adsCampaigns).values({ tenantId: tid, accountId: clinicId,
        nativeId: '99123456789', name: 'Control de fechas', channelType: 'SEARCH', status: 'ENABLED' }).returning();
      sentinelCampaignId = sentinel.id;
      await db.insert(adsDailyCampaign).values([
        { tenantId: tid, accountId: clinicId, campaignId: sentinel.id, day: sentinelLocal, cost: '123.00', clicks: 10, impressions: 100, conversions: '1' },
        { tenantId: tid, accountId: clinicId, campaignId: sentinel.id, day: sentinelRef, cost: '456.00', clicks: 10, impressions: 100, conversions: '1' },
      ]);
      await db.update(adsAccounts).set({ timeZone: 'America/Los_Angeles' }).where(eq(adsAccounts.id, fontaId));
      await computeSectorReference(tid, true, now);

      // Manda la cuenta más atrasada: todas las referencias comparten su último día maduro.
      const refTo = addDays(today, -4);
      const refFrom = addDays(refTo, -89);
      const refs = await db.select().from(adsSectorReference).where(eq(adsSectorReference.tenantId, tid));
      expect(refs.length).toBeGreaterThan(0);
      expect(refs.every((r) => r.periodFrom === refFrom && r.periodTo === refTo)).toBe(true);
      const dental = refs.find((r) => r.sectorKey === 'dental')!;
      expect(dental).toBeDefined();

      const clinic = (await store.getAccount(tid, clinicId))!;
      const input = await buildPlanInput(tid, clinic, now);
      const brandIds = new Set(input.campaigns.filter((c) => c.brand).map((c) => c.nativeId));
      const costBetween = async (from: string, to: string) =>
        (await ps.campaignTotals(clinicId, from, to))
          .filter((c) => c.channelType === 'SEARCH' && !brandIds.has(c.nativeId))
          .reduce((total, c) => total + c.cost, 0);

      const refCost = await costBetween(refFrom, refTo);
      expect(refCost).toBeGreaterThan(0);
      expect(input.sector.cell).not.toBeNull();
      expect(input.sector.own).not.toBeNull();
      expect(input.sector.own!.cost).toBeCloseTo(refCost, 2);
      // Control: con los 90 días locales de la clínica (hasta hoy − 3) saldría otra cifra.
      const localTo = addDays(today, -3);
      const localCost = await costBetween(addDays(localTo, -89), localTo);
      expect(Math.abs(localCost - refCost)).toBeGreaterThan(0.01);

      // Referencia antigua: la cifra propia se calcula en el periodo guardado, no en el de hoy.
      const oldFrom = addDays(refFrom, -7);
      const oldTo = addDays(refTo, -7);
      await db.update(adsSectorReference).set({ periodFrom: oldFrom, periodTo: oldTo }).where(eq(adsSectorReference.id, dental.id));
      const oldCost = await costBetween(oldFrom, oldTo);
      expect(Math.abs(oldCost - refCost)).toBeGreaterThan(0.01);
      const oldInput = await buildPlanInput(tid, clinic, now);
      expect(oldInput.sector.own).not.toBeNull();
      expect(oldInput.sector.own!.cost).toBeCloseTo(oldCost, 2);

      // Referencia inmadura: incluye días que aún reciben leads, así que no se usa.
      const immatureTo = addDays(today, -1);
      await db.update(adsSectorReference).set({ periodFrom: addDays(immatureTo, -89), periodTo: immatureTo }).where(eq(adsSectorReference.id, dental.id));
      const immatureInput = await buildPlanInput(tid, clinic, now);
      expect(immatureInput.sector.cell).toBeNull();
    } finally {
      if (sentinelCampaignId) {
        await db.delete(adsDailyCampaign).where(and(eq(adsDailyCampaign.tenantId, tid), eq(adsDailyCampaign.campaignId, sentinelCampaignId)));
        await db.delete(adsCampaigns).where(and(eq(adsCampaigns.tenantId, tid), eq(adsCampaigns.id, sentinelCampaignId)));
      }
      await db.update(adsAccounts).set({ timeZone: fontaBefore.timeZone }).where(eq(adsAccounts.id, fontaId));
      await computeSectorReference(tid, true, new Date());
    }
  }, 300_000);
});
