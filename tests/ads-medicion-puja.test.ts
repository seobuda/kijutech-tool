// Módulo Google Ads, mejoras D9 y G3 de la revisión del 29 nov (docs/ads/REVISION-FABLE-29NOV.md; diseño: «Mejora D9 y
// G3» en docs/ads/DISENO-TECNICO-ADS.md):
//  - D9: la otra mitad de la medición rota, conversiones infladas o duplicadas (cola superior de la binomial negativa,
//    dos niveles como D1, prueba de la cuenta entera para la acción nueva que duplica, cruce con el CRM) y el control de
//    la auditoría «un lead que cuenta todas»;
//  - G3: el estado de Smart Bidding (aprendiendo, limitada, mal configurada) rebaja a «media» los hallazgos estadísticos
//    de esa campaña y lo explica; reglas compartidas con el PUJ-01 del diagnóstico.
// Reglas puras y el modo simulado (sin base de datos ni red).
import { describe, expect, it } from 'vitest';
import {
  applyBiddingContext,
  currentBidding,
  DEFAULT_THRESHOLDS,
  draft,
  inflationTest,
  nbUpperTail,
  ruleMeasurementBroken,
  runRule,
  type AccountInput,
  type ActionIn,
  type ConversionIn,
  type DailyIn,
  type FindingDraft,
  type RuleResult
} from '@/lib/ads/finding-rules';
import { biddingKind, biddingStatusText, learnsFromConversionChange, pujObservations, summarizeBidding, type BiddingDay } from '@/lib/ads/bidding-status';
import { ctlConversions, type AuditInput } from '@/lib/ads/audit-rules';
import type { CrmIn, LeadDayIn } from '@/lib/ads/signal-rules';
import { addDays, dayClosed, SOURCES, zonedParts, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { previousMonthMadrid, settledNow } from './ads-reloj';
import { simCrm, simQuery } from '@/lib/ads/sim';
import type { AdsQuery } from '@/lib/ads/queries';

const TODAY = '2026-11-25';
const YESTERDAY = '2026-11-24';
const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;
const days = (n: number, to = YESTERDAY) => Array.from({ length: n }, (_, i) => addDays(to, -i)).reverse();
const act = (n: number, over: Partial<ActionIn> = {}): ActionIn => ({ resourceName: `customers/1/conversionActions/${n}`, name: `Acción ${n}`, primaryForGoal: true, includeInConversions: true, status: 'ENABLED', category: 'SUBMIT_LEAD_FORM', type: 'WEBPAGE', countingType: 'ONE_PER_CLICK', ...over });

function input(over: Partial<AccountInput> = {}): AccountInput {
  return {
    accountId: 'acc',
    name: 'Cuenta',
    status: 'ENABLED',
    currency: 'EUR',
    today: TODAY,
    hour: 12,
    now: new Date(`${TODAY}T11:00:00Z`),
    campaigns: [
      { nativeId: '1', name: 'Campaña 1', status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: 'b1', startDate: '2025-01-01', endDate: null, adSchedule: null },
      { nativeId: '2', name: 'Campaña 2', status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: 'b2', startDate: '2025-01-01', endDate: null, adSchedule: null }
    ],
    budgets: [],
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

/** 120 días con 40 clics en la campaña 1; conversiones por acción y día; en los últimos 7 días, `recent` por día. */
function series(actions: ActionIn[], base: (a: ActionIn, i: number) => number, recent: (a: ActionIn, i: number) => number): { daily: DailyIn[]; conversions: ConversionIn[] } {
  const ds = days(120);
  const from = addDays(YESTERDAY, -6);
  return {
    daily: ds.map((d) => ({ campaignNativeId: '1', day: d, cost: 50, impressions: 1000, clicks: 40, conversions: 0 })),
    conversions: ds.flatMap((d, i) => actions.map((a) => ({ conversionAction: a.resourceName, day: d, conversionsByConvDate: d >= from ? recent(a, i) : base(a, i) })))
  };
}
function crm(leads: (d: string) => LeadDayIn): CrmIn {
  return { provider: 'simulado', health: 'sana', lastOkAt: new Date(`${TODAY}T03:00:00Z`), lastError: null, dataFrom: addDays(YESTERDAY, -119), completeThrough: YESTERDAY, days: days(120).map(leads) };
}

describe('mejora D9: cola superior de la binomial negativa', () => {
  it('valores a mano', () => {
    // Poisson μ = 2: P(X ≥ 1) = 1 − e^−2; μ = 1: P(X ≥ 3) = 1 − e^−1 · 2,5.
    expect(nbUpperTail(1, 2, Infinity)).toBeCloseTo(1 - Math.exp(-2), 10);
    expect(nbUpperTail(3, 1, Infinity)).toBeCloseTo(1 - Math.exp(-1) * 2.5, 10);
    // Geométrica (r = 1) de media 1: P(X ≥ n) = (1/2)^n.
    expect(nbUpperTail(4, 1, 1)).toBeCloseTo(1 / 16, 10);
    expect(nbUpperTail(10, 1, 1)).toBeCloseTo(1 / 1024, 10);
    // Fraccionaria: se redondea hacia abajo (lo prudente). Cero o menos: 1.
    expect(nbUpperTail(4.9, 1, 1)).toBeCloseTo(1 / 16, 10);
    expect(nbUpperTail(0, 3, 2)).toBe(1);
    // Con r grande se acerca a Poisson; con r pequeño la cola pesa más (más prudente).
    expect(nbUpperTail(15, 7, 1e6)).toBeCloseTo(nbUpperTail(15, 7, Infinity), 5);
    expect(nbUpperTail(15, 7, 5)).toBeGreaterThan(nbUpperTail(15, 7, 50));
  });

  it('la prueba de 7 días: esperanza con la tasa de 8 semanas y ventana entera', () => {
    const A = act(1);
    const s = series([A], () => 1, () => 3);
    const z = inflationTest(input(s), (d) => s.conversions.find((c) => c.day === d)!.conversionsByConvDate, () => 40, 30);
    expect(z).toMatchObject({ status: 'probada', from: addDays(YESTERDAY, -6), to: YESTERDAY, obs: 21, clicks: 280 });
    if (z.status !== 'probada') throw new Error('sin probar');
    expect(z.mu).toBeCloseTo(7, 10);
    expect(z.ratio).toBeCloseTo(3, 10);
    // Con un día de la ventana sin cubrir no se afirma nada.
    const covered = new Set(days(120).filter((d) => d !== addDays(YESTERDAY, -2)));
    expect(inflationTest(input({ ...s, covered }), () => 1, () => 40, 30)).toEqual({ status: 'incompleto' });
  });
});

describe('mejora D9: medición inflada dentro del hallazgo 12', () => {
  const A = act(1);
  const KEY = `medicion:acc:${A.resourceName}:inflada`;

  it('B2: el triple sin segunda señal es una alarma que no afirma «inflada»: confianza media y sin hablar de Smart Bidding', () => {
    const r = ruleMeasurementBroken(input({ ...series([A], () => 1, () => 3), actions: [A] }));
    expect(r.outcome).toBe('hallazgo');
    expect(r.findings).toHaveLength(1);
    const f = r.findings[0];
    expect(f).toMatchObject({ kind: 'medicion_rota', causeKey: KEY, confidence: 'media', channel: 'parte', severity: 'media', scope: 'cuenta' });
    expect(f.title).toMatch(/^Conversiones muy por encima de lo normal: comprueba que no se cuentan de más \(«Acción 1», 3,0 veces/);
    expect(f.data).toMatchObject({ branch: 'inflada', level: 'alarma_sola', action: A.resourceName, obs: 21, mu: 7 });
    expect(Number(f.data.p)).toBeLessThan(DEFAULT_THRESHOLDS.medicionAlfa);
    expect(f.lines.join(' ')).toMatch(/puede ser una subida real/);
    expect(f.lines.join(' ')).not.toMatch(/Smart Bidding puja hacia conversiones que no existen/);
  });

  it('B2: el triple con el recuento «todas» sí es «Medición inflada», confianza alta', () => {
    const many = act(1, { countingType: 'MANY_PER_CLICK' });
    const [f] = ruleMeasurementBroken(input({ ...series([many], () => 1, () => 3), actions: [many] })).findings;
    expect(f).toMatchObject({ causeKey: KEY, confidence: 'alta' });
    expect(f.title).toMatch(/^Medición inflada: «Acción 1» cuenta 3,0 veces más conversiones/);
    expect(f.data).toMatchObject({ level: 'alarma', secondSignals: ['recuento_todas'] });
    expect(f.lines.join(' ')).toMatch(/Smart Bidding puja hacia conversiones que no existen/);
  });

  it('la rama de cero sigue igual y lleva su rama en la evidencia', () => {
    const r = ruleMeasurementBroken(input({ ...series([A], () => 1, () => 0), actions: [A] }));
    // Toda la cuenta a cero: una sola tarea, la de la cuenta (24 dic 2026).
    expect(r.findings[0]).toMatchObject({ causeKey: 'medicion:acc:cuenta', channel: 'interrupcion' });
    expect(r.findings[0].data.branch).toBe('cero');
  });

  it('subida significativa pero por debajo del doble de la tasa: no es una medición inflada', () => {
    // 1,7 veces con mucho volumen: muy improbable, pero puede ser una mejora real (landing, temporada).
    const r = ruleMeasurementBroken(input({ ...series([A], () => 4, () => 6.8), actions: [A] }));
    expect(r.findings).toEqual([]);
    // B2: la misma tasa (1,7 ≥ 1,5) con el recuento «todas» como segunda señal sí avisa.
    const many = act(1, { countingType: 'MANY_PER_CLICK' });
    const [f] = ruleMeasurementBroken(input({ ...series([many], () => 4, () => 6.8), actions: [many] })).findings;
    expect(f.data).toMatchObject({ branch: 'inflada', ratio: 1.7, secondSignals: ['recuento_todas'] });
  });

  it('B2: acción nueva que duplica a la de siempre con 1,93 veces: con un cambio de acción avisa; sin señal, nada', () => {
    const B = act(2, { name: 'Formulario (etiqueta nueva)' });
    // A, 2 al día siempre; B, nueva, cuenta 13 en la ventana (2 × 6 + 1). Cuenta entera: 27 frente a μ = 14 → 1,93 veces.
    const s = series([A, B], (a) => (a === A ? 2 : 0), (a, i) => (a === A ? 2 : i < 119 ? 2 : 1));
    expect(ruleMeasurementBroken(input({ ...s, actions: [A, B] })).findings).toEqual([]);
    const changes = [{ changeAt: new Date(`${addDays(YESTERDAY, -6)}T10:00:00Z`), userEmail: 'alguien@cliente.es', actorClass: 'cliente', clientType: 'GOOGLE_ADS_WEB_CLIENT', resourceType: 'CONVERSION_ACTION', campaignNativeId: null, operation: 'CREATE', changedFields: [], newValue: null }];
    const r = ruleMeasurementBroken(input({ ...s, actions: [A, B], changes }));
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ causeKey: 'medicion:acc:cuenta:inflada' });
    expect(r.findings[0].data).toMatchObject({ branch: 'inflada', obs: 27, mu: 14, ratio: 1.93, secondSignals: ['cambio_conversion'] });
    // D9-3 (tanda 3): con una acción nueva, el título dice desde cuándo cuenta (no «inflada»).
    expect(r.findings[0].title).toBe('Las conversiones se han duplicado desde que cuenta «Formulario (etiqueta nueva)»: comprueba que no es el mismo contacto dos veces');
    expect(r.findings[0].data.newActions).toEqual(['Formulario (etiqueta nueva)']);
  });

  it('B2: el CRM se compara con la suma de las acciones, no con una sola', () => {
    // Formulario A inflado: 30 en la ventana (5 + 5 + 4 × 5) frente a 1 al día de base; B, 2 al día siempre (14).
    // CRM: 25 leads de Google en la ventana (4 × 4 + 3 × 3). Antes: 25 ≥ 0,7 × 30 = 21 → «subida de verdad» y callaba.
    // Ahora: 25 < 0,7 × (30 + 14) = 30,8 → segunda señal «crm».
    const B = act(2, { name: 'WhatsApp', category: 'CONTACT' });
    const s = series([A, B], (a) => (a === A ? 1 : 2), (a, i) => (a === A ? (i < 115 ? 5 : 4) : 2));
    const w = days(7);
    const r = ruleMeasurementBroken(input({ ...s, actions: [A, B], crm: crm((d) => ({ day: d, total: 5, paid: 4, google: w.includes(d) ? (w.indexOf(d) < 4 ? 4 : 3) : 1 })) }));
    const f = r.findings.find((x) => x.causeKey === KEY);
    expect(f, JSON.stringify([r.reason, r.findings.map((x) => x.title)])).toBeTruthy();
    expect(f!.data).toMatchObject({ obs: 30, secondSignals: ['crm'] });
    expect(f!.lines.join(' ')).toMatch(/Google Ads cuenta 44 conversiones y al CRM solo llegaron 25 leads/);
  });

  it('sospecha sin segunda señal: no avisa, lo dice y no resuelve a ciegas; con el recuento «todas», avisa con «media»', () => {
    // Base 1 al día (k = 50 estimada); ventana 2 al día: 14 frente a μ = 7, p ≈ 1,3 % (entre α y el umbral de sospecha).
    const s = series([A], () => 1, () => 2);
    const z = inflationTest(input(s), (d) => s.conversions.find((c) => c.day === d)!.conversionsByConvDate, () => 40, 30);
    if (z.status !== 'probada') throw new Error('sin probar');
    expect(z.p).toBeGreaterThan(DEFAULT_THRESHOLDS.medicionAlfa);
    expect(z.p).toBeLessThan(DEFAULT_THRESHOLDS.medicionAlfaSospecha);
    const quiet = ruleMeasurementBroken(input({ ...s, actions: [A] }));
    expect(quiet.findings).toEqual([]);
    expect(quiet.reason).toMatch(/posible medición inflada sin segunda señal/);
    expect(quiet.uncheckedCauses).toContain(KEY);
    const many = act(1, { countingType: 'MANY_PER_CLICK' });
    const r = ruleMeasurementBroken(input({ ...s, actions: [many] }));
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ causeKey: KEY, confidence: 'media' });
    expect(r.findings[0].title).toMatch(/^Posible medición inflada/);
    expect(r.findings[0].data).toMatchObject({ level: 'sospecha', secondSignals: ['recuento_todas'] });
    expect(r.findings[0].lines.join(' ')).toMatch(/cuenta «todas» las conversiones de cada clic/);
  });

  it('más conversiones que clics en un día y acción de conversión cambiada: segundas señales', () => {
    const s = series([A], () => 1, () => 2);
    // D9-2 (tanda 3): solo cuenta un día con al menos 10 clics (12 conversiones con 10 clics).
    s.daily = s.daily.map((d) => (d.day === YESTERDAY ? { ...d, clicks: 10 } : d));
    s.conversions = s.conversions.map((c) => (c.day === YESTERDAY ? { ...c, conversionsByConvDate: 12 } : c));
    const changes = [{ changeAt: new Date(`${addDays(YESTERDAY, -5)}T10:00:00Z`), userEmail: 'alguien@cliente.es', actorClass: 'cliente', clientType: 'GOOGLE_ADS_WEB_CLIENT', resourceType: 'CONVERSION_ACTION', campaignNativeId: null, operation: 'UPDATE', changedFields: ['counting_type'], newValue: null }];
    const r = ruleMeasurementBroken(input({ ...s, actions: [A], changes }));
    expect(r.findings[0]?.data.secondSignals).toEqual(expect.arrayContaining(['mas_que_clics', 'cambio_conversion']));
  });

  it('el CRM confirma la subida: no se avisa (es demanda real) y se dice en el motivo', () => {
    const s = series([A], () => 1, () => 3);
    const r = ruleMeasurementBroken(input({ ...s, actions: [A], crm: crm((d) => ({ day: d, total: 4, paid: 3, google: d >= addDays(YESTERDAY, -6) ? 3 : 1 })) }));
    expect(r.findings).toEqual([]);
    expect(r.reason).toMatch(/el CRM confirma que es una subida de verdad/);
  });

  it('el CRM muy por debajo de lo que cuenta Google: segunda señal', () => {
    const s = series([A], () => 1, () => 2);
    const r = ruleMeasurementBroken(input({ ...s, actions: [A], crm: crm((d) => ({ day: d, total: 2, paid: 1, google: 1 })) }));
    expect(r.findings[0]?.data.secondSignals).toEqual(['crm']);
    expect(r.findings[0].lines.join(' ')).toMatch(/al CRM solo llegaron 7 leads/);
  });

  it('dos acciones que cuentan el mismo envío: la nueva no tiene base, la cuenta entera sí lo ve', () => {
    const B = act(2, { name: 'Formulario (etiqueta nueva)' });
    // La de siempre, 2 al día; la etiqueta nueva cuenta los mismos envíos desde hace 7 días: 28 frente a μ = 14.
    const s = series([A, B], (a) => (a === A ? 2 : 0), () => 2);
    const r = ruleMeasurementBroken(input({ ...s, actions: [A, B] }));
    expect(r.findings).toHaveLength(1);
    // B2: sin segunda señal es la alarma sola (confianza media); D9-3: el título dice que hay una acción nueva.
    expect(r.findings[0]).toMatchObject({ causeKey: 'medicion:acc:cuenta:inflada', confidence: 'media' });
    expect(r.findings[0].title).toMatch(/^Las conversiones se han duplicado desde que cuenta «Formulario \(etiqueta nueva\)»/);
    expect(r.findings[0].data).toMatchObject({ branch: 'inflada', level: 'alarma_sola', action: null, actions: [A.resourceName, B.resourceName] });
    expect(r.findings[0].lines.join(' ')).toMatch(/«Formulario \(etiqueta nueva\)» 14 \(nueva: no contó nada en las 8 semanas previas\)/);
    expect(r.uncheckedCauses).toContain(`medicion:acc:${B.resourceName}:inflada`);
  });

  it('pocas conversiones: ni cero ni inflada, «sin datos para afirmar»', () => {
    const s = series([A], (_a, i) => (i % 7 === 0 ? 1 : 0), () => 1);
    const r = ruleMeasurementBroken(input({ ...s, actions: [A] }));
    expect(r.findings).toEqual([]);
    expect(r.reason).toMatch(/^sin datos para afirmar/);
    expect(r.uncheckedCauses).toEqual(expect.arrayContaining([KEY, 'medicion:acc:cuenta:inflada']));
  });

  it('una inflación que dura no se resuelve sola cuando entra en la base (revisor)', () => {
    // Triple desde hace 25 días: la base de las 8 semanas previas ya lleva 18 días inflados y la tasa se queda por debajo
    // del doble. Frente a la base 4 semanas más antigua sigue siendo rara: la causa queda «sin comprobar».
    const start = addDays(YESTERDAY, -24);
    const s = series([A], () => 1, () => 3);
    s.conversions = s.conversions.map((c) => ({ ...c, conversionsByConvDate: c.day >= start ? 3 : 1 }));
    const r = ruleMeasurementBroken(input({ ...s, actions: [A] }));
    expect(r.findings.filter((f) => f.data.branch === 'inflada')).toEqual([]);
    expect(r.uncheckedCauses).toContain(KEY);
    // Con el recuento «todas», igual aunque la base antigua ya no lo vea.
    const many = act(1, { countingType: 'MANY_PER_CLICK' });
    const sm = series([many], () => 1, () => 1);
    expect(ruleMeasurementBroken(input({ ...sm, actions: [many] })).uncheckedCauses).toContain(KEY);
    // Una cuenta normal no deja la causa sin comprobar (se puede resolver).
    expect(ruleMeasurementBroken(input({ ...series([A], () => 1, () => 1), actions: [A] })).uncheckedCauses ?? []).not.toContain(KEY);
  });
});

describe('mejora D9: textos de la rama inflada (aviso al cliente)', () => {
  it('el aviso al cliente dice «contactos de más», no «dejaron de registrarse»', async () => {
    const { clientNoticeText } = await import('@/lib/ads/revision-rules');
    const { isInflatedMeasurement } = await import('@/lib/ads/medicion-rama');
    const inflada = clientNoticeText({ clientName: 'X', kind: 'medicion_rota', title: 'Medición inflada: «F» cuenta 3,0 veces…', lines: [], evidence: { data: { branch: 'inflada' } } })!;
    expect(inflada.subject).toBe('X: se están contando contactos de más');
    expect(inflada.body).toMatch(/más contactos de los que llegan de verdad/);
    const cero = clientNoticeText({ clientName: 'X', kind: 'medicion_rota', title: 'Medición rota: …', lines: [] })!;
    expect(cero.subject).toBe('X: no se están registrando los contactos');
    expect(isInflatedMeasurement({ kind: 'medicion_rota', title: 'Posible medición inflada: …' })).toBe(true);
    expect(isInflatedMeasurement({ kind: 'medicion_rota', title: 'Medición inflada', data: { branch: 'cero' } })).toBe(false);
    expect(isInflatedMeasurement({ kind: 'landing_caida', title: 'Medición inflada' })).toBe(false);
  });
});

describe('medición inflada en una tienda: en una compra «todas» es lo correcto', () => {
  const compra = (n: number, over: Partial<ActionIn> = {}) => act(n, { category: 'PURCHASE', countingType: 'MANY_PER_CLICK', ...over });
  const hallazgo = (a: ActionIn, accountType: AccountInput['accountType'], recent = 3) => ruleMeasurementBroken(input({ ...series([a], () => 1, () => recent), actions: [a], accountType })).findings[0];

  it('compra o sin categoría: ni señal ni consejo de contar «una»; habla de pedidos y de coste por venta', () => {
    for (const a of [compra(1), compra(1, { category: null })]) {
      const f = hallazgo(a, 'tienda');
      expect(f.data).toMatchObject({ level: 'alarma_sola', secondSignals: [] });
      expect(f.confidence).toBe('media');
      const t = `${f.title} ${f.lines.join(' ')}`;
      expect(t).not.toMatch(/«una»|«todas»|CPL/);
      expect(t).toMatch(/identificador de transacción/);
      expect(t).toMatch(/coste por venta/);
    }
  });
  it('con otra señal que lo prueba, tampoco pide «una»', () => {
    const f = hallazgo(compra(1), 'tienda', 60);
    expect(f.data.secondSignals).toEqual(['mas_que_clics']);
    expect(f.lines.join(' ')).toMatch(/ventas que no existen: no subas/);
    expect(f.lines.join(' ')).not.toMatch(/«una»|CPL|cada clic cuenta una vez/);
  });
  it('una acción de contacto dentro de una tienda, y las cuentas de contactos o sin tipo, siguen igual', () => {
    const many = act(1, { countingType: 'MANY_PER_CLICK' });
    const igual = hallazgo(many, 'contactos');
    expect(igual.data.secondSignals).toEqual(['recuento_todas']);
    expect(igual.lines.join(' ')).toMatch(/«una» en leads.*por este CPL/);
    for (const t of ['tienda', null, undefined] as const) expect(hallazgo(many, t)).toEqual(igual);
  });
  it('acción de compra nueva: el título pregunta por el mismo pedido', () => {
    const A = compra(1);
    const B = compra(2, { name: 'Compra (etiqueta nueva)' });
    const s = series([A, B], (a) => (a === A ? 2 : 0), (a, i) => (a === A ? 2 : i < 119 ? 2 : 1));
    const changes = [{ changeAt: new Date(`${addDays(YESTERDAY, -6)}T10:00:00Z`), userEmail: null, actorClass: 'cliente', clientType: 'GOOGLE_ADS_WEB_CLIENT', resourceType: 'CONVERSION_ACTION', campaignNativeId: null, operation: 'CREATE', changedFields: [], newValue: null }];
    const f = ruleMeasurementBroken(input({ ...s, changes, actions: [A, B], accountType: 'tienda' })).findings.find((x) => x.data.branch === 'inflada');
    expect(f?.title).toMatch(/no es el mismo pedido dos veces$/);
    // La causa y la rama son las de siempre: solo cambian las palabras.
    const c = ruleMeasurementBroken(input({ ...s, changes, actions: [A, B], accountType: 'contactos' })).findings.find((x) => x.data.branch === 'inflada');
    expect(f?.causeKey).toBe(c?.causeKey);
    expect(f?.data).toEqual(c?.data);
  });
});

describe('mejora D9: control de la auditoría «un lead que cuenta todas»', () => {
  const base = (actions: AuditInput['actions']): AuditInput => ({
    accountId: 'acc',
    name: 'Cuenta',
    currency: 'EUR',
    today: TODAY,
    now: new Date(`${TODAY}T11:00:00Z`),
    autoTagging: true,
    campaigns: [],
    daily: [],
    covered: new Set(),
    actions,
    conversions: [],
    landing: [],
    changes: [],
    data: {},
    ficha: null,
    t: { ...DEFAULT_THRESHOLDS }
  });
  const row = (over: Partial<AuditInput['actions'][number]> = {}) => ({ resourceName: 'customers/1/conversionActions/1', name: 'Formulario', category: 'SUBMIT_LEAD_FORM', primaryForGoal: true, includeInConversions: true, status: 'ENABLED', countingType: 'ONE_PER_CLICK', ...over });

  it('«una» en un lead: bien; «todas» en un lead principal: mal con el texto y el arreglo', () => {
    expect(ctlConversions(base([row()])).status).toBe('bien');
    const r = ctlConversions(base([row({ countingType: 'MANY_PER_CLICK' })]));
    expect(r.status).toBe('mal');
    expect(r.lines.join(' ')).toMatch(/«Formulario» cuenta cada envío del mismo clic: en leads debe ser una/);
    expect(r.todo.join(' ')).toMatch(/Recuento: «Una»/);
    expect(r.data.many).toEqual(['customers/1/conversionActions/1']);
  });

  it('tienda: una compra con «todas» está bien, y nunca se pide «Una» ni se degrada sin comprobar la compra', () => {
    const tienda = (actions: AuditInput['actions']) => ctlConversions({ ...base(actions), accountType: 'tienda' });
    expect(tienda([row({ name: 'Compra', category: 'PURCHASE', countingType: 'MANY_PER_CLICK' })]).status).toBe('bien');
    const otra = tienda([row({ name: 'Compra web', category: 'DEFAULT', countingType: 'MANY_PER_CLICK' })]);
    expect(otra.todo.join(' ')).toMatch(/comprobar que no cuentan la compra y, solo entonces/);
    expect([...otra.lines, ...otra.todo].join(' ')).not.toMatch(/«Una»|\blead/i);
    expect(tienda([]).todo.join(' ')).toMatch(/la acción de la compra/);
  });

  it('«todas» en una secundaria o en algo que no es un lead: no es este problema', () => {
    expect(ctlConversions(base([row(), row({ resourceName: 'x/2', name: 'WhatsApp', category: 'CONTACT', primaryForGoal: false, countingType: 'MANY_PER_CLICK' })])).status).toBe('bien');
    expect(ctlConversions(base([row(), row({ resourceName: 'x/3', name: 'Compra', category: 'PURCHASE', countingType: 'MANY_PER_CLICK' })])).status).toBe('bien');
  });
});

describe('mejora G3: estado de Smart Bidding compartido con el diagnóstico', () => {
  const run = (campaign: string, statuses: string[], to = YESTERDAY): BiddingDay[] => statuses.map((s, i) => ({ campaign, day: addDays(to, -(statuses.length - 1 - i)), biddingStatus: s }));

  it('tipos y textos para el equipo', () => {
    expect(biddingKind('LEARNING_BUDGET_CHANGE')).toBe('aprendiendo');
    expect(biddingKind('MULTIPLE_LEARNING')).toBe('aprendiendo');
    expect(biddingKind('MISCONFIGURED_CONVERSION_TYPES')).toBe('mal_configurada');
    expect(biddingKind('LIMITED_BY_DATA')).toBe('limitada');
    expect(biddingKind('LIMITED_BY_LOW_PRIORITY_SPEND')).toBe('limitada');
    expect(biddingKind('LIMITED_BY_BUDGET')).toBeNull(); // la cuota perdida por presupuesto la miran otras reglas
    expect(biddingKind('ENABLED')).toBeNull();
    expect(biddingKind(null)).toBeNull();
    expect(learnsFromConversionChange('LEARNING_CONVERSION_TYPE_CHANGE')).toBe(true);
    expect(learnsFromConversionChange('LEARNING_NEW')).toBe(false);
    expect(biddingStatusText('LEARNING_BUDGET_CHANGE')).toBe('aprendiendo tras un cambio de presupuesto');
    expect(biddingStatusText('LEARNING_OTRA_COSA')).toBe('aprendiendo (LEARNING_OTRA_COSA)');
  });

  it('resumen por campaña: último estado, desde cuándo y días aprendiendo', () => {
    const rows = [...run('1', ['ENABLED', 'LEARNING_NEW', 'LEARNING_NEW', 'LEARNING_SETTING_CHANGE']), ...run('2', ['LIMITED_BY_DATA', 'ENABLED'])];
    const s = summarizeBidding(rows);
    expect(s.get('1')).toMatchObject({ kind: 'aprendiendo', learningDays: 3, since: addDays(YESTERDAY, -2) });
    expect(s.get('2')).toMatchObject({ kind: null, learningDays: 0, since: YESTERDAY });
  });

  it('PUJ-01 del diagnóstico: los mismos tres casos del catálogo', () => {
    const rows = [...run('1', Array(22).fill('LEARNING_NEW')), ...run('2', ['MISCONFIGURED_ZERO_ELIGIBILITY']), ...run('3', ['LIMITED_BY_INVENTORY']), ...run('4', ['ENABLED'])];
    const obs = pujObservations(rows, (id) => `C${id}`);
    expect(obs).toEqual([
      'PUJ-01 · «C1» lleva 22 días aprendiendo: revisa si le faltan conversiones o si se tocó demasiado.',
      'PUJ-01 · «C2»: Smart Bidding mal configurado (MISCONFIGURED_ZERO_ELIGIBILITY).',
      'PUJ-01 · «C3»: estrategia limitada (LIMITED_BY_INVENTORY).'
    ]);
  });

  it('solo cuenta el estado de los últimos días', () => {
    expect(currentBidding({ today: TODAY, bidding: run('1', ['LEARNING_NEW'], addDays(TODAY, -3)) }).size).toBe(1);
    expect(currentBidding({ today: TODAY, bidding: run('1', ['LEARNING_NEW'], addDays(TODAY, -4)) }).size).toBe(0);
    expect(currentBidding({ today: TODAY }).size).toBe(0);
  });
});

describe('mejora G3: rebaja a «media» los hallazgos estadísticos de esa campaña', () => {
  const run = (campaign: string, status: string, n = 5): BiddingDay[] => Array.from({ length: n }, (_, i) => ({ campaign, day: addDays(YESTERDAY, -i), biddingStatus: status }));
  const parada = (campaign: string, confidence: FindingDraft['confidence'] = 'alta', cause = 'desbocada') =>
    draft({ kind: 'campana_parada_desbocada', scope: 'campana', campaignNativeId: campaign, causeKey: `${cause}:acc:${campaign}`, channel: 'interrupcion', severity: 'alta', title: 'parada', lines: ['l'], data: {}, exposure: null, confidence });
  const cuenta = (kind: FindingDraft['kind']) => draft({ kind, scope: 'cuenta', campaignNativeId: null, causeKey: `${kind}:acc`, channel: 'parte', severity: 'media', title: kind, lines: ['l'], data: { branch: 'cero' }, exposure: null });
  const res = (...findings: FindingDraft[]): RuleResult => ({ outcome: 'hallazgo', reason: null, findings, dataThrough: YESTERDAY });
  // Clics de 7 días: campaña 1, 30 al día; campaña 2, 10 al día (75 % frente a 25 %).
  const daily: DailyIn[] = days(14).flatMap((d) => [
    { campaignNativeId: '1', day: d, cost: 30, impressions: 300, clicks: 30, conversions: 1 },
    { campaignNativeId: '2', day: d, cost: 10, impressions: 100, clicks: 10, conversions: 0 }
  ]);

  it('campaña aprendiendo: confianza media, título y canal iguales, y la evidencia explica por qué', () => {
    const r = applyBiddingContext(res(parada('1'), parada('2')), input({ daily, bidding: run('1', 'LEARNING_BUDGET_CHANGE') }));
    const [a, b] = r.findings;
    expect(a).toMatchObject({ confidence: 'media', title: 'parada', channel: 'interrupcion', severity: 'alta' });
    expect(a.lines.join(' ')).toMatch(/Smart Bidding de «Campaña 1»: aprendiendo tras un cambio de presupuesto desde el .*\(5 días\); mientras aprende.*baja a media/);
    expect(a.data).toMatchObject({ biddingLowered: true, bidding: [{ campaign: '1', status: 'LEARNING_BUDGET_CHANGE', kind: 'aprendiendo' }] });
    expect(b).toEqual(parada('2')); // la otra campaña, intacta
  });

  it('tanda 3 (G3-2): limitada y mal configurada se mencionan sin rebajar; limitada por presupuesto ni se menciona', () => {
    const lim = applyBiddingContext(res(parada('1')), input({ daily, bidding: run('1', 'LIMITED_BY_DATA') })).findings[0];
    expect(lim.confidence).toBe('alta');
    expect(lim.data).toMatchObject({ biddingLowered: false });
    expect(lim.lines.join(' ')).toMatch(/limitada por pocos datos.*limitada o mal configurada no hace este aviso menos cierto/);
    const mal = applyBiddingContext(res(parada('1')), input({ daily, bidding: run('1', 'MISCONFIGURED_CONVERSION_TYPES') })).findings[0];
    expect(mal.confidence).toBe('alta');
    expect(mal.lines.join(' ')).toMatch(/arréglala antes/);
    expect(applyBiddingContext(res(parada('1')), input({ daily, bidding: run('1', 'LIMITED_BY_BUDGET') })).findings[0]).toEqual(parada('1'));
  });

  it('tanda 3 (G3-3): con 21 días aprendiendo rebaja; con 22 ya no (es el problema en sí) y lo dice', () => {
    expect(applyBiddingContext(res(parada('1')), input({ daily, bidding: run('1', 'LEARNING_NEW', 21) })).findings[0].confidence).toBe('media');
    const long = applyBiddingContext(res(parada('1')), input({ daily, bidding: run('1', 'LEARNING_NEW', 22) })).findings[0];
    expect(long.confidence).toBe('alta');
    expect(long.lines.join(' ')).toMatch(/\(22 días\).*Lleva más de 21 días aprendiendo/);
  });

  it('una campaña parada (cero duro) no se rebaja aunque aprenda; la desbocada del latido sí', () => {
    const stopped = parada('1', 'alta', 'parada');
    expect(applyBiddingContext(res(stopped), input({ daily, bidding: run('1', 'LEARNING_NEW') })).findings[0]).toEqual(stopped);
    expect(applyBiddingContext(res(parada('1', 'alta', 'desbocada')), input({ daily, bidding: run('1', 'LEARNING_NEW') })).findings[0].confidence).toBe('media');
  });

  it('revisor de la tanda 2: el día y el mes desbocados y el «agotado» comparan con el presupuesto: se mencionan, no se rebajan', () => {
    for (const cause of ['desbocadadia', 'desbocadames']) {
      const [f] = applyBiddingContext(res(parada('1', 'alta', cause)), input({ daily, bidding: run('1', 'LEARNING_NEW') })).findings;
      expect(f.confidence, cause).toBe('alta');
      expect(f.data).toMatchObject({ biddingLowered: false });
      expect(f.lines.join(' ')).toMatch(/Smart Bidding de «Campaña 1».*compara el gasto con el presupuesto/);
    }
    // «Agotado» de un presupuesto compartido (ámbito cuenta, regla 8) con el 75 % de los clics aprendiendo: tampoco baja.
    const agotado = draft({ kind: 'ritmo_gasto', scope: 'cuenta', campaignNativeId: null, causeKey: 'agotado:acc:b1', channel: 'parte', severity: 'media', title: 'agotado', lines: ['l'], data: {}, exposure: null });
    const [g] = applyBiddingContext(res(agotado), input({ daily, bidding: run('1', 'LEARNING_NEW') })).findings;
    expect(g).toMatchObject({ confidence: 'alta' });
    expect(g.data).toMatchObject({ biddingShare: 0.75, biddingLowered: false });
    // Tanda 3 (G3-1): el ritmo del mes tampoco baja (es aritmética de gasto contra presupuesto); se menciona.
    const ritmo = applyBiddingContext(res(cuenta('ritmo_gasto')), input({ daily, bidding: run('1', 'LEARNING_NEW') })).findings[0];
    expect(ritmo.confidence).toBe('alta');
    expect(ritmo.lines.join(' ')).toMatch(/75 % de los clics.*compara el gasto con el presupuesto/);
  });

  it('un día sin estado guardado no borra el aprendizaje de los días anteriores', () => {
    const rows: BiddingDay[] = [...run('1', 'LEARNING_NEW', 3).slice(1), { campaign: '1', day: YESTERDAY, biddingStatus: null }];
    expect(summarizeBidding(rows).get('1')).toMatchObject({ kind: 'aprendiendo', learningDays: 2 });
  });

  it('de cuenta: rebaja si esas campañas llevan al menos la mitad de los clics; si menos, solo lo menciona', () => {
    const big = applyBiddingContext(res(cuenta('llamadas')), input({ daily, bidding: run('1', 'LEARNING_NEW') }));
    expect(big.findings[0]).toMatchObject({ confidence: 'media' });
    expect(big.findings[0].lines.join(' ')).toMatch(/75 % de los clics de 7 días/);
    expect(big.findings[0].data).toMatchObject({ branch: 'cero', biddingShare: 0.75, biddingLowered: true });
    const small = applyBiddingContext(res(cuenta('llamadas')), input({ daily, bidding: run('2', 'LEARNING_NEW') }));
    expect(small.findings[0].confidence).toBe('alta');
    expect(small.findings[0].lines.join(' ')).toMatch(/25 % de los clics/);
    expect(small.findings[0].data.biddingLowered).toBe(false);
  });

  it('medición rota con la puja aprendiendo porque cambiaron las conversiones: no baja, lo refuerza', () => {
    const r = applyBiddingContext(res(cuenta('medicion_rota')), input({ daily, bidding: run('1', 'LEARNING_CONVERSION_TYPE_CHANGE') }));
    expect(r.findings[0].confidence).toBe('alta');
    expect(r.findings[0].lines.join(' ')).toMatch(/refuerza este aviso/);
    // Limitada por pocos datos suele ser consecuencia de la medición rota: tampoco baja.
    expect(applyBiddingContext(res(cuenta('medicion_rota')), input({ daily, bidding: run('1', 'LIMITED_BY_DATA') })).findings[0].confidence).toBe('alta');
    // La misma medición con otro aprendizaje sí baja.
    expect(applyBiddingContext(res(cuenta('medicion_rota')), input({ daily, bidding: run('1', 'LEARNING_NEW') })).findings[0].confidence).toBe('media');
  });

  it('no toca lo que no es estadístico (lanzamiento, rechazo) ni nada si no hay estado guardado', () => {
    const lanz = draft({ kind: 'lanzamiento', scope: 'campana', campaignNativeId: '1', causeKey: 'lanzamiento:acc:1:arranque', channel: 'parte', severity: 'media', title: 'x', lines: [], data: {}, exposure: null });
    const rech = draft({ kind: 'rechazo_con_gasto', scope: 'campana', campaignNativeId: '1', causeKey: 'rechazo:acc:1', channel: 'parte', severity: 'media', title: 'x', lines: [], data: {}, exposure: null });
    const r = applyBiddingContext(res(lanz, rech), input({ daily, bidding: run('1', 'LEARNING_NEW') }));
    expect(r.findings).toEqual([lanz, rech]);
    const p = res(parada('1'));
    expect(applyBiddingContext(p, input({ daily }))).toBe(p);
  });

  it('runRule lo aplica a la salida de la regla', () => {
    const A = act(1, { countingType: 'MANY_PER_CLICK' }); // B2: con segunda señal, confianza alta de partida
    const s = series([A], () => 1, () => 3);
    const def = { kind: 'medicion_rota' as const, sources: ['metricas' as AdsSource], windowDays: 0, cadence: 'diaria' as const, run: ruleMeasurementBroken };
    const r = runRule(def, input({ ...s, actions: [A], bidding: run('1', 'LEARNING_SETTING_CHANGE') }));
    expect(r.findings[0]).toMatchObject({ causeKey: `medicion:acc:${A.resourceName}:inflada`, confidence: 'media' });
    expect(r.findings[0].data.biddingLowered).toBe(true);
  });
});

// Foto de la cuenta simulada en una fecha dada a partir de las mismas respuestas que daría Google (sin base de datos), con
// todos los días hasta ayer completos.
function simInputAt(customerId: string, withCrm: boolean, NOW: Date): AccountInput {
  const today = zonedParts(NOW, 'Europe/Madrid').date;
  const from = addDays(today, -120);
  const to = addDays(today, -1);
  const q = (key: string): AdsQuery => ({ key: key as AdsQuery['key'], gaql: key, params: { from, to } });
  const daily: DailyIn[] = simQuery(customerId, q('campaign_daily'), NOW).map((r) => {
    const c = r.campaign as { id: string };
    const m = r.metrics as { costMicros: string; impressions: string; clicks: string; conversions: number };
    return { campaignNativeId: c.id, day: (r.segments as { date: string }).date, cost: Number(m.costMicros) / 1e6, impressions: Number(m.impressions), clicks: Number(m.clicks), conversions: m.conversions };
  });
  const conv = new Map<string, number>();
  for (const r of simQuery(customerId, q('conversion_daily'), NOW)) {
    const s = r.segments as { date: string; conversionAction: string };
    const k = `${s.conversionAction}|${s.date}`;
    conv.set(k, (conv.get(k) ?? 0) + Number((r.metrics as { conversionsByConversionDate: number }).conversionsByConversionDate));
  }
  const conversions: ConversionIn[] = [...conv].map(([k, v]) => ({ conversionAction: k.split('|')[0], day: k.split('|')[1], conversionsByConvDate: v }));
  const actions: ActionIn[] = simQuery(customerId, q('conversion_actions'), NOW).map((r) => {
    const a = r.conversionAction as { resourceName: string; name: string; category: string; type: string; status: string; primaryForGoal: boolean; includeInConversionsMetric: boolean; countingType: string };
    return { resourceName: a.resourceName, name: a.name, category: a.category, type: a.type, status: a.status, primaryForGoal: a.primaryForGoal, includeInConversions: a.includeInConversionsMetric, countingType: a.countingType };
  });
  const c = withCrm ? simCrm(customerId, NOW) : null;
  const covered = new Set<string>();
  for (let d = from; d <= to; d = addDays(d, 1)) covered.add(d);
  return input({
    accountId: customerId,
    today,
    now: NOW,
    daily,
    conversions,
    actions,
    covered,
    crm: c ? { provider: 'simulado', health: 'sana', lastOkAt: NOW, lastError: null, dataFrom: c.dataFrom, completeThrough: c.completeThrough, days: c.days } : null
  });
}

describe('modo simulado: el formulario contado tres veces de Reformas', () => {
  const NOW = new Date('2026-11-25T12:00:00Z');
  const simInput = (customerId: string, withCrm: boolean) => simInputAt(customerId, withCrm, NOW);

  it('Reformas: medición inflada del formulario (con el recuento «todas» y el CRM por debajo)', () => {
    const r = ruleMeasurementBroken(simInput('9990000004', true));
    const f = r.findings.find((x) => x.data.branch === 'inflada');
    expect(f, JSON.stringify([r.reason, r.findings.map((x) => x.title)])).toBeTruthy();
    expect(f!.causeKey).toBe('medicion:9990000004:customers/9990000004/conversionActions/1:inflada');
    expect(f!.data.secondSignals).toEqual(expect.arrayContaining(['recuento_todas', 'crm']));
    expect(Number(f!.data.ratio)).toBeGreaterThanOrEqual(2);
  });

  it('las demás cuentas simuladas no dan medición inflada (sin falsas alarmas), y Fontanería sigue con la de cero', () => {
    for (const id of ['9990000001', '9990000002', '9990000003', '9990000005']) {
      for (const withCrm of [false, true]) {
        const r = ruleMeasurementBroken(simInput(id, withCrm));
        expect(r.findings.filter((x) => x.data.branch === 'inflada'), `${id} ${withCrm}`).toEqual([]);
      }
    }
    const fo = ruleMeasurementBroken(simInput('9990000002', false));
    expect(fo.findings.some((x) => x.data.branch === 'cero' && x.causeKey.includes('conversionActions/1'))).toBe(true);
  });
});

describe('modo simulado: los escenarios de medición valen para cualquier fecha', () => {
  // 1 dic 2026: el despliegue de b941ffc2 falló a las 01:20 de Madrid y se sospechó del simulado (campaña ancla, día 1).
  // Esta prueba fija la lógica del simulado en fechas incómodas (día 1 y 31, fin de año, febrero, los dos cambios de hora
  // y la madrugada), con todos los días hasta ayer completos: la avería de Fontanería tiene que verse siempre y ninguna
  // otra cuenta puede dar una racha a cero que nadie simuló.
  const NOWS = [
    '2026-12-01T00:20:00Z',
    '2026-12-01T12:00:00Z',
    '2026-11-30T21:00:00Z',
    '2026-12-31T22:30:00Z',
    '2027-01-01T11:00:00Z',
    '2026-03-01T12:00:00Z',
    '2026-03-29T01:30:00Z',
    '2026-03-30T08:00:00Z',
    '2026-10-25T01:30:00Z',
    '2026-10-26T08:00:00Z',
    '2026-07-31T12:00:00Z',
    '2027-02-01T05:00:00Z'
  ];
  it.each(NOWS)('%s: Fontanería con su formulario a cero y ninguna otra cuenta con medición rota', (iso) => {
    const now = new Date(iso);
    const fo = ruleMeasurementBroken(simInputAt('9990000002', false, now));
    expect(fo.findings.some((x) => x.data.branch === 'cero' && x.causeKey.includes('conversionActions/1')), `${iso} ${fo.reason} ${JSON.stringify(fo.findings.map((x) => x.title))}`).toBe(true);
    for (const id of ['9990000001', '9990000003', '9990000004', '9990000005']) {
      const r = ruleMeasurementBroken(simInputAt(id, false, now));
      expect(r.findings.filter((x) => x.data.branch === 'cero').map((x) => x.title), `${iso} ${id}`).toEqual([]);
    }
  });
});

describe('reloj de las pruebas con la base de datos (tests/ads-reloj.ts)', () => {
  it('de madrugada salta a la víspera a las 22:00 de Madrid (con el día anterior ya cerrado); el resto del día, la hora real', () => {
    const early = settledNow(new Date('2026-12-01T00:20:00Z'));
    expect(early.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    expect(dayClosed('2026-11-29', 'Europe/Madrid', early)).toBe(true);
    expect(previousMonthMadrid(early)).toBe('2026-10-01');
    // 23:30 del 31 de diciembre en UTC ya es 1 de enero en Madrid: el mes anterior es diciembre, no noviembre.
    expect(previousMonthMadrid(new Date('2026-12-31T23:30:00Z'))).toBe('2026-12-01');
    const day = new Date('2026-12-01T10:00:00Z');
    expect(settledNow(day)).toBe(day);
    expect(settledNow(new Date('2026-03-29T01:30:00Z')).toISOString()).toBe('2026-03-28T21:00:00.000Z'); // cambio de hora (víspera en horario de invierno)
  });
});
