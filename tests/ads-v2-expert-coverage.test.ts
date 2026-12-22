import { describe, expect, it } from 'vitest';
import { perfExpertPackage, selectNoConversion } from '@/lib/ads/expert-select';
import { parseExpertContext } from '@/lib/ads/expert-questions';
import type { PerfView, PerfViewRow } from '@/lib/ads/perf-views';
import { maturePeriod } from '@/lib/ads/periodo';

const meta = { accountName: 'Cuenta ficticia', accountId: '00000000-0000-0000-0000-000000000001', currency: 'EUR' };
const ctx = parseExpertContext({ section: 'rendimiento', days: 90 });
const row: PerfViewRow = { id: '1', name: 'Campaña ficticia', sub: 'Activa', cost: null, conversions: null, impressions: null, clicks: null, ctr: null, cpc: null, convRate: null, cpl: null };
const partial: PerfView = {
  accountId: meta.accountId, currency: 'EUR', target: null, level: 'campanas', days: 90,
  from: '2026-09-20', to: '2026-12-18', state: 'ok', rows: [row], totals: null,
  shareDay: null, coverageFrom: null, lastDay: null, levelError: null, qsDay: null,
  maturity: maturePeriod({ p: '90' }, '2026-12-21'),
  coverage: { complete: false, coveredDays: 60, expectedDays: 90 }
};

describe('Experto: estadísticas incompletas', () => {
  it('no presenta campañas como ranking por gasto cuando faltan días', () => {
    const result = perfExpertPackage('campanas', partial, meta, ctx);
    expect(result.blocks.some(b => /pendiente|faltan|incomplet/i.test(`${b.title} ${b.missing}`))).toBe(true);
    expect(result.blocks.map(b => b.title).join(' ')).not.toContain('Campañas por gasto');
    expect(result.facts).toHaveLength(0);
    expect(JSON.stringify(result)).toContain('p=90');
  });

  it('conversiones desconocidas no son cero, aunque sí haya gasto conocido', () => {
    const unknown = { ...row, cost: 100, clicks: 30 };
    const zero = { ...unknown, id: '2', conversions: 0 };
    const totals = { id: 'total', conversions: 10, clicks: 100 };
    const result = selectNoConversion([unknown, zero], totals);
    expect(result.notable.map(x => x.r.id)).toEqual(['2']);
    expect(result.rest).toEqual([]);
  });

  it('la ausencia de totales no afirma que la cuenta tenga cero conversiones', () => {
    const result = perfExpertPackage('kw_sin_convertir', { ...partial, level: 'palabras', coverage: undefined }, meta, ctx);
    expect(JSON.stringify(result)).not.toContain('La cuenta no tiene ninguna conversión');
  });

  it('mantiene cuotas y calidad que tienen evidencia independiente', () => {
    const v = { ...partial, rows: [{ ...row, is: 0.4, rankLost: 0.2, budgetLost: 0.4, top: 0.6, qs: 2 }], shareDay: '2026-12-21', qsDay: '2026-12-21' };
    const shares = perfExpertPackage('cuota_perdida', v, meta, ctx);
    expect(shares.facts.some(f => f.label.includes('cuota de impresiones'))).toBe(true);
    expect(shares.facts.some(f => f.label.includes('gasto'))).toBe(false);
    const quality = perfExpertPackage('calidad_baja', { ...v, level: 'palabras' }, meta, ctx);
    expect(quality.facts.some(f => f.label.includes('nivel de calidad'))).toBe(true);
  });

  it('con cobertura completa conserva las cifras y ordenación estadística', () => {
    const metrics = { cost: 100, conversions: 10, clicks: 50, impressions: 500, ctr: 0.1, cpc: 2, convRate: 0.2, cpl: 10 };
    const v = { ...partial, coverage: { complete: true, coveredDays: 90, expectedDays: 90 }, rows: [{ ...row, ...metrics }], totals: { id: 'total', ...metrics } };
    const result = perfExpertPackage('campanas', v, meta, ctx);
    expect(result.blocks[0].title).toContain('Campañas por gasto');
    expect(result.facts.some(f => f.label === 'conversiones totales')).toBe(true);
  });
});
