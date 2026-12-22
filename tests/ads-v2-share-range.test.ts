import { describe, expect, it } from 'vitest';
import { bestShare, snapshotWindow, windowShare, type ShareSnapshot } from '@/lib/ads/share';

const FROM = '2026-12-09';
const TO = '2026-12-18';

function snapshot(over: Partial<ShareSnapshot> = {}): ShareSnapshot {
  return { campaignNativeId: 'c1', snapshotDay: '2026-12-20', windowDays: 10, from: FROM, to: TO, impressions: 1000, clicks: 50, is: 0.25, budgetLost: 0.15, rankLost: 0.6, top: 0.4, absTop: 0.2, exact: 0.5, clickShare: 0.2, ...over };
}

function day(date: string, is: number | null) {
  return { day: date, impressions: 100, clicks: 5, is, budgetLost: 0.2, rankLost: 0.3, top: 0.4, absTop: 0.2, exact: 0.5, clickShare: 0.3 };
}

const dates = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 9).padStart(2, '0')}`);
const covered = dates.map((d) => day(d, 0.5));
const uncovered = dates.map((d, i) => day(d, i === 0 ? 0.5 : null));

describe('bestShare: solo fotografías de las fechas exactas', () => {
  it('la fotografía exacta prevalece sobre los días', () => {
    const exact = snapshot();
    expect(bestShare(exact, covered, FROM, TO)).toEqual(snapshotWindow(exact));
  });

  const rejected: [string, ShareSnapshot | null | undefined][] = [
    ['inicio diferente', snapshot({ from: '2026-12-08' })],
    ['fin anterior', snapshot({ to: '2026-12-17' })],
    ['fin posterior', snapshot({ to: '2026-12-19' })],
    ['cuota null', snapshot({ is: null })],
    ['fotografía null', null],
    ['fotografía inexistente', undefined]
  ];

  it.each(rejected)('%s: usa los días si hay cobertura', (_name, snap) => {
    const result = bestShare(snap, covered, FROM, TO);
    expect(result).toEqual(windowShare(covered, FROM, TO));
    expect(result?.is).toBeCloseTo(0.5);
    expect(result?.source).not.toBe('google');
  });

  it.each(rejected)('%s: sin cobertura o sin días sigue desconocida', (_name, snap) => {
    expect(bestShare(snap, uncovered, FROM, TO)?.is ?? null).toBeNull();
    expect(bestShare(snap, [], FROM, TO)?.is ?? null).toBeNull();
  });
});
