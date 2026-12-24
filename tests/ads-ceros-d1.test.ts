// Módulo Google Ads, mejora D1 de la revisión del 29 nov (docs/ads/REVISION-FABLE-29NOV.md §1; diseño: «Mejora D1» en
// docs/ads/DISENO-TECNICO-ADS.md): las alarmas de «cero» (medición rota, latido de leads, llamadas a cero).
//  - fórmula nueva: probabilidad de N días a cero como producto por días (valores calculados a mano);
//  - k con pocos datos → la de partida (o la estimada si es más prudente), dicho en la evidencia;
//  - medición rota con dos niveles (sospecha solo con segunda señal; alarma como antes) y prueba de la cuenta entera;
//  - latido de leads con la esperanza de cada día de la semana.
// Solo reglas puras: sin base de datos ni red.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THRESHOLDS,
  estimateKInfo,
  K_MAX,
  kText,
  nbZeroProbability,
  nbZeroRunProbability,
  ruleMeasurementBroken,
  weekdayOf,
  type AccountInput,
  type ActionIn,
  type ConversionIn,
  type DailyIn,
  type LandingIn
} from '@/lib/ads/finding-rules';
import { ruleCalls, ruleLeadDelivery, weekdayMeans, type CrmIn, type LeadDayIn } from '@/lib/ads/signal-rules';
import { addDays, SOURCES, type AdsSource, type SourceHealth } from '@/lib/ads/rules';

const TODAY = '2026-11-25'; // miércoles
const YESTERDAY = '2026-11-24';
const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;
const days = (n: number, to = YESTERDAY) => Array.from({ length: n }, (_, i) => addDays(to, -i)).reverse();
const act = (n: number, over: Partial<ActionIn> = {}): ActionIn => ({ resourceName: `customers/1/conversionActions/${n}`, name: `Acción ${n}`, primaryForGoal: true, includeInConversions: true, status: 'ENABLED', category: 'SUBMIT_LEAD_FORM', type: 'WEBPAGE', ...over });
const CALL = act(9, { name: 'Llamada', category: 'PHONE_CALL_LEAD', type: 'AD_CALL' });

function input(over: Partial<AccountInput> = {}): AccountInput {
  return {
    accountId: 'acc',
    name: 'Cuenta',
    status: 'ENABLED',
    currency: 'EUR',
    today: TODAY,
    hour: 12,
    now: new Date(`${TODAY}T11:00:00Z`),
    campaigns: [{ nativeId: '1', name: 'Campaña 1', status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: 'b1', startDate: '2025-01-01', endDate: null, adSchedule: null }],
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
    actions: [act(1)],
    goal: null,
    health: { ...SANA },
    t: { ...DEFAULT_THRESHOLDS },
    ...over
  };
}

/** 120 días con 40 clics; conversiones de cada acción por día según `conv(acción, día, índice)`; las de los últimos `zero` días a cero. */
function series(actions: ActionIn[], conv: (a: ActionIn, d: string, i: number) => number, zero: number): { daily: DailyIn[]; conversions: ConversionIn[] } {
  const ds = days(120);
  const stop = addDays(YESTERDAY, -(zero - 1));
  return {
    daily: ds.map((d) => ({ campaignNativeId: '1', day: d, cost: 50, impressions: 1000, clicks: 40, conversions: 0 })),
    conversions: ds.flatMap((d, i) => actions.map((a) => ({ conversionAction: a.resourceName, day: d, conversionsByConvDate: zero > 0 && d >= stop ? 0 : conv(a, d, i) })))
  };
}

function crm(leads: (d: string) => LeadDayIn, to = YESTERDAY): CrmIn {
  return { provider: 'simulado', health: 'sana', lastOkAt: new Date(`${TODAY}T03:00:00Z`), lastError: null, dataFrom: addDays(to, -119), completeThrough: to, days: days(120, to).map(leads) };
}

describe('mejora D1: probabilidad de una racha a cero, día a día', () => {
  it('producto por días de (k / (k + e))^k: valores a mano', () => {
    // Dos días con e = 1 y k = 2: (2/3)² · (2/3)² = 16/81.
    expect(nbZeroRunProbability([{ e: 1 }, { e: 1 }], 2)).toBeCloseTo(16 / 81, 10);
    // Un día sin esperanza no cuenta (factor 1): (1/3)^1.
    expect(nbZeroRunProbability([{ e: 0 }, { e: 2 }], 1)).toBeCloseTo(1 / 3, 10);
    // Sin k válida, Poisson: e^(−Σe).
    expect(nbZeroRunProbability([{ e: 1 }, { e: 2 }], Infinity)).toBeCloseTo(Math.exp(-3), 10);
    expect(nbZeroRunProbability([], 2)).toBe(1);
    // Una sola ventana: igual que la fórmula de una ventana.
    expect(nbZeroRunProbability([{ e: 4.5 }], 2)).toBeCloseTo(nbZeroProbability(4.5, 2), 12);
  });

  it('siempre por debajo de aplicar la fórmula de una ventana a la suma (la forma antigua era la más pesimista)', () => {
    expect(nbZeroRunProbability([{ e: 1 }, { e: 1 }], 2)).toBeLessThan(nbZeroProbability(2, 2)); // 0,198 frente a 0,25
  });

  it('con k = 2 y 1 lead al día: 8 días a cero no bastan con α = 0,001 y 9 sí (antes hacían falta 61)', () => {
    const run = (n: number) => Array.from({ length: n }, () => ({ e: 1 }));
    // (4/9)^8 = 65536 / 43046721 ≈ 0,001522; (4/9)^9 = 262144 / 387420489 ≈ 0,000677.
    expect(nbZeroRunProbability(run(8), 2)).toBeCloseTo(65536 / 43046721, 10);
    expect(nbZeroRunProbability(run(9), 2)).toBeCloseTo(262144 / 387420489, 10);
    expect(nbZeroRunProbability(run(8), 2)).toBeGreaterThan(0.001);
    expect(nbZeroRunProbability(run(9), 2)).toBeLessThan(0.001);
    expect(nbZeroProbability(9, 2)).toBeGreaterThan(0.001); // la fórmula antigua aún no avisaba
  });

  it('k con pocos datos: la de partida, salvo que los datos muestren más dispersión; y se dice en la evidencia', () => {
    expect(DEFAULT_THRESHOLDS.medicionKDefecto).toBe(5);
    // 56 días con e = 0,5 (Σe² = 14 < 50) y datos de Poisson: el estimador iría al tope; se usa la de partida.
    const thin = Array.from({ length: 56 }, (_, i) => ({ x: i % 2, e: 0.5 }));
    expect(estimateKInfo(thin, 5)).toEqual({ k: 5, source: 'defecto' });
    expect(kText({ k: 5, source: 'defecto' })).toMatch(/por defecto: pocos datos/);
    // Pocos datos pero muy agrupados (más dispersión que k = 5): se usa la estimada, que es la prudente.
    const lumpyThin = Array.from({ length: 56 }, (_, i) => ({ x: i % 8 === 0 ? 4 : 0, e: 0.5 }));
    const ki = estimateKInfo(lumpyThin, 5);
    expect(ki.source).toBe('pocos_datos');
    expect(ki.k).toBeLessThan(5);
    // Datos suficientes (e = 2, Σe² = 224): la estimada.
    const rich = Array.from({ length: 56 }, (_, i) => ({ x: [2, 1, 3, 2, 2, 1, 3][i % 7], e: 2 }));
    expect(estimateKInfo(rich, 5)).toEqual({ k: K_MAX, source: 'datos' });
    // Menos de 28 días: la de partida.
    expect(estimateKInfo([{ x: 1, e: 3 }], 5)).toEqual({ k: 5, source: 'defecto' });
  });
});

describe('mejora D1: medición rota con dos niveles', () => {
  // 1 conversión al día con 40 clics: e = 1 por día, k estimada = 50 (sin más variación que Poisson; Σe² = 56).
  // Por día, (50/51)^50 = e^(−50·ln 1,02) ≈ 0,3716. 4 días ≈ 0,01906 (sospecha); 6 días ≈ 0,00263 (sospecha);
  // 7 días ≈ 0,000977 (alarma).
  const A = act(1);
  const s = (zero: number) => series([A], () => 1, zero);
  const KEY = `medicion:acc:${A.resourceName}`;
  const crmGoogle = crm((d) => ({ day: d, total: 2, paid: 1, google: 1 }));

  it('p entre α y el umbral de sospecha, sin segunda señal: no avisa, lo dice en el motivo y no resuelve a ciegas', () => {
    const r = ruleMeasurementBroken(input(s(4)));
    expect(r.findings).toEqual([]);
    expect(r.reason).toMatch(/sospecha sin segunda señal/);
    expect(r.uncheckedCauses).toContain(KEY);
  });

  it('sospecha con el CRM recibiendo leads de Google: avisa con confianza «media»', () => {
    const r = ruleMeasurementBroken(input({ ...s(4), crm: crmGoogle }));
    expect(r.outcome).toBe('hallazgo');
    const f = r.findings[0];
    expect(f).toMatchObject({ kind: 'medicion_rota', causeKey: KEY, confidence: 'media', channel: 'parte' });
    expect(f.title).toMatch(/^Posible medición rota/);
    expect(f.data).toMatchObject({ level: 'sospecha', secondSignals: ['crm'], kSource: 'datos' });
    expect(Number(f.data.p0)).toBeCloseTo(Math.pow(50 / 51, 200), 6);
    expect(f.lines.join(' ')).toMatch(/Es una sospecha, no una alarma/);
  });

  it('sospecha con el formulario cambiado o con la prueba del formulario fallando', () => {
    const landing: LandingIn = { url: 'https://x.es/a', urlNormalized: 'https://x.es/a', cost7d: 70, clicks7d: 30, lastCheckAt: null, lastCheckStatus: '200', lastCheckOk: true, consecutiveFailures: 0, campaignNativeIds: ['1'] };
    const changed = ruleMeasurementBroken(input({ ...s(4), accountType: 'contactos', landing: [{ ...landing, formChangedAt: new Date(`${addDays(YESTERDAY, -3)}T10:00:00Z`) }] }));
    expect(changed.findings[0]?.data.secondSignals).toEqual(['formulario_cambiado']);
    const failing = ruleMeasurementBroken(input({ ...s(4), accountType: 'contactos', landing: [{ ...landing, formStatus: 'sin_formulario', formFailures: 2 }] }));
    expect(failing.findings[0]?.data.secondSignals).toEqual(['prueba_formulario']);
    // Un fallo suelto de la prueba no es señal.
    expect(ruleMeasurementBroken(input({ ...s(4), accountType: 'contactos', landing: [{ ...landing, formStatus: 'sin_formulario', formFailures: 1 }] })).findings).toEqual([]);
  });

  it('por encima del umbral de sospecha no avisa aunque haya segunda señal', () => {
    const r = ruleMeasurementBroken(input({ ...s(3), crm: crmGoogle })); // (50/51)^150 ≈ 0,051
    expect(r.findings).toEqual([]);
  });

  it('p < α: alarma como antes (confianza alta desde 3 días), con o sin segunda señal', () => {
    const r = ruleMeasurementBroken(input(s(7)));
    expect(r.findings[0]).toMatchObject({ causeKey: 'medicion:acc:cuenta', confidence: 'alta' });
    expect(r.findings[0].title).toBe('Cuenta lleva 7 días sin leads (lo normal es uno al día)');
    expect(r.findings[0].channel).toBe('interrupcion');
    expect(r.findings[0].data.level).toBe('alarma');
    expect(Number(r.findings[0].data.p0)).toBeLessThan(DEFAULT_THRESHOLDS.medicionAlfa);
    expect(r.findings[0].lines.join(' ')).toMatch(/día a día, k = 50\.0, estimada/);
  });
});

describe('mejora D1: prueba de la cuenta entera', () => {
  // Dos formularios que se reparten 1 conversión al día (28 cada uno en 8 semanas: ninguno llega solo a 30).
  const A = act(1);
  const B = act(2);
  const KEY_A = `medicion:acc:${A.resourceName}`;
  const alt = (zero: number) => series([A, B, CALL], (a, _d, i) => (a === CALL ? 1 : a === A ? i % 2 : (i + 1) % 2), zero);

  it('ninguna acción llega a 30, pero la suma sí pasa de 15: 7 días a cero → hallazgo de la cuenta', () => {
    const r = ruleMeasurementBroken(input({ ...alt(7), actions: [A, B, CALL] }));
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ causeKey: 'medicion:acc:cuenta', kind: 'medicion_rota' });
    expect(r.findings[0].data).toMatchObject({ action: null, actions: [A.resourceName, B.resourceName, CALL.resourceName], level: 'alarma' });
    expect(r.findings[0].lines.join(' ')).toMatch(/Prueba de la cuenta entera/);
    // Es la misma causa que la de cada acción: sus avisos vivos quedan sustituidos por este.
    for (const x of [A, B]) expect(r.uncheckedCauses ?? []).not.toContain(`medicion:acc:${x.resourceName}`);
  });

  it('sin racha a cero: «ok», y el motivo dice que la cuenta entera sí se comprobó', () => {
    const r = ruleMeasurementBroken(input({ ...alt(0), actions: [A, B, CALL] }));
    expect(r.outcome).toBe('ok');
    expect(r.reason).toMatch(/cuenta entera sí se comprobó/);
  });

  it('si están todas a cero avisa solo la de la cuenta; si una sigue contando, solo la acción a cero', () => {
    const s = series([A, B], (a) => (a === A ? 2 : 1), 7);
    const r = ruleMeasurementBroken(input({ ...s, actions: [A, B] }));
    expect(r.findings.map((f) => f.causeKey)).toEqual(['medicion:acc:cuenta']);
    const una = { ...s, conversions: s.conversions.map((c) => (c.conversionAction === B.resourceName ? { ...c, conversionsByConvDate: 1 } : c)) };
    const f = ruleMeasurementBroken(input({ ...una, actions: [A, B] })).findings;
    expect(f.map((x) => [x.causeKey, x.channel])).toEqual([[KEY_A, 'parte']]);
  });

  it('una sola acción con menos de 30 (20 en 8 semanas) se comprueba con el mínimo de la cuenta', () => {
    // 5 de cada 14 días con 1 conversión (20 en 8 semanas); los últimos 25 a cero (la racha real es de 31: los 6 días
    // anteriores del ciclo ya eran cero). e ≈ 0,36 al día, Σe² ≈ 7 → k = 5 por defecto; (5 / 5,36)^(5·31) ≈ 0,002 %.
    const s = series([A], (_a, _d, i) => (i % 14 < 5 ? 1 : 0), 25);
    const r = ruleMeasurementBroken(input({ ...s, actions: [A] }));
    expect(r.findings[0]?.causeKey).toBe('medicion:acc:cuenta');
  });

  it('con menos de 15 en la cuenta: «sin datos para afirmar»', () => {
    const s = series([A, B], (_a, _d, i) => (i % 14 === 0 ? 1 : 0), 7);
    const r = ruleMeasurementBroken(input({ ...s, actions: [A, B] }));
    expect(r.outcome).toBe('ok');
    expect(r.reason).toMatch(/^sin datos para afirmar.*en la cuenta/);
    expect(r.uncheckedCauses).toContain('medicion:acc:cuenta');
  });
});

describe('mejora D1: latido de leads con la esperanza de cada día de la semana', () => {
  // 6 leads cada día laborable y ninguno en fin de semana.
  const leads = (brokenFrom: string) => (d: string): LeadDayIn => {
    const wd = weekdayOf(d);
    const n = d >= brokenFrom || wd === 0 || wd === 6 ? 0 : 6;
    return { day: d, total: n, paid: n, google: n };
  };
  const SAT = '2026-11-21';

  it('media por día de la semana', () => {
    const ds = days(14);
    const m = weekdayMeans(ds, (d) => (weekdayOf(d) === 0 ? 0 : 6), 1);
    expect(m[0]).toBe(0);
    expect(m[3]).toBe(6);
    expect(weekdayMeans([], () => 1, 2.5)).toEqual([2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5]);
  });

  const at = (yesterday: string, brokenFrom: string) => {
    const today = addDays(yesterday, 1);
    return ruleLeadDelivery(input({ today, now: new Date(`${today}T11:00:00Z`), covered: new Set(days(120, yesterday)), crm: crm(leads(brokenFrom), yesterday) }));
  };
  const latido = (r: ReturnType<typeof ruleLeadDelivery>) => r.findings.find((x) => x.causeKey === 'entrega:acc:latido');

  it('un fin de semana sin leads en un negocio que no los recibe en fin de semana no es raro (p = 1)', () => {
    expect(latido(at('2026-11-22', SAT))).toBeUndefined();
  });

  it('sábado, domingo y lunes sin leads: solo cuenta el lunes, (50/56)^50 ≈ 0,35 % > 0,1 %: aún no salta', () => {
    expect(latido(at('2026-11-23', SAT))).toBeUndefined();
    expect(Math.pow(50 / 56, 50)).toBeGreaterThan(DEFAULT_THRESHOLDS.leadsAlfa);
  });

  it('miércoles y jueves sin leads: salta; con la media plana de antes (k ≈ 6 inflada por los fines de semana) no saltaba', () => {
    const f = latido(at('2026-11-19', '2026-11-18'));
    expect(f).toBeDefined();
    expect(f!.data).toMatchObject({ run: 2, expected: 12, kSource: 'datos' });
    expect(Number(f!.data.p0)).toBeCloseTo(Math.pow(50 / 56, 100), 10);
    expect(f!.lines.join(' ')).toMatch(/12\.0 esperados en estos 2 días según su día de la semana/);
    // Antes: media plana 30/7 ≈ 4,29 al día; k por momentos con esa media = 6,0; (6 / (6 + 8,57))^6 ≈ 0,49 %.
    expect(nbZeroProbability((30 / 7) * 2, 6)).toBeGreaterThan(DEFAULT_THRESHOLDS.leadsAlfa);
  });
});

describe('mejora D1: el diagnóstico no trata una sospecha como hecho firme', () => {
  it('medición rota en nivel sospecha → confianza media; alarma y otros hechos → alta', async () => {
    const { factConfidence } = await import('@/lib/ads/diagnosis');
    expect(factConfidence({ kind: 'medicion_rota', evidence: { data: { level: 'sospecha' } } })).toBe('media');
    expect(factConfidence({ kind: 'medicion_rota', evidence: { data: { level: 'alarma' } } })).toBe('alta');
    expect(factConfidence({ kind: 'medicion_rota', evidence: { data: {} } })).toBe('alta'); // hallazgos de antes de D1
    expect(factConfidence({ kind: 'landing_caida', evidence: null })).toBe('alta');
  });

  it('el diagnóstico conserva su k de partida (2): su α se calibró con ella', () => {
    expect(DEFAULT_THRESHOLDS.diagKDefecto).toBe(2);
  });
});

describe('mejora D1: llamadas a cero día a día', () => {
  it('la probabilidad de la evidencia es el producto por días con la k de partida si hay pocos datos', () => {
    const F = act(1);
    // Formularios 3 al día; llamadas 0,5 al día (una cada dos días, 28 en 8 semanas: Σe² = 14 → k por defecto) y a cero 12 días.
    const stop = addDays(YESTERDAY, -11);
    const ds = days(120);
    const daily = ds.map((d) => ({ campaignNativeId: '1', day: d, cost: 50, impressions: 1000, clicks: 40, conversions: 0 }));
    const conversions = ds.flatMap((d, i) => [
      { conversionAction: F.resourceName, day: d, conversionsByConvDate: 3 },
      { conversionAction: CALL.resourceName, day: d, conversionsByConvDate: d >= stop ? 0 : i % 2 }
    ]);
    const r = ruleCalls(input({ daily, conversions, actions: [F, CALL], calls: { ok: true, error: null, syncedAt: null, from: null, to: null, rows: [] } }));
    const f = r.findings.find((x) => x.causeKey === 'llamadas_cero:acc');
    expect(f).toBeDefined();
    expect(f!.data.kSource).toBe('defecto');
    // e = 0,5 por día y k = 5 durante 12 días: (5 / 5,5)^(5·12) = (10/11)^60 ≈ 0,33 %.
    expect(Number(f!.data.p0)).toBeCloseTo(Math.pow(10 / 11, 60), 8);
    expect(f!.lines.join(' ')).toMatch(/k = 5\.0 por defecto/);
  });
});
