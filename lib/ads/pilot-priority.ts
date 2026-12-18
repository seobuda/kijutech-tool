export type PriorityFinding = {
  id: string; severity: string; currency: string | null; exposure: number | null; daysOpen: number; confidence: string | null;
  uncheckedSince: string | null; lastResponse: string | null; overdue: boolean; simulated: boolean; kind: string;
};

const SEVERITY: Record<string, number> = { alta: 0, media: 1, baja: 2 };
const CRITICAL = new Set(['medicion_rota', 'landing_caida']);
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const sev = (f: PriorityFinding) => (Object.prototype.hasOwnProperty.call(SEVERITY, f.severity) ? SEVERITY[f.severity] : 3);
const days = (f: PriorityFinding) => (Number.isFinite(f.daysOpen) && f.daysOpen >= 0 ? f.daysOpen : -1);
const comparable = (f: PriorityFinding) => typeof f.currency === 'string' && /^[A-Z]{3}$/.test(f.currency)
  && typeof f.exposure === 'number' && Number.isFinite(f.exposure) && f.exposure >= 0
  && f.uncheckedSince === null && typeof f.confidence === 'string' && f.confidence !== '';
const group = (f: PriorityFinding) => (comparable(f) ? `0|${f.confidence}|${f.currency}` : '1');

function compare(a: PriorityFinding, b: PriorityFinding): number {
  return Number(a.simulated === true) - Number(b.simulated === true)
    || sev(a) - sev(b)
    || Number(a.overdue !== true) - Number(b.overdue !== true)
    || Number(!CRITICAL.has(a.kind)) - Number(!CRITICAL.has(b.kind))
    || Number(a.lastResponse !== null) - Number(b.lastResponse !== null)
    || days(b) - days(a)
    || cmpStr(group(a), group(b))
    || (comparable(a) && comparable(b) ? (b.exposure as number) - (a.exposure as number) : 0)
    || cmpStr(String(a.id), String(b.id));
}

// Ordena una banda sin mutar la entrada; estable por índice original ante empate total.
export function prioritize<T extends PriorityFinding>(rows: readonly T[]): T[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row, i) => ({ row, i })).sort((x, y) => compare(x.row, y.row) || x.i - y.i).map(x => x.row);
}

const DATE = /^\d{4}-\d{2}-\d{2}/;

export function attentionReason(f: PriorityFinding): string {
  let reason = 'Pendiente de revisión';
  if (!f || typeof f !== 'object') return reason;
  if (f.simulated === true) reason = 'Simulación';
  else if (f.kind === 'medicion_rota') reason = 'Comprueba la medición';
  else if (f.kind === 'landing_caida') reason = 'Comprueba la página de destino';
  else if (f.overdue === true) reason = 'Revisión vencida según calendario';
  else if (f.lastResponse === null) reason = 'Sin respuesta registrada';
  else if (typeof f.uncheckedSince === 'string')
    reason = DATE.test(f.uncheckedSince) ? `Datos sin comprobar desde ${f.uncheckedSince.slice(0, 10)}` : 'Datos sin comprobar';
  else if (f.severity === 'alta') reason = 'Hallazgo de gravedad alta pendiente';
  return reason.slice(0, 45);
}
