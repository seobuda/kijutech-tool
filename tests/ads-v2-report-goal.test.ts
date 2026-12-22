// R7: el informe solo valora el coste contra un objetivo pactado. Datos inventados, sin red ni base de datos.
import assert from 'node:assert/strict';
import { it as test } from 'vitest';
import { clientReportText, type ReportInput } from '../lib/ads/revision-rules';

type Goal = NonNullable<ReportInput['goal']>;

const VERDICT = /Dentro del objetivo|Por encima del objetivo/;
const NO_GOAL = /Sin objetivo fiable: aún no podemos valorar el coste por (contacto|venta|cita) contra un objetivo pactado\./;

const goal = (over: Partial<Goal> = {}): Goal => ({ kind: 'acordado', cpl: 50, budget: null, outcome: 'ventas', ...over });

const closeWith = (over: Partial<ReportInput['close']> = {}): ReportInput['close'] => ({
  spend: 4000, conversions: 100, cpl: 40, complete: true, missingDays: 0, verdict: '', ...over,
});

const report = (over: Partial<ReportInput> = {}): string => clientReportText({
  clientName: 'Cliente de prueba',
  accountName: 'Cuenta de prueba',
  month: '2026-11-01',
  currency: 'EUR',
  goal: goal(),
  close: closeWith(),
  prevMonth: null,
  measurementBroken: false,
  split: {
    nonBrand: { cost: 0, conversions: 0 },
    brand: { cost: 0, conversions: 0 },
    automatic: { cost: 0, conversions: 0 },
    termsAvailable: false,
    automaticNames: [],
  },
  value: [],
  outside: [],
  forecast: null,
  lastForecastLine: null,
  asks: [],
  ...over,
}).body;

test('objetivo acordado: dice si se cumple con el mes completo y la medición sana', () => {
  const within = report();
  assert.match(within, /Lo pactado:/);
  assert.match(within, /Dentro del objetivo\./);
  assert.doesNotMatch(within, NO_GOAL);

  const above = report({ close: closeWith({ spend: 6000, cpl: 60 }) });
  assert.match(above, /Por encima del objetivo/);
  assert.doesNotMatch(above, /Dentro del objetivo/);
  assert.doesNotMatch(above, NO_GOAL);
});

for (const kind of ['provisional', 'linea_base'] as const) {
  test(`objetivo ${kind}: el coste anterior es referencia y nunca se valora`, () => {
    for (const cpl of [40, 60]) {
      const body = report({ goal: goal({ kind }), close: closeWith({ spend: cpl * 100, cpl }) });
      assert.match(body, /Solo como referencia, no como objetivo:/);
      assert.match(body, kind === 'linea_base' ? /lo que costaba cada venta antes/ : /la estimación provisional por venta/);
      assert.match(body, NO_GOAL);
      assert.doesNotMatch(body, VERDICT);
      assert.doesNotMatch(body, /Lo pactado:/);
    }
  });
}

test('sin objetivo: lo dice y no inventa una referencia', () => {
  const body = report({ goal: null });
  assert.match(body, /Sin objetivo fiable: aún no podemos valorar el coste por contacto contra un objetivo pactado\./);
  assert.doesNotMatch(body, VERDICT);
  assert.doesNotMatch(body, /Solo como referencia/);
});

test('objetivo acordado sin coste fijado: no se puede valorar', () => {
  const body = report({ goal: goal({ cpl: null }) });
  assert.match(body, NO_GOAL);
  assert.doesNotMatch(body, VERDICT);
});

test('mes incompleto: no valora ningún tipo de objetivo', () => {
  const close = closeWith({ complete: false, missingDays: 2 });
  const agreed = report({ close });
  assert.match(agreed, /Resultado provisional/);
  assert.match(agreed, /Lo pactado:/);
  assert.doesNotMatch(agreed, VERDICT);
  assert.doesNotMatch(agreed, NO_GOAL);

  for (const kind of ['provisional', 'linea_base'] as const) {
    const body = report({ goal: goal({ kind }), close });
    assert.match(body, NO_GOAL);
    assert.doesNotMatch(body, VERDICT);
  }
});

test('medición rota: avisa y no valora ningún tipo de objetivo', () => {
  const agreed = report({ measurementBroken: true });
  assert.match(agreed, /La medición de contactos falló algunos días/);
  assert.doesNotMatch(agreed, VERDICT);
  assert.doesNotMatch(agreed, NO_GOAL);

  for (const kind of ['provisional', 'linea_base'] as const) {
    const body = report({ goal: goal({ kind }), measurementBroken: true });
    assert.match(body, /La medición de contactos falló algunos días/);
    assert.match(body, NO_GOAL);
    assert.doesNotMatch(body, VERDICT);
  }
});
