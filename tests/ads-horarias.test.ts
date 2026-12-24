// Módulo Google Ads · mejoras D3, D4, D6 y D10 de la revisión del 29 nov (docs/ads/REVISION-FABLE-29NOV.md §1): reglas
// horarias y diarias de «parada», «desbocada», «presupuesto agotado» y ritmo del mes. Reglas puras, con los valores
// calculados a mano en cada caso (sin base de datos).
import { describe, expect, it } from 'vitest';
import {
  budgetChangeDays,
  budgetLostShare7,
  DEFAULT_THRESHOLDS,
  exhaustedAt,
  median,
  monthPace,
  paceBand,
  recommendedDailyBudget,
  ruleAccountCannotServe,
  ruleCampaignStoppedOrRunaway,
  rulePacing,
  stoppedWindow,
  type AccountInput,
  type CampaignIn,
  type ChangeIn,
  type DailyIn,
  type HourlyIn
} from '@/lib/ads/finding-rules';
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
describe('D4 · «parada» por horas: impresiones esperadas y tramo que se alarga', () => {
  const refs = [7, 14].map((n) => addDays(TODAY, -n));
  // 2 impresiones por hora de 5:00 a 12:00 en las dos semanas de referencia; hoy, cero.
  const thin = refs.flatMap((d) => [5, 6, 7, 8, 9, 10, 11, 12].map((h) => hr(d, h, { impressions: 2 })));

  it('alarga el tramo hasta esperar 12 impresiones: 3 h → 6, 4 h → 8, 5 h → 10, 6 h → 12', () => {
    const a = input({ campaigns: [camp('1')], hourly: thin, hourlyDays: new Set(refs), hourlyThrough: 12 });
    const w = stoppedWindow(a, () => true, '1', refs);
    expect(w).toEqual({ hours: [7, 8, 9, 10, 11, 12], expected: 12, today: 0 });
    const r = ruleCampaignStoppedOrRunaway(a, dayOf);
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0].title).toMatch(/desde las 07:00/);
    expect(r.findings[0].data).toMatchObject({ branch: 'horas', expected: 12 });
  });

  it('con un máximo de 5 horas solo se esperan 10: no se afirma (antes, 3 h con 2 × 3 × 2 × 4 ÷ 2 = 24 ≥ 20, sí)', () => {
    const a = input({ campaigns: [camp('1')], hourly: thin, hourlyDays: new Set(refs), hourlyThrough: 12, t: { ...DEFAULT_THRESHOLDS, paradaMaxHoras: 5 } });
    expect(stoppedWindow(a, () => true, '1', refs)).toMatchObject({ expected: 10, today: 0 });
    expect(ruleCampaignStoppedOrRunaway(a, dayOf).findings).toHaveLength(0);
  });

  it('si hoy hubo una impresión dentro del tramo alargado, no está parada', () => {
    const a = input({ campaigns: [camp('1')], hourly: [...thin, hr(TODAY, 8, { impressions: 1 })], hourlyDays: new Set([...refs, TODAY]), hourlyThrough: 12 });
    // 3 h: 6 esperadas, 0 hoy; 4 h: 8, 0; 5 h (8 a 12): hoy 1 → se para ahí.
    expect(stoppedWindow(a, () => true, '1', refs)).toEqual({ hours: [8, 9, 10, 11, 12], expected: 10, today: 1 });
    expect(ruleCampaignStoppedOrRunaway(a, dayOf).findings).toHaveLength(0);
  });

  // 10 impresiones por hora de 10 a 12 en las semanas de referencia: 30 esperadas en 3 horas.
  const busy = refs.flatMap((d) => [10, 11, 12].map((h) => hr(d, h, { impressions: 10 })));

  it('con el presupuesto de hoy ya gastado (≥ 90 %) el cero es «agotado», no «parada»', () => {
    const spentAll = Array.from({ length: 10 }, (_, h) => hr(TODAY, h, { impressions: 5, cost: 1 })); // 10 € de 10 €
    const a = input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], hourly: [...busy, ...spentAll], hourlyDays: new Set([...refs, TODAY]), hourlyThrough: 12 });
    const r = ruleCampaignStoppedOrRunaway(a, dayOf);
    expect(r.findings).toHaveLength(0);
    expect(r.reason).toMatch(/100 % de su presupuesto/);
    // Con la mitad gastada (5 de 10), sí es parada.
    const half = Array.from({ length: 10 }, (_, h) => hr(TODAY, h, { impressions: 5, cost: 0.5 }));
    expect(ruleCampaignStoppedOrRunaway({ ...a, hourly: [...busy, ...half] }, dayOf).findings[0]?.causeKey).toBe('parada:acc:1');
  });

  it('la cuenta entera: si todas las campañas agotaron su presupuesto, no es «la cuenta no sirve»', () => {
    const spentAll = Array.from({ length: 10 }, (_, h) => hr(TODAY, h, { impressions: 5, cost: 1 }));
    const a = input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], hourly: [...busy, ...spentAll], hourlyDays: new Set([...refs, TODAY]), hourlyThrough: 12 });
    const r = ruleAccountCannotServe(a);
    expect(r.findings).toHaveLength(0);
    expect(r.reason).toMatch(/presupuesto agotado/);
  });

  it('festivo hoy: va al parte con confianza media y lo dice; un festivo no entra en la referencia', () => {
    const three = [7, 14, 21].map((n) => addDays(TODAY, -n));
    // La semana de hace 7 días fue festivo (0 impresiones); las otras dos, 10 por hora: esperado 30, no (0 + 30 + 30) ÷ 3 = 20.
    const hourly = three.slice(1).flatMap((d) => [10, 11, 12].map((h) => hr(d, h, { impressions: 10 })));
    const holidays = [{ day: three[0], endDay: null, title: 'Festivo de hace una semana' }, { day: TODAY, endDay: null, title: 'Fiesta local' }];
    const a = input({ campaigns: [camp('1')], hourly, hourlyDays: new Set([...three, TODAY]), hourlyThrough: 12, holidays });
    const [f] = ruleCampaignStoppedOrRunaway(a, dayOf).findings;
    expect(f.data).toMatchObject({ expected: 30, holiday: 'Fiesta local' });
    expect(f).toMatchObject({ channel: 'parte', confidence: 'media', severity: 'media' });
    expect(f.lines.join(' ')).toMatch(/Hoy es festivo.*Fiesta local/);
    // Lo mismo en la cuenta entera.
    expect(ruleAccountCannotServe(a).findings[0]).toMatchObject({ channel: 'parte', confidence: 'media' });
    // Sin festivo hoy: interrupción.
    expect(ruleCampaignStoppedOrRunaway({ ...a, holidays: holidays.slice(0, 1) }, dayOf).findings[0].channel).toBe('interrupcion');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('D4 · «parada» diaria: mediana de 4 semanas, no un solo día', () => {
  const ref = (n: number) => addDays(YESTERDAY, -n);

  it('mediana de [1000, 1000, 50, 1000] = 1000; ayer 100 (−90 %) es parada con confianza alta', () => {
    const daily = [row('1', YESTERDAY, { impressions: 100 }), row('1', ref(7), { impressions: 1000 }), row('1', ref(14), { impressions: 1000 }), row('1', ref(21), { impressions: 50 }), row('1', ref(28), { impressions: 1000 })];
    const [f] = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], daily, covered: cover(35) }), dayOf).findings;
    expect(f).toMatchObject({ causeKey: 'parada:acc:1', confidence: 'alta' });
    expect(f.data).toMatchObject({ branch: 'dia', yesterday: 100, median: 1000 });
    expect(f.title).toMatch(/cayó un 90 %/);
  });

  it('una semana de referencia con pico no basta: [2000, 400, 400, 400] → mediana 400; ayer 150 (−62,5 %) no es parada', () => {
    // Antes se comparaba solo con hace 7 días (2000): 150 ≤ 600 habría sido «parada».
    const daily = [row('1', YESTERDAY, { impressions: 150 }), row('1', ref(7), { impressions: 2000 }), row('1', ref(14), { impressions: 400 }), row('1', ref(21), { impressions: 400 }), row('1', ref(28), { impressions: 400 })];
    expect(ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], daily, covered: cover(35) }), dayOf).findings).toHaveLength(0);
  });

  it('con una sola semana de referencia no se afirma; los días anteriores al inicio no cuentan', () => {
    const daily = [row('1', ref(7), { impressions: 1000 })];
    expect(ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], daily, covered: cover(35) }), dayOf).findings).toHaveLength(0);
    // Empezó hace 10 días: solo cuenta hace 7 (una semana) → no se afirma aunque haya filas antes.
    const d2 = [row('1', ref(7), { impressions: 1000 }), row('1', ref(14), { impressions: 1000 })];
    expect(ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1', { startDate: addDays(TODAY, -10) })], daily: d2, covered: cover(35) }), dayOf).findings).toHaveLength(0);
  });

  it('ayer festivo: parte, confianza media', () => {
    const daily = [row('1', ref(7), { impressions: 1000 }), row('1', ref(14), { impressions: 1000 })];
    // Tanda 3 (D4-3): solo las 2 semanas con dato están cubiertas (con las otras 2 cubiertas y a cero, un cero ayer no se afirmaría).
    const [f] = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], daily, covered: cover(20), holidays: [{ day: YESTERDAY, endDay: null, title: 'San Andrés' }] }), dayOf).findings;
    expect(f).toMatchObject({ channel: 'parte', confidence: 'media' });
    expect(f.lines.join(' ')).toMatch(/Ayer fue festivo/);
  });

  it('mediana', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1000, 50, 1000, 1000])).toBe(1000);
    expect(median([400, 2000, 400, 400])).toBe(400);
    expect(median([1, 2, 3, 10])).toBe(2.5);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('«desbocada» de hoy: lo que Google puede gastar en un día no es un aviso (24 dic)', () => {
  const refs = [7, 14].map((n) => addDays(TODAY, -n));
  const hoy = (cost: number, over: Partial<AccountInput> = {}) =>
    ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], hourly: [...refs.map((d) => hr(d, 12, { cost: 5, conversions: 1 })), hr(TODAY, 12, { cost })], hourlyDays: new Set([...refs, TODAY]), hourlyThrough: 14, ...over }), dayOf);

  it('con 10 €/día: 20 € (el doble, permitido) nada; 22 € parte; 36 € interrumpe', () => {
    expect(hoy(20).findings).toEqual([]);
    expect(hoy(22).findings[0]).toMatchObject({ causeKey: 'desbocada:acc:1', channel: 'parte', severity: 'media' });
    expect(hoy(36).findings[0]).toMatchObject({ causeKey: 'desbocada:acc:1', channel: 'interrupcion', severity: 'alta' });
  });

  it('no depende de las conversiones de hoy, que aún están llegando', () => {
    const r = hoy(36, { hourly: [...refs.map((d) => hr(d, 12, { cost: 5 })), hr(TODAY, 12, { cost: 36, conversions: 3 })] });
    expect(r.findings[0]).toMatchObject({ causeKey: 'desbocada:acc:1', channel: 'interrupcion' });
    expect(r.findings[0].title).not.toMatch(/conversi/);
  });

  it('con el presupuesto cambiado hoy, o sin historial de cambios, no afirma', () => {
    const change: ChangeIn = { changeAt: new Date(`${TODAY}T08:00:00Z`), userEmail: null, actorClass: 'agencia', clientType: null, resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: '1', operation: 'UPDATE', changedFields: ['amount_micros'], newValue: null, changedResource: null };
    for (const over of [{ changes: [change] }, { health: { ...SANA, cambios: 'atrasada' as const } }]) {
      const r = hoy(36, over);
      expect(r.findings).toEqual([]);
      expect(r.uncheckedCauses).toContain('desbocada:acc:1');
    }
  });
});

describe('D3 · «desbocada»: un día por encima del doble o el mes por encima de 30,4 × el diario', () => {
  const days3 = [1, 2, 3].map((n) => addDays(TODAY, -n));

  it('B6: con 10 €/día el umbral es 2,1 × 10 = 21 €; 20,40 € nada, 22 € parte (1 € de exceso), 40 € interrupción (19 € ≥ 3 × 5 €)', () => {
    const run = (cost: number) => ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily: days3.map((d) => row('1', d, { cost: d === YESTERDAY ? cost : 10 })), covered: cover(10) }), dayOf).findings;
    expect(DEFAULT_THRESHOLDS.desbocadaDiaFactor).toBe(2.1);
    // 20,40 € = 2,04 × < 2,1 ×: nada.
    expect(run(20.4)).toHaveLength(0);
    // 22 € > 21 €: exceso sobre el umbral 22 − 21 = 1 € < 15 € → parte. La exposición sigue siendo lo que pasa del doble: 22 − 20 = 2 €.
    expect(run(22)[0]).toMatchObject({ causeKey: 'desbocadadia:acc:b1', channel: 'parte', severity: 'media', exposure: 2 });
    // 40 €: exceso 40 − 21 = 19 € ≥ 15 € → interrupción; exposición 40 − 20 = 20 €.
    const [f] = run(40);
    expect(f).toMatchObject({ causeKey: 'desbocadadia:acc:b1', channel: 'interrupcion', severity: 'alta', exposure: 20 });
    expect(f.lines.join(' ')).toMatch(/hasta el doble del presupuesto diario cualquier día; el límite es mensual \(30,4 × el diario\)/);
  });

  it('un día a 12 € con 5 €/día (2,4 ×): exceso 12 − 10,5 = 1,5 € < 15 €: parte', () => {
    const daily = days3.map((d) => row('1', d, { cost: d === YESTERDAY ? 12 : 5 }));
    expect(ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 5)], daily, covered: cover(10) }), dayOf).findings[0]).toMatchObject({ causeKey: 'desbocadadia:acc:b1', channel: 'parte', severity: 'media' });
  });

  it('tres días al 140 % (lo que antes era «desbocada») no avisan', () => {
    const daily = days3.map((d) => row('1', d, { cost: 14 }));
    expect(ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily, covered: cover(10) }), dayOf).findings).toHaveLength(0);
  });

  it('con un cambio del importe en la ventana no se evalúa: «sin comprobar», con el motivo', () => {
    const daily = days3.map((d) => row('1', d, { cost: d === YESTERDAY ? 40 : 10 }));
    const change: ChangeIn = { changeAt: new Date(`${YESTERDAY}T10:00:00Z`), userEmail: 'gestor@kijutech.com', actorClass: 'agencia', clientType: 'GOOGLE_ADS_WEB_CLIENT', resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: null, operation: 'UPDATE', changedFields: ['amount_micros'], newValue: null, changedResource: 'customers/1/campaignBudgets/b1' };
    const r = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily, covered: cover(10), changes: [change] }), dayOf);
    expect(r.findings).toHaveLength(0);
    expect(r.uncheckedCauses).toContain('desbocadadia:acc:b1');
    expect(r.reason).toMatch(/cambio de presupuesto el 2026-11-24/);
    // Un cambio de nombre no cuenta; un cambio por la campaña (sin recurso), sí.
    expect(budgetChangeDays({ changes: [{ ...change, changedFields: ['name'] }] }, 'b1', new Set(['1']), dayOf)).toEqual([]);
    expect(budgetChangeDays({ changes: [{ ...change, changedResource: null, campaignNativeId: '1' }] }, 'b1', new Set(['1']), dayOf)).toEqual([YESTERDAY]);
  });

  it('con el historial de cambios caído no afirma «sin cambios de presupuesto»: sin comprobar día y mes', () => {
    const daily = days3.map((d) => row('1', d, { cost: d === YESTERDAY ? 40 : 10 }));
    const r = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily, covered: cover(10), health: { ...SANA, cambios: 'atrasada' } }), dayOf);
    expect(r.findings).toHaveLength(0);
    expect(r.uncheckedCauses).toEqual(expect.arrayContaining(['desbocadadia:acc:b1', 'desbocadames:acc:b1']));
    // Con el aviso del día abierto, el del mes queda «sin comprobar» (no se resuelve a ciegas).
    expect(ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily, covered: cover(10) }), dayOf).uncheckedCauses).toContain('desbocadames:acc:b1');
  });

  it('el mes: 24 días a 12 € = 288 € > 30,4 × 10 × 24 ÷ 30 × 1,15 = 279,68 € → parte, exceso 288 − 243,2 = 44,8 €', () => {
    const month = Array.from({ length: 24 }, (_, i) => row('1', addDays('2026-11-01', i), { cost: 12 }));
    const [f] = ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily: month, covered: cover(30) }), dayOf).findings;
    expect(f).toMatchObject({ causeKey: 'desbocadames:acc:b1', channel: 'parte', exposure: 44.8 });
    expect(f.data).toMatchObject({ spent: 288, allowed: 243.2, elapsed: 24 });
    expect(f.title).toMatch(/\+18 %/);
    // 24 días a 11 € = 264 € ≤ 279,68 €: nada.
    const calm = month.map((d) => ({ ...d, cost: 11 }));
    expect(ruleCampaignStoppedOrRunaway(input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], daily: calm, covered: cover(30) }), dayOf).findings).toHaveLength(0);
    // Antes del día 8 no se mira el mes.
    const early = Array.from({ length: 6 }, (_, i) => row('1', addDays('2026-11-01', i), { cost: 19 }));
    expect(ruleCampaignStoppedOrRunaway(input({ today: '2026-11-07', campaigns: [camp('1')], budgets: [budget('b1', 10)], daily: early, covered: cover(10, '2026-11-07') }), dayOf).findings).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('D10 · ritmo del mes: proyección por día de la semana, banda que se estrecha y cifra recomendada', () => {
  // De lunes a viernes 20 €, sábado y domingo 5 €, desde el 1 de octubre. El 1 de noviembre de 2026 es domingo.
  const pattern = (from: string, to: string) => {
    const out: DailyIn[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
      out.push(row('1', d, { cost: wd === 0 || wd === 6 ? 5 : 20 }));
    }
    return out;
  };
  const at = (today: string) => input({ today, campaigns: [camp('1')], budgets: [budget('b1', 15)], daily: pattern('2026-10-01', addDays(today, -1)), covered: cover(40, today) });

  it('el viernes 6: gastado 85 € (domingo 5 + lunes a jueves 80); lineal 510 € (+13 %), por día de la semana 465 € (+3 %)', () => {
    const p = monthPace(at('2026-11-06'));
    expect(p.spent).toBe(85);
    // Faltan 25 días: 17 laborables × 20 + 8 de fin de semana × 5 = 380 → 85 + 380 = 465. Referencia 15 × 30 = 450.
    expect(p).toMatchObject({ projection: 465, method: 'dia_semana', reference: { amount: 450, mode: 'presupuestos' } });
    expect(p.ratio).toBeCloseTo(465 / 450, 6);
    // Con la proyección lineal habría salido 85 ÷ 5 × 30 = 510 (+13 % > 10 %): falsa alarma. Ahora, nada (banda ±20 %).
    expect(rulePacing(at('2026-11-06'), dayOf).findings).toHaveLength(0);
  });

  it('sin días completos en las 4 semanas anteriores, vuelve a la proyección lineal', () => {
    const a = { ...at('2026-11-06'), covered: new Set(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']) };
    // Los días completos del mes también cuentan en las 4 semanas: aún hay media (85 ÷ 5 = 17 € al día).
    expect(monthPace(a).method).toBe('dia_semana');
    expect(monthPace({ ...a, daily: [], covered: new Set() })).toMatchObject({ projection: 0, method: 'lineal' });
  });

  // --- B1 (revisión de la tanda 2): la forma sale de las 4 semanas; el nivel, de los últimos 7 días ---------------------
  const series = (from: string, to: string, cost: (d: string) => number) => {
    const out: DailyIn[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(row('1', d, { cost: cost(d) }));
    return out;
  };
  const budgetChange = (day: string): ChangeIn => ({ changeAt: new Date(`${day}T10:00:00Z`), userEmail: 'gestor@kijutech.com', actorClass: 'agencia', clientType: 'GOOGLE_ADS_WEB_CLIENT', resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: null, operation: 'UPDATE', changedFields: ['amount_micros'], newValue: null, changedResource: 'customers/1/campaignBudgets/b1' });

  it('B1: la forma es el gasto de cada día de la semana ÷ la media de los 7 (20 € laborables y 5 € el fin de semana)', () => {
    const p = monthPace(at('2026-11-06'));
    // Media de los 7: (5 × 20 + 2 × 5) ÷ 7 = 15,714; forma laborable 20 ÷ 15,714 = 1,2727. Nivel de los 7 últimos días:
    // 110 € ÷ Σ forma (7) = 15,71. La proyección no cambia: 465 €.
    expect(p).toMatchObject({ projection: 465, levelDays: 7, lastChange: null, pending: null });
    expect(p.level).toBeCloseTo(110 / 7, 2);
  });

  it('B1: presupuesto bajado de 50 a 35 €/día el día 1; el día 6 se proyecta con el gasto nuevo y no avisa', () => {
    const a = input({ today: '2026-11-06', campaigns: [camp('1')], budgets: [budget('b1', 35)], daily: series('2026-10-01', '2026-11-05', (d) => (d >= '2026-11-01' ? 35 : 50)), covered: cover(40, '2026-11-06'), changes: [budgetChange('2026-11-01')] });
    const p = monthPace(a, dayOf);
    // Forma (28 días, 9 oct – 5 nov): de domingo a jueves (3 × 50 + 35) ÷ 4 = 46,25; viernes y sábado, 50.
    // Nivel: solo los días después del cambio (2-5 nov, lunes a jueves): 140 € ÷ (4 × forma de 46,25).
    // Resto (6-30 nov): 17 días de domingo a jueves y 8 viernes o sábado → 140 × (17 × 46,25 + 8 × 50) ÷ (4 × 46,25)
    // = 140 × 1186,25 ÷ 185 = 897,70. Gastado 5 × 35 = 175. Proyección 1072,70 frente a 35 × 30 = 1050 (+2 %).
    expect(p).toMatchObject({ spent: 175, projection: 1072.7, lastChange: '2026-11-01', levelDays: 4, pending: null, method: 'dia_semana' });
    expect(rulePacing(a, dayOf).findings).toHaveLength(0);
    // Con el nivel de las 4 semanas (lo de antes) habría salido ~175 + 25 × 47 ≈ 1350 (+29 %) y bajar el presupuesto otra vez.
  });

  it('B1: subida a 50 €/día el día 1 con 1.500 € acordados: no avisa «por debajo»', () => {
    const goal = { kind: 'acordado' as const, cplMax: null, budgetUsual: 1500 };
    const a = input({ today: '2026-11-06', goal, campaigns: [camp('1')], budgets: [budget('b1', 50)], daily: series('2026-10-01', '2026-11-05', (d) => (d >= '2026-11-01' ? 50 : 35)), covered: cover(40, '2026-11-06'), changes: [budgetChange('2026-11-01')] });
    const p = monthPace(a, dayOf);
    // Forma: domingo a jueves (3 × 35 + 50) ÷ 4 = 38,75; viernes y sábado, 35. Nivel con 2-5 nov: 200 €.
    // Resto = 200 × (17 × 38,75 + 8 × 35) ÷ (4 × 38,75) = 200 × 938,75 ÷ 155 = 1211,29. Proyección 250 + 1211,29 = 1461,29
    // frente a 1.500 (−2,6 %). Con el nivel de antes, ~250 + 25 × 37 ≈ 1175 (−22 %): «por debajo de lo acordado».
    expect(p).toMatchObject({ spent: 250, projection: 1461.29, reference: { amount: 1500, mode: 'acuerdo' } });
    expect(rulePacing(a, dayOf).findings).toHaveLength(0);
  });

  it('B1: cuenta que empezó a gastar hace 10 días: proyecta con su nivel real (sin los ceros de antes) y avisa', () => {
    // Desde el 10 de noviembre, 30 € al día; antes, días cubiertos a 0 €. Hoy, 20 de noviembre.
    const a = input({ today: '2026-11-20', campaigns: [camp('1')], budgets: [budget('b1', 15)], daily: series('2026-11-10', '2026-11-19', () => 30), covered: cover(40, '2026-11-20') });
    const p = monthPace(a, dayOf);
    // Solo cuentan los 10 días desde el primero con gasto: forma plana, nivel 30. Gastado 300 + 11 días × 30 = 630 frente a
    // 15 × 30 = 450 (+40 %). Con los 18 ceros en la media habría salido 300 + 11 × 10,71 ≈ 418 (−7 %): falso negativo.
    expect(p).toMatchObject({ spent: 300, projection: 630, level: 30 });
    const [f] = rulePacing(a, dayOf).findings;
    expect(f).toMatchObject({ causeKey: 'ritmo:acc:2026-11' });
    expect(f.data).toMatchObject({ projection: 630, level: 30, levelDays: 7 });
    expect(f.lines.join(' ')).toMatch(/gasto medio de los últimos 7 días, repartido según cada día de la semana de las 4 últimas semanas/);
  });

  it('B1: cambio de presupuesto hace 1 día: sin comprobar (no avisa ni resuelve a ciegas); con 3 días detrás, ya se mira', () => {
    const base = { today: '2026-11-20', campaigns: [camp('1')], budgets: [budget('b1', 15)], daily: series('2026-11-10', '2026-11-19', () => 30), covered: cover(40, '2026-11-20') };
    const r = rulePacing(input({ ...base, changes: [budgetChange('2026-11-19')] }), dayOf);
    expect(r.findings).toHaveLength(0);
    expect(r.uncheckedCauses).toContain('ritmo:acc:2026-11');
    expect(r.reason).toMatch(/cambio de presupuesto el 2026-11-19: el ritmo se recalcula con 3 días completos/);
    // Cambio el 16: quedan 17, 18 y 19 (3 días): se proyecta con ellos y lo dice.
    const [f] = rulePacing(input({ ...base, changes: [budgetChange('2026-11-16')] }), dayOf).findings;
    expect(f.data).toMatchObject({ levelDays: 3, lastChange: '2026-11-16', projection: 630 });
    expect(f.lines.join(' ')).toMatch(/los 3 días desde el cambio de presupuesto del 2026-11-16/);
  });

  it('banda: ±20 % hasta el día 10, ±15 % del 11 al 15, ±10 % desde el 16', () => {
    const t = DEFAULT_THRESHOLDS;
    expect([5, 10, 11, 15, 16, 30].map((d) => paceBand(d, t))).toEqual([0.2, 0.2, 0.15, 0.15, 0.1, 0.1]);
  });

  it('presupuesto diario recomendado: 20 € × (450 − 300) ÷ (600 − 300) = 10 €; si ya se gastó la referencia, «agotado»', () => {
    expect(recommendedDailyBudget({ spent: 300, projection: 600, reference: { amount: 450 } }, 20)).toEqual({ kind: 'cifra', amount: 10 });
    expect(recommendedDailyBudget({ spent: 500, projection: 600, reference: { amount: 450 } }, 20)).toEqual({ kind: 'agotado' });
    expect(recommendedDailyBudget({ spent: 300, projection: 600, reference: null }, 20)).toBeNull();
  });

  it('el hallazgo lleva la cifra: día 20, 19 días a 13 € con 10 €/día → 390 € frente a 300 €; 10 × 53 ÷ 143 = 3,71 €', () => {
    const month = Array.from({ length: 19 }, (_, i) => row('1', addDays('2026-11-01', i), { cost: 13 }));
    const a = input({ today: '2026-11-20', campaigns: [camp('1')], budgets: [budget('b1', 10)], daily: month, covered: new Set(Array.from({ length: 25 }, (_, i) => addDays('2026-11-01', i))) });
    const [f] = rulePacing(a, dayOf).findings;
    // Proyección: 247 + 11 días × 13 (media de su día de la semana) = 390. Falta de la referencia 300 − 247 = 53; de la proyección, 143.
    expect(f.data).toMatchObject({ projection: 390, band: 0.1, method: 'dia_semana', budgetsNow: 10, recommendedDaily: 3.71 });
    expect(f.lines.join(' ')).toMatch(/debería pasar de 10,00\s€ a unos 3,71\s€/);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe('D6 · «presupuesto agotado antes de las 14:00»: 3 de 7 días y una confirmación', () => {
  const hitDays = [1, 3, 5].map((n) => addDays(TODAY, -n));
  // 2,5 € por hora de 8 a 11: el acumulado llega a 10 € (≥ 9,80 €) al acabar la hora de las 11 → «a las 12:00».
  const morning = (day: string) => [8, 9, 10, 11].map((h) => hr(day, h, { cost: 2.5, impressions: 20 }));
  const base = (over: Partial<AccountInput> = {}) =>
    input({ campaigns: [camp('1')], budgets: [budget('b1', 10)], hourly: hitDays.flatMap(morning), hourlyDays: new Set(hitDays), hourlyThrough: null, covered: cover(30), daily: [], ...over });
  const withLost = (bl: number) => Array.from({ length: 7 }, (_, i) => row('1', addDays(TODAY, -(i + 1)), { impressions: 100, is: 0.5, budgetLost: bl }));

  it('a qué hora se agotó: 12:00; antes de las 11:00 todavía no', () => {
    expect(exhaustedAt({ hourly: morning(YESTERDAY) }, YESTERDAY, new Set(['1']), 10, 14, 5)).toBe(12);
    expect(exhaustedAt({ hourly: morning(YESTERDAY) }, YESTERDAY, new Set(['1']), 10, 11, 5)).toBeNull();
  });

  it('cuota perdida ponderada por elegibles: (0,4 × 200 + 0,1 × 400 + 0 × 100) ÷ 700 = 0,1714 (por impresiones habría dado 0,14)', () => {
    const daily = [row('1', addDays(TODAY, -1), { impressions: 100, is: 0.5, budgetLost: 0.4 }), row('1', addDays(TODAY, -2), { impressions: 300, is: 0.75, budgetLost: 0.1 }), row('1', addDays(TODAY, -3), { impressions: 100, is: 1, budgetLost: 0 })];
    expect(budgetLostShare7({ daily, today: TODAY }, new Set(['1']))).toBeCloseTo(120 / 700, 6);
    // Con 2 días con dato no basta.
    expect(budgetLostShare7({ daily: daily.slice(0, 2), today: TODAY }, new Set(['1']))).toBeNull();
  });

  it('2 de 7 días no es un patrón', () => {
    const a = base({ hourly: hitDays.slice(0, 2).flatMap(morning), daily: withLost(0.3) });
    expect(rulePacing(a, dayOf).findings.filter((f) => f.causeKey.startsWith('agotado:'))).toHaveLength(0);
  });

  it('3 de 7 días con el 30 % perdido por presupuesto: aviso con el texto de lo que sabe', () => {
    const [f] = rulePacing(base({ daily: withLost(0.3) }), dayOf).findings.filter((x) => x.causeKey === 'agotado:acc:b1');
    expect(f).toMatchObject({ kind: 'ritmo_gasto', channel: 'parte', severity: 'media', fyi: false });
    expect(f.title).toBe('Presupuesto agotado antes de las 14:00 3 de los últimos 7 días: «Campaña 1»');
    expect(f.lines[0]).toBe(`El ${YESTERDAY} alcanzó su presupuesto a las 12:00; en los últimos 7 días ha pasado 3 veces (${addDays(TODAY, -5)} a las 12:00, ${addDays(TODAY, -3)} a las 12:00, ${YESTERDAY} a las 12:00).`);
    expect(f.lines.join(' ')).toMatch(/perdida por presupuesto en 7 días: 30 %/);
    expect(f.lines.join(' ')).not.toMatch(/sale poco o nada/);
  });

  it('hoy también: «Hoy alcanzó…»', () => {
    const a = base({ hourly: [...hitDays.flatMap(morning), ...morning(TODAY)], hourlyDays: new Set([...hitDays, TODAY]), hourlyThrough: 12, daily: withLost(0.3) });
    const [f] = rulePacing(a, dayOf).findings.filter((x) => x.causeKey === 'agotado:acc:b1');
    expect(f.lines[0]).toMatch(/^Hoy alcanzó su presupuesto a las 12:00; en los últimos 7 días ha pasado 4 veces/);
  });

  it('sin confirmación (5 % perdido, sin horas de referencia) no avisa; sin ningún dato para confirmar, «sin comprobar»', () => {
    expect(rulePacing(base({ daily: withLost(0.05) }), dayOf).findings.filter((x) => x.causeKey.startsWith('agotado:'))).toHaveLength(0);
    const r = rulePacing(base(), dayOf);
    expect(r.findings.filter((x) => x.causeKey.startsWith('agotado:'))).toHaveLength(0);
    expect(r.uncheckedCauses).toContain('agotado:acc:b1');
    expect(r.reason).toMatch(/sin cuota ni horas de referencia/);
  });

  it('confirmado por la tarde: 0 impresiones de 14 a 20 frente a 3 × 60 = 180 de sus semanas de referencia (< 40 %)', () => {
    const refDays = hitDays.map((d) => addDays(d, -7));
    const refPm = refDays.flatMap((d) => [14, 15, 16, 17, 18, 19].map((h) => hr(d, h, { impressions: 10 })));
    const a = base({ hourly: [...hitDays.flatMap(morning), ...refPm], hourlyDays: new Set([...hitDays, ...refDays]) });
    const [f] = rulePacing(a, dayOf).findings.filter((x) => x.causeKey === 'agotado:acc:b1');
    expect(f.data).toMatchObject({ afternoon: { impressions: 0, reference: 180 }, budgetLost: null });
    expect(f.lines.join(' ')).toMatch(/De 14:00 a 20:00, esos días tuvo 0 impresiones frente a unas 180/);
  });

  it('maximizar conversiones sin objetivo: «para que lo sepas», limitada por diseño', () => {
    const a = base({ campaigns: [camp('1', { biddingStrategyType: 'MAXIMIZE_CONVERSIONS', hasTarget: false })], daily: withLost(0.3) });
    const [f] = rulePacing(a, dayOf).findings.filter((x) => x.causeKey === 'agotado:acc:b1');
    expect(f).toMatchObject({ fyi: true, severity: 'baja' });
    expect(f.title).toMatch(/limitada por presupuesto por diseño/);
    expect(f.lines.join(' ')).toMatch(/solo importa si el CPL está dentro del máximo/);
    // Con CPA objetivo, aviso normal.
    const t = base({ campaigns: [camp('1', { biddingStrategyType: 'MAXIMIZE_CONVERSIONS', hasTarget: true })], daily: withLost(0.3) });
    expect(rulePacing(t, dayOf).findings.find((x) => x.causeKey === 'agotado:acc:b1')?.fyi).toBe(false);
  });

  it('historial de cambios caído, o 2 aciertos con días sin latido: «sin comprobar», no se resuelve a ciegas', () => {
    const down = rulePacing(base({ daily: withLost(0.3), health: { ...SANA, cambios: 'caida' } }), dayOf);
    expect(down.findings.filter((x) => x.causeKey.startsWith('agotado:'))).toHaveLength(0);
    expect(down.uncheckedCauses).toContain('agotado:acc:b1');
    // 2 aciertos y 5 días sin latido: podría ser un patrón.
    const two = rulePacing(base({ hourly: hitDays.slice(0, 2).flatMap(morning), hourlyDays: new Set(hitDays.slice(0, 2)), daily: withLost(0.3) }), dayOf);
    expect(two.uncheckedCauses).toContain('agotado:acc:b1');
    expect(two.reason).toMatch(/sin latido guardado/);
  });

  it('tras un cambio del presupuesto solo cuentan los días siguientes (hace 4 días → quedan 2: nada)', () => {
    const change: ChangeIn = { changeAt: new Date(`${addDays(TODAY, -4)}T10:00:00Z`), userEmail: 'gestor@kijutech.com', actorClass: 'agencia', clientType: null, resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: '1', operation: 'UPDATE', changedFields: ['amount_micros'], newValue: null };
    expect(rulePacing(base({ daily: withLost(0.3), changes: [change] }), dayOf).findings.filter((x) => x.causeKey.startsWith('agotado:'))).toHaveLength(0);
  });
});
