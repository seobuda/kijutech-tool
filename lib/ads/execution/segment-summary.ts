const DAYS = new Set(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']);
const KEYS = ['campaignNativeId', 'device', 'dayOfWeek', 'hour', 'clicks', 'cost', 'conversions'];
const M = 1_000_000;
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
type Acc = { clicks: number; micros: number; conv: number };
type Out = { clicks: number; spend: number; conversions: number };
const acc = (): Acc => ({ clicks: 0, micros: 0, conv: 0 });
const add = (a: Acc, c: number, m: number, v: number) => { a.clicks += c; a.micros += m; a.conv += v; return [a.clicks, a.micros, a.conv].every(Number.isSafeInteger); };
const out = (a: Acc): Out => ({ clicks: a.clicks, spend: a.micros / M, conversions: a.conv / M });

export function segmentSummary(input: unknown, campaign: string):
  { hours: Array<{ hour: number } & Out>; devices: Array<{ device: string } & Out>; total: Out } | null {
  if (!Array.isArray(input) || typeof campaign !== 'string' || campaign === '' || campaign !== campaign.trim()) return null;
  const seen = new Set<string>(), hours = new Map<number, Acc>(), devices = new Map<string, Acc>(), total = acc();
  for (const r of input) {
    if (r === null || typeof r !== 'object' || Array.isArray(r)) return null;
    const o = r as Record<string, unknown>;
    if (!KEYS.every(k => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== null && o[k] !== undefined)) return null;
    const { campaignNativeId: id, device, dayOfWeek: day, hour, clicks, cost, conversions } = o;
    if (typeof id !== 'string' || id === '' || typeof device !== 'string' || device === '') return null;
    if (typeof day !== 'string' || !DAYS.has(day)) return null;
    if (!fin(hour) || !Number.isInteger(hour) || hour < 0 || hour > 23) return null;
    if (!fin(clicks) || !Number.isSafeInteger(clicks) || clicks < 0) return null;
    if (!fin(cost) || cost < 0 || !fin(conversions) || conversions < 0) return null;
    if (id !== campaign) continue;
    const key = `${device}|${day}|${hour}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const micros = Math.round(cost * M), conv = Math.round(conversions * M);
    if (!Number.isSafeInteger(micros) || !Number.isSafeInteger(conv)) return null;
    if (!hours.has(hour)) hours.set(hour, acc());
    if (!devices.has(device)) devices.set(device, acc());
    if (!add(hours.get(hour)!, clicks, micros, conv) || !add(devices.get(device)!, clicks, micros, conv) || !add(total, clicks, micros, conv)) return null;
  }
  if (seen.size === 0) return null;
  return {
    hours: [...hours.entries()].sort((a, b) => a[0] - b[0]).map(([hour, a]) => ({ hour, ...out(a) })),
    devices: [...devices.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([device, a]) => ({ device, ...out(a) })),
    total: out(total),
  };
}
