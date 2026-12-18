import { describe, expect, it } from 'vitest';
import { earlySignal } from '@/lib/ads/pilot-early';
import type { Point } from '@/lib/ads/pilot-checkpoints';

const p = (day: number, state: Point['state']): Point => ({ day, date: `2026-01-${String(day + 1).padStart(2, '0')}`, state, before: state === 'futuro' ? null : 5, after: state === 'futuro' ? null : 7 });
const S = (...s: Point['state'][]) => [1, 7, 14, 30].map((d, i) => p(d, s[i] ?? 'futuro'));

describe('earlySignal', () => {
  it('vacío y día 1 nunca dan señal', () => {
    expect(earlySignal([])).toBeNull();
    expect(earlySignal(S('revisar'))).toBeNull();
  });
  it('devuelve solo día y fecha del último punto no futuro en revisar', () => {
    expect(earlySignal(S('estable', 'revisar'))).toEqual({ day: 7, date: p(7, 'revisar').date });
    expect(earlySignal([p(30, 'futuro'), p(14, 'revisar'), p(7, 'estable'), p(1, 'observacion')])).toEqual({ day: 14, date: p(14, 'revisar').date });
    expect(earlySignal(S('estable', 'estable', 'estable', 'revisar'))).toEqual({ day: 30, date: p(30, 'revisar').date });
  });
  it('no recupera alarmas antiguas y respeta estados', () => {
    for (const later of ['estable', 'sin_datos', 'observacion'] as const) expect(earlySignal(S('revisar', 'revisar', later))).toBeNull();
    for (const st of ['estable', 'sin_datos', 'observacion', 'futuro'] as const) expect(earlySignal(S('revisar', st))).toBeNull();
  });
  it('no muta la entrada', () => {
    const pts = [p(14, 'revisar'), p(7, 'estable')], snap = structuredClone(pts);
    earlySignal(pts);
    expect(pts).toEqual(snap);
  });
});
