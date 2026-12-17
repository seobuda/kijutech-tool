// ADS-17-MODEL (17 dic 2026) · modelo puro de etapas del CRM por oportunidad. Solo datos sintéticos, sin base de datos
// ni red: validación del contrato, aislamiento por cliente, embudo y oportunidad, anomalías del recorrido, etapa
// cualificada sin inventar, parejas de etapas, informe sin identificadores personales y dos simulaciones (clase
// gratuita y B2B sin clase). La clase gratuita es solo un ejemplo de embudo.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  STAGE_DEMO_B2B_LOCATION,
  STAGE_LIMITS,
  stageDemo,
  stageDemoB2B,
  stageEventDedupKey,
  stageReport,
  validateStageConfig,
  validateStageEvent,
  type StageConfig,
  type StageEvent,
  type StageReport,
} from '@/lib/ads/stages/model';

const CONFIG: StageConfig = {
  pipelineId: 'pipe-t',
  enabled: true,
  steps: [
    { id: 'a', label: 'Reserva', kind: 'step' },
    { id: 'b', label: 'Confirmada', kind: 'step' },
    { id: 'c', label: 'Asistió', kind: 'qualified' },
    { id: 'd', label: 'Venta', kind: 'won' },
  ],
};

let seq = 0;
function ev(over: Partial<StageEvent> = {}): StageEvent {
  seq += 1;
  return {
    locationId: 'loc-t',
    pipelineId: 'pipe-t',
    stageId: 'a',
    opportunityId: 'opp-1',
    contactId: 'contact-1',
    submissionId: null,
    status: 'open',
    occurredAt: `2026-11-01T10:${String(seq % 60).padStart(2, '0')}:00Z`,
    timeSource: 'exact',
    eventId: `e-${seq}`,
    ...over,
  };
}

function path(opp: string, stages: string[], over: Partial<StageEvent> = {}): StageEvent[] {
  return stages.map((stageId, i) =>
    ev({ opportunityId: opp, stageId, occurredAt: `2026-11-0${i + 1}T10:00:00Z`, ...over }),
  );
}

describe('validación del contrato', () => {
  it('acepta una configuración correcta y rechaza las mal formadas', () => {
    expect(validateStageConfig(CONFIG)).toEqual({ ok: true });
    expect(validateStageConfig(null)).toEqual({ ok: false, errors: ['config'] });
    const bad = validateStageConfig({
      pipelineId: '',
      enabled: 'sí',
      steps: [
        { id: 'a', label: 'A', kind: 'won' },
        { id: 'a', label: '', kind: 'otro' },
        { id: 'b', label: 'B', kind: 'won' },
      ],
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors).toEqual(
        expect.arrayContaining([
          'pipelineId',
          'enabled',
          'steps[1].id_duplicate',
          'steps[1].label',
          'steps[1].kind',
          'won_multiple',
        ]),
      );
    }
    expect(validateStageConfig({ ...CONFIG, steps: [] }).ok).toBe(false);
    const many = Array.from({ length: STAGE_LIMITS.maxSteps + 1 }, (_, i) => ({ id: `s${i}`, label: 'x', kind: 'step' }));
    expect(validateStageConfig({ ...CONFIG, steps: many })).toEqual({ ok: false, errors: ['steps_too_many'] });
  });

  it('valida cada campo del evento y exige fecha ISO con zona', () => {
    expect(validateStageEvent(ev())).toEqual({ ok: true });
    expect(validateStageEvent('x')).toEqual({ ok: false, errors: ['event'] });
    const r = validateStageEvent({
      ...ev(),
      locationId: ' ',
      opportunityId: 'a'.repeat(STAGE_LIMITS.maxIdLength + 1),
      contactId: 5,
      eventId: 'con\nsalto',
      status: '',
      occurredAt: '2026-11-01 10:00',
      timeSource: 'adivinada',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.sort()).toEqual(
        ['contactId', 'eventId', 'locationId', 'occurredAt', 'opportunityId', 'status', 'timeSource'].sort(),
      );
    }
    expect(validateStageEvent(ev({ occurredAt: '2026-11-01T10:00:00' })).ok).toBe(false);
    expect(validateStageEvent(ev({ occurredAt: '2026-13-45T10:00:00Z' })).ok).toBe(false);
    expect(validateStageEvent(ev({ occurredAt: '2026-11-01T10:00:00.123+01:00' })).ok).toBe(true);
    expect(validateStageEvent(ev({ contactId: null, submissionId: null, eventId: null })).ok).toBe(true);
  });

  it('la clave de deduplicación separa locations y usa el contenido si no hay eventId', () => {
    const a = ev({ eventId: 'x' });
    expect(stageEventDedupKey(a)).not.toBe(stageEventDedupKey({ ...a, locationId: 'otra' }));
    const b = ev({ eventId: null, status: 'Open' });
    expect(stageEventDedupKey(b)).toBe(stageEventDedupKey({ ...b, status: ' open ' }));
  });
});

describe('bloqueos del informe', () => {
  it('configuración inválida, desactivada, varias locations y demasiados eventos', () => {
    const invalid = stageReport([ev()], { ...CONFIG, steps: [] });
    expect(invalid.blocked).toBe('invalid_config');
    expect(invalid.configErrors).toContain('steps');
    expect(invalid.opportunities).toBe(0);

    const off = stageReport([ev()], { ...CONFIG, enabled: false });
    expect(off.blocked).toBe('disabled');
    expect(off.opportunities).toBe(0);

    const mixed = stageReport([ev(), ev({ locationId: 'loc-otro', opportunityId: 'opp-2' })], CONFIG);
    expect(mixed.blocked).toBe('mixed_locations');
    expect(mixed.opportunities).toBe(0);
    expect(mixed.stages.every((s) => s.reached === 0)).toBe(true);

    const huge = stageReport(new Array(STAGE_LIMITS.maxEvents + 1).fill(ev()), CONFIG);
    expect(huge.blocked).toBe('too_many_events');
  });

  it('cuenta inválidos, otro embudo, etapa desconocida y duplicados sin analizarlos', () => {
    const dup = ev({ eventId: 'rep' });
    const r = stageReport(
      [
        dup,
        { ...dup },
        ev({ pipelineId: 'otro' }),
        ev({ stageId: 'zz' }),
        { ...ev(), occurredAt: 'ayer' },
        null as unknown as StageEvent,
      ],
      CONFIG,
    );
    expect(r.blocked).toBeNull();
    expect(r.input).toEqual({ received: 6, invalid: 2, otherPipeline: 1, unknownStage: 1, duplicates: 1, analysed: 1 });
    expect(r.opportunities).toBe(1);
  });

  it('un evento inválido de otra location no bloquea ni se mezcla', () => {
    const r = stageReport([ev(), { ...ev({ locationId: 'loc-otro' }), occurredAt: 'x' }], CONFIG);
    expect(r.blocked).toBeNull();
    expect(r.input.invalid).toBe(1);
  });
});

describe('recorrido por oportunidad', () => {
  it('no mezcla dos oportunidades del mismo contacto', () => {
    const r = stageReport([...path('opp-1', ['a', 'b', 'c', 'd']), ...path('opp-2', ['a'])], CONFIG);
    expect(r.opportunities).toBe(2);
    expect(r.contactsWithSeveralOpportunities).toBe(1);
    expect(r.anomalies.regressions).toBe(0);
    expect(r.anomalies.reentries).toBe(0);
    expect(r.stages.map((s) => s.current)).toEqual([1, 0, 0, 1]);
    expect(r.outcome).toMatchObject({ won: 1, open: 1, attendees: 1, attendeesWhoBought: 1, attendeeToBuyerRate: 1 });
  });

  it('distingue saltos, inicio a mitad, reentradas, repeticiones y regresiones', () => {
    const repeated = [
      ev({ opportunityId: 'opp-r', stageId: 'a', occurredAt: '2026-11-01T10:00:00Z', eventId: 'r1' }),
      ev({ opportunityId: 'opp-r', stageId: 'a', occurredAt: '2026-11-01T11:00:00Z', eventId: 'r2' }),
    ];
    const r = stageReport(
      [
        ...path('opp-skip', ['a', 'd']),
        ...path('opp-mid', ['c']),
        ...path('opp-back', ['a', 'b', 'c', 'b', 'c']),
        ...repeated,
      ],
      CONFIG,
    );
    expect(r.anomalies).toMatchObject({
      skippedOpportunities: 1,
      skippedSteps: 2,
      startedMidway: 1,
      repeatedEvents: 1,
      reentries: 2,
      repeatedOpportunities: 2,
      regressions: 1,
      regressionOpportunities: 1,
    });
    expect(r.stages.find((s) => s.id === 'b')!.skipped).toBe(1);
    expect(r.stages.find((s) => s.id === 'c')!.skipped).toBe(1);
    expect(r.stages.find((s) => s.id === 'c')!.firstObserved).toBe(1);
    expect(r.transitions.map((t) => [t.fromId, t.toId, t.direction, t.count])).toEqual([
      ['a', 'b', 'forward', 1],
      ['a', 'd', 'skip', 1],
      ['b', 'c', 'forward', 2],
      ['c', 'b', 'backward', 1],
    ]);
  });

  it('una etapa saltada y visitada después no cuenta como saltada', () => {
    const r = stageReport(path('opp-x', ['a', 'c', 'b']), CONFIG);
    expect(r.stages.find((s) => s.id === 'b')!.skipped).toBe(0);
    expect(r.anomalies.skippedOpportunities).toBe(0);
    expect(r.anomalies.skippedSteps).toBe(1);
    expect(r.anomalies.regressions).toBe(1);
  });

  it('el cambio de estado en la misma etapa no es repetición', () => {
    const r = stageReport(
      [
        ev({ stageId: 'b', occurredAt: '2026-11-01T10:00:00Z' }),
        ev({ stageId: 'b', status: 'lost', occurredAt: '2026-11-02T10:00:00Z' }),
      ],
      CONFIG,
    );
    expect(r.anomalies.repeatedEvents).toBe(0);
    expect(r.outcome).toMatchObject({ lost: 1, open: 0, won: 0 });
  });

  it('detecta llegada fuera de orden y analiza en orden cronológico', () => {
    const [x, y] = path('opp-o', ['a', 'b']);
    const r = stageReport([y, x], CONFIG);
    expect(r.anomalies.outOfOrderEvents).toBe(1);
    expect(r.anomalies.outOfOrderOpportunities).toBe(1);
    expect(r.anomalies.regressions).toBe(0);
    expect(r.transitions).toEqual([
      { fromId: 'a', fromLabel: 'Reserva', toId: 'b', toLabel: 'Confirmada', direction: 'forward', count: 1 },
    ]);
    expect(r.stages[1].current).toBe(1);
  });

  it('marca como inciertas las horas observadas y los empates', () => {
    const r = stageReport(
      [
        ev({ opportunityId: 'o1', stageId: 'a', timeSource: 'observed', occurredAt: '2026-11-01T00:00:00Z' }),
        ev({ opportunityId: 'o2', stageId: 'a', occurredAt: '2026-11-01T10:00:00Z' }),
        ev({ opportunityId: 'o2', stageId: 'b', occurredAt: '2026-11-01T11:00:00+01:00' }),
        ev({ opportunityId: 'o3', stageId: 'a', occurredAt: '2026-11-01T10:00:00Z' }),
      ],
      CONFIG,
    );
    expect(r.anomalies.observedTimeEvents).toBe(1);
    expect(r.anomalies.sameTimeTies).toBe(1);
    expect(r.anomalies.uncertainTimeOpportunities).toBe(2);
  });
});

describe('asistencia y venta', () => {
  it('una venta sin asistencia observada no se cuenta como asistente', () => {
    const r = stageReport(
      [...path('o1', ['a', 'b', 'd']), ...path('o2', ['a', 'c']), ...path('o3', ['a', 'c', 'd'])],
      CONFIG,
    );
    expect(r.outcome).toEqual({
      qualifiedTracked: true,
      qualified: 2,
      qualifiedWon: 1,
      qualifiedToWonRate: 0.5,
      wonWithoutObservedQualified: 1,
      attendanceTracked: true,
      attendees: 2,
      attendeesWhoBought: 1,
      attendeeToBuyerRate: 0.5,
      won: 2,
      wonWithoutObservedAttendance: 1,
      wonByStatusOnly: 0,
      lost: 0,
      open: 1,
    });
  });

  it('cuenta la venta por estado «won» sin pasar por la etapa de venta', () => {
    const r = stageReport(
      [
        ev({ stageId: 'c', occurredAt: '2026-11-01T10:00:00Z' }),
        ev({ stageId: 'c', status: 'Won', occurredAt: '2026-11-02T10:00:00Z' }),
      ],
      CONFIG,
    );
    expect(r.outcome).toMatchObject({ won: 1, wonByStatusOnly: 1, attendees: 1, attendeesWhoBought: 1 });
  });

  it('sin etapa de asistencia configurada no inventa asistentes', () => {
    const cfg: StageConfig = {
      ...CONFIG,
      steps: CONFIG.steps.map((s) => (s.kind === 'qualified' ? { ...s, kind: 'step' as const } : s)),
    };
    const r = stageReport(path('o1', ['a', 'b', 'c', 'd']), cfg);
    expect(r.outcome).toMatchObject({
      attendanceTracked: false,
      attendees: null,
      attendeesWhoBought: null,
      attendeeToBuyerRate: null,
      won: 1,
    });
  });

  it('sin asistentes la tasa es nula, no cero', () => {
    const r = stageReport(path('o1', ['a']), CONFIG);
    expect(r.outcome.attendees).toBe(0);
    expect(r.outcome.attendeeToBuyerRate).toBeNull();
  });
});

describe('privacidad, pureza y serialización', () => {
  it('el informe no lleva identificadores personales ni de location', () => {
    const { config, events } = stageDemo();
    const json = JSON.stringify(stageReport(events, config));
    for (const e of events) {
      for (const v of [e.locationId, e.opportunityId, e.contactId, e.submissionId, e.eventId]) {
        if (v) expect(json).not.toContain(v);
      }
    }
    expect(json).not.toMatch(/opp-|contact-|sub-|evt-|loc-/);
  });

  it('es serializable y no modifica la entrada', () => {
    const { config, events } = stageDemo();
    const before = JSON.stringify({ config, events });
    const r = stageReport(events, config);
    expect(JSON.stringify({ config, events })).toBe(before);
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
    expect(stageReport(events, config)).toEqual(r);
  });

  it('el modelo no importa base de datos, red ni secretos', () => {
    const src = readFileSync(join(process.cwd(), 'lib/ads/stages/model.ts'), 'utf8');
    expect(src).not.toMatch(/from ['"]@\/lib\/db|drizzle|fetch\(|process\.env|'use server'/);
  });
});

describe('simulación de la clase gratuita', () => {
  it('es determinista y cumple el contrato', () => {
    const a = stageDemo();
    expect(stageDemo()).toEqual(a);
    expect(validateStageConfig(a.config)).toEqual({ ok: true });
    expect(a.events.every((e) => validateStageEvent(e).ok)).toBe(true);
  });

  it('produce el informe esperado', () => {
    const { config, events } = stageDemo();
    const r = stageReport(events, config);
    expect(r.blocked).toBeNull();
    expect(r.input).toEqual({ received: 38, invalid: 0, otherPipeline: 0, unknownStage: 0, duplicates: 1, analysed: 37 });
    expect(r.opportunities).toBe(12);
    expect(r.contactsWithSeveralOpportunities).toBe(1);
    expect(r.stages.map((s) => [s.id, s.reached, s.current, s.skipped, s.firstObserved])).toEqual([
      ['st-registro', 11, 2, 0, 11],
      ['st-confirmado', 9, 4, 1, 1],
      ['st-asistio', 6, 2, 0, 0],
      ['st-propuesta', 4, 2, 0, 0],
      ['st-compra', 2, 2, 0, 0],
    ]);
    expect(r.transitions.map((t) => [t.fromId, t.toId, t.direction, t.count])).toEqual([
      ['st-registro', 'st-confirmado', 'forward', 8],
      ['st-registro', 'st-asistio', 'skip', 1],
      ['st-confirmado', 'st-asistio', 'forward', 5],
      ['st-asistio', 'st-propuesta', 'forward', 5],
      ['st-propuesta', 'st-asistio', 'backward', 1],
      ['st-propuesta', 'st-compra', 'forward', 2],
    ]);
    expect(r.anomalies).toEqual({
      skippedOpportunities: 1,
      skippedSteps: 1,
      startedMidway: 1,
      repeatedOpportunities: 1,
      repeatedEvents: 0,
      reentries: 2,
      regressionOpportunities: 1,
      regressions: 1,
      outOfOrderOpportunities: 1,
      outOfOrderEvents: 1,
      uncertainTimeOpportunities: 1,
      observedTimeEvents: 2,
      sameTimeTies: 0,
    });
    expect(r.outcome).toEqual({
      qualifiedTracked: true,
      qualified: 6,
      qualifiedWon: 2,
      qualifiedToWonRate: 0.333,
      wonWithoutObservedQualified: 1,
      attendanceTracked: true,
      attendees: 6,
      attendeesWhoBought: 2,
      attendeeToBuyerRate: 0.333,
      won: 3,
      wonWithoutObservedAttendance: 1,
      wonByStatusOnly: 1,
      lost: 2,
      open: 7,
    });
  });

  it('parejas de la clase gratuita: no contiguas y con horas observadas como inciertas', () => {
    const { config, events } = stageDemo();
    const r = stageReport(events, config);
    expect(r.pairs).toHaveLength(10);
    expect(pairRow(r, 'st-registro', 'st-confirmado')).toEqual([11, 7, 0.636, 1]);
    expect(pairRow(r, 'st-registro', 'st-asistio')).toEqual([11, 5, 0.455, 1]);
    expect(pairRow(r, 'st-confirmado', 'st-asistio')).toEqual([9, 4, 0.444, 1]);
    expect(pairRow(r, 'st-asistio', 'st-propuesta')).toEqual([6, 4, 0.667, 0]);
    expect(pairRow(r, 'st-registro', 'st-compra')).toEqual([11, 2, 0.182, 0]);
  });
});

// ── Parejas de etapas, negocios genéricos, aislamiento y demo B2B ──────────────────────────────────────────────────

function pairRow(r: StageReport, fromId: string, toId: string): [number, number, number | null, number] {
  const p = r.pairs.find((x) => x.fromId === fromId && x.toId === toId);
  if (!p) throw new Error(`sin pareja ${fromId}>${toId}`);
  return [p.fromCount, p.both, p.rate, p.uncertain];
}

describe('parejas de etapas', () => {
  it('incluye todas las parejas configuradas en orden, contiguas o no', () => {
    const r = stageReport(path('o1', ['a', 'b', 'c', 'd']), CONFIG);
    expect(r.pairs.map((p) => `${p.fromId}>${p.toId}`)).toEqual(['a>b', 'a>c', 'a>d', 'b>c', 'b>d', 'c>d']);
    expect(r.pairs.every((p) => p.fromCount === 1 && p.both === 1 && p.rate === 1 && p.uncertain === 0)).toBe(true);
  });

  it('no infiere etapas saltadas', () => {
    const r = stageReport(path('o1', ['a', 'd']), CONFIG);
    expect(pairRow(r, 'a', 'b')).toEqual([1, 0, 0, 0]);
    expect(pairRow(r, 'a', 'd')).toEqual([1, 1, 1, 0]);
    expect(pairRow(r, 'b', 'd')).toEqual([0, 0, null, 0]);
  });

  it('B solo antes que A no cuenta como paso A → B', () => {
    const r = stageReport(path('o1', ['b', 'a']), CONFIG);
    expect(pairRow(r, 'a', 'b')).toEqual([1, 0, 0, 0]);
  });

  it('cuenta oportunidades únicas aunque repitan etapas', () => {
    const r = stageReport(
      [...path('o1', ['a', 'b', 'a', 'b']), ...path('o2', ['a', 'b']), ...path('o3', ['a'])],
      CONFIG,
    );
    expect(pairRow(r, 'a', 'b')).toEqual([3, 2, 0.667, 0]);
  });

  it('una hora observada en A o en B deja la pareja como incierta, no como paso seguro', () => {
    const observedB = stageReport(
      [
        ev({ stageId: 'a', occurredAt: '2026-11-01T10:00:00Z' }),
        ev({ stageId: 'b', occurredAt: '2026-11-02T10:00:00Z', timeSource: 'observed' }),
      ],
      CONFIG,
    );
    expect(pairRow(observedB, 'a', 'b')).toEqual([1, 0, 0, 1]);
    const observedA = stageReport(
      [
        ev({ stageId: 'a', occurredAt: '2026-11-01T10:00:00Z', timeSource: 'observed' }),
        ev({ stageId: 'b', occurredAt: '2026-11-02T10:00:00Z' }),
      ],
      CONFIG,
    );
    expect(pairRow(observedA, 'a', 'b')).toEqual([1, 0, 0, 1]);
  });

  it('un empate de hora exacta es incierto', () => {
    const r = stageReport(
      [
        ev({ stageId: 'a', occurredAt: '2026-11-01T10:00:00Z' }),
        ev({ stageId: 'b', occurredAt: '2026-11-01T11:00:00+01:00' }),
      ],
      CONFIG,
    );
    expect(pairRow(r, 'a', 'b')).toEqual([1, 0, 0, 1]);
  });

  it('un par exacto ordenado basta aunque haya además horas observadas', () => {
    const r = stageReport(
      [
        ev({ stageId: 'a', occurredAt: '2026-11-01T10:00:00Z' }),
        ev({ stageId: 'a', status: 'lost', occurredAt: '2026-11-01T12:00:00Z', timeSource: 'observed' }),
        ev({ stageId: 'b', occurredAt: '2026-11-01T11:00:00Z' }),
      ],
      CONFIG,
    );
    expect(pairRow(r, 'a', 'b')).toEqual([1, 1, 1, 0]);
  });

  it('informes bloqueados: parejas a cero con tasa nula; configuración inválida, sin parejas', () => {
    for (const r of [
      stageReport([ev()], { ...CONFIG, enabled: false }),
      stageReport([ev(), ev({ locationId: 'loc-otro', opportunityId: 'opp-2' })], CONFIG),
      stageReport(new Array(STAGE_LIMITS.maxEvents + 1).fill(ev()), CONFIG),
    ]) {
      expect(r.pairs).toHaveLength(6);
      expect(r.pairs.every((p) => p.fromCount === 0 && p.both === 0 && p.rate === null && p.uncertain === 0)).toBe(true);
    }
    expect(stageReport([ev()], { ...CONFIG, steps: [] }).pairs).toEqual([]);
  });

  it('entradas vacías o no válidas no lanzan', () => {
    expect(stageReport([], CONFIG).pairs.every((p) => p.rate === null)).toBe(true);
    expect(stageReport(null as unknown as StageEvent[], CONFIG).input.received).toBe(0);
    expect(stageReport([ev()], null as unknown as StageConfig).blocked).toBe('invalid_config');
  });
});

describe('cualquier negocio y cualquier número de etapas', () => {
  it('doce etapas sin cualificada ni etapa de venta', () => {
    const steps = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, label: `Etapa ${i + 1}`, kind: 'step' as const }));
    const cfg: StageConfig = { pipelineId: 'pipe-t', enabled: true, steps };
    const evs = path('o1', ['s0', 's3', 's11']);
    evs.push(ev({ opportunityId: 'o1', stageId: 's11', status: 'won', occurredAt: '2026-11-09T10:00:00Z' }));
    const r = stageReport(evs, cfg);
    expect(r.pairs).toHaveLength(66);
    expect(pairRow(r, 's0', 's3')).toEqual([1, 1, 1, 0]);
    expect(pairRow(r, 's3', 's11')).toEqual([1, 1, 1, 0]);
    expect(pairRow(r, 's0', 's1')).toEqual([1, 0, 0, 0]);
    expect(r.outcome).toMatchObject({
      qualifiedTracked: false,
      qualified: null,
      qualifiedWon: null,
      qualifiedToWonRate: null,
      won: 1,
      wonByStatusOnly: 1,
      wonWithoutObservedQualified: 1,
    });
  });

  it('acepta el máximo de etapas y calcula todas sus parejas', () => {
    const n = STAGE_LIMITS.maxSteps;
    const steps = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, label: `E${i}`, kind: 'step' as const }));
    const r = stageReport(path('o1', ['s0', 's1']), { pipelineId: 'pipe-t', enabled: true, steps });
    expect(r.pairs).toHaveLength((n * (n - 1)) / 2);
    expect(pairRow(r, 's0', 's1')).toEqual([1, 1, 1, 0]);
    expect(pairRow(r, `s${n - 2}`, `s${n - 1}`)).toEqual([0, 0, null, 0]);
  });

  it('los alias antiguos valen lo mismo que los campos genéricos', () => {
    for (const { config, events } of [stageDemo(), stageDemoB2B()]) {
      const o = stageReport(events, config).outcome;
      expect(o.attendanceTracked).toBe(o.qualifiedTracked);
      expect(o.attendees).toBe(o.qualified);
      expect(o.attendeesWhoBought).toBe(o.qualifiedWon);
      expect(o.attendeeToBuyerRate).toBe(o.qualifiedToWonRate);
      expect(o.wonWithoutObservedAttendance).toBe(o.wonWithoutObservedQualified);
    }
  });
});

describe('aislamiento por cliente y por embudo', () => {
  const CLIENT_A = 'loc-cliente-a';
  const CLIENT_B = 'loc-cliente-b';
  const both = [
    ...path('opp-1', ['a', 'b', 'c', 'd'], { locationId: CLIENT_A, contactId: 'contact-1' }),
    ...path('opp-1', ['a'], { locationId: CLIENT_B, contactId: 'contact-1' }),
  ];

  it('cada cliente con su informe; el mismo id de oportunidad no se cruza', () => {
    const a = stageReport(both.filter((e) => e.locationId === CLIENT_A), CONFIG);
    const b = stageReport(both.filter((e) => e.locationId === CLIENT_B), CONFIG);
    expect(pairRow(a, 'a', 'd')).toEqual([1, 1, 1, 0]);
    expect(pairRow(b, 'a', 'd')).toEqual([1, 0, 0, 0]);
    expect(a.outcome.qualified).toBe(1);
    expect(b.outcome.qualified).toBe(0);
    expect(a.contactsWithSeveralOpportunities).toBe(0);
  });

  it('mezclar clientes bloquea el informe y no suma parejas', () => {
    const r = stageReport(both, CONFIG);
    expect(r.blocked).toBe('mixed_locations');
    expect(r.pairs.every((p) => p.fromCount === 0 && p.both === 0)).toBe(true);
  });

  it('dos embudos de la misma location no se mezclan aunque compartan oportunidad e ids de etapa', () => {
    const cfgU: StageConfig = {
      pipelineId: 'pipe-u',
      enabled: true,
      steps: [
        { id: 'x', label: 'Contacto', kind: 'step' },
        { id: 'y', label: 'Reunión', kind: 'qualified' },
        { id: 'z', label: 'Firma', kind: 'won' },
      ],
    };
    const events = [
      ev({ opportunityId: 'opp-1', pipelineId: 'pipe-t', stageId: 'a', occurredAt: '2026-11-01T10:00:00Z' }),
      ev({ opportunityId: 'opp-1', pipelineId: 'pipe-u', stageId: 'b', occurredAt: '2026-11-02T10:00:00Z' }),
      ev({ opportunityId: 'opp-1', pipelineId: 'pipe-u', stageId: 'x', occurredAt: '2026-11-03T10:00:00Z' }),
      ev({ opportunityId: 'opp-1', pipelineId: 'pipe-u', stageId: 'y', occurredAt: '2026-11-04T10:00:00Z' }),
    ];
    const t = stageReport(events, CONFIG);
    expect(t.input).toMatchObject({ otherPipeline: 3, analysed: 1 });
    expect(pairRow(t, 'a', 'b')).toEqual([1, 0, 0, 0]);
    expect(t.outcome.qualified).toBe(0);
    const u = stageReport(events, cfgU);
    expect(u.input).toMatchObject({ otherPipeline: 1, unknownStage: 1, analysed: 2 });
    expect(pairRow(u, 'x', 'y')).toEqual([1, 1, 1, 0]);
    expect(u.outcome.qualified).toBe(1);
  });
});

describe('simulación B2B sin clase', () => {
  it('es determinista, cumple el contrato y su cualificada no es una asistencia', () => {
    const a = stageDemoB2B();
    expect(stageDemoB2B()).toEqual(a);
    expect(validateStageConfig(a.config)).toEqual({ ok: true });
    expect(a.events.every((e) => validateStageEvent(e).ok)).toBe(true);
    expect(a.events.every((e) => e.locationId === STAGE_DEMO_B2B_LOCATION)).toBe(true);
    expect(JSON.stringify(a.config)).not.toMatch(/clase|asisti/i);
  });

  it('produce el informe esperado', () => {
    const { config, events } = stageDemoB2B();
    const r = stageReport(events, config);
    expect(r.blocked).toBeNull();
    expect(r.input).toEqual({ received: 35, invalid: 0, otherPipeline: 0, unknownStage: 0, duplicates: 0, analysed: 35 });
    expect(r.opportunities).toBe(10);
    expect(r.contactsWithSeveralOpportunities).toBe(1);
    expect(r.stages.map((s) => [s.id, s.reached, s.current, s.skipped, s.firstObserved])).toEqual([
      ['st-lead', 9, 1, 0, 9],
      ['st-descubrimiento', 7, 2, 1, 0],
      ['st-demo', 6, 1, 0, 0],
      ['st-propuesta', 5, 4, 0, 0],
      ['st-negociacion', 3, 0, 0, 1],
      ['st-firmado', 2, 2, 0, 0],
    ]);
    expect(r.transitions.map((t) => [t.fromId, t.toId, t.direction, t.count])).toEqual([
      ['st-lead', 'st-descubrimiento', 'forward', 7],
      ['st-lead', 'st-demo', 'skip', 1],
      ['st-descubrimiento', 'st-demo', 'forward', 5],
      ['st-demo', 'st-propuesta', 'forward', 5],
      ['st-propuesta', 'st-negociacion', 'forward', 2],
      ['st-negociacion', 'st-propuesta', 'backward', 1],
      ['st-negociacion', 'st-firmado', 'forward', 2],
    ]);
    expect(r.anomalies).toEqual({
      skippedOpportunities: 1,
      skippedSteps: 1,
      startedMidway: 1,
      repeatedOpportunities: 1,
      repeatedEvents: 0,
      reentries: 1,
      regressionOpportunities: 1,
      regressions: 1,
      outOfOrderOpportunities: 1,
      outOfOrderEvents: 1,
      uncertainTimeOpportunities: 2,
      observedTimeEvents: 2,
      sameTimeTies: 1,
    });
    expect(r.outcome).toEqual({
      qualifiedTracked: true,
      qualified: 6,
      qualifiedWon: 1,
      qualifiedToWonRate: 0.167,
      wonWithoutObservedQualified: 2,
      attendanceTracked: true,
      attendees: 6,
      attendeesWhoBought: 1,
      attendeeToBuyerRate: 0.167,
      won: 3,
      wonWithoutObservedAttendance: 2,
      wonByStatusOnly: 1,
      lost: 1,
      open: 6,
    });
    expect(r.pairs.map((p) => [p.fromId, p.toId, p.fromCount, p.both, p.rate, p.uncertain])).toEqual([
      ['st-lead', 'st-descubrimiento', 9, 6, 0.667, 1],
      ['st-lead', 'st-demo', 9, 5, 0.556, 1],
      ['st-lead', 'st-propuesta', 9, 5, 0.556, 0],
      ['st-lead', 'st-negociacion', 9, 2, 0.222, 0],
      ['st-lead', 'st-firmado', 9, 1, 0.111, 0],
      ['st-descubrimiento', 'st-demo', 7, 4, 0.571, 1],
      ['st-descubrimiento', 'st-propuesta', 7, 4, 0.571, 0],
      ['st-descubrimiento', 'st-negociacion', 7, 2, 0.286, 0],
      ['st-descubrimiento', 'st-firmado', 7, 1, 0.143, 0],
      ['st-demo', 'st-propuesta', 6, 4, 0.667, 1],
      ['st-demo', 'st-negociacion', 6, 2, 0.333, 0],
      ['st-demo', 'st-firmado', 6, 1, 0.167, 0],
      ['st-propuesta', 'st-negociacion', 5, 2, 0.4, 0],
      ['st-propuesta', 'st-firmado', 5, 1, 0.2, 0],
      ['st-negociacion', 'st-firmado', 3, 2, 0.667, 0],
    ]);
  });

  it('el informe B2B no lleva identificadores personales ni de location', () => {
    const { config, events } = stageDemoB2B();
    const json = JSON.stringify(stageReport(events, config));
    for (const e of events) {
      for (const v of [e.locationId, e.opportunityId, e.contactId, e.submissionId, e.eventId]) {
        if (v) expect(json).not.toContain(v);
      }
    }
    expect(json).not.toMatch(/opp-|contact-|sub-|evt-|loc-/);
  });
});
