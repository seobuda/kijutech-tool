import { createHash } from 'node:crypto';

// --- Versiones de configuración ---------------------------------------------------------------------------------------

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])]));
  return v;
}
export function snapshotHash(snapshot: unknown): string {
  return createHash('sha256').update(JSON.stringify(stable(snapshot))).digest('hex');
}
