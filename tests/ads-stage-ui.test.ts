// ADS-17-STAGEUI (17 dic 2026): embudo por etapas del CRM en Leads de un cliente, con las acciones reales.
//  - Embudos personalizados por cliente: dos ejemplos (clase gratuita y venta B2B sin clase); «qualified» es un hito de
//    cualificación configurable, nunca «asistencia» fuera del ejemplo.
//  - Comparar dos etapas cualesquiera con stageReport.pairs: fromCount, both, rate, uncertain y su límite superior.
//  - Configuración desde las etapas de GoHighLevel leídas a petición y lo guardado; errores que bloquean como el servidor.
//  - Impacto por cuenta, campaña y formulario: solo nombres y agregados; estados sin datos.
//  - Puesta en marcha: pasos con booleanos, cuerpo del webhook según el contrato, secreto visible solo recién creado.
//  - Abrir la pantalla no llama a ninguna acción; la vista no importa almacén, webhook, base de datos ni server-only.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/ads/ghl/actions', () => ({
  getAdsGhlConfigAction: vi.fn(),
  refreshAdsGhlFormsAction: vi.fn(),
  saveAdsGhlMappingsAction: vi.fn(),
  simulateAdsGhlDeliveriesAction: vi.fn()
}));
vi.mock('@/lib/ads/lead-actions', () => ({
  closeMeasurementStepAction: vi.fn(),
  markMeasurementChangeAction: vi.fn(),
  refreshMeasurementPlanAction: vi.fn(),
  sendMeasurementNoticeAction: vi.fn()
}));
vi.mock('@/lib/ads/stages/actions', () => ({
  getAdsStagesAction: vi.fn(),
  getAdsStageReportAction: vi.fn(),
  simulateAdsStagesAction: vi.fn(),
  saveAdsStageConfigAction: vi.fn(),
  deleteAdsStageConfigAction: vi.fn(),
  rotateAdsStageSecretAction: vi.fn(),
  revokeAdsStageSecretAction: vi.fn(),
  deleteAdsStageEventsAction: vi.fn()
}));
vi.mock('@/lib/ads/stages/pipeline-actions', () => ({ listGhlPipelinesAction: vi.fn() }));
vi.mock('@/lib/ads/stages/impact-actions', () => ({ getStageImpactAction: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads/leads',
  useSearchParams: () => new URLSearchParams()
}));
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown } & Record<string, unknown>) => React.createElement('a', { href: String(href), ...rest }, children)
  };
});

import { STAGE_ACTIONS, StagesView, type StageActions } from '@/app/(dashboard)/dashboard/ads/leads/[clientId]/stages-view';
import { ConfirmInline, ImpactPanel, PairCompare, StageConfigEditor, StageReportPanel } from '@/app/(dashboard)/dashboard/ads/leads/[clientId]/stages-panels';
import { ConnectPanel, ConnectSteps } from '@/app/(dashboard)/dashboard/ads/leads/[clientId]/stages-connect';
import {
  BLOCKED_TEXT,
  IMPACT_SCOPE_TEXT,
  IMPACT_STATE_TEXT,
  KIND_LABEL,
  blockingErrors,
  configFrom,
  confirmKey,
  defaultPair,
  demoConfig,
  demoPipeline,
  demoReport,
  draftDirty,
  draftErrors,
  draftFrom,
  firstPipelineId,
  fixPair,
  impactCautions,
  impactDefaultPair,
  impactPairOf,
  impactRows,
  pairCell,
  pairRateText,
  pairTargets,
  pairView,
  pipelineOptions,
  pipelineTitle,
  resolveDraft,
  sameConfig,
  setupSteps,
  stageCautions,
  stageFigures,
  stageRows,
  workflowBody,
  type StageConfigView,
  type StageImpactReport,
  type StagePipelineOption
} from '@/app/(dashboard)/dashboard/ads/leads/[clientId]/stages-rules';
import { STAGE_DEMO_B2B_LOCATION, STAGE_DEMO_LOCATION, stageDemo, stageDemoB2B, stageReport, type StageConfig, type StageEvent, type StageView } from '@/lib/ads/stages';
import { pct } from '@/lib/ads/format';

const ROOT = process.cwd();
const CLIENT = '00000000-0000-4000-8000-0000000000c1';
const paint = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);
const words = (s: string) => s.trim().split(/\s+/).length;
// Identificadores sintéticos de los ejemplos que nunca deben llegar a la pantalla.
const DEMO_IDS = /opp-demo|contact-demo|sub-demo|evt-demo|loc-demo|opp-b2b|contact-b2b|evt-b2b/;

const pipe: StagePipelineOption = {
  id: 'pipe-sint',
  name: 'Sintético',
  stages: [
    { id: 's1', label: 'Reserva' },
    { id: 's2', label: 'Asistió' },
    { id: 's3', label: 'Compra' }
  ],
  saved: null,
  fromGhl: true
};

const ev = (opp: string, stageId: string, status: string, at: string, over: Partial<StageEvent> = {}): StageEvent => ({
  locationId: 'loc-a',
  pipelineId: 'pipe-sint',
  stageId,
  opportunityId: opp,
  contactId: null,
  submissionId: null,
  status,
  occurredAt: at,
  timeSource: 'exact',
  eventId: null,
  ...over
});
const cfg: StageConfig = {
  pipelineId: 'pipe-sint',
  enabled: true,
  steps: [
    { id: 's1', label: 'Reserva', kind: 'step' },
    { id: 's2', label: 'Asistió', kind: 'qualified' },
    { id: 's3', label: 'Compra', kind: 'won' }
  ]
};
const savedView = (c: StageConfig, over: Partial<StageConfigView> = {}): StageConfigView => ({ ...c, version: 3, updatedAt: '2026-12-10T10:00:00Z', updatedBy: 'Admin', events: 12, lastEventAt: '2026-12-16T10:00:00Z', ...over });
const sv = (over: Partial<StageView> = {}): StageView => ({
  state: 'activo',
  connection: { connected: true, status: 'ok' },
  authorized: true,
  configs: [savedView(cfg)],
  secret: { active: true, createdAt: '2026-12-01T10:00:00Z', createdBy: 'Admin' },
  retentionMonths: 24,
  limits: { maxPipelines: 10, maxSteps: 30 },
  ...over
});
const mockActions = (): StageActions => Object.fromEntries(Object.keys(STAGE_ACTIONS).map((k) => [k, vi.fn()])) as unknown as StageActions;

describe('ADS-17-STAGEUI · ejemplo de clase gratuita (solo un ejemplo)', () => {
  const r = demoReport('clase');

  it('distingue entradas, hito y venta, y venta sin el hito', () => {
    expect(r.blocked).toBeNull();
    expect(r.opportunities).toBe(12);
    expect(r.input.duplicates).toBe(1);
    expect(r.outcome.won).toBe(3);
    expect(r.outcome.qualified).toBe(6);
    expect(r.outcome.qualifiedWon).toBe(2);
    expect(r.outcome.qualifiedToWonRate).toBeCloseTo(0.333, 3);
    expect(r.outcome.wonWithoutObservedQualified).toBe(1);
    expect(r.outcome.wonByStatusOnly).toBe(1);
    expect(r.contactsWithSeveralOpportunities).toBe(1);
  });

  it('tabla en el orden del embudo con tasas desde la anterior y desde la primera', () => {
    const rows = stageRows(r);
    expect(rows.map((x) => x.id)).toEqual(stageDemo().config.steps.map((s) => s.id));
    expect(rows[0]).toMatchObject({ reached: 11, fromPrev: null, fromFirst: null });
    expect(rows[1].reached).toBe(9);
    expect(rows[1].fromPrev).toBeCloseTo(9 / 11, 5);
    expect(rows[1].skipped).toBe(1);
    expect(rows.every((x) => x.fromFirst === null || x.fromFirst <= 1)).toBe(true);
  });

  it('cifras con los nombres del propio embudo: el hito es la etapa configurada', () => {
    const f = stageFigures(r);
    expect(f).toHaveLength(4);
    expect(f[0]).toEqual({ label: 'Reserva de plaza', value: '11' });
    expect(f[1]).toEqual({ label: 'Llegan a «Asistió a la clase»', value: '6' });
    expect(f[2].value).toMatch(/^2 · 33\s%$/);
    expect(f[3]).toEqual({ label: 'Venta sin hito', value: '1' });
  });

  it('cautelas: muestra pequeña, venta sin hito, saltos, repetición, retroceso, mitad, desorden y horas', () => {
    const c = stageCautions(r).join(' | ');
    for (const re of [/Muestra pequeña \(12\)/, /1 ventas sin el hito/, /1 saltan etapas/, /repiten etapa \(2 vueltas/, /1 retroceden/, /empiezan a mitad/, /fuera de orden/, /hora observada/, /1 contactos con varias/, /1 repetidos/]) {
      expect(c).toMatch(re);
    }
    expect(stageCautions(r).every((x) => words(x) < 25)).toBe(true);
  });
});

describe('ADS-17-STAGEUI · embudo B2B sin clase: el hito no es asistencia', () => {
  const r = demoReport('b2b');

  it('el hito es «Demo realizada»; sin palabras de asistencia ni de clase', () => {
    expect(r.blocked).toBeNull();
    expect(r.opportunities).toBe(10);
    const f = stageFigures(r);
    expect(f[0]).toEqual({ label: 'Lead entrante', value: '9' });
    expect(f[1]).toEqual({ label: 'Llegan a «Demo realizada»', value: '6' });
    expect(f[3].value).toBe('2');
    const html = paint(createElement(StageReportPanel, { report: r }));
    expect(html).toContain('Demo realizada');
    expect(html).toContain('Contrato firmado');
    expect(html).not.toMatch(/asist|clase/i);
    expect(stageCautions(r).join(' ')).not.toMatch(/asist/i);
    expect(html).not.toMatch(DEMO_IDS);
    expect(html).not.toContain(STAGE_DEMO_B2B_LOCATION);
  });

  it('la etiqueta del tipo es «hito de cualificación», nunca «asistencia»', () => {
    expect(KIND_LABEL.qualified).toBe('Hito de cualificación');
    expect(Object.values(KIND_LABEL).join(' ')).not.toMatch(/asist/i);
  });

  it('el ejemplo B2B es otro embudo: otras etapas, otro id', () => {
    expect(demoPipeline('b2b').id).not.toBe(demoPipeline('clase').id);
    expect(demoPipeline('b2b').stages.map((s) => s.label)).toEqual(stageDemoB2B().config.steps.map((s) => s.label));
  });
});

describe('ADS-17-STAGEUI · comparar dos etapas cualesquiera (stageReport.pairs)', () => {
  const r = demoReport('b2b');

  it('pareja por defecto: primera etapa frente al hito', () => {
    expect(defaultPair(r)).toEqual({ fromId: 'st-lead', toId: 'st-demo' });
    expect(defaultPair(demoReport('clase'))).toEqual({ fromId: 'st-registro', toId: 'st-asistio' });
  });

  it('no contiguas: tasa segura y límite superior con las inciertas', () => {
    const v = pairView(r, { fromId: 'st-lead', toId: 'st-demo' })!;
    expect(v).toMatchObject({ fromCount: 9, both: 5, uncertain: 1, contiguous: false });
    expect(v.rate).toBeCloseTo(0.556, 3);
    expect(v.high).toBeCloseTo(6 / 9, 5);
    // La tasa sale del modelo (rate redondeado a 3 decimales) y el límite de (both + uncertain) / fromCount.
    const p = r.pairs.find((x) => x.fromId === 'st-lead' && x.toId === 'st-demo')!;
    expect(pairRateText(v)).toBe(`${pct(p.rate)} – ${pct((p.both + p.uncertain) / p.fromCount)}`);
    expect(pairRateText(v)).toMatch(/^56\s%\s–\s67\s%$/);
    expect(v.cautions.join(' ')).toMatch(/orden incierto/);
    expect(v.cautions.join(' ')).toMatch(/no se suponen las intermedias/);
    expect(v.cautions.join(' ')).toMatch(/Muestra pequeña \(9\)/);
  });

  it('empate exacto: incierto, fuera de la tasa', () => {
    const v = pairView(r, { fromId: 'st-demo', toId: 'st-propuesta' })!;
    expect(v).toMatchObject({ fromCount: 6, both: 4, uncertain: 1, contiguous: true });
    expect(v.cautions.join(' ')).not.toMatch(/intermedias/);
  });

  it('cualquier pareja de la configuración existe; al revés no', () => {
    const ids = r.stages.map((s) => s.id);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) expect(pairView(r, { fromId: ids[i], toId: ids[j] })).not.toBeNull();
    expect(pairView(r, { fromId: 'st-demo', toId: 'st-lead' })).toBeNull();
    expect(pairTargets(r, 'st-propuesta').map((s) => s.id)).toEqual(['st-negociacion', 'st-firmado']);
    expect(fixPair(r, { fromId: 'st-propuesta', toId: 'st-lead' })).toEqual({ fromId: 'st-propuesta', toId: 'st-negociacion' });
    expect(fixPair(r, { fromId: 'st-firmado', toId: 'st-lead' })).toEqual(defaultPair(r));
  });

  it('sin oportunidades en el origen: tasa vacía y aviso', () => {
    const empty = stageReport([], cfg);
    const v = pairView(empty, { fromId: 's1', toId: 's3' })!;
    expect(v.rate).toBeNull();
    expect(pairRateText(v)).toBe('—');
    expect(v.cautions[0]).toMatch(/Ninguna oportunidad/);
  });

  it('pintado: dos selectores, la tasa con su límite y sin ids', () => {
    const html = paint(createElement(PairCompare, { report: r, choice: null, onChange: () => {} }));
    expect(html).toContain('aria-label="Etapa de origen"');
    expect(html).toContain('aria-label="Etapa de destino"');
    // Texto pintado = texto del modelo para la pareja por defecto (sin fijar el formato del separador en el HTML).
    const painted = html.match(/data-pair-rate="[^"]*">([^<]*)</)?.[1] ?? '';
    expect(painted).toBe(pairRateText(pairView(r, defaultPair(r))!));
    expect(painted.replace(/\s/g, ' ')).toMatch(/^56 % – 67 %$/);
    expect(html).not.toMatch(DEMO_IDS);
    expect(paint(createElement(PairCompare, { report: stageReport([], { ...cfg, enabled: false }), choice: null, onChange: () => {} }))).toBe('');
  });
});

describe('ADS-17-STAGEUI · configuración por embudo (etapas reales, sin duplicar el CRM)', () => {
  it('borrador desde lo guardado; lo no configurado queda «No cuenta»', () => {
    const d = draftFrom(pipe, { pipelineId: 'pipe-sint', enabled: true, steps: [{ id: 's2', label: 'x', kind: 'qualified' }] });
    expect(d).toEqual({ pipelineId: 'pipe-sint', enabled: true, kinds: { s1: 'fuera', s2: 'qualified', s3: 'fuera' } });
    expect(draftFrom(pipe, null).enabled).toBe(false);
  });

  it('configFrom: orden y nombre del CRM; ignora ids inventados; recorta nombres largos', () => {
    const long: StagePipelineOption = { ...pipe, stages: [...pipe.stages, { id: 's4', label: 'L'.repeat(200) }] };
    const c = configFrom(long, { pipelineId: 'pipe-sint', enabled: true, kinds: { s3: 'won', inventada: 'won', s1: 'step', s4: 'step' } });
    expect(c.steps.map((s) => s.id)).toEqual(['s1', 's3', 's4']);
    expect(c.steps[2].label).toHaveLength(80);
    expect(Object.keys(c).sort()).toEqual(['enabled', 'pipelineId', 'steps']);
  });

  it('errores: sin etapas, dos ventas o encendido sin hito ni venta bloquean; sin hito solo avisa', () => {
    const none = configFrom(pipe, draftFrom(pipe, null));
    expect(blockingErrors(none)).toBe(true);
    expect(draftErrors(none)).toContain('Marca al menos una etapa.');
    const twoWon = configFrom(pipe, { pipelineId: 'pipe-sint', enabled: true, kinds: { s1: 'won', s2: 'step', s3: 'won' } });
    expect(blockingErrors(twoWon)).toBe(true);
    expect(draftErrors(twoWon)).toContain('Solo una etapa puede ser la venta.');
    const onlySteps = configFrom(pipe, { pipelineId: 'pipe-sint', enabled: true, kinds: { s1: 'step', s2: 'step', s3: 'fuera' } });
    expect(blockingErrors(onlySteps)).toBe(true);
    expect(blockingErrors({ ...onlySteps, enabled: false })).toBe(false);
    const noQ = configFrom(pipe, { pipelineId: 'pipe-sint', enabled: true, kinds: { s1: 'step', s2: 'step', s3: 'won' } });
    expect(blockingErrors(noQ)).toBe(false);
    expect(draftErrors(noQ).join()).toMatch(/Sin hito de cualificación/);
    expect(draftErrors(noQ).join()).not.toMatch(/asist/i);
  });

  it('el ejemplo recalcula con la configuración en pantalla (hito quitado → no se inventa)', () => {
    const p = demoPipeline('clase');
    const d = draftFrom(p, demoConfig('clase'));
    d.kinds['st-asistio'] = 'step';
    const r = demoReport('clase', configFrom(p, d));
    expect(r.outcome.qualifiedTracked).toBe(false);
    expect(r.outcome.qualified).toBeNull();
    expect(stageFigures(r)[1].value).toBe('—');
    expect(stageCautions(r).join()).toMatch(/Sin hito de cualificación/);
  });

  it('embudos: GoHighLevel leído + guardados fuera de la lectura, sin repetir; primero el encendido', () => {
    const other: StageConfig = { pipelineId: 'pipe-viejo', enabled: false, steps: [{ id: 'a', label: 'Alta', kind: 'step' }, { id: 'b', label: 'Firma', kind: 'won' }] };
    const configs = [savedView(other), savedView(cfg)];
    const ghl = [
      { id: 'pipe-sint', name: 'Ventas', steps: [...pipe.stages, { id: 's0', label: 'Nueva' }] },
      { id: 'pipe-nuevo', name: 'Reactivación', steps: [{ id: 'r1', label: 'Contactado' }] }
    ];
    const o = pipelineOptions(configs, ghl);
    expect(o.map((x) => x.id)).toEqual(['pipe-sint', 'pipe-nuevo', 'pipe-viejo']);
    expect(o[0]).toMatchObject({ name: 'Ventas', fromGhl: true });
    expect(o[0].stages).toHaveLength(4);
    expect(o[0].saved?.version).toBe(3);
    expect(o[1].saved).toBeNull();
    expect(o[2]).toMatchObject({ name: 'Alta → Firma', fromGhl: false });
    expect(firstPipelineId(o)).toBe('pipe-sint');
    expect(pipelineOptions(configs, null).map((x) => x.id)).toEqual(['pipe-viejo', 'pipe-sint']);
    expect(firstPipelineId(pipelineOptions([savedView(other)], ghl))).toBe('pipe-viejo');
    expect(firstPipelineId([])).toBeNull();
  });

  it('sameConfig detecta cambios sin guardar', () => {
    expect(sameConfig(cfg, { ...cfg })).toBe(true);
    expect(sameConfig(cfg, { ...cfg, enabled: false })).toBe(false);
    expect(sameConfig(null, cfg)).toBe(false);
  });
});

describe('ADS-17-STAGEUI · excepciones del informe', () => {
  it('subcuentas mezcladas: bloquea en vez de sumar clientes', () => {
    const r = stageReport([ev('o1', 's1', 'open', '2026-11-01T10:00:00Z'), ev('o2', 's1', 'open', '2026-11-01T11:00:00Z', { locationId: 'loc-b' })], cfg);
    expect(r.blocked).toBe('mixed_locations');
    const html = paint(createElement(StageReportPanel, { report: r }));
    expect(html).toContain(BLOCKED_TEXT.mixed_locations);
    expect(html).not.toMatch(/loc-a|loc-b|o1|o2/);
  });

  it('embudo apagado, configuración inválida y sin eventos', () => {
    expect(paint(createElement(StageReportPanel, { report: stageReport([], { ...cfg, enabled: false }) }))).toContain(BLOCKED_TEXT.disabled);
    expect(paint(createElement(StageReportPanel, { report: stageReport([], { ...cfg, steps: [] }) }))).toContain(BLOCKED_TEXT.invalid_config);
    expect(paint(createElement(StageReportPanel, { report: stageReport([], cfg) }))).toContain('data-stage-state="vacio"');
  });

  it('eventos inválidos, de otro embudo o de etapa sin configurar quedan fuera y se cuentan', () => {
    const r = stageReport(
      [
        ev('o1', 's1', 'open', '2026-11-01T10:00:00Z'),
        ev('o1', 's3', 'won', '2026-11-03T10:00:00Z'),
        ev('o2', 's1', 'open', '2026-11-01 10:00'),
        ev('o3', 's1', 'open', '2026-11-01T10:00:00Z', { pipelineId: 'otro' }),
        ev('o4', 'sx', 'open', '2026-11-01T10:00:00Z')
      ],
      cfg
    );
    expect(r.input).toMatchObject({ invalid: 1, otherPipeline: 1, unknownStage: 1 });
    expect(stageCautions(r).join()).toMatch(/1 no válidos, 1 de otro embudo, 1 de etapa sin configurar/);
    expect(stageRows(r)[1].skipped).toBe(1);
  });
});

describe('ADS-17-STAGEUI · impacto por campaña y formulario', () => {
  const tot = stageReport([ev('o1', 's1', 'open', '2026-11-01T10:00:00Z'), ev('o1', 's2', 'open', '2026-11-02T10:00:00Z'), ev('o1', 's3', 'won', '2026-11-03T10:00:00Z'), ev('o2', 's1', 'open', '2026-11-01T10:00:00Z')], { ...cfg, pipelineId: 'pipe-sint' });
  const rep: StageImpactReport = {
    version: 1,
    pipelineId: 'pipe-sint',
    generatedAt: '2026-12-17T10:00:00Z',
    blocked: null,
    total: tot,
    segments: [{ account: { id: 'acc-uuid-x', name: 'Cuenta Norte' }, campaign: { nativeId: 'camp-native-x', name: 'Búsqueda marca' }, form: { id: 'form-id-x', name: null }, opportunities: 1, lowVolume: true, stages: tot.stages, transitions: tot.transitions, outcome: tot.outcome, anomalies: tot.anomalies, pairs: tot.pairs.filter((p) => p.both || p.uncertain), pairsOmitted: tot.pairs.filter((p) => !p.both && !p.uncertain).length }],
    unattributed: { opportunities: 1, outcome: tot.outcome, stages: tot.stages, pairs: [], pairsOmitted: tot.pairs.length },
    ambiguous: { opportunities: 0, outcome: tot.outcome, stages: tot.stages, pairs: [], pairsOmitted: tot.pairs.length },
    attribution: { opportunities: 2, attributed: 1, unattributed: 1, ambiguous: 0, rejected: { linkMissing: 1, otherScope: 0, expired: 0, leadMissing: 0 }, excluded: { suppressed: 1, test: 0 }, droppedEvents: { expired: 0, otherScope: 0 } },
    milestones: { tracked: true, reached: 1, reachedAndWon: 1, rate: 1, segments: { reached: 1, reachedAndWon: 1 }, unattributed: { reached: 0, reachedAndWon: 0 }, ambiguous: { reached: 0, reachedAndWon: 0 }, consistent: false },
    pairsConsistent: true,
    buyers: { attendanceTracked: true, attendees: 1, attendeesWhoBought: 1, attendeeToBuyerRate: 1, inSegments: 1, unattributed: 1, ambiguous: 0, consistent: false }
  };

  it('filas: segmentos y «Sin atribuir»; sin ambiguas si no hay; nombres, no ids', () => {
    const rows = impactRows(rep);
    expect(rows.map((r) => r.account)).toEqual(['Cuenta Norte', 'Sin atribuir']);
    expect(rows[0]).toMatchObject({ campaign: 'Búsqueda marca', form: 'Formulario sin nombre', lowVolume: true, muted: false });
    expect(rows[1].muted).toBe(true);
  });

  it('cautelas: cobertura, enlaces rechazados, retiradas, descuadre y poco volumen', () => {
    const c = impactCautions(rep).join(' | ');
    for (const re of [/1 de 2 oportunidades atribuidas/, /1 con enlace no válido/, /1 suprimidas y 0 de prueba/, /no cuadran/, /poco volumen/]) expect(c).toMatch(re);
  });

  it('pintado sin ids de cuenta, campaña ni formulario; estados sin datos', () => {
    const html = paint(createElement(ImpactPanel, { impact: { state: 'ok', report: rep } }));
    expect(html).toContain('Cuenta Norte');
    expect(html).toContain('Poco volumen');
    expect(html).toContain('Sin atribuir');
    expect(html).not.toMatch(/acc-uuid-x|camp-native-x|form-id-x/);
    for (const s of ['sin_calidad', 'sin_conexion', 'sin_embudo', 'apagado'] as const) {
      expect(paint(createElement(ImpactPanel, { impact: { state: s } }))).toContain(IMPACT_STATE_TEXT[s]);
    }
    expect(paint(createElement(ImpactPanel, { impact: { state: 'ok', report: { ...rep, blocked: 'too_many_events', segments: [] } } }))).toContain(BLOCKED_TEXT.too_many_events);
  });

  it('parejas por segmento: encontradas, reconstruidas si se omitieron a cero, y null si no valen', () => {
    const seg = rep.segments[0];
    expect(impactPairOf(seg, 's1', 's3')).toMatchObject({ fromCount: 2, both: 1, uncertain: 0 });
    // Omitida en el cubo (pairs vacío): fromCount = stages[A].reached, both 0, rate 0.
    expect(impactPairOf(rep.unattributed, 's1', 's2')).toEqual({ fromId: 's1', toId: 's2', fromCount: 2, both: 0, rate: 0, uncertain: 0 });
    expect(impactPairOf(seg, 's3', 's1')).toBeNull();
    expect(impactPairOf(seg, 's1', 's1')).toBeNull();
    expect(impactPairOf(seg, 's1', 'inventada')).toBeNull();
    // Servidor antiguo sin parejas: no se inventa ninguna.
    expect(impactPairOf({ stages: seg.stages }, 's1', 's2')).toBeNull();
    expect(pairCell({ stages: seg.stages }, { fromId: 's1', toId: 's2' })).toBe('—');
    expect(pairCell({ stages: [{ id: 'a', reached: 0 }, { id: 'b', reached: 0 }], pairs: [] }, { fromId: 'a', toId: 'b' })).toBe('—');
    expect(pairCell(seg, null)).toBe('—');
  });

  it('pareja con inciertas: tasa segura y su máximo; sin base, raya', () => {
    const src = { stages: [{ id: 'a', reached: 4 }, { id: 'b', reached: 3 }], pairs: [{ fromId: 'a', toId: 'b', fromCount: 4, both: 1, rate: 0.25, uncertain: 1 }] };
    expect(pairCell(src, { fromId: 'a', toId: 'b' }).replace(/\s/g, ' ')).toBe('1/4 · 25 % – 50 %');
    // Mismo porcentaje redondeado: no repite el límite.
    expect(pairRateText({ rate: 0.334, high: 0.3336, uncertain: 1 })).toBe(pct(0.334));
  });

  it('filas con la pareja elegida; por defecto, entrada frente al hito del total', () => {
    const c = impactDefaultPair(rep);
    expect(c).toEqual({ fromId: 's1', toId: 's2' });
    const rows = impactRows(rep, c);
    expect(rows[0].pair.replace(/\s/g, ' ')).toBe('1/2 · 50 %');
    expect(rows[1].pair).toBe(pairCell(rep.unattributed, c));
    expect(impactRows(rep).every((r) => r.pair === '—')).toBe(true);
    expect(impactDefaultPair({ ...rep, blocked: 'disabled' })).toBeNull();
  });

  it('pintado: rótulo de histórico, selectores de pareja, total y celda por fila; sin ids', () => {
    const html = paint(createElement(ImpactPanel, { impact: { state: 'ok', report: rep } }));
    expect(html).toContain(IMPACT_SCOPE_TEXT);
    expect(html).toContain('aria-label="Origen de la pareja"');
    expect(html).toContain('aria-label="Destino de la pareja"');
    expect(html).toContain('data-impact-pair="s1&gt;s2"');
    expect(html.match(/data-impact-pair-cell/g)?.length).toBe(impactRows(rep).length);
    expect(html).toMatch(/Total 1\/2/);
    expect(html).not.toMatch(/acc-uuid-x|camp-native-x|form-id-x/);
    // Una sola etapa: sin pareja que elegir.
    const one = stageReport([ev('o1', 's1', 'open', '2026-11-01T10:00:00Z')], { ...cfg, steps: [{ id: 's1', label: 'Reserva', kind: 'won' }] });
    const single = paint(createElement(ImpactPanel, { impact: { state: 'ok', report: { ...rep, total: one, segments: [{ ...rep.segments[0], stages: one.stages, pairs: [] }] } } }));
    expect(single).not.toContain('Origen de la pareja');
    expect(single).not.toContain('data-impact-pair-cell');
  });

  it('cautela si las parejas por segmento no cuadran; usa milestones antes que el alias buyers', () => {
    expect(impactCautions({ ...rep, pairsConsistent: false }).join()).toMatch(/parejas por segmento no cuadran/);
    expect(impactCautions(rep).join()).not.toMatch(/parejas por segmento/);
    const ok = { ...rep, milestones: { ...rep.milestones, consistent: true } };
    expect(impactCautions(ok).join()).not.toMatch(/Los segmentos no cuadran/);
  });
});

describe('ADS-17-STAGEUI · regresiones de la revisión', () => {
  it('destino inequívoco: nombre de GoHighLevel si es único; si falta o se repite, con el id del embudo', () => {
    const ghl = [
      { id: 'p-a', name: 'Ventas', steps: [{ id: 'x', label: 'Alta' }] },
      { id: 'p-b', name: 'Ventas', steps: [{ id: 'y', label: 'Alta' }] },
      { id: 'p-c', name: '  ', steps: [{ id: 'z1', label: 'Alta' }, { id: 'z2', label: 'Firma' }] },
      { id: 'p-d', name: 'Reactivación', steps: [{ id: 'r', label: 'Contactado' }] }
    ];
    const other: StageConfig = { pipelineId: 'p-viejo', enabled: false, steps: [{ id: 'a', label: 'Alta', kind: 'step' }, { id: 'b', label: 'Firma', kind: 'won' }] };
    const o = pipelineOptions([savedView(other)], ghl);
    const titles = o.map((x) => pipelineTitle(x, o));
    expect(titles).toEqual(['Ventas · id p-a', 'Ventas · id p-b', 'Alta → Firma · id p-c', 'Reactivación', 'Alta → Firma · id p-viejo']);
    expect(new Set(titles).size).toBe(titles.length);
    expect(o[2].named).toBe(false);
    expect(titles.join(' ')).not.toMatch(DEMO_IDS);
  });

  it('las confirmaciones se reinician al cambiar de cliente, de modo o de embudo', () => {
    const base = confirmKey(CLIENT, 'real', 'p-a');
    expect(confirmKey(CLIENT, 'real', 'p-a')).toBe(base);
    expect(confirmKey('00000000-0000-4000-8000-0000000000c2', 'real', 'p-a')).not.toBe(base);
    expect(confirmKey(CLIENT, 'ejemplo', 'p-a')).not.toBe(base);
    expect(confirmKey(CLIENT, 'real', 'p-b')).not.toBe(base);
    expect(confirmKey(CLIENT, 'real', null)).not.toBe(base);
  });

  it('borrador por embudo: se conserva al volver, también en embudos nuevos; no se mezcla con otro embudo', () => {
    const fresh = { ...pipe, saved: null };
    const marked = { pipelineId: 'pipe-sint', enabled: false, kinds: { s1: 'step', s2: 'qualified', s3: 'fuera' } } as const;
    expect(resolveDraft(fresh, null, { ...marked, kinds: { ...marked.kinds } }).kinds).toEqual({ s1: 'step', s2: 'qualified', s3: 'fuera' });
    expect(draftDirty(fresh, resolveDraft(fresh, null, { ...marked, kinds: { ...marked.kinds } }))).toBe(true);
    expect(draftDirty(fresh, draftFrom(fresh, null))).toBe(false);
    expect(draftDirty(fresh, null)).toBe(false);
    // Borrador de otro embudo: se ignora.
    expect(resolveDraft(fresh, null, { ...marked, pipelineId: 'otro', kinds: { ...marked.kinds } })).toEqual(draftFrom(fresh, null));
    expect(draftDirty(fresh, { ...marked, pipelineId: 'otro', kinds: { ...marked.kinds } })).toBe(false);
    // Etapas nuevas leídas de GoHighLevel entran como «No cuenta» sin perder lo marcado.
    const grown = { ...fresh, stages: [...fresh.stages, { id: 's4', label: 'Nueva' }] };
    expect(resolveDraft(grown, null, { ...marked, kinds: { ...marked.kinds } }).kinds).toEqual({ s1: 'step', s2: 'qualified', s3: 'fuera', s4: 'fuera' });
    // Guardado y sin tocar: limpio; cambiar el encendido: sucio.
    const saved = { ...pipe, saved: savedView(cfg) };
    expect(draftDirty(saved, resolveDraft(saved, saved.saved))).toBe(false);
    expect(draftDirty(saved, { ...resolveDraft(saved, saved.saved), enabled: false })).toBe(true);
  });

  it('simulando: el editor oculta guardar y borrar y dice cómo volver a lo real', () => {
    const p = demoPipeline('b2b');
    const props = { pipeline: p, draft: draftFrom(p, demoConfig('b2b')), canSave: true, saveBlockedReason: null, pending: false, onChange: () => {}, onSimulate: () => {}, extra: createElement('span', null, 'Borrar embudo') };
    const sim = paint(createElement(StageConfigEditor, { ...props, simulating: true }));
    expect(sim).not.toContain('Guardar etapas');
    expect(sim).not.toContain('Borrar embudo');
    expect(sim).toContain('Volver a simular');
    expect(sim).toContain('vuelve a los datos reales');
    expect(sim).toContain('data-stage-editor-actions="simulando"');
    const live = paint(createElement(StageConfigEditor, props));
    expect(live).toContain('Guardar etapas');
    expect(live).toContain('Borrar embudo');
    expect(live).toContain('Probar con datos sintéticos');
  });

  it('confirmaciones de cliente: el aviso nombra el alcance (todos los embudos del cliente)', () => {
    const src = readFileSync(join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'leads', '[clientId]', 'stages-connect.tsx'), 'utf8');
    expect(src).toMatch(/todos los embudos de este cliente/);
    expect(src).toMatch(/de este cliente \(todos sus embudos\)/);
  });

  it('vista: simulación, periodo, impacto y borradores según la revisión', () => {
    const v = readFileSync(join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'leads', '[clientId]', 'stages-view.tsx'), 'utf8');
    const body = (from: string, to: string) => v.slice(v.indexOf(from), v.indexOf(to, v.indexOf(from)));
    // Mientras se simula no hay reparto por campaña ni periodo, y guardar o borrar no se ejecutan.
    expect(v).toMatch(/real && !simulating && pipe\?\.saved && \(\s*<details className="text-sm" data-stage-impact>/);
    expect(v).toMatch(/real && !simulating && pipe\?\.saved && \(\s*<select[\s\S]{0,300}?aria-label="Periodo"/);
    expect(body('const save = ', 'const removePipe')).toMatch(/\|\| sim\)/);
    expect(body('const removePipe', 'const simulate')).toMatch(/\|\| sim\)/);
    // Vuelta explícita a lo real.
    expect(v).toContain('Volver a los datos reales');
    expect(body('const backToReal', 'const rotate')).toMatch(/Simulación cerrada/);
    // El impacto se rotula como histórico y no se borra al cambiar de periodo; un fallo del informe lo limpia.
    expect(v).toContain('todo el histórico conservado');
    expect(body('const changeDays', 'const readGhl')).not.toMatch(/setImpact/);
    expect(body('const loadReport', 'const refreshAll')).toMatch(/else \{\s*setResult\(null\);/);
    // El borrado nombra el embudo; cambiar de embudo con borrador avisa.
    expect(v).toMatch(/todos los eventos de «\$\{title\}»/);
    expect(body('const choosePipe', 'const changeDays')).toMatch(/draftNotice\(pipe\)/);
    expect(body('const pick', 'const choosePipe')).toMatch(/draftNotice\(pipe\)/);
  });

  it('simulando: el panel de conectar se desmonta, el secreto se limpia y rotar, revocar y borrar eventos no se ejecutan', () => {
    const v = readFileSync(join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'leads', '[clientId]', 'stages-view.tsx'), 'utf8');
    const body = (from: string, to: string) => v.slice(v.indexOf(from), v.indexOf(to, v.indexOf(from)));
    expect(v).toMatch(/\{!simulating && \(\s*<details className="text-sm" data-stage-connect-section>/);
    expect(body('const simulate', 'const canConnect')).toMatch(/setFresh\(null\)/);
    expect(body('const canConnect', 'const backToReal')).toMatch(/mode === 'real' && isAdmin && !sim/);
    for (const [from, to] of [['const rotate', 'const revoke'], ['const revoke', 'const deleteEvents'], ['const deleteEvents', 'const loadImpact']]) {
      expect(body(from, to), from).toMatch(/if \(!canConnect\(\)\) return;\s*call\(/);
    }
    // La clave de las confirmaciones cambia al entrar o salir de la simulación; el panel se monta de nuevo con ella.
    expect(v).toMatch(/const ck = `\$\{confirmKey\(clientId, mode, real \? pipeId : null\)\}\|\$\{simulating \? 'sim' : 'datos'\}`/);
    expect(v).toMatch(/<ConnectPanel\s+key=\{ck\}/);
  });

  it('borradores reales de cualquier embudo marcan data-sin-guardar; al abrir, no', () => {
    const v = readFileSync(join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'leads', '[clientId]', 'stages-view.tsx'), 'utf8');
    expect(v).toContain('const unsaved = opts.some(isDirty);');
    expect(v).toContain("data-sin-guardar={unsaved ? '' : undefined}");
    expect(paint(createElement(StagesView, { clientId: CLIENT, isAdmin: true, actions: mockActions() }))).not.toContain('data-sin-guardar');
  });

  it('el paso «autorizado» enlaza a la página del cliente sin vista (Seguimiento), no a un ancla', () => {
    const html = paint(createElement(ConnectSteps, { clientId: CLIENT, view: null }));
    expect(html).toContain(`href="/dashboard/ads/leads/${CLIENT}"`);
    expect(html).not.toContain('#leads-seguimiento');
    const src = readFileSync(join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'leads', '[clientId]', 'stages-connect.tsx'), 'utf8');
    expect(src).not.toContain('#leads-');
  });

  it('abrir con otro cliente: pantalla nueva, sin llamadas ni secretos del anterior', () => {
    const actions = mockActions();
    const a = paint(createElement(StagesView, { clientId: CLIENT, isAdmin: true, actions }));
    const b = paint(createElement(StagesView, { clientId: '00000000-0000-4000-8000-0000000000c2', isAdmin: true, actions }));
    // Cada cliente pinta solo su propio enlace a la ficha; nada del otro.
    expect(a).toContain(CLIENT);
    expect(b).not.toContain(CLIENT);
    expect(b.split('00000000-0000-4000-8000-0000000000c2').join(CLIENT)).toBe(a);
    expect(a).not.toMatch(/kjst_|Secreto nuevo/);
    for (const fn of Object.values(actions)) expect(fn).not.toHaveBeenCalled();
  });
});

describe('ADS-17-STAGEUI · puesta en marcha y secreto', () => {
  it('pasos con booleanos y fechas; enlace exacto a la ficha si falta la conexión', () => {
    const steps = setupSteps(sv({ connection: { connected: false, status: null }, secret: { active: false, createdAt: null, createdBy: null } }));
    expect(steps.map((s) => s.state)).toEqual(['pendiente', 'hecho', 'hecho', 'pendiente', 'hecho']);
    expect(setupSteps(sv({ connection: { connected: true, status: 'error' } }))[0].state).toBe('error');
    expect(setupSteps(null).every((s) => s.state === 'pendiente')).toBe(true);
    const html = paint(createElement(ConnectSteps, { clientId: CLIENT, view: sv({ connection: { connected: false, status: null } }) }));
    expect(html).toContain(`/dashboard/clientes/${CLIENT}?tab=webs#conexiones-t`);
  });

  it('cuerpo del webhook: exactamente las claves del contrato del workflow, con marcadores', () => {
    const body = JSON.parse(workflowBody('pipe-sint')) as Record<string, string>;
    expect(Object.keys(body).sort()).toEqual(['eventId', 'locationId', 'occurredAt', 'opportunityId', 'pipelineId', 'stageId', 'status', 'submissionId']);
    expect(body.pipelineId).toBe('pipe-sint');
    expect(body.locationId).toMatch(/^</);
    const hook = readFileSync(join(ROOT, 'lib', 'ads', 'stages', 'webhook.ts'), 'utf8');
    for (const k of Object.keys(body)) expect(hook).toContain(`'${k}'`);
  });

  it('el secreto solo aparece recién creado y solo para el admin; nunca se crea al abrir', () => {
    const base = { clientId: CLIENT, view: sv(), pending: false, pipelineId: 'pipe-sint', onRotate: () => {}, onRevoke: () => {}, onDeleteEvents: () => {}, onDismissSecret: () => {} };
    const fresh = { secret: 'kjst_SECRETO-DE-PRUEBA-0123456789abcdef', createdAt: '2026-12-17T10:00:00Z' };
    const shown = paint(createElement(ConnectPanel, { ...base, isAdmin: true, freshSecret: fresh }));
    expect(shown).toContain(fresh.secret);
    expect(shown).toContain('no se vuelve a mostrar');
    const admin = paint(createElement(ConnectPanel, { ...base, isAdmin: true, freshSecret: null }));
    expect(admin).not.toContain('kjst_');
    expect(admin).toContain('Rotar secreto');
    expect(admin).toContain('Revocar');
    expect(admin).toContain('/api/ads/ghl/events');
    expect(admin).toContain('Borrar eventos');
    const reader = paint(createElement(ConnectPanel, { ...base, isAdmin: false, freshSecret: null }));
    expect(reader).not.toMatch(/Rotar secreto|Crear secreto|>Revocar<|Borrar eventos/);
    expect(reader).toContain('solo admin');
    const noSecret = paint(createElement(ConnectPanel, { ...base, view: sv({ secret: { active: false, createdAt: null, createdBy: null } }), isAdmin: true, freshSecret: null }));
    expect(noSecret).toContain('Crear secreto');
    expect(noSecret).not.toContain('>Revocar<');
  });

  it('confirmación en la página: primero solo el botón', () => {
    const html = paint(createElement(ConfirmInline, { label: 'Borrar embudo', warning: 'Borra todo.', confirmText: 'Sí, borrar', pending: false, onConfirm: () => {} }));
    expect(html).toContain('Borrar embudo');
    expect(html).not.toContain('Sí, borrar');
  });
});

describe('ADS-17-STAGEUI · pintado sin datos personales ni llamadas al abrir', () => {
  it('abrir: ejemplo SIMULADO con los dos negocios, «Real» disponible y ninguna acción llamada', () => {
    const actions = mockActions();
    const html = paint(createElement(StagesView, { clientId: CLIENT, isAdmin: true, actions }));
    expect(html).toContain('SIMULADO');
    expect(html).toContain('Embudo por etapas');
    expect(html).toContain('Ejemplo · clase gratuita');
    expect(html).toContain('Ejemplo · venta B2B sin clase');
    expect(html).toMatch(/>Real</);
    expect(html).toContain('Etapa de origen');
    expect(html).not.toMatch(DEMO_IDS);
    expect(html).not.toContain(STAGE_DEMO_LOCATION);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Guardar etapas/);
    for (const fn of Object.values(actions)) expect(fn).not.toHaveBeenCalled();
  });

  it('las acciones por defecto son las reales y tampoco se llaman al abrir como lector', () => {
    expect(Object.keys(STAGE_ACTIONS).sort()).toEqual(['deleteEvents', 'impact', 'load', 'pipelines', 'remove', 'report', 'revoke', 'rotate', 'save', 'simulate']);
    const html = paint(createElement(StagesView, { clientId: CLIENT, isAdmin: false }));
    expect(html).not.toMatch(/Rotar secreto|Leer embudos/);
    for (const fn of Object.values(STAGE_ACTIONS)) expect(fn).not.toHaveBeenCalled();
  });

  it('editor: una fila por etapa con sus cuatro opciones; el ejemplo nunca guarda', () => {
    const p = demoPipeline('b2b');
    const html = paint(createElement(StageConfigEditor, { pipeline: p, draft: draftFrom(p, demoConfig('b2b')), canSave: false, saveBlockedReason: 'El ejemplo no se guarda: recalcula al momento.', pending: false, onChange: () => {} }));
    expect(html.match(/<li /g)?.length).toBe(p.stages.length);
    for (const t of ['No cuenta', 'Paso', 'Hito de cualificación', 'Venta']) expect(html).toContain(t);
    expect(html).not.toMatch(/Asistencia/);
    expect(html).toContain('El ejemplo no se guarda');
    expect(paint(createElement(StageConfigEditor, { pipeline: { ...p, stages: [] }, draft: draftFrom(p, null), canSave: true, saveBlockedReason: null, pending: false, onChange: () => {} }))).toContain('no tiene etapas');
  });

  it('el informe no lleva identificadores personales ni de subcuenta', () => {
    for (const k of ['clase', 'b2b'] as const) {
      const json = JSON.stringify(demoReport(k));
      expect(json).not.toMatch(DEMO_IDS);
      expect(json).not.toContain(STAGE_DEMO_LOCATION);
      expect(json).not.toContain(STAGE_DEMO_B2B_LOCATION);
    }
  });
});

describe('ADS-17-STAGEUI · código', () => {
  const dir = join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads', 'leads', '[clientId]');
  const files = ['stages-view.tsx', 'stages-panels.tsx', 'stages-connect.tsx', 'stages-rules.ts'].map((f) => ({ f, src: readFileSync(join(dir, f), 'utf8') }));
  const view = files[0].src;

  it('la vista usa las acciones reales de etapas, embudos de GoHighLevel e impacto', () => {
    expect(view.slice(0, 20)).toContain("'use client'");
    expect(view).toMatch(/from '@\/lib\/ads\/stages\/actions'/);
    expect(view).toMatch(/import \{ listGhlPipelinesAction \} from '@\/lib\/ads\/stages\/pipeline-actions'/);
    expect(view).toMatch(/import \{ getStageImpactAction \} from '@\/lib\/ads\/stages\/impact-actions'/);
  });

  it('ninguna pieza importa almacén, webhook, base de datos, server-only ni otros módulos; nada guarda ni registra el secreto', () => {
    for (const { f, src } of files) {
      const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
      expect(imports.filter((i) => /lib\/db|server-only|stages\/(store|webhook|impact|pipelines)$|operaciones|seo|lib\/core|node:/.test(i)), f).toEqual([]);
      expect(src, f).not.toMatch(/randomBytes|randomUUID|crypto\.|fetch\(|tenantId|\bconfirm\(|new Intl\.|localStorage|sessionStorage|console\.|<[a-z][a-z0-9]*\b[^<>]*?\stitle=/);
    }
  });

  // La integración en page.tsx (vistas, anclas) es de otro encargo y no se comprueba aquí.

  it('aislamiento: todo el estado cuelga de una clave por cliente y las confirmaciones de cliente, modo y embudo', () => {
    expect(view).toMatch(/<StagesPanel key=\{props\.clientId\}/);
    expect(view).toMatch(/confirmKey\(clientId, mode, real \? pipeId : null\)/);
    expect(view).toMatch(/<ConfirmInline key=\{`borrar\|\$\{ck\}`\}/);
    expect(view).toMatch(/resetKey=\{ck\}/);
    const connect = files[2].src;
    for (const k of ['rotar', 'revocar', 'eventos']) expect(connect).toContain(`key={\`${k}|\${k}\`}`);
  });

  it('la vista solo importa tipos de impact-actions en las reglas; nunca el módulo server-only impact.ts', () => {
    for (const { f, src } of files) expect(src, f).not.toMatch(/from '@\/lib\/ads\/stages\/impact'/);
    expect(files[3].src).toMatch(/import type \{ getStageImpactAction \} from '@\/lib\/ads\/stages\/impact-actions'/);
  });
});
