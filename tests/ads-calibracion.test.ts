// Módulo Google Ads · tanda 3, lote 3C «Calibración y medición» (docs/ads/PLAN-HASTA-CUENTA-REAL.md §2.1 N1, N2, N3, N5 y
// docs/ads/REVISION-FABLE-TANDA2.md D9-2 y D9-3; diseño: «Mejora N1, N2, N3, N5, D9-2 y D9-3» en DISENO-TECNICO-ADS.md):
//  - N1: repetición de 90 días (foto «como si hoy fuera el día X», recuento por episodios, veredicto por regla) y el modo
//    simulado: salta donde hay escenario y no donde no lo hay, y siempre igual;
//  - N2: las acciones importadas o subidas no cuentan sus 2 últimos días;
//  - N3: huella de etiquetas de la página y su desaparición (señal y hallazgo propio);
//  - N5: clics por encima del doble sí se prueban; por debajo de la mitad, «sin comprobar»; borrador al cliente suavizado;
//  - D9-2: «más conversiones que clics» solo con 10 clics ese día; D9-3: acción nueva y legítima.
// Reglas puras y el simulador (sin red; la base solo la carga el módulo).
import { describe, expect, it } from 'vitest';
import {
  actionLagDays,
  DEFAULT_THRESHOLDS,
  inflationSignals,
  measurementSignals,
  reportingLagDays,
  ruleMeasurementBroken,
  zeroRunTest,
  type AccountInput,
  type ActionIn,
  type ChangeIn,
  type ConversionIn,
  type DailyIn,
  type LandingIn
} from '@/lib/ads/finding-rules';
import { extractTagIds, readTagHistory, tagLosses, updateTagHistory, type TagHistory } from '@/lib/ads/tag-check';
import { accountLoad, inputAt, replayAccount, replayDefs, ruleVerdict, statusAt, type AccountReplay } from '@/lib/ads/replay';
import { clientNoticeText } from '@/lib/ads/revision-rules';
import { addDays, SOURCES, zonedParts, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { simCrm, simLandingHtml, simQuery } from '@/lib/ads/sim';
import type { AdsQuery } from '@/lib/ads/queries';

const TODAY = '2026-11-25';
const YESTERDAY = '2026-11-24';
const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;
const days = (n: number, to = YESTERDAY) => Array.from({ length: n }, (_, i) => addDays(to, -i)).reverse();
const act = (n: number, over: Partial<ActionIn> = {}): ActionIn => ({ resourceName: `customers/1/conversionActions/${n}`, name: `Acción ${n}`, primaryForGoal: true, includeInConversions: true, status: 'ENABLED', category: 'SUBMIT_LEAD_FORM', type: 'WEBPAGE', countingType: 'ONE_PER_CLICK', ...over });
const utcDay = (d: Date) => d.toISOString().slice(0, 10);

function input(over: Partial<AccountInput> = {}): AccountInput {
  return {
    accountId: 'acc',
    name: 'Cuenta',
    status: 'ENABLED',
    currency: 'EUR',
    today: TODAY,
    hour: 12,
    now: new Date(`${TODAY}T11:00:00Z`),
    campaigns: [{ nativeId: '1', name: 'Campaña 1', status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: 'b1', startDate: '2025-01-01', endDate: null, adSchedule: null }],
    budgets: [{ nativeId: 'b1', amount: 50, period: 'DAILY', status: 'ENABLED' }],
    daily: [],
    covered: new Set(days(240)),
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

/** `n` días hasta ayer con `clicks(d)` clics y `conv(d)` conversiones de la acción 1 (o de las que se den). */
function series(n: number, clicks: (d: string) => number, conv: (a: ActionIn, d: string) => number, actions: ActionIn[] = [act(1)]): { daily: DailyIn[]; conversions: ConversionIn[] } {
  const ds = days(n);
  return {
    daily: ds.map((d) => ({ campaignNativeId: '1', day: d, cost: 50, impressions: 1000, clicks: clicks(d), conversions: 0 })),
    conversions: ds.flatMap((d) => actions.map((a) => ({ conversionAction: a.resourceName, day: d, conversionsByConvDate: conv(a, d) })))
  };
}

const landing = (over: Partial<LandingIn> = {}): LandingIn => ({ url: 'https://web.example/', urlNormalized: 'https://web.example/', cost7d: 120, clicks7d: 60, lastCheckAt: null, lastCheckStatus: null, lastCheckOk: true, consecutiveFailures: 0, campaignNativeIds: ['1'], formStatus: 'con_formulario', formSummary: {}, ...over });
const GTM = '<html><head><script async src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC123"></script></head><body>Hola</body></html>';
const NO_GTM = '<html><head></head><body>Hola, web nueva</body></html>';

// --- N3: huella de etiquetas ---------------------------------------------------------------------------------------------

describe('N3: huella de etiquetas de la página', () => {
  it('lee GTM-, AW- y G- (este último solo si la página carga algo de Google); sin HTML, null', () => {
    expect(extractTagIds(GTM)).toEqual(['GTM-ABC123']);
    expect(extractTagIds('<html><body><script>gtag("config","AW-123456789");gtag("config","G-ABCDEF12")</script></body></html>')).toEqual(['AW-123456789', 'G-ABCDEF12']);
    // «G-…» suelto en una página sin Google no cuenta (puede ser cualquier texto); un comentario tampoco.
    expect(extractTagIds('<html><body>Modelo G-ABCDEF12 <!-- GTM-OLD123 --></body></html>')).toEqual([]);
    expect(extractTagIds(null)).toBeNull();
    expect(extractTagIds('Forbidden')).toBeNull();
  });

  it('historial: lo visto se renueva; lo que falta suma comprobaciones y apunta cuándo dejó de verse; sin HTML no cambia', () => {
    let h: TagHistory = {};
    h = updateTagHistory(h, ['GTM-ABC123'], new Date('2026-11-01T10:00:00Z'));
    h = updateTagHistory(h, ['GTM-ABC123'], new Date('2026-11-15T10:00:00Z'));
    expect(h['GTM-ABC123']).toEqual({ first: '2026-11-01T10:00:00.000Z', last: '2026-11-15T10:00:00.000Z', misses: 0, goneAt: null, missAt: null });
    h = updateTagHistory(h, [], new Date('2026-11-20T10:00:00Z'));
    h = updateTagHistory(h, null, new Date('2026-11-20T12:00:00Z'));
    expect(h['GTM-ABC123']).toMatchObject({ misses: 1, goneAt: '2026-11-20T10:00:00.000Z' });
    h = updateTagHistory(h, [], new Date('2026-11-21T10:00:00Z'));
    expect(h['GTM-ABC123']).toMatchObject({ misses: 2, goneAt: '2026-11-20T10:00:00.000Z', missAt: '2026-11-21T10:00:00.000Z' });
    // Vuelve: se limpia.
    expect(updateTagHistory(h, ['GTM-ABC123'], new Date('2026-11-22T10:00:00Z'))['GTM-ABC123']).toMatchObject({ misses: 0, goneAt: null, first: '2026-11-01T10:00:00.000Z' });
    // Se olvida a los 45 días.
    expect(updateTagHistory(h, [], new Date('2027-01-10T10:00:00Z'))['GTM-ABC123']).toBeUndefined();
    expect(readTagHistory({ tags: h })).toEqual(h);
    expect(readTagHistory({ tags: 'basura' })).toEqual({});
  });

  it('pérdida: 7 días estable, dos comprobaciones sin verla, sin otra del mismo tipo y con gasto; «a fecha de»', () => {
    const gone: TagHistory = { 'GTM-ABC123': { first: '2026-11-01T10:00:00Z', last: '2026-11-19T10:00:00Z', misses: 2, goneAt: '2026-11-20T10:00:00Z', missAt: '2026-11-21T10:00:00Z' } };
    const l = (tags: TagHistory, over: Partial<LandingIn> = {}) => landing({ formSummary: { tags }, ...over });
    expect(tagLosses([l(gone)], '2026-11-24')).toEqual([{ url: 'https://web.example/', id: 'GTM-ABC123', goneDay: '2026-11-20', firstDay: '2026-11-01', cost7d: 120 }]);
    // Antes de desaparecer (la repetición de 90 días mira días pasados), no hay pérdida.
    expect(tagLosses([l(gone)], '2026-11-19')).toEqual([]);
    // Una sola comprobación sin verla, poco tiempo en la página, sin gasto o con otro contenedor nuevo: nada.
    expect(tagLosses([l({ 'GTM-ABC123': { ...gone['GTM-ABC123'], misses: 1 } })], '2026-11-24')).toEqual([]);
    // Dos comprobaciones sin verla a menos de 12 h (una página de desafío o de cookies): todavía no.
    expect(tagLosses([l({ 'GTM-ABC123': { ...gone['GTM-ABC123'], missAt: '2026-11-20T11:00:00Z' } })], '2026-11-24')).toEqual([]);
    expect(tagLosses([l({ 'GTM-ABC123': { ...gone['GTM-ABC123'], first: '2026-11-16T10:00:00Z' } })], '2026-11-24')).toEqual([]);
    expect(tagLosses([l(gone, { cost7d: 0 })], '2026-11-24')).toEqual([]);
    expect(tagLosses([l({ ...gone, 'GTM-NEW999': { first: '2026-11-20T10:00:00Z', last: '2026-11-24T10:00:00Z', misses: 0, goneAt: null } })], '2026-11-24')).toEqual([]);
  });

  it('simulador: Fontanería pierde su contenedor (ahora no, antes sí); las demás lo siguen cargando', () => {
    expect(extractTagIds(simLandingHtml('https://sim2.example/2200001', true))).toEqual(['GTM-SIM0002']);
    expect(extractTagIds(simLandingHtml('https://sim2.example/2200001', false))).toEqual([]);
    expect(extractTagIds(simLandingHtml('https://sim1.example/1100001', false))).toEqual(['GTM-SIM0001']);
  });
});

// --- N3 en la regla 12 ---------------------------------------------------------------------------------------------------

describe('N3: la etiqueta desaparecida en la medición rota', () => {
  const tags: TagHistory = { 'GTM-ABC123': { first: '2026-10-01T10:00:00Z', last: '2026-11-21T10:00:00Z', misses: 2, goneAt: '2026-11-22T10:00:00Z', missAt: '2026-11-23T10:00:00Z' } };
  const withTag = landing({ formSummary: { tags } });

  it('es segunda señal: con 2 días a cero, sospecha con confianza alta', () => {
    const sig = measurementSignals(input({ landing: [withTag] }), '2026-11-23', YESTERDAY);
    expect(sig.second).toContain('etiqueta_desaparecida');
    expect(sig.lines.join(' ')).toMatch(/ya no carga el contenedor de etiquetas GTM-ABC123 desde el 2026-11-22/);
    // 2 conversiones al día con 40 clics; los dos últimos días a cero: no llega a alarma, sí a sospecha con la señal.
    const s = series(120, () => 40, (_a, d) => (d >= '2026-11-23' ? 0 : 3));
    const r = ruleMeasurementBroken(input({ ...s, landing: [withTag] }));
    const f = r.findings.find((x) => x.data.branch === 'cero');
    expect(f, JSON.stringify(r)).toBeTruthy();
    expect(f!.data.secondSignals).toContain('etiqueta_desaparecida');
    expect(f!.confidence).toBe('alta');
    // La misma causa: no sale además el hallazgo propio de la etiqueta.
    expect(r.findings.filter((x) => x.data.branch === 'etiqueta')).toEqual([]);
  });

  it('sin racha a cero: hallazgo propio del parte, por página; sin etiqueta perdida, nada', () => {
    const s = series(120, () => 40, () => 3);
    const r = ruleMeasurementBroken(input({ ...s, landing: [withTag] }));
    const f = r.findings.find((x) => x.data.branch === 'etiqueta');
    expect(f).toMatchObject({ kind: 'medicion_rota', channel: 'parte', confidence: 'media', causeKey: 'medicion:acc:etiqueta:https://web.example/' });
    expect(f!.title).toBe('La página web.example ya no carga el contenedor de etiquetas GTM-ABC123 desde el 2026-11-22');
    expect(ruleMeasurementBroken(input({ ...s, landing: [landing()] })).findings).toEqual([]);
  });
});

// --- N2: retraso de las acciones importadas ------------------------------------------------------------------------------

describe('N2: las acciones importadas o subidas no cuentan sus dos últimos días', () => {
  it('tipo de acción → días de retraso', () => {
    expect(reportingLagDays({ type: 'GOOGLE_ANALYTICS_4_CUSTOM' })).toBe(2);
    expect(reportingLagDays({ type: 'UPLOAD_CLICKS' })).toBe(2);
    expect(reportingLagDays({ type: 'WEBPAGE' })).toBe(0);
    expect(reportingLagDays({ type: null })).toBe(0);
  });

  it('dos últimos días a cero en una importada de Analytics: no hay racha; en una de etiqueta web, sí', () => {
    const s = series(120, () => 40, (_a, d) => (d >= '2026-11-23' ? 0 : 3));
    const a = input(s);
    const conv = (d: string) => s.conversions.find((c) => c.day === d)?.conversionsByConvDate ?? 0;
    expect(zeroRunTest(a, conv, () => 40, 30, 2)).toEqual({ status: 'sin_racha' });
    expect(zeroRunTest(a, conv, () => 40, 30, 0)).toMatchObject({ status: 'probada', run: 2, runTo: YESTERDAY });
  });

  it('cinco días a cero en una importada: la racha son 3 (termina anteayer menos uno) y lo dice en la evidencia', () => {
    const GA4 = act(1, { type: 'GOOGLE_ANALYTICS_4_CUSTOM', name: 'Formulario (Analytics)' });
    const s = series(120, () => 40, (_a, d) => (d >= '2026-11-20' ? 0 : 3), [GA4]);
    const r = ruleMeasurementBroken(input({ ...s, actions: [GA4] }));
    const f = r.findings.find((x) => x.data.branch === 'cero');
    expect(f, JSON.stringify(r.reason)).toBeTruthy();
    expect(f!.data).toMatchObject({ run: 3, lagDays: 2 });
    expect(f!.lines.join(' ')).toMatch(/Se ignoran los últimos 2 días: esta acción llega con retraso/);
  });
});

describe('E6: el retraso de las subidas sale de su base y no pasan de «sospecha»', () => {
  it('retraso = mayor hueco entre días con conversiones de la base, acotado entre 2 y 10; las demás, como antes', () => {
    const UP = act(1, { type: 'UPLOAD_CLICKS' });
    const cov = new Set(days(240));
    // Conversiones cada 6 días → hueco 6.
    const every6 = (d: string) => (Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000) % 6 === 0 ? 5 : 0);
    expect(actionLagDays(UP, every6, cov, TODAY)).toBe(6);
    // Todos los días → 1, acotado a 2; cada 20 días → 10.
    expect(actionLagDays(UP, () => 2, cov, TODAY)).toBe(2);
    expect(actionLagDays(UP, (d) => (Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000) % 20 === 0 ? 5 : 0), cov, TODAY)).toBe(10);
    expect(actionLagDays(act(1, { type: 'SALESFORCE' }), every6, cov, TODAY)).toBe(6);
    // Analytics y etiqueta web: sin cambios (2 y 0).
    expect(actionLagDays(act(1, { type: 'GOOGLE_ANALYTICS_4_CUSTOM' }), every6, cov, TODAY)).toBe(2);
    expect(actionLagDays(act(1, { type: 'WEBPAGE' }), every6, cov, TODAY)).toBe(0);
  });

  it('una subida con una racha clara a cero no es alarma: sin segunda señal no sale; la misma de etiqueta web, sí', () => {
    const UP = act(1, { type: 'UPLOAD_CLICKS', name: 'Lead cualificado (CRM)' });
    const s = series(120, () => 40, (_a, d) => (d >= '2026-11-12' ? 0 : 3), [UP]);
    const r = ruleMeasurementBroken(input({ ...s, actions: [UP] }));
    expect(r.findings.filter((x) => x.data.branch === 'cero')).toHaveLength(0);
    expect(r.reason ?? '').toMatch(/sospecha sin segunda señal/);
    const WEB = act(1, { type: 'WEBPAGE' });
    const w = ruleMeasurementBroken(input({ ...series(120, () => 40, (_a, d) => (d >= '2026-11-12' ? 0 : 3), [WEB]), actions: [WEB] }));
    expect(w.findings.find((x) => x.data.branch === 'cero')?.data.level).toBe('alarma');
  });
});

// --- N5: clics fuera de banda ---------------------------------------------------------------------------------------------

describe('N5: clics fuera de su banda', () => {
  it('más del doble de clics y ninguna conversión: se prueba y lo dice («tráfico raro o medición rota»)', () => {
    const s = series(120, (d) => (d >= '2026-11-19' ? 100 : 40), (_a, d) => (d >= '2026-11-19' ? 0 : 2));
    const r = ruleMeasurementBroken(input(s));
    const f = r.findings.find((x) => x.data.branch === 'cero');
    expect(f, JSON.stringify(r.reason)).toBeTruthy();
    expect(f!.data.highClicks).toBe(true);
    expect(f!.lines.join(' ')).toMatch(/con más del doble de clics de lo normal/);
    expect(f!.lines.join(' ')).toMatch(/tráfico basura/);
  });

  it('clics hundidos: la causa de cero queda «sin comprobar» con el motivo; la regla entera, solo si nada se comprobó', () => {
    const s = series(120, (d) => (d >= '2026-11-17' ? 5 : 40), (_a, d) => (d >= '2026-11-17' ? 0 : 2));
    // La inflada sí se comprobó (firme): resultado «bien» con la causa de cero sin comprobar (no se resuelve a ciegas).
    const r = ruleMeasurementBroken(input(s));
    expect(r.findings).toEqual([]);
    expect(r.outcome).toBe('ok');
    expect(r.reason).toMatch(/fuera de su banda/);
    expect(r.uncheckedCauses).toContain(`medicion:acc:${act(1).resourceName}`);
    // Sin la ventana de 7 días completa la inflada tampoco se comprueba: entonces la regla entera, «sin comprobar».
    const covered = new Set([...days(240)].filter((d) => d !== '2026-11-20'));
    const r2 = ruleMeasurementBroken(input({ ...s, covered }));
    expect(r2.outcome).toBe('no_comprobado');
    expect(r2.reason).toMatch(/fuera de su banda/);
  });

  it('borrador al cliente: una sospecha o la etiqueta se dicen como posibilidad; una alarma, como hecho', () => {
    const base = { clientName: 'Clínica', kind: 'medicion_rota', title: 'Posible medición rota', lines: [] as string[] };
    expect(clientNoticeText({ ...base, data: { branch: 'cero', level: 'sospecha' } })!.body).toMatch(/puede que los contactos/);
    expect(clientNoticeText({ ...base, data: { branch: 'etiqueta' } })!.subject).toBe('Clínica: puede que no se estén registrando los contactos');
    expect(clientNoticeText({ ...base, data: { branch: 'inflada', level: 'alarma_sola' } })!.body).toMatch(/puede que Google esté contando más contactos/);
    expect(clientNoticeText({ ...base, data: { branch: 'cero', level: 'alarma' } })!.body).toMatch(/han dejado de registrarse como antes/);
    // Desde la vista (sin datos del hallazgo), vale su confianza.
    expect(clientNoticeText({ ...base, confidence: 'media' })!.subject).toMatch(/puede que/);
  });
});

// --- D9-2 y D9-3 --------------------------------------------------------------------------------------------------------

describe('D9-2 y D9-3: medición inflada', () => {
  it('D9-2: «más conversiones que clics» solo con al menos 10 clics ese día', () => {
    const a = input();
    const sig = (clicks: number, conv: number) => inflationSignals(a, YESTERDAY, YESTERDAY, conv, [act(1)], () => conv, () => clicks).second;
    expect(sig(3, 4)).not.toContain('mas_que_clics');
    expect(sig(9, 12)).not.toContain('mas_que_clics');
    expect(sig(10, 11)).toContain('mas_que_clics');
    expect(sig(12, 13)).toContain('mas_que_clics');
  });

  it('D9-3: una acción principal nueva que duplica la tasa: el título dice desde cuándo cuenta, no «inflada»', () => {
    const A = act(1, { name: 'Formulario' });
    const W = act(2, { name: 'WhatsApp', category: 'CONTACT', type: 'WEBPAGE' });
    const from = addDays(YESTERDAY, -6);
    const s = series(120, () => 40, (x, d) => (x === A ? 2 : d >= from ? 2.4 : 0), [A, W]);
    const r = ruleMeasurementBroken(input({ ...s, actions: [A, W] }));
    const f = r.findings.find((x) => x.data.branch === 'inflada');
    expect(f, JSON.stringify(r.reason)).toBeTruthy();
    expect(f!.title).toBe('Las conversiones se han duplicado desde que cuenta «WhatsApp»: comprueba que no es el mismo contacto dos veces');
    expect(f!.data.newActions).toEqual(['WhatsApp']);
    expect(f!.lines.join(' ')).toMatch(/Si «WhatsApp» es un contacto nuevo de verdad/);
  });
});

// --- N1: repetición de 90 días --------------------------------------------------------------------------------------------

describe('N1: foto «como si hoy fuera el día X»', () => {
  it('solo días anteriores, sin lo que es en vivo, y el estado de la campaña de entonces', () => {
    const s = series(240, () => 40, () => 2);
    const paused: ChangeIn = { changeAt: new Date('2026-11-10T08:00:00Z'), userEmail: 'x@cliente.es', actorClass: 'cliente', clientType: null, resourceType: 'CAMPAIGN', campaignNativeId: '1', operation: 'UPDATE', changedFields: ['campaign.status'], newValue: { campaign: { status: 'ENABLED' } } };
    const h = input({ ...s, changes: [paused], hourlyThrough: 10, landing: [landing({ lastCheckOk: false, consecutiveFailures: 3 })] });
    const x = inputAt(h, '2026-11-01', utcDay);
    expect(x.today).toBe('2026-11-01');
    expect(x.daily.every((d) => d.day < '2026-11-01' && d.day >= addDays('2026-11-01', -210))).toBe(true);
    expect([...x.covered].every((d) => d < '2026-11-01')).toBe(true);
    expect(x.hourlyThrough).toBeNull();
    expect(x.landing[0]).toMatchObject({ lastCheckOk: null, consecutiveFailures: 0 });
    expect(x.changes).toEqual([]);
    // La activaron el 10/11: el 1/11 estaba pausada.
    expect(x.campaigns[0].status).toBe('PAUSED');
    expect(statusAt({ nativeId: '1', status: 'ENABLED' }, [])).toBe('ENABLED');
    expect(inputAt(h, '2026-11-20', utcDay).campaigns[0].status).toBe('ENABLED');
  });

  it('una racha a cero cuenta una vez (no cada día que sigue), con su ejemplo; siempre igual', () => {
    const s = series(240, () => 40, (_a, d) => (d >= '2026-11-10' ? 0 : 2));
    const h = input(s);
    const defs = replayDefs(utcDay).filter((d) => d.kind === 'medicion_rota');
    const r = replayAccount(h, defs, addDays(TODAY, -90), YESTERDAY, utcDay);
    const t = r.rules.medicion_rota!;
    expect(r.days).toBe(90);
    expect(t.episodes).toBe(1);
    // La cuenta entera a cero (2 leads al día): avisa el tercer día completo, una sola vez (pedido de Enric, 24 dic).
    expect(t.examples[0]?.day).toBe('2026-11-13');
    expect(t.parte).toBe(0);
    expect(t.interrupciones).toBe(1);
    expect(t.examples).toHaveLength(1);
    expect(t.examples[0].day > '2026-11-10').toBe(true);
    expect(t.findingDays).toBeGreaterThan(5);
    expect(replayAccount(h, defs, addDays(TODAY, -90), YESTERDAY, utcDay)).toEqual(r);
  });

  it('B1: un hallazgo que empieza en el parte y escala a interrupción cuenta esa interrupción (un solo episodio)', () => {
    // Regla de prueba: sospecha (parte) del 2026-11-01 al 03, alarma (interrupción) del 04 al 06, misma causa.
    const draft = (channel: 'parte' | 'interrupcion', level: string) => ({ kind: 'medicion_rota' as const, scope: 'cuenta' as const, campaignNativeId: null, causeKey: 'medicion:a:1', channel, recipient: 'gestor' as const, severity: 'alta' as never, fyi: false, title: `medición ${level}`, lines: [], data: { branch: 'cero', level }, exposure: null, confidence: 'alta' as const });
    const def = {
      kind: 'medicion_rota' as const,
      sources: [] as AdsSource[],
      windowDays: 0,
      cadence: 'diaria' as never,
      run: (a: AccountInput) => {
        const d = a.today;
        const findings = d >= '2026-11-01' && d <= '2026-11-03' ? [draft('parte', 'sospecha')] : d >= '2026-11-04' && d <= '2026-11-06' ? [draft('interrupcion', 'alarma')] : [];
        return { outcome: findings.length ? ('hallazgo' as never) : ('ok' as never), reason: null, findings, dataThrough: null };
      }
    };
    const r = replayAccount(input(), [def], '2026-10-28', '2026-11-10', utcDay).rules.medicion_rota!;
    expect(r.episodes).toBe(1);
    expect(r.parte).toBe(1);
    expect(r.interrupciones).toBe(1);
    expect(r.levels).toEqual({ 'cero · sospecha': 1, 'cero · alarma': 1 });
    expect(r.examples.map((e) => [e.day, e.channel])).toEqual([['2026-11-01', 'parte'], ['2026-11-04', 'interrupcion']]);
    // Al revés (de interrupción a parte) no suma nada más: ya interrumpió.
    const back = { ...def, run: (a: AccountInput) => { const d = a.today; const findings = d >= '2026-11-01' && d <= '2026-11-03' ? [draft('interrupcion', 'alarma')] : d >= '2026-11-04' && d <= '2026-11-06' ? [draft('parte', 'sospecha')] : []; return { outcome: (findings.length ? 'hallazgo' : 'ok') as never, reason: null, findings, dataThrough: null }; } };
    const rb = replayAccount(input(), [back], '2026-10-28', '2026-11-10', utcDay).rules.medicion_rota!;
    expect([rb.episodes, rb.parte, rb.interrupciones]).toEqual([1, 0, 1]);
  });

  it('veredicto por regla y carga por cuenta, con valores a mano', () => {
    const tally = (o: Partial<NonNullable<AccountReplay['rules']['medicion_rota']>>) => ({ checked: 90, unchecked: 0, findingDays: 0, episodes: 0, interrupciones: 0, parte: 0, levels: {}, examples: [], lastUnchecked: null, ...o });
    const acc = (rules: AccountReplay['rules']): AccountReplay => ({ accountId: 'a', name: 'A', from: '2026-08-27', to: YESTERDAY, days: 90, rules });
    // E7: 1 interrupción en 90 días de 1 cuenta = 0,33 al mes → por debajo de 0,34; 2 = 0,67 → ruidosa (antes, «lista»).
    const two = ruleVerdict('campana_parada_desbocada', [acc({ campana_parada_desbocada: tally({ episodes: 2, interrupciones: 2 }) })], {});
    expect(two.verdict).toBe('ruidosa');
    expect(two.interruptionsPerAccountMonth).toBeCloseTo(2 / 3, 6);
    // E7: sin ruido, pero con 90 días-cuenta la cota (3 / 3 meses = 1 al mes) supera 0,34 → «poca prueba», no «lista».
    const few = ruleVerdict('campana_parada_desbocada', [acc({ campana_parada_desbocada: tally({}) })], {});
    expect(few.verdict).toBe('poca_prueba');
    expect(few.upperBoundMonth).toBeCloseTo(1, 6);
    expect(few.text).toMatch(/como mucho 1,00 interrupciones por cuenta y mes/);
    // Con 2 cuentas y 90 días (180 días-cuenta) sigue sin poder afirmarse (cota 0,5); con 3 cuentas (270), sí: «lista».
    expect(ruleVerdict('campana_parada_desbocada', [acc({ campana_parada_desbocada: tally({}) }), acc({ campana_parada_desbocada: tally({}) })], {}).upperBoundMonth).toBeCloseTo(0.5, 6);
    const three = ruleVerdict('campana_parada_desbocada', [1, 2, 3].map(() => acc({ campana_parada_desbocada: tally({}) })), {});
    expect(three.verdict).toBe('lista');
    expect(three.upperBoundMonth).toBeCloseTo(3 / 9, 6);
    // E7: por debajo de 60 días comprobados, «sin datos».
    expect(ruleVerdict('campana_parada_desbocada', [acc({ campana_parada_desbocada: tally({ checked: 59 }) })], {}).verdict).toBe('sin_datos');
    // 13 del parte en 90 días = 1,01 a la semana → ruidosa.
    expect(ruleVerdict('medicion_rota', [acc({ medicion_rota: tally({ episodes: 13, parte: 13 }) })], {}).verdict).toBe('ruidosa');
    // Marcas: 2 falsas de 2 → ruidosa aunque salte poco.
    const ex = [{ id: 'x|1', day: '2026-11-01', title: 't', channel: 'parte' as const, level: 'cero', confidence: 'alta' }, { id: 'x|2', day: '2026-11-02', title: 't', channel: 'parte' as const, level: 'cero', confidence: 'alta' }];
    expect(ruleVerdict('medicion_rota', [acc({ medicion_rota: tally({ episodes: 2, parte: 2, examples: ex }) })], { 'x|1': 'falsa', 'x|2': 'falsa' }).verdict).toBe('ruidosa');
    // Sin días comprobados → sin datos; las de en vivo → no se puede repetir.
    expect(ruleVerdict('llamadas', [acc({ llamadas: tally({ checked: 0, unchecked: 90, lastUnchecked: 'sin llamadas' }) })], {}).verdict).toBe('sin_datos');
    expect(ruleVerdict('landing_caida', [], {}).verdict).toBe('no_se_puede');
    // Revisor: los días «sin datos para afirmar» no cuentan como comprobados en la repetición.
    const thin = series(240, () => 40, () => 0.2);
    const rt = replayAccount(input(thin), replayDefs(utcDay).filter((d) => d.kind === 'medicion_rota'), addDays(TODAY, -30), YESTERDAY, utcDay).rules.medicion_rota!;
    expect(rt.checked).toBe(0);
    expect(rt.unchecked).toBe(30);
    expect(rt.lastUnchecked).toMatch(/^sin datos para afirmar/);
    // Carga: 2 interrupciones y 20 del parte en 90 días → 0,67 al mes y 1,56 a la semana: dentro del objetivo.
    const load = accountLoad(acc({ campana_parada_desbocada: tally({ interrupciones: 2 }), medicion_rota: tally({ parte: 20 }) }));
    expect(load.interruptionsPerMonth).toBeCloseTo(2 / 3, 6);
    expect(load.partePerWeek).toBeCloseTo(20 / (90 / 7), 6);
    expect(load.ok).toBe(true);
  });
});

describe('N1 en modo simulado: salta donde hay escenario y no donde no lo hay', () => {
  // Foto de la cuenta simulada con 220 días (90 repetidos + 130 de los 210 de base) a partir de las respuestas del simulador.
  const NOW = new Date('2026-11-25T12:00:00Z');
  const today = zonedParts(NOW, 'Europe/Madrid').date;
  const from = addDays(today, -220);
  const to = addDays(today, -1);
  const q = (key: string): AdsQuery => ({ key: key as AdsQuery['key'], gaql: key, params: { from, to } });
  function simHistory(customerId: string): AccountInput {
    const daily: DailyIn[] = simQuery(customerId, q('campaign_daily'), NOW).map((r) => {
      const m = r.metrics as { costMicros: string; impressions: string; clicks: string; conversions: number };
      return { campaignNativeId: (r.campaign as { id: string }).id, day: (r.segments as { date: string }).date, cost: Number(m.costMicros) / 1e6, impressions: Number(m.impressions), clicks: Number(m.clicks), conversions: m.conversions };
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
    const c = simCrm(customerId, NOW);
    const covered = new Set<string>();
    for (let d = from; d <= to; d = addDays(d, 1)) covered.add(d);
    return input({ accountId: customerId, name: customerId, today, now: NOW, daily, conversions, actions, covered, crm: c ? { provider: 'simulado', health: 'sana', lastOkAt: NOW, lastError: null, dataFrom: c.dataFrom, completeThrough: c.completeThrough, days: c.days } : null });
  }
  const defs = replayDefs(utcDay).filter((d) => d.kind === 'medicion_rota');
  const run = (id: string) => replayAccount(simHistory(id), defs, addDays(today, -90), to, utcDay);

  it('Fontanería (formulario sin contar desde hace 8 días): salta la medición a cero, solo al final, y siempre igual', () => {
    const r = run('9990000002');
    const t = r.rules.medicion_rota!;
    const zero = t.examples.filter((e) => e.level.startsWith('cero'));
    expect(zero.length, JSON.stringify(t)).toBeGreaterThanOrEqual(1);
    for (const e of zero) expect(e.day >= addDays(today, -8)).toBe(true);
    expect(run('9990000002')).toEqual(r);
  });

  it('Reformas (formulario contado tres veces desde hace 7 días): salta la inflada, solo al final', () => {
    const t = run('9990000004').rules.medicion_rota!;
    const inflated = t.examples.filter((e) => e.level.startsWith('inflada'));
    expect(inflated.length, JSON.stringify(t)).toBeGreaterThanOrEqual(1);
    for (const e of t.examples) expect(e.day >= addDays(today, -8)).toBe(true);
  });

  it('las cuentas sin escenario de medición no saltan en 90 días', () => {
    for (const id of ['9990000001', '9990000003', '9990000005']) {
      const t = run(id).rules.medicion_rota!;
      expect(t.episodes, `${id}: ${JSON.stringify(t.examples)}`).toBe(0);
      // Cada día, o comprobado o «sin comprobar» (con pocas conversiones, «sin datos para afirmar» no cuenta como comprobado).
      expect(t.checked + t.unchecked).toBe(90);
      if (id !== '9990000005') expect(t.checked, id).toBeGreaterThan(0);
    }
  });
});
