// Módulo Google Ads · lote 5A «Cuota y profesor de subasta» (29 nov 2026; docs/ads/REVISION-FABLE-29NOV.md D5, G1 y D12).
//  - Puro: la agregación de la cuota con valores a mano (casos de D5: ponderada por elegibles frente a las dos fórmulas de
//    antes, «menos del 10 %», cobertura del 80 %), frases para Eury, la cota del presupuesto (D12) y el árbol del profesor
//    de subasta (G1: presupuesto, por diseño, lead caro, competencia, calidad, mercado, sin datos).
//  - Planificación pura: CUO-02 con la cuota bien agregada, objetivo «no se sabe», sin escenarios con el histórico (D12) y
//    cambios reales de presupuesto como evidencia.
//  - Simulador: la foto de la ventana cuadra con la agregación de los días; la consulta nueva está en la sonda.
//  - Base de datos (cuenta de prueba propia que se borra al terminar): la foto diaria dentro de las métricas, una vez al día,
//    la ficha con la visibilidad y la tabla de campañas, y «objetivo no sabido» en la foto de las reglas.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsApiUsage, adsCampaignShare, adsCampaigns, tenants } from '@/lib/db/schema';
import {
  bestShare,
  budgetHeadroom,
  budgetLostPhrase,
  combineShares,
  formatShare,
  fractionPhrase,
  shareBar,
  shareReading,
  shareSentence,
  usableShare,
  windowShare,
  type ShareReadingInput,
  type ShareSnapshot,
  type ShareWindow,
  type WeekShare
} from '@/lib/ads/share';
import { campaignShare30, runPlan, type PlanInput } from '@/lib/ads/plan-rules';
import { mergeCampaignExtras, parseCampaignDaily, parseCampaignShareWindow, Q, type CampaignInfo } from '@/lib/ads/queries';
import { kindForQuery, KIND_CLASS } from '@/lib/ads/quota';
import { probeEntries } from '@/lib/ads/compat';
import { simQuery } from '@/lib/ads/sim';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/thresholds';
import { addDays, pacificDay, zonedParts } from '@/lib/ads/rules';
import { readByKind } from '@/lib/ads/quota';

const TODAY = '2026-11-29';
const close = (a: number | null | undefined, b: number, eps = 1e-6) => {
  expect(a).not.toBeNull();
  expect(Math.abs((a as number) - b)).toBeLessThan(eps);
};

// --- D5: agregación con valores a mano ---------------------------------------------------------------------------------

describe('ads 5A · D5: la cuota se agrega por impresiones elegibles (valores a mano)', () => {
  // Día bueno: 900 impresiones con cuota 90 % (1.000 elegibles), pierde 5 % por presupuesto.
  // Día malo: 100 impresiones con cuota 20 % (500 elegibles), pierde 70 % por presupuesto.
  const A = { day: '2026-11-01', impressions: 900, is: 0.9, budgetLost: 0.05, rankLost: 0.05 };
  const B = { day: '2026-11-02', impressions: 100, is: 0.2, budgetLost: 0.7, rankLost: 0.1 };

  it('ponderada por elegibles: 26,7 % perdido por presupuesto (las dos fórmulas de antes daban 11,5 % y 37,5 %)', () => {
    const w = windowShare([A, B], '2026-11-01', '2026-11-02')!;
    close(w.is, 1000 / 1500);
    close(w.budgetLost, 400 / 1500); // (0,05 × 1.000 + 0,7 × 500) ÷ 1.500
    close(w.rankLost, 100 / 1500);
    close(w.eligible, 1500);
    expect(w).toMatchObject({ impressions: 1000, source: 'dias', coverage: 1 });
    // Las de antes, para que quede escrito por qué estaban mal.
    const byImpressions = (A.budgetLost * A.impressions + B.budgetLost * B.impressions) / (A.impressions + B.impressions);
    const simpleMean = (A.budgetLost + B.budgetLost) / 2;
    close(byImpressions, 0.115);
    close(simpleMean, 0.375);
    expect(w.budgetLost!).toBeGreaterThan(byImpressions);
  });

  it('«menos del 10 %» (0,0999) no entra en la cifra, pero sí en la cobertura con sus elegibles mínimas (tanda 6, R5)', () => {
    // 5 impresiones al «menos del 10 %» = al menos 50,05 elegibles: cobertura 1.500 ÷ 1.550,05 = 96,8 %; la cifra no cambia.
    const C = { day: '2026-11-03', impressions: 5, is: 0.0999, budgetLost: 0.6, rankLost: 0.3 };
    const w = windowShare([A, B, C], '2026-11-01', '2026-11-03')!;
    close(w.budgetLost, 400 / 1500);
    close(w.coverage, 1500 / (1500 + 5 / 0.0999));
    // Con 50 impresiones (500,5 elegibles) la cobertura en elegibles es el 75 %: sin cifra. Por impresiones habría sido el
    // 95 % (1.000 ÷ 1.050) y habría dado una cifra inflada.
    expect(windowShare([A, B, { ...C, impressions: 50 }], '2026-11-01', '2026-11-03')).toBeNull();
    expect(usableShare(0.0999)).toBeNull();
    expect(usableShare(0.1)).toBeNull();
    expect(usableShare(0.5)).toBe(0.5);
    expect(usableShare(1.2)).toBeNull();
    expect(usableShare(null)).toBeNull();
  });

  it('sin cuota en más del 20 % de las impresiones: sin cifra (null), nunca cero', () => {
    expect(windowShare([{ day: '2026-11-01', impressions: 100, is: 0.5, budgetLost: 0.1 }, { day: '2026-11-02', impressions: 900, is: null, budgetLost: null }], '2026-11-01', '2026-11-02')).toBeNull();
    expect(windowShare([], '2026-11-01', '2026-11-02')).toBeNull();
    // Fuera de la ventana no cuenta.
    expect(windowShare([A], '2026-11-05', '2026-11-06')).toBeNull();
  });

  it('la foto de Google manda si sus extremos son exactos; si no, se agregan los días', () => {
    const snap: ShareSnapshot = { campaignNativeId: '1', snapshotDay: TODAY, windowDays: 30, from: addDays(TODAY, -30), to: addDays(TODAY, -1), impressions: 1000, clicks: 50, is: 0.62, budgetLost: 0.25, rankLost: 0.13, top: 0.5, absTop: 0.2, exact: 0.7, clickShare: 0.55 };
    const days = [{ day: addDays(TODAY, -2), impressions: 100, is: 0.5, budgetLost: 0.1, rankLost: 0.4 }];
    expect(bestShare(snap, days, addDays(TODAY, -30), addDays(TODAY, -1))).toMatchObject({ source: 'google', is: 0.62, budgetLost: 0.25 });
    expect(bestShare({ ...snap, to: addDays(TODAY, -6) }, days, addDays(TODAY, -30), addDays(TODAY, -1))).toMatchObject({ source: 'dias', is: 0.5 });
    expect(bestShare(null, [], addDays(TODAY, -30), addDays(TODAY, -1))).toBeNull();
    // Una foto sin cuota no tapa los días.
    expect(bestShare({ ...snap, is: null }, days, addDays(TODAY, -30), addDays(TODAY, -1))).toMatchObject({ source: 'dias', is: 0.5 });
  });

  it('la cuenta: cada campaña pesa por sus elegibles', () => {
    const w = (is: number, bl: number, imp: number): ShareWindow => ({ is, budgetLost: bl, rankLost: 1 - is - bl, top: null, impressions: imp, eligible: imp / is, source: 'google', from: '', to: '' });
    const all = combineShares([w(0.8, 0.1, 800), w(0.2, 0.5, 200)])!; // 1.000 y 1.000 elegibles
    close(all.is, 0.5);
    close(all.budgetLost, 0.3);
    expect(all.campaigns).toBe(2);
    expect(combineShares([{ ...w(0.5, 0.1, 100), eligible: null }])).toBeNull();
  });
});

describe('ads 5A · textos para Eury (U10 y G1)', () => {
  it('cuotas en palabras y fracciones «1 de cada N»', () => {
    expect(formatShare(0.0999)).toBe('menos del 10 %');
    expect(formatShare(0.9001)).toBe('más del 90 %');
    expect(formatShare(null)).toBe('Google no la da para esta campaña');
    expect(formatShare(0.62)).toBe('62 %');
    expect([0.34, 0.5, 0.25, 0.2, 0.7, 0.04, 0.97].map(fractionPhrase)).toEqual(['1 de cada 3', '1 de cada 2', '1 de cada 4', '1 de cada 5', '7 de cada 10', 'menos de 1 de cada 10', 'casi todas']);
    expect(budgetLostPhrase(0.34)).toBe('deja de salir en 1 de cada 3 búsquedas porque se le acaba el presupuesto del día');
  });
  it('la frase de G1 y la barra de tres tramos (suma 100)', () => {
    const w: ShareWindow = { is: 0.62, budgetLost: 0.25, rankLost: 0.13, top: null, impressions: 1000, eligible: 1613, source: 'google', from: '', to: '' };
    expect(shareSentence(w)).toBe('De cada 100 búsquedas en las que podías salir, saliste en 62. Perdiste 25 porque se acabó el presupuesto del día y 13 porque al anuncio le faltó fuerza (puja o calidad).');
    expect(shareBar(w)).toEqual({ shown: 62, budget: 25, rank: 13, approx: false });
    expect(shareSentence({ ...w, is: 0.0999 })).toMatch(/menos de 10/);
    expect(shareBar({ ...w, is: 0.0999, budgetLost: 0.6 })).toMatchObject({ approx: true });
    expect(shareSentence(null)).toMatch(/Google no da la cuota/);
    expect(shareSentence({ ...w, is: 0.5, budgetLost: 0.2, rankLost: 0.3 }, 'cuenta')).toMatch(/^De cada 100 búsquedas en las que la búsqueda de esta cuenta podía salir, salió en 50\. Perdió 20/);
  });
});

// --- D12: la cota del presupuesto ------------------------------------------------------------------------------------------

describe('ads 5A · D12 y tanda 6 (R1): lo esperable con más presupuesto y el techo teórico', () => {
  it('pierde 30 % saliendo en el 50 %: lo esperable +43 % (X ÷ (1 − X)); el techo, +60 % (X ÷ S)', () => {
    const w: ShareWindow = { is: 0.5, budgetLost: 0.3, rankLost: 0.2, top: null, impressions: 5000, eligible: 10000, source: 'google', from: '', to: '' };
    const h = budgetHeadroom(w, { cost: 1000, conversions: 20 })!;
    close(h.impressionsUp, 0.3 / 0.7);
    close(h.ceilingImpressionsUp, 0.6);
    expect(h).toMatchObject({ extraCost: 428.57, extraLeads: 8.6, budgetLost: 0.3 });
    // Sin pérdida de ranking las dos coinciden: 0,3 ÷ 0,7.
    const noRank = budgetHeadroom({ ...w, is: 0.7, rankLost: 0 }, { cost: 700, conversions: 7 })!;
    close(noRank.impressionsUp, 0.3 / 0.7);
    close(noRank.ceilingImpressionsUp, 0.3 / 0.7);
    // El ejemplo de Fable: S = 20 %, X = 30 %, ranking 50 % → +43 % esperable y +150 % de techo.
    const fable = budgetHeadroom({ ...w, is: 0.2, budgetLost: 0.3, rankLost: 0.5 }, { cost: 1000, conversions: 10 })!;
    expect(Math.round(fable.impressionsUp * 100)).toBe(43);
    expect(Math.round(fable.ceilingImpressionsUp * 100)).toBe(150);
    expect(budgetHeadroom({ ...w, is: 0.0999 }, { cost: 1, conversions: 1 })).toBeNull();
    expect(budgetHeadroom({ ...w, budgetLost: 0 }, { cost: 1, conversions: 1 })).toBeNull();
    expect(budgetHeadroom(null, { cost: 1, conversions: 1 })).toBeNull();
  });
});

// --- G1: el profesor de subasta ----------------------------------------------------------------------------------------------

/** 8 semanas: las 6 primeras como `base`, las 2 últimas como `recent`. */
function weeks(base: Partial<WeekShare>, recent: Partial<WeekShare> = base): WeekShare[] {
  const w = (p: Partial<WeekShare>, i: number): WeekShare => ({ from: `w${i}`, to: `w${i}`, impressions: 1000, clicks: 100, cost: 100, is: 0.6, budgetLost: 0.05, rankLost: 0.35, top: 0.6, ...p });
  return [0, 1, 2, 3, 4, 5].map((i) => w(base, i)).concat([6, 7].map((i) => w(recent, i)));
}
function reading(x: Partial<ShareReadingInput> = {}) {
  const window: ShareWindow = { is: 0.5, budgetLost: 0.3, rankLost: 0.2, top: 0.6, impressions: 5000, eligible: 10000, source: 'google', from: '', to: '' };
  return shareReading({ name: 'Búsqueda', window, weeks: weeks({}), month: { cost: 1500, clicks: 600, conversions: 30 }, hasTarget: true, maximize: false, cplMax: 60, budgetDaily: 50, currency: 'EUR', ...x });
}

describe('ads 5A · G1: el árbol del profesor de subasta', () => {
  it('presupuesto con el CPL dentro del máximo: argumento, cuánto costaría y confianza alta', () => {
    const r = reading();
    expect(r.key).toBe('presupuesto');
    expect(r.explanation).toMatch(/deja de salir en 1 de cada 3 búsquedas/);
    expect(r.action?.what).toMatch(/subir el presupuesto diario de 50/);
    // Tanda 6 (R1): 1.500 € × 0,3 ÷ 0,7 = 643 €; leads 30 × 0,4286 = 12,9; el techo (+60 %) aparte.
    expect(r.action?.cost).toMatch(/unos 643/);
    expect(r.action?.cost).toMatch(/entre 0 y 12,9 leads/);
    expect(r.action?.cost).toMatch(/Como mucho, si además mejorara el ranking: \+60 %/);
    // Con objetivo de CPA, la palanca sin coste (Fable §2).
    expect(r.action?.what).toMatch(/Alternativa sin coste: bajar el objetivo de CPA un 10 %/);
    expect(r.action?.confidence).toBe('alta');
    expect(r.headroom?.extraLeads).toBe(12.9);
  });
  it('objetivo que no se sabe: lo dice; con pocos leads o la cifra calculada, menos confianza', () => {
    expect(reading({ hasTarget: null }).explanation).toMatch(/No sabemos si la campaña tiene objetivo/);
    expect(reading({ month: { cost: 400, clicks: 100, conversions: 8 } }).action?.confidence).toBe('media');
    expect(reading({ window: { is: 0.5, budgetLost: 0.3, rankLost: 0.2, top: null, impressions: 5000, eligible: 10000, source: 'dias', from: '', to: '', coverage: 0.85 } }).action?.confidence).toBe('baja');
  });
  it('lead ya caro o sin leads: no subir; sin objetivo con maximizar conversiones: por diseño', () => {
    expect(reading({ cplMax: 40 })).toMatchObject({ key: 'presupuesto_caro', action: { what: expect.stringMatching(/^No subir/) } });
    expect(reading({ month: { cost: 900, clicks: 300, conversions: 0 } }).key).toBe('presupuesto_caro');
    const d = reading({ hasTarget: false, maximize: true });
    expect(d.key).toBe('presupuesto_diseno');
    expect(d.explanation).toMatch(/es el diseño/);
    expect(d.action?.what).toMatch(/Solo si el cliente quiere más leads/);
  });
  it('competencia: ranking que sube, CPC que sube y menos veces arriba', () => {
    const r = reading({ window: { is: 0.5, budgetLost: 0.02, rankLost: 0.48, top: 0.45, impressions: 5000, eligible: 10000, source: 'google', from: '', to: '' }, weeks: weeks({ rankLost: 0.3, top: 0.6, cost: 100 }, { rankLost: 0.45, top: 0.45, cost: 130 }) });
    expect(r.key).toBe('competencia');
    expect(r.action?.what).toMatch(/compensa pagar más por clic/);
    // Sin historial de cambios, pide comprobarlo antes (Fable §2).
    expect(r.action?.what).toMatch(/^Comprueba antes que no se cambió el objetivo ni las pujas/);
    expect(r.trend).toMatch(/pierde por ranking 15 búsquedas más de cada 100/);
  });
  it('calidad: ranking que sube y nivel de calidad que baja', () => {
    const r = reading({ window: { is: 0.5, budgetLost: 0.02, rankLost: 0.48, top: 0.6, impressions: 5000, eligible: 10000, source: 'google', from: '', to: '' }, weeks: weeks({ rankLost: 0.3 }, { rankLost: 0.45 }), qualityNow: 5, qualityBefore: 6.5 });
    expect(r.key).toBe('calidad');
    expect(r.action?.what).toMatch(/anuncios y la página/);
  });
  it('mercado: menos impresiones con la cuota estable', () => {
    const r = reading({ window: { is: 0.6, budgetLost: 0.02, rankLost: 0.38, top: 0.6, impressions: 5000, eligible: 8000, source: 'google', from: '', to: '' }, weeks: weeks({ impressions: 1000 }, { impressions: 600 }) });
    expect(r.key).toBe('mercado');
    expect(r.action?.cost).toBe('Ninguno.');
  });
  it('ranking normal con objetivo, estable y sin datos', () => {
    expect(reading({ window: { is: 0.5, budgetLost: 0.02, rankLost: 0.48, top: 0.6, impressions: 5000, eligible: 10000, source: 'google', from: '', to: '' }, weeks: weeks({ rankLost: 0.48 }) }).key).toBe('ranking_normal');
    expect(reading({ window: { is: 0.9, budgetLost: 0.02, rankLost: 0.08, top: 0.6, impressions: 5000, eligible: 5555, source: 'google', from: '', to: '' }, weeks: weeks({ is: 0.9, rankLost: 0.08 }) })).toMatchObject({ key: 'estable', action: null });
    expect(reading({ window: null })).toMatchObject({ key: 'sin_datos', action: null, bar: null });
  });
});

// --- Planificación pura ----------------------------------------------------------------------------------------------------

function planInput(x: Partial<PlanInput> = {}, dayRow?: (i: number, campaign: string) => Partial<PlanInput['daily'][number]>): PlanInput {
  const daily: PlanInput['daily'] = [];
  for (let i = 1; i <= 200; i++) {
    const day = addDays(TODAY, -i);
    daily.push({ campaignNativeId: '1', day, cost: 40, impressions: 800, clicks: 20, conversions: 1, is: 0.5, budgetLost: 0.02, rankLost: 0.2, ...(dayRow?.(i, '1') ?? {}) });
    daily.push({ campaignNativeId: '2', day, cost: 20, impressions: 500, clicks: 10, conversions: 0.5, is: 0.5, budgetLost: 0.02, rankLost: 0.2, ...(dayRow?.(i, '2') ?? {}) });
  }
  return {
    accountId: 'a',
    name: 'Prueba',
    currency: 'EUR',
    today: TODAY,
    now: new Date(`${TODAY}T10:00:00Z`),
    t: DEFAULT_THRESHOLDS,
    lowVolumeOn: new Set(),
    cpl: { value: 45, source: 'acordado', note: 'objetivo acordado' },
    goal: null,
    capacityPerWeek: 20,
    capacitySource: 'acuerdo de objetivos',
    ficha: null,
    campaigns: [
      { nativeId: '1', name: 'Búsqueda · Urgencias', status: 'ENABLED', channelType: 'SEARCH', biddingStrategyType: 'MAXIMIZE_CONVERSIONS', biddingStrategyNativeId: null, targetCpa: 40, brand: false },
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
    sector: { key: null, cell: null, peers: 0, own: null },
    memory: new Map(),
    ...x
  };
}

describe('ads 5A · planificación con la cuota bien agregada', () => {
  // Campaña 1: días alternos «buenos» (950 impresiones al 95 %, pierde 2 %) y «malos» (50 al 15 %, pierde 80 %).
  // Por elegibles pierde el 21,5 % (1 de cada 5); por impresiones conseguidas habría salido el 5,9 % y no se habría visto.
  const alt = (i: number, c: string) => (c === '1' ? (i % 2 ? { impressions: 950, is: 0.95, budgetLost: 0.02, rankLost: 0.03 } : { impressions: 50, is: 0.15, budgetLost: 0.8, rankLost: 0.05 }) : {});

  it('CUO-02 sale con la pérdida bien calculada (antes se quedaba por debajo del 10 %) y en palabras de Eury', () => {
    const a = planInput({}, alt);
    const w = campaignShare30(a, a.campaigns[0])!;
    expect(w.budgetLost!).toBeGreaterThan(0.2);
    expect(w.budgetLost!).toBeLessThan(0.23);
    const it = runPlan(a).items.find((i) => i.capability === 'CUO-02' && i.entityKey === '1')!;
    expect(it.title).toBe('«Búsqueda · Urgencias» deja de salir en 1 de cada 5 búsquedas porque se le acaba el presupuesto del día');
    expect(it.lines.join(' ')).toMatch(/unos .* más al mes .* entre 0 y/);
  });

  it('objetivo que no se sabe: no afirma «por diseño»', () => {
    const a = planInput({ campaigns: [{ nativeId: '1', name: 'Búsqueda · Urgencias', status: 'ENABLED', channelType: 'SEARCH', biddingStrategyType: 'MAXIMIZE_CONVERSIONS', biddingStrategyNativeId: null, targetCpa: null, brand: false, targetsUnknown: true }] }, alt);
    const it = runPlan(a).items.find((i) => i.capability === 'CUO-02' && i.entityKey === '1')!;
    expect(it.lines[0]).toMatch(/No se ha podido leer si la campaña tiene objetivo/);
    const known = planInput({ campaigns: [{ ...a.campaigns[0], targetsUnknown: false }] }, alt);
    expect(runPlan(known).items.find((i) => i.capability === 'CUO-02' && i.entityKey === '1')!.lines[0]).toMatch(/es el diseño/);
  });

  it('la foto de Google de 30 días manda sobre los días', () => {
    const from = addDays(TODAY, -32);
    const to = addDays(TODAY, -3);
    const snap: ShareSnapshot = { campaignNativeId: '1', snapshotDay: TODAY, windowDays: 30, from, to, impressions: 24000, clicks: 600, is: 0.5, budgetLost: 0.34, rankLost: 0.16, top: 0.5, absTop: 0.2, exact: 0.6, clickShare: 0.45 };
    const a = planInput({ campaigns: [{ ...planInput().campaigns[0], share30: snap }] });
    expect(campaignShare30(a, a.campaigns[0])).toMatchObject({ source: 'google', from, to, budgetLost: 0.34 });
    expect(runPlan(a).items.find((i) => i.capability === 'CUO-02' && i.entityKey === '1')!.title).toMatch(/1 de cada 3 búsquedas/);

    // La misma foto con los extremos antiguos no vale: mandan los días, que solo pierden 0,02 por presupuesto.
    const old: ShareSnapshot = { ...snap, from: addDays(TODAY, -30), to: addDays(TODAY, -1) };
    const b = planInput({ campaigns: [{ ...planInput().campaigns[0], share30: old }] });
    const byDays = campaignShare30(b, b.campaigns[0]);
    expect(byDays).toMatchObject({ source: 'dias' });
    expect(byDays!.budgetLost).toBeCloseTo(0.02, 5);
    expect(runPlan(b).items.find((i) => i.capability === 'CUO-02' && i.entityKey === '1')).toBeUndefined();
  });

  it('D12: con solo el histórico semanal, ni escenarios con cifra ni coste del lead de más; sí la cota y los cambios reales', () => {
    // Gasto semanal que varía (la curva del histórico se puede ajustar) y la cuenta pierde el 20 % por presupuesto.
    const wave = (i: number) => 1 + 0.5 * Math.sin(Math.floor(i / 7));
    const changes = [{ changeAt: new Date(`${addDays(TODAY, -40)}T10:00:00Z`), day: addDays(TODAY, -40), userEmail: 'g@kijutech.com', actorClass: 'agencia', resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: null, changedFields: ['amount_micros'], oldValue: { campaignBudget: { amountMicros: '40000000' } }, newValue: { campaignBudget: { amountMicros: '60000000' } } }];
    const a = planInput({ changes }, (i) => ({ cost: 40 * wave(i), conversions: Math.pow(wave(i), 0.7), budgetLost: 0.2, rankLost: 0.3 }));
    const { items, summary } = runPlan(a);
    expect(summary.scenarios).toEqual([]);
    expect(summary.marginalCpl).toBeNull();
    expect(summary.curveNote).toMatch(/simuladores de Google/);
    expect(summary.budgetBound?.text).toMatch(/^La búsqueda sin marca deja de salir en 1 de cada 5 búsquedas/);
    // Tanda 6 (R1): lo esperable 0,2 ÷ 0,8; el techo 0,2 ÷ 0,5.
    expect(summary.budgetBound?.impressionsUp).toBeCloseTo(0.25, 5);
    expect(summary.budgetBound?.ceilingImpressionsUp).toBeCloseTo(0.4, 5);
    expect(summary.budgetBound?.text).toMatch(/lo esperable es \+25 % de impresiones .*como mucho \+40 %/);
    expect(summary.budgetChanges?.[0]).toMatch(/se cambió un presupuesto de 40 EUR a 60 EUR al día \(\+50 %\): 14 días antes/);
    const plan02 = items.find((i) => i.capability === 'PLAN-02')!;
    expect(plan02).toMatchObject({ status: 'info', kind: 'argumento', title: 'Cuánto se podría crecer con más presupuesto (sin marca)' });
    expect(plan02.lines.join(' ')).toMatch(/entre 0 y .* leads más al mes/);
    expect(summary.quarterly).toMatch(/Sin escenario con cifra de leads/);
  });
});

// --- Consultas, cupo, sonda y simulador --------------------------------------------------------------------------------------

describe('ads 5A · consulta de la ventana, su clase de cupo y el simulador', () => {
  it('sin segments.date en el SELECT, solo Búsqueda, clase «diaria» tipo «cuota», y en la sonda', () => {
    const q = Q.campaignShareWindow('2026-10-30', '2026-11-28', 30);
    expect(q.gaql).not.toMatch(/SELECT[^]*segments\.date[^]*FROM/);
    expect(q.gaql).toMatch(/segments\.date BETWEEN '2026-10-30' AND '2026-11-28'/);
    expect(q.gaql).toMatch(/advertising_channel_type = 'SEARCH'/);
    expect(kindForQuery('campaign_share_window')).toBe('cuota');
    expect(KIND_CLASS.cuota).toBe('diaria');
    const probe = probeEntries('9990000001', new Date(`${TODAY}T11:00:00Z`)).find((e) => e.id === 'campaign_share_window');
    expect(probe).toMatchObject({ critical: false, family: 'Q' });
    expect(probeEntries('9990000001', new Date(`${TODAY}T11:00:00Z`)).find((e) => e.id === 'campaign_share_extra')).toMatchObject({ critical: false });
    expect(kindForQuery('campaign_share_extra')).toBe('cuota');
    expect(q.gaql).not.toMatch(/click_share/);
    expect(() => Q.campaignShareWindow('ayer', '2026-11-28', 7)).toThrow();
  });

  it('traducción: «sin dato» es null, nunca 0; acepta texto', () => {
    const rows = parseCampaignShareWindow([{ campaign: { id: '1' }, metrics: { impressions: '120', clicks: '9', searchImpressionShare: 0.0999, searchBudgetLostImpressionShare: '0.42', searchClickShare: 2 } }, { metrics: {} }]);
    expect(rows).toEqual([{ nativeId: '1', impressions: 120, clicks: 9, is: 0.0999, budgetLost: 0.42, rankLost: null, top: null, absTop: null, exact: null, clickShare: null }]);
  });

  it('el simulador: la foto de 30 días cuadra con la agregación por elegibles de los días', () => {
    const now = new Date(`${TODAY}T12:00:00Z`);
    const from = addDays(TODAY, -30);
    const to = addDays(TODAY, -1);
    const snap = parseCampaignShareWindow(simQuery('9990000003', Q.campaignShareWindow(from, to, 30), now));
    const days = parseCampaignDaily(simQuery('9990000003', Q.campaignDaily(from, to), now));
    expect(snap.map((s) => s.nativeId).sort()).toEqual(['3300001', '3300002']); // la nueva no sale: sin impresiones
    for (const s of snap) {
      const rows = days.filter((d) => d.nativeId === s.nativeId).map((d) => ({ day: d.day, impressions: d.impressions, is: d.ext.searchImpressionShare ?? null, budgetLost: d.ext.searchBudgetLostImpressionShare ?? null, rankLost: d.ext.searchRankLostImpressionShare ?? null }));
      const w = windowShare(rows, from, to)!;
      close(s.is, w.is!, 1e-9);
      close(s.budgetLost, w.budgetLost!, 1e-9);
    }
    // Abogados recortó el presupuesto hace 10 días: «Accidentes» (limitada) pierde más del 31 % de siempre.
    expect(snap.find((s) => s.nativeId === '3300002')!.budgetLost!).toBeGreaterThan(0.31);
  });

  it('objetivo de puja que no se sabe: solo si su consulta falló y no había un valor leído antes', () => {
    const c = { nativeId: '1', targetCpa: null, targetRoas: null, startDate: null, endDate: null } as unknown as CampaignInfo;
    const failed = { dates: new Map(), datesError: null, targets: null };
    expect(mergeCampaignExtras([c], failed)[0].targetsUnknown).toBe(true);
    expect(mergeCampaignExtras([c], failed, new Map([['1', { startDate: null, endDate: null, targetCpa: 30, targetRoas: null, targetsUnknown: false }]]))[0]).toMatchObject({ targetCpa: 30 });
    expect(mergeCampaignExtras([c], failed, new Map([['1', { startDate: null, endDate: null, targetCpa: 30, targetRoas: null, targetsUnknown: false }]]))[0].targetsUnknown).toBeUndefined();
    expect(mergeCampaignExtras([c], failed, new Map([['1', { startDate: null, endDate: null, targetCpa: null, targetRoas: null, targetsUnknown: true }]]))[0].targetsUnknown).toBe(true);
    expect(mergeCampaignExtras([c], { dates: new Map(), datesError: null, targets: new Map() })[0].targetsUnknown).toBeUndefined();
  });
});

// --- Base de datos (modo simulado) -----------------------------------------------------------------------------------------

describe('ads 5A · foto diaria, ficha y foto de las reglas (simulado, base de datos real)', () => {
  const SLUG = 'ads-test-5a-cuota';
  let tid = '';
  const cleanup = async () => {
    const [t] = await db.select().from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(tenants).where(eq(tenants.id, t.id));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads 5A cuota', slug: SLUG }).returning();
    tid = t.id;
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    await saveCredentials(tid, 'SIM', 'prueba');
    // Sin encender la descarga: el planificador de la app local no toma trabajos de esta cuenta.
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 3 }, 'prueba');
    const store = await import('@/lib/ads/store');
    await store.upsertAccount(tid, { customerId: '9990000003', name: 'SIM · Abogados Laboral', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: true });
  });
  afterAll(cleanup);

  it('la foto se hace dentro de las métricas una vez al día (2 operaciones de tipo «cuota»), y la ficha la enseña', async () => {
    const store = await import('@/lib/ads/store');
    const { syncStructure, syncMetrics } = await import('@/lib/ads/sync');
    const { visibilityView } = await import('@/lib/ads/share-views');
    const acc = (await store.listAccounts(tid))[0];
    const noon = new Date(`${zonedParts(new Date(), 'Europe/Madrid').date}T12:30:00Z`); // 13:30 de Madrid
    const day = zonedParts(noon, 'Europe/Madrid').date;
    await syncStructure(tid, acc.id, { now: noon });
    await syncMetrics(tid, acc.id, { now: noon });
    const rows = await db.select().from(adsCampaignShare).where(eq(adsCampaignShare.accountId, acc.id));
    expect(rows.filter((r) => r.windowDays === 30).map((r) => r.campaignNativeId).sort()).toEqual(['3300001', '3300002']);
    expect(rows.filter((r) => r.windowDays === 7)).toHaveLength(2);
    expect(rows.every((r) => r.snapshotDay === day)).toBe(true);
    // R2: la ventana es madura (sin los 2 últimos días cerrados); el día de la foto sigue siendo el real.
    for (const days of [7, 30]) {
      const win = rows.filter((r) => r.windowDays === days);
      expect(win.map((r) => [r.windowFrom, r.windowTo])).toEqual(win.map(() => [addDays(day, -(days + 2)), addDays(day, -3)]));
      // Duración exacta, con los dos extremos incluidos.
      expect(win.every((r) => addDays(r.windowFrom, days - 1) === r.windowTo)).toBe(true);
    }
    const usage = async () => readByKind((await db.select().from(adsApiUsage).where(and(eq(adsApiUsage.tenantId, tid), eq(adsApiUsage.day, pacificDay(noon)))))[0]?.byKind).diaria?.cuota ?? 0;
    expect(await usage()).toBe(4); // principal + las tres cuotas aparte, por ventana
    expect(rows.find((r) => r.windowDays === 30)?.clickShare).not.toBeNull();
    // Segunda pasada del mismo día: no repite.
    await syncMetrics(tid, acc.id, { now: new Date(noon.getTime() + 3_600_000) });
    expect(await usage()).toBe(4);
    expect((await store.getSyncState(tid, acc.id, 'metricas'))?.cursor).toMatchObject({ share: { day, ok: true, error: null } });

    const v = (await visibilityView(tid, acc.id, noon))!;
    expect(v.table.map((r) => r.name)).toEqual(expect.arrayContaining(['Búsqueda · Despidos', 'Búsqueda · Accidentes']));
    expect(v.table.find((r) => r.name === 'Búsqueda · Despidos')).toMatchObject({ status: 'ENABLED', channel: 'SEARCH' });
    expect(v.table.find((r) => r.name === 'Búsqueda · Despidos')!.cost30).toBeGreaterThan(0);
    const acc2 = v.campaigns.find((c) => c.name === 'Búsqueda · Accidentes')!;
    expect(acc2.share30?.source).toBe('google');
    expect(acc2.reading.sentence).toMatch(/^De cada 100 búsquedas en las que podías salir, saliste en \d+\. Perdiste \d+ porque se acabó el presupuesto/);
    expect(acc2.reading.key).toMatch(/^presupuesto/);
    expect(acc2.weeks).toHaveLength(8);
    expect(v.account?.sentence).toMatch(/la búsqueda de esta cuenta podía salir/);
    expect(v.snapshotDay).toBe(day);
    // Tanda 6: el historial de cambios se leyó (los cambios propios se saben) y las campañas van por prioridad.
    expect(v.changesKnown).toBe(true);
    expect(v.account?.searchTotal).toBe(v.campaigns.length);
    expect(v.campaigns.map((c) => c.reading.priority)).toEqual([...v.campaigns.map((c) => c.reading.priority)].sort((a, b) => a - b));
    // Tanda 6.2: la columna «Sale en» de la Cartera, con la misma cifra que la frase de la cuenta.
    const { portfolioShares } = await import('@/lib/ads/share-views');
    const ps = await portfolioShares(tid, [acc.id], noon);
    expect(ps[acc.id]).toMatchObject({ search: v.account!.searchTotal, withFigure: v.account!.campaigns });
    expect(ps[acc.id].is).toBeCloseTo(v.account!.is!, 9);
    expect(ps[acc.id].text).toMatch(/ %$/);
    expect(await portfolioShares(tid, [])).toEqual({});
  }, 120_000);

  it('latestShareSnapshots: con rango exacto elige la foto que coincide aunque haya otra más nueva, y respeta el tenant', async () => {
    const store = await import('@/lib/ads/store');
    const acc = (await store.listAccounts(tid))[0];
    // Fechas propias, lejos de las fotos que deja la descarga simulada.
    const exact = { from: '2020-01-01', to: '2020-01-30' };
    const oldDay = '2020-02-02';
    const newer = { from: '2020-01-08', to: '2020-02-06' };
    const newDay = '2020-02-09';
    const base = { tenantId: tid, accountId: acc.id, campaignNativeId: '3300001', windowDays: 30, clicks: 10 };
    const read = async (tenantId: string, range: { from: string; to: string }, days: 7 | 30 = 30) =>
      [...(await store.latestShareSnapshots(tenantId, acc.id, days, range)).values()];
    try {
      await db.insert(adsCampaignShare).values([
        { ...base, snapshotDay: oldDay, windowFrom: exact.from, windowTo: exact.to, impressions: 100, impressionShare: '0.2' },
        { ...base, snapshotDay: newDay, windowFrom: newer.from, windowTo: newer.to, impressions: 200, impressionShare: '0.4' }
      ]);

      // El filtro va antes del DISTINCT: si fuera después, la foto nueva taparía a la exacta y saldría vacío.
      const found = await read(tid, exact);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ from: exact.from, to: exact.to, snapshotDay: oldDay, is: 0.2 });

      const foundNewer = await read(tid, newer);
      expect(foundNewer).toHaveLength(1);
      expect(foundNewer[0]).toMatchObject({ from: newer.from, to: newer.to, snapshotDay: newDay, is: 0.4 });

      // Otro tenant no ve nada, aunque conozca el id de la cuenta.
      expect(await read(randomUUID(), exact)).toEqual([]);

      // Tienen que coincidir los dos extremos y la duración.
      expect(await read(tid, { from: addDays(exact.from, 1), to: exact.to })).toEqual([]);
      expect(await read(tid, { from: exact.from, to: addDays(exact.to, 1) })).toEqual([]);
      expect(await read(tid, exact, 7)).toEqual([]);
    } finally {
      // Solo las filas creadas aquí.
      await db.delete(adsCampaignShare).where(and(
        eq(adsCampaignShare.tenantId, tid),
        eq(adsCampaignShare.accountId, acc.id),
        inArray(adsCampaignShare.snapshotDay, [oldDay, newDay])
      ));
    }
  });

  it('objetivo no sabido: la foto de las reglas deja `hasTarget` sin definir (no «sin objetivo»)', async () => {
    const store = await import('@/lib/ads/store');
    const { loadAccountRaw } = await import('@/lib/ads/findings-store');
    const acc = (await store.listAccounts(tid))[0];
    const [c] = await db.select().from(adsCampaigns).where(and(eq(adsCampaigns.accountId, acc.id), eq(adsCampaigns.nativeId, '3300001')));
    await db.update(adsCampaigns).set({ attrs: { ...(c.attrs ?? {}), targetsUnknown: true }, targetCpa: null }).where(eq(adsCampaigns.id, c.id));
    const raw = await loadAccountRaw(acc.id, addDays(TODAY, -40), addDays(TODAY, -2), new Date(Date.now() - 86_400_000));
    expect(raw.campaigns.find((x) => x.nativeId === '3300001')!.hasTarget).toBeUndefined();
    expect(raw.campaigns.find((x) => x.nativeId === '3300002')!.hasTarget).toBe(false);
    // Tanda 6 (R5): la cuota llega cruda a la regla de presupuesto agotado (también «menos del 10 %»), nunca como 0 inventado.
    expect(raw.daily.every((d) => d.is === null || d.is === undefined || (d.is > 0 && d.is <= 1))).toBe(true);
  });
});
