export type Finding = {
  id: string; accountId: string | null; title: string; daysOpen: number; severity: string; fyi: boolean; lastResponse: string | null;
  overdue: boolean; postponesLeft: number; simulated: boolean; responses: { response: string; reason: string | null }[];
};
export type Account = { accountId: string; name: string; reviewOverdue: boolean; simulated: boolean };
export type Exception = { kind: 'motivo' | 'aplazada' | 'urgente' | 'revision'; account: string; accountId: string; title: string; findingId: string | null };

const RANK: Record<Exception['kind'], number> = { urgente: 0, motivo: 1, aplazada: 2, revision: 3 };
const NEEDS_REASON = new Set(['cliente_lo_quiere', 'no_es_problema']);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function kindOf(f: Finding): Exception['kind'] | null {
  const responses = Array.isArray(f.responses) ? f.responses : [];
  const last = responses[responses.length - 1];
  if (f.severity === 'alta' && f.lastResponse === null && Number.isFinite(f.daysOpen) && f.daysOpen >= 1) return 'urgente';
  if (last && NEEDS_REASON.has(last.response) && (typeof last.reason !== 'string' || last.reason.trim() === '')) return 'motivo';
  if (f.overdue === true && f.postponesLeft === 0) return 'aplazada'; // dos aplazamientos consumidos
  return null;
}

// Excepciones por hallazgo y cuenta; no evalúa ni puntúa personas.
export function exceptions(findings: readonly Finding[], accounts: readonly Account[]): Exception[] {
  if (!Array.isArray(findings) || !Array.isArray(accounts)) return [];
  const byId = new Map<string, Account>();
  for (const a of accounts) if (a && typeof a.accountId === 'string' && !byId.has(a.accountId)) byId.set(a.accountId, a);
  const out: Exception[] = [];
  const seen = new Set<string>();
  for (const f of findings) {
    if (!f || f.fyi === true || typeof f.accountId !== 'string' || seen.has(f.id)) continue;
    const acc = byId.get(f.accountId);
    if (!acc || acc.simulated !== f.simulated) continue;
    const kind = kindOf(f);
    if (!kind) continue;
    seen.add(f.id);
    out.push({ kind, account: acc.name, accountId: acc.accountId, title: f.title, findingId: f.id });
  }
  for (const acc of byId.values())
    if (acc.reviewOverdue === true) out.push({ kind: 'revision', account: acc.name, accountId: acc.accountId, title: 'Revisión de cuenta pendiente', findingId: null });
  return out.sort((a, b) => RANK[a.kind] - RANK[b.kind] || cmp(a.accountId, b.accountId) || cmp(a.findingId ?? '', b.findingId ?? ''));
}
