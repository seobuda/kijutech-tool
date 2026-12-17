// ADS-17-LABUI · Planificación → Resultados: experimentos manuales (T42, T48, T50) y rentabilidad por servicio (T26).
// Datos sintéticos (campañas e IDs ficticios). Sin base de datos ni red: las acciones no se llaman.
//  - Ayudantes puros: estado, siguiente acción, controles por permiso, cifras, simulación, borrador ida y vuelta.
//  - Excepciones: entradas vacías o fuera de rango vuelven como mensaje; HTML escapado; fechas AAAA-MM-DD convertidas.
//  - Pintado: plegado y vacío hasta abrir; editor con controles, lector sin controles de cambio.
//  - Límites: solo acciones con permiso de lib/ads/lab/actions, sin red, sin secretos, sin subastas duplicadas.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AdsLabError,
  alternateCalendar,
  analyzeServiceEconomics,
  buildLabExperiment,
  buildServiceEconomics,
  cancelLabExperiment,
  evaluateLabExperiment,
  finishLabExperiment,
  recordAlternateWeek,
  recordArms,
  simulateLabExperiment,
  startLabExperiment,
  type LabExperiment,
  type LabExperimentView,
  type LabServicesView,
  type LabView
} from '@/lib/ads/lab';
import {
  LabExperimentsPanel,
  armDraftFrom,
  emptyLabDraft,
  labActions,
  labDraftFrom,
  labExperimentsSummary,
  labFigures,
  labInputFrom,
  labNextStep,
  labPendingWeeks,
  labSimulationText,
  labStatus
} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/lab-experiments';
import { LabServicesPanel, SERVICE_VERDICT, ServicesAnalysisTable, previewServices, servicesDraftFrom, servicesInputFrom, servicesSummary } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/lab-services';
import { labDates } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/lab-shared';
import { PlanVistaView } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/plan-view';
import type { PlanView } from '@/lib/ads/plan-views';

const DIR = join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'planificacion');
const SRC = Object.fromEntries(['lab-shared.tsx', 'lab-experiments.tsx', 'lab-services.tsx'].map((f) => [f, readFileSync(join(DIR, f), 'utf8')]));
const ACTIONS_SRC = readFileSync(join(process.cwd(), 'lib', 'ads', 'lab', 'actions.ts'), 'utf8');

const ACC = '0f0e0d0c-0b0a-4000-8000-000000000001';
const CAMPAIGNS = [
  { nativeId: '111', name: 'Marca ficticia' },
  { nativeId: '222', name: 'Genérica ficticia' }
];
const NAMES = new Map(CAMPAIGNS.map((c) => [c.nativeId, c]));
const NOW = '2026-11-20T09:00:00.000Z';
const norm = (s: string) => s.replace(/[  ]/g, ' ');
const paint = (el: Parameters<typeof renderToStaticMarkup>[0]) => norm(renderToStaticMarkup(el));
const text = (html: string) => html.replace(/<[^>]+>/g, ' ');
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => text(m[1]).replace(/\s+/g, ' ').trim());

let seq = 0;
const id = () => `0f0e0d0c-0b0a-4000-8000-${String(++seq).padStart(12, '0')}`;

function viewOf(e: LabExperiment, today: string): LabExperimentView {
  const { createdBy: _omit, ...rest } = e;
  void _omit;
  return {
    ...rest,
    evaluationNow: e.status === 'terminado' && e.evaluation ? e.evaluation : evaluateLabExperiment(e, today),
    calendar: alternateCalendar(e, today),
    campaignNames: e.campaignIds.map((c) => NAMES.get(c)?.name ?? c)
  };
}

const alternas = (extra: Record<string, unknown> = {}, today = '2026-11-20') =>
  buildLabExperiment({ kind: 'semanas_alternas', title: 'Apagar marca', startsOn: '2026-11-23', campaignIds: ['111'], weeks: 4, subject: 'marca', baseline: 200, firstOn: true, ...extra }, { id: id(), today, nowIso: NOW, userId: 42, campaigns: NAMES });
const anuncios = () =>
  buildLabExperiment(
    {
      kind: 'anuncios',
      title: 'Anuncio con precio',
      startsOn: '2026-11-23',
      campaignIds: ['222'],
      adGroupId: '333',
      baseline: '0,8',
      impressionsPerWeek: '50.000',
      variant: { headlines: ['Reformas rápidas', 'Presupuesto gratis', 'Desde 900 €'], descriptions: ['Te llamamos hoy mismo.', 'Más de 20 años de oficio.'], finalUrl: 'https://reformas.example/oferta' }
    },
    { id: id(), today: '2026-11-20', nowIso: NOW, userId: 42, campaigns: NAMES }
  );
const nativo = () => buildLabExperiment({ kind: 'nativo', title: 'Probar CPA objetivo', startsOn: '2026-11-23', campaignIds: ['222'], nativeType: 'puja', metric: 'cpl', split: 50, baseline: 400, durationWeeks: 4 }, { id: id(), today: '2026-11-20', nowIso: NOW, userId: 42, campaigns: NAMES });

function servicesView(): LabServicesView {
  const set = buildServiceEconomics(
    {
      reservePct: 30,
      services: [
        { name: 'Reformas integrales', ticket: 10000, marginPct: 30, closePct: 20, campaignIds: ['111'], leadsMonth: 10, spendMonth: 3000 },
        { name: 'Fontanería urgente', ticket: 300, marginPct: 40, closePct: 50, campaignIds: ['111'], leadsMonth: 20, spendMonth: 2000 }
      ]
    },
    { nowIso: NOW, userId: 42, campaigns: new Set(['111', '222']) }
  );
  const { updatedBy: _omit, ...rest } = set;
  void _omit;
  return { set: rest, analysis: analyzeServiceEconomics(set, { campaignNames: new Map(CAMPAIGNS.map((c) => [c.nativeId, c.name])) }) };
}

const labView = (experiments: LabExperimentView[], services: LabServicesView = { set: null, analysis: null }, today = '2026-12-01'): LabView => ({
  accountId: ACC,
  simulated: true,
  currency: 'EUR',
  today,
  auctions: { latest: null, history: [], keep: 24 },
  experiments,
  services,
  campaigns: CAMPAIGNS
});

describe('Experimentos · ciclo y controles por permiso', () => {
  it('borrador: editar, empezar, simular y cancelar para quien edita; solo simular para quien lee', () => {
    const e = viewOf(alternas(), '2026-11-20');
    expect(e.design.reachable).toBe(true);
    expect(labStatus(e)).toEqual({ label: 'borrador', tone: 'neutral' });
    expect(labActions(e, true, '2026-11-20')).toEqual(['editar', 'empezar', 'simular', 'cancelar']);
    expect(labActions(e, false, '2026-11-20')).toEqual(['simular']);
    expect(labNextStep(e, '2026-11-20').label).toBe('Empezar y hacer el cambio a mano');
  });

  it('con poco volumen no se puede empezar: «Revisar el diseño»', () => {
    const e = viewOf(alternas({ baseline: 3 }), '2026-11-20');
    expect(e.design.reachable).toBe(false);
    expect(labActions(e, true, '2026-11-20')).not.toContain('empezar');
    expect(labNextStep(e, '2026-11-20')).toEqual({ label: 'Revisar el diseño', tone: 'danger' });
  });

  it('en curso: pide apuntar la semana terminada, luego indica lo de esta semana y al final cerrar', () => {
    let x = startLabExperiment(alternas(), '2026-11-23', NOW);
    let v = viewOf(x, '2026-12-03');
    expect(labPendingWeeks(v, '2026-12-03').map((w) => w.weekStart)).toEqual(['2026-11-23']);
    expect(labNextStep(v, '2026-12-03')).toEqual({ label: 'Apuntar 1 semana', tone: 'warning' });
    expect(labActions(v, true, '2026-12-03')).toEqual(['semana', 'simular', 'cerrar', 'cancelar']);
    expect(labActions(v, false, '2026-12-03')).toEqual(['simular']);
    x = recordAlternateWeek(x, { weekStart: '2026-11-23', leads: 210 }, '2026-12-03', NOW);
    v = viewOf(x, '2026-12-03');
    expect(labPendingWeeks(v, '2026-12-03')).toEqual([]);
    expect(labNextStep(v, '2026-12-03').label).toMatch(/^Lunes|Sin cambios/);
    for (const [w, leads] of [['2026-11-30', 150], ['2026-12-07', 205], ['2026-12-14', 148]] as const) x = recordAlternateWeek(x, { weekStart: w, leads }, '2026-12-21', NOW);
    v = viewOf(x, '2026-12-21');
    expect(labNextStep(v, '2026-12-21').label).toBe('Cerrar y evaluar');
    expect(labFigures(v, 'EUR')).toMatch(/^Encendida .* apagada .* leads\/semana · p = /);
    const done = viewOf(finishLabExperiment(x, '2026-12-21', NOW), '2026-12-21');
    expect(labStatus(done).label).toBe('Funciona');
    expect(labStatus(done).tone).toBe('success');
    expect(labActions(done, true, '2026-12-21')).toEqual([]);
  });

  it('anuncios y nativo: cifras, vista previa y cerrar; las cifras salen en su unidad', () => {
    const a = viewOf(startLabExperiment(anuncios(), '2026-11-23', NOW), '2026-11-25');
    expect(labActions(a, true, '2026-11-25')).toEqual(['cifras', 'simular', 'vista_previa', 'cerrar', 'cancelar']);
    expect(labActions(a, false, '2026-11-25')).toEqual(['simular', 'vista_previa']);
    expect(labNextStep(a, '2026-11-25')).toEqual({ label: 'Apuntar cifras', tone: 'warning' });
    expect(labFigures(a, 'EUR')).toBeNull();
    const withArms = recordArms(startLabExperiment(anuncios(), '2026-11-23', NOW), { control: { impressions: 1000, clicks: 50, conversions: 8, cost: 100 }, test: { impressions: 1000, clicks: 60, conversions: 9, cost: 100 } }, '2026-11-25', NOW);
    const av = viewOf(withArms, '2026-11-25');
    expect(av.evaluationNow.verdict).toBe('esperar');
    expect(labNextStep(av, '2026-11-25').label).toBe('Esperar al horizonte');
    const n = recordArms(startLabExperiment(nativo(), '2026-11-23', NOW), { control: { impressions: 9000, clicks: 400, conversions: 40, cost: 2000 }, test: { impressions: 9000, clicks: 420, conversions: 50, cost: 2000 } }, '2026-12-25', NOW);
    const nv = viewOf(finishLabExperiment(n, '2026-12-25', NOW), '2026-12-25');
    expect(norm(labFigures(nv, 'EUR') ?? '')).toMatch(/^CPL: control 50 € · prueba 40 €/);
  });

  it('cancelado: sin controles y con el motivo', () => {
    const c = viewOf(cancelLabExperiment(alternas(), 'El cliente pausa la cuenta', NOW), '2026-11-20');
    expect(labStatus(c).label).toBe('cancelado');
    expect(labActions(c, true, '2026-11-20')).toEqual([]);
    expect(labNextStep(c, '2026-11-20').label).toBe('Cancelado');
  });

  it('el recuento del plegado cerrado', () => {
    expect(labExperimentsSummary([])).toBe('ninguno');
    const list = [viewOf(alternas(), '2026-11-20'), viewOf(startLabExperiment(alternas(), '2026-11-23', NOW), '2026-11-24')];
    expect(labExperimentsSummary(list)).toBe('1 en curso · 1 borradores · 0 cerrados');
  });
});

describe('Experimentos · borrador del formulario', () => {
  it('ida y vuelta: el borrador guardado vuelve al formulario y produce el mismo experimento', () => {
    for (const e of [alternas(), anuncios(), nativo()]) {
      const again = buildLabExperiment(labInputFrom(labDraftFrom(viewOf(e, '2026-11-20'))), { id: e.id, today: '2026-11-20', nowIso: NOW, userId: 42, campaigns: NAMES, prev: e });
      expect(again.kind).toBe(e.kind);
      expect(again.design).toEqual(e.design);
      expect(again.weeks).toEqual(e.weeks);
      expect(again.variant).toEqual(e.variant);
      expect(again.endsOn).toBe(e.endsOn);
      expect(again.createdBy).toBe(42);
      expect(again.firstOn).toBe(e.firstOn);
    }
    // Sin elegir el orden, el laboratorio lo sortea; al editar el borrador se conserva el que salió.
    const random = alternas({ firstOn: undefined });
    const kept = buildLabExperiment(labInputFrom({ ...labDraftFrom(viewOf(random, '2026-11-20')), firstOn: !random.firstOn }), { id: random.id, today: '2026-11-20', nowIso: NOW, userId: 42, campaigns: NAMES, prev: random });
    expect(kept.weeks[0].on).toBe(!random.firstOn);
  });

  it('solo envía los campos de su tipo y una campaña en anuncios y nativo', () => {
    const d = { ...emptyLabDraft('anuncios', '2026-11-20'), title: '  Prueba  ', campaignIds: ['111', '222'], headlines: ' A \n\nB\nC ', descriptions: 'x\ny', finalUrl: ' https://a.example ' };
    const input = labInputFrom(d);
    expect(input.title).toBe('Prueba');
    expect(input.campaignIds).toEqual(['111']);
    expect(input.variant).toEqual({ headlines: ['A', 'B', 'C'], descriptions: ['x', 'y'], finalUrl: 'https://a.example' });
    expect(input).not.toHaveProperty('weeks');
    const alt = labInputFrom({ ...emptyLabDraft('semanas_alternas', '2026-11-20'), title: 'T48' });
    expect(alt).not.toHaveProperty('variant');
    expect(alt.baseline).toBeUndefined();
  });

  it('cifras de cada brazo al formulario, sin separador de miles', () => {
    expect(armDraftFrom({ impressions: 12500, clicks: 300, conversions: 12.5, cost: 1234.5 })).toEqual({ impressions: '12500', clicks: '300', conversions: '12,5', cost: '1234,5' });
    expect(armDraftFrom(null)).toEqual({ impressions: '', clicks: '', conversions: '', cost: '' });
  });
});

describe('Experimentos · excepciones', () => {
  const ctx = { id: id(), today: '2026-11-20', nowIso: NOW, userId: null, campaigns: NAMES };
  it('lo que el formulario manda mal vuelve como mensaje del laboratorio', () => {
    const bad: [Record<string, unknown>, RegExp][] = [
      [labInputFrom({ ...emptyLabDraft('semanas_alternas', '2026-11-20'), title: '' }), /título/],
      [labInputFrom({ ...emptyLabDraft('semanas_alternas', '2026-11-20'), title: 'Sin campañas' }), /campaña/],
      [labInputFrom({ ...emptyLabDraft('semanas_alternas', '2026-11-20'), title: 'Impar', campaignIds: ['111'], weeks: '5' }), /par/],
      [labInputFrom({ ...emptyLabDraft('semanas_alternas', '2026-11-20'), title: 'Otra cuenta', campaignIds: ['999'] }), /no es de esta cuenta/],
      [labInputFrom({ ...emptyLabDraft('anuncios', '2026-11-20'), title: 'Sin grupo', campaignIds: ['222'] }), /grupo de anuncios/],
      [labInputFrom({ ...emptyLabDraft('nativo', '2026-11-20'), title: 'Reparto', campaignIds: ['222'], split: '95' }), /reparto/],
      [labInputFrom({ ...emptyLabDraft('nativo', '2026-11-20'), title: 'Antiguo', campaignIds: ['222'], startsOn: '2026-01-01' }), /hace más de/]
    ];
    for (const [input, re] of bad) {
      let err: unknown = null;
      try {
        buildLabExperiment(input, ctx);
      } catch (e) {
        err = e;
      }
      expect(err, JSON.stringify(input)).toBeInstanceOf(AdsLabError);
      expect((err as AdsLabError).userMessage).toMatch(re);
    }
  });

  it('no se apunta una semana que no ha terminado ni se empieza dos veces', () => {
    const x = startLabExperiment(alternas(), '2026-11-23', NOW);
    expect(() => recordAlternateWeek(x, { weekStart: '2026-11-30', leads: 10 }, '2026-12-01', NOW)).toThrow(AdsLabError);
    expect(() => startLabExperiment(x, '2026-11-24', NOW)).toThrow(AdsLabError);
  });

  it('las fechas AAAA-MM-DD de los textos salen como día legible', () => {
    expect(labDates('Termina el 2026-12-20. Inicio 2026-11-23.')).toBe('Termina el 20 dic. Inicio 23 nov.');
    expect(labDates(null)).toBe('');
    expect(labDates('sin fechas')).toBe('sin fechas');
  });

  it('la simulación siempre avisa de que usa datos inventados; sin línea base lo dice', () => {
    const e = alternas();
    const s = simulateLabExperiment(e, { runs: 40, seed: 'prueba' });
    expect(labSimulationText(s)).toMatch(/datos inventados/);
    expect(labSimulationText({ ...s, runs: 0, power: null, falseAlarm: null, example: null, note: 'Sin línea base no se puede simular.' })).toBe('Sin línea base no se puede simular.');
  });
});

describe('Rentabilidad por servicio · ayudantes', () => {
  it('borrador vacío con la reserva por defecto; ida y vuelta de la tabla guardada', () => {
    expect(servicesDraftFrom(null)).toMatchObject({ reservePct: '30', rows: [{ name: '' }] });
    const s = servicesView();
    const d = servicesDraftFrom(s.set);
    expect(d.rows.map((r) => r.name)).toEqual(['Reformas integrales', 'Fontanería urgente']);
    expect(d.rows[0]).toMatchObject({ ticket: '10000', marginPct: '30', closePct: '20', leadsMonth: '10', spendMonth: '3000', campaignIds: ['111'] });
    const p = previewServices(d, CAMPAIGNS);
    expect(p.ok).toBe(true);
    if (p.ok) expect(p.analysis.services.map((x) => x.verdict)).toEqual(s.analysis!.services.map((x) => x.verdict));
  });

  it('analiza sin guardar: valor del lead, rentable o pierde y la señal de separar', () => {
    const a = servicesView().analysis!;
    expect(a.services.map((s) => [s.name, s.valuePerLead, s.targetCpl, s.verdict])).toEqual([
      ['Reformas integrales', 600, 420, 'rentable'],
      ['Fontanería urgente', 60, 42, 'pierde']
    ]);
    expect(a.mix).toHaveLength(1);
    expect(a.mix[0].text).toContain('Marca ficticia');
    expect(servicesSummary(a)).toBe('2 servicios · 1 pierden dinero · 1 campañas que mezclan');
    expect(servicesSummary(null)).toBe('sin cifras');
    expect(SERVICE_VERDICT.pierde.tone).toBe('danger');
  });

  it('ignora filas vacías al enviar', () => {
    const d = { reservePct: ' 25 ', rows: [{ name: ' Poda ', ticket: '200', marginPct: '50', closePct: '30', campaignIds: [], leadsMonth: '', spendMonth: '' }, { name: '', ticket: '', marginPct: '', closePct: '', campaignIds: [], leadsMonth: '', spendMonth: '' }] };
    expect(servicesInputFrom(d)).toEqual({ reservePct: '25', services: [{ name: 'Poda', ticket: '200', marginPct: '50', closePct: '30', campaignIds: [], leadsMonth: '', spendMonth: '' }] });
  });

  it('excepciones: sin servicios, sin margen, fuera de rango y campaña ajena vuelven como mensaje, sin lanzar', () => {
    const row = { name: 'Poda', ticket: '200', marginPct: '50', closePct: '30', campaignIds: [] as string[], leadsMonth: '', spendMonth: '' };
    const cases: [Parameters<typeof previewServices>[0], RegExp][] = [
      [{ reservePct: '30', rows: [] }, /al menos un servicio/],
      [{ reservePct: '30', rows: [{ ...row, marginPct: '' }] }, /margen/],
      [{ reservePct: '30', rows: [{ ...row, closePct: '150' }] }, /fuera de rango/],
      [{ reservePct: '95', rows: [row] }, /reserva/],
      [{ reservePct: '30', rows: [{ ...row, campaignIds: ['999'] }] }, /no es de esta cuenta/],
      [{ reservePct: '30', rows: [{ ...row, ticket: 'mucho' }] }, /ticket/]
    ];
    for (const [d, re] of cases) {
      const p = previewServices(d, CAMPAIGNS);
      expect(p.ok, JSON.stringify(d)).toBe(false);
      if (!p.ok) expect(p.error).toMatch(re);
    }
    expect(previewServices({ reservePct: '30', rows: null as unknown as [] }, CAMPAIGNS).ok).toBe(false);
  });
});

describe('Pintado · plegado y vacío hasta abrir', () => {
  it('experimentos y rentabilidad: cerrados, sin datos ni controles de cambio antes de abrir', () => {
    for (const el of [createElement(LabExperimentsPanel, { accountId: ACC, canEdit: true }), createElement(LabServicesPanel, { accountId: ACC, canEdit: true })]) {
      const html = paint(el);
      expect(html.startsWith('<details')).toBe(true);
      expect(html).not.toMatch(/<details[^>]*\sopen/);
      expect(html).toContain('abrir para cargar');
      expect(buttons(html)).toEqual([]);
    }
  });

  it('Resultados sigue con dos bloques y lleva un plegado del laboratorio en cada uno', () => {
    const v = { account: { id: ACC }, outcomes: [], experiments: [] } as unknown as PlanView;
    const html = paint(createElement(PlanVistaView, { v, canEdit: true, vista: 'resultados' }));
    expect([...html.matchAll(/data-bloque="([^"]+)"/g)].map((m) => m[1])).toEqual(['aplicado', 'experimentos']);
    const aplicado = html.slice(html.indexOf('data-bloque="aplicado"'), html.indexOf('data-bloque="experimentos"'));
    expect(aplicado).toContain('Rentabilidad por servicio');
    expect(html.slice(html.indexOf('data-bloque="experimentos"'))).toContain('Experimentos manuales');
    expect(buttons(html)).not.toContain('Ejecutar');
    expect(html).not.toContain('Competidores en la subasta');
  });
});

describe('Pintado · con datos (editor y lector)', () => {
  const draft = viewOf(alternas(), '2026-12-01');
  const running = viewOf(startLabExperiment(alternas({ title: '<script>alert(1)</script> socios' }), '2026-11-23', NOW), '2026-12-01');
  const view = labView([running, draft], servicesView());

  it('el editor ve crear, los controles de cada fila y el calendario sin fechas AAAA-MM-DD', () => {
    const html = paint(createElement(LabExperimentsPanel, { accountId: ACC, canEdit: true, initialView: view }));
    expect(html).toContain('1 en curso · 1 borradores · 0 cerrados');
    const b = buttons(html);
    expect(b).toContain('Nuevo experimento');
    expect(b).toEqual(expect.arrayContaining(['Apuntar semana', 'Cerrar y evaluar', 'Editar borrador', 'Empezar', 'Simular', 'Cancelar']));
    expect(html).toContain('cuenta simulada');
    expect(html).toContain('Marca ficticia');
    expect(html).toContain('Apuntar 1 semana');
    expect(text(html)).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('el lector ve las filas y solo los controles de lectura', () => {
    const html = paint(createElement(LabExperimentsPanel, { accountId: ACC, canEdit: false, initialView: view }));
    const b = buttons(html);
    expect(b).not.toContain('Nuevo experimento');
    for (const x of ['Empezar', 'Editar borrador', 'Apuntar semana', 'Cerrar y evaluar', 'Cancelar']) expect(b).not.toContain(x);
    expect(b).toContain('Simular');
    expect(html).toContain('Apagar marca');
  });

  it('sin experimentos lo dice, con la acción para quien puede crear', () => {
    expect(paint(createElement(LabExperimentsPanel, { accountId: ACC, canEdit: true, initialView: labView([]) }))).toContain('Crea uno con «Nuevo experimento»');
    expect(paint(createElement(LabExperimentsPanel, { accountId: ACC, canEdit: false, initialView: labView([]) }))).not.toContain('Nuevo experimento');
  });

  it('rentabilidad: tabla con estados; el editor puede editar y el lector no', () => {
    const ed = paint(createElement(LabServicesPanel, { accountId: ACC, canEdit: true, initialView: view }));
    expect(ed).toContain('2 servicios · 1 pierden dinero · 1 campañas que mezclan');
    expect(ed).toContain('pierde dinero');
    expect(ed).toContain('separar');
    expect(ed).toContain('600 €');
    expect(buttons(ed)).toContain('Editar rentabilidad');
    const rd = paint(createElement(LabServicesPanel, { accountId: ACC, canEdit: false, initialView: view }));
    expect(buttons(rd)).toEqual([]);
    expect(rd).toContain('Reformas integrales');
    const empty = paint(createElement(LabServicesPanel, { accountId: ACC, canEdit: true, initialView: labView([]) }));
    expect(empty).toContain('Sin cifras por servicio todavía');
  });

  it('la tabla escapa nombres con HTML y usa la moneda de la cuenta', () => {
    const p = previewServices({ reservePct: '30', rows: [{ name: '<img src=x onerror=alert(1)>', ticket: '1000', marginPct: '50', closePct: '50', campaignIds: [], leadsMonth: '', spendMonth: '' }] }, CAMPAIGNS);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const html = paint(createElement(ServicesAnalysisTable, { analysis: p.analysis, currency: 'USD' }));
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toMatch(/250(,00)? US\$|US\$/);
  });
});

describe('Límites del laboratorio en la pantalla', () => {
  it('componentes de cliente que solo hablan con las acciones con permiso del laboratorio', () => {
    for (const [f, src] of Object.entries(SRC)) {
      expect(src.startsWith("'use client';"), f).toBe(true);
      expect(src, f).not.toMatch(/from '@\/lib\/(db|auth)|server-only|@\/lib\/ads\/lab\/(service|store)'|process\.env/);
      expect(src, f).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|document\.cookie/);
      expect(src, f).not.toMatch(/@\/lib\/ads\/(client|writes|write-actions|write-confirm|write-ticket|settings|oauth|execution|transport)['/]/);
      const actions = [...src.matchAll(/\b([a-z]\w*Ads\w*Action)\b/g)].map((m) => m[1]);
      for (const a of actions) expect(ACTIONS_SRC, `${f} usa ${a}`).toMatch(new RegExp(`export async function ${a}\\(`));
    }
  });

  it('sin subastas duplicadas: el informe sigue solo en Visibilidad', () => {
    for (const [f, src] of Object.entries(SRC)) expect(src, f).not.toMatch(/AuctionReport|Auction|auctions-view/);
  });

  it('nunca pinta quién guardó (ids de usuario)', () => {
    for (const [f, src] of Object.entries(SRC)) expect(src, f).not.toMatch(/createdBy|updatedBy|importedBy/);
  });

  it('acciones: lectura con «view», cambios con «edit»; ninguna sin permiso', () => {
    const fns = [...ACTIONS_SRC.matchAll(/export async function (\w+)\([\s\S]*?requirePermission\('(\w+)'\)/g)].map((m) => [m[1], m[2]]);
    const all = [...ACTIONS_SRC.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
    expect(fns.map(([n]) => n)).toEqual(all);
    const perm = Object.fromEntries(fns);
    for (const n of ['getAdsLabViewAction', 'simulateAdsLabExperimentAction', 'getAdsLabPayloadAction']) expect(perm[n], n).toBe('view');
    for (const n of ['createAdsLabExperimentAction', 'updateAdsLabExperimentAction', 'startAdsLabExperimentAction', 'recordAdsLabWeekAction', 'recordAdsLabArmsAction', 'finishAdsLabExperimentAction', 'cancelAdsLabExperimentAction', 'saveAdsServiceEconomicsAction']) expect(perm[n], n).toBe('edit');
  });

  it('patrones de Ads: sin formateadores locales, title, confirm, Flash propio, mayúsculas ni tamaños fuera de escala', () => {
    for (const [f, src] of Object.entries(SRC)) {
      expect(src, f).not.toMatch(/new Intl\.|toLocale\w*\(|\.toFixed\(/);
      expect(src, f).not.toMatch(/<[a-z][a-z0-9]*\b[^<>]*?\stitle=/);
      expect(src, f).not.toMatch(/\bconfirm\(|\bfunction Flash\b|text-\[\d+px\]|\buppercase\b/);
    }
  });

  it('plan-view integra los dos plegados con el permiso de la página', () => {
    const pv = readFileSync(join(DIR, 'plan-view.tsx'), 'utf8');
    expect(pv).toContain('<LabExperimentsPanel accountId={v.account.id} canEdit={canEdit} />');
    expect(pv).toContain('<LabServicesPanel accountId={v.account.id} canEdit={canEdit} />');
  });
});
