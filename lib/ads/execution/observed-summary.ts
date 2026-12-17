import { segmentSummary } from '@/lib/ads/execution/segment-summary';

type Totals = { clicks: number; spend: number; conversions: number };
const DEVICES = new Set(['MOBILE', 'DESKTOP', 'TABLET', 'OTHER', 'CONNECTED_TV', 'UNKNOWN', 'UNSPECIFIED']);
const ROW_KEYS = ['campaignNativeId', 'device', 'dayOfWeek', 'hour', 'clicks', 'cost', 'conversions'];
const DAY_MS = 86_400_000, M = 1_000_000;
const r6 = (v: number) => Math.round(v * M) / M;

function plain(v: unknown, keys: string[]): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  if ((p !== Object.prototype && p !== null) || Object.getOwnPropertySymbols(v).length) return false;
  const own = Object.getOwnPropertyNames(v);
  return own.length === keys.length && keys.every(k => { const d = Object.getOwnPropertyDescriptor(v, k); return !!d && 'value' in d; });
}

function date(s: unknown): number | null {
  const m = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]), d = new Date(t);
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? t : null;
}

export function observedSummary(input: unknown): (Totals & { highCostHours: number[]; overnight: Totals; devices: ({ device: string } & Totals)[] }) | null {
  try {
    if (!plain(input, ['from', 'to', 'rows'])) return null;
    const from = date(input.from), to = date(input.to), rows = input.rows;
    if (from === null || to === null || (to - from) / DAY_MS !== 89) return null;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 2000) return null;
    for (const r of rows) if (!plain(r, ROW_KEYS) || r.campaignNativeId !== '1' || typeof r.device !== 'string' || !DEVICES.has(r.device)) return null;
    const s = segmentSummary(rows, '1');
    if (!s) return null;
    const { total } = s;
    const avgCpc = total.clicks > 0 ? total.spend / total.clicks : 0, avgCvr = total.clicks > 0 ? total.conversions / total.clicks : 0;
    const highCostHours = total.clicks > 0 ? s.hours.filter(h => h.clicks >= 20 && h.spend / h.clicks > 1.5 * avgCpc && h.conversions / h.clicks < 0.5 * avgCvr).map(h => h.hour) : [];
    const night = s.hours.filter(h => h.hour < 7).reduce((a, h) => ({ clicks: a.clicks + h.clicks, micros: a.micros + Math.round(h.spend * M), conv: a.conv + Math.round(h.conversions * M) }), { clicks: 0, micros: 0, conv: 0 });
    return {
      clicks: total.clicks, spend: r6(total.spend), conversions: r6(total.conversions), highCostHours,
      overnight: { clicks: night.clicks, spend: night.micros / M, conversions: night.conv / M },
      devices: s.devices.map(d => ({ device: d.device, clicks: d.clicks, spend: r6(d.spend), conversions: r6(d.conversions) })),
    };
  } catch {
    return null;
  }
}
