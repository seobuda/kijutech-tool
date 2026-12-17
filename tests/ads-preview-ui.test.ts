// ADS-17-EXECUI (17 dic 2026): pintado en servidor (SSR) del ensayo de cambios en Planificación, con datos sintéticos.
//  - Plegado «Ensayar un cambio» con su resumen; fuente «Esta cuenta» separada de «Ejemplo ficticio».
//  - Sin ids ni customerId en el HTML; ningún botón de aplicar o ejecutar.
//  - Cuenta no disponible: mensaje y el ejemplo por defecto.
//  - Resultado: modo, riesgo, antes/después, vuelta atrás ensayada; comparación de dos o más ensayos.
//  - Presupuesto de texto: ≤ 150 palabras de prosa fuera de las opciones de los selectores.
//  - Reglas puras del formulario: valores de partida = el «antes»; valores enviados por técnica.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { buildRehearsal, type RawAccount } from '@/lib/ads/preview/build';
import { exampleAccount } from '@/lib/ads/preview/example';
import { simulateRehearsal } from '@/lib/ads/preview/simulate';
import type { RehearsalResult } from '@/lib/ads/preview/contract';

vi.mock('@/lib/ads/preview/actions', () => ({ simulateRehearsalAction: vi.fn(async () => ({ ok: false, error: 'simulado' })) }));
vi.mock('@/lib/ads/preview/load', () => ({ loadRealRehearsal: vi.fn(async () => null), loadRehearsal: vi.fn(async () => null) }));

import { ExecutionFold, unavailableBundle } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/execution-section';
import { CompareTable, ResultCard } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/execution-result';
import { fieldsFor, valuesFrom } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/execution-rehearsal';

const NOW = new Date('2026-12-17T10:00:00Z');
const ACC = '33333333-3333-4333-8333-333333333333';
const CUSTOMER = '9876543210';

const realRaw = (): RawAccount => ({
  source: 'real',
  simulated: false,
  scope: { tenantId: '11111111-1111-4111-8111-111111111111', clientId: '22222222-2222-4222-8222-222222222222', accountId: ACC, customerId: CUSTOMER },
  currency: 'EUR',
  capturedAt: '2026-12-17T06:00:00Z',
  live: false,
  campaigns: [{ nativeId: '77700011', name: 'Sintética A', status: 'ENABLED', channelType: 'SEARCH', biddingStrategyType: 'MAXIMIZE_CONVERSIONS', portfolio: false, budgetNativeId: '88800011', targetCpa: 40, schedule: null }],
  budgets: [{ nativeId: '88800011', amount: 50, period: 'DAILY', shared: false }],
  adGroups: [],
  proposals: [{ id: 'p1', capability: 'CUO-02', capLabel: 'Cuota perdida por presupuesto', title: 'Cuota perdida en A', risk: 'R2', status: 'mal', lines: ['Evidencia sintética'], campaignNativeIds: ['77700011'] }],
  limits: { agreed: true, monthlyBudgetMax: 2500, cplMax: 50 }
});

const text = (html: string) => html.replace(/<option[^>]*>[\s\S]*?<\/option>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ');
const words = (t: string) => (t.match(/[\p{L}\d]{2,}/gu) ?? []).length;
const ok = (r: RehearsalResult) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe('ensayo · pintado del plegado', () => {
  const example = buildRehearsal(exampleAccount(NOW)).bundle;
  const real = buildRehearsal(realRaw()).bundle;

  it('plegado con resumen, dos fuentes separadas, propuesta, técnica y campaña; sin ids ni botón de aplicar', () => {
    const html = renderToStaticMarkup(createElement(ExecutionFold, { accountId: ACC, real, example }));
    expect(html).toContain('Ensayar un cambio');
    expect(html).toContain('1 propuestas con ensayo · sin efectos en Google Ads');
    expect(html).toContain('data-bloque="ensayo"');
    expect(html).toContain('Esta cuenta');
    expect(html).toContain('Ejemplo ficticio');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Esta cuenta/);
    expect(html).toContain('Cuota perdida en A');
    expect(html).toContain('Sintética A');
    expect(html).toContain('Solo a mano con esta cuenta');
    for (const id of [CUSTOMER, '77700011', '88800011', '1234567890', '1001', '2001']) expect(html).not.toContain(id);
    expect(html).not.toMatch(/>\s*(Ejecutar|Aplicar|Confirmar)\b/);
    expect(html).not.toContain('Ejemplo · Urgencias');
  });

  it('presupuesto de texto: como mucho 150 palabras de prosa (sin contar las opciones)', () => {
    const html = renderToStaticMarkup(createElement(ExecutionFold, { accountId: ACC, real, example }));
    const n = words(text(html));
    expect(n, text(html)).toBeLessThanOrEqual(150);
  });

  it('cuenta no disponible: lo dice y arranca en el ejemplo, marcado como ficticio', () => {
    const html = renderToStaticMarkup(createElement(ExecutionFold, { accountId: ACC, real: unavailableBundle(example, 'Cuenta no disponible.'), example }));
    expect(html).toContain('Ensayo libre · sin efectos en Google Ads');
    expect(html).toMatch(/aria-pressed="true"[^>]*>Ejemplo ficticio/);
    expect(html).toContain('Datos inventados');
    expect(html).toContain('Ejemplo · Urgencias');
  });
});

describe('ensayo · resultado y comparación', () => {
  const realCtx = buildRehearsal(realRaw());
  const exCtx = buildRehearsal(exampleAccount(NOW));
  const a = ok(simulateRehearsal(realCtx, { source: 'real', proposalRef: 'P1', technique: 'T47', campaignRef: 'C1', values: { form: 'presupuesto', amount: 55 } }, NOW));
  const b = ok(simulateRehearsal(exCtx, { source: 'ejemplo', proposalRef: null, technique: 'T47', campaignRef: 'C3', values: { form: 'presupuesto', amount: 27 } }, NOW));

  it('tarjeta: modo, riesgo, fuente, antes/después, evidencia y vuelta atrás que deja todo igual', () => {
    const html = renderToStaticMarkup(createElement(ResultCard, { r: a }));
    expect(html).toContain('Hazlo a mano en Google Ads');
    expect(html).toContain('R2');
    expect(html).toContain('Esta cuenta');
    expect(html).toContain('Presupuesto diario');
    expect(html).toContain('+10 %');
    expect(html).toContain('Evidencia de la revisión (1)');
    expect(html).toContain('deja todo como estaba');
    expect(html).not.toContain(CUSTOMER);
  });

  it('tarjeta bloqueada: barrera a la vista, sin pasos a mano y marcada como ficticia', () => {
    const html = renderToStaticMarkup(createElement(ResultCard, { r: b }));
    expect(html).toContain('No se puede aplicar');
    expect(html).toContain('manos quietas');
    expect(html).toContain('Ejemplo ficticio');
    expect(html).not.toContain('Pasos en Google Ads');
  });

  it('comparación: solo con dos o más ensayos, una columna por ensayo', () => {
    expect(renderToStaticMarkup(createElement(CompareTable, { results: [a] }))).toBe('');
    const html = renderToStaticMarkup(createElement(CompareTable, { results: [a, b] }));
    expect(html).toContain('aria-label="Comparar ensayos"');
    expect(html).toContain(a.ref);
    expect(html).toContain(b.ref);
    expect(html).toContain('deja todo igual');
  });
});

describe('ensayo · reglas del formulario', () => {
  const example = buildRehearsal(exampleAccount(NOW)).bundle;
  it('los valores de partida son el «antes» de la campaña', () => {
    const c = example.campaigns.find((x) => x.name === 'Ejemplo · Reformas')!;
    const f = fieldsFor(c, example, 'T18');
    expect(f.amount).toBe('30');
    expect(f.cpc).toBe('1,2');
    expect(fieldsFor(c, example, 'T13')).toMatchObject({ startHour: 7, endHour: 24 });
  });
  it('los valores enviados dependen de la técnica y aceptan coma decimal', () => {
    const c = example.campaigns[0];
    const f = { ...fieldsFor(c, example, 'T47'), amount: '55,5', modifierPct: '' };
    expect(valuesFrom('T47', f)).toEqual({ form: 'presupuesto', amount: 55.5 });
    expect(valuesFrom('T36', f)).toEqual({ form: 'dispositivo', device: 'MOBILE', modifierPct: null });
    expect(valuesFrom('T15', { ...f, allDay: true })).toMatchObject({ form: 'horario', allDay: true });
    const bad = valuesFrom('T43', { ...f, targetCpa: 'abc' });
    expect(bad.form).toBe('objetivo_cpa');
    expect(Number.isNaN((bad as { targetCpa: number }).targetCpa)).toBe(true);
  });
});
