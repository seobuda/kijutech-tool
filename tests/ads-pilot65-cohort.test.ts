import { describe, expect, it } from 'vitest';
import { cohort, type CohortLead } from '@/lib/ads/pilot-cohort';

const F = '2026-11-01', T = '2026-11-30';
const L = (stage: string, n = 1, campaign: string | null = '10', day = '2026-11-15'): CohortLead[] => Array.from({ length: n }, () => ({ day, campaign, stage }));
const run = (leads: CohortLead[], spend: number | null = 100, campaigns: string[] = ['10']) => cohort(leads, campaigns, F, T, spend);

describe('cohort', () => {
  it('aísla fechas inclusivas y campañas; lista vacía es toda la cuenta', () => {
    const leads = [...L('valido', 1, '10', F), ...L('valido', 1, '10', T), ...L('valido', 1, '10', '2026-10-31'), ...L('valido', 1, '10', '2026-12-01'),
      ...L('valido', 1, '20'), ...L('valido', 1, null)];
    expect(run(leads).total).toBe(2);
    expect(run(leads, 100, ['20']).total).toBe(1);
    expect(run(leads, 100, []).total).toBe(4);
  });
  it('cuenta etapas; desconocida y nuevo sin marcar; venta es cualificado', () => {
    const r = run([...L('nuevo'), ...L('raro'), ...L('valido'), ...L('no_valido'), ...L('cualificado'), ...L('venta')]);
    expect(r).toMatchObject({ total: 6, marked: 4, qualified: 2, sales: 1, limited: true, cpq: null, cps: null });
  });
  it('umbral de 10 marcados y cobertura del 60 %', () => {
    const ok = [...L('cualificado', 3), ...L('venta', 3), ...L('valido', 6), ...L('nuevo', 8)];
    expect(run(ok)).toMatchObject({ total: 20, marked: 12, limited: false, cpq: 16.67, cps: 33.33 });
    expect(run([...ok, ...L('nuevo')]).limited).toBe(true);
    expect(run([...L('cualificado', 9)]).limited).toBe(true);
    expect(run([...L('cualificado', 10)])).toMatchObject({ limited: false, cpq: 10, cps: null });
  });
  it('sin costes con gasto inválido o denominador cero', () => {
    const base = [...L('cualificado', 5), ...L('valido', 5)];
    for (const s of [null, NaN, -1, Infinity]) expect(run(base, s)).toMatchObject({ cpq: null, cps: null });
    expect(run(L('valido', 10))).toMatchObject({ limited: false, cpq: null, cps: null });
  });
});
