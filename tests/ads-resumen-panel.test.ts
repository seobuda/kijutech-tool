// Google Ads · Resumen de la cuenta · «panel de la cuenta» (4 dic 2026; docs/ads/REFERENCIA-PANEL-2026-12-04.md).
//  - Reglas puras (lib/ads/resumen-panel-rules.ts): top 5, cambios con periodo anterior a cero o con base pequeña, repartos
//    que suman 100, ritmo del mes, calidad, páginas de destino e ideas rápidas con y sin datos.
//  - Pintado de cada tarjeta con datos, sin datos y con null («No se pudo cargar»): una tarjeta rota no tumba a las demás.
//  - La carga (lib/ads/resumen-panel.ts) aísla cada lectura y filtra por tenant y cuenta; la página la pinta entre la parte
//    de arriba y la vista Estado. Lee el código fuente; sin base de datos.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  auditCard,
  campaignChanges,
  changeSummary,
  landingCard,
  paceCard,
  percentShares,
  periodChange,
  qualityCard,
  quickIdeas,
  segmentSplits,
  topKeywords,
  type PanelKeyword,
  type PanelLanding,
  type ResumenPanelData
} from '@/lib/ads/resumen-panel-rules';
import {
  AuditPanel,
  CampaignChangesCard,
  ChangesCard,
  DevicesCard,
  IdeasPanel,
  KeywordsCard,
  LandingPanel,
  NetworksCard,
  PacePanel,
  QualityPanel,
  ResumenPanel,
  WhyMiniCard
} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/resumen-panel';
import type { AccountDetail } from '@/lib/ads/views';

// Sin enrutador de Next: el enlace del pie de cada tarjeta, como un <a> normal.
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, scroll: _s, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown; scroll?: unknown } & Record<string, unknown>) =>
      React.createElement('a', { href: typeof href === 'string' ? href : String(href), ...rest }, children)
  };
});

const ID = '00000000-0000-4000-8000-000000000000';
const kw = (id: string, cost: number, conversions: number, qs: number | null = null): PanelKeyword => ({ id, name: `palabra ${id}`, sub: 'Campaña › Grupo · Activa', cost, clicks: Math.round(cost), conversions, cpl: conversions > 0 ? cost / conversions : null, qs });
const KEYWORDS: PanelKeyword[] = [kw('a', 300, 6, 7), kw('b', 200, 0, 3), kw('c', 120, 2, 5), kw('d', 80, 0, 2), kw('e', 60, 1, null), kw('f', 40, 0, 8), kw('g', 0, 0, 9)];
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const render = (el: React.ReactElement) => renderToStaticMarkup(el);
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('Ads · panel de la cuenta · reglas puras', () => {
  it('reparto en porcentajes: suma siempre 100 y sin datos no inventa', () => {
    expect(percentShares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(sum(percentShares([1, 1, 1]))).toBe(100);
    expect(sum(percentShares([0.4, 12.7, 55, 3.3, 0.001]))).toBe(100);
    expect(percentShares([5, 0])).toEqual([100, 0]);
    expect(percentShares([0, 0])).toEqual([0, 0]);
    expect(percentShares([-3, Number.NaN, 2])).toEqual([0, 0, 100]);
    expect(percentShares([])).toEqual([]);
  });

  it('top 5 de palabras clave: por gasto, solo las que gastaron y con barra proporcional a la primera', () => {
    const t = topKeywords(KEYWORDS);
    expect(t.items.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(t.spending).toBe(6);
    expect(t.totalCost).toBe(800);
    expect(t.items[0].bar).toBe(100);
    expect(t.items[1].bar).toBe(67);
    expect(t.items[0].share).toBeCloseTo(0.375);
    expect(topKeywords([kw('x', 0, 0)]).items).toEqual([]);
    expect(topKeywords([]).totalCost).toBe(0);
  });

  it('cambio entre periodos: nunca un porcentaje sobre cero, y unidades con base pequeña', () => {
    expect(periodChange(0, 50, 20)).toMatchObject({ kind: 'nuevo', arrow: 'up' });
    expect(periodChange(0, 0, 20)).toMatchObject({ kind: 'igual', arrow: 'flat' });
    expect(periodChange(100, 0, 20)).toMatchObject({ kind: 'pct', value: -100, text: '−100 %', arrow: 'down' });
    expect(periodChange(100, 125, 20)).toMatchObject({ kind: 'pct', value: 25, text: '+25 %', arrow: 'up' });
    // De 2 a 4 conversiones: «+2», no «+100 %».
    expect(periodChange(2, 4, 10)).toMatchObject({ kind: 'abs', value: 2, text: '+2', arrow: 'up' });
    expect(periodChange(4, 2, 10)).toMatchObject({ kind: 'abs', value: -2, text: '−2', arrow: 'down' });
    expect(periodChange(null, 4, 10)).toBeNull();
    expect(periodChange(4, undefined, 10)).toBeNull();
  });

  it('campañas: solo las que gastaron en algún periodo, por gasto actual; la nueva no lleva porcentaje', () => {
    const camps = [
      { id: '1', name: 'Marca', before: { cost: 400, conversions: 20 }, after: { cost: 500, conversions: 30 } },
      { id: '2', name: 'Nueva', before: null, after: { cost: 900, conversions: 3 } },
      { id: '3', name: 'Parada', before: { cost: 300, conversions: 12 }, after: { cost: 0, conversions: 0 } },
      { id: '4', name: 'Sin gasto', before: { cost: 0, conversions: 0 }, after: { cost: 0, conversions: 0 } }
    ];
    const rows = campaignChanges(camps, { compare: true, currency: 'EUR' });
    expect(rows.map((r) => r.name)).toEqual(['Nueva', 'Marca', 'Parada']);
    expect(rows[0].costChange).toMatchObject({ kind: 'nuevo' });
    expect(rows[0].convChange).toMatchObject({ kind: 'nuevo' });
    expect(rows[1].costChange).toMatchObject({ kind: 'pct', value: 25 });
    expect(rows[1].convChange).toMatchObject({ kind: 'pct', value: 50 });
    expect(rows[1].convTone).toBe('good');
    expect(rows[2].convChange).toMatchObject({ kind: 'pct', value: -100 });
    expect(rows[2].convTone).toBe('bad');
    // Con días sin datos no se compara nada.
    const flat = campaignChanges(camps, { compare: false });
    expect(flat.every((r) => r.costChange === null && r.convChange === null && r.convTone === 'neutral')).toBe(true);
  });

  it('cambios en la cuenta: total y los tres tipos principales, con el rótulo de Revisión', () => {
    const s = changeSummary([
      { resourceType: 'CAMPAIGN_BUDGET', operation: 'UPDATE', n: 6 },
      { resourceType: 'AD_GROUP_AD', operation: 'CREATE', n: 3 },
      { resourceType: 'AD_GROUP_CRITERION', operation: 'REMOVE', n: 2 },
      { resourceType: 'CAMPAIGN', operation: 'UPDATE', n: 1 },
      { resourceType: null, operation: null, n: 0 }
    ]);
    expect(s.total).toBe(12);
    expect(s.top.map((t) => t.label)).toEqual(['presupuesto · cambiado', 'anuncio · creado', 'palabra clave o segmentación del grupo · quitado']);
    expect(s.top[0]).toMatchObject({ n: 6, pct: 50 });
    expect(s.others).toBe(1);
    expect(changeSummary([])).toEqual({ total: 0, top: [], others: 0 });
  });

  it('dispositivos y redes: cada barra suma 100, mismo orden en las dos y el resto en «Otros»', () => {
    const rows = [
      { device: 'Móvil', network: 'Búsqueda de Google', cost: 700, impressions: 9000 },
      { device: 'Ordenador', network: 'Búsqueda de Google', cost: 250, impressions: 2000 },
      { device: 'Tableta', network: 'Socios de búsqueda', cost: 30, impressions: 700 },
      { device: 'Televisión', network: 'YouTube', cost: 15, impressions: 300 },
      { device: 'Otros dispositivos', network: 'Display', cost: 5, impressions: 100 }
    ];
    const s = segmentSplits(rows);
    for (const part of [s.devices.cost, s.devices.impressions, s.networks.cost, s.networks.impressions]) expect(sum(part.map((p) => p.pct))).toBe(100);
    expect(s.devices.cost.map((p) => p.label)).toEqual(['Móvil', 'Ordenador', 'Tableta', 'Otros']);
    expect(s.devices.impressions.map((p) => p.label)).toEqual(s.devices.cost.map((p) => p.label));
    expect(s.devices.cost[0].pct).toBe(70);
    expect(s.networks.cost[0]).toMatchObject({ label: 'Búsqueda de Google', value: 950, pct: 95 });
    expect(s.devices.totalCost).toBe(1000);
    expect(segmentSplits([]).devices.cost).toEqual([]);
  });

  it('ritmo del mes: sin referencia no afirma nada; con ella, barra y desviación', () => {
    const base = { spentMonth: 300, projection: 1150, paceComplete: true, pacePending: false };
    const p = paceCard({ ...base, reference: { amount: 1000, mode: 'acuerdo' }, paceRatio: 1.15 });
    expect(p).toMatchObject({ spentBar: 30, projectedBar: 100, deviation: '+15 %', over: true, note: null });
    const under = paceCard({ ...base, projection: 800, reference: { amount: 1000, mode: 'presupuestos' }, paceRatio: 0.8 });
    expect(under).toMatchObject({ projectedBar: 80, deviation: '−20 %', over: false });
    const none = paceCard({ ...base, reference: null, paceRatio: null });
    expect(none).toMatchObject({ reference: null, spentBar: null, deviation: null });
    expect(none.note).toContain('Sin presupuesto de referencia');
    const pending = paceCard({ ...base, reference: { amount: 1000, mode: 'acuerdo' }, paceRatio: 1.15, pacePending: true });
    expect(pending.deviation).toBeNull();
    expect(pending.note).toContain('aún no es fiable');
  });

  it('auditoría: recuento y reparto que suma 100, sin nota única', () => {
    const c = auditCard({ date: '2026-12-01T10:00:00.000Z', counts: { bien: 7, mal: 2, confirmar: 1, noComprobado: 3, regressed: 1 }, top: [] });
    expect(c).toMatchObject({ total: 13, checked: 10, bien: 7, mal: 2 });
    expect(c.pct.bien + c.pct.mal + c.pct.confirmar + c.pct.noComprobado).toBe(100);
    expect(c).not.toHaveProperty('score');
  });

  it('nivel de calidad: media ponderada por impresiones, tramos y componentes que suman 100', () => {
    const q = qualityCard([
      { qs: 8, impressions: 600, predictedCtr: 'ABOVE_AVERAGE', creative: 'AVERAGE', postClick: 'ABOVE_AVERAGE' },
      { qs: 5, impressions: 300, predictedCtr: 'AVERAGE', creative: 'AVERAGE', postClick: 'BELOW_AVERAGE' },
      { qs: 2, impressions: 100, predictedCtr: 'BELOW_AVERAGE', creative: 'BELOW_AVERAGE', postClick: 'BELOW_AVERAGE' },
      { qs: null, impressions: 5000, predictedCtr: null, creative: null, postClick: null }
    ]);
    expect(q.avg).toBe(6.5);
    expect(q).toMatchObject({ withQs: 3, total: 4, byImpressions: true });
    expect(q.bands.map((b) => b.pct)).toEqual([10, 30, 60]);
    expect(q.bands.map((b) => b.keywords)).toEqual([1, 1, 1]);
    expect(q.components.map((c) => c.key)).toEqual(['predictedCtr', 'creative', 'postClick']);
    for (const c of q.components) expect(c.above + c.average + c.below).toBe(100);
    expect(q.components[2]).toMatchObject({ above: 60, average: 0, below: 40 });
    // Sin componentes guardados: solo la media y los tramos.
    const solo = qualityCard([{ qs: 7, impressions: 0, predictedCtr: null, creative: null, postClick: null }, { qs: 3, impressions: 0, predictedCtr: null, creative: null, postClick: null }]);
    expect(solo).toMatchObject({ avg: 5, byImpressions: false, components: [] });
    expect(sum(solo.bands.map((b) => b.pct))).toBe(100);
    // Ninguna palabra con nota: no hay media (ni un cero falso).
    expect(qualityCard([{ qs: null, impressions: 10, predictedCtr: null, creative: null, postClick: null }]).avg).toBeNull();
  });

  it('páginas de destino: problema = caída confirmada o formulario perdido; un fallo suelto y un bloqueo no cuentan', () => {
    const l = (url: string, patch: Partial<PanelLanding>): PanelLanding => ({ url, cost7d: 10, checkedAt: '2026-12-03T10:00:00.000Z', ok: true, status: '200', failures: 0, formStatus: 'con_formulario', formFailures: 0, endpointOk: true, ...patch });
    const c = landingCard([
      l('https://a.es/', {}),
      l('https://b.es/caida', { ok: false, status: '404', failures: 2, cost7d: 90 }),
      l('https://c.es/una-vez', { ok: false, status: '500', failures: 1 }),
      l('https://d.es/bloquea', { ok: null, status: '403 (no comprobable)' }),
      l('https://e.es/sin-form', { formStatus: 'sin_formulario', formFailures: 3, cost7d: 40 }),
      l('https://f.es/destino', { formFailures: 2, endpointOk: false, cost7d: 20 }),
      l('https://g.es/nueva', { checkedAt: null, ok: null })
    ]);
    expect(c).toMatchObject({ watched: 7, checked: 5, toConfirm: 1, unverifiable: 1, pending: 1 });
    expect(c.problems.map((p) => p.url)).toEqual(['https://b.es/caida', 'https://e.es/sin-form', 'https://f.es/destino']);
    expect(c.problems[0].reason).toBe('no responde (404)');
    expect(landingCard([])).toMatchObject({ watched: 0, checked: 0, problems: [] });
  });

  it('ideas rápidas: solo lo que hay datos para afirmar', () => {
    const ideas = quickIdeas(KEYWORDS, 'EUR');
    expect(ideas.map((i) => i.key)).toEqual(['convierten', 'gasto_sin_conversiones', 'calidad_baja']);
    expect(ideas[0].text).toBe('3 de 6 palabras clave con gasto han traído conversiones en 30 días.');
    expect(ideas[0].pct).toBe(50);
    // 200 + 80 + 40 = 320 de 800.
    expect(ideas[1].text.replace(/\s/g, ' ')).toContain('El 40 % del gasto en palabras clave (320 € de 800 €)');
    expect(ideas[1].tone).toBe('warn');
    expect(ideas[2].text).toBe('2 de 6 palabras con nota tienen un nivel de calidad de 3 o menos.');
    // Sin datos: ninguna frase. Sin nota: sin frase de calidad. Sin gasto: sin frases de gasto.
    expect(quickIdeas(null)).toEqual([]);
    expect(quickIdeas([])).toEqual([]);
    expect(quickIdeas([kw('x', 50, 1)]).map((i) => i.key)).toEqual(['convierten', 'gasto_sin_conversiones']);
    expect(quickIdeas([kw('x', 0, 0, 2)]).map((i) => i.key)).toEqual(['calidad_baja']);
    expect(quickIdeas([kw('x', 50, 1)])[0].text).toBe('La única palabra clave con gasto ha traído conversiones en 30 días.');
    expect(quickIdeas([kw('x', 50, 1), kw('y', 20, 0)])[0].text).toBe('Solo 1 de 2 palabras clave con gasto ha traído conversiones en 30 días.');
    expect(quickIdeas([kw('x', 50, 0)])[0]).toMatchObject({ tone: 'bad', pct: 0 });
  });
});

const ROW = { spentMonth: 300, projection: 1150, reference: { amount: 1000, mode: 'acuerdo' }, paceRatio: 1.15, paceComplete: true, pacePending: false, currency: 'EUR' } as unknown as NonNullable<AccountDetail['row']>;
const DETAIL = { account: { id: ID, currency: 'EUR' }, row: ROW } as unknown as AccountDetail;
const FULL: ResumenPanelData = {
  accountId: ID,
  currency: 'EUR',
  keywords: { state: 'ok', rows: KEYWORDS, from: '2026-11-04', to: '2026-12-03', coverageFrom: null, lastDay: null },
  segments: {
    state: 'ok',
    coverageFrom: null,
    lastDay: null,
    rows: [
      { device: 'Móvil', network: 'Búsqueda de Google', cost: 700, impressions: 9000 },
      { device: 'Ordenador', network: 'Socios de búsqueda', cost: 300, impressions: 1000 }
    ]
  },
  why: {
    periodLabel: 'los 30 días hasta el 1 dic frente a los 30 anteriores',
    gap: false,
    hasPrev: true,
    campaigns: [
      { id: '1', name: 'Marca', before: { cost: 400, conversions: 20 }, after: { cost: 500, conversions: 30 } },
      { id: '2', name: 'Genérica', before: { cost: 300, conversions: 12 }, after: { cost: 150, conversions: 4 } }
    ],
    chain: [
      { key: 'conversiones', label: 'Conversiones', kind: 'decimal', before: 32, after: 34, change: '+6,3 %', significant: false, good: true },
      { key: 'impresiones', label: 'Impresiones', kind: 'int', before: 9000, after: 12000, change: '+33 %', significant: true, good: null },
      { key: 'ctr', label: 'CTR', kind: 'ratio', before: 0.05, after: 0.049, change: '−0,1 p.', significant: false, good: false }
    ],
    headline: 'Las conversiones han subido porque los anuncios se muestran más.'
  },
  changes: [
    { resourceType: 'CAMPAIGN_BUDGET', operation: 'UPDATE', n: 6 },
    { resourceType: 'AD_GROUP_AD', operation: 'CREATE', n: 3 }
  ],
  audit: { date: '2026-12-01T10:00:00.000Z', counts: { bien: 7, mal: 2, confirmar: 1, noComprobado: 3, regressed: 0 }, top: [{ id: 'i1', label: 'Seguimiento de conversiones', title: 'Hay dos acciones principales que cuentan lo mismo' }] },
  quality: {
    day: '2026-12-03',
    rows: [
      { qs: 8, impressions: 600, predictedCtr: 'ABOVE_AVERAGE', creative: 'AVERAGE', postClick: 'ABOVE_AVERAGE' },
      { qs: 2, impressions: 400, predictedCtr: 'BELOW_AVERAGE', creative: 'BELOW_AVERAGE', postClick: 'BELOW_AVERAGE' }
    ]
  },
  landings: [
    { url: 'https://clinica.example/implantes', cost7d: 90, checkedAt: '2026-12-03T10:00:00.000Z', ok: false, status: '404', failures: 2, formStatus: null, formFailures: 0, endpointOk: null },
    { url: 'https://clinica.example/', cost7d: 40, checkedAt: '2026-12-03T10:00:00.000Z', ok: true, status: '200', failures: 0, formStatus: 'con_formulario', formFailures: 0, endpointOk: true }
  ]
};

describe('Ads · panel de la cuenta · tarjetas', () => {
  it('con datos: los tres bloques con su rótulo, las once tarjetas y cada una con enlace a su detalle', () => {
    const html = render(createElement(ResumenPanel, { d: DETAIL, p: FULL }));
    const t = text(html);
    for (const label of ['Dónde se va el dinero', 'Qué ha cambiado', 'Por dispositivo y red']) expect(t).toContain(label);
    for (const title of ['Palabras clave que más gastan', 'Ritmo del mes', 'Campañas: cambio frente al periodo anterior', '¿Por qué han cambiado las conversiones?', 'Cambios en la cuenta', 'Dispositivos', 'Redes', 'Auditoría', 'Nivel de calidad', 'Páginas de destino', 'Ideas rápidas']) expect(t).toContain(title);
    expect(html.match(/<section/g)?.length).toBe(11);
    expect(t).not.toContain('No se pudo cargar');
    // Enlaces de detalle.
    const base = `/dashboard/ads/cuentas/${ID}`;
    for (const href of [`${base}/rendimiento?nivel=palabras`, `${base}/rendimiento?nivel=dispositivos`, `${base}/rendimiento`, `${base}/porque?m=conversiones&amp;p=30`, `${base}?vista=revision#cambios`, `${base}?vista=revision#dinero`, `${base}/mes`, `${base}#reglas`]) expect(html).toContain(`href="${href}"`);
    expect(t).toContain('Ver tabla completa');
    // Cifras con su palabra: el color nunca va solo.
    expect(t).toContain('300 €');
    expect(t).toContain('+15 % · por encima de lo acordado');
    expect(t).toContain('+25 %');
    expect(t).toContain('−67 %'); // Genérica: de 12 a 4 conversiones (base ≥ 10: porcentaje)
    expect(t).toMatch(/Impresiones\s+\+33 %\s+· pesa/);
    expect(t).toMatch(/CTR\s+−0,1 p\.\s+· dentro de lo normal/);
    expect(t).toContain('9 cambios en 30 días');
    expect(t).toContain('presupuesto · cambiado');
    expect(t).toContain('7 de 13 controles bien');
    expect(t).toContain('2 a corregir');
    expect(t).toContain('Seguimiento de conversiones: Hay dos acciones principales que cuentan lo mismo');
    expect(t).toContain('5,6 de 10 · normal');
    expect(t).toContain('por debajo 40 %');
    expect(t).toContain('1 con problema de 2 comprobadas');
    expect(t).toContain('clinica.example/implantes');
    expect(t).toContain('no responde (404)');
    expect(t).toContain('3 de 6 palabras clave con gasto han traído conversiones en 30 días.');
    // Gráficos con texto alternativo.
    expect(html).toContain('aria-label="Reparto del gasto: Móvil 70 %, Ordenador 30 %"');
    expect(html).toContain('aria-label="Reparto de las impresiones: Móvil 90 %, Ordenador 10 %"');
    expect(html.match(/role="img"/g)?.length).toBeGreaterThan(12);
  });

  it('con null, cada tarjeta dice «No se pudo cargar» y las demás siguen', () => {
    const broken: ResumenPanelData = { ...FULL, keywords: null, why: null, audit: null };
    const t = text(render(createElement(ResumenPanel, { d: DETAIL, p: broken })));
    // Palabras clave, campañas, mini «¿por qué?», auditoría e ideas rápidas (que salen de las palabras clave).
    expect(t.match(/No se pudo cargar esta tarjeta/g)?.length).toBe(5);
    expect(t).toContain('9 cambios en 30 días');
    expect(t).toContain('5,6 de 10');
    expect(t).toContain('1 con problema de 2 comprobadas');
    for (const el of [
      createElement(KeywordsCard, { k: null, accountId: ID, currency: 'EUR' }),
      createElement(CampaignChangesCard, { w: null, accountId: ID, currency: 'EUR' }),
      createElement(WhyMiniCard, { w: null, accountId: ID, currency: 'EUR' }),
      createElement(ChangesCard, { groups: null, accountId: ID }),
      createElement(DevicesCard, { s: null, accountId: ID, currency: 'EUR' }),
      createElement(NetworksCard, { s: null, accountId: ID, currency: 'EUR' }),
      createElement(AuditPanel, { a: null, accountId: ID }),
      createElement(QualityPanel, { q: null, accountId: ID }),
      createElement(LandingPanel, { rows: null, accountId: ID, currency: 'EUR' }),
      createElement(IdeasPanel, { k: null, accountId: ID, currency: 'EUR' })
    ]) {
      const one = render(el);
      expect(one).toContain('No se pudo cargar esta tarjeta');
      expect(one).toContain('href="/dashboard/ads/cuentas/');
    }
    // Si falla la carga entera, una línea y la ficha sigue.
    expect(text(render(createElement(ResumenPanel, { d: DETAIL, p: null })))).toContain('No se ha podido cargar el panel de la cuenta');
  });

  it('sin datos, cada tarjeta lo dice (ni ceros falsos ni barras vacías)', () => {
    const empty: ResumenPanelData = {
      accountId: ID,
      currency: 'EUR',
      keywords: { state: 'sin_descargar', rows: [], from: '2026-11-04', to: '2026-12-03', coverageFrom: null, lastDay: null },
      segments: { state: 'sin_descargar', rows: [], coverageFrom: null, lastDay: null },
      why: { periodLabel: 'los 30 días hasta el 1 dic frente a los 30 anteriores', gap: true, hasPrev: true, campaigns: [], chain: null, headline: null },
      changes: [],
      audit: { date: null, counts: { bien: 0, mal: 0, confirmar: 0, noComprobado: 0, regressed: 0 }, top: [] },
      quality: { day: null, rows: [] },
      landings: []
    };
    const html = render(createElement(ResumenPanel, { d: { ...DETAIL, row: null } as AccountDetail, p: empty }));
    const t = text(html);
    expect(t).toContain('Aún no se han descargado las palabras clave');
    expect(t).toContain('Aún no hay datos de gasto de este mes');
    expect(t).toContain('Ninguna campaña ha gastado');
    expect(t).toContain('No se compara: hay días sin datos');
    expect(t).toContain('no tiene ningún cambio en los últimos 30 días');
    expect(t.match(/Aún no se ha descargado el detalle por dispositivo y red/g)?.length).toBe(2);
    expect(t).toContain('Esta cuenta aún no tiene auditoría');
    expect(t).toContain('Aún no hay ninguna foto del nivel de calidad');
    expect(t).toContain('Aún no hay páginas de destino con gasto');
    expect(t).toContain('Aún sin datos: las ideas salen de las palabras clave');
    expect(t).not.toContain('No se pudo cargar');
    expect(html).not.toContain('role="img"');
    expect(html.match(/<section/g)?.length).toBe(11);
  });

  it('casos límite: sin referencia de gasto, solo Máximo rendimiento, días sin datos y palabras sin nota', () => {
    const noRef = text(render(createElement(PacePanel, { row: { ...ROW, reference: null, paceRatio: null } as typeof ROW, accountId: ID, currency: 'EUR' })));
    expect(noRef).toContain('sin referencia');
    expect(noRef).toContain('Sin presupuesto de referencia');
    expect(noRef).not.toContain('por encima de');
    expect(text(render(createElement(KeywordsCard, { k: { ...FULL.keywords!, state: 'solo_pmax', rows: [] }, accountId: ID, currency: 'EUR' })))).toContain('no tiene campañas de Búsqueda');
    expect(text(render(createElement(KeywordsCard, { k: { ...FULL.keywords!, rows: [kw('x', 0, 0)] }, accountId: ID, currency: 'EUR' })))).toContain('Ninguna palabra clave ha gastado');
    const gap = text(render(createElement(CampaignChangesCard, { w: { ...FULL.why!, gap: true, chain: null }, accountId: ID, currency: 'EUR' })));
    expect(gap).toContain('sin comparar');
    expect(gap).toContain('sin comparación');
    expect(gap).not.toContain('+25 %');
    const noQs = text(render(createElement(QualityPanel, { q: { day: '2026-12-03', rows: [{ qs: null, impressions: 10, predictedCtr: null, creative: null, postClick: null }] }, accountId: ID })));
    expect(noQs).toContain('ninguna tiene nota de Google');
    expect(noQs).not.toContain('de 10 ·');
    expect(text(render(createElement(LandingPanel, { rows: [{ ...FULL.landings![1] }], accountId: ID, currency: 'EUR' })))).toContain('Todas las comprobadas responden bien');
    expect(text(render(createElement(IdeasPanel, { k: { ...FULL.keywords!, coverageFrom: '2026-11-20' }, accountId: ID, currency: 'EUR' })))).toContain('Solo hay detalle desde el 20 nov');
  });
});

describe('Ads · panel de la cuenta · carga y página', () => {
  const read = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf8');

  it('la carga es de servidor, aísla cada lectura y filtra por tenant y cuenta', () => {
    const src = read('lib', 'ads', 'resumen-panel.ts');
    expect(src.startsWith("import 'server-only';")).toBe(true);
    expect(src).toContain('export async function resumenPanel(tenantId: string, accountId: string, now: Date = new Date())');
    // Ocho lecturas en paralelo, cada una dentro de `safe` (su .catch con console.error y null).
    const all = src.slice(src.indexOf('await Promise.all(['), src.indexOf(']);', src.indexOf('await Promise.all([')));
    const lines = all.split('\n').slice(1).map((l) => l.trim()).filter(Boolean);
    expect(lines.length).toBe(8);
    expect(lines.every((l) => l.startsWith('safe('))).toBe(true);
    expect(src).toMatch(/return p\.catch\(\(e\) => \{\s*console\.error\(/);
    // Cada consulta propia lleva las dos condiciones.
    for (const table of ['adsChangeEvents', 'adsQualityDaily', 'adsLandingUrls']) {
      expect(src).toContain(`eq(${table}.tenantId, tenantId)`);
      expect(src).toContain(`eq(${table}.accountId, accountId)`);
    }
    // Solo lee: ni escribe ni llama a Google ni a la IA.
    expect(src).not.toMatch(/\.insert\(|\.update\(|\.delete\(|googleAds|anthropic|fetch\(/i);
  });

  it('las reglas son puras (sin servidor ni base de datos)', () => {
    const src = read('lib', 'ads', 'resumen-panel-rules.ts');
    expect(src).not.toContain('server-only');
    expect(src).not.toMatch(/from '@\/lib\/db|drizzle/);
  });

  it('la página carga el panel con lo demás de «Estado» y lo pinta entre la parte de arriba y la vista', () => {
    const src = read('app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'page.tsx');
    expect(src).toContain('resumenPanel(user.tenantId, accountId, now).catch(');
    const top = src.indexOf('<ResumenTop d={d} v={datos} />');
    const panel = src.indexOf('<ResumenPanel d={d} p={panel} />');
    const estado = src.indexOf('<EstadoView ');
    expect(top).toBeGreaterThan(-1);
    expect(panel).toBeGreaterThan(top);
    expect(estado).toBeGreaterThan(panel);
    expect(src).toContain("requirePagePermission('view')");
    // La tira de cifras pasa a 8: clics y CPC medio.
    const strip = read('app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'resumen-top.tsx');
    expect(strip).toContain('<MetricStrip cols={8}>');
    expect(strip).toContain('def={METRICS.clicks}');
    expect(strip).toContain('def={METRICS.cpc}');
    expect(strip.match(/<MetricCard\b/g)?.length).toBe(8);
  });
});
