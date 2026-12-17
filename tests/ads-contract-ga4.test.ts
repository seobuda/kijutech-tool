// ADS-17-CONTRACT (17 dic 2026): pruebas de contrato entre el embudo de Ads (lib/ads/funnel/report.ts) y el constructor
// real del informe de Analytics de la fuente del núcleo (lib/agentes/metrics.ts). Sin red: gapiFetch está simulado por un
// «Google falso» que solo lee el cuerpo YA reconstruido por la fuente (no la petición original del embudo), y fetch global
// está vigilado para comprobar que nadie sale a internet. Datos sintéticos, sin clientes reales ni secretos.
//  - Contrato: toda petición que genera el embudo (cada página de cada informe) la acepta el constructor sin cambiarla.
//  - Filtros: canal «Paid Search» y form_start/form_submit dentro de las listas y topes autorizados; sin regex.
//  - Paginación: offset/limit dentro de la ventana, rowCount, página corta, tope (truncado) y respuestas de más.
//  - Privacidad: parámetros con correo, teléfono, gclid o token, dominio, fragmento y datos personales en la ruta.
//  - Aislamiento: cada tenant usa su propia autenticación y solo ve sus filas.
//  - Excepciones: errores de Google, respuestas rotas, propiedad que el embudo acepta y la fuente no.
//  - Diagnóstico: los datos saneados producen el paso correcto del embudo, sin PII en lo que ve el navegador.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { gapiFetch } = vi.hoisted(() => ({ gapiFetch: vi.fn() }));
vi.mock('@/lib/agentes/integrations', () => ({ gapiFetch, isConnected: vi.fn(async () => true) }));

import { GA4_REPORT_DIMENSIONS, GA4_REPORT_LIMITS, GA4_REPORT_METRICS, GOOGLE_METRIC_SOURCE, buildGa4ReportRequest, normalizeGoogleProperty, sanitizeGa4Report, sensitivePathSegment, stripQuery } from '@/lib/agentes/metrics';
import { FORM_EVENTS, FUNNEL_RULES, GA4_PROPERTY_PATTERN, PAID_SEARCH_CHANNEL, fetchFunnel, formEventsRequest, funnelDiagnosis, reportRunnerOf, sensitiveSegment, sessionsRequest, type FunnelData, type Ga4ReportRequest } from '@/lib/ads/funnel';
import type { PlanInput } from '@/lib/ads/plan-rules';

const PROP = 'properties/123456789';
const FROM = '2026-09-18';
const TO = '2026-12-16';
const URL_OK = 'https://analyticsdata.googleapis.com/v1beta/properties/123456789:runReport';
/** Cualquier rastro de dato personal o de los parámetros/dominios sintéticos de abajo (la palabra «gclid» sola sí
 *  aparece en los consejos de medición; su valor «gclid=…» no). */
const PII = /@|%40|gclid=|Cj0KCQ|email|tel=|\+34|600111222|a1b2c3d4|cliente-ficticio|utm_|#|\?/i;

type Row = { dims: string[]; metrics: (number | string)[] };
type Dataset = { sessions: Row[]; events: Row[]; extra?: Record<string, unknown> };
type Body = { dimensions: { name: string }[]; offset: number; limit: number };

/**
 * Google falso: responde según el cuerpo que la fuente envía de verdad (dimensiones, offset, limit) y por tenant.
 * Devuelve campos de más (cuotas, cabeceras, moneda) y, si se pide, más filas que «limit», como haría un servidor raro.
 */
function fakeGoogle(byTenant: Record<string, Dataset>, opts: { overfill?: number } = {}) {
  gapiFetch.mockImplementation(async (tenant: string, url: string, body: Body) => {
    const ds = byTenant[tenant];
    if (!ds) throw new Error(`403 PERMISSION_DENIED tenant ${tenant}`);
    expect(url).toBe(URL_OK);
    const isEvents = body.dimensions.some((d) => d.name === 'eventName');
    const all = isEvents ? ds.events : ds.sessions;
    const slice = all.slice(body.offset, body.offset + body.limit + (opts.overfill ?? 0));
    return {
      kind: 'analyticsData#runReport',
      dimensionHeaders: body.dimensions,
      propertyQuota: { tokensPerDay: { consumed: 3, remaining: 199997 } },
      rowCount: all.length,
      rows: slice.map((r) => ({ dimensionValues: r.dims.map((value) => ({ value, oneValue: value })), metricValues: r.metrics.map((m) => ({ value: String(m) })) })),
      metadata: { currencyCode: 'EUR', timeZone: 'Europe/Madrid', ...(ds.extra ?? {}) }
    };
  });
}

const runner = () => reportRunnerOf(GOOGLE_METRIC_SOURCE)!;
const slot = <T,>(rows: T, ok = true, error: string | null = null) => ({ ok, error, syncedAt: new Date('2026-12-17T08:00:00Z'), rows });
const diag = (embudo: FunnelData | null, paginas?: { url: string; clicks: number; cost: number; conversions: number }[]) =>
  funnelDiagnosis({ data: { embudo: slot(embudo), ...(paginas ? { paginas: slot(paginas) } : {}) } } as unknown as Pick<PlanInput, 'data'>);

/** Cuenta sintética: una landing con abandono del formulario, PII en parámetros y en la ruta, filas pequeñas y «(not set)». */
const SYNTH: Dataset = {
  sessions: [
    { dims: ['/presupuesto?gclid=Cj0KCQiA_SIM123&email=ana.sim%40example.com'], metrics: [250] },
    { dims: ['https://www.cliente-ficticio.es/Presupuesto/?tel=+34600111222#formulario'], metrics: [150] },
    { dims: ['/gracias/ana.perez@correo.es?utm_source=google'], metrics: [30] },
    { dims: ['/pedido/600111222'], metrics: [20] },
    { dims: ['/contacto%3Femail%3Dluis%40example.com'], metrics: [15] },
    { dims: ['/reset/a1b2c3d4e5f6a7b8c9d0e1f2'], metrics: [12] },
    { dims: ['(not set)'], metrics: [7] },
    { dims: ['/blog/pequena?email=x%40y.es'], metrics: [5] },
    { dims: ['/roto'], metrics: ['NaN'] },
    { dims: ['/negativo'], metrics: [-40] }
  ],
  events: [
    { dims: ['/presupuesto?gclid=Cj0KCQiA_SIM123&email=ana.sim%40example.com', 'form_start'], metrics: [100, 120] },
    { dims: ['https://www.cliente-ficticio.es/Presupuesto/?tel=+34600111222#formulario', 'form_submit'], metrics: [10, 11] },
    // Un evento que no es del embudo (no debería llegar, pero si llega no cuenta) y una página sin sesiones de pago.
    { dims: ['/presupuesto', 'page_view'], metrics: [999, 999] },
    { dims: ['/fantasma?email=z%40z.es', 'form_submit'], metrics: [50, 50] }
  ]
};

const fetchSpy = vi.spyOn(globalThis, 'fetch');
beforeEach(() => {
  gapiFetch.mockReset();
  fetchSpy.mockClear();
  fetchSpy.mockImplementation(async () => {
    throw new Error('red prohibida en pruebas de contrato');
  });
});
afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
});
afterAll(() => {
  fetchSpy.mockRestore();
});

describe('Contrato embudo ↔ fuente GA4 · peticiones (ADS-17-CONTRACT)', () => {
  const pages = Array.from({ length: FUNNEL_RULES.maxPages }, (_, i) => i * FUNNEL_RULES.pageSize);

  it('los topes del embudo caben en los de la fuente (filas por página y ventana total)', () => {
    expect(FUNNEL_RULES.pageSize).toBeLessThanOrEqual(GA4_REPORT_LIMITS.maxRowsPerPage);
    expect(FUNNEL_RULES.pageSize * FUNNEL_RULES.maxPages).toBeLessThanOrEqual(GA4_REPORT_LIMITS.maxWindow);
    expect(FORM_EVENTS.length).toBeLessThanOrEqual(GA4_REPORT_LIMITS.maxInList);
  });

  it('cada página de los dos informes se acepta y se reconstruye idéntica (nada se cae en silencio)', () => {
    for (const offset of pages)
      for (const req of [sessionsRequest(FROM, TO, offset), formEventsRequest(FROM, TO, offset)]) {
        const q = buildGa4ReportRequest(PROP, req);
        expect(q.url).toBe(URL_OK);
        expect(q.body).toEqual(JSON.parse(JSON.stringify(req)));
        expect(q.limit).toBe(FUNNEL_RULES.pageSize);
        expect(q.dimensions).toEqual(req.dimensions.map((d) => d.name));
        expect(q.metrics).toEqual(req.metrics.map((m) => m.name));
      }
  });

  it('dimensiones, métricas, filtros y orden del embudo están en las listas autorizadas, sin regex', () => {
    const leaves: Record<string, unknown>[] = [];
    const walk = (f: unknown): void => {
      const o = f as Record<string, unknown>;
      if (o.filter) leaves.push(o.filter as Record<string, unknown>);
      for (const k of ['andGroup', 'orGroup'] as const) if (o[k]) (o[k] as { expressions: unknown[] }).expressions.forEach(walk);
      if (o.notExpression) walk(o.notExpression);
    };
    for (const req of [sessionsRequest(FROM, TO), formEventsRequest(FROM, TO)]) {
      for (const d of req.dimensions) expect(GA4_REPORT_DIMENSIONS).toContain(d.name);
      for (const m of req.metrics) expect(GA4_REPORT_METRICS).toContain(m.name);
      walk(req.dimensionFilter);
    }
    expect(leaves.length).toBeGreaterThan(0);
    for (const l of leaves) {
      expect(GA4_REPORT_DIMENSIONS).toContain(l.fieldName);
      expect(JSON.stringify(l)).not.toMatch(/REGEXP/);
    }
    const channel = leaves.find((l) => l.fieldName === 'sessionDefaultChannelGroup')!;
    expect(channel).toEqual({ fieldName: 'sessionDefaultChannelGroup', stringFilter: { matchType: 'EXACT', value: PAID_SEARCH_CHANNEL, caseSensitive: false } });
    const events = leaves.find((l) => l.fieldName === 'eventName')!;
    expect(events).toEqual({ fieldName: 'eventName', inListFilter: { values: [...FORM_EVENTS], caseSensitive: true } });
  });

  it('una página más allá del tope del embudo sería rechazada por la fuente (por eso el embudo marca truncado)', () => {
    const beyond = FUNNEL_RULES.maxPages * FUNNEL_RULES.pageSize;
    expect(() => buildGa4ReportRequest(PROP, sessionsRequest(FROM, TO, beyond))).toThrow(/no autorizado/);
  });

  it('si el embudo intentara colar un campo o filtro no autorizado, la fuente lo rechaza antes de llamar a Google', async () => {
    const run = runner();
    const bad: Ga4ReportRequest[] = [
      { ...sessionsRequest(FROM, TO), dimensions: [{ name: 'customUser:email' }] },
      { ...sessionsRequest(FROM, TO), dimensionFilter: { filter: { fieldName: 'pageLocation', stringFilter: { value: 'x' } } } },
      { ...sessionsRequest(FROM, TO), dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { matchType: 'FULL_REGEXP', value: '.*' } } } },
      { ...sessionsRequest(FROM, TO), limit: GA4_REPORT_LIMITS.maxRowsPerPage + 1 },
      { ...sessionsRequest(FROM, TO), returnPropertyQuota: true } as unknown as Ga4ReportRequest
    ];
    for (const req of bad) await expect(run('tenant-a', PROP, req)).rejects.toThrow(/no autorizado/);
    expect(gapiFetch).not.toHaveBeenCalled();
  });
});

describe('Contrato embudo ↔ fuente GA4 · paginación (ADS-17-CONTRACT)', () => {
  const many = (n: number, prefix: string): Row[] => Array.from({ length: n }, (_, i) => ({ dims: [`/${prefix}-${i}?gclid=G${i}`], metrics: [n - i] }));

  it('pide offsets consecutivos hasta la página corta y respeta rowCount', async () => {
    fakeGoogle({ 'tenant-a': { sessions: many(4500, 'p'), events: [] } });
    const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    expect(res.ok).toBe(true);
    const offsets = gapiFetch.mock.calls.filter((c) => (c[2] as Body).dimensions.length === 1).map((c) => (c[2] as Body).offset);
    expect(offsets).toEqual([0, 2000, 4000]);
    if (!res.ok) return;
    expect(res.data.quality.truncated).toBe(false);
    expect(res.data.totalSessions).toBe((4500 * 4501) / 2);
  });

  it('se para justo en rowCount aunque la última página venga llena', async () => {
    fakeGoogle({ 'tenant-a': { sessions: many(4000, 'p'), events: [] } });
    await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    const offsets = gapiFetch.mock.calls.filter((c) => (c[2] as Body).dimensions.length === 1).map((c) => (c[2] as Body).offset);
    expect(offsets).toEqual([0, 2000]);
  });

  it('con más de 10.000 filas se para en el tope, marca truncado y nunca pide fuera de la ventana', async () => {
    fakeGoogle({ 'tenant-a': { sessions: many(12000, 'p'), events: [] } });
    const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.quality.truncated).toBe(true);
    for (const c of gapiFetch.mock.calls) expect((c[2] as Body).offset + (c[2] as Body).limit).toBeLessThanOrEqual(GA4_REPORT_LIMITS.maxWindow);
    expect(gapiFetch.mock.calls.filter((c) => (c[2] as Body).dimensions.length === 1)).toHaveLength(FUNNEL_RULES.maxPages);
    expect(res.data.pages.length).toBeLessThanOrEqual(FUNNEL_RULES.maxPagesStored);
    expect(diag(res.data).flatMap((d) => d.lines).join(' ')).toMatch(/Informe incompleto/);
  });

  it('si Google devuelve más filas que «limit», la fuente las recorta y la paginación no se descuadra', async () => {
    fakeGoogle({ 'tenant-a': { sessions: many(3000, 'p'), events: [] } }, { overfill: 500 });
    const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Sin recorte se contarían 500 filas dos veces; con recorte el total es exacto.
    expect(res.data.totalSessions).toBe((3000 * 3001) / 2);
    expect(sanitizeGa4Report({ rows: Array.from({ length: 10 }, () => ({})) }, ['landingPagePlusQueryString'], ['sessions'], 3).rows).toHaveLength(3);
  });
});

describe('Contrato embudo ↔ fuente GA4 · privacidad (ADS-17-CONTRACT)', () => {
  it('la respuesta de la fuente ya llega sin parámetros, dominio, fragmento ni campos de más', async () => {
    fakeGoogle({ 'tenant-a': SYNTH });
    const r = await runner()('tenant-a', PROP, sessionsRequest(FROM, TO));
    expect(Object.keys(r).sort()).toEqual(['metadata', 'rowCount', 'rows']);
    const values = r.rows!.map((x) => x.dimensionValues![0].value!);
    for (const v of values) expect(v).not.toMatch(/[?#]|gclid|tel=|utm_|cliente-ficticio/);
    expect(JSON.stringify(r)).not.toMatch(/EUR|Madrid|propertyQuota|oneValue|dimensionHeaders/);
    // Métricas no numéricas llegan como «0»; los tramos con datos personales ya salen de la fuente como «:id».
    expect(r.rows!.find((x) => x.dimensionValues![0].value === '/roto')!.metricValues![0].value).toBe('0');
    expect(values).toEqual(expect.arrayContaining(['/gracias/:id', '/pedido/:id', '/:id', '/reset/:id']));
    expect(JSON.stringify(r)).not.toMatch(PII);
    expect(JSON.stringify(r)).not.toMatch(/ana\.perez|luis|correo\.es|a1b2c3d4/);
  });

  it('la fuente quita datos personales de los tramos de la ruta, también codificados o como «token=…»', async () => {
    const dirty = [
      '/gracias/ana@x.es',
      '/gracias/ana%40x.es',
      '/gracias/ana%2540x.es',
      '/alta/token=abc123',
      '/alta/token%3Dabc123',
      '/alta;jsessionid=ABC123DEF',
      '/c/token:s3cr3t',
      '/v/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma',
      '/tel/+34600111222',
      '/a%2Fana%40x.es/b',
      '/r/a1b2c3d4e5f6a7b8c9d0e1f2'
    ];
    fakeGoogle({ 'tenant-a': { sessions: dirty.map((d, i) => ({ dims: [d], metrics: [100 - i] })), events: [] } });
    const r = await runner()('tenant-a', PROP, sessionsRequest(FROM, TO));
    const out = r.rows!.map((x) => x.dimensionValues![0].value);
    expect(out).toEqual(['/gracias/:id', '/gracias/:id', '/gracias/:id', '/alta/:id', '/alta/:id', '/:id', '/c/:id', '/v/:id', '/tel/:id', '/:id/b', '/r/:id']);
    expect(JSON.stringify(r)).not.toMatch(/@|%40|%2540|abc123|s3cr3t|eyJ|600111222|ana|jsessionid/i);
  });

  it('la regla de tramos sensibles de la fuente y la del embudo coinciden (misma regla en los dos lados)', () => {
    const segs = [
      'ana@x.es', 'ana%40x.es', 'ana%252540x.es', 'token=abc', 'token%3Dabc', 'a%26b', 'x;y', 'token:abc', 'TOKEN :abc', 'eyJhbGciOi.xyz',
      '600111222', '+34 600 111 222', '550e8400-e29b-41d4-a716-446655440000', 'aZ9kQ2mP7xL4vB8nR1sT6yU3wE5', 'a%2Fb', 'a%20b', 'a\\b', '%E0%A4%A',
      'x'.repeat(201), ':id', '', 'implantes-dentales-bilbao', 'oferta-2026', 'Presupuesto', 'reparaci%C3%B3n', 'wiki:Portada', 'email-marketing', 'codigo-postal'
    ];
    for (const s of segs) expect([s, sensitivePathSegment(s)]).toEqual([s, sensitiveSegment(s)]);
    expect(sensitiveSegment('implantes-dentales-bilbao')).toBe(false);
    expect(sensitiveSegment('email-marketing')).toBe(false);
    expect(sensitiveSegment('ana%252540x.es')).toBe(true);
  });

  it('una ruta larga se recorta sin dejar medio tramo y saneando antes de recortar', () => {
    const long = `/${'seccion/'.repeat(70)}ana.perez@correo.es`;
    const v = sanitizeGa4Report({ rows: [{ dimensionValues: [{ value: long }], metricValues: [{ value: '1' }] }] }, ['landingPagePlusQueryString'], ['sessions'], 10).rows![0].dimensionValues![0].value!;
    expect(v.length).toBeLessThanOrEqual(GA4_REPORT_LIMITS.maxDimensionValue);
    expect(v).not.toMatch(/ana|@|correo/);
    expect(v.endsWith('/seccion')).toBe(true);
    // Valor enorme cortado dentro de la ruta: el último tramo (a medias) se descarta.
    expect(stripQuery(`/a/${'b'.repeat(5000)}`, 10_000)).toBe('/a/:id');
    const cutInside = stripQuery(`/a/${'c/'.repeat(1995)}ana.perez@x.es`, 10_000);
    expect(cutInside.endsWith('/c/:id')).toBe(true);
    expect(cutInside).not.toMatch(/ana/);
  });

  it('lo que guarda el embudo y lo que ve el navegador no lleva PII ni identificadores', async () => {
    fakeGoogle({ 'tenant-a': SYNTH });
    const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const paths = res.data.pages.map((p) => p.path);
    expect(paths).toEqual(expect.arrayContaining(['/presupuesto', '/gracias/:id', '/pedido/:id', '/:id', '/reset/:id']));
    expect(JSON.stringify(res.data)).not.toMatch(PII);
    expect(JSON.stringify(res.data)).not.toMatch(/ana\.perez|luis|correo\.es|a1b2c3d4/);
    const out = JSON.stringify(diag(res.data));
    expect(out).not.toMatch(PII);
    expect(out).not.toMatch(/tenant-a|123456789/);
  });
});

describe('Contrato embudo ↔ fuente GA4 · diagnóstico con datos saneados (ADS-17-CONTRACT)', () => {
  it('agrega por ruta, descarta eventos ajenos y filas pequeñas, y detecta el abandono del formulario', async () => {
    fakeGoogle({ 'tenant-a': SYNTH });
    const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const d = res.data;
    expect(d.pages.find((p) => p.path === '/presupuesto')).toEqual({ path: '/presupuesto', sessions: 400, formStart: 100, formSubmit: 10, formStartEvents: 120, formSubmitEvents: 11 });
    expect(d.pages.some((p) => p.path === '/fantasma' || p.path === '/roto' || p.path === '/negativo' || p.path.startsWith('/blog'))).toBe(false);
    // «(not set)» 7 + blog 5 van a «otras»; NaN y negativo cuentan 0.
    expect(d.otherSessions).toBe(12);
    expect(d.totalSessions).toBe(400 + 30 + 20 + 15 + 12 + 12);
    expect(d.seen).toEqual({ form_start: true, form_submit: true });

    const items = diag(d);
    const hit = items.find((i) => i.entityKey === 'embudo:/presupuesto')!;
    expect(hit).toBeDefined();
    expect(hit.status).toBe('mal');
    expect(hit.kind).toBe('tarea');
    expect(hit.title).toMatch(/formulario que se abandona/);
    expect((hit.data as { steps: string[] }).steps).toEqual(['abandono']);
    expect(hit.prediction).toBeNull();
    expect(hit.todo.join(' ')).toMatch(/no envía formularios ni toca la web/);
  });

  it('con las páginas de Ads (URL finales con parámetros) cruza por ruta y detecta clics que no llegan a sesión', async () => {
    fakeGoogle({ 'tenant-a': SYNTH });
    const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    if (!res.ok) throw new Error('debería ir bien');
    const items = diag(res.data, [
      { url: 'https://www.cliente-ficticio.es/presupuesto?utm_source=google&gclid={gclid}', clicks: 600, cost: 900, conversions: 4 },
      { url: 'https://www.cliente-ficticio.es/Presupuesto/', clicks: 400, cost: 600, conversions: 2 }
    ]);
    const hit = items.find((i) => i.entityKey === 'embudo:/presupuesto')!;
    expect((hit.data as { steps: string[] }).steps).toEqual(['clic_sesion']);
    expect(hit.exposure).toBe(1500);
    expect(hit.lines[0]).toMatch(/1000 clics de Ads y 400 sesiones/);
    expect(JSON.stringify(items)).not.toMatch(PII);
  });

  it('umbrales y muestreo de Analytics llegan como avisos de calidad, sin contenido del muestreo', async () => {
    fakeGoogle({ 'tenant-a': { ...SYNTH, extra: { subjectToThresholding: true, samplingMetadatas: [{ samplesReadCount: '9', samplingSpaceSize: '99' }], dataLossFromOtherRow: true } } });
    const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    if (!res.ok) throw new Error('debería ir bien');
    expect(res.data.quality).toEqual({ truncated: false, thresholded: true, sampled: true, otherRow: true });
    const lines = diag(res.data).flatMap((d) => d.lines).join(' ');
    expect(lines).toMatch(/umbrales de privacidad/);
    expect(lines).toMatch(/muestreados/);
    expect(JSON.stringify(res.data)).not.toMatch(/samplesReadCount|samplingSpaceSize/);
  });
});

describe('Contrato embudo ↔ fuente GA4 · aislamiento y excepciones (ADS-17-CONTRACT)', () => {
  it('cada tenant usa su autenticación y solo recibe sus filas', async () => {
    fakeGoogle({
      'tenant-a': { sessions: [{ dims: ['/solo-a'], metrics: [100] }], events: [] },
      'tenant-b': { sessions: [{ dims: ['/solo-b'], metrics: [200] }], events: [] }
    });
    const a = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    const b = await fetchFunnel(runner(), 'tenant-b', PROP, FROM, TO);
    if (!a.ok || !b.ok) throw new Error('deberían ir bien');
    expect(a.data.pages.map((p) => p.path)).toEqual(['/solo-a']);
    expect(b.data.pages.map((p) => p.path)).toEqual(['/solo-b']);
    const tenants = gapiFetch.mock.calls.map((c) => c[0]);
    expect(tenants.slice(0, 2)).toEqual(['tenant-a', 'tenant-a']);
    expect(tenants.slice(2)).toEqual(['tenant-b', 'tenant-b']);
  });

  it('un tenant sin acceso a la propiedad da un motivo público genérico; el detalle va aparte', async () => {
    fakeGoogle({ 'tenant-a': SYNTH });
    const res = await fetchFunnel(runner(), 'tenant-x', PROP, FROM, TO);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).not.toMatch(/403|tenant|PERMISSION/);
    expect(res.detail).toMatch(/403/);
    const items = funnelDiagnosis({ data: { embudo: slot(null, false, res.error) } } as unknown as Pick<PlanInput, 'data'>);
    expect(items).toHaveLength(1);
    expect(items[0].status).toBe('no_comprobado');
    expect(JSON.stringify(items)).not.toMatch(/403|tenant-x/);
  });

  it('embudo, fuente y normalización aceptan las mismas propiedades (de 5 a 20 cifras)', async () => {
    fakeGoogle({ 'tenant-a': SYNTH });
    const ok = [`properties/${'1'.repeat(5)}`, `properties/${'9'.repeat(20)}`];
    const bad = [`properties/${'1'.repeat(4)}`, `properties/${'1'.repeat(21)}`, 'properties/12345a', 'properties/ 12345', 'properties/123456\n'];
    for (const p of ok) {
      expect(GA4_PROPERTY_PATTERN.test(p)).toBe(true);
      expect(() => buildGa4ReportRequest(p, sessionsRequest(FROM, TO))).not.toThrow();
      expect(normalizeGoogleProperty('ga4', p)).toBe(p);
    }
    for (const p of bad) {
      expect(GA4_PROPERTY_PATTERN.test(p)).toBe(false);
      expect(() => buildGa4ReportRequest(p, sessionsRequest(FROM, TO))).toThrow(/no autorizado/);
    }
    // Una tira de 21 cifras no se normaliza a una propiedad (antes se recortaba o se aceptaba).
    expect(normalizeGoogleProperty('ga4', '1'.repeat(21))).toBeNull();
    expect(normalizeGoogleProperty('ga4', `properties/${'1'.repeat(21)}`)).toBeNull();
    expect(normalizeGoogleProperty('ga4', 'Propiedad 123456789 (web)')).toBe('properties/123456789');
    // El embudo ya la rechaza él mismo: motivo público, sin detalle técnico y sin llamar a Google.
    const res = await fetchFunnel(runner(), 'tenant-a', `properties/${'1'.repeat(21)}`, FROM, TO);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/propiedad de Analytics/);
      expect(res.detail).toBeUndefined();
    }
    expect(gapiFetch).not.toHaveBeenCalled();
  });

  it('propiedad, tenant o periodo no válidos: el embudo no llega a la fuente', async () => {
    fakeGoogle({ 'tenant-a': SYNTH });
    for (const [t, p, f, to] of [
      ['', PROP, FROM, TO],
      ['tenant-a', '123456789', FROM, TO],
      ['tenant-a', 'properties/123456789/../999', FROM, TO],
      ['tenant-a', PROP, TO, FROM],
      ['tenant-a', PROP, '30daysAgo', TO]
    ] as const)
      expect((await fetchFunnel(runner(), t, p, f, to)).ok).toBe(false);
    expect(gapiFetch).not.toHaveBeenCalled();
  });

  it('respuestas rotas de Google no rompen nada: sin filas, el diagnóstico dice «sin comprobar»', async () => {
    for (const raw of [null, 'texto', { rows: 'no-es-lista' }, { rows: [null, { dimensionValues: null }] }, { rowCount: -5, metadata: 'x' }]) {
      gapiFetch.mockReset();
      gapiFetch.mockResolvedValue(raw);
      const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.data.totalSessions).toBe(0);
      const items = diag(res.data);
      expect(items[0].status).toBe('no_comprobado');
    }
  });

  it('sin sesiones de pago y con clics en Ads apunta a la vinculación, no a la página', async () => {
    fakeGoogle({ 'tenant-a': { sessions: [], events: [] } });
    const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    if (!res.ok) throw new Error('debería ir bien');
    const items = diag(res.data, [{ url: 'https://www.cliente-ficticio.es/presupuesto?gclid=x', clicks: 300, cost: 450, conversions: 3 }]);
    expect(items).toHaveLength(1);
    expect(items[0].actionKey).toBe('embudo_vinculacion');
    expect(JSON.stringify(items)).not.toMatch(PII);
  });

  it('un error de red de Google con datos sensibles en el mensaje no se filtra al motivo público', async () => {
    gapiFetch.mockRejectedValue(new Error('500 upstream Authorization: Bearer ya29.SECRETO-SINTETICO'));
    const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).not.toMatch(/Bearer|SECRETO|500/);
    // El detalle para el registro tampoco copia el mensaje: solo el código y nada del secreto.
    expect(res.detail).toMatch(/HTTP 500/);
    expect(res.detail).not.toMatch(/Bearer|SECRETO|ya29|Authorization|upstream/);
  });

  it('el detalle de errores nunca lleva correos, tenant, propiedad ni respuesta de Google', async () => {
    const msgs = [
      'Google (403): {"error":{"code":403,"message":"User ana@cliente.es lacks permission on properties/123456789","status":"PERMISSION_DENIED"}}',
      'Google (429): RESOURCE_EXHAUSTED access_token=ya29.SINTETICO tenant-a',
      'Google no está conectado',
      'algo raro con refresh_token 1//0gSINTETICO'
    ];
    const details: string[] = [];
    for (const m of msgs) {
      gapiFetch.mockReset();
      gapiFetch.mockRejectedValue(new Error(m));
      const res = await fetchFunnel(runner(), 'tenant-a', PROP, FROM, TO);
      if (res.ok) throw new Error('debería fallar');
      details.push(res.detail!);
      expect(res.detail).not.toMatch(/@|ana@|cliente|123456789|ya29|SINTETICO|tenant|token|message|lacks|\{/i);
    }
    expect(details[0]).toBe('Analytics (embudo): HTTP 403 · PERMISSION_DENIED');
    expect(details[1]).toBe('Analytics (embudo): HTTP 429 · RESOURCE_EXHAUSTED');
    expect(details[2]).toMatch(/conexión de Google/);
    expect(details[3]).toBe('Analytics (embudo): error sin código reconocido');
  });
});
