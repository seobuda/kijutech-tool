// Cifras maduras de la cartera (R2): `carteraMaturity` + `matureCarteraFigures`. Puro: sin base de datos ni red.
// Las fechas y cifras esperadas van escritas a mano; `daysOf` solo se usa para rellenar la cobertura.
import { describe, expect, it } from 'vitest';
import { carteraMaturity } from '@/lib/ads/cartera-maturity';
import { matureCarteraFigures, type CarteraDailyRow } from '@/lib/ads/cartera-rules';
import { daysOf } from '@/lib/ads/datos';
import type { RawPeriodQuery } from '@/lib/ads/periodo';

type Cuenta = { id: string; today: string; currency?: string | null };

const MES: RawPeriodQuery = { p: 'mes' };
/** Tres días ya maduros el 21 dic; su comparación es del 28 al 30 nov. */
const TRES_DIAS: RawPeriodQuery = { desde: '2026-12-01', hasta: '2026-12-03' };
const HOY = '2026-12-21';
const MADRID: Cuenta = { id: 'madrid', today: '2027-01-03' };
const TOKIO: Cuenta = { id: 'tokio', today: '2027-01-04' };

const row = (accountId: string, day: string, conversions: number, cost = 10): CarteraDailyRow => ({
  accountId,
  day,
  cost,
  impressions: 100,
  clicks: 10,
  conversions
});

/** Días con cobertura completa de cada cuenta, como [desde, hasta]. */
const coverage = (spans: Record<string, [string, string]>) =>
  new Map(Object.entries(spans).map(([id, [from, to]]) => [id, new Set(daysOf(from, to))]));

function figures(q: RawPeriodQuery, cuentas: Cuenta[], rows: CarteraDailyRow[] = [], covered = coverage({}), agencyToday = cuentas[0].today) {
  const maturity = carteraMaturity(q, agencyToday, new Map(cuentas.map((c) => [c.id, c.today])));
  const accounts = cuentas.map((c) => ({ id: c.id, currency: c.currency === undefined ? 'EUR' : c.currency }));
  return matureCarteraFigures(accounts, rows, covered, maturity);
}

describe('matureCarteraFigures: cuentas pendientes', () => {
  it('mes con Madrid 3 ene pendiente y Tokio 4 ene lista: ni cero ni hueco falso', () => {
    const f = figures(
      MES,
      [MADRID, TOKIO],
      [row('madrid', '2027-01-01', 99), row('tokio', '2027-01-01', 5), row('tokio', '2026-12-31', 8)],
      coverage({ tokio: ['2026-12-31', '2027-01-01'] })
    );

    expect(f.range).toBeNull();
    expect(f.periods.madrid).toMatchObject({ status: 'pending', cur: null, prev: null, gapCur: 0, gapPrev: 0 });
    expect(f.periods.tokio.status).toBe('ready');
    expect(f.periods.tokio.cur?.conversions).toBe(5);
    expect(f.periods.tokio.prev?.conversions).toBe(8);
    expect(f.totals).toHaveLength(1);
    expect(f.totals[0]).toMatchObject({ accounts: 2, withData: 1, pendingAccounts: 1, gapAccounts: 0, prev: null, gap: true, series: [] });
    expect(f.totals[0].cur?.conversions).toBe(5);
  });

  it('todas pendientes: conserva las cuentas de cada moneda y no inventa rangos', () => {
    const f = figures(MES, [MADRID, { ...MADRID, id: 'bilbao' }, { ...MADRID, id: 'lisboa', currency: 'USD' }]);

    expect(f.range).toBeNull();
    expect(f.maturity?.status).toBe('pending');
    expect(f.maturity?.readyRanges.size).toBe(0);
    expect(Object.values(f.periods).map((p) => p.maturity?.effective)).toEqual([null, null, null]);
    expect(f.totals.map((t) => [t.currency, t.accounts, t.pendingAccounts])).toEqual([
      ['EUR', 2, 2],
      ['USD', 1, 1]
    ]);
    for (const t of f.totals) expect(t).toMatchObject({ withData: 0, cur: null, prev: null, gapAccounts: 0, gap: true, series: [] });
  });

  it('una pendiente en otra moneda no quita la serie ni la comparación a la que está lista', () => {
    const f = figures(
      MES,
      [TOKIO, { ...MADRID, currency: 'USD' }],
      [row('tokio', '2027-01-01', 5)],
      coverage({ tokio: ['2026-12-31', '2027-01-01'] })
    );
    const eur = f.totals.find((t) => t.currency === 'EUR');
    const usd = f.totals.find((t) => t.currency === 'USD');

    expect(eur).toMatchObject({ pendingAccounts: 0, gap: false });
    expect(eur?.prev?.conversions).toBe(0);
    expect(eur?.series.map((d) => [d.day, d.m?.conversions])).toEqual([['2027-01-01', 5]]);
    expect(usd).toMatchObject({ pendingAccounts: 1, gap: true, series: [] });
  });
});

describe('matureCarteraFigures: cobertura', () => {
  it('madura sin filas ni cobertura: sin cifra y con huecos', () => {
    const f = figures(TRES_DIAS, [{ id: 'a', today: HOY }]);

    expect(f.periods.a).toMatchObject({ status: 'ready', cur: null, prev: null, gapCur: 3, gapPrev: 3 });
    expect(f.totals[0]).toMatchObject({ withData: 0, cur: null, prev: null, gapAccounts: 1, pendingAccounts: 0, gap: true });
  });

  it('madura sin filas y con cobertura completa: es un 0 de verdad', () => {
    const f = figures(TRES_DIAS, [{ id: 'a', today: HOY }], [], coverage({ a: ['2026-11-28', '2026-12-03'] }));

    expect(f.periods.a).toMatchObject({ gapCur: 0, gapPrev: 0 });
    expect(f.periods.a.cur).toMatchObject({ cost: 0, conversions: 0 });
    expect(f.periods.a.prev).toMatchObject({ cost: 0, conversions: 0 });
    expect(f.totals[0]).toMatchObject({ withData: 1, gapAccounts: 0, gap: false });
  });

  it('comparar=0: no leer el periodo anterior no es un hueco', () => {
    const q = { ...TRES_DIAS, comparar: '0' };
    const rows = [row('a', '2026-12-01', 4), row('a', '2026-11-30', 99)];
    const completa = figures(q, [{ id: 'a', today: HOY }], rows, coverage({ a: ['2026-12-01', '2026-12-03'] }));

    expect(completa.periods.a).toMatchObject({ prev: null, gapCur: 0, gapPrev: 0 });
    expect(completa.totals[0]).toMatchObject({ prev: null, gapAccounts: 0, gap: false });
    expect(completa.totals[0].cur?.conversions).toBe(4);

    // Un hueco del propio periodo sí se sigue avisando.
    const conHueco = figures(q, [{ id: 'a', today: HOY }], rows, coverage({ a: ['2026-12-01', '2026-12-02'] }));
    expect(conHueco.periods.a).toMatchObject({ gapCur: 1, gapPrev: 0 });
    expect(conHueco.totals[0]).toMatchObject({ gapAccounts: 1, gap: true });
  });
});

describe('matureCarteraFigures: totales y series', () => {
  it('no suma monedas distintas; sin moneda guardada cuenta como euros', () => {
    const f = figures(
      TRES_DIAS,
      [
        { id: 'us', today: HOY, currency: 'USD' },
        { id: 'a', today: HOY },
        { id: 'b', today: HOY, currency: null }
      ],
      [row('us', '2026-12-01', 1, 500), row('a', '2026-12-01', 2, 30), row('b', '2026-12-02', 3, 12)]
    );

    expect(f.totals.map((t) => [t.currency, t.accounts, t.cur?.cost, t.cur?.conversions])).toEqual([
      ['EUR', 2, 42, 5],
      ['USD', 1, 500, 1]
    ]);
  });

  it('zonas con rangos distintos: cada una suma lo suyo y no hay serie', () => {
    // Madrid: 2 dic a 31 dic. Tokio: 3 dic a 1 ene.
    const f = figures(
      {},
      [MADRID, TOKIO],
      [row('madrid', '2026-12-02', 3), row('madrid', '2027-01-01', 100), row('tokio', '2026-12-02', 50), row('tokio', '2027-01-01', 7)],
      coverage({ madrid: ['2026-11-02', '2026-12-31'], tokio: ['2026-11-03', '2027-01-01'] })
    );

    expect(f.range).toBeNull();
    expect(f.periods.madrid.cur?.conversions).toBe(3);
    expect(f.periods.tokio.cur?.conversions).toBe(7);
    expect(f.totals[0]).toMatchObject({ withData: 2, pendingAccounts: 0, gap: false, series: [] });
    expect(f.totals[0].cur?.conversions).toBe(10);
    expect(f.totals[0].prev?.conversions).toBe(50);
  });

  it('mismo rango: mantiene la serie, con 0 si hay cobertura y hueco si no', () => {
    const f = figures(
      TRES_DIAS,
      [
        { id: 'a', today: HOY },
        { id: 'b', today: HOY }
      ],
      [row('a', '2026-12-01', 2), row('b', '2026-12-01', 3)],
      coverage({ a: ['2026-11-28', '2026-12-02'], b: ['2026-11-28', '2026-12-02'] })
    );

    expect(f.range).toMatchObject({ from: '2026-12-01', to: '2026-12-03' });
    expect(f.totals[0].series.map((d) => [d.day, d.m ? d.m.conversions : null])).toEqual([
      ['2026-12-01', 5],
      ['2026-12-02', 0],
      ['2026-12-03', null]
    ]);
  });

  it('no suma filas de fuera del periodo ni de otras cuentas', () => {
    const f = figures(
      TRES_DIAS,
      [{ id: 'a', today: HOY }],
      [
        row('a', '2026-11-27', 100),
        row('a', '2026-11-28', 1),
        row('a', '2026-12-03', 2),
        row('a', '2026-12-04', 100),
        row('ajena', '2026-12-02', 100)
      ],
      coverage({ a: ['2026-11-27', '2026-12-04'] })
    );

    expect(Object.keys(f.periods)).toEqual(['a']);
    expect(f.totals[0].cur?.conversions).toBe(2);
    expect(f.totals[0].prev?.conversions).toBe(1);
    expect(f.totals[0].series.map((d) => d.m?.conversions)).toEqual([0, 0, 2]);
  });

  it('anexo A, 30 días vistos el 21 dic: 72 → 58 ventas, sin los días inmaduros', () => {
    const f = figures(
      {},
      [{ id: 'tienda', today: HOY }],
      [
        row('tienda', '2026-11-18', 72),
        row('tienda', '2026-11-19', 20),
        row('tienda', '2026-12-18', 38),
        row('tienda', '2026-12-19', 999),
        row('tienda', '2026-12-20', 999),
        row('tienda', '2026-12-21', 999)
      ],
      coverage({ tienda: ['2026-10-20', '2026-12-18'] })
    );

    expect(f.range).toMatchObject({ from: '2026-11-19', to: '2026-12-18', prevFrom: '2026-10-20', prevTo: '2026-11-18' });
    expect(f.periods.tienda).toMatchObject({ gapCur: 0, gapPrev: 0 });
    expect(f.totals[0].cur?.conversions).toBe(58);
    expect(f.totals[0].prev?.conversions).toBe(72);
    expect(f.totals[0].gap).toBe(false);
    expect(f.totals[0].series).toHaveLength(30);
  });
});
