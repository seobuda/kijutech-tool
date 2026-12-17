import { diagnose } from '@/lib/ads/execution/detection';

export type DayStat = { day: string; clicks: number; cost: string; conversions: string | null };
export type WeekdayRow = { weekday: number; clicks: number; spend: number; conversions: number; flag: boolean };

const DAY_MS = 86_400_000, WINDOW = 84, CONV_SCALE = 1_000_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(s: unknown): number | null {
  const m = typeof s === 'string' ? DATE.exec(s) : null;
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
  const t = Date.UTC(y, mo, d), dt = new Date(t);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo && dt.getUTCDate() === d ? t : null;
}

function scaled(s: unknown, decimals: number): number | null {
  const m = typeof s === 'string' ? new RegExp(`^(0|[1-9]\\d*)(?:\\.(\\d{1,${decimals}}))?$`).exec(s) : null;
  if (!m) return null;
  const v = Number(m[1]) * 10 ** decimals + Number((m[2] ?? '').padEnd(decimals, '0'));
  return Number.isSafeInteger(v) ? v : null;
}

export function weekdayReview(rows: DayStat[], covered: string[], end: string, measurementOk: boolean, cplMax?: number): WeekdayRow[] | null {
  const to = parseDate(end);
  if (to === null || !Array.isArray(rows) || !Array.isArray(covered) || typeof measurementOk !== 'boolean') return null;
  if (cplMax !== undefined && (typeof cplMax !== 'number' || !Number.isFinite(cplMax) || cplMax <= 0)) return null;
  const from = to - (WINDOW - 1) * DAY_MS;
  const inside = new Set<number>();
  for (const c of covered) {
    const t = parseDate(c);
    if (t === null) return null;
    if (t >= from && t <= to) inside.add(t);
  }
  if (inside.size !== WINDOW) return null;
  const acc = Array.from({ length: 7 }, () => ({ clicks: 0, cents: 0, conv: 0 }));
  const seen = new Set<number>();
  for (const r of rows) {
    if (!r || typeof r !== 'object') return null;
    const t = parseDate(r.day);
    if (t === null) return null;
    if (t < from || t > to) continue;
    if (seen.has(t) || !inside.has(t)) return null;
    seen.add(t);
    if (!Number.isSafeInteger(r.clicks) || r.clicks < 0 || r.conversions === null) return null;
    const cents = scaled(r.cost, 2), conv = scaled(r.conversions, 6);
    if (cents === null || conv === null) return null;
    const a = acc[new Date(t).getUTCDay()];
    a.clicks += r.clicks; a.cents += cents; a.conv += conv;
    if (![a.clicks, a.cents, a.conv].every(Number.isSafeInteger)) return null;
  }
  const totalClicks = acc.reduce((s, a) => s + a.clicks, 0);
  if (totalClicks === 0) return null;
  const totalCents = acc.reduce((s, a) => s + a.cents, 0), totalConv = acc.reduce((s, a) => s + a.conv, 0);
  const avgCpa = totalConv > 0 ? (totalCents / 100) / (totalConv / CONV_SCALE) : undefined;
  return acc.map((a, weekday) => {
    const spend = a.cents / 100, conversions = a.conv / CONV_SCALE;
    const flag = diagnose({ kind: 'day', mature: true, measurementOk, days: WINDOW, clicks: a.clicks, spend, conversions, cplMax, avgCpa }).includes(3);
    return { weekday, clicks: a.clicks, spend, conversions, flag };
  });
}
