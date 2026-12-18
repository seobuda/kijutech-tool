import { addDays } from '@/lib/ads/rules';

export type Daily = { day: string; cost: number; conversions: number | null; complete: boolean };
export type Point = { day: number; date: string; state: 'futuro' | 'sin_datos' | 'observacion' | 'revisar' | 'estable'; before: number | null; after: number | null };

const M = 1_000_000, HORIZONS = [1, 7, 14, 30];
const valid = (s: unknown): s is string => {
  const m = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
type Sum = { micros: number; conv: number };

// Compara periodos observados; no atribuye causalidad al cambio.
export function checkpoints(applied: string, today: string, days: Daily[]): Point[] {
  if (!valid(applied) || !valid(today)) return [];
  const map = new Map<string, Daily | null>();
  let broken = !Array.isArray(days);
  for (const d of Array.isArray(days) ? days : []) {
    if (!d || typeof d !== 'object' || !valid(d.day)) { broken = true; continue; }
    const ok = d.complete === true && num(d.cost) && num(d.conversions);
    map.set(d.day, map.has(d.day) || !ok ? null : d);
  }
  const sum = (start: number, end: number): Sum | null => {
    const s = { micros: 0, conv: 0 };
    for (let i = start; i <= end; i++) {
      const row = map.get(addDays(applied, i));
      if (!row) return null;
      s.micros += Math.round(row.cost * M); s.conv += Math.round((row.conversions as number) * M);
    }
    return Number.isSafeInteger(s.micros) && Number.isSafeInteger(s.conv) ? s : null;
  };
  const cpa = (s: Sum) => (s.conv > 0 ? Math.round((s.micros / s.conv) * 100) / 100 : null);
  return HORIZONS.map(n => {
    const date = addDays(applied, n + 1);
    if (date > today) return { day: n, date, state: 'futuro' as const, before: null, after: null };
    const b = broken ? null : sum(-n, -1), a = broken ? null : sum(1, n);
    if (!b || !a) return { day: n, date, state: 'sin_datos' as const, before: null, after: null };
    const before = cpa(b), after = cpa(a);
    let state: Point['state'] = 'observacion';
    const enough = n >= 7 && b.conv >= 10 * M && a.conv >= 10 * M && before !== null && before > 0 && after !== null;
    if (n >= 7 && b.conv >= 10 * M && a.conv === 0 && b.micros > 0 && a.micros >= b.micros) state = 'revisar';
    else if (enough) state = BigInt(a.micros)*BigInt(b.conv)*5n >= BigInt(b.micros)*BigInt(a.conv)*6n ? 'revisar' : 'estable';
    return { day: n, date, state, before, after };
  });
}
