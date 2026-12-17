// ADS-17-HORAS · franjas horarias a revisar por campaña (lib/ads/hour-opportunities.ts). Reglas puras, sin base de datos.
// Tras probar 120 franjas sobre el mismo periodo no se puede afirmar una probabilidad de azar ni el efecto de un ajuste:
// cada franja es un diagnóstico EXPLORATORIO «Revisar», sin porcentajes de puja, exclusiones, ahorros ni predicciones.
// Casos: positivos (tarde repetida, pocas conversiones, sin desglose por día, Smart Bidding como investigación), límites de
// evidencia (historial de cambios sin cobertura acreditada, estrategia desconocida), falsos positivos rechazados (cribado
// corregido, diferencia pequeña, un solo día, cambio de puja fuera de los 40 días) y la madrugada de PUJ-07 sin orden de
// recorte cuando faltan datos.
import { describe, expect, it } from 'vitest';
import { analyzeHours, hourOpportunities, poissonCdf, nightFlagged, nightGaps, NOT_CLAIMED, TESTED_BANDS } from '@/lib/ads/hour-opportunities';
import { runPlan, type CampaignIn, type ChangeIn, type PlanInput } from '@/lib/ads/plan-rules';
import type { SegmentRow } from '@/lib/ads/plan-queries';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/thresholds';
import { addDays } from '@/lib/ads/rules';

const TODAY = '2026-11-29';
const SYNCED = new Date('2026-11-28T10:00:00Z');
const DOWS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const ACTIVE = Array.from({ length: 16 }, (_, i) => i + 8); // 8-23 h

const camp = (x: Partial<CampaignIn> = {}): CampaignIn => ({ nativeId: '1', name: 'Búsqueda · Urgencias', status: 'ENABLED', channelType: 'SEARCH', biddingStrategyType: 'MANUAL_CPC', biddingStrategyNativeId: null, targetCpa: null, brand: false, ...x });

type Cell = { clicks: number; conv: number };
/** Segmentos de 90 días: por defecto 32 clics a 2 € y tasa del 5 % en cada día de la semana × hora de 8 a 23. */
function segments(cell: (dow: string, hour: number) => Cell | null, opts: { id?: string; dow?: boolean } = {}): SegmentRow[] {
  const out: SegmentRow[] = [];
  for (const dow of DOWS)
    for (let hour = 0; hour < 24; hour++) {
      const c = cell(dow, hour);
      if (!c) continue;
      out.push({ campaignNativeId: opts.id ?? '1', device: 'MOBILE', dayOfWeek: opts.dow === false ? null : dow, hour, clicks: c.clicks, cost: c.clicks * 2, conversions: c.conv });
    }
  return out;
}
const normal = (_d: string, h: number): Cell | null => (ACTIVE.includes(h) ? { clicks: 32, conv: 1.6 } : null);
/** Tarde mala (18-20 h) todos los días: 0 conversiones. */
const badEvening = (d: string, h: number): Cell | null => ([18, 19, 20].includes(h) ? { clicks: 32, conv: 0 } : normal(d, h));

const bidChange = (day: string): ChangeIn => ({ changeAt: new Date(`${day}T10:00:00Z`), day, userEmail: null, actorClass: 'agencia', resourceType: 'CAMPAIGN', campaignNativeId: '1', changedFields: ['bidding_strategy_type'], oldValue: null, newValue: null });
/** Historial de cambios largo con cobertura acreditada desde `from` (por defecto, toda la ventana). */
const coveredHistory = (changes: ChangeIn[] = [], from = addDays(TODAY, -106)): PlanInput['changeHistory'] => ({ readFrom: from, coveredFrom: from, changes });

function input(x: Partial<PlanInput> & { rows?: SegmentRow[]; dailyFor?: (i: number) => Partial<PlanInput['daily'][number]> | null } = {}): PlanInput {
  const { rows, dailyFor, ...rest } = x;
  const daily: PlanInput['daily'] = [];
  const covered = new Set<string>();
  for (let i = 1; i <= 200; i++) {
    const day = addDays(TODAY, -i);
    covered.add(day);
    const over = dailyFor ? dailyFor(i) : {};
    if (over === null) continue;
    daily.push({ campaignNativeId: '1', day, cost: 80, impressions: 800, clicks: 40, conversions: 2, is: 0.6, budgetLost: 0.02, rankLost: 0.2, ...over });
  }
  return {
    accountId: 'a',
    name: 'Prueba',
    currency: 'EUR',
    today: TODAY,
    now: new Date(`${TODAY}T10:00:00Z`),
    timeZone: 'Europe/Madrid',
    t: DEFAULT_THRESHOLDS,
    lowVolumeOn: new Set(),
    cpl: { value: 45, source: 'acordado', note: 'objetivo acordado' },
    goal: null,
    capacityPerWeek: 50,
    capacitySource: 'acuerdo de objetivos',
    ficha: { brands: [], competitors: [], zoneText: 'Madrid', phones: [], hours: 'L-V 9:00-18:00', sector: 'Fontanería', services: null, notOffered: [], local: true },
    campaigns: [camp()],
    daily,
    covered,
    history: [],
    changes: [],
    learning: [],
    measurement: { open: null, resolved: [], auditBad: false, ruleOutcome: 'ok' },
    leadQuality: { status: 'ok', note: null, at: `${TODAY}T08:00:00Z` },
    separationReasons: {},
    data: { segmentos: { ok: true, error: null, syncedAt: SYNCED, rows: rows ?? segments(badEvening) } },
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
    ...rest
  };
}
const skippedReason = (a: PlanInput) => analyzeHours(a)!.skipped.map((s) => s.reason).join(' | ');
const text = (i: { title: string; lines: string[]; todo: string[] }) => [i.title, ...i.lines, ...i.todo].join(' ');
/** Lo que un diagnóstico exploratorio nunca puede decir. */
function expectExploratory(i: ReturnType<typeof hourOpportunities>[number]) {
  expect(i.kind).not.toBe('propuesta');
  expect(i.risk).toBe('R0');
  expect(i.prediction).toBeNull();
  expect(i.exposure).toBeNull();
  const t = text(i);
  expect(t).not.toMatch(/[−+-]\s?\d+\s?%\s*(de|en)?\s*(puja|ajuste)|ajuste de puja del/i);
  expect(t).not.toMatch(/probabilidad de que sea azar|sobrecoste|ahorr/i);
  expect(t).not.toMatch(/excluirla|programación de anuncios:/i);
  expect(t).not.toMatch(/ya está maduro/i);
}

describe('ADS-17-HORAS · estadística', () => {
  it('Poisson: P(0 | 5) = e^−5 y P(≤ k) crece con k', () => {
    expect(poissonCdf(0, 5)).toBeCloseTo(Math.exp(-5), 6);
    expect(poissonCdf(3, 5)).toBeGreaterThan(poissonCdf(1, 5));
    expect(poissonCdf(0, 0)).toBe(1);
  });
  it('se prueban 120 franjas (anchos de 2 a 6 × 24 inicios)', () => {
    expect(TESTED_BANDS).toBe(120);
  });
  it('madrugada de PUJ-07: misma condición (≥ 2 CPL, ≥ 20 clics, 0 conversiones)', () => {
    expect(nightFlagged({ clicks: 25, cost: 100, conv: 0 }, 45)).toBe(true);
    expect(nightFlagged({ clicks: 25, cost: 100, conv: 1 }, 45)).toBe(false);
    expect(nightFlagged({ clicks: 25, cost: 100, conv: 0 }, null)).toBe(false);
  });
});

describe('ADS-17-HORAS · diagnóstico exploratorio «Revisar»', () => {
  it('tarde sin conversiones repetida toda la semana: «Revisar» sin puja, exclusión, ahorro ni predicción', () => {
    const an = analyzeHours(input())!;
    expect(an.blocked).toBeNull();
    expect(an.testedBands).toBe(120);
    expect(an.bands).toHaveLength(1);
    const b = an.bands[0];
    expect([b.startHour, b.endHour]).toEqual([18, 21]);
    expect(b.band.conv).toBe(0);
    expect(b.expectedConv).toBeCloseTo(33.6, 1);
    expect(b.repeat).toMatchObject({ checked: true, bad: 7, withData: 7 });
    expect(b.smartBidding).toBe(false);

    const [it1] = hourOpportunities(input());
    expect(it1).toMatchObject({ capability: 'PUJ-07', section: 'planificacion', kind: 'evidencia', status: 'mal', risk: 'R0', actionKey: 'revisar_franja_horaria', entityKey: '1:franja:18-21', campaignNativeIds: ['1'] });
    expectExploratory(it1);
    expect(it1.title).toMatch(/^Revisar «Búsqueda · Urgencias» de 18:00 a 21:00: .* sin conversiones/);
    const lines = it1.lines.join(' ');
    expect(lines).toMatch(/672 clics/);
    expect(lines).toMatch(/Europe\/Madrid/);
    expect(lines).toMatch(/Se repite en 7 de 7/);
    expect(lines).toMatch(/se probaron 120 franjas, así que no se afirma probabilidad de azar/);
    expect(lines).toMatch(/No se da por madura la conversión/);
    const todo = it1.todo.join(' ');
    expect(todo).toMatch(/Validar en otro periodo/);
    expect(todo).toMatch(/retardo de conversión/);
    expect(todo).toMatch(/calidad de los leads y los formularios/);
    expect(todo).toMatch(/seguimiento/);
    expect(todo).toMatch(/no aplicar desde aquí ajustes de puja, exclusiones ni recortes/);
    // Sin frases de 25 palabras o más (contenido de interfaz).
    for (const l of [...it1.lines, ...it1.todo]) for (const s of l.split(/(?<=[.:])\s+/)) expect(s.split(/\s+/).length).toBeLessThan(25);
  });

  it('guarda los límites de la evidencia y lo que no afirma; nunca un p-valor ni un ahorro', () => {
    const [it1] = hourOpportunities(input());
    const ev = it1.data.evidence as Record<string, unknown>;
    expect(it1.data.exploratory).toBe(true);
    expect(ev).toMatchObject({ testedBands: 120, smartBidding: false, changesCovered: false });
    expect(ev.notClaimed).toEqual([...NOT_CLAIMED]);
    expect((ev.limits as string[]).join(' ')).toMatch(/historial de cambios no acredita/);
    const band = it1.data.band as Record<string, unknown>;
    expect(band).not.toHaveProperty('pValue');
    expect(band).not.toHaveProperty('excessCost');
    expect(JSON.stringify(it1.data)).not.toMatch(/pValue|suggestedAdjust|excess/);
  });

  it('franja con pocas conversiones (no cero) también se ve, sin CPA comparado como ahorro', () => {
    const rows = segments((d, h) => ([14, 15, 16].includes(h) ? { clicks: 32, conv: 0.2 } : normal(d, h)));
    const [it1] = hourOpportunities(input({ rows }));
    expectExploratory(it1);
    expect(it1.title).toMatch(/Revisar .* 14:00 a 17:00: 4,2 conversiones en 672 clics/);
  });

  it('sin desglose por día de la semana: señala, lo dice como límite y baja la prioridad', () => {
    const rows = segments(badEvening, { dow: false });
    const [it1] = hourOpportunities(input({ rows, changeHistory: coveredHistory() }));
    expectExploratory(it1);
    expect(it1.lines.join(' ')).toMatch(/no se ha comprobado que se repita/);
    expect(it1.priority).toBe(2);
  });

  it('Search con Smart Bidding: se investiga (antes se descartaba) y nunca se propone ajuste manual', () => {
    for (const strategy of ['MAXIMIZE_CONVERSIONS', 'TARGET_CPA', 'TARGET_ROAS']) {
      const a = input({ campaigns: [camp({ biddingStrategyType: strategy })] });
      const an = analyzeHours(a)!;
      expect(an.skipped).toHaveLength(0);
      expect(an.bands).toHaveLength(1);
      expect(an.bands[0].smartBidding).toBe(true);
      const [it1] = hourOpportunities(a);
      expectExploratory(it1);
      expect(it1.lines.join(' ')).toMatch(new RegExp(`Puja automática \\(${strategy}\\): Google ya ajusta por hora`));
      expect(it1.lines.join(' ')).toMatch(/investigar, no para ajustar a mano/);
      expect((it1.data.evidence as { smartBidding: boolean }).smartBidding).toBe(true);
    }
  });

  it('estrategia de puja desconocida: se analiza, con el límite dicho', () => {
    const [it1] = hourOpportunities(input({ campaigns: [camp({ biddingStrategyType: null })] }));
    expectExploratory(it1);
    expect(it1.lines.join(' ')).toMatch(/No se sabe la estrategia de puja/);
  });

  it('historial de cambios con cobertura acreditada: sin ese límite y con prioridad normal', () => {
    const [it1] = hourOpportunities(input({ changeHistory: coveredHistory() }));
    expect(it1.lines.join(' ')).not.toMatch(/historial de cambios/);
    expect((it1.data.evidence as { changesCovered: boolean }).changesCovered).toBe(true);
    expect(it1.priority).toBe(3);
  });

  it('historial leído desde después del inicio de la ventana: no se acredita cobertura (señal exploratoria con límite)', () => {
    const late = addDays(TODAY, -40);
    const [it1] = hourOpportunities(input({ changeHistory: { readFrom: late, coveredFrom: late, changes: [] } }));
    expectExploratory(it1);
    expect(it1.lines.join(' ')).toMatch(/historial de cambios no acredita cubrir desde el 2026-08-30/);
    expect(it1.priority).toBe(2);
  });

  it('se integra en la revisión: quita el «sin diferencias» de PUJ-07 y no se bloquea como propuesta', () => {
    const items = runPlan(input()).items.filter((i) => i.capability === 'PUJ-07');
    const band = items.find((i) => i.entityKey === '1:franja:18-21');
    expect(band).toBeTruthy();
    expect(band!.kind).toBe('evidencia');
    expect(items.some((i) => i.status === 'bien')).toBe(false);
    const changed = input({ changes: [{ changeAt: new Date(`${addDays(TODAY, -2)}T10:00:00Z`), day: addDays(TODAY, -2), userEmail: null, actorClass: 'agencia', resourceType: 'CAMPAIGN_BUDGET', campaignNativeId: '1', changedFields: ['amount_micros'], oldValue: { amountMicros: 10_000_000 }, newValue: { amountMicros: 20_000_000 } }] });
    const still = runPlan(changed).items.find((i) => i.entityKey === '1:franja:18-21');
    // No es un cambio: «manos quietas» no lo bloquea, porque no hay nada que aplicar.
    expect(still?.kind).toBe('evidencia');
    expect(still?.blockedUntil).toBeNull();
  });
});

describe('ADS-17-HORAS · falsos positivos rechazados', () => {
  it('sin datos de segmentos no añade nada (PUJ-07 ya dice «sin comprobar»)', () => {
    expect(hourOpportunities(input({ data: {} }))).toEqual([]);
  });
  it('Máximo rendimiento: fuera, como estructural', () => {
    const a = input({ campaigns: [camp({ channelType: 'PERFORMANCE_MAX' })] });
    expect(skippedReason(a)).toMatch(/Máximo rendimiento/);
    expect(analyzeHours(a)!.skipped[0]).toMatchObject({ structural: true });
    expect(hourOpportunities(a)).toEqual([]);
  });
  it('medición rota, huecos de auditoría o caída dentro del periodo: sin comprobar', () => {
    for (const m of [
      { open: { startedAt: new Date(`${TODAY}T00:00:00Z`) }, resolved: [], auditBad: false, ruleOutcome: 'hallazgo' },
      { open: null, resolved: [], auditBad: true, ruleOutcome: 'ok' },
      { open: null, resolved: [{ startedAt: new Date('2026-10-01T00:00:00Z'), resolvedAt: new Date('2026-10-05T00:00:00Z') }], auditBad: false, ruleOutcome: 'ok' }
    ]) {
      const items = hourOpportunities(input({ measurement: m }));
      expect(items).toHaveLength(1);
      expect(items[0].status).toBe('no_comprobado');
    }
  });
  it('desglose de hace más de 14 días: sin comprobar', () => {
    const a = input();
    a.data.segmentos = { ok: true, error: null, syncedAt: new Date('2026-10-20T10:00:00Z'), rows: segments(badEvening) };
    expect(analyzeHours(a)!.blocked).toMatch(/hace \d+ días/);
  });
  it('sin cobertura diaria del periodo: sin comprobar', () => {
    expect(analyzeHours(input({ covered: new Set() }))!.blocked).toMatch(/datos diarios/);
  });
  it('periodo reciente (30 días con gasto): no señala', () => {
    const a = input({ dailyFor: (i) => (i <= 31 ? {} : null) });
    expect(analyzeHours(a)!.bands).toHaveLength(0);
    expect(skippedReason(a)).toMatch(/periodo reciente/);
  });
  it('gasto concentrado en los últimos días (conversiones que aún pueden llegar): no señala', () => {
    const a = input({ dailyFor: (i) => (i <= 4 ? { clicks: 1000, cost: 2000 } : {}) });
    expect(analyzeHours(a)!.bands).toHaveLength(0);
    expect(skippedReason(a)).toMatch(/aún pueden llegar/);
  });
  it('limitada por presupuesto: las horas reflejan cuándo se agota', () => {
    const a = input({ dailyFor: () => ({ budgetLost: 0.35 }) });
    expect(analyzeHours(a)!.bands).toHaveLength(0);
    expect(skippedReason(a)).toMatch(/presupuesto/);
  });
  it('escasez: pocos clics y conversiones', () => {
    const rows = segments((d, h) => (ACTIVE.includes(h) ? { clicks: 2, conv: [18, 19, 20].includes(h) ? 0 : 0.1 } : null));
    const a = input({ rows, dailyFor: () => ({ clicks: 2.5, cost: 5, conversions: 0.1 }) });
    expect(analyzeHours(a)!.bands).toHaveLength(0);
    expect(skippedReason(a)).toMatch(/pocos datos/);
  });
  it('el desglose no cuadra con el diario: no señala', () => {
    const a = input({ dailyFor: () => ({ clicks: 80 }) });
    expect(skippedReason(a)).toMatch(/no cuadra/);
  });
  it('cambio de estrategia de puja dentro del periodo (en los 40 días de siempre): no señala', () => {
    const a = input({ changes: [bidChange(addDays(TODAY, -20))] });
    expect(analyzeHours(a)!.bands).toHaveLength(0);
    expect(skippedReason(a)).toMatch(/estrategia de puja/);
  });
  it('regresión: cambio de puja de hace 60 días (fuera de los 40) se ve con el historial largo de la ventana', () => {
    const old = bidChange(addDays(TODAY, -60));
    // Con solo los 40 días de `changes` el cambio no está: la franja sale, pero con el límite del historial dicho.
    const blind = hourOpportunities(input());
    expect(blind[0].lines.join(' ')).toMatch(/no se descarta un cambio de puja/);
    // Con el historial largo, la campaña se descarta por mezclar dos formas de pujar.
    const a = input({ changeHistory: coveredHistory([old]) });
    expect(analyzeHours(a)!.bands).toHaveLength(0);
    expect(skippedReason(a)).toMatch(/cambió la estrategia de puja el 2026-09-30/);
  });
  it('patrón de un solo día de la semana: lo cuenta como no repetido, sin señal', () => {
    const rows = segments((d, h) => ([18, 19, 20].includes(h) ? (d === 'MONDAY' ? { clicks: 200, conv: 0 } : { clicks: 10, conv: 0.5 }) : normal(d, h)));
    const a = input({ rows });
    expect(analyzeHours(a)!.bands).toHaveLength(0);
    expect(skippedReason(a)).toMatch(/no se repite/);
  });
  it('diferencia pequeña (3,5 % frente a 5 %): ruido, sin señal', () => {
    const rows = segments((d, h) => ([18, 19, 20].includes(h) ? { clicks: 32, conv: 1.12 } : normal(d, h)));
    expect(hourOpportunities(input({ rows })).some((i) => i.status === 'mal')).toBe(false);
  });
  it('regresión: franja pequeña con ~5 conversiones esperadas y 0 reales pasaba el 1 % sin corregir; el cribado corregido la rechaza', () => {
    // 105 clics × 5 % = 5,25 esperadas; P(0) ≈ 0,5 %: «raro» para una franja, normal tras probar 120.
    const rows = segments((d, h) => ([18, 19, 20].includes(h) ? { clicks: 5, conv: 0 } : normal(d, h)));
    expect(poissonCdf(0, 5.25)).toBeLessThan(0.01);
    const a = input({ rows, dailyFor: () => ({ clicks: 33.5 }) });
    expect(analyzeHours(a)!.bands).toHaveLength(0);
    expect(hourOpportunities(a).some((i) => i.status === 'mal')).toBe(false);
  });
});

describe('ADS-17-HORAS · madrugada de PUJ-07', () => {
  const night = (d: string, h: number): Cell | null => (h >= 2 && h <= 5 ? { clicks: 20, conv: 0 } : badEvening(d, h));
  it('si PUJ-07 ya señala la madrugada, ninguna franja toca las 0-6 h; con datos suficientes sigue siendo propuesta', () => {
    const a = input({ rows: segments(night), dailyFor: () => ({ clicks: 44.6 }), changeHistory: coveredHistory() });
    const an = analyzeHours(a)!;
    expect(an.bands.length).toBeGreaterThan(0);
    expect(an.bands.every((b) => b.hours.every((h) => h >= 7))).toBe(true);
    expect(nightGaps(a, '1', segments(night))).toEqual([]);
    const items = runPlan(a).items.filter((i) => i.capability === 'PUJ-07');
    const n = items.find((i) => i.entityKey === '1:madrugada');
    expect(n?.title).toMatch(/madrugada/);
    expect(n?.kind).toBe('propuesta');
  });
  it('sin CPL máximo PUJ-07 no la señala y la franja nocturna sí entra aquí', () => {
    const a = input({ rows: segments(night), dailyFor: () => ({ clicks: 44.6 }), cpl: { value: null, source: null, note: 'sin objetivo' } });
    expect(analyzeHours(a)!.bands.some((b) => b.hours.some((h) => h < 7))).toBe(true);
  });
  it('regresión: madrugada con pocas conversiones esperadas → «Revisar», sin orden de recorte ni predicción', () => {
    // 28 clics de madrugada × 5 % = 1,4 conversiones esperadas: no basta para afirmar que no convierte.
    const thin = (d: string, h: number): Cell | null => (h >= 2 && h <= 5 ? { clicks: 1, conv: 0 } : normal(d, h));
    const a = input({ rows: segments(thin), cpl: { value: 25, source: 'acordado', note: 'objetivo acordado' } });
    expect(nightGaps(a, '1', segments(thin)).join(' ')).toMatch(/se esperaban 1,4 conversiones/);
    const n = runPlan(a).items.find((i) => i.entityKey === '1:madrugada');
    expect(n).toBeTruthy();
    expect(n!.kind).toBe('evidencia');
    expect(n!.prediction).toBeNull();
    expect(n!.title).toMatch(/^Revisar .* madrugada/);
    expect(n!.todo.join(' ')).not.toMatch(/Quitar el recurso|Apagar la franja/);
    expect(n!.todo.join(' ')).toMatch(/Validar en otro periodo/);
  });
  it('regresión: madrugada sin historial de cambios acreditado o con cambio de puja en el periodo → «Revisar», no recorte', () => {
    const base = { rows: segments(night), dailyFor: () => ({ clicks: 44.6 }) };
    const late = addDays(TODAY, -40);
    const cases: [Partial<PlanInput>, RegExp][] = [
      [{}, /historial de cambios no acredita cubrir desde el/],
      [{ changeHistory: { readFrom: late, coveredFrom: late, changes: [] } }, /historial de cambios no acredita cubrir desde el/],
      [{ changeHistory: coveredHistory([bidChange(addDays(TODAY, -60))]) }, /cambió la estrategia de puja el 2026-09-30/],
      [{ changes: [bidChange(addDays(TODAY, -20))], changeHistory: undefined }, /cambió la estrategia de puja el/]
    ];
    for (const [over, re] of cases) {
      const a = input({ ...base, ...over });
      expect(nightGaps(a, '1', segments(night)).join(' ')).toMatch(re);
      const n = runPlan(a).items.find((i) => i.entityKey === '1:madrugada');
      expect(n?.kind).toBe('evidencia');
      expect(n?.prediction).toBeNull();
      expect(n?.title).toMatch(/^Revisar .* madrugada/);
      expect(n?.todo.join(' ')).not.toMatch(/Quitar el recurso|Apagar la franja/);
    }
    // Un cambio de puja de otra campaña no afecta a esta.
    const other = input({ ...base, changeHistory: coveredHistory([{ ...bidChange(addDays(TODAY, -60)), campaignNativeId: '2' }]) });
    expect(nightGaps(other, '1', segments(night))).toEqual([]);
  });
  it('regresión: madrugada con desglose viejo → «Revisar», no recorte', () => {
    const a = input({ dailyFor: () => ({ clicks: 44.6 }) });
    a.data.segmentos = { ok: true, error: null, syncedAt: new Date('2026-10-20T10:00:00Z'), rows: segments(night) };
    const n = runPlan(a).items.find((i) => i.entityKey === '1:madrugada');
    expect(n?.kind).toBe('evidencia');
    expect(n?.prediction).toBeNull();
    expect(n?.lines.join(' ')).toMatch(/Falta: el desglose por horas es de hace/);
  });
});
