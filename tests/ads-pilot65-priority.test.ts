import { describe, expect, it } from 'vitest';
import { attentionReason, prioritize, type PriorityFinding } from '@/lib/ads/pilot-priority';

const f = (id: string, o: Partial<PriorityFinding> = {}): PriorityFinding => ({ id, severity: 'media', currency: 'EUR', exposure: 100, daysOpen: 5,
  confidence: 'alta', uncheckedSince: null, lastResponse: '2026-12-01', overdue: false, simulated: false, kind: 'general', ...o });
const ids = (rows: PriorityFinding[]) => prioritize(rows).map(r => r.id);
const first = (a: PriorityFinding, b: PriorityFinding) => expect([ids([a, b])[0], ids([b, a])[0]]).toEqual([a.id, a.id]);

describe('prioritize', () => {
  it('devuelve copia sin mutar', () => {
    const rows = [f('b', { severity: 'baja' }), f('a', { severity: 'alta' })], snapshot = structuredClone(rows), out = prioritize(rows);
    expect(out).not.toBe(rows);
    expect(rows).toEqual(snapshot);
    expect(out.map(r => r.id)).toEqual(['a', 'b']);
  });
  it('aplica las claves de urgencia en orden', () => {
    first(f('real', { severity: 'baja' }), f('sim', { severity: 'alta', simulated: true, overdue: true }));
    first(f('alta', { severity:'alta',daysOpen: 1 }), f('media', { daysOpen: 99 })) ;
    first(f('alta', { severity: 'alta' }), f('media'));
    first(f('venc', { overdue: true, lastResponse: '2026-12-01' }), f('noven', { lastResponse: null, kind: 'medicion_rota' }));
    for (const kind of ['medicion_rota', 'landing_caida']) first(f(kind, { kind }), f('otra', { lastResponse: null, daysOpen: 99 }));
    first(f('sinresp', { lastResponse: null }), f('resp', { daysOpen: 99, exposure: 9999 }));
    first(f('viejo', { daysOpen: 9 }), f('nuevo', { daysOpen: 2, exposure: 9999 }));
  });
  it('desempata por exposición solo en misma moneda y calidad', () => {
    first(f('mucho', { exposure: 500 }), f('poco', { exposure: 50 }));
    const pairs: [Partial<PriorityFinding>, Partial<PriorityFinding>][] = [[{ currency: 'EUR' }, { currency: 'USD' }], [{}, { uncheckedSince: '2026-12-01' }],
      [{ confidence: 'alta' }, { confidence: 'baja' }], [{}, { currency: null }], [{}, { currency: 'eur' }]];
    for (const [x, y] of pairs) expect(ids([f('x', { ...x, exposure: 10 }), f('y', { ...y, exposure: 1000 })])).toEqual(ids([f('x', { ...x, exposure: 1000 }), f('y', { ...y, exposure: 10 })]));
  });
  it('es determinista ante permutaciones', () => {
    const rows = [f('c'), f('a'), f('b', { currency: 'USD' }), f('d', { exposure: null }), f('e', { uncheckedSince: '2026-11-01' })];
    const ref = ids(rows);
    for (const p of [[...rows].reverse(), [rows[2], rows[0], rows[4], rows[1], rows[3]]]) expect(ids(p)).toEqual(ref);
  });
});

describe('attentionReason', () => {
  it('no supera 45 caracteres', () => {
    for (const o of [{}, { simulated: true }, { kind: 'medicion_rota' }, { kind: 'landing_caida' }, { overdue: true }, { lastResponse: null },
      { uncheckedSince: '2026-12-01T10:00:00.000Z' }, { uncheckedSince: 'x'.repeat(200) }, { severity: 'alta' }] as Partial<PriorityFinding>[]) {
      const r = attentionReason(f('a', o));
      expect(r.length).toBeGreaterThan(0);
      expect(r.length).toBeLessThanOrEqual(45);
    }
  });
});
