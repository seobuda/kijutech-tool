import { trialEvidence } from '@/lib/ads/execution/trial-evidence';

type Ev = NonNullable<ReturnType<typeof trialEvidence>>[number];
export type Replay = { id: string; before: Ev | null; after: Ev | null; cutoff: string | null; missingDays: number; comparison: 'insuficiente' | 'baja' | 'sube' | 'estable' };

const M = 1_000_000, MIN = 7, WINDOW = 90;
const own = (o: unknown, k: string): unknown => {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return undefined;
  const d = Object.getOwnPropertyDescriptor(o, k);
  return d && 'value' in d ? d.value : undefined;
};
const micros = (v: number) => Math.round(v * M);
const reconciles = (t: Ev, b: Ev, a: Ev) => b.clicks + a.clicks === t.clicks && b.days + a.days === t.days
  && micros(b.spend) + micros(a.spend) === micros(t.spend) && micros(b.conversions) + micros(a.conversions) === micros(t.conversions);

// Compara dos tramos observados; no atribuye causalidad a ningún cambio.
export function historicalReplay(rows: unknown, ids: string[], from: string, to: string): Replay[] | null {
  try {
    const all = trialEvidence(rows, ids, from, to);
    if (all === null || !Array.isArray(rows)) return null;
    const out: Replay[] = [];
    for (const id of ids) {
      const total = all.find(e => e.id === id);
      const empty: Replay = { id, before: null, after: null, cutoff: null, missingDays: WINDOW - (total?.days ?? 0), comparison: 'insuficiente' };
      if (!total) { out.push(empty); continue; }
      const mine = rows.filter(r => own(own(r, 'campaign'), 'id') === id);
      const dateOf = (r: unknown) => own(own(r, 'segments'), 'date') as string;
      const active = [...new Set(mine.filter(r => own(own(r, 'metrics'), 'impressions') !== '0').map(dateOf))].sort();
      if (active.length !== total.days) return null;
      if (active.length < 2) { out.push(empty); continue; }
      const half = Math.floor(active.length / 2), cutoff = active[half - 1];
      const b = trialEvidence(mine.filter(r => dateOf(r) <= cutoff), [id], from, to);
      const a = trialEvidence(mine.filter(r => dateOf(r) > cutoff), [id], from, to);
      if (b === null || a === null || b.length !== 1 || a.length !== 1 || !reconciles(total, b[0], a[0])) return null;
      const before = b[0], after = a[0];
      let comparison: Replay['comparison'] = 'insuficiente';
      if (half >= MIN && active.length - half >= MIN && before.conversions > 0 && after.conversions > 0 && before.spend > 0 && after.spend > 0) {
        const delta = (after.spend / after.conversions) / (before.spend / before.conversions) - 1;
        comparison = delta <= -0.1 + 1e-12 ? 'baja' : delta >= 0.1 - 1e-12 ? 'sube' : 'estable';
      }
      out.push({ id, before, after, cutoff, missingDays: WINDOW - total.days, comparison });
    }
    return out;
  } catch {
    return null;
  }
}
