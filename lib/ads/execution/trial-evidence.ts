type Agg = { days: Set<string>; clicks: number; micros: number; conv: number };
type Part = { days: number; key: string; clicks: number; spend: number; conversions: number };
export type CampaignEvidence = { id: string; days: number; clicks: number; spend: number; conversions: number; devices: Part[]; networks: Part[] };

const NID = /^[1-9]\d{0,18}$/, INT = /^(0|[1-9]\d*)$/, KEY = /^[A-Z][A-Z0-9_]{0,39}$/, DAY_MS = 86_400_000, M = 1_000_000;
const own = (o: unknown, k: string): unknown => {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return undefined;
  const p = Object.getPrototypeOf(o);
  if (p !== Object.prototype && p !== null) return undefined;
  const d = Object.getOwnPropertyDescriptor(o, k);
  return d && 'value' in d ? d.value : undefined;
};
const date = (s: unknown): number | null => {
  const m = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]), d = new Date(t);
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? t : null;
};
const int = (v: unknown): number | null => {
  if (typeof v !== 'string' || !INT.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : null;
};
const add = (map: Map<string, Agg>, k: string, day: string, c: number, m: number, v: number): boolean => {
  const a = map.get(k) ?? { days: new Set<string>(), clicks: 0, micros: 0, conv: 0 };
  a.days.add(day); a.clicks += c; a.micros += m; a.conv += v;
  map.set(k, a);
  return [a.clicks, a.micros, a.conv].every(Number.isSafeInteger);
};
const parts = (map: Map<string, Agg>): Part[] => [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  .map(([key, a]) => ({ key, days: a.days.size, clicks: a.clicks, spend: a.micros / M, conversions: a.conv / M }));

export function trialEvidence(rows: unknown, ids: string[], from: string, to: string): CampaignEvidence[] | null {
  try {
    if (!Array.isArray(ids) || !ids.length || !Array.from(ids).every(i => typeof i === 'string' && NID.test(i)) || new Set(ids).size !== ids.length) return null;
    const f = date(from), t = date(to);
    if (f === null || t === null || (t - f) / DAY_MS !== 89 || !Array.isArray(rows)) return null;
    const seen = new Set<string>();
    const state = new Map<string, { total: Map<string, Agg>; devices: Map<string, Agg>; networks: Map<string, Agg> }>();
    for (const r of rows) {
      const c = own(r, 'campaign'), s = own(r, 'segments'), m = own(r, 'metrics');
      const id = own(c, 'id'), day = own(s, 'date'), device = own(s, 'device'), network = own(s, 'adNetworkType');
      const clicks = int(own(m, 'clicks')), micros = int(own(m, 'costMicros')), impressions = int(own(m, 'impressions')), conversions = own(m, 'conversions');
      if (typeof id !== 'string' || !ids.includes(id) || typeof day !== 'string') return null;
      const dt = date(day);
      if (dt === null || dt < f || dt > t) return null;
      if (typeof device !== 'string' || !KEY.test(device) || typeof network !== 'string' || !KEY.test(network)) return null;
      if (clicks === null || micros === null || impressions === null) return null;
      if (typeof conversions !== 'number' || !Number.isFinite(conversions) || conversions < 0) return null;
      const conv = Math.round(conversions * M);
      if (!Number.isSafeInteger(conv)) return null;
      const key = `${id}|${day}|${device}|${network}`;
      if (seen.has(key)) return null;
      seen.add(key);
      const st = state.get(id) ?? { total: new Map(), devices: new Map(), networks: new Map() };
      state.set(id, st);
      if (!impressions) return null;
      if (!add(st.total, '', day, clicks, micros, conv) || !add(st.devices, device, day, clicks, micros, conv) || !add(st.networks, network, day, clicks, micros, conv)) return null;
    }
    return ids.filter(id => state.has(id)).map(id => {
      const st = state.get(id)!, a = st.total.get('')!;
      return { id, days: a.days.size, clicks: a.clicks, spend: a.micros / M, conversions: a.conv / M, devices: parts(st.devices), networks: parts(st.networks) };
    });
  } catch {
    return null;
  }
}
