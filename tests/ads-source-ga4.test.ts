// ADS-17-SOURCE (17 dic 2026): informe agregado acotado de Analytics en la fuente de métricas del núcleo (runReport).
// Sin red: gapiFetch está simulado. Comprueba que la petición se reconstruye desde listas autorizadas (sin PII ni consulta
// libre), que la respuesta vuelve reducida y sin parámetros de URL, y que encaja con el contrato del embudo de Ads.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { gapiFetch } = vi.hoisted(() => ({ gapiFetch: vi.fn() }));
vi.mock('@/lib/agentes/integrations', () => ({ gapiFetch, isConnected: vi.fn(async () => true) }));

import { GOOGLE_METRIC_SOURCE, buildGa4ReportRequest, normalizeGoogleProperty, sanitizeGa4Report, stripQuery } from '@/lib/agentes/metrics';
import type { MetricReportRequest } from '@/lib/core/capabilities';
import { fetchFunnel, formEventsRequest, reportRunnerOf, sessionsRequest } from '@/lib/ads/funnel/report';
import type { MetricSourceReportExtension } from '@/lib/ads/funnel/contract';

const PROP = 'properties/123456789';
const runReport = GOOGLE_METRIC_SOURCE.runReport!;
const base = (): MetricReportRequest => ({ dateRanges: [{ startDate: '2026-11-01', endDate: '2026-11-30' }], dimensions: [{ name: 'landingPagePlusQueryString' }], metrics: [{ name: 'sessions' }], limit: 100, offset: 0 });
const rejects = (req: unknown, property = PROP) => expect(() => buildGa4ReportRequest(property, req)).toThrow(/no autorizado/);

beforeEach(() => {
  gapiFetch.mockReset();
});

describe('Fuente de Google · runReport acotado (ADS-17)', () => {
  it('es opcional en el núcleo y la fuente de Google la ofrece con la firma del contrato', () => {
    const ext: MetricSourceReportExtension = GOOGLE_METRIC_SOURCE; // comprobación de tipos: encaja con el contrato
    expect(typeof ext.runReport).toBe('function');
    expect(reportRunnerOf(GOOGLE_METRIC_SOURCE)).toBeTypeOf('function');
  });

  it('acepta las dos peticiones del embudo y las reconstruye sin cambiar su sentido', () => {
    for (const req of [sessionsRequest('2026-11-01', '2026-11-30', 0, 2000), formEventsRequest('2026-11-01', '2026-11-30', 8000, 2000)]) {
      const q = buildGa4ReportRequest(PROP, req);
      expect(q.url).toBe('https://analyticsdata.googleapis.com/v1beta/properties/123456789:runReport');
      expect(q.body).toEqual(JSON.parse(JSON.stringify(req)));
    }
  });

  it('valida la propiedad: solo «properties/<número>»', () => {
    for (const p of ['123456789', 'properties/12', 'properties/123456789/x', 'properties/123456789:runReport', '../properties/123456789', 'locations/123456', '']) rejects(base(), p);
  });

  it('rechaza dimensiones y métricas fuera de la lista (datos personales, personalizadas, repetidas)', () => {
    for (const name of ['userId', 'customUser:email', 'customEvent:phone', 'pageLocation', 'sessionSource', 'city']) rejects({ ...base(), dimensions: [{ name }] });
    for (const name of ['totalRevenue', 'totalUsers', 'customEvent:value']) rejects({ ...base(), metrics: [{ name }] });
    rejects({ ...base(), dimensions: [] });
    rejects({ ...base(), dimensions: [{ name: 'date' }, { name: 'date' }] });
    rejects({ ...base(), dimensions: [{ name: 'date' }, { name: 'eventName' }, { name: 'deviceCategory' }, { name: 'landingPage' }] });
    rejects({ ...base(), dimensions: [{ name: 'date', extra: 1 }] });
  });

  it('rechaza campos no previstos, periodos, límites y desplazamientos fuera de rango', () => {
    rejects({ ...base(), returnPropertyQuota: true });
    rejects({ ...base(), property: 'properties/999999' });
    rejects({ ...base(), dateRanges: [] });
    rejects({ ...base(), dateRanges: [{ startDate: '30daysAgo', endDate: 'today' }] });
    rejects({ ...base(), dateRanges: [{ startDate: '2026-12-01', endDate: '2026-11-01' }] });
    rejects({ ...base(), dateRanges: [{ startDate: '2026-02-30', endDate: '2026-03-01' }] });
    rejects({ ...base(), limit: 0 });
    rejects({ ...base(), limit: 2001 });
    rejects({ ...base(), limit: 10.5 });
    rejects({ ...base(), offset: -1 });
    rejects({ ...base(), offset: 9000, limit: 2000 });
    rejects(null);
  });

  it('filtros: solo campos autorizados, sin expresiones regulares, acotados y reconstruidos', () => {
    rejects({ ...base(), dimensionFilter: { filter: { fieldName: 'customUser:email', stringFilter: { value: 'x' } } } });
    rejects({ ...base(), dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { matchType: 'FULL_REGEXP', value: '.*' } } } });
    rejects({ ...base(), dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: 'a' }, inListFilter: { values: ['b'] } } } });
    rejects({ ...base(), dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: Array.from({ length: 21 }, (_, i) => `e${i}`) } } } });
    rejects({ ...base(), dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: 'x'.repeat(201) } } } });
    rejects({ ...base(), dimensionFilter: { notExpression: { notExpression: { notExpression: { filter: { fieldName: 'eventName', stringFilter: { value: 'a' } } } } } } });
    rejects({ ...base(), dimensionFilter: { andGroup: { expressions: Array.from({ length: 11 }, () => ({ filter: { fieldName: 'eventName', stringFilter: { value: 'a' } } })) } } });
    rejects({ ...base(), dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: 'a' } }, andGroup: { expressions: [] } } });
    rejects({ ...base(), dimensionFilter: { andGroup: { expressions: [] } } });
    const q = buildGa4ReportRequest(PROP, { ...base(), dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: 'form_start' } } } });
    expect(q.body.dimensionFilter).toEqual({ filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: 'form_start' } } });
  });

  it('orden: solo por lo que se pide', () => {
    rejects({ ...base(), orderBys: [{ metric: { metricName: 'eventCount' } }] });
    rejects({ ...base(), orderBys: [{ dimension: { dimensionName: 'date' } }] });
    rejects({ ...base(), orderBys: [{ metric: { metricName: 'sessions' }, dimension: { dimensionName: 'landingPagePlusQueryString' } }] });
    rejects({ ...base(), orderBys: [{ metric: { metricName: 'sessions' } }, { metric: { metricName: 'sessions' } }, { metric: { metricName: 'sessions' } }] });
    expect(buildGa4ReportRequest(PROP, { ...base(), orderBys: [{ metric: { metricName: 'sessions' }, desc: true }] }).body.orderBys).toEqual([{ metric: { metricName: 'sessions' }, desc: true }]);
  });

  it('la respuesta vuelve reducida: rutas sin parámetros ni dominio, cifras numéricas, sin campos de más', () => {
    const raw = {
      dimensionHeaders: [{ name: 'landingPagePlusQueryString' }],
      propertyQuota: { tokensPerDay: { consumed: 1 } },
      kind: 'analyticsData#runReport',
      rows: [
        { dimensionValues: [{ value: '/contacto?email=ana@ejemplo.com&gclid=abc#f', oneValue: 'x' }], metricValues: [{ value: '42' }] },
        { dimensionValues: [{ value: 'https://cliente.com/oferta?tel=600111222' }], metricValues: [{ value: 'NaN' }] },
        { dimensionValues: [{ value: '(not set)' }], metricValues: [{ value: '3' }] },
        { dimensionValues: [{ value: '/sobra' }], metricValues: [{ value: '1' }] }
      ],
      rowCount: 4,
      metadata: { subjectToThresholding: true, samplingMetadatas: [{ samplesReadCount: '10', samplingSpaceSize: '100' }], currencyCode: 'EUR', timeZone: 'Europe/Madrid' }
    };
    const r = sanitizeGa4Report(raw, ['landingPagePlusQueryString'], ['sessions'], 3);
    expect(r).toEqual({
      rows: [
        { dimensionValues: [{ value: '/contacto' }], metricValues: [{ value: '42' }] },
        { dimensionValues: [{ value: '/oferta' }], metricValues: [{ value: '0' }] },
        { dimensionValues: [{ value: '(not set)' }], metricValues: [{ value: '3' }] }
      ],
      rowCount: 4,
      metadata: { dataLossFromOtherRow: false, subjectToThresholding: true, samplingMetadatas: [{}] }
    });
    expect(JSON.stringify(r)).not.toMatch(/@|gclid|600111222|cliente\.com|EUR|Madrid/);
    expect(stripQuery('/a/b?x=1')).toBe('/a/b');
    expect(sanitizeGa4Report('basura', ['date'], ['sessions'], 10)).toEqual({ rows: [] });
  });

  it('usa la autenticación del tenant con gapiFetch y solo para GA4; nada de red si la petición no vale', async () => {
    gapiFetch.mockResolvedValueOnce({ rows: [{ dimensionValues: [{ value: '/landing?utm=1' }], metricValues: [{ value: '12' }] }], rowCount: 1 });
    const r = await runReport('tenant-1', 'ga4', PROP, base());
    expect(gapiFetch).toHaveBeenCalledTimes(1);
    const [tenant, url, body] = gapiFetch.mock.calls[0];
    expect(tenant).toBe('tenant-1');
    expect(url).toBe('https://analyticsdata.googleapis.com/v1beta/properties/123456789:runReport');
    expect(body).toEqual(base());
    expect(r.rows?.[0].dimensionValues?.[0].value).toBe('/landing');

    await expect(runReport('tenant-1', 'gsc' as 'ga4', PROP, base())).rejects.toThrow(/no autorizado/);
    await expect(runReport('', 'ga4', PROP, base())).rejects.toThrow(/no autorizado/);
    await expect(runReport('tenant-1', 'ga4', 'properties/1', base())).rejects.toThrow(/no autorizado/);
    await expect(runReport('tenant-1', 'ga4', PROP, { ...base(), dimensions: [{ name: 'customUser:email' }] })).rejects.toThrow(/no autorizado/);
    expect(gapiFetch).toHaveBeenCalledTimes(1);
  });

  it('runReport no devuelve datos personales en los tramos de la ruta (tal cual, codificados o «token=…»)', async () => {
    gapiFetch.mockResolvedValueOnce({
      rows: [
        { dimensionValues: [{ value: '/gracias/ana@x.es' }], metricValues: [{ value: '5' }] },
        { dimensionValues: [{ value: 'https://cliente.es/gracias/ana%2540x.es?utm=1' }], metricValues: [{ value: '4' }] },
        { dimensionValues: [{ value: '/alta/token=abc123/fin' }], metricValues: [{ value: '3' }] },
        { dimensionValues: [{ value: '/Servicios/Urgencias' }], metricValues: [{ value: '2' }] }
      ],
      rowCount: 4
    });
    const r = await runReport('tenant-1', 'ga4', PROP, base());
    expect(r.rows!.map((x) => x.dimensionValues![0].value)).toEqual(['/gracias/:id', '/gracias/:id', '/alta/:id/fin', '/Servicios/Urgencias']);
    expect(JSON.stringify(r)).not.toMatch(/@|%25|%40|ana|abc123|cliente|utm/);
    // Dimensiones que no son rutas no se tocan (salvo el recorte).
    expect(sanitizeGa4Report({ rows: [{ dimensionValues: [{ value: 'form_start' }], metricValues: [{ value: '1' }] }] }, ['eventName'], ['eventCount'], 5).rows![0].dimensionValues![0].value).toBe('form_start');
    expect(stripQuery('(not set)')).toBe('(not set)');
  });

  it('normalización de la propiedad: de 5 a 20 cifras', () => {
    expect(normalizeGoogleProperty('ga4', 'properties/12345678901234567890')).toBe('properties/12345678901234567890');
    expect(normalizeGoogleProperty('ga4', '123456789012345678901')).toBeNull();
    expect(normalizeGoogleProperty('ga4', '1234')).toBeNull();
    expect(normalizeGoogleProperty('ga4', 'G-ABC 987654321')).toBe('properties/987654321');
  });

  it('el embudo de Ads funciona de extremo a extremo con la fuente simulada', async () => {
    gapiFetch.mockImplementation(async (_t: string, _u: string, body: { dimensions: { name: string }[] }) => {
      if (body.dimensions.length === 1) return { rows: [{ dimensionValues: [{ value: '/reserva?email=a@b.es' }], metricValues: [{ value: '120' }] }], rowCount: 1 };
      return {
        rows: [
          { dimensionValues: [{ value: '/reserva?x=1' }, { value: 'form_start' }], metricValues: [{ value: '30' }, { value: '35' }] },
          { dimensionValues: [{ value: '/reserva' }, { value: 'form_submit' }], metricValues: [{ value: '9' }, { value: '9' }] }
        ],
        rowCount: 2
      };
    });
    const run = reportRunnerOf(GOOGLE_METRIC_SOURCE)!;
    const res = await fetchFunnel(run, 'tenant-1', PROP, '2026-11-01', '2026-11-30');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.pages).toEqual([{ path: '/reserva', sessions: 120, formStart: 30, formSubmit: 9, formStartEvents: 35, formSubmitEvents: 9 }]);
    expect(res.data.seen).toEqual({ form_start: true, form_submit: true });
    expect(gapiFetch).toHaveBeenCalledTimes(2);
  });
});
