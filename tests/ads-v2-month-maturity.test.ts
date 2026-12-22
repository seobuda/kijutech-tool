import { describe, expect, it } from 'vitest';
import { closeMonth } from '@/lib/ads/revision-rules';

type Input = Parameters<typeof closeMonth>[0];
type Row = Input['daily'][number];

// Datos sintéticos. Solo los campos que lee closeMonth: si DayRow exige más, tsc debe señalarlo aquí (sin casts).
const row = (day: string, cost: number, conversions: number): Row => ({ day, cost, conversions });

/** Días con descarga confirmada, p. ej. covered('2026-11', 1, 28). */
const covered = (month: string, from: number, to: number): Set<string> =>
  new Set(Array.from({ length: to - from + 1 }, (_, i) => `${month}-${String(from + i).padStart(2, '0')}`));

const NO_FIGURES = {
  status: 'pending',
  stage: 'previo',
  spend: null,
  projection: null,
  conversions: null,
  deviation: null,
  cpl: null,
  effective: null,
  verdict: 'sin_referencia',
  complete: false,
  missingDays: 0,
  elapsed: 0
};

describe('closeMonth: madurez del mes', () => {
  it('los días 1, 2 y 3 del mes en curso está pendiente, con null y no con ceros', () => {
    for (const today of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      const calc = closeMonth({
        month: '2026-12-01',
        today,
        daily: [row('2026-11-30', 700, 70), row('2026-12-01', 900, 90), row('2026-12-02', 800, 80)],
        covered: covered('2026-12', 1, 3),
        reference: { amount: 3100, mode: 'presupuestos' },
        band: null
      });
      expect(calc, today).toMatchObject({
        ...NO_FIGURES,
        month: '2026-12-01',
        calendarFinished: false,
        monthMature: false,
        reference: { amount: 3100, mode: 'presupuestos' },
        band: { min: 2790, max: 3410 }
      });
    }
  });

  it('el día 4 solo cuenta el día 1', () => {
    const calc = closeMonth({
      month: '2026-12-01',
      today: '2026-12-04',
      daily: [
        row('2026-11-30', 600, 60),
        row('2026-12-01', 100, 4),
        row('2026-12-02', 900, 90),
        row('2026-12-03', 800, 80),
        row('2026-12-04', 700, 70)
      ],
      covered: covered('2026-12', 1, 4),
      reference: { amount: 3100, mode: 'presupuestos' },
      band: null
    });
    expect(calc).toMatchObject({
      status: 'ready',
      stage: 'previo',
      calendarFinished: false,
      monthMature: false,
      effective: { from: '2026-12-01', to: '2026-12-01' },
      elapsed: 1,
      spend: 100,
      conversions: 4,
      cpl: 25,
      projection: 3100,
      deviation: 0,
      verdict: 'en_banda',
      complete: true,
      missingDays: 0
    });
  });

  it('el día 1 el mes anterior excluye sus 2 últimos días y aún no es final', () => {
    const calc = closeMonth({
      month: '2026-11-01',
      today: '2026-12-01',
      daily: [
        row('2026-11-27', 100, 2),
        row('2026-11-28', 180, 5),
        row('2026-11-29', 900, 90),
        row('2026-11-30', 800, 80)
      ],
      // Los días 29 y 30 no están descargados: al no ser maduros, no cuentan como faltantes.
      covered: covered('2026-11', 1, 28),
      reference: null,
      band: null
    });
    expect(calc).toMatchObject({
      status: 'ready',
      stage: 'previo',
      calendarFinished: true,
      monthMature: false,
      effective: { from: '2026-11-01', to: '2026-11-28' },
      elapsed: 28,
      spend: 280,
      conversions: 7,
      cpl: 40,
      projection: 300,
      deviation: null,
      verdict: 'sin_referencia',
      complete: true,
      missingDays: 0
    });
  });

  it('el día 2 el mes anterior excluye solo su último día', () => {
    const calc = closeMonth({
      month: '2026-11-01',
      today: '2026-12-02',
      daily: [row('2026-11-28', 180, 5), row('2026-11-29', 110, 3), row('2026-11-30', 800, 80)],
      covered: covered('2026-11', 1, 30),
      reference: null,
      band: null
    });
    expect(calc).toMatchObject({
      status: 'ready',
      stage: 'previo',
      calendarFinished: true,
      monthMature: false,
      effective: { from: '2026-11-01', to: '2026-11-29' },
      elapsed: 29,
      spend: 290,
      conversions: 8,
      cpl: 36.25,
      projection: 300
    });
  });

  it('el día 3 el mes anterior está completo y no suma días de los meses vecinos', () => {
    const calc = closeMonth({
      month: '2026-11-01',
      today: '2026-12-03',
      daily: [
        row('2026-10-31', 900, 90),
        row('2026-11-01', 100, 2),
        row('2026-11-30', 200, 4),
        row('2026-12-01', 800, 80)
      ],
      covered: covered('2026-11', 1, 30),
      reference: null,
      band: null
    });
    expect(calc).toMatchObject({
      status: 'ready',
      stage: 'final',
      calendarFinished: true,
      monthMature: true,
      effective: { from: '2026-11-01', to: '2026-11-30' },
      elapsed: 30,
      spend: 300,
      conversions: 6,
      cpl: 50,
      projection: 300,
      complete: true,
      missingDays: 0
    });
  });

  it('respeta febrero bisiesto, febrero normal y el cambio de año', () => {
    const cases = [
      { month: '2028-02-01', today: '2028-03-02', to: '2028-02-28', elapsed: 28, monthMature: false, stage: 'previo' },
      { month: '2028-02-01', today: '2028-03-03', to: '2028-02-29', elapsed: 29, monthMature: true, stage: 'final' },
      { month: '2027-02-01', today: '2027-03-03', to: '2027-02-28', elapsed: 28, monthMature: true, stage: 'final' },
      { month: '2026-12-01', today: '2027-01-02', to: '2026-12-30', elapsed: 30, monthMature: false, stage: 'previo' },
      { month: '2026-12-01', today: '2027-01-03', to: '2026-12-31', elapsed: 31, monthMature: true, stage: 'final' }
    ];
    for (const c of cases) {
      const calc = closeMonth({ month: c.month, today: c.today, daily: [], covered: new Set<string>(), reference: null, band: null });
      expect(calc, `${c.month} visto el ${c.today}`).toMatchObject({
        status: 'ready',
        stage: c.stage,
        calendarFinished: true,
        monthMature: c.monthMature,
        effective: { from: c.month, to: c.to },
        elapsed: c.elapsed
      });
    }
  });

  it('distingue descarga incompleta, cero real y pendiente', () => {
    const base = { month: '2026-12-01', today: '2026-12-08', reference: null, band: null };

    const incomplete = closeMonth({
      ...base,
      daily: [row('2026-12-01', 60, 2), row('2026-12-02', 40, 2)],
      covered: new Set(['2026-12-01', '2026-12-02', '2026-12-04'])
    });
    expect(incomplete).toMatchObject({ status: 'ready', spend: 100, conversions: 4, elapsed: 5, complete: false, missingDays: 2 });

    const realZero = closeMonth({ ...base, daily: [], covered: covered('2026-12', 1, 5) });
    expect(realZero).toMatchObject({
      status: 'ready',
      spend: 0,
      conversions: 0,
      projection: 0,
      cpl: null,
      elapsed: 5,
      complete: true,
      missingDays: 0
    });

    // Un mes maduro es final aunque falten descargas: la cobertura se informa aparte.
    const matureWithGaps = closeMonth({
      ...base,
      month: '2026-11-01',
      daily: [row('2026-11-10', 50, 1)],
      covered: covered('2026-11', 1, 28)
    });
    expect(matureWithGaps).toMatchObject({ status: 'ready', stage: 'final', monthMature: true, complete: false, missingDays: 2 });
  });

  it('proyecta el mes con los días maduros, no con los transcurridos', () => {
    const calc = closeMonth({
      month: '2026-12-01',
      today: '2026-12-13',
      daily: [
        row('2026-12-01', 400, 8),
        row('2026-12-10', 600, 12),
        row('2026-12-11', 900, 90),
        row('2026-12-12', 900, 90),
        row('2026-12-13', 900, 90)
      ],
      covered: covered('2026-12', 1, 13),
      reference: { amount: 2500, mode: 'acuerdo' },
      band: null
    });
    expect(calc).toMatchObject({
      status: 'ready',
      effective: { from: '2026-12-01', to: '2026-12-10' },
      elapsed: 10,
      spend: 1000,
      conversions: 20,
      cpl: 50,
      projection: 3100,
      band: { min: 2250, max: 2750 },
      deviation: 0.24,
      verdict: 'por_encima'
    });
  });

  it('un mes futuro queda pendiente y conserva referencia y banda', () => {
    const calc = closeMonth({
      month: '2027-01-01',
      today: '2026-12-22',
      daily: [row('2026-12-19', 900, 90), row('2027-01-01', 800, 80)],
      covered: new Set(['2026-12-19', '2027-01-01']),
      reference: { amount: 1200, mode: 'acuerdo' },
      band: { min: 1000, max: 1500 }
    });
    expect(calc).toMatchObject({
      ...NO_FIGURES,
      month: '2027-01-01',
      calendarFinished: false,
      monthMature: false,
      reference: { amount: 1200, mode: 'acuerdo' },
      band: { min: 1000, max: 1500 }
    });
  });

  it('un mes antiguo conserva sus 2 últimos días', () => {
    const calc = closeMonth({
      month: '2026-09-01',
      today: '2026-12-22',
      daily: [row('2026-09-28', 100, 1), row('2026-09-29', 200, 2), row('2026-09-30', 300, 3)],
      covered: covered('2026-09', 1, 30),
      reference: null,
      band: null
    });
    expect(calc).toMatchObject({
      status: 'ready',
      stage: 'final',
      calendarFinished: true,
      monthMature: true,
      effective: { from: '2026-09-01', to: '2026-09-30' },
      elapsed: 30,
      spend: 600,
      conversions: 6,
      cpl: 100,
      projection: 600,
      complete: true,
      missingDays: 0
    });
  });
});
