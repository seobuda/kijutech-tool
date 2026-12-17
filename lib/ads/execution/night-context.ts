const DAYS = new Set(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const KEYS = ['campaignNativeId', 'device', 'dayOfWeek', 'hour', 'clicks', 'cost', 'conversions'];

export function nightContext(input: unknown, campaign: string): { clicks: number; cost: number; conversions: number } | null {
  if (!Array.isArray(input) || typeof campaign !== 'string' || campaign.trim() === '' || campaign !== campaign.trim()) return null;
  const seen = new Set<string>();
  let clicks = 0, micros = 0, conv = 0, night = 0;
  for (const r of input) {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) return null;
    if (!KEYS.every(k => has(r, k) && (r as Record<string, unknown>)[k] !== null && (r as Record<string, unknown>)[k] !== undefined)) return null;
    const { campaignNativeId: id, device, dayOfWeek: day, hour, clicks: c, cost, conversions: v } = r as Record<string, unknown>;
    if (typeof id !== 'string' || id === '' || typeof device !== 'string' || device === '') return null;
    if (typeof day !== 'string' || !DAYS.has(day)) return null;
    if (!fin(hour) || !Number.isInteger(hour) || hour < 0 || hour > 23) return null;
    if (!fin(c) || !Number.isSafeInteger(c) || c < 0) return null;
    if (!fin(cost) || cost < 0 || !fin(v) || v < 0) return null;
    if (id !== campaign) continue;
    const key = `${day}|${hour}|${device}`;
    if (seen.has(key)) return null;
    seen.add(key);
    if (hour > 6) continue;
    clicks += c;
    micros += Math.round(cost * 1_000_000);
    conv += v;
    night++;
    if (![clicks, micros].every(Number.isSafeInteger) || !fin(conv)) return null;
  }
  if (night === 0) return null;
  return { clicks, cost: micros / 1_000_000, conversions: conv };
}
