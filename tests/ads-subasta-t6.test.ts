// Módulo Google Ads · tanda 6, lotes 6.0 y 6.2 (docs/ads/REVISION-FABLE-TANDA5.md: R1-R5 y «Subasta, segunda vuelta»).
// Todo puro y con valores a mano:
//  - R5: la cobertura de la cuota en elegibles (el ejemplo de Fable) y el mismo sesgo en la regla de presupuesto agotado;
//  - R1: lo esperable X ÷ (1 − X) y el techo X ÷ S (el ejemplo de Fable: +43 % y +150 %);
//  - R2: «menos del 10 %» con acción y delante; R4: calidad antes que competencia;
//  - 6.2: marca aparte, cambios propios antes de culpar a la competencia o al mercado, objetivo demasiado exigente;
//  - R3 y R3b: G7 por regla y no por tipo, objetivo del 40 % en los críticos, 2 cuentas, concentración, α ÷ 3 en días,
//    «Ya lo sabía» neutral y «llega cuando ya se sabe».
import { describe, expect, it } from 'vitest';
import { budgetHeadroom, isBrandName, ownChangesOf, shareBar, shareReading, shareSentence, shareTrend, windowShare, type ChangeRow, type ShareDayRow, type ShareReadingInput, type ShareWindow, type WeekShare } from '@/lib/ads/share';
import { budgetLostShare7, type DailyIn } from '@/lib/ads/finding-rules';
import { MIN_NOISE_ACCOUNTS, proposeThreshold, ruleOf, silenceDays, tallyUsefulness, usefulTarget, usefulVerdict, type FindingFact, type MarkFact } from '@/lib/ads/usefulness';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/thresholds';
import { addDays } from '@/lib/ads/rules';

const TODAY = '2026-11-29';
const close = (a: number | null | undefined, b: number, eps = 1e-6) => {
  expect(a).not.toBeNull();
  expect(Math.abs((a as number) - b)).toBeLessThan(eps);
};

// --- R5 -----------------------------------------------------------------------------------------------------------------

describe('tanda 6 · R5: la cobertura de la cuota se mide en elegibles', () => {
  // El ejemplo de Fable: 20 días al 50 % (100 impresiones) y 10 días «menos del 10 %» (16 impresiones).
  const days: ShareDayRow[] = [
    ...Array.from({ length: 20 }, (_, i) => ({ day: addDays('2026-10-01', i), impressions: 100, is: 0.5, budgetLost: 0.3, rankLost: 0.2 })),
    ...Array.from({ length: 10 }, (_, i) => ({ day: addDays('2026-10-21', i), impressions: 16, is: 0.0999, budgetLost: 0.8, rankLost: 0.1 }))
  ];

  it('el ejemplo de Fable: por impresiones cubría el 93 % y daba un 50 % inflado; en elegibles cubre el 71 %: sin cifra', () => {
    const byImpressions = 2000 / 2160;
    expect(byImpressions).toBeGreaterThan(0.8);
    const coverage = 4000 / (4000 + 160 / 0.0999);
    expect(coverage).toBeCloseTo(0.714, 3);
    expect(windowShare(days, '2026-10-01', '2026-10-30')).toBeNull();
    // Con un umbral de cobertura del 70 %, la cifra sale y las elegibles incluyen las mínimas de los días «menos del 10 %».
    const w = windowShare(days, '2026-10-01', '2026-10-30', 0.7)!;
    close(w.coverage, coverage, 1e-9);
    close(w.eligible, 4000 + 160 / 0.0999, 1e-6);
    close(w.is, 0.5); // la cifra solo con los días con cuota utilizable
  });

  it('un día sin cuota pesa con la cuota media de los demás', () => {
    // 100 impresiones al 50 % (200 elegibles) y 20 sin cuota (≈ 40 elegibles): cobertura 200 ÷ 240 = 83 %.
    const w = windowShare([{ day: '2026-10-01', impressions: 100, is: 0.5, budgetLost: 0.1 }, { day: '2026-10-02', impressions: 20, is: null, budgetLost: null }], '2026-10-01', '2026-10-02')!;
    close(w.coverage, 200 / 240);
    close(w.eligible, 240);
  });

  it('la regla de presupuesto agotado pesa el día «menos del 10 %» con sus elegibles mínimas (antes lo excluía)', () => {
    const row = (day: string, over: Partial<DailyIn>): DailyIn => ({ campaignNativeId: '1', day, cost: 10, impressions: 100, clicks: 5, conversions: 0, ...over });
    const daily = [row(addDays(TODAY, -1), { impressions: 100, is: 0.5, budgetLost: 0.4 }), row(addDays(TODAY, -2), { impressions: 10, is: 0.0999, budgetLost: 0.8 }), row(addDays(TODAY, -3), { impressions: 100, is: 1, budgetLost: 0 })];
    // (0,4 × 200 + 0,8 × 100,1 + 0 × 100) ÷ 400,1 = 0,4001; sin el día limitado habría dado 80 ÷ 300 = 0,267.
    const e2 = 10 / 0.0999;
    close(budgetLostShare7({ daily, today: TODAY }, new Set(['1'])), (80 + 0.8 * e2) / (300 + e2), 1e-9);
  });
});

// --- El profesor de subasta: R1, R2, R4 y 6.2 ---------------------------------------------------------------------------

function weeks(base: Partial<WeekShare>, recent: Partial<WeekShare> = base): WeekShare[] {
  const w = (p: Partial<WeekShare>, i: number): WeekShare => ({ from: `w${i}`, to: `w${i}`, impressions: 1000, clicks: 100, cost: 100, is: 0.6, budgetLost: 0.05, rankLost: 0.35, top: 0.6, ...p });
  return [0, 1, 2, 3, 4, 5].map((i) => w(base, i)).concat([6, 7].map((i) => w(recent, i)));
}
const win = (over: Partial<ShareWindow> = {}): ShareWindow => ({ is: 0.5, budgetLost: 0.02, rankLost: 0.48, top: 0.6, impressions: 5000, eligible: 10000, source: 'google', from: '', to: '', ...over });
function reading(x: Partial<ShareReadingInput> = {}) {
  return shareReading({ name: 'Búsqueda', window: win(), weeks: weeks({}), month: { cost: 1500, clicks: 600, conversions: 30 }, hasTarget: true, maximize: false, cplMax: 60, budgetDaily: 50, currency: 'EUR', ...x });
}
/** Ranking que sube 15 puntos, CPC +30 % y parte superior −15 puntos: la firma de la competencia. */
const rising = weeks({ rankLost: 0.3, top: 0.6, cost: 100 }, { rankLost: 0.45, top: 0.45, cost: 130 });

describe('tanda 6 · R1: lo esperable y el techo', () => {
  it('el ejemplo de Fable: S = 20 %, X = 30 %, ranking 50 % → lo esperable +43 %; el techo +150 % va aparte', () => {
    const h = budgetHeadroom(win({ is: 0.2, budgetLost: 0.3, rankLost: 0.5 }), { cost: 1000, conversions: 10 })!;
    close(h.impressionsUp, 0.3 / 0.7);
    close(h.ceilingImpressionsUp, 1.5);
    expect(h.extraCost).toBe(428.57);
    expect(h.extraLeads).toBe(4.3);
    const r = reading({ window: win({ is: 0.2, budgetLost: 0.3, rankLost: 0.5 }), month: { cost: 1000, clicks: 400, conversions: 20 } });
    expect(r.action?.cost).toMatch(/\+43 % de impresiones, si las búsquedas recuperadas se ganan como las de ahora/);
    expect(r.action?.cost).toMatch(/Como mucho, si además mejorara el ranking: \+150 %/);
  });
  it('sin pérdida (o con todo perdido) no hay cifra', () => {
    expect(budgetHeadroom(win({ budgetLost: 0.005 }), { cost: 1, conversions: 1 })).toBeNull();
    expect(budgetHeadroom(win({ budgetLost: 1 }), { cost: 1, conversions: 1 })).toBeNull();
  });
  it('sin CPL máximo: confianza baja y «antes, fija el CPL máximo»', () => {
    const r = reading({ window: win({ budgetLost: 0.3, rankLost: 0.2 }), cplMax: null });
    expect(r.key).toBe('presupuesto');
    expect(r.explanation).toMatch(/fija el CPL máximo en el acuerdo/);
    expect(r.action?.confidence).toBe('baja');
  });
});

describe('tanda 6 · R2: «menos del 10 %» tiene acción y no va la última', () => {
  it('acción sin cifra: reducir lo que cubre; coste «no se puede acotar»; confianza baja; prioridad 1', () => {
    const r = reading({ window: win({ is: 0.0999, budgetLost: 0.6, rankLost: 0.3 }) });
    expect(r.key).toBe('presupuesto');
    expect(r.headroom).toBeNull();
    expect(r.action).toMatchObject({ confidence: 'baja', cost: expect.stringMatching(/No se puede acotar/) });
    expect(r.action?.what).toMatch(/reducir lo que cubre .* al menos 3 de cada 10/);
    expect(r.priority).toBe(1);
    // También con «maximizar conversiones» sin objetivo (por diseño).
    expect(reading({ window: win({ is: 0.0999, budgetLost: 0.6, rankLost: 0.3 }), maximize: true, hasTarget: false }).action?.what).toMatch(/reducir lo que cubre/);
  });
  it('orden de la ficha: marca → sin presupuesto → otra acción → nada que hacer', () => {
    const list = [
      reading({ window: win({ is: 0.9, budgetLost: 0.02, rankLost: 0.08 }), weeks: weeks({ is: 0.9, rankLost: 0.08 }) }), // estable
      reading({ window: win(), weeks: rising }), // competencia
      reading({ window: win({ is: 0.0999, budgetLost: 0.6, rankLost: 0.3 }) }), // menos del 10 %
      reading({ window: win({ is: 0.8, budgetLost: 0.08, rankLost: 0.12 }), brand: true }) // marca
    ];
    expect(list.map((r) => r.priority)).toEqual([3, 2, 1, 0]);
    expect([...list].sort((a, b) => a.priority - b.priority).map((r) => r.key)).toEqual(['marca_presupuesto', 'presupuesto', 'competencia', 'estable']);
  });
});

describe('tanda 6 · R4: calidad antes que competencia', () => {
  it('ranking y CPC que suben y menos arriba, con la calidad bajando: calidad (no se recomienda pagar más)', () => {
    const r = reading({ window: win({ top: 0.45 }), weeks: rising, qualityNow: 5, qualityBefore: 6.5 });
    expect(r.key).toBe('calidad');
    expect(r.explanation).toMatch(/de 6,5 a 5,0/);
    expect(r.action?.what).toMatch(/No subir la puja/);
    // La misma firma con la calidad estable sí es competencia.
    expect(reading({ window: win({ top: 0.45 }), weeks: rising, qualityNow: 6.5, qualityBefore: 6.5 }).key).toBe('competencia');
  });
  it('con pocas impresiones en las 2 últimas semanas, +15 puntos de ranking no se creen (azar)', () => {
    const few = weeks({ rankLost: 0.3, top: 0.6, cost: 100, impressions: 1000 }, { rankLost: 0.45, top: 0.45, cost: 130, impressions: 100 });
    expect(reading({ window: win({ top: 0.45 }), weeks: few }).key).not.toBe('competencia');
  });
});

describe('tanda 6.2 · marca, cambios propios y objetivo demasiado exigente', () => {
  it('marca: perder el 6 % por presupuesto ya es urgente (fuera de marca no se habla de presupuesto)', () => {
    const r = reading({ window: win({ is: 0.85, budgetLost: 0.06, rankLost: 0.09 }), brand: true, budgetDaily: 20 });
    expect(r.key).toBe('marca_presupuesto');
    expect(r.action?.what).toMatch(/Subir el presupuesto de la campaña de marca \(hoy 20\s€ al día\)/);
    expect(r.action?.what).toMatch(/darle uno propio/);
    expect(reading({ window: win({ is: 0.85, budgetLost: 0.06, rankLost: 0.09 }) }).key).not.toMatch(/presupuesto/);
  });
  it('marca: perder 2 de cada 10 por ranking no es normal (con objetivo, fuera de marca sí lo sería)', () => {
    const r = reading({ window: win({ is: 0.78, budgetLost: 0.02, rankLost: 0.2 }), brand: true });
    expect(r.key).toBe('marca_ranking');
    expect(r.action?.what).toMatch(/reclamación de marca/);
    expect(reading({ window: win({ is: 0.5, budgetLost: 0.02, rankLost: 0.48 }), brand: false }).key).toBe('ranking_normal');
  });
  it('cambios propios: el historial clasifica puja, cobertura y presupuesto de la campaña (y lo de toda la cuenta)', () => {
    const rows: ChangeRow[] = [
      { day: '2026-11-20', actorClass: 'agencia', userEmail: 'eury@kijutech.com', resourceType: 'CAMPAIGN', campaignNativeId: '1', changedFields: ['maximize_conversions.target_cpa_micros'] },
      { day: '2026-11-22', actorClass: 'cliente', userEmail: null, resourceType: 'AD_GROUP_CRITERION', campaignNativeId: '1', changedFields: ['status'] },
      { day: '2026-11-23', actorClass: 'agencia', userEmail: null, resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: '1', changedFields: ['amount_micros'] },
      { day: '2026-11-24', actorClass: 'google', userEmail: null, resourceType: 'SHARED_SET', campaignNativeId: null, changedFields: ['name'] },
      { day: '2026-11-25', actorClass: 'agencia', userEmail: null, resourceType: 'AD_GROUP_AD', campaignNativeId: '1', changedFields: ['status'] },
      { day: '2026-11-25', actorClass: 'agencia', userEmail: null, resourceType: 'CAMPAIGN', campaignNativeId: '2', changedFields: ['target_cpa'] },
      { day: '2026-11-01', actorClass: 'agencia', userEmail: null, resourceType: 'BIDDING_STRATEGY', campaignNativeId: '1', changedFields: [] }
    ];
    expect(ownChangesOf(rows, '1', '2026-11-15')).toEqual([
      { day: '2026-11-24', kind: 'cobertura', who: 'Google' },
      { day: '2026-11-23', kind: 'presupuesto', who: 'la agencia' },
      { day: '2026-11-22', kind: 'cobertura', who: 'el cliente' },
      { day: '2026-11-20', kind: 'puja', who: 'eury@kijutech.com' }
    ]);
  });
  it('«Sin marca» o «Non-brand» no son de marca (revisor); las pujas que mueve Google solo no son un cambio propio', () => {
    expect(isBrandName('Búsqueda · Marca', [])).toBe(true);
    expect(isBrandName('Servicios – sin marca', [])).toBe(false);
    expect(isBrandName('Search Non-brand', [])).toBe(false);
    expect(isBrandName('Búsqueda · Dental Norte', ['Dental Norte'])).toBe(true);
    const g: ChangeRow = { day: '2026-11-20', actorClass: 'google', userEmail: null, resourceType: 'BIDDING_STRATEGY', campaignNativeId: '1', changedFields: ['target_cpa'] };
    expect(ownChangesOf([g], '1', '2026-11-15')).toEqual([]);
  });
  it('ranking que sube tras bajar la puja: «cambio propio» antes que competencia', () => {
    const r = reading({ window: win({ top: 0.45 }), weeks: rising, changes: [{ day: '2026-11-20', kind: 'puja', who: 'eury@kijutech.com' }] });
    expect(r.key).toBe('cambio_propio');
    expect(r.explanation).toMatch(/el 20 nov \(eury@kijutech\.com\)/);
    // Historial leído y sin cambios de puja: competencia, y lo dice.
    const c = reading({ window: win({ top: 0.45 }), weeks: rising, changes: [] });
    expect(c.key).toBe('competencia');
    expect(c.action?.what).toMatch(/^En el historial no hay cambios de puja ni de objetivo/);
  });
  it('mercado: con palabras o negativas tocadas, confianza baja; sin historial, una menos; con el historial limpio, la de la cifra', () => {
    const base = { window: win({ is: 0.6, rankLost: 0.38 }), weeks: weeks({ impressions: 1000 }, { impressions: 600 }) };
    const touched = reading({ ...base, changes: [{ day: '2026-11-22', kind: 'cobertura', who: 'el cliente' }] });
    expect(touched).toMatchObject({ key: 'mercado', action: { confidence: 'baja' } });
    expect(touched.explanation).toMatch(/puede ser eso y no la demanda/);
    const unknown = reading(base);
    expect(unknown.explanation).toMatch(/si no se pausaron palabras ni se añadieron negativas/);
    expect(unknown.action?.confidence).toBe('media'); // cifra de Google con volumen (alta) → una menos
    expect(reading({ ...base, changes: [] }).action?.confidence).toBe('alta');
  });
  it('perder 8 de cada 10 por ranking con objetivo: el objetivo es demasiado exigente (hasta 7, normal)', () => {
    expect(reading({ window: win({ is: 0.18, budgetLost: 0.02, rankLost: 0.8 }), weeks: weeks({ rankLost: 0.8 }) }).key).toBe('objetivo_exigente');
    expect(reading({ window: win({ is: 0.3, budgetLost: 0.02, rankLost: 0.68 }), weeks: weeks({ rankLost: 0.68 }) }).key).toBe('ranking_normal');
  });
});

describe('tanda 6 · textos de la cuota', () => {
  it('sin la pérdida por presupuesto, la barra es aproximada y la frase no reparte', () => {
    const w = win({ is: 0.6, budgetLost: null, rankLost: null });
    expect(shareBar(w)).toMatchObject({ approx: true, shown: 60 });
    expect(shareSentence(w)).toBe('De cada 100 búsquedas en las que podías salir, saliste en 60. No saliste en 40: Google no dice cuántas fueron por presupuesto y cuántas por ranking.');
  });
  it('la tendencia con los días se calcula por elegibles sobre 14 y 42 días', () => {
    // 6 semanas al 50 % con 700 impresiones a la semana; las 2 últimas, un día muy limitado y el resto al 50 %.
    const days: ShareDayRow[] = [];
    for (let i = 1; i <= 56; i++) {
      const day = addDays(TODAY, -i);
      days.push(i === 3 ? { day, impressions: 20, is: 0.2, budgetLost: 0.7, rankLost: 0.1 } : { day, impressions: 100, is: 0.5, budgetLost: 0.1, rankLost: 0.4 });
    }
    const ws: WeekShare[] = [];
    for (let w = 7; w >= 0; w--) {
      const to = addDays(TODAY, -1 - 7 * w);
      ws.push({ from: addDays(to, -6), to, impressions: 700, clicks: 70, cost: 70, is: 0.5, budgetLost: 0.1, rankLost: 0.4, top: null });
    }
    const t = shareTrend(ws, days);
    // Últimas 2 semanas: 13 días × 200 elegibles + 100 → cuota (1.300 + 20) ÷ 2.700 = 0,489; base 0,5.
    close(t.isDelta, 1320 / 2700 - 0.5, 1e-9);
  });
});

// --- G7 por regla (R3 y R3b) ---------------------------------------------------------------------------------------------

describe('tanda 6 · R3: G7 por regla, no por tipo', () => {
  const from = new Date('2026-09-01T00:00:00Z');
  const names = new Map([
    ['a1', 'Clínica'],
    ['a2', 'Fontanería'],
    ['a3', 'Abogados']
  ]);
  const at = (d: number) => new Date(`2026-11-${String(d).padStart(2, '0')}T08:00:00Z`);
  const f = (kind: FindingFact['kind'], accountId: string, cls: FindingFact['cls'], d: number, rule?: string, known = false): FindingFact => ({ kind, accountId, cls, startedAt: at(d), hours: 2, resolvedAlone: false, rule, known });
  const tally = (facts: FindingFact[], marks: MarkFact[] = []) => tallyUsefulness(facts, marks, { from, decidedAt: {}, names, t: DEFAULT_THRESHOLDS });

  it('la regla sale de la clave de causa (y la parada, de la rama de la evidencia)', () => {
    expect(ruleOf('campana_parada_desbocada', 'parada:a:1', { branch: 'horas' })).toBe('parada_horas');
    expect(ruleOf('campana_parada_desbocada', 'parada:a:1', { branch: 'dia' })).toBe('parada_dia');
    expect(ruleOf('campana_parada_desbocada', 'desbocada:a:1')).toBe('desbocada');
    expect(ruleOf('campana_parada_desbocada', 'desbocadadia:a:b')).toBe('desbocada_dia');
    expect(ruleOf('campana_parada_desbocada', 'desbocadames:a:b')).toBe('desbocada_mes');
    expect(ruleOf('ritmo_gasto', 'ritmo:a:2026-11')).toBe('ritmo');
    expect(ruleOf('ritmo_gasto', 'agotado:a:b')).toBe('agotado');
    expect(ruleOf('medicion_rota', 'medicion:a:customers/1/conversionActions/2')).toBe('racha');
    expect(ruleOf('medicion_rota', 'medicion:a:etiqueta:https://x.es')).toBe('etiqueta');
    expect(ruleOf('medicion_rota', 'medicion:a:customers/1/conversionActions/2:inflada')).toBe('inflada');
    expect(ruleOf('lead_no_llega', 'entrega:a:google')).toBe('conciliacion');
    expect(ruleOf('llamadas', 'llamadas_perdidas:a')).toBe('llamadas_perdidas');
    expect(ruleOf('lanzamiento', 'lanzamiento:a:1:arranque')).toBe('arranque');
    expect(ruleOf('rechazo_con_gasto', 'rechazo:a:1')).toBe('rechazo_con_gasto');
  });

  it('el ruido viene de «desbocada» (7 de 8): se propone su umbral, no la caída de la parada', () => {
    const facts = [f('campana_parada_desbocada', 'a1', 'ruido', 1, 'desbocada'), f('campana_parada_desbocada', 'a1', 'ruido', 2, 'desbocada'), f('campana_parada_desbocada', 'a2', 'ruido', 3, 'desbocada'), f('campana_parada_desbocada', 'a3', 'ruido', 4, 'desbocada'), f('campana_parada_desbocada', 'a3', 'ruido', 5, 'parada_dia'), f('campana_parada_desbocada', 'a2', 'ruido', 6, 'desbocada'), f('campana_parada_desbocada', 'a2', 'ruido', 7, 'desbocada'), f('campana_parada_desbocada', 'a1', 'ruido', 8, 'desbocada')];
    const r = tally(facts).campana_parada_desbocada;
    expect(r.verdict).toBe('ruidosa');
    expect(r.noiseByRule[0]).toMatchObject({ rule: 'desbocada', noise: 7 });
    expect(r.proposal).toMatchObject({ key: 'desbocadaFactorTipico', from: 1.5, to: 2, rule: 'desbocada' });
  });

  it('ruido repartido entre reglas (menos del 80 % de una): sin propuesta y dice de dónde viene', () => {
    // 4 de «desbocada» y 2 de «parada (caída del día)», 2 de cada cuenta: 4 de 6 = 67 %.
    const facts = [f('campana_parada_desbocada', 'a1', 'ruido', 1, 'desbocada'), f('campana_parada_desbocada', 'a2', 'ruido', 2, 'desbocada'), f('campana_parada_desbocada', 'a2', 'ruido', 3, 'desbocada'), f('campana_parada_desbocada', 'a3', 'ruido', 6, 'desbocada'), f('campana_parada_desbocada', 'a3', 'ruido', 4, 'parada_dia'), f('campana_parada_desbocada', 'a1', 'ruido', 5, 'parada_dia')];
    const r = tally(facts).campana_parada_desbocada;
    expect(r.verdict).toBe('ruidosa');
    expect(r.proposal).toBeNull();
    expect(r.noProposal).toMatch(/varias reglas de este aviso \(gasto desbocado de hoy 4, parada \(caída del día\) 2\)/);
  });

  it('el ruido en una sola cuenta: sin propuesta; las marcas de la calibración no dicen la regla y cuentan en contra', () => {
    const one = tally([1, 2, 3, 4, 5].map((d) => f('ritmo_gasto', 'a1', 'ruido', d, 'ritmo'))).ritmo_gasto;
    expect(MIN_NOISE_ACCOUNTS).toBe(2);
    expect(one.proposal).toBeNull();
    expect(one.noProposal).toMatch(/una sola cuenta \(«Clínica»\)/);
    // 4 de ritmo (a1, a2) + 2 marcas «falsa» (sin regla) = 4 de 6 = 67 % < 80 %: sin propuesta.
    const marks: MarkFact[] = [{ kind: 'ritmo_gasto', accountId: 'a3', mark: 'falsa', at: at(10) }, { kind: 'ritmo_gasto', accountId: 'a3', mark: 'falsa', at: at(11) }];
    const withMarks = tally([1, 2].map((d) => f('ritmo_gasto', 'a1', 'ruido', d, 'ritmo')).concat([3, 4].map((d) => f('ritmo_gasto', 'a2', 'ruido', d, 'ritmo'))), marks).ritmo_gasto;
    expect(withMarks.noiseByRule.find((r) => r.rule === 'desconocida')?.noise).toBe(2);
    expect(withMarks.proposal).toBeNull();
  });

  it('objetivo del 40 % en los cinco críticos: 2 útiles de 5 ya cumple; en el resto, no', () => {
    expect(usefulTarget('medicion_rota')).toBe(0.4);
    expect(usefulTarget('rechazo_con_gasto')).toBe(0.4);
    expect(usefulTarget('ritmo_gasto')).toBe(0.6);
    const c = { util: 2, ruido: 3, criterio: 0, aplazado: 0, sinRespuesta: 0, resueltoSolo: 0, marcasReal: 0, marcasFalsa: 0 };
    expect(usefulVerdict(c, 0.4).verdict).toBe('util');
    expect(usefulVerdict(c, 0.6).verdict).toBe('dudosa');
    // 1 de 11 (9 %, techo 38 %): con el 40 % ya es ruidosa; con 1 de 6 (techo 56 %), solo dudosa.
    expect(usefulVerdict({ ...c, util: 1, ruido: 10 }, 0.4).verdict).toBe('ruidosa');
    expect(usefulVerdict({ ...c, util: 1, ruido: 5 }, 0.4).verdict).toBe('dudosa');
  });

  it('α ÷ 3 y la propuesta en días de silencio (el valor va en «Detalles técnicos»)', () => {
    const p = proposeThreshold('racha', DEFAULT_THRESHOLDS).proposal!;
    expect(p).toMatchObject({ key: 'medicionAlfa', from: 0.001, to: 0.000333 });
    close(silenceDays(0.001), 6.9078, 1e-4);
    expect(p.text).toBe('Propuesta: esperar más días de silencio antes de avisar. En una cuenta de 1 conversión al día, avisaría tras unos 8 días sin conversiones en vez de 6,9 (cálculo sencillo; con la variación real de cada cuenta, algo más).');
    expect(p.text).not.toMatch(/α|0,00/);
    expect(p.detail).toMatch(/de 0,001 a 0,000333\.$/);
    expect(proposeThreshold('llamadas_cero', DEFAULT_THRESHOLDS).proposal).toMatchObject({ key: 'llamadasAlfa', to: 0.00167 });
    expect(proposeThreshold('etiqueta', DEFAULT_THRESHOLDS)).toMatchObject({ proposal: null, reason: expect.stringMatching(/a mano/) });
  });
});

describe('tanda 6 · R3b: «Ya lo sabía» no es ruido', () => {
  const from = new Date('2026-09-01T00:00:00Z');
  const names = new Map([['a1', 'Clínica']]);
  const f = (cls: FindingFact['cls'], d: number, known = false): FindingFact => ({ kind: 'cambio_ajeno', accountId: 'a1', cls, startedAt: new Date(`2026-11-0${d}T08:00:00Z`), hours: 1, resolvedAlone: false, known });

  it('si pasa de la mitad de las respuestas: «llega cuando ya se sabe», sin propuesta', () => {
    const r = tallyUsefulness([f('criterio', 1, true), f('criterio', 2, true), f('criterio', 3, true), f('util', 4)], [], { from, decidedAt: {}, names, t: DEFAULT_THRESHOLDS }).cambio_ajeno;
    expect(r).toMatchObject({ criterio: 3, yaLoSabia: 3, ruido: 0, decided: 1, proposal: null });
    expect(r.knownHint).toMatch(/Llega cuando ya se sabe \(3 de 4 respuestas son «Ya lo sabía»\)/);
  });
  it('más de la mitad sin respuesta: se dice (cansancio)', () => {
    const r = tallyUsefulness([1, 2, 3, 4].map((d) => f('sin_respuesta', d)).concat([f('util', 5)]), [], { from, decidedAt: {}, names, t: DEFAULT_THRESHOLDS }).cambio_ajeno;
    expect(r.silenceHint).toMatch(/4 de 5/);
  });
});
