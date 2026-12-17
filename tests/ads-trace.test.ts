// ADS-17-TAGS (17 dic 2026) · Recorrido de la medición (T04, T06, T09, T10). Solo datos sintéticos, sin base de datos ni red.
//  - Simulador: cada escenario (consentimiento, GTM, GHL, GA4, duplicados, gclid, CRM) y escenarios no válidos.
//  - Detectado frente a probado: controles actuales de la auditoría, evidencia a mano, caducidad, discrepancias y que las
//    señales de otra cuenta no cuentan.
//  - Evidencia sin datos personales ni identificadores; validación con sus excepciones.
//  - Fuente: la vista es de cliente, sin acciones del servidor, sin red y sin 'server-only' en la lógica.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareWithSimulation,
  DEFAULT_SCENARIO,
  evidenceAgeDays,
  evidenceText,
  isScenario,
  manualOk,
  sanitizeEvidenceNote,
  SCENARIO_KEYS,
  SCENARIO_OPTIONS,
  signalsFromAudit,
  simulateJourney,
  TRACE_EVIDENCE_MAX_DAYS,
  TRACE_NOTE_MAX,
  TRACE_PRESETS,
  TRACE_STAGES,
  traceStatus,
  validateManualEvidence,
  type ManualEvidence,
  type TraceAuditItem,
  type TraceScenario,
  type TraceSignal
} from '@/lib/ads/trace';

const ACC = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const TODAY = '2026-12-17';
const sc = (p: Partial<TraceScenario>): TraceScenario => ({ ...DEFAULT_SCENARIO, ...p });
const step = (s: TraceScenario, stage: string) => simulateJourney(s).steps.find((x) => x.stage === stage)!;
const ev = (p: Partial<ManualEvidence>): ManualEvidence => ({ stage: 'conversion_ads', result: 'visto', fires: 1, note: '', checkedOn: TODAY, ...p });
const item = (p: Partial<TraceAuditItem>): TraceAuditItem => ({ control: 'conversiones', status: 'bien', title: 'Conversiones de entrada bien', checkedAt: '2026-12-16T08:00:00.000Z', ...p });

describe('simulador', () => {
  it('todo bien: 1 lead, 1 conversión observada, con gclid y cruce posible', () => {
    const r = simulateJourney(DEFAULT_SCENARIO);
    expect(r.simulated).toBe(true);
    expect(r.ads).toEqual({ kind: 'observada', count: 1 });
    expect(r.ga4).toBe('observado');
    expect(r.crm).toEqual({ lead: true, clickId: true });
    expect(r.offlineMatch).toBe(true);
    expect(r.verdict.tone).toBe('ok');
    expect(r.steps.map((s) => s.stage)).toEqual([...TRACE_STAGES]);
    expect(r.steps.every((s) => s.outcome === 'ok')).toBe(true);
  });

  it('consentimiento: avanzado modela, básico no da conversión, sin modo avisa', () => {
    expect(simulateJourney(sc({ consentimiento: 'rechazado_avanzado' })).ads).toEqual({ kind: 'modelada', count: 1 });
    expect(simulateJourney(sc({ consentimiento: 'rechazado_avanzado' })).ga4).toBe('modelado');
    const basic = simulateJourney(sc({ consentimiento: 'rechazado_basico' }));
    expect(basic.ads).toEqual({ kind: 'ninguna', count: 0 });
    expect(basic.ga4).toBe('no');
    expect(basic.crm.lead).toBe(true);
    expect(basic.verdict.tone).toBe('roto');
    const none = simulateJourney(sc({ consentimiento: 'sin_modo' }));
    expect(step(sc({ consentimiento: 'sin_modo' }), 'consentimiento').outcome).toBe('roto');
    expect(none.verdict.tone).toBe('aviso');
  });

  it('GTM que no carga: sin GA4 ni conversión, el lead sí llega', () => {
    const r = simulateJourney(sc({ gtm: 'no_carga' }));
    expect(r.ads.count).toBe(0);
    expect(r.ga4).toBe('no');
    expect(r.crm.lead).toBe(true);
    expect(r.verdict.text).toMatch(/Google Ads no lo ve/);
  });

  it('GHL en iframe: sin escucha no se ve el envío; con escucha sí (T09)', () => {
    expect(simulateJourney(sc({ formulario: 'ghl_iframe_sin_escucha' })).ads.count).toBe(0);
    expect(step(sc({ formulario: 'ghl_iframe_sin_escucha' }), 'formulario').outcome).toBe('roto');
    expect(simulateJourney(sc({ formulario: 'ghl_iframe_con_escucha' })).ads).toEqual({ kind: 'observada', count: 1 });
  });

  it('formulario caído: nada llega y las etapas siguientes dicen «no se llega»', () => {
    const r = simulateJourney(sc({ formulario: 'caido' }));
    expect(r.leadSent).toBe(false);
    expect(r.crm.lead).toBe(false);
    expect(r.ads.count).toBe(0);
    for (const s of ['ga4', 'conversion_ads', 'clic_id', 'crm']) expect(step(sc({ formulario: 'caido' }), s).outcome).toBe('no_llega');
    expect(r.verdict.text).toMatch(/T09/);
  });

  it('GA4 que no dispara no cambia la conversión de Google Ads', () => {
    const r = simulateJourney(sc({ ga4: 'no_dispara' }));
    expect(r.ga4).toBe('no');
    expect(r.ads.count).toBe(1);
    expect(step(sc({ ga4: 'no_dispara' }), 'ga4').outcome).toBe('roto');
  });

  it('duplicados: 2 conversiones por 1 lead = inflada', () => {
    const r = simulateJourney(sc({ duplicados: 'dos_veces' }));
    expect(r.ads.count).toBe(2);
    expect(r.verdict).toEqual({ tone: 'roto', text: 'Inflada: 2 conversiones por 1 lead.' });
  });

  it('gclid perdido: el lead entra sin identificador y no cruza (T06)', () => {
    const r = simulateJourney(sc({ clic_id: 'se_pierde' }));
    expect(r.crm).toEqual({ lead: true, clickId: false });
    expect(r.offlineMatch).toBe(false);
    expect(r.verdict.text).toMatch(/T06/);
  });

  it('CRM que no recibe con Google Ads contando: el lead se pierde (T10)', () => {
    const r = simulateJourney(sc({ crm: 'no_llega' }));
    expect(r.ads.count).toBe(1);
    expect(r.crm.lead).toBe(false);
    expect(r.verdict.text).toMatch(/T10/);
  });

  it('todas las combinaciones dan un resultado coherente', () => {
    const combos = SCENARIO_KEYS.reduce<TraceScenario[]>((acc, k) => acc.flatMap((s) => (SCENARIO_OPTIONS[k] as readonly string[]).map((o) => ({ ...s, [k]: o }) as TraceScenario)), [{ ...DEFAULT_SCENARIO }]);
    expect(combos.length).toBe(4 * 2 * 4 * 2 * 2 * 2 * 2);
    for (const s of combos) {
      const r = simulateJourney(s);
      expect(r.ads.count).toBeLessThanOrEqual(2);
      if (!r.leadSent) expect(r.ads.count + Number(r.crm.lead)).toBe(0);
      if (r.crm.clickId) expect(r.crm.lead).toBe(true);
      if (r.verdict.tone === 'ok') expect(r.ads).toEqual({ kind: 'observada', count: 1 });
    }
  });

  it('escenarios no válidos lanzan error; los atajos son válidos', () => {
    expect(() => simulateJourney({ ...DEFAULT_SCENARIO, gtm: 'quizá' } as unknown as TraceScenario)).toThrow();
    expect(() => simulateJourney({ ...DEFAULT_SCENARIO, extra: 'x' } as unknown as TraceScenario)).toThrow();
    expect(() => simulateJourney(null as unknown as TraceScenario)).toThrow();
    expect(isScenario([])).toBe(false);
    for (const p of TRACE_PRESETS) expect(isScenario(p.scenario)).toBe(true);
  });

  it('no muta el escenario recibido', () => {
    const s = sc({ duplicados: 'dos_veces' });
    const copy = { ...s };
    const r = simulateJourney(s);
    r.scenario.duplicados = 'una_vez';
    expect(s).toEqual(copy);
  });
});

describe('detectado frente a probado', () => {
  it('sin nada, todas las etapas quedan «sin comprobar», nunca «bien»', () => {
    const r = traceStatus({ accountId: ACC, signals: [], manual: [], today: TODAY });
    expect(r.counts).toEqual({ probado: 0, detectado: 0, sin_comprobar: TRACE_STAGES.length });
    expect(r.stages.every((s) => s.ok === null)).toBe(true);
  });

  it('el control actual «conversiones» marca la conversión como detectada, no probada', () => {
    const signals = signalsFromAudit(ACC, [item({}), item({ control: 'socios_busqueda', title: 'otro' })]);
    expect(signals).toHaveLength(1);
    const r = traceStatus({ accountId: ACC, signals, manual: [], today: TODAY });
    const c = r.stages.find((s) => s.stage === 'conversion_ads')!;
    expect(c.state).toBe('detectado');
    expect(c.ok).toBe(true);
    expect(c.detail).toMatch(/no prueba que dispare/);
  });

  it('un control «sin comprobar» deja la etapa sin comprobar con su motivo', () => {
    const signals = signalsFromAudit(ACC, [item({ status: 'no_comprobado', uncheckedReason: 'Google no devolvió las conversiones' })]);
    const c = traceStatus({ accountId: ACC, signals, manual: [], today: TODAY }).stages.find((s) => s.stage === 'conversion_ads')!;
    expect(c.state).toBe('sin_comprobar');
    expect(c.detail).toMatch(/no devolvió/);
  });

  it('la prueba a mano gana a lo detectado y marca la discrepancia', () => {
    const signals = signalsFromAudit(ACC, [item({ status: 'bien' })]);
    const r = traceStatus({ accountId: ACC, signals, manual: [ev({ result: 'no_visto', fires: 0 })], today: TODAY });
    const c = r.stages.find((s) => s.stage === 'conversion_ads')!;
    expect(c.state).toBe('probado');
    expect(c.ok).toBe(false);
    expect(c.conflict).toBe(true);
    expect(r.conflicts).toBe(1);
  });

  it('dos disparos vistos a mano cuentan como duplicado', () => {
    expect(manualOk(ev({ fires: 2 }))).toBe(false);
    expect(manualOk(ev({ fires: 1 }))).toBe(true);
    expect(manualOk(ev({ result: 'no_aplica', fires: null }))).toBe(null);
  });

  it('una prueba de más de 90 días caduca y vuelve a «sin comprobar»', () => {
    const old = ev({ stage: 'crm', fires: null, checkedOn: '2026-09-01' });
    expect(evidenceAgeDays('2026-09-01', TODAY)).toBeGreaterThan(TRACE_EVIDENCE_MAX_DAYS);
    const c = traceStatus({ accountId: ACC, signals: [], manual: [old], today: TODAY }).stages.find((s) => s.stage === 'crm')!;
    expect(c.state).toBe('sin_comprobar');
    expect(c.stale).toBe(true);
  });

  it('aislamiento: las señales de otra cuenta no cuentan', () => {
    const foreign: TraceSignal[] = signalsFromAudit(OTHER, [item({ status: 'mal' })]);
    const r = traceStatus({ accountId: ACC, signals: foreign, manual: [], today: TODAY });
    expect(r.ignoredForeign).toBe(1);
    expect(r.counts.detectado).toBe(0);
  });

  it('compara la simulación con lo visto a mano', () => {
    const doble = simulateJourney(sc({ duplicados: 'dos_veces' }));
    expect(compareWithSimulation(doble, [ev({ fires: 1 })], TODAY)).toEqual(['Conversión en Google Ads: la simulación espera 2; Tag Assistant vio 1.']);
    const ok = simulateJourney(DEFAULT_SCENARIO);
    expect(compareWithSimulation(ok, [ev({ stage: 'crm', result: 'no_visto', fires: null })], TODAY)[0]).toMatch(/da por bueno; a mano no/);
    const sinGclid = simulateJourney(sc({ clic_id: 'se_pierde' }));
    expect(compareWithSimulation(sinGclid, [ev({ stage: 'clic_id', fires: null })], TODAY)[0]).toMatch(/lo rompe; a mano funciona/);
    expect(compareWithSimulation(ok, [ev({ fires: 1 })], TODAY)).toEqual([]);
    expect(compareWithSimulation(ok, [ev({ stage: 'crm', result: 'no_visto', fires: null, checkedOn: '2026-01-01' })], TODAY)).toEqual([]);
  });
});

describe('evidencia sin datos personales', () => {
  it('quita correo, teléfono, gclid, parámetros de URL, IP, documento e identificadores largos', () => {
    const raw = 'Lead prueba ana.lopez@example.com tel +34 600 123 456 gclid=Cj0KCQiA1234567890abcdef https://web.example/gracias?email=x@y.com&n=Ana IP 203.0.113.7 DNI 12345678Z clave sk_test_ABCDEFGHIJKLMNOPQRSTUVWX';
    const { text, removed } = sanitizeEvidenceNote(raw);
    expect(text).not.toMatch(/@|600 123|Cj0KCQ|email=|203\.0\.113|12345678Z|sk_test/);
    expect(text).toContain('https://web.example/gracias');
    expect(text).toContain('gclid=[quitado]');
    expect(removed).toEqual(expect.arrayContaining(['correo', 'teléfono', 'identificador de clic', 'parámetros de URL', 'IP', 'documento', 'identificador largo']));
  });

  it('deja intacta una nota limpia, con fecha, y recorta las largas', () => {
    expect(sanitizeEvidenceNote('Etiqueta AW en la página de gracias, 2026-12-17')).toEqual({ text: 'Etiqueta AW en la página de gracias, 2026-12-17', removed: [] });
    expect(sanitizeEvidenceNote('a '.repeat(400)).text.length).toBe(TRACE_NOTE_MAX);
    expect(sanitizeEvidenceNote(undefined).text).toBe('');
    expect(sanitizeEvidenceNote('línea\u0000\nsiguiente').text).toBe('línea siguiente');
  });

  it('valida y lanza los errores esperados', () => {
    const ok = validateManualEvidence({ stage: 'conversion_ads', result: 'visto', fires: '2', note: 'con ana@example.com', checkedOn: TODAY }, TODAY);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.evidence.fires).toBe(2);
      expect(ok.evidence.note).not.toContain('@');
      expect(ok.removed).toContain('correo');
    }
    const bad = (raw: unknown) => {
      const r = validateManualEvidence(raw, TODAY);
      expect(r.ok).toBe(false);
    };
    bad(null);
    bad([]);
    bad({ stage: 'otra', result: 'visto', checkedOn: TODAY });
    bad({ stage: 'crm', result: 'quizá', checkedOn: TODAY });
    bad({ stage: 'crm', result: 'visto' });
    bad({ stage: 'crm', result: 'visto', checkedOn: '2026-02-30' });
    bad({ stage: 'crm', result: 'visto', checkedOn: '2026-12-18' });
    bad({ stage: 'crm', result: 'visto', fires: 1, checkedOn: TODAY });
    bad({ stage: 'conversion_ads', result: 'visto', fires: 1.5, checkedOn: TODAY });
    bad({ stage: 'conversion_ads', result: 'visto', fires: 10, checkedOn: TODAY });
    bad({ stage: 'conversion_ads', result: 'visto', fires: 0, checkedOn: TODAY });
    bad({ stage: 'conversion_ads', result: 'no_visto', fires: 1, checkedOn: TODAY });
  });

  it('el texto para copiar no lleva datos personales ni el identificador de la cuenta', () => {
    const manual = [ev({ note: 'llamar a 600123456 de ana@example.com' })];
    const st = traceStatus({ accountId: ACC, signals: signalsFromAudit(ACC, [item({})]), manual, today: TODAY });
    const text = evidenceText(st.stages, manual);
    expect(text).not.toMatch(/600123456|@|1111-/);
    expect(text).toContain('probado a mano');
    expect(text.split('\n')).toHaveLength(TRACE_STAGES.length + 1);
  });
});

describe('fuente: solo simula y apunta, sin servidor ni red', () => {
  const root = process.cwd();
  const read = (p: string) => readFileSync(join(root, p), 'utf8');
  const view = read('app/(dashboard)/dashboard/ads/cuentas/[accountId]/trace-view.tsx');
  const libs = ['model', 'simulate', 'evidence', 'index'].map((f) => read(`lib/ads/trace/${f}.ts`));

  it('la vista es de cliente y no llama a acciones, a la red ni a almacenamiento', () => {
    expect(view.startsWith("'use client';")).toBe(true);
    expect(view).not.toMatch(/@\/lib\/ads\/actions|'use server'|fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|action=|server-only/);
    expect(view).toContain('e.preventDefault()');
  });

  it('la lógica es pura: sin base de datos, red, servidor ni variables de entorno', () => {
    for (const src of libs) expect(src).not.toMatch(/server-only|@\/lib\/db|fetch\(|process\.env|node:/);
  });

  it('la auditoría integra el recorrido plegado', () => {
    const section = read('app/(dashboard)/dashboard/ads/cuentas/[accountId]/audit-section.tsx');
    expect(section).toContain("import { TraceView } from './trace-view'");
    expect(section).toMatch(/<TraceView accountId=\{accountId\} items=\{view\.items\} canEdit=\{canEdit\} \/>/);
    expect(view).toMatch(/<details className="rounded-xl border p-3">/);
  });
});
