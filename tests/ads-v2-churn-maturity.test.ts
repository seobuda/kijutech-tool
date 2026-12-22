import { describe, expect, it } from 'vitest';
import { churnRisk, weeklyAccountText, weeklyLines, type WeekAccount } from '../lib/ads/revision-rules';

const base: Parameters<typeof churnRisk>[0] = {
  closes: [],
  conv30: 10,
  convPrev30: 10,
  clientBudgetChanges30: 0,
  newUsers30: [],
  overduePendings: 0,
  reportUnsentDays: null
};

const week: WeekAccount = {
  name: 'Cuenta A',
  currency: 'EUR',
  cost: 100,
  conversions: 10,
  prevConversions: 10,
  changes: { agencia: 0, cliente: 0, google: 0 },
  openFindings: 0,
  urgent: 0,
  overduePendings: 0,
  churn: 'verde'
};

describe('churnRisk con cifras maduras', () => {
  it('un cero real cuenta como bajada', () => {
    const r = churnRisk({ ...base, conv30: 0 });
    expect(r.signals.map((s) => s.key)).toEqual(['leads_bajan']);
    expect(r.level).toBe('ambar');
    expect(r.statsPending).toBe(false);
  });

  it.each([
    { conv30: null, convPrev30: 10 },
    { conv30: 0, convPrev30: null },
    { conv30: null, convPrev30: null }
  ])('sin cobertura queda pendiente y no inventa riesgo: %j', (x) => {
    expect(churnRisk({ ...base, ...x })).toEqual({ level: 'verde', signals: [], statsPending: true });
  });

  it('conserva las señales operativas y su nivel aunque falten cifras', () => {
    const r = churnRisk({ ...base, conv30: null, clientBudgetChanges30: 1, newUsers30: ['a@example.com'], overduePendings: 1 });
    expect(r.signals.map((s) => s.key)).toEqual(['presupuesto_cliente', 'usuario_nuevo', 'cliente_no_contesta']);
    expect(r.level).toBe('rojo');
    expect(r.statsPending).toBe(true);
  });
});

describe('semana con riesgo de baja pendiente', () => {
  it('no queda tranquila aunque las dos últimas semanas estén completas', () => {
    const a = { ...week, churnStatsPending: true };
    expect(weeklyAccountText(a)).toContain('Riesgo de baja por completar');
    expect(weeklyLines([a]).quiet).toBe(0);
  });

  it('sigue tranquila si no falta nada', () => {
    expect(weeklyAccountText({ ...week, churnStatsPending: false })).toBeNull();
    expect(weeklyLines([week])).toEqual({ lines: [], quiet: 1 });
  });
});
