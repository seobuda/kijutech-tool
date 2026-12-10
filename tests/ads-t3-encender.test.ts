// Módulo Google Ads · tanda 3 «antes de encender cada aviso en una cuenta real» (docs/ads/REVISION-FABLE-TANDA2.md §2 y
// §4): festivos de España precargados (D4-1), guardas de la «parada» (D4-2, D4-3, D4-4), desbocada del mes por días de
// servicio (D3 b) y juez de términos con la medición inflada (M7). G3 está en tests/ads-medicion-puja.test.ts. Reglas
// puras con valores a mano (sin base de datos).
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THRESHOLDS,
  monthLimitReached,
  recentOwnChange,
  ruleAccountCannotServe,
  ruleCampaignStoppedOrRunaway,
  serviceDaysOfMonth,
  stoppedWindow,
  type AccountInput,
  type CampaignIn,
  type ChangeIn,
  type DailyIn,
  type HourlyIn,
  type ScheduleSlot
} from '@/lib/ads/finding-rules';
import { COMUNIDADES, FESTIVOS_ES, festivosCargados, festivosFor, guessRegion, regionOfLocation, regionOfPostalCode, regionsInText, type LocationIn } from '@/lib/ads/festivos-es';
import { measurementGateOf } from '@/lib/ads/terms';
import { addDays, SOURCES, type AdsSource, type SourceHealth } from '@/lib/ads/rules';

const TODAY = '2026-11-25'; // miércoles
const YESTERDAY = '2026-11-24';
const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const cover = (n: number, today = TODAY) => new Set(Array.from({ length: n }, (_, i) => addDays(today, -(i + 1))));
const camp = (id: string, over: Partial<CampaignIn> = {}): CampaignIn => ({ nativeId: id, name: `Campaña ${id}`, status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: `b${id}`, startDate: '2025-01-01', endDate: null, adSchedule: null, ...over });
const row = (campaignNativeId: string, day: string, over: Partial<DailyIn> = {}): DailyIn => ({ campaignNativeId, day, cost: 10, impressions: 500, clicks: 20, conversions: 1, ...over });
const hr = (day: string, hour: number, over: Partial<HourlyIn> = {}): HourlyIn => ({ campaignNativeId: '1', day, hour, impressions: 0, clicks: 0, cost: 0, conversions: 0, ...over });
const budget = (nativeId: string, amount: number) => ({ nativeId, amount, period: 'DAILY', status: 'ENABLED' });
const change = (over: Partial<ChangeIn> = {}): ChangeIn => ({ changeAt: new Date(`${addDays(YESTERDAY, -1)}T10:00:00Z`), userEmail: 'gestor@kijutech.com', actorClass: 'agencia', clientType: 'GOOGLE_ADS_WEB_CLIENT', resourceType: 'CAMPAIGN', campaignNativeId: '1', operation: 'UPDATE', changedFields: ['status'], newValue: null, ...over });

function input(over: Partial<AccountInput> = {}): AccountInput {
  return {
    accountId: 'acc',
    name: 'Cuenta de prueba',
    status: 'ENABLED',
    currency: 'EUR',
    today: TODAY,
    hour: 15,
    now: new Date(`${TODAY}T14:00:00Z`),
    campaigns: [],
    budgets: [],
    daily: [],
    covered: new Set(),
    hourly: [],
    hourlyDays: new Set(),
    hourlyThrough: null,
    policies: [],
    landing: [],
    changes: [],
    conversions: [],
    actions: [],
    goal: null,
    health: { ...SANA },
    t: { ...DEFAULT_THRESHOLDS },
    ...over
  };
}

// ---------------------------------------------------------------------------------------------------------------------
describe('D4-1 · festivos de España precargados (BOE de 2026 y 2027)', () => {
  const on = (region: Parameters<typeof festivosFor>[0], day: string) => festivosFor(region, day, day);

  it('tres fechas reales de 2026: nacional, autonómica y una que no lo es', () => {
    // 8 de diciembre de 2026 (Inmaculada): nacional, en todas, también sin comunidad.
    expect(on(null, '2026-12-08')).toHaveLength(1);
    expect(on('CAT', '2026-12-08')[0]).toMatchObject({ national: true, title: 'Inmaculada Concepción (festivo nacional)' });
    expect(on(null, '2026-12-08')[0].title).toMatch(/no se sabe la comunidad del cliente.*solo se cargan los nacionales/);
    // 24 de junio de 2026 (San Juan): en Cataluña, Galicia y la Comunitat Valenciana; no en Madrid ni sin comunidad.
    expect(on('CAT', '2026-06-24')[0]).toMatchObject({ national: false, title: 'San Juan (festivo en Cataluña)' });
    expect(on('MAD', '2026-06-24')).toEqual([]);
    expect(on(null, '2026-06-24')).toEqual([]);
    // 10 de noviembre de 2026: no es festivo en ninguna.
    for (const c of COMUNIDADES) expect(on(c, '2026-11-10'), c).toEqual([]);
  });

  it('el lunes 7 de diciembre de 2026 es festivo en Madrid y no en Cataluña; el Jueves Santo de 2027, en Andalucía y no en Cataluña', () => {
    expect(on('MAD', '2026-12-07')[0].title).toMatch(/Lunes siguiente al Día de la Constitución/);
    expect(on('CAT', '2026-12-07')).toEqual([]);
    expect(on('AND', '2027-03-25')[0].title).toMatch(/Jueves Santo/);
    expect(on('CAT', '2027-03-25')).toEqual([]);
  });

  it('cada comunidad suma 12 días al año (Canarias 11 + su fiesta insular, que no se carga); el título dice de dónde sale', () => {
    for (const y of ['2026', '2027']) {
      for (const c of COMUNIDADES) {
        const n = festivosFor(c, `${y}-01-01`, `${y}-12-31`).filter((f) => !/\(domingo\)/.test(f.title)).length;
        expect(n, `${c} ${y}`).toBe(c === 'CAN' ? 11 : 12);
      }
    }
    expect(festivosFor('ARA', '2026-04-23', '2026-04-23', 'el local principal de la ficha del cliente')[0].title).toBe('San Jorge / Día de Aragón (festivo en Aragón, por el local principal de la ficha del cliente)');
    // Fechas bien formadas y ordenadas.
    expect(FESTIVOS_ES.every((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.day))).toBe(true);
  });

  it('avisa de los años sin cargar', () => {
    expect(festivosCargados('2026-10-01', '2027-02-01')).toEqual([]);
    expect(festivosCargados('2027-12-01', '2028-01-10')).toEqual([2028]);
  });

  it('comunidad del código postal, del texto libre y de los nombres de Google', () => {
    expect(regionOfPostalCode('50001')).toBe('ARA');
    expect(regionOfPostalCode('08001')).toBe('CAT');
    expect(regionOfPostalCode('5000')).toBeNull();
    expect(regionsInText('Valencia,Valencian Community,Spain')).toEqual(['VAL']);
    expect(regionsInText('Palma de Mallorca')).toEqual(['IB']);
    expect(regionsInText('Santa Cruz de La Palma')).toEqual(['CAN']);
    expect(regionsInText('Logroño')).toEqual(['RIO']);
    expect(regionsInText('Spain')).toEqual([]);
    const loc = (over: Partial<LocationIn>): LocationIn => ({ postalCode: null, region: null, city: null, country: null, isPrimary: false, ...over });
    expect(regionOfLocation(loc({ city: 'Zaragoza' }))).toBe('ARA');
    expect(regionOfLocation(loc({ postalCode: '28013', city: 'Barcelona' }))).toBe('MAD'); // el código postal manda
    expect(regionOfLocation(loc({ postalCode: '75001', country: 'Francia' }))).toBeNull();
  });

  it('de dónde sale la comunidad: local principal, todos los locales, campañas; si no, nadie y se dice', () => {
    const loc = (over: Partial<LocationIn>): LocationIn => ({ postalCode: null, region: null, city: null, country: 'España', isPrimary: false, ...over });
    expect(guessRegion([loc({ postalCode: '46001', isPrimary: true }), loc({ postalCode: '08001' })], [])).toEqual({ region: 'VAL', source: 'el local principal de la ficha del cliente' });
    expect(guessRegion([loc({ city: 'Bilbao' }), loc({ postalCode: '48001' })], [])).toMatchObject({ region: 'PV' });
    expect(guessRegion([loc({ postalCode: '46001' }), loc({ postalCode: '08001' })], ['Valencia,Valencian Community,Spain'])).toEqual({ region: null, source: 'la ficha tiene locales en varias comunidades' });
    expect(guessRegion([], ['Zaragoza,Aragon,Spain', 'Huesca,Aragon,Spain'])).toEqual({ region: 'ARA', source: 'la ubicación a la que apuntan las campañas en Google Ads' });
    expect(guessRegion([], ['Madrid,Community of Madrid,Spain', 'Toledo,Castile-La Mancha,Spain'])).toMatchObject({ region: null, source: 'las campañas apuntan a varias comunidades' });
    expect(guessRegion([], ['Spain'])).toMatchObject({ region: null });
    // Revisor: un nombre de Google de otro país no cuenta («Cordoba,Argentina» no es Andalucía).
    expect(guessRegion([], ['Cordoba,Argentina'])).toMatchObject({ region: null });
    expect(guessRegion([], ['Cordoba,Andalusia,Spain', 'Guadalajara,Mexico'])).toMatchObject({ region: 'AND' });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('D4-3 · «parada»: una semana de referencia también a cero', () => {
  const refs = [7, 14].map((n) => addDays(TODAY, -n));
  // Semana 1: 10 impresiones por hora de 5 a 12; semana 2: cero en todo el tramo. Esperado 3 h = 15 ≥ 12, pero la
  // semana 2 estaba a cero: se alarga hasta 8 horas y sigue a cero → no se afirma.
  const hourly = [5, 6, 7, 8, 9, 10, 11, 12].map((h) => hr(refs[0], h, { impressions: 10 }));

  it('se alarga hasta el tope y no afirma; queda «sin comprobar» (no resuelve a ciegas)', () => {
    const a = input({ campaigns: [camp('1')], hourly, hourlyDays: new Set(refs), hourlyThrough: 12 });
    expect(stoppedWindow(a, () => true, '1', refs)).toEqual({ hours: [5, 6, 7, 8, 9, 10, 11, 12], expected: 40, today: 0, refZero: true });
    const r = ruleCampaignStoppedOrRunaway(a, dayOf);
    expect(r.findings).toHaveLength(0);
    expect(r.reason).toMatch(/alguna semana de referencia también tuvo 0/);
    expect(r.uncheckedCauses).toContain('parada:acc:1');
    // La cuenta entera, igual.
    const c = ruleAccountCannotServe(a);
    expect(c.findings).toHaveLength(0);
    expect(c.uncheckedCauses).toEqual(['cuenta:acc:sin_impresiones']);
  });

  it('revisor: una campaña que empezó después de una semana de referencia no la cuenta como «cero de referencia»', () => {
    const three = [7, 14, 21].map((n) => addDays(TODAY, -n));
    const h = three.slice(0, 2).flatMap((d) => [10, 11, 12].map((x) => hr(d, x, { impressions: 10 })));
    const a = input({ campaigns: [camp('1', { startDate: addDays(TODAY, -15) })], hourly: h, hourlyDays: new Set(three), hourlyThrough: 12 });
    expect(ruleCampaignStoppedOrRunaway(a, dayOf).findings[0]).toMatchObject({ causeKey: 'parada:acc:1', channel: 'interrupcion' });
  });

  it('con las dos semanas con impresiones, sí es parada (como antes)', () => {
    const both = [...hourly, ...[10, 11, 12].map((h) => hr(refs[1], h, { impressions: 10 }))];
    const r = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], hourly: both, hourlyDays: new Set(refs), hourlyThrough: 12 }), dayOf);
    expect(r.findings[0]).toMatchObject({ causeKey: 'parada:acc:1', channel: 'interrupcion' });
  });

  it('diaria: un cero ayer con una semana de referencia también a cero ese día no se afirma', () => {
    const ref = (n: number) => addDays(YESTERDAY, -n);
    const daily = [ref(7), ref(14), ref(21)].map((d) => row('1', d, { impressions: 1000 }));
    // ref(28) cubierto y sin fila = 0 impresiones; ayer cubierto y sin fila = 0.
    const r = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], daily, covered: cover(35) }), dayOf);
    expect(r.findings).toHaveLength(0);
    expect(r.reason).toMatch(/0 impresiones ayer, pero alguna semana de referencia también tuvo 0/);
    // Con las cuatro semanas con impresiones, sí.
    const full = [...daily, row('1', ref(28), { impressions: 1000 })];
    expect(ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], daily: full, covered: cover(35) }), dayOf).findings[0]).toMatchObject({ causeKey: 'parada:acc:1' });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('D4-2 · «parada»: límite mensual alcanzado (30,4 × el diario)', () => {
  const refs = [7, 14].map((n) => addDays(TODAY, -n));
  const busy = refs.flatMap((d) => [10, 11, 12].map((h) => hr(d, h, { impressions: 10 })));
  // Con 10 €/día el límite es 304 €; el 97 % son 294,88 €.
  const month = (cost: number) => Array.from({ length: 24 }, (_, i) => row('1', addDays('2026-11-01', i), { cost }));

  it('24 días a 12,50 € = 300 € ≥ 294,88 €: no es parada, lo dice; 24 × 12 = 288 €: sí', () => {
    const a = input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily: month(12.5), covered: cover(30), hourly: busy, hourlyDays: new Set(refs), hourlyThrough: 12 });
    expect(monthLimitReached(a, a.campaigns[0], TODAY)).toEqual({ spent: 300, limit: 304 });
    const r = ruleCampaignStoppedOrRunaway(a, dayOf);
    expect(r.findings.filter((f) => f.causeKey.startsWith('parada:'))).toHaveLength(0);
    expect(r.reason).toMatch(/alcanzó el límite mensual de su presupuesto \(300\s€ de 304\s€\)/);
    expect(r.uncheckedCauses).toContain('parada:acc:1');
    // La cuenta entera tampoco «no sirve».
    expect(ruleAccountCannotServe(a).reason).toMatch(/límite mensual/);
    const b = { ...a, daily: month(12) };
    expect(monthLimitReached(b, b.campaigns[0], TODAY)).toBeNull();
    expect(ruleCampaignStoppedOrRunaway(b, dayOf).findings.some((f) => f.causeKey === 'parada:acc:1')).toBe(true);
  });

  it('lo de hoy (latido) cuenta: 288 € hasta ayer + 7 € hoy = 295 € ≥ 294,88 €', () => {
    const today = [8, 9].map((h) => hr(TODAY, h, { cost: 3.5, impressions: 3 }));
    const a = input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily: month(12), covered: cover(30), hourly: [...busy, ...today], hourlyDays: new Set([...refs, TODAY]), hourlyThrough: 12 });
    expect(monthLimitReached(a, a.campaigns[0], TODAY)).toEqual({ spent: 295, limit: 304 });
  });

  it('diaria: ayer a cero con 299 € del mes (23 × 13) no es parada', () => {
    const ref = (n: number) => addDays(YESTERDAY, -n);
    const daily = Array.from({ length: 23 }, (_, i) => row('1', addDays('2026-11-01', i), { cost: 13, impressions: 1000 }));
    const extra = [ref(28)].map((d) => row('1', d, { impressions: 1000, cost: 13 }));
    const r = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily: [...daily, ...extra], covered: cover(35) }), dayOf);
    expect(r.findings.filter((f) => f.causeKey.startsWith('parada:'))).toHaveLength(0);
    expect(r.reason).toMatch(/cayó ayer, pero alcanzó el límite mensual/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('D4-4 · «parada» con un cambio propio reciente', () => {
  const ref = (n: number) => addDays(YESTERDAY, -n);
  const daily = [7, 14, 21, 28].map((n) => row('1', ref(n), { impressions: 1000 }));

  // E1 (feature/ads-final-avisos2): un cambio de ESTADO ya no va al parte: no se afirma (tests/ads-final-avisos.test.ts).
  // Aquí, un cambio de la estrategia de puja de la campaña.
  it('cambio de puja de la agencia anteayer: al parte, confianza media, y lo cita', () => {
    const [f] = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], daily, covered: cover(35), changes: [change({ changedFields: ['bidding_strategy_type'] })] }), dayOf).findings;
    expect(f).toMatchObject({ causeKey: 'parada:acc:1', channel: 'parte', severity: 'media', confidence: 'media' });
    expect(f.lines.join(' ')).toMatch(/El 2026-11-23 gestor@kijutech.com hizo un cambio que puede explicarlo: campaña · cambiado \(estrategia de puja\)\./);
    // Tanda 2: ni el tipo ni el campo de la API en la frase.
    expect(f.lines.join(' ')).not.toMatch(/CAMPAIGN|bidding_strategy_type/);
    expect(f.data).toMatchObject({ ownChange: { day: '2026-11-23', resourceType: 'CAMPAIGN' } });
  });

  it('no cuentan: un cambio del cliente, uno de hace 4 días, uno de nombre ni uno de otra campaña', () => {
    const c = camp('1');
    const a = (ch: ChangeIn) => input({ campaigns: [c], changes: [ch] });
    expect(recentOwnChange(a(change({ actorClass: 'cliente' })), c, YESTERDAY, dayOf)).toBeNull();
    expect(recentOwnChange(a(change({ changeAt: new Date(`${addDays(YESTERDAY, -3)}T10:00:00Z`) })), c, YESTERDAY, dayOf)).toBeNull();
    expect(recentOwnChange(a(change({ changedFields: ['name'] })), c, YESTERDAY, dayOf)).toBeNull();
    expect(recentOwnChange(a(change({ campaignNativeId: '2' })), c, YESTERDAY, dayOf)).toBeNull();
    // Revisor: sin lista de campos solo cuenta en la campaña o su presupuesto (no un alta de palabra clave).
    expect(recentOwnChange(a(change({ resourceType: 'AD_GROUP_CRITERION', changedFields: [] })), c, YESTERDAY, dayOf)).toBeNull();
    expect(recentOwnChange(a(change({ changedFields: [] })), c, YESTERDAY, dayOf)).not.toBeNull();
    // El presupuesto de la campaña por su recurso, de la herramienta, sí.
    const b = change({ actorClass: 'herramienta', resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: null, changedFields: ['amount_micros'], changedResource: 'customers/1/campaignBudgets/b1' });
    expect(recentOwnChange(a(b), c, YESTERDAY, dayOf)).toBe(b);
    // Con el cambio del cliente la parada sigue interrumpiendo.
    expect(ruleCampaignStoppedOrRunaway(input({ campaigns: [c], daily, covered: cover(35), changes: [change({ actorClass: 'cliente', changedFields: ['bidding_strategy_type'] })] }), dayOf).findings[0].channel).toBe('interrupcion');
  });

  it('por horas: un cambio de puja de hoy también la manda al parte', () => {
    const refs = [7, 14].map((n) => addDays(TODAY, -n));
    const busy = refs.flatMap((d) => [10, 11, 12].map((h) => hr(d, h, { impressions: 10 })));
    const ch = change({ changeAt: new Date(`${TODAY}T08:00:00Z`), resourceType: 'BIDDING_STRATEGY', changedFields: ['target_cpa_micros'] });
    const [f] = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], hourly: busy, hourlyDays: new Set(refs), hourlyThrough: 12, changes: [ch] }), dayOf).findings;
    expect(f).toMatchObject({ causeKey: 'parada:acc:1', channel: 'parte', confidence: 'media' });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('D3 b · desbocada del mes por días de servicio', () => {
  const weekdays: ScheduleSlot[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'].map((day) => ({ day, startHour: 0, startMinute: 0, endHour: 24, endMinute: 0 }));
  // Marzo de 2027 empieza en lunes y tiene 23 laborables. El sábado 13: 12 días transcurridos, 10 de servicio.
  const today = '2027-03-13';
  const daily: DailyIn[] = [];
  for (let d = '2027-03-01'; d < today; d = addDays(d, 1)) if (![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())) daily.push(row('1', d, { cost: 14 }));

  it('días de servicio de marzo de 2027 de lunes a viernes: 10 de 23', () => {
    expect(serviceDaysOfMonth([camp('1', { adSchedule: weekdays })], '2027-03-01', '2027-03-12', 31)).toEqual({ elapsed: 10, month: 23 });
    expect(serviceDaysOfMonth([camp('1')], '2027-03-01', '2027-03-12', 31)).toEqual({ elapsed: 12, month: 31 });
  });

  it('de lunes a viernes, 14 €/día laborable con 10 €/día (140 €): con días naturales salía +19 %; con días de servicio, nada', () => {
    // Antes: permitido 30,4 × 10 × 12 ÷ 31 = 117,68 € → 140 > 135,33 (× 1,15): falso aviso.
    // Ahora: 30,4 × 10 × 10 ÷ 23 = 132,17 € → 140 ≤ 152 (× 1,15): nada.
    const a = input({ today, now: new Date(`${today}T14:00:00Z`), campaigns: [camp('1', { adSchedule: weekdays })], budgets: [budget('b1', 10)], daily, covered: cover(40, today) });
    expect(ruleCampaignStoppedOrRunaway(a, dayOf).findings.filter((f) => f.causeKey.startsWith('desbocadames:'))).toHaveLength(0);
    // Sin programación (todos los días sirven) el mismo gasto sí avisa, como antes.
    const [f] = ruleCampaignStoppedOrRunaway({ ...a, campaigns: [camp('1')] }, dayOf).findings.filter((x) => x.causeKey.startsWith('desbocadames:'));
    expect(f.data).toMatchObject({ allowed: 117.68, serviceElapsed: 12, serviceMonth: 31 });
  });

  it('de lunes a viernes, 20 €/día laborable (200 €) sí avisa y lo cuenta en días de servicio', () => {
    const a = input({ today, now: new Date(`${today}T14:00:00Z`), campaigns: [camp('1', { adSchedule: weekdays })], budgets: [budget('b1', 10)], daily: daily.map((d) => ({ ...d, cost: 20 })), covered: cover(40, today) });
    const [f] = ruleCampaignStoppedOrRunaway(a, dayOf).findings.filter((x) => x.causeKey.startsWith('desbocadames:'));
    expect(f.data).toMatchObject({ spent: 200, allowed: 132.17, serviceElapsed: 10, serviceMonth: 23 });
    expect(f.lines[0]).toMatch(/en 10 días de servicio: 132\s€ \(30,4 × 10,00\s€ × 10\/23 días de servicio del mes/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('M7 · términos: qué apaga cada rama de la medición rota', () => {
  const f = (branch: string | null, status = 'abierto') => ({ kind: 'medicion_rota', status, title: 'x', evidence: branch ? { data: { branch } } : {} });

  it('inflada: juez encendido y estadística apagada; cero: los dos apagados; las dos ramas: los dos apagados', () => {
    expect(measurementGateOf([])).toEqual({ broken: false, branch: null, judgeOff: false, statOff: false });
    expect(measurementGateOf([f('inflada')])).toEqual({ broken: true, branch: 'inflada', judgeOff: false, statOff: true });
    expect(measurementGateOf([f('cero')])).toEqual({ broken: true, branch: 'cero', judgeOff: true, statOff: true });
    expect(measurementGateOf([f('inflada'), f(null)])).toEqual({ broken: true, branch: 'ambas', judgeOff: true, statOff: true });
    // Silenciada no cuenta (como antes); otro hallazgo tampoco.
    expect(measurementGateOf([f('cero', 'silenciado'), { kind: 'llamadas', status: 'abierto' }]).broken).toBe(false);
  });
});
