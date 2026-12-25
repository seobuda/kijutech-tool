// Google Ads · Resumen de la cuenta · «panel de la cuenta» (4 dic 2026; docs/ads/REFERENCIA-PANEL-2026-12-04.md).
//  - Reglas puras (lib/ads/resumen-panel-rules.ts): top 5, cambios con periodo anterior a cero o con base pequeña, repartos
//    que suman 100, ritmo del mes, calidad, páginas de destino e ideas rápidas con y sin datos.
//  - Pintado de cada tarjeta con datos, sin datos y con null («No se pudo cargar»): una tarjeta rota no tumba a las demás.
//  - Recomendaciones de Google y canales de Máximo rendimiento (4 dic, segunda tanda): cribado de la auditoría, «no
//    comprobado» sin porcentaje inventado, «mixto» sin reparto falso y redes sin reconocer aparte.
//  - La carga (lib/ads/resumen-panel.ts) aísla cada lectura y filtra por tenant y cuenta; la página la pinta entre la parte
//    de arriba y la vista Estado. Lee el código fuente; sin base de datos.
import { motivoSinRitmo } from '@/lib/ads/cartera-rules';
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
  pmaxChannels,
  qualityCard,
  quickIdeas,
  REC_LABEL,
  recLabel,
  recommendationsCard,
  REST_LABEL,
  UNKNOWN_NETWORKS_LABEL,
  segmentSplits,
  topKeywords,
  type PanelKeyword,
  type PanelLanding,
  type PanelPmax,
  type PanelPmaxRow,
  type PanelRange,
  type PanelRecommendations,
  type ResumenPanelData,
  type ResumenPanelReady
} from '@/lib/ads/resumen-panel-rules';
import { maturePeriod, type MaturePeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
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
  PANEL_REC_ROWS,
  PmaxChannelsCard,
  QualityPanel,
  RecommendationsPanel,
  ResumenPanel,
  WhyMiniCard,
  coverageNote,
  freshnessLine
} from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/resumen-panel';
import type { AccountDetail } from '@/lib/ads/views';
import { PMAX_MIXED_SHARE, REC_SPEND, REC_USEFUL, recGroup } from '@/lib/ads/audit-rules';

// Sin enrutador de Next: el enlace del pie de cada tarjeta, como un <a> normal.
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, scroll: _s, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown; scroll?: unknown } & Record<string, unknown>) =>
      React.createElement('a', { href: typeof href === 'string' ? href : String(href), ...rest }, children)
  };
});

const ID = '00000000-0000-4000-8000-000000000000';
const kw = (id: string, cost: number, conversions: number, clicks = Math.round(cost)): PanelKeyword => ({ id, name: `palabra ${id}`, cost, clicks, conversions, cpl: conversions > 0 ? cost / conversions : null });
const KEYWORDS: PanelKeyword[] = [kw('a', 300, 6), kw('b', 200, 0), kw('c', 120, 2), kw('d', 80, 0), kw('e', 60, 1), kw('f', 40, 0), kw('g', 0, 0)];
const qrow = (qs: number | null, impressions = 100) => ({ qs, impressions, predictedCtr: null, creative: null, postClick: null });
const NOW = '2026-12-03T12:00:00.000Z';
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
    expect(s.top.map((t) => t.label)).toEqual(['Cambio en presupuesto', 'Alta de anuncio', 'Baja de palabra clave o segmentación del grupo']);
    expect(s.top[0]).toMatchObject({ n: 6, pct: 50 });
    expect(s.others).toBe(1);
    expect(changeSummary([])).toEqual({ total: 0, top: [], others: 0 });
  });

  it('dispositivos y redes: cada barra suma 100, mismo orden en las dos y lo que no cabe en «Resto» (no «Otros», que es un dispositivo)', () => {
    const rows = [
      { device: 'Móvil', network: 'Búsqueda de Google', cost: 700, impressions: 9000 },
      { device: 'Ordenador', network: 'Búsqueda de Google', cost: 250, impressions: 2000 },
      { device: 'Tableta', network: 'Socios de búsqueda', cost: 30, impressions: 700 },
      { device: 'Televisión', network: 'YouTube', cost: 15, impressions: 300 },
      { device: 'Otros', network: 'Display', cost: 5, impressions: 100 }
    ];
    const s = segmentSplits(rows);
    for (const part of [s.devices.cost, s.devices.impressions, s.networks.cost, s.networks.impressions]) expect(sum(part.map((p) => p.pct))).toBe(100);
    expect(REST_LABEL).toBe('Resto');
    expect(s.devices.cost.map((p) => p.label)).toEqual(['Móvil', 'Ordenador', 'Tableta', 'Resto']);
    // Con 4 o menos, el dispositivo «Otros» de Google conserva su nombre y no se confunde con el agregado.
    expect(segmentSplits(rows.filter((r) => r.device !== 'Televisión')).devices.cost.map((p) => p.label)).toEqual(['Móvil', 'Ordenador', 'Tableta', 'Otros']);
    expect(s.devices.impressions.map((p) => p.label)).toEqual(s.devices.cost.map((p) => p.label));
    expect(s.devices.cost[0].pct).toBe(70);
    expect(s.networks.cost[0]).toMatchObject({ label: 'Búsqueda de Google', value: 950, pct: 95 });
    expect(s.devices.totalCost).toBe(1000);
    expect(segmentSplits([]).devices.cost).toEqual([]);
  });

  it('ritmo del mes: sin referencia no afirma nada; con ella, barra y desviación', () => {
    const base = { spentMonth: 300, projection: 1150, paceComplete: true, pacePending: false, paceEarly: false };
    const conMotivo = (r: Parameters<typeof paceCard>[0] & Parameters<typeof motivoSinRitmo>[0]) => paceCard(r, motivoSinRitmo(r));
    const p = paceCard({ ...base, reference: { amount: 1000, mode: 'acuerdo' }, paceRatio: 1.15 }, null);
    expect(p).toMatchObject({ spentBar: 30, projectedBar: 100, deviation: '+15 %', over: true, note: null });
    const under = paceCard({ ...base, projection: 800, reference: { amount: 1000, mode: 'presupuestos' }, paceRatio: 0.8 }, null);
    expect(under).toMatchObject({ projectedBar: 80, deviation: '−20 %', over: false });
    const none = conMotivo({ ...base, reference: null, paceRatio: null });
    expect(none).toMatchObject({ reference: null, spentBar: null, projection: null, deviation: null, note: 'sin presupuesto previsto' });
    const pending = conMotivo({ ...base, reference: { amount: 1000, mode: 'acuerdo' }, paceRatio: 1.15, pacePending: true });
    expect(pending).toMatchObject({ projection: null, projectedBar: null, deviation: null, note: 'presupuesto recién cambiado' });
    const faltan = conMotivo({ ...base, reference: { amount: 1000, mode: 'acuerdo' }, paceRatio: 0.7, paceComplete: false });
    expect(faltan).toMatchObject({ projection: null, projectedBar: null, deviation: null, note: 'faltan días' });
    const pronto = conMotivo({ ...base, reference: { amount: 1000, mode: 'acuerdo' }, paceRatio: null, projection: null, paceEarly: true });
    expect(pronto).toMatchObject({ spentBar: 30, projectedBar: null, projection: null, deviation: null, note: 'aún es pronto' });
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
    const c = landingCard(
      [
      l('https://a.es/', {}),
      l('https://b.es/caida', { ok: false, status: '404', failures: 2, cost7d: 90 }),
      l('https://c.es/una-vez', { ok: false, status: '500', failures: 1 }),
      l('https://d.es/bloquea', { ok: null, status: '403 (no comprobable)' }),
      l('https://e.es/sin-form', { formStatus: 'sin_formulario', formFailures: 3, cost7d: 40 }),
      l('https://f.es/destino', { formFailures: 2, endpointOk: false, cost7d: 20 }),
      l('https://g.es/nueva', { checkedAt: null, ok: null })
      ],
      NOW
    );
    expect(c).toMatchObject({ watched: 7, checked: 5, ok: 1, toConfirm: 1, unverifiable: 1, pending: 1, tone: 'bad', stale: false, lastCheckedAt: '2026-12-03T10:00:00.000Z' });
    expect(c.problems.map((p) => p.url)).toEqual(['https://b.es/caida', 'https://e.es/sin-form', 'https://f.es/destino']);
    expect(c.problems[0].reason).toBe('no responde (404)');
    expect(landingCard([], NOW)).toMatchObject({ watched: 0, checked: 0, problems: [], lastCheckedAt: null, stale: false, tone: 'neutral' });
    // Verde solo si todo lo comprobado responde bien Y la comprobación es reciente.
    expect(landingCard([l('https://a.es/', {}), l('https://b.es/', { checkedAt: '2026-12-03T11:00:00.000Z' })], NOW)).toMatchObject({ tone: 'good', ok: 2, lastCheckedAt: '2026-12-03T11:00:00.000Z' });
    // Una que falló una vez: ni problema ni «bien» (tono neutro).
    expect(landingCard([l('https://a.es/', {}), l('https://c.es/', { ok: false, failures: 1 })], NOW)).toMatchObject({ tone: 'neutral', ok: 1, toConfirm: 1, problems: [] });
    // Comprobación de hace más de 24 h: neutro y marcada como antigua.
    expect(landingCard([l('https://a.es/', { checkedAt: '2026-12-01T10:00:00.000Z' })], NOW)).toMatchObject({ tone: 'neutral', stale: true });
  });

  it('ideas rápidas: solo lo que hay datos para afirmar', () => {
    const quality = { day: '2026-12-03', rows: [qrow(7), qrow(3), qrow(5), qrow(2), qrow(8), qrow(null)] };
    const ideas = quickIdeas({ keywords: KEYWORDS, quality, currency: 'EUR' });
    expect(ideas.map((i) => i.key)).toEqual(['convierten', 'gasto_sin_conversiones', 'calidad_baja']);
    expect(ideas[0].text).toBe('3 de 6 palabras clave con gasto han traído conversiones en 30 días.');
    expect(ideas[0]).toMatchObject({ pct: 50, weak: false });
    // 200 + 80 + 40 = 320 de 800.
    expect(ideas[1].text.replace(/\s/g, ' ')).toContain('El 40 % del gasto en palabras clave (320 € de 800 €) fue a palabras sin conversiones en 30 días.');
    expect(ideas[1].tone).toBe('warn');
    // La de calidad sale de la MISMA foto que la tarjeta «Nivel de calidad» y dice de qué día es.
    expect(ideas[2].text).toBe('2 de 5 palabras con nota tienen un nivel de calidad de 3 o menos (foto del 3 dic).');
    // Sin datos: ninguna frase. Sin foto: sin frase de calidad. Sin gasto: sin frases de gasto.
    expect(quickIdeas({ keywords: null })).toEqual([]);
    expect(quickIdeas({ keywords: [], quality: { day: null, rows: [] } })).toEqual([]);
    expect(quickIdeas({ keywords: [kw('x', 50, 1)] }).map((i) => i.key)).toEqual(['convierten', 'gasto_sin_conversiones']);
    expect(quickIdeas({ keywords: [kw('x', 0, 0)], quality: { day: '2026-12-03', rows: [qrow(2)] } }).map((i) => i.key)).toEqual(['calidad_baja']);
    expect(quickIdeas({ keywords: null, quality: { day: '2026-12-03', rows: [qrow(null)] } })).toEqual([]);
    expect(quickIdeas({ keywords: [kw('x', 50, 1)] })[0].text).toBe('La única palabra clave con gasto ha traído conversiones en 30 días.');
    expect(quickIdeas({ keywords: [kw('x', 50, 1), kw('y', 20, 0)] })[0].text).toBe('Solo 1 de 2 palabras clave con gasto ha traído conversiones en 30 días.');
  });

  it('ideas rápidas: sin base mínima no hay rojo ni naranja, y con cobertura parcial dicen «desde el X»', () => {
    // Con base (≥ 30 clics y ≥ 20 de gasto): ninguna convierte → rojo; todo el gasto sin conversiones → rojo.
    const strong = quickIdeas({ keywords: [kw('x', 60, 0, 40), kw('y', 40, 0, 20)] });
    expect(strong.map((i) => i.tone)).toEqual(['bad', 'bad']);
    expect(strong.every((i) => !i.weak)).toBe(true);
    // 3 clics y 2,40 de gasto: mismas frases, en tono neutro y marcadas como «pocos datos».
    const weak = quickIdeas({ keywords: [kw('x', 1.4, 0, 2), kw('y', 1, 0, 1)] });
    expect(weak.map((i) => i.tone)).toEqual(['neutral', 'neutral']);
    expect(weak.every((i) => i.weak)).toBe(true);
    // Muchos clics pero gasto de céntimos, o gasto pero pocos clics: tampoco.
    expect(quickIdeas({ keywords: [kw('x', 5, 0, 200)] }).every((i) => i.tone === 'neutral' && i.weak)).toBe(true);
    expect(quickIdeas({ keywords: [kw('x', 500, 0, 10)] }).every((i) => i.tone === 'neutral' && i.weak)).toBe(true);
    // Cobertura parcial: el periodo real, no «en 30 días».
    const partial = quickIdeas({ keywords: KEYWORDS, since: '2026-11-20' });
    expect(partial[0].text).toBe('3 de 6 palabras clave con gasto han traído conversiones desde el 20 nov.');
    expect(partial[1].text).toContain('sin conversiones desde el 20 nov.');
    expect(partial.some((i) => i.text.includes('30 días'))).toBe(false);
  });

  it('recomendaciones de Google: el cribado es el de la auditoría, con nombre legible y recuento por tipo', () => {
    // Un solo sitio decide el grupo: los conjuntos de la auditoría.
    for (const t of REC_USEFUL) expect(recGroup(t), t).toBe('util');
    for (const t of REC_SPEND) expect(recGroup(t), t).toBe('gasto');
    expect(recGroup('ALGO_NUEVO_DE_GOOGLE')).toBe('otras');
    // Todos los tipos que la auditoría criba tienen nombre en castellano (sin el código en mayúsculas).
    for (const t of [...REC_USEFUL, ...REC_SPEND]) {
      expect(REC_LABEL[t], t).toBeTruthy();
      expect(REC_LABEL[t], t).not.toMatch(/[A-Z]{2,}_[A-Z]/);
    }
    // Sin traducción, el código tal cual (no se esconde).
    expect(recLabel('ALGO_NUEVO_DE_GOOGLE')).toBe('ALGO_NUEVO_DE_GOOGLE');
    const c = recommendationsCard(
      {
        at: '2026-12-01T08:00:00.000Z',
        score: 0.716,
        types: [
          { type: 'SITELINK_ASSET', n: 2 },
          { type: 'SITELINK_EXTENSION', n: 1 },
          { type: 'CALLOUT_ASSET', n: 1 },
          { type: 'CAMPAIGN_BUDGET', n: 4 },
          { type: 'USE_BROAD_MATCH_KEYWORD', n: 3 },
          { type: 'ALGO_NUEVO_DE_GOOGLE', n: 1 },
          { type: '', n: 5 },
          { type: 'KEYWORD', n: 0 }
        ]
      },
      NOW
    );
    expect(c.scorePct).toBe(72);
    expect(c.total).toBe(12);
    expect(c.stale).toBe(false);
    expect(c.groups.map((g) => [g.key, g.total])).toEqual([['util', 4], ['gasto', 7], ['otras', 1]]);
    // Dos códigos de lo mismo (recurso y extensión) se suman bajo un nombre; por recuento.
    expect(c.groups[0].types).toEqual([{ label: 'Añadir enlaces de sitio', n: 3 }, { label: 'Añadir textos destacados', n: 1 }]);
    expect(c.groups[1].types).toEqual([{ label: 'Subir el presupuesto', n: 4 }, { label: 'Pasar palabras clave a concordancia amplia', n: 3 }]);
    expect(c.groups[2].types).toEqual([{ label: 'ALGO_NUEVO_DE_GOOGLE', n: 1 }]);
    expect(c.groups.map((g) => g.title)).toEqual(['Higiene útil', 'Sirven sobre todo al gasto', 'Otras']);
    // Sin nivel de Google: null, nunca 0. Sin pendientes: tres grupos a cero. Foto vieja: lo marca.
    const none = recommendationsCard({ at: '2026-11-10T08:00:00.000Z', score: null, types: [] }, NOW);
    expect(none.scorePct).toBeNull();
    expect(none.total).toBe(0);
    expect(none.groups.map((g) => g.total)).toEqual([0, 0, 0]);
    expect(none.stale).toBe(true);
    expect(recommendationsCard({ at: NOW, score: 0, types: [] }, NOW).scorePct).toBe(0);
    expect(recommendationsCard({ at: NOW, score: 1.2, types: [] }, NOW).scorePct).toBe(100);
  });

  it('canales de Máximo rendimiento: reparto que suma 100, «mixto» sin reparto falso y redes sin reconocer aparte', () => {
    const net = (network: string, label: string | null, cost: number, impressions: number, conversions: number): PanelPmaxRow => ({ network, label, cost, impressions, conversions });
    const c = pmaxChannels([net('SEARCH', 'Búsqueda de Google', 600, 4000, 30), net('CONTENT', 'Display', 250, 9000, 2), net('YOUTUBE_WATCH', 'YouTube', 100, 5000, 1), net('YOUTUBE_SEARCH', 'YouTube', 50, 2000, 0)]);
    if (c.kind !== 'reparto') throw new Error('debía ser un reparto');
    // YouTube llega con dos códigos y se suma bajo su rótulo; por gasto.
    expect(c.parts.map((p) => p.label)).toEqual(['Búsqueda de Google', 'Display', 'YouTube']);
    expect(c.parts.map((p) => p.pct.cost)).toEqual([60, 25, 15]);
    for (const k of ['cost', 'impressions', 'conversions'] as const) expect(sum(c.parts.map((p) => p.pct[k])), k).toBe(100);
    expect(c.totals).toEqual({ cost: 1000, impressions: 20000, conversions: 33 });
    expect(c.unknown).toEqual([]);
    expect(c.mixedPct).toBeNull();
    // Todo «mixto»: no hay reparto. El umbral es el del control de la auditoría.
    expect(PMAX_MIXED_SHARE).toBe(0.9);
    const mixed = pmaxChannels([net('MIXED', 'Varias redes', 500, 8000, 12)]);
    expect(mixed).toEqual({ kind: 'mixto', totals: { cost: 500, impressions: 8000, conversions: 12 }, mixedPct: 100, byCost: true });
    expect(pmaxChannels([net('MIXED', 'Varias redes', 90, 100, 1), net('SEARCH', 'Búsqueda de Google', 10, 100, 1)]).kind).toBe('mixto');
    // Por debajo del umbral se reparte, «Varias redes» es un tramo más y se dice qué parte no separa Google.
    const part = pmaxChannels([net('MIXED', 'Varias redes', 89, 100, 1), net('SEARCH', 'Búsqueda de Google', 11, 100, 1)]);
    if (part.kind !== 'reparto') throw new Error('debía ser un reparto');
    expect(part.parts.map((p) => p.label)).toEqual(['Varias redes', 'Búsqueda de Google']);
    expect(part.mixedPct).toBe(89);
    // Sin gasto, el «mixto» se mide en impresiones.
    expect(pmaxChannels([net('MIXED', 'Varias redes', 0, 500, 0)])).toMatchObject({ kind: 'mixto', byCost: false, mixedPct: 100 });
    // Redes que la herramienta no reconoce: un tramo propio al final y su lista con el código, sin sumarse a Display ni a Búsqueda.
    const odd = pmaxChannels([net('SEARCH', 'Búsqueda de Google', 500, 1000, 10), net('CONTENT', 'Display', 100, 1000, 1), net('GMAIL', null, 300, 2000, 4), net('DISCOVER', null, 100, 1000, 0)]);
    if (odd.kind !== 'reparto') throw new Error('debía ser un reparto');
    expect(odd.parts.map((p) => [p.label, p.known, p.cost])).toEqual([['Búsqueda de Google', true, 500], ['Display', true, 100], [UNKNOWN_NETWORKS_LABEL, false, 400]]);
    expect(odd.unknown).toEqual([{ network: 'GMAIL', cost: 300, impressions: 2000, conversions: 4 }, { network: 'DISCOVER', cost: 100, impressions: 1000, conversions: 0 }]);
    expect(sum(odd.parts.map((p) => p.pct.cost))).toBe(100);
    // Sin conversiones no se reparte lo que no hay (ceros, no un 100 % inventado); sin nada, «vacío».
    const noConv = pmaxChannels([net('SEARCH', 'Búsqueda de Google', 10, 100, 0)]);
    if (noConv.kind !== 'reparto') throw new Error('debía ser un reparto');
    expect(noConv.parts[0].pct).toEqual({ cost: 100, impressions: 100, conversions: 0 });
    expect(pmaxChannels([])).toEqual({ kind: 'vacio' });
    expect(pmaxChannels([net('SEARCH', 'Búsqueda de Google', 0, 0, 0)])).toEqual({ kind: 'vacio' });
  });

  it('nota de cobertura: desde cuándo hay detalle y hasta dónde llegó la última descarga, las dos si vienen las dos', () => {
    expect(coverageNote({ coverageFrom: null, lastDay: null })).toBeNull();
    expect(coverageNote({ coverageFrom: '2026-11-20', lastDay: null })).toBe('Solo hay detalle desde el 20 nov: todavía no cubre los 30 días.');
    // Recorte del 12 dic (R3): hasta qué día llega la descarga va una vez arriba del panel (freshnessLine), no en cada tarjeta.
    expect(coverageNote({ coverageFrom: null, lastDay: '2026-12-01' })).toBeNull();
    expect(coverageNote({ coverageFrom: '2026-11-20', lastDay: '2026-12-01' })).toBe('Solo hay detalle desde el 20 nov: todavía no cubre los 30 días.');
  });
  it('frescura del detalle: una sola línea para todo el panel, con el día de cada parte solo si no coinciden (recorte del 12 dic)', () => {
    const ok = (lastDay: string | null) => ({ state: 'ok', lastDay }) as never;
    expect(freshnessLine({ keywords: null, segments: null, pmax: null })).toBeNull();
    expect(freshnessLine({ keywords: ok('2026-12-01'), segments: ok('2026-12-01'), pmax: null })).toBe('Detalle atrasado: palabras clave, dispositivos y redes hasta el 1 dic.');
    expect(freshnessLine({ keywords: { state: 'ok', coverageFrom: '2026-11-20', lastDay: null } as never, segments: ok(null), pmax: null })).toBe('Detalle parcial: palabras clave desde el 20 nov.');
    expect(freshnessLine({ keywords: ok('2026-12-01'), segments: ok('2026-11-30'), pmax: null })).toBe('Detalle atrasado: palabras clave hasta el 1 dic · dispositivos y redes hasta el 30 nov.');
    // Y el panel la pinta una vez, arriba, como aviso.
    const html = render(createElement(ResumenPanel, { d: DETAIL, p: { ...FULL, keywords: { ...FULL.keywords!, lastDay: '2026-12-01' } } }));
    expect(html.match(/data-frescura/g)?.length).toBe(1);
    expect(text(html)).toContain('Detalle atrasado: palabras clave hasta el 1 dic.');
    expect(render(createElement(ResumenPanel, { d: DETAIL, p: FULL }))).not.toContain('data-frescura');
    expect(freshnessLine({ keywords: ok(null), segments: { state: 'error', lastDay: '2026-12-01' } as never, pmax: null })).toBeNull();
  });
});

const ROW = { spentMonth: 300, projection: 1150, reference: { amount: 1000, mode: 'acuerdo' }, paceRatio: 1.15, paceComplete: true, pacePending: false, currency: 'EUR' } as unknown as NonNullable<AccountDetail['row']>;
const DETAIL = { account: { id: ID, currency: 'EUR' }, row: ROW } as unknown as AccountDetail;

const maturityOf = (q: RawPeriodQuery): MaturePeriod => maturePeriod(q, NOW.slice(0, 10));
/** El periodo de las cifras: fechas maduras, con los parámetros de lo pedido para los enlaces. */
function effectiveRange(m: MaturePeriod): PanelRange {
  if (!m.effective) throw new Error('Este periodo no tiene días maduros');
  return { key: m.requested.key, from: m.effective.from, to: m.effective.to, days: m.effective.days, q: m.query, mature: true };
}
// Visto el 3 dic: del 1 al 30 de noviembre.
const MATURITY = maturityOf({ p: '30' });

const FULL: ResumenPanelReady = {
  status: 'ready',
  maturity: MATURITY,
  period: effectiveRange(MATURITY),
  changesPeriod: null,
  accountId: ID,
  now: NOW,
  currency: 'EUR',
  keywords: { state: 'ok', rows: KEYWORDS, from: '2026-11-01', to: '2026-11-30', coverageFrom: null, lastDay: null },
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
  ],
  recommendations: {
    state: 'ok',
    at: '2026-12-01T08:00:00.000Z',
    score: 0.72,
    types: [
      { type: 'SITELINK_ASSET', n: 2 },
      { type: 'CAMPAIGN_BUDGET', n: 3 },
      { type: 'ALGO_NUEVO_DE_GOOGLE', n: 1 }
    ]
  },
  pmax: {
    state: 'ok',
    campaigns: 2,
    coverageFrom: null,
    lastDay: null,
    rows: [
      { network: 'SEARCH', label: 'Búsqueda de Google', cost: 600, impressions: 4000, conversions: 30 },
      { network: 'CONTENT', label: 'Display', cost: 400, impressions: 16000, conversions: 10 }
    ]
  }
};
const REC_OK = FULL.recommendations as Extract<PanelRecommendations, { state: 'ok' }>;
const PMAX_OK = FULL.pmax as PanelPmax;

describe('Ads · panel de la cuenta · cifras maduras', () => {
  it('mes en curso el 3 dic, sin días maduros: lo dice y conserva lo operativo', () => {
    const maturity = maturityOf({ p: 'mes' });
    expect(maturity.status).toBe('pending');
    const pending: ResumenPanelData = {
      ...FULL,
      status: 'pending',
      maturity,
      period: null,
      keywords: null,
      segments: null,
      pmax: null,
      why: { periodLabel: '', gap: true, hasPrev: false, campaigns: [], chain: null, headline: null }
    };
    const t = text(render(createElement(ResumenPanel, { d: DETAIL, p: pending })));

    expect(t.match(/Sin días maduros/g)?.length).toBe(3);
    // Pendiente no es ni una descarga que falta ni un fallo de carga.
    for (const wrong of [
      'No se pudo cargar',
      'No se pudieron cargar las palabras clave',
      'Aún no se han descargado las palabras clave',
      'Aún no se ha descargado el detalle por dispositivo y red',
      'No se compara: hay días sin datos'
    ]) expect(t).not.toContain(wrong);
    // Ritmo, cambios, auditoría, recomendaciones, calidad y páginas no dependen del periodo.
    for (const kept of [
      'Ritmo del mes',
      '+15 % · por encima de lo acordado',
      'Cambios en la cuenta',
      '9 cambios en 30 días',
      'Auditoría',
      '7 de 13 controles bien',
      '6 recomendaciones pendientes, cribadas',
      'Nivel de calidad',
      '5,6 de 10 · normal',
      '1 con problema de 2 comprobadas',
      'Ideas rápidas',
      '1 de 2 palabras con nota tiene un nivel de calidad de 3 o menos'
    ]) expect(t).toContain(kept);
    // Sin cifras del periodo no hay ideas sobre el gasto de las palabras clave.
    expect(t).not.toContain('palabras clave con gasto');
  });

  it('comparar=0: una sola etiqueta en lugar de las dos tarjetas que comparan', () => {
    const maturity = maturityOf({ p: '30', comparar: '0' });
    const noCompare: ResumenPanelReady = { ...FULL, maturity, period: effectiveRange(maturity) };
    const html = render(createElement(ResumenPanel, { d: DETAIL, p: noCompare }));
    const t = text(html);

    expect(t.match(/Comparación desactivada/g)?.length).toBe(1);
    expect(t).not.toContain('Campañas: cambio frente al periodo anterior');
    expect(t).not.toContain('¿Por qué han cambiado las conversiones?');
    for (const kept of ['Palabras clave que más gastan', 'Ritmo del mes', '9 cambios en 30 días', '7 de 13 controles bien', '5,6 de 10 · normal', 'Ideas rápidas']) expect(t).toContain(kept);
    const base = `/dashboard/ads/cuentas/${ID}`;
    expect(html).toContain(`href="${base}/rendimiento?nivel=palabras&amp;p=30&amp;comparar=0"`);
    expect(html).toContain(`href="${base}/rendimiento?nivel=dispositivos&amp;p=30&amp;comparar=0"`);
  });

  it('fechas a mano hasta hoy: las cifras acaban el 30 nov, pero los cambios se rotulan con lo pedido', () => {
    const maturity = maturityOf({ desde: '2026-11-10', hasta: '2026-12-03' });
    const { key, from, to, days } = maturity.requested;
    const custom: ResumenPanelReady = {
      ...FULL,
      maturity,
      period: effectiveRange(maturity),
      changesPeriod: { key, from, to, days, q: maturity.query },
      changes: []
    };
    expect(custom.period).toMatchObject({ from: '2026-11-10', to: '2026-11-30' });

    const html = render(createElement(ResumenPanel, { d: DETAIL, p: custom }));
    const card = text(html.match(/<section[\s\S]*?<\/section>/g)?.find((s) => text(s).includes('Cambios en la cuenta')) ?? '');
    expect(card).toMatch(/no tiene ningún cambio en [^.]*10 nov[^.]*3 dic/);
    expect(card).not.toContain('30 nov');
  });
});

describe('Ads · panel de la cuenta · tarjetas', () => {
  it('con datos: los tres bloques con su rótulo, las trece tarjetas y cada una con enlace a su detalle', () => {
    const html = render(createElement(ResumenPanel, { d: DETAIL, p: FULL }));
    const t = text(html);
    for (const label of ['Dónde se va el dinero', 'Qué ha cambiado', 'Por dispositivo y red']) expect(t).toContain(label);
    for (const title of ['Palabras clave que más gastan', 'Ritmo del mes', 'Campañas: cambio frente al periodo anterior', '¿Por qué han cambiado las conversiones?', 'Cambios en la cuenta', 'Dispositivos', 'Redes', 'Canales de Máximo rendimiento', 'Auditoría', 'Recomendaciones de Google', 'Nivel de calidad', 'Páginas de destino', 'Ideas rápidas']) expect(t).toContain(title);
    expect(html.match(/<section/g)?.length).toBe(13);
    expect(t).not.toContain('No se pudo cargar');
    // Las dos tarjetas nuevas: recomendaciones justo después de la auditoría; canales, después de Redes.
    expect(t.indexOf('Recomendaciones de Google')).toBeGreaterThan(t.indexOf('Auditoría'));
    expect(t.indexOf('Recomendaciones de Google')).toBeLessThan(t.indexOf('Nivel de calidad'));
    expect(t.indexOf('Canales de Máximo rendimiento')).toBeGreaterThan(t.indexOf('Redes'));
    expect(t).toContain('72 % de nivel de optimización');
    expect(t).not.toContain('Mide cuánto se siguen');
    expect(t).toContain('6 recomendaciones pendientes, cribadas');
    expect(html).toContain('aria-label="Reparto del gasto de Máximo rendimiento: Búsqueda de Google 60 %, Display 40 %"');
    expect(html).toContain('aria-label="Reparto de las conversiones de Máximo rendimiento: Búsqueda de Google 75 %, Display 25 %"');
    // Auditoría y recomendaciones enlazan al mismo sitio de Revisión; dispositivos, redes y canales, a «Dispositivos y redes».
    expect(html.match(/\?vista=revision#dinero"/g)?.length).toBe(2);
    expect(html.match(/rendimiento\?nivel=dispositivos&amp;p=30"/g)?.length).toBe(3);
    // Enlaces de detalle.
    const base = `/dashboard/ads/cuentas/${ID}`;
    for (const href of [`${base}/rendimiento?nivel=palabras&amp;p=30`, `${base}/rendimiento?nivel=dispositivos&amp;p=30`, `${base}/porque?m=conversiones&amp;p=30`, `${base}?vista=revision#cambios`, `${base}?vista=revision#dinero`, `${base}/mes`, `${base}#reglas`]) expect(html).toContain(`href="${href}"`);
    expect(t).toContain('Ver tabla completa');
    // Campañas y mini «¿por qué?» enlazan a la misma ventana (dos enlaces) y escriben su periodo exacto.
    expect(html.match(/porque\?m=conversiones&amp;p=30"/g)?.length).toBe(2);
    expect(html).not.toContain(`href="${base}/rendimiento"`);
    // Auditoría U4: el periodo, una vez (en la tarjeta de campañas); el mini «¿por qué?» no lo repite.
    expect(t.match(/los 30 días hasta el 1 dic frente a los 30 anteriores/g)?.length).toBe(1);
    // Cifras con su palabra: el color nunca va solo.
    expect(t).toContain('300 €');
    expect(t).toContain('+15 % · por encima de lo acordado');
    expect(t).toContain('+25 %');
    expect(t).toContain('−67 %'); // Genérica: de 12 a 4 conversiones (base ≥ 10: porcentaje)
    expect(t).toMatch(/Impresiones\s+\+33 %\s+· pesa/);
    expect(t).toMatch(/CTR\s+−0,1 p\.\s+· normal/);
    expect(t).toContain('9 cambios en 30 días');
    expect(t).toContain('Cambio en presupuesto');
    expect(t).toContain('7 de 13 controles bien');
    expect(t).toContain('2 a corregir');
    expect(t).toContain('Seguimiento de conversiones: Hay dos acciones principales que cuentan lo mismo');
    expect(t).toContain('5,6 de 10 · normal');
    expect(t).toContain('por debajo 40 %');
    expect(t).toContain('1 con problema de 2 comprobadas');
    expect(t).toContain('clinica.example/implantes');
    expect(t).toContain('no responde (404)');
    expect(t).toContain('3 de 6 palabras clave con gasto han traído conversiones en el periodo.');
    expect(t).toContain('1 de 2 palabras con nota tiene un nivel de calidad de 3 o menos (foto del 3 dic).');
    expect(t).toContain('Última comprobación: hoy');
    expect(t).not.toContain('hace más de 24 h');
    // Gráficos con texto alternativo.
    expect(html).toContain('aria-label="Reparto del gasto: Móvil 70 %, Ordenador 30 %"');
    expect(html).toContain('aria-label="Reparto de las impresiones: Móvil 90 %, Ordenador 10 %"');
    expect(html.match(/role="img"/g)?.length).toBeGreaterThan(12);
  });

  it('con null, cada tarjeta dice «No se pudo cargar» y las demás siguen', () => {
    const broken: ResumenPanelData = { ...FULL, keywords: null, why: null, audit: null };
    const t = text(render(createElement(ResumenPanel, { d: DETAIL, p: broken })));
    // Palabras clave, campañas, mini «¿por qué?» y auditoría. Ideas rápidas sigue con lo del nivel de calidad y lo dice.
    expect(t.match(/No se pudo cargar. Recarga/g)?.length).toBe(4);
    expect(t).toContain('No se pudieron cargar las palabras clave: solo sale lo del nivel de calidad.');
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
      createElement(PmaxChannelsCard, { x: null, accountId: ID, currency: 'EUR' }),
      createElement(AuditPanel, { a: null, accountId: ID }),
      createElement(RecommendationsPanel, { r: null, accountId: ID, now: NOW }),
      createElement(QualityPanel, { q: null, accountId: ID }),
      createElement(LandingPanel, { rows: null, accountId: ID, currency: 'EUR', now: NOW }),
      createElement(IdeasPanel, { k: null, q: null, accountId: ID, currency: 'EUR' })
    ]) {
      const one = render(el);
      expect(one).toContain('No se pudo cargar. Recarga');
      expect(one).toContain('href="/dashboard/ads/cuentas/');
    }
    // Si falla la carga entera, una línea y la ficha sigue.
    expect(text(render(createElement(ResumenPanel, { d: DETAIL, p: null })))).toContain('No se ha podido cargar el panel de la cuenta');
  });

  it('sin datos, cada tarjeta lo dice (ni ceros falsos ni barras vacías)', () => {
    const empty: ResumenPanelData = {
      status: 'ready',
      maturity: MATURITY,
      period: effectiveRange(MATURITY),
      changesPeriod: null,
      accountId: ID,
      now: NOW,
      currency: 'EUR',
      keywords: { state: 'sin_descargar', rows: [], from: '2026-11-01', to: '2026-11-30', coverageFrom: null, lastDay: null },
      segments: { state: 'sin_descargar', rows: [], coverageFrom: null, lastDay: null },
      why: { periodLabel: 'los 30 días hasta el 1 dic frente a los 30 anteriores', gap: true, hasPrev: true, campaigns: [], chain: null, headline: null },
      changes: [],
      audit: { date: null, counts: { bien: 0, mal: 0, confirmar: 0, noComprobado: 0, regressed: 0 }, top: [] },
      quality: { day: null, rows: [] },
      landings: [],
      recommendations: { state: 'sin_descargar' },
      pmax: { state: 'sin_pmax', campaigns: 0, rows: [], coverageFrom: null, lastDay: null }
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
    expect(t).toContain('Aún no se han descargado las recomendaciones de Google de esta cuenta');
    // Sin campañas de Máximo rendimiento: una línea, no una tarjeta más.
    expect(t).toContain('Sin campañas de Máximo rendimiento.');
    expect(t).not.toContain('No se pudo cargar');
    expect(html).not.toContain('role="img"');
    expect(html.match(/<section/g)?.length).toBe(12);
  });

  it('recomendaciones de Google: estados, cribado a la vista y sin porcentaje inventado', () => {
    const rec = (r: PanelRecommendations | null, now = NOW) => render(createElement(RecommendationsPanel, { r, accountId: ID, now }));
    const ok = rec(REC_OK);
    const t = text(ok);
    expect(t).toContain('72 % de nivel de optimización');
    expect(ok).toContain('aria-label="Nivel de optimización de Google: 72 %"');
    expect(t).not.toContain('Mide cuánto se siguen');
    // Los tres grupos, con su recuento y el tipo en castellano; el que no tiene traducción, con su código.
    expect(t).toMatch(/Higiene útil · aplicar a mano 2 Añadir enlaces de sitio 2/);
    expect(t).toMatch(/Sirven sobre todo al gasto · descartar con motivo 3 Subir el presupuesto 3/);
    // Recorte del 12 dic (R7): la constante de Google sin traducir no se pinta; se suma en «otros tipos».
    expect(t).toMatch(/Otras · para mirar, sin juicio 1 otros tipos · 1/);
    expect(t).not.toContain('ALGO_NUEVO_DE_GOOGLE');
    expect(t).not.toContain('SITELINK_ASSET');
    expect(t).not.toContain('CAMPAIGN_BUDGET');
    // De cuándo es, que no depende del periodo y a dónde lleva.
    expect(t).toContain('Foto del 1 dic · semanal');
    expect(t).not.toContain('más de 10 días');
    expect(ok).toContain(`href="/dashboard/ads/cuentas/${ID}?vista=revision#dinero"`);
    // El color no dice nada por sí solo: ni verde ni rojo para un porcentaje que no mide si la cuenta va bien.
    expect(ok).not.toMatch(/text-success|bg-success|text-destructive|bg-destructive/);
    // Foto vieja: lo dice.
    expect(text(rec(REC_OK, '2026-12-20T12:00:00.000Z'))).toContain('Foto del 1 dic · semanal · antigua');
    // Aún sin descargar.
    const pending = rec({ state: 'sin_descargar' });
    expect(text(pending)).toContain('Aún no se han descargado las recomendaciones de Google de esta cuenta');
    expect(pending).not.toContain('role="img"');
    // La descarga falló: «sin comprobar», nunca un 0 % ni «sin pendientes».
    const failed = rec({ state: 'no_comprobado', at: '2026-12-02T08:00:00.000Z' });
    expect(text(failed)).toContain('Sin comprobar: la descarga del 2 dic falló.');
    expect(text(failed)).not.toMatch(/\d+ % de nivel/);
    expect(text(failed)).not.toContain('Sin recomendaciones pendientes');
    expect(failed).not.toContain('role="img"');
    // Sin pendientes (con nivel) y sin nivel de Google (con pendientes).
    const clean = text(rec({ ...REC_OK, score: 0.95, types: [] }));
    expect(clean).toContain('95 % de nivel de optimización');
    expect(clean).toContain('Sin recomendaciones pendientes.');
    expect(clean).not.toContain('Higiene útil');
    const noScore = rec({ ...REC_OK, score: null });
    expect(text(noScore)).toContain('Sin nivel de optimización de Google.');
    expect(noScore).not.toContain('role="img"');
    expect(text(noScore)).toContain('6 recomendaciones pendientes, cribadas');
    // Solo gasto pendiente: el grupo de higiene dice que no hay nada, no desaparece.
    expect(text(rec({ ...REC_OK, types: [{ type: 'CAMPAIGN_BUDGET', n: 1 }] }))).toMatch(/Higiene útil · aplicar a mano 0 Nada de higiene pendiente\./);
    // Muchos tipos en un grupo: los primeros y «y N tipos más».
    // Muchos tipos con nombre legible: los primeros y «+N tipos».
    const many = text(rec({ ...REC_OK, types: Array.from({ length: PANEL_REC_ROWS + 2 }, (_, i) => ({ type: `Tipo raro ${i}`, n: 1 })) }));
    expect(many).toContain('+2 tipos');
    // Las constantes sin traducir se suman en una línea, sin pintar el código.
    const raw = text(rec({ ...REC_OK, types: Array.from({ length: 3 }, (_, i) => ({ type: `TIPO_RARO_${i}`, n: 2 })) }));
    expect(raw).toContain('otros tipos · 6');
    expect(raw).not.toContain('TIPO_RARO');
  });

  it('canales de Máximo rendimiento: reparto, «mixto», redes sin reconocer, cobertura parcial y cuenta sin esas campañas', () => {
    const card = (x: PanelPmax | null, extra: Record<string, unknown> = {}) => render(createElement(PmaxChannelsCard, { x, accountId: ID, currency: 'EUR', ...extra }));
    const ok = card(PMAX_OK);
    const t = text(ok);
    expect(t).toContain('Canales de Máximo rendimiento');
    expect(ok).toContain('aria-label="Reparto de las impresiones de Máximo rendimiento: Búsqueda de Google 20 %, Display 80 %"');
    expect(t).toContain('1.000 €');
    expect(t).toMatch(/Búsqueda de Google 60 % 20 % 75 %/);
    expect(t).toMatch(/Display 40 % 80 % 25 %/);
    expect(t).toContain('2 campañas de Máximo rendimiento · los últimos 30 días.');
    expect(ok).toContain(`href="/dashboard/ads/cuentas/${ID}/rendimiento?nivel=dispositivos"`);
    expect(t).toContain('Ver «Dispositivos y redes» en Rendimiento');
    // Con periodo elegido: sus palabras y el enlace con el periodo.
    const per = { key: '7', from: '2026-11-27', to: '2026-12-03', days: 7, q: { p: '7' } };
    const week = card(PMAX_OK, { per });
    expect(text(week)).toContain('2 campañas de Máximo rendimiento · los últimos 7 días.');
    expect(week).toMatch(/rendimiento\?nivel=dispositivos&amp;p=7"/);
    // Todo «mixto»: lo dice y no pinta ninguna barra.
    const mixed = card({ ...PMAX_OK, campaigns: 1, rows: [{ network: 'MIXED', label: 'Varias redes', cost: 500, impressions: 8000, conversions: 12 }] });
    expect(text(mixed)).toContain('Google da todo el gasto como «varias redes»: sin reparto.');
    expect(text(mixed)).toContain('500 € de gasto, 8.000 impresiones y 12 conversiones en 1 campaña de Máximo rendimiento.');
    expect(mixed).not.toContain('role="img"');
    expect(mixed).not.toContain('<table');
    // Casi todo «mixto»: dice qué parte, y tampoco reparte.
    const almost = card({ ...PMAX_OK, rows: [{ network: 'MIXED', label: 'Varias redes', cost: 95, impressions: 100, conversions: 1 }, { network: 'SEARCH', label: 'Búsqueda de Google', cost: 5, impressions: 10, conversions: 0 }] });
    expect(text(almost)).toContain('Google da el 95 % del gasto como «varias redes»: sin reparto.');
    expect(almost).not.toContain('role="img"');
    // Una parte «mixta» por debajo del umbral: se reparte y se avisa.
    const some = text(card({ ...PMAX_OK, rows: [...PMAX_OK.rows, { network: 'MIXED', label: 'Varias redes', cost: 250, impressions: 1000, conversions: 0 }] }));
    expect(some).toContain('20 % del gasto en «varias redes», sin repartir.');
    // Redes sin reconocer: tramo propio (gris) y una línea «Otras redes» sin el código de Google en el texto (tanda 2:
    // el código queda en data-red); no engordan Display ni Búsqueda.
    const odd = card({ ...PMAX_OK, rows: [...PMAX_OK.rows, { network: 'GMAIL', label: null, cost: 1000, impressions: 5000, conversions: 5 }] });
    expect(text(odd)).toContain('Otras redes: 1.000 € · 5 conv.');
    expect(text(odd)).not.toContain('GMAIL');
    expect(odd).toContain('data-red="GMAIL"');
    expect(odd).toContain('aria-label="Reparto del gasto de Máximo rendimiento: Búsqueda de Google 30 %, Display 20 %, Redes sin reconocer 50 %"');
    // Sin conversiones: se dice, sin barra ni columna de conversiones.
    const noConv = card({ ...PMAX_OK, rows: PMAX_OK.rows.map((r) => ({ ...r, conversions: 0 })) });
    expect(text(noConv)).toContain('Sin conversiones en el periodo.');
    expect(noConv.match(/role="img"/g)?.length).toBe(2);
    expect(text(noConv)).not.toContain('Conv.');
    // Cobertura parcial del periodo.
    // Auditoría U5: la cobertura parcial ya no va al pie de la tarjeta, sino una vez arriba del panel (freshnessLine).
    expect(text(card({ ...PMAX_OK, coverageFrom: '2026-11-20', lastDay: '2026-12-01' }))).not.toContain('Solo hay detalle');
    // Con campañas pero sin actividad en el periodo, y con el detalle sin descargar.
    expect(text(card({ ...PMAX_OK, rows: [] }))).toContain('Las 2 campañas de Máximo rendimiento no tienen gasto ni impresiones en los últimos 30 días.');
    const pending = card({ ...PMAX_OK, state: 'sin_descargar', rows: [] });
    expect(text(pending)).toContain('Aún no se ha descargado el reparto por redes de Máximo rendimiento');
    expect(pending).not.toContain('role="img"');
    // La cuenta no tiene Máximo rendimiento: una línea, sin tarjeta ni enlace.
    const none = card({ state: 'sin_pmax', campaigns: 0, rows: [], coverageFrom: null, lastDay: null });
    expect(none).not.toContain('<section');
    expect(none).not.toContain('<a ');
    expect(text(none)).toContain('Sin campañas de Máximo rendimiento.');
  });

  it('casos límite: sin referencia de gasto, solo Máximo rendimiento, días sin datos y palabras sin nota', () => {
    const noRef = text(render(createElement(PacePanel, { row: { ...ROW, reference: null, paceRatio: null } as typeof ROW, accountId: ID, currency: 'EUR' })));
    expect(noRef).toContain('sin referencia');
    expect(noRef).toContain('sin presupuesto previsto');
    expect(noRef).not.toContain('por encima de');
    expect(text(render(createElement(KeywordsCard, { k: { ...FULL.keywords!, state: 'solo_pmax', rows: [] }, accountId: ID, currency: 'EUR' })))).toContain('no tiene campañas de Búsqueda');
    expect(text(render(createElement(KeywordsCard, { k: { ...FULL.keywords!, rows: [kw('x', 0, 0)] }, accountId: ID, currency: 'EUR' })))).toContain('Ninguna palabra clave ha gastado');
    // Sin gasto, pero con el detalle a medias: lo dice (puede que el gasto esté en los días que faltan).
    expect(text(render(createElement(KeywordsCard, { k: { ...FULL.keywords!, rows: [], coverageFrom: '2026-11-20', lastDay: '2026-12-01' }, accountId: ID, currency: 'EUR' })))).toContain('Ninguna palabra clave ha gastado en los últimos 30 días. Solo hay detalle desde el 20 nov: todavía no cubre los 30 días.');
    const gap = text(render(createElement(CampaignChangesCard, { w: { ...FULL.why!, gap: true, chain: null }, accountId: ID, currency: 'EUR' })));
    expect(gap).toContain('sin comparar');
    expect(gap).toContain('sin comparación');
    expect(gap).not.toContain('+25 %');
    // Sin comparar, el periodo exacto se escribe igual.
    expect(gap).toContain('los 30 días hasta el 1 dic frente a los 30 anteriores · sin comparar: días sin datos');
    const noQs = text(render(createElement(QualityPanel, { q: { day: '2026-12-03', rows: [{ qs: null, impressions: 10, predictedCtr: null, creative: null, postClick: null }] }, accountId: ID })));
    expect(noQs).toContain('ninguna con nota de Google');
    expect(noQs).not.toContain('de 10 ·');
    const partial = text(render(createElement(IdeasPanel, { k: { ...FULL.keywords!, coverageFrom: '2026-11-20' }, q: null, accountId: ID, currency: 'EUR' })));
    expect(partial).toContain('desde el 20 nov');
    expect(partial).toContain('han traído conversiones desde el 20 nov.');
    expect(partial).not.toContain('en 30 días');
    const few = text(render(createElement(IdeasPanel, { k: { ...FULL.keywords!, rows: [kw('x', 1.4, 0, 2)] }, q: null, accountId: ID, currency: 'EUR' })));
    expect(few).toContain('Pocos datos todavía: tómalo como pista.');
  });

  it('páginas de destino: verde solo con todo bien y reciente; un fallo suelto o una comprobación antigua, en neutro y dicho', () => {
    const okRow = FULL.landings![1];
    const landing = (rows: PanelLanding[], now = NOW) => render(createElement(LandingPanel, { rows, accountId: ID, currency: 'EUR', now }));
    const good = landing([okRow]);
    expect(text(good)).toContain('Todas las comprobadas responden bien.');
    expect(good).toContain('text-success');
    expect(text(good)).toContain('Última comprobación: hoy');
    // Una falló una vez: ni verde ni «todas bien».
    const once = landing([okRow, { ...okRow, url: 'https://clinica.example/otra', ok: false, status: '500', failures: 1 }]);
    expect(text(once)).toContain('1 responde bien, 1 falló una vez (por confirmar)');
    expect(text(once)).toContain('0 con problema de 2 comprobadas');
    expect(once).not.toContain('text-success');
    expect(once).not.toContain('bg-success');
    expect(text(once)).not.toContain('Todas las comprobadas');
    // Comprobación de hace más de 24 h: neutro y lo dice.
    const old = landing([okRow], '2026-12-05T12:00:00.000Z');
    expect(text(old)).toContain('Todas las comprobadas respondían bien en la última comprobación.');
    expect(text(old)).toContain('Última comprobación: 3 dic');
    expect(text(old)).toMatch(/Última comprobación: 3 dic [\d:]+ · antigua/);
    expect(old).not.toContain('text-success');
    expect(old).not.toContain('bg-success');
    // Con problema: rojo, y el fallo suelto va en la nota.
    const bad = landing([FULL.landings![0], { ...okRow, ok: false, status: '500', failures: 1 }]);
    expect(bad).toContain('text-destructive');
    expect(text(bad)).toContain('1 por confirmar');
  });

  it('barras apiladas: «Resto» agrupa lo que no cabe y ninguna clave de React se repite', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const rows = ['Móvil', 'Ordenador', 'Tableta', 'Televisión', 'Otros', 'Resto'].map((device, i) => ({ device, network: 'Búsqueda de Google', cost: 100 - i * 10, impressions: 1000 - i * 100 }));
      const html = render(createElement(DevicesCard, { s: { state: 'ok', rows, coverageFrom: null, lastDay: null }, accountId: ID, currency: 'EUR' }));
      const t = text(html);
      expect(t).toContain('Resto');
      expect(t).not.toContain('Otros');
      expect(html).toMatch(/aria-label="Reparto del gasto: Móvil \d+ %, Ordenador \d+ %, Tableta \d+ %, Resto \d+ %"/);
      // Dos tramos con el mismo rótulo (no debería pasar, pero la clave no depende de ello).
      render(createElement(NetworksCard, { s: { state: 'ok', rows: [{ device: 'Móvil', network: 'YouTube', cost: 5, impressions: 5 }], coverageFrom: '2026-11-20', lastDay: '2026-12-01' }, accountId: ID, currency: 'EUR' }));
      expect(errors.mock.calls.filter((c) => String(c[0]).includes('same key'))).toEqual([]);
    } finally {
      errors.mockRestore();
    }
  });
});

describe('Ads · panel de la cuenta · carga y página', () => {
  const read = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf8');

  it('la carga es de servidor, aísla cada lectura y filtra por tenant y cuenta', () => {
    const src = read('lib', 'ads', 'resumen-panel.ts');
    expect(src.startsWith("import 'server-only';")).toBe(true);
    expect(src).toContain('export async function resumenPanel(tenantId: string, accountId: string, now: Date = new Date(), ');
    // Once lecturas (cuenta y cursor, y luego las nueve de las tarjetas: a las siete del 4 dic se suman recomendaciones de
    // Google y canales de Máximo rendimiento), cada una dentro de `safe` (su .catch con console.error y null).
    expect(src.match(/^\s+safe\('/gm)?.length).toBe(11);
    expect(src).toContain("safe('recomendaciones de Google', recommendations(tenantId, accountId))");
    expect(src).toContain("safe('canales de Máximo rendimiento', cur && range ? pmax(tenantId, accountId, range, cur.cursor) : Promise.resolve(null))");
    expect(src.match(/await Promise\.all\(\[/g)?.length).toBe(2);
    expect(src).toMatch(/return p\.catch\(\(e\) => \{\s*console\.error\(/);
    // Cada consulta propia lleva las dos condiciones.
    for (const table of ['adsChangeEvents', 'adsQualityDaily', 'adsLandingUrls', 'adsDailyKeyword', 'adsDailySegment', 'adsDetailEntity', 'adsCampaigns', 'adsAuditData']) {
      expect(src, table).toContain(`eq(${table}.tenantId, tenantId)`);
      expect(src, table).toContain(`eq(${table}.accountId, accountId)`);
    }
    // Ligera (revisor): ni la vista entera de Rendimiento ni la de la auditoría; el cursor de la descarga, una sola vez.
    expect(src).not.toMatch(/perfView\(|auditView\(/);
    // Las dos lecturas nuevas, cada una con tenant y cuenta en su propia consulta (no basta con que la tabla salga en otra).
    const fn = (name: string) => src.slice(src.indexOf(`async function ${name}(`), src.indexOf('\n}\n', src.indexOf(`async function ${name}(`)));
    const rec = fn('recommendations');
    expect(rec).toContain("and(eq(adsAuditData.tenantId, tenantId), eq(adsAuditData.accountId, accountId), eq(adsAuditData.kind, 'recomendaciones'))");
    expect(rec).toContain("if (!row.ok || !data || !Array.isArray(data.list)) return { state: 'no_comprobado', at };");
    expect(rec).not.toContain('row.error');
    expect(src).not.toMatch(/auditDataRows\(/);
    const px = fn('pmax');
    expect(px).toContain("and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId), eq(adsCampaigns.channelType, 'PERFORMANCE_MAX'))");
    expect(px).toContain('eq(adsDailySegment.tenantId, tenantId)');
    expect(px).toContain('eq(adsDailySegment.accountId, accountId)');
    expect(px).toContain('inArray(');
    expect(px).toContain('gte(adsDailySegment.day, r.from)');
    expect(px).toContain('lte(adsDailySegment.day, r.to)');
    // El rótulo de la red no se inventa: sin él viaja null y la regla la enseña aparte.
    expect(px).toContain('label: NETWORK_LABEL[x.network] ?? null');
    expect(src.match(/getSyncState\(/g)?.length).toBe(1);
    expect(src).toContain('effectiveDetailSince(cursor)');
    expect(src).toContain('auditCounts(items)');
    expect(src).toContain('guionTop(');
    // Solo lee: ni escribe ni llama a Google ni a la IA.
    expect(src).not.toMatch(/\.insert\(|\.update\(|\.delete\(|googleAds|anthropic|fetch\(/i);
  });

  it('las reglas son puras (sin servidor ni base de datos)', () => {
    const src = read('lib', 'ads', 'resumen-panel-rules.ts');
    expect(src).not.toContain('server-only');
    expect(src).not.toMatch(/from '@\/lib\/db|drizzle/);
  });

  // Ads v2 (22 dic 2026): ese Resumen vive entero en `resumen-anterior.tsx` (se abre con `?vista=estado`).
  it('la página carga el panel con lo demás de «Estado» y lo pinta entre la parte de arriba y la vista', () => {
    const src = read('app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'resumen-anterior.tsx');
    expect(src).toContain("resumenPanel(user.tenantId, accountId, now, chosen ? pq : pq.comparar === '0' ? { comparar: '0' } : undefined).catch(");
    const top = src.indexOf('<ResumenTop d={d} v={datos} ');
    const panel = src.indexOf('<ResumenPanel canEdit={canEdit} d={d} p={panel} />');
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
