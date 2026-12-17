// ADS-17-GA4 · embudo después del clic (LAN-07, T39). Todo con datos sintéticos: sin red, sin base de datos, sin Google.
//  - Privacidad: rutas sin dominio, parámetros, correos, teléfonos ni tokens; filas pequeñas agrupadas.
//  - Peticiones: landingPagePlusQueryString, canal «Paid Search», form_start y form_submit separados.
//  - Paginación: offset/limit con rowCount, página corta, tope (truncado), umbrales y muestreo.
//  - Degradación: sin función de informes, error de Analytics, dato roto, sin sesiones, sin eventos: nunca rompe el plan.
//  - Diagnóstico: un caso por paso del embudo; nada de propuestas con predicción ni envío de formularios.
//  - Simulación: el runReport falso recorre el mismo camino que el real.
import { describe, expect, it } from 'vitest';
import { FUNNEL_RULES, GA4_PROPERTY_PATTERN, adsByPath, asFunnelData, buildFunnelData, fetchAllPages, fetchFunnel, formEventsRequest, funnelErrorDetail, funnelDiagnosis, funnelFindings, reportRunnerOf, sanitizePath, sensitiveSegment, sessionsRequest, simFunnelRows, simGa4ReportRunner, SIM_GA4_PROPERTY, type FunnelData, type Ga4ReportRequest, type Ga4ReportResponse } from '@/lib/ads/funnel';
import { runPlan, type PlanInput } from '@/lib/ads/plan-rules';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/thresholds';
import { addDays } from '@/lib/ads/rules';

const TODAY = '2026-12-17';
const FROM = addDays(TODAY, -90);
const TO = addDays(TODAY, -1);
const slot = <T,>(rows: T) => ({ ok: true, error: null, syncedAt: new Date(`${TODAY}T08:00:00Z`), rows });
const PII = /@|gclid|example\.com|email|tel=|600000|persona/i;

type R = { dims: string[]; metrics: number[] };
const resp = (rows: R[], extra: Partial<Ga4ReportResponse> = {}): Ga4ReportResponse => ({ rowCount: rows.length, rows: rows.map((r) => ({ dimensionValues: r.dims.map((value) => ({ value })), metricValues: r.metrics.map((m) => ({ value: String(m) })) })), ...extra });
const paged = (rows: R[], extra: Partial<Ga4ReportResponse> = {}) => ({ rows: resp(rows, extra).rows!, truncated: false, thresholded: false, sampled: false, otherRow: false });

function data(pages: Partial<FunnelData['pages'][number]>[], x: Partial<FunnelData> = {}): FunnelData {
  const ps = pages.map((p) => ({ path: '/', sessions: 0, formStart: 0, formSubmit: 0, formStartEvents: 0, formSubmitEvents: 0, ...p }));
  return { version: 1, from: FROM, to: TO, pages: ps, otherSessions: 0, totalSessions: ps.reduce((s, p) => s + p.sessions, 0), seen: { form_start: true, form_submit: true }, quality: { truncated: false, thresholded: false, sampled: false, otherRow: false }, ...x };
}

/** Cuenta inventada (mismo patrón que ads-planificacion.test.ts), con volumen suficiente para que LAN-07 no se apague. */
function baseInput(x: Partial<PlanInput> = {}): PlanInput {
  const daily: PlanInput['daily'] = [];
  for (let i = 1; i <= 120; i++) {
    const day = addDays(TODAY, -i);
    daily.push({ campaignNativeId: '1', day, cost: 40, impressions: 800, clicks: 20, conversions: 1, is: 0.5, budgetLost: 0.02, rankLost: 0.2 });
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
    ficha: { brands: ['Clínica Prueba'], competitors: [], zoneText: 'Madrid', phones: ['910 000 009'], hours: 'L-V 9:00-18:00', sector: 'Fontanería', services: 'Urgencias', notOffered: [], local: true },
    campaigns: [{ nativeId: '1', name: 'Búsqueda', status: 'ENABLED', channelType: 'SEARCH', biddingStrategyType: 'MAXIMIZE_CONVERSIONS', biddingStrategyNativeId: null, targetCpa: null, brand: false }],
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
    sector: { key: 'fontaneria', cell: null, peers: 1, own: null },
    memory: new Map(),
    ...x
  };
}
const lan07 = (items: ReturnType<typeof runPlan>['items']) => items.filter((i) => i.capability === 'LAN-07');

describe('ADS-17-GA4 · privacidad de las rutas', () => {
  it('quita dominio, parámetros y fragmento, y normaliza', () => {
    expect(sanitizePath('https://www.cliente.es/Implantes/?gclid=abc&email=a%40b.com#form')).toBe('/implantes');
    expect(sanitizePath('/contacto?tel=600111222&name=Ana')).toBe('/contacto');
    expect(sanitizePath('/')).toBe('/');
    expect(sanitizePath('servicios/urgencias/')).toBe('/servicios/urgencias');
  });
  it('sustituye tramos con aspecto de dato personal o identificador por «:id»', () => {
    expect(sanitizePath('/gracias/ana%40correo.com')).toBe('/gracias/:id');
    expect(sanitizePath('/pedido/12345678/ok')).toBe('/pedido/:id/ok');
    expect(sanitizePath('/r/550e8400-e29b-41d4-a716-446655440000')).toBe('/r/:id');
    expect(sanitizePath('/t/aZ9kQ2mP7xL4vB8nR1sT6yU3wE5')).toBe('/t/:id');
    expect(sensitiveSegment('implantes-dentales-bilbao')).toBe(false);
    expect(sensitiveSegment('oferta-2026')).toBe(false);
  });
  it('quita datos personales de los tramos aunque vengan codificados, como «clave=valor» o como token', () => {
    const cases: [string, string][] = [
      ['/gracias/ana@x.es', '/gracias/:id'],
      ['/gracias/ANA%40X.ES', '/gracias/:id'],
      ['/gracias/ana%2540x.es', '/gracias/:id'],
      ['/gracias/ana%252540x.es', '/gracias/:id'],
      ['/alta/token=abc123', '/alta/:id'],
      ['/alta/token%3Dabc', '/alta/:id'],
      ['/alta;jsessionid=XYZ', '/:id'],
      ['/c/token:s3cr3t/ok', '/c/:id/ok'],
      ['/c/Email:ana', '/c/:id'],
      ['/v/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma', '/v/:id'],
      ['/a%2Fana%40x.es/b', '/:id/b'],
      ['/a%3Fq%3D1/b', '/:id/b'],
      ['/x/a%20b', '/x/:id'],
      ['/x/%E0%A4%A', '/x/:id'],
      ['/tel/+34600111222', '/tel/:id'],
      ['/dni/12345678Z', '/dni/:id'],
      ['/reparaci%C3%B3n/urgente', '/reparación/urgente']
    ];
    for (const [raw, want] of cases) expect([raw, sanitizePath(raw)]).toEqual([raw, want]);
    for (const [raw] of cases) expect(sanitizePath(raw)).not.toMatch(/@|%|=|;|ana|abc|s3cr3t|eyJ|600111222|12345678/i);
  });
  it('no confunde rutas normales con datos personales y es idempotente', () => {
    for (const seg of ['email-marketing', 'codigo-postal', 'wiki:portada', 'tarifas-2026', 'Presupuesto', ':id']) expect([seg, sensitiveSegment(seg)]).toEqual([seg, false]);
    for (const raw of ['/gracias/ana%2540x.es', '/Implantes/Madrid', '/alta;sid=1', '/:id/b', `/${'seccion/'.repeat(30)}ana@x.es`]) {
      const once = sanitizePath(raw);
      expect(sanitizePath(once)).toBe(once);
    }
  });
  it('al recortar una ruta larga no deja medio tramo', () => {
    const p = sanitizePath(`/${'seccion/'.repeat(30)}fin`)!;
    expect(p.length).toBeLessThanOrEqual(FUNNEL_RULES.maxPathLength);
    expect(p.endsWith('/seccion')).toBe(true);
  });
  it('sin ruta útil devuelve null', () => {
    for (const v of ['', null, undefined, '(not set)', '(other)', 'texto con espacios']) expect(sanitizePath(v as string)).toBeNull();
  });
  it('la ruta no pasa del largo máximo', () => {
    expect(sanitizePath(`/${'a'.repeat(400)}`)!.length).toBeLessThanOrEqual(FUNNEL_RULES.maxPathLength);
  });
});

describe('ADS-17-GA4 · peticiones a GA4', () => {
  it('sesiones por landingPagePlusQueryString, solo Búsqueda de pago, con offset y limit', () => {
    const r = sessionsRequest(FROM, TO, 4000, 2000);
    expect(r.dimensions).toEqual([{ name: 'landingPagePlusQueryString' }]);
    expect(r.metrics).toEqual([{ name: 'sessions' }]);
    expect(JSON.stringify(r.dimensionFilter)).toContain('"sessionDefaultChannelGroup"');
    expect(JSON.stringify(r.dimensionFilter)).toContain('"Paid Search"');
    expect(r.offset).toBe(4000);
    expect(r.limit).toBe(2000);
    expect(r.dateRanges).toEqual([{ startDate: FROM, endDate: TO }]);
  });
  it('form_start y form_submit por separado, con el mismo filtro de canal', () => {
    const r = formEventsRequest(FROM, TO);
    expect(r.dimensions.map((d) => d.name)).toEqual(['landingPagePlusQueryString', 'eventName']);
    expect(r.metrics.map((m) => m.name)).toEqual(['sessions', 'eventCount']);
    const f = JSON.stringify(r.dimensionFilter);
    expect(f).toContain('"form_start"');
    expect(f).toContain('"form_submit"');
    expect(f).toContain('"Paid Search"');
    expect(f).not.toContain('generate_lead');
  });
});

describe('ADS-17-GA4 · paginación', () => {
  it('recorre las páginas hasta rowCount', async () => {
    const all: R[] = Array.from({ length: 5 }, (_, i) => ({ dims: [`/p${i}`], metrics: [100 - i] }));
    const calls: number[] = [];
    const r = await fetchAllPages(async (offset, limit) => {
      calls.push(offset);
      return resp(all.slice(offset, offset + limit), { rowCount: all.length });
    }, 2, 10);
    expect(calls).toEqual([0, 2, 4]);
    expect(r.rows).toHaveLength(5);
    expect(r.truncated).toBe(false);
  });
  it('se para si rowCount ya se alcanzó aunque la página venga llena', async () => {
    const calls: number[] = [];
    await fetchAllPages(async (offset) => {
      calls.push(offset);
      return resp([{ dims: ['/a'], metrics: [1] }, { dims: ['/b'], metrics: [1] }], { rowCount: 2 });
    }, 2, 10);
    expect(calls).toEqual([0]);
  });
  it('marca truncado en el tope de páginas y recoge umbrales, muestreo y «(other)»', async () => {
    const r = await fetchAllPages(async () => resp([{ dims: ['/a'], metrics: [1] }, { dims: ['/b'], metrics: [1] }], { rowCount: 999, metadata: { subjectToThresholding: true, samplingMetadatas: [{}], dataLossFromOtherRow: true } }), 2, 3);
    expect(r.rows).toHaveLength(6);
    expect(r).toMatchObject({ truncated: true, thresholded: true, sampled: true, otherRow: true });
  });
  it('una respuesta vacía o rara no rompe', async () => {
    const r = await fetchAllPages(async () => ({}) as Ga4ReportResponse);
    expect(r.rows).toEqual([]);
  });
});

describe('ADS-17-GA4 · lectura y agregado', () => {
  it('agrega por ruta saneada, separa form_start y form_submit y agrupa lo pequeño', () => {
    const d = buildFunnelData(
      FROM,
      TO,
      paged([
        { dims: ['/implantes?gclid=X1&email=a%40b.com'], metrics: [120] },
        { dims: ['/implantes?gclid=X2'], metrics: [80] },
        { dims: ['/pequena'], metrics: [FUNNEL_RULES.minSessionsPerPage - 1] },
        { dims: ['(not set)'], metrics: [5] }
      ]),
      paged([
        { dims: ['/implantes?gclid=X1&email=a%40b.com', 'form_start'], metrics: [40, 55] },
        { dims: ['/implantes?gclid=X1&email=a%40b.com', 'form_submit'], metrics: [10, 12] },
        { dims: ['/pequena', 'form_submit'], metrics: [1, 1] },
        { dims: ['/implantes', 'page_view'], metrics: [999, 999] }
      ])
    );
    expect(d.pages).toEqual([{ path: '/implantes', sessions: 200, formStart: 40, formSubmit: 10, formStartEvents: 55, formSubmitEvents: 12 }]);
    expect(d.otherSessions).toBe(FUNNEL_RULES.minSessionsPerPage - 1 + 5);
    expect(d.totalSessions).toBe(200 + d.otherSessions);
    expect(d.seen).toEqual({ form_start: true, form_submit: true });
    expect(JSON.stringify(d)).not.toMatch(PII);
  });
  it('sin sesiones con el evento usa el número de eventos acotado a las sesiones', () => {
    const d = buildFunnelData(FROM, TO, paged([{ dims: ['/a'], metrics: [20] }]), paged([{ dims: ['/a', 'form_start'], metrics: [0, 50] }]));
    expect(d.pages[0].formStart).toBe(20);
  });
  it('lo guardado se lee con desconfianza y se vuelve a sanear', () => {
    expect(asFunnelData(null)).toBeNull();
    expect(asFunnelData([])).toBeNull();
    expect(asFunnelData({ version: 2, pages: [] })).toBeNull();
    const d = asFunnelData({ version: 1, from: FROM, to: TO, pages: [{ path: '/x?email=a%40b.com', sessions: 'mucho', formStart: -3 }, 'basura'], seen: { form_start: 'sí' } });
    expect(d!.pages).toEqual([{ path: '/x', sessions: 0, formStart: 0, formSubmit: 0, formStartEvents: 0, formSubmitEvents: 0 }]);
    expect(d!.seen).toEqual({ form_start: false, form_submit: false });
  });
});

describe('ADS-17-GA4 · descarga, aislamiento y errores', () => {
  it('pasa a la función el tenant y la propiedad exactos, y nada más', async () => {
    const seen: { tenant: string; prop: string; req: Ga4ReportRequest }[] = [];
    const r = await fetchFunnel(async (tenant, prop, req) => {
      seen.push({ tenant, prop, req });
      return resp([]);
    }, 'tenant-A', 'properties/123456', FROM, TO);
    expect(r.ok).toBe(true);
    expect(seen).toHaveLength(2);
    expect(new Set(seen.map((s) => `${s.tenant}|${s.prop}`))).toEqual(new Set(['tenant-A|properties/123456']));
  });
  it('propiedad o periodo no válidos: no llama a Analytics', async () => {
    let calls = 0;
    const run = async () => {
      calls++;
      return resp([]);
    };
    expect((await fetchFunnel(run, 't', 'UA-1234-1', FROM, TO)).ok).toBe(false);
    expect((await fetchFunnel(run, '', 'properties/123456', FROM, TO)).ok).toBe(false);
    expect((await fetchFunnel(run, 't', 'properties/123456', TO, FROM)).ok).toBe(false);
    expect(calls).toBe(0);
  });
  it('un fallo de Analytics da un motivo genérico; el detalle va aparte y no al mensaje público', async () => {
    const r = await fetchFunnel(async () => {
      throw new Error('Google (403): token ya29.SECRETO denegado');
    }, 't', 'properties/123456', FROM, TO);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).not.toMatch(/SECRETO|ya29|403/);
    expect(r.detail).toContain('403');
    expect(r.detail).not.toMatch(/SECRETO|ya29|token|denegado/);
  });
  it('el detalle es un resumen de lista cerrada: código, estado, red o tiempo; nunca el mensaje', () => {
    expect(funnelErrorDetail(new Error('Google (500): Authorization: Bearer ya29.X'))).toBe('Analytics (embudo): HTTP 500');
    expect(funnelErrorDetail(new Error('UNAVAILABLE: backend ana@x.es'))).toBe('Analytics (embudo): UNAVAILABLE');
    expect(funnelErrorDetail(new Error('Informe de Analytics no autorizado: propiedad no válida'))).toBe('Analytics (embudo): informe no autorizado por la fuente de Analytics');
    expect(funnelErrorDetail(Object.assign(new Error('The operation was aborted ana@x.es'), { name: 'AbortError' }))).toBe('Analytics (embudo): tiempo agotado');
    expect(funnelErrorDetail(new TypeError('fetch failed https://x.es/?token=1'))).toBe('Analytics (embudo): fallo de red');
    expect(funnelErrorDetail('cadena con secreto sk-123')).toBe('Analytics (embudo): error sin código reconocido');
    expect(funnelErrorDetail({ message: 'objeto raro 403' })).toBe('Analytics (embudo): error sin código reconocido');
    expect(funnelErrorDetail(new Error('propiedad 123456789 sin cifras de error'))).toBe('Analytics (embudo): error sin código reconocido');
  });
  it('propiedad: de 5 a 20 cifras, como la fuente del núcleo', async () => {
    let calls = 0;
    const run = async () => {
      calls++;
      return resp([]);
    };
    expect(GA4_PROPERTY_PATTERN.source).toBe('^properties\\/\\d{5,20}$');
    expect((await fetchFunnel(run, 't', `properties/${'7'.repeat(20)}`, FROM, TO)).ok).toBe(true);
    expect(calls).toBe(2);
    for (const p of [`properties/${'7'.repeat(21)}`, 'properties/1234', 'properties/123456/x', 42 as unknown as string]) {
      const r = await fetchFunnel(run, 't', p, FROM, TO);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.detail).toBeUndefined();
    }
    expect(calls).toBe(2);
  });
  it('reportRunnerOf: sin función de informes no hay embudo; con ella, pasa la fuente «ga4» y el tenant', async () => {
    expect(reportRunnerOf(undefined)).toBeNull();
    expect(reportRunnerOf({ provider: 'google' })).toBeNull();
    expect(reportRunnerOf({ runReport: 'no' })).toBeNull();
    const got: unknown[][] = [];
    const run = reportRunnerOf({ runReport: async (...args: unknown[]) => (got.push(args), resp([])) })!;
    await run('tenant-B', 'properties/987654', sessionsRequest(FROM, TO));
    expect(got[0].slice(0, 3)).toEqual(['tenant-B', 'ga4', 'properties/987654']);
  });
});

describe('ADS-17-GA4 · diagnóstico (LAN-07)', () => {
  const ads = (rows: { url: string; clicks: number; cost: number; conversions: number }[]) => slot(rows);
  it('cada paso del embudo, por separado', () => {
    const d = data([
      { path: '/perdida', sessions: 60 },
      { path: '/blog', sessions: 300, formStart: 1 },
      { path: '/abandono', sessions: 400, formStart: 100, formSubmit: 10 },
      { path: '/medicion', sessions: 400, formStart: 90, formSubmit: 60 },
      { path: '/sana', sessions: 500, formStart: 100, formSubmit: 70 }
    ]);
    const map = adsByPath([
      { url: 'https://c.es/perdida?x=1', clicks: 300, cost: 500, conversions: 2 },
      { url: 'https://c.es/blog', clicks: 320, cost: 400, conversions: 0 },
      { url: 'https://c.es/abandono', clicks: 420, cost: 300, conversions: 9 },
      { url: 'https://c.es/medicion', clicks: 420, cost: 200, conversions: 5 },
      { url: 'https://c.es/sana', clicks: 520, cost: 100, conversions: 60 }
    ]);
    const f = funnelFindings(d, map);
    expect(f.map((x) => `${x.path}:${x.step}`)).toEqual(['/perdida:clic_sesion', '/blog:inicio', '/abandono:abandono', '/medicion:medicion']);
  });
  it('sin datos o con error: «sin comprobar», nunca rompe', () => {
    expect(funnelDiagnosis({ data: {} })[0]).toMatchObject({ capability: 'LAN-07', status: 'no_comprobado' });
    const err = funnelDiagnosis({ data: { embudo: { ok: false, error: 'la fuente de Analytics del núcleo aún no ofrece informes por página de destino', syncedAt: new Date(), rows: null } } });
    expect(err[0].status).toBe('no_comprobado');
    expect(err[0].lines[0]).toContain('aún no ofrece');
    expect(funnelDiagnosis({ data: { embudo: slot('basura' as unknown as FunnelData) } })[0].status).toBe('no_comprobado');
  });
  it('Ads con clics y Analytics sin sesiones de pago: vinculación o etiquetado', () => {
    const r = funnelDiagnosis({ data: { embudo: slot(data([])), paginas: ads([{ url: 'https://c.es/a', clicks: 200, cost: 100, conversions: 1 }]) } });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'mal', kind: 'evidencia', actionKey: 'embudo_vinculacion' });
    const none = funnelDiagnosis({ data: { embudo: slot(data([])) } });
    expect(none[0].status).toBe('no_comprobado');
  });
  it('sin form_start ni form_submit: lo dice y sigue comparando clics y sesiones', () => {
    const r = funnelDiagnosis({ data: { embudo: slot(data([{ path: '/a', sessions: 40 }], { seen: { form_start: false, form_submit: false } })), paginas: ads([{ url: 'https://c.es/a', clicks: 200, cost: 90, conversions: 1 }]) } });
    expect(r.some((i) => i.status === 'no_comprobado' && /form_start ni form_submit/.test(i.title))).toBe(true);
    expect(r.some((i) => i.status === 'mal' && /clics que no llegan a sesión/.test(i.title))).toBe(true);
  });
  it('sin páginas de Ads: avisa de lo que no puede comparar y mira el formulario igual', () => {
    const r = funnelDiagnosis({ data: { embudo: slot(data([{ path: '/x', sessions: 300, formStart: 80, formSubmit: 5 }, { path: '/y', sessions: 300, formStart: 80, formSubmit: 60 }])) } });
    const bad = r.find((i) => i.status === 'mal')!;
    expect(bad.title).toContain('/x');
    expect(bad.lines.join(' ')).toContain('Sin las páginas de destino de Ads');
  });
  it('advierte de umbrales, muestreo y truncado', () => {
    const r = funnelDiagnosis({ data: { embudo: slot(data([{ path: '/x', sessions: 50 }], { quality: { truncated: true, thresholded: true, sampled: true, otherRow: false } })) } });
    const txt = r.flatMap((i) => i.lines).join(' ');
    expect(txt).toContain('umbrales de privacidad');
    expect(txt).toContain('muestreados');
    expect(txt).toContain('Informe incompleto');
  });
  it('nunca propone cambios con predicción ni automatiza: tareas y evidencias R0/R1', () => {
    const pages = Array.from({ length: 8 }, (_, i) => ({ path: `/p${i}`, sessions: 300, formStart: 100, formSubmit: 5 }));
    const r = funnelDiagnosis({ data: { embudo: slot(data([...pages, { path: '/ok', sessions: 3000, formStart: 600, formSubmit: 500 }])) } });
    expect(r.every((i) => i.kind !== 'propuesta' && i.prediction === null && (i.risk === 'R0' || i.risk === 'R1'))).toBe(true);
    expect(r.filter((i) => i.status === 'mal')).toHaveLength(FUNNEL_RULES.maxItems);
    expect(r.some((i) => /página\(s\) más con señales/.test(i.title))).toBe(true);
    expect(r.flatMap((i) => i.todo).join(' ')).toContain('no envía formularios');
  });
  it('todo sano: un solo «bien»', () => {
    const r = funnelDiagnosis({ data: { embudo: slot(data([{ path: '/a', sessions: 300, formStart: 60, formSubmit: 40 }])), paginas: ads([{ url: 'https://c.es/a', clicks: 320, cost: 100, conversions: 40 }]) } });
    expect(r.map((i) => i.status)).toEqual(['bien']);
  });
});

describe('ADS-17-GA4 · dentro de la planificación', () => {
  it('runPlan saca LAN-07 real con el embudo y no rompe con un dato roto', () => {
    const ok = lan07(runPlan(baseInput({ data: { embudo: slot(data([{ path: '/a', sessions: 300, formStart: 80, formSubmit: 5 }, { path: '/b', sessions: 300, formStart: 80, formSubmit: 60 }])) } })).items);
    expect(ok.some((i) => i.status === 'mal' && i.kind === 'tarea')).toBe(true);
    const broken = lan07(runPlan(baseInput({ data: { embudo: { ok: true, error: null, syncedAt: new Date(), rows: { version: 1, pages: 7 } as unknown as FunnelData } } })).items);
    expect(broken.map((i) => i.status)).toEqual(['no_comprobado']);
  });
  it('sigue apagada por volumen en cuentas pequeñas (sin encender) y se puede encender', () => {
    const small = baseInput({ daily: [], covered: new Set(), data: { embudo: slot(data([{ path: '/a', sessions: 300, formStart: 80, formSubmit: 5 }])) } });
    expect(lan07(runPlan(small).items).map((i) => i.status)).toEqual(['apagada']);
    expect(lan07(runPlan({ ...small, lowVolumeOn: new Set(['LAN-07']) }).items).some((i) => i.status === 'mal')).toBe(true);
  });
});

describe('ADS-17-GA4 · simulación', () => {
  const pages = (prefix: string) => [
    { url: `https://${prefix}.example/servicio`, clicks: 600, conversions: 30 },
    { url: `https://${prefix}.example/otro`, clicks: 400, conversions: 20 },
    { url: `https://${prefix}.example/blog/consejos`, clicks: 160, conversions: 0 }
  ];
  const caseOf = async (id: string, prefix: string) => {
    const r = await fetchFunnel(simGa4ReportRunner(id, pages(prefix)), 'tenant-sim', SIM_GA4_PROPERTY, FROM, TO);
    if (!r.ok) throw new Error(r.error);
    const ads = slot(pages(prefix).map((p) => ({ ...p, cost: p.clicks })));
    return { data: r.data, items: funnelDiagnosis({ data: { embudo: slot(r.data), paginas: ads } }) };
  };
  it('el GA4 simulado pagina como el real', async () => {
    const run = simGa4ReportRunner('9990000002', pages('sim2'));
    const r = await fetchAllPages((o, l) => run('t', SIM_GA4_PROPERTY, sessionsRequest(FROM, TO, o, l)), 2, 10);
    expect(r.rows).toHaveLength(simFunnelRows('9990000002', pages('sim2')).sessions.length);
  });
  it('un caso por cuenta simulada, sin datos personales en lo guardado', async () => {
    const steps = async (id: string, p: string) => (await caseOf(id, p)).items.filter((i) => i.status === 'mal').flatMap((i) => (i.data.steps as string[]) ?? []);
    expect(await steps('9990000001', 'sim1')).toContain('inicio');
    expect(await steps('9990000002', 'sim2')).toContain('abandono');
    expect(await steps('9990000003', 'sim3')).toContain('medicion');
    expect(await steps('9990000004', 'sim4')).toContain('clic_sesion');
    const five = await caseOf('9990000005', 'sim5');
    expect(five.items.some((i) => /form_start ni form_submit/.test(i.title))).toBe(true);
    for (const [id, p] of [['9990000001', 'sim1'], ['9990000003', 'sim3']]) {
      const { data: d } = await caseOf(id, p);
      expect(JSON.stringify(d)).not.toMatch(PII);
      expect(d.otherSessions).toBeGreaterThan(0); // la fila «(not set)» se agrupa, no se pierde
    }
  });
});
