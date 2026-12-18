import type { Day, Slot } from '@/lib/ads/execution/target-draft';

const DAYS: Day[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const NIGHT_END = 7, MAX_PER_DAY = 6, MAX_PCT = 20;
const fail = (m: string): never => { throw new Error(`Bloqueado: ${m}`); };
const isId = (s: unknown): s is string => typeof s === 'string' && /^[1-9]\d{0,18}$/.test(s);
const hourOk = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 24;
const r2 = (n: number) => Math.round(n * 100) / 100;

type Grid = Map<Day, (number | null)[]>;

function toGrid(previous: (Slot & { criterionId: string })[]): Grid {
  const grid: Grid = new Map(DAYS.map(d => [d, Array<number | null>(24).fill(previous.length ? null : 1)]));
  const ids = new Set<string>();
  for (const s of previous) {
    if (!s || !DAYS.includes(s.day) || !hourOk(s.start) || !hourOk(s.end) || s.start >= s.end) fail('franja previa inválida');
    if (!isId(s.criterionId) || ids.has(s.criterionId)) fail('criterio previo inválido o repetido');
    ids.add(s.criterionId);
    const m = s.bidModifier ?? 1;
    if (!Number.isFinite(m) || m < 0.1 || m > 10) fail('modificador previo inválido');
    const row = grid.get(s.day)!;
    for (let h = s.start; h < s.end; h++) {
      if (row[h] !== null) fail(`solape previo en ${s.day}`);
      row[h] = m;
    }
  }
  return grid;
}

function fromGrid(grid: Grid): Slot[] {
  const out: Slot[] = [];
  for (const day of DAYS) {
    const row = grid.get(day)!, slots: Slot[] = [];
    for (let h = 0; h < 24; h++) {
      const m = row[h];
      if (m === null) continue;
      const last = slots[slots.length - 1], lm = last?.bidModifier ?? 1;
      if (last && last.end === h && lm === m) last.end = h + 1;
      else slots.push({ day, start: h, end: h + 1, ...(m !== 1 ? { bidModifier: m } : {}) });
    }
    if (slots.length > MAX_PER_DAY) fail(`más de ${MAX_PER_DAY} franjas en ${day}`);
    out.push(...slots);
  }
  return out;
}

const active = (row: (number | null)[], from: number, to: number) => row.slice(from, to).some(m => m !== null);

// Construye desiredSchedule para targeting(); no genera operaciones ni amplía horarios.
export function changeSlots(op: number, previous: (Slot & { criterionId: string })[], day: Day, from: number, to: number, pct: number): Slot[] {
  if (![1, 2, 3, 6].includes(op)) fail(`operación ${op} no soportada`);
  if (!Array.isArray(previous)) fail('horario previo inválido');
  const grid = toGrid(previous);
  if (op !== 1 && !DAYS.includes(day)) fail('día inválido');
  if ((op === 2 || op === 6) && (!hourOk(from) || !hourOk(to) || from >= to)) fail('franja inválida');
  const row = op === 1 ? null : grid.get(day)!;
  if (op === 1) {
    if (![...grid.values()].some(r => active(r, 0, NIGHT_END))) fail('sin cambios: madrugada ya excluida');
    for (const r of grid.values()) r.fill(null, 0, NIGHT_END);
  } else if (op === 2) {
    if (!active(row!, from, to)) fail('sin cambios: franja ya excluida');
    row!.fill(null, from, to);
    if (!active(row!, 0, 24)) fail('la franja vacía el día; usar exclusión de día');
  } else if (op === 3) {
    if (!active(row!, 0, 24)) fail('sin cambios: día ya excluido');
    row!.fill(null);
  } else {
    if (!Number.isFinite(pct) || pct === 0 || Math.abs(pct) > MAX_PCT) fail('porcentaje inválido');
    if (!active(row!, from, to)) fail('sin horas activas en la franja');
    let changed = false;
    for (let h = from; h < to; h++) {
      const m = row![h];
      if (m === null) continue;
      const next = r2(m * (1 + pct / 100));
      if (next < 0.1 || next > 10 || Math.abs(next / m - 1) > 0.2 + 1e-9) fail('modificador resultante fuera de límites');
      if (next !== m) changed = true;
      row![h] = next;
    }
    if (!changed) fail('sin cambios tras redondeo');
  }
  const out = fromGrid(grid);
  if (out.length === 0) fail('horario resultante vacío');
  return out;
}