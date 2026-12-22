import { describe, expect, it } from 'vitest';
import { carteraMaturity } from '../lib/ads/cartera-maturity';
import { maturePeriod } from '../lib/ads/periodo';
import type { RawPeriodQuery } from '../lib/ads/periodo';

const MES: RawPeriodQuery = { p: 'mes' };
const MADRID = '2027-01-03';
const TOKIO = '2027-01-04';

const dosZonas = () =>
  new Map([
    ['madrid', MADRID],
    ['tokio', TOKIO],
  ]);

describe('carteraMaturity', () => {
  it('mes en curso: Madrid 3 ene pendiente y Tokio 4 ene lista', () => {
    const r = carteraMaturity(MES, MADRID, dosZonas());

    expect(r.status).toBe('mixed');
    expect(r.pendingIds).toEqual(['madrid']);
    expect(r.accounts.get('madrid')?.effective).toBeNull();
    expect(r.accounts.get('madrid')?.readyOn).toBe('2027-01-04');
    expect(Array.from(r.readyRanges.keys())).toEqual(['tokio']);
    expect(r.readyRanges.get('tokio')).toMatchObject({ from: '2027-01-01', to: '2027-01-01' });
    expect(r.span).toEqual({ from: '2026-12-31', to: '2027-01-01' });
    expect(r.commonEffective).toBeNull();
  });

  it('la agencia pendiente no deja pendiente a una cartera lista', () => {
    const r = carteraMaturity(MES, MADRID, new Map([['tokio', TOKIO]]));

    expect(r.agency.status).toBe('pending');
    expect(r.status).toBe('ready');
    expect(r.pendingIds).toEqual([]);
    expect(r.commonEffective).toMatchObject({ from: '2027-01-01', to: '2027-01-01' });
  });

  it('frontera de mes: cada cuenta usa el mes de su fecha local', () => {
    const r = carteraMaturity(
      MES,
      '2027-01-31',
      new Map([
        ['madrid', '2027-01-31'],
        ['tokio', '2027-02-01'],
      ]),
    );

    expect(r.accounts.get('madrid')?.requested.from).toBe('2027-01-01');
    expect(r.accounts.get('tokio')?.requested.from).toBe('2027-02-01');
    expect(r.readyRanges.get('madrid')).toMatchObject({ from: '2027-01-01', to: '2027-01-28' });
    expect(r.pendingIds).toEqual(['tokio']);
    expect(r.status).toBe('mixed');
    expect(r.span).toEqual({ from: '2026-12-04', to: '2027-01-28' });
  });

  it('últimos 30 días: todas listas con rangos distintos y sin periodo común', () => {
    const r = carteraMaturity({}, MADRID, dosZonas());

    expect(r.status).toBe('ready');
    expect(r.readyRanges.get('madrid')).toMatchObject({ from: '2026-12-02', to: '2026-12-31' });
    expect(r.readyRanges.get('tokio')).toMatchObject({ from: '2026-12-03', to: '2027-01-01' });
    expect(r.commonEffective).toBeNull();
    expect(r.span).toEqual({ from: '2026-11-02', to: '2027-01-01' });
  });

  it('respeta defaultDays en la agencia y en las cuentas', () => {
    const r = carteraMaturity({}, MADRID, new Map([['madrid', MADRID]]), 7);

    expect(r.agency.effective).toMatchObject({ from: '2026-12-25', to: '2026-12-31' });
    expect(r.commonEffective).toEqual(r.agency.effective);
  });

  it('fechas a mano ya maduras: periodo común entre zonas', () => {
    const r = carteraMaturity({ desde: '2026-12-01', hasta: '2026-12-15' }, MADRID, dosZonas());

    expect(r.status).toBe('ready');
    expect(r.commonEffective).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-15',
      prevFrom: '2026-11-16',
      prevTo: '2026-11-30',
    });
    expect(r.span).toEqual({ from: '2026-11-16', to: '2026-12-15' });
  });

  it('fechas a mano pendientes: conserva lo pedido y no inventa rangos', () => {
    const r = carteraMaturity({ desde: '2027-01-02', hasta: '2027-01-02' }, MADRID, dosZonas());

    expect(r.status).toBe('pending');
    expect(r.pendingIds).toEqual(['madrid', 'tokio']);
    expect(r.accounts.get('madrid')?.requested.from).toBe('2027-01-02');
    expect(r.accounts.get('tokio')?.requested.from).toBe('2027-01-02');
    expect(r.readyRanges.size).toBe(0);
    expect(r.span).toBeNull();
    expect(r.commonEffective).toBeNull();
  });

  it('comparar=0: el tramo no incluye la comparación', () => {
    const r = carteraMaturity(
      { desde: '2026-12-01', hasta: '2026-12-15', comparar: '0' },
      MADRID,
      dosZonas(),
    );

    expect(r.commonEffective?.compare).toBe(false);
    expect(r.span).toEqual({ from: '2026-12-01', to: '2026-12-15' });
  });

  it('sin cuentas: vacía, aunque la agencia tenga periodo', () => {
    const r = carteraMaturity({}, MADRID, new Map());

    expect(r.status).toBe('empty');
    expect(r.agency).toEqual(maturePeriod({}, MADRID));
    expect(r.accounts.size).toBe(0);
    expect(r.readyRanges.size).toBe(0);
    expect(r.pendingIds).toEqual([]);
    expect(r.span).toBeNull();
    expect(r.commonEffective).toBeNull();
  });

  it('cada cuenta coincide con maturePeriod de su ficha', () => {
    const queries: RawPeriodQuery[] = [
      {},
      MES,
      { ...MES, comparar: '0' },
      { desde: '2026-12-01', hasta: '2026-12-15' },
      { desde: '2027-01-02', hasta: '2027-01-02' },
    ];

    for (const q of queries) {
      const r = carteraMaturity(q, MADRID, dosZonas());
      expect(r.agency).toEqual(maturePeriod(q, MADRID, 30));
      expect(r.accounts.get('madrid')).toEqual(maturePeriod(q, MADRID, 30));
      expect(r.accounts.get('tokio')).toEqual(maturePeriod(q, TOKIO, 30));
    }
  });
});
