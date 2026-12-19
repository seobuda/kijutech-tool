import { budgetDraft, cpaDraft } from '@/lib/ads/execution/money-draft';

export type MoneyState = { dailyBudget?:boolean; id: string; name:string; budgetId: string; daily: number; shared: boolean; strategy: string; learning: boolean; portfolio: boolean; cpa: number; status: string };
type Extra = { amount?: number; cap?: number; spent?: number; days?: number; second?: string; ceiling?: number; evidence?: string; reviewDate?: string };

const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/, DATE = /^\d{4}-\d{2}-\d{2}$/;
const UP = new Set([33, 37, 38]), DOWN = new Set([34, 36, 39]);
const SAFE = new Set(['ENABLED', 'PAUSED']);
function fail(m:string):never { throw new Error(`Bloqueado: ${m}`); };
const money = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const realDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

function checkState(x: MoneyState, label: string): void {
  if (!x || !NID.test(x.id) || !NID.test(x.budgetId) || !money(x.daily) || !Number.isFinite(x.cpa) || x.cpa < 0) fail(`${label}: datos inválidos`);
  if (typeof x.shared !== 'boolean' || typeof x.portfolio !== 'boolean' || typeof x.learning !== 'boolean') fail(`${label}: datos inválidos`);
  if (!SAFE.has(x.status)) fail(`${label}: estado no seguro`);
  if(x.dailyBudget===false)fail('presupuesto no diario');
  if (x.shared) fail(`${label}: presupuesto compartido`);
  if (x.portfolio) fail(`${label}: estrategia de cartera`);
}

export function moneyPlan(customer: string, op: number, s: MoneyState, all: MoneyState[], a: Extra, today: string): { operations: Record<string, unknown>[]; description: string } {
  if (typeof customer !== 'string' || !CID.test(customer)) fail('cliente inválido');
  if (!(op >= 33 && op <= 39) && op !== 42 && op !== 43) fail(`operación ${op} no soportada`);
  if (!realDate(today) || !a || typeof a !== 'object') fail('datos inválidos');
  const ev = typeof a.evidence === 'string' ? a.evidence.trim() : '';
  if (ev.length < 12 || ev.length > 300) fail('falta evidencia documental');
  checkState(s, 'campaña');
  if (!Array.isArray(all) || new Set(all.map(x => x?.id)).size !== all.length) fail('inventario inválido');
  all.forEach(x => { if (!x || !NID.test(x.id) || !money(x.daily)) fail('inventario inválido'); });
  const self = all.find(x => x.id === s.id);
  if (!self || self.daily !== s.daily || self.budgetId !== s.budgetId) fail('campaña no coincide con el inventario');

  if (op === 42 || op === 43) {
    if (s.learning) fail('estrategia en aprendizaje');
    if (s.strategy !== 'TARGET_CPA' && s.strategy !== 'MAXIMIZE_CONVERSIONS') fail('estrategia no compatible');
    if (!money(a.amount) || a.amount <= 0 || !money(a.ceiling) || a.ceiling <= 0) fail('CPA o techo no aprobados');
    const operations = cpaDraft(op, customer, s.id, s.strategy, s.cpa, a.amount, a.ceiling, s.portfolio);
    return { operations, description: `${op === 42 ? 'Subir' : 'Bajar'} CPA objetivo de ${s.cpa.toFixed(2)} a ${a.amount.toFixed(2)}.` };
  }

  if(all.some(c=>c.status==='ENABLED'&&c.dailyBudget===false))fail('hay campañas activas sin presupuesto diario verificable');
  if (!money(a.amount) || !money(a.cap) || a.cap <= 0 || !money(a.spent)) fail('importes no válidos');
  if (!Number.isInteger(a.days) || (a.days as number) < 0 || (a.days as number) > 31) fail('días restantes no válidos');
  if (UP.has(op) && a.amount <= s.daily) fail('la operación exige subir');
  if (DOWN.has(op) && a.amount >= s.daily) fail('la operación exige bajar');
  if (op === 39 && (!realDate(a.reviewDate) || a.reviewDate <= today)) fail('falta fecha de revisión futura');

  const rows = [{ id: s.budgetId, before: s.daily, after: a.amount, shared: false }];
  let transfer = '';
  let involved = [s.id];
  if (op === 35) {
    const other = all.find(x => x.id === a.second);
    if (!other || other.id === s.id) fail('segunda campaña no válida');
    checkState(other!, 'segunda campaña');
    if (other!.status!==s.status) fail('ambas campañas deben tener el mismo estado');
    if (other!.budgetId === s.budgetId) fail('mismo presupuesto');
    const after2 = Math.round((other!.daily + s.daily - a.amount) * 100) / 100;
    if (after2 < 0 || a.amount === s.daily) fail('redistribución no válida');
    rows.push({ id: other!.budgetId, before: other!.daily, after: after2, shared: false });
    involved = [s.id, other!.id];
    transfer = ` ${other.name} (${other.id}) de ${other.daily.toFixed(2)} a ${after2.toFixed(2)}.`;
  }
  const otherDaily = Math.round(all.filter(x => !involved.includes(x.id) && x.status === 'ENABLED')
    .reduce((t, x) => t + x.daily * 100, 0)) / 100;
  const operations = budgetDraft(op, customer, rows, { cap: a.cap, otherDaily, spent: a.spent, remainingDays: a.days as number, agreed: true });
  const verb: Record<number, string> = { 33: 'Subir', 34: 'Bajar', 35: 'Redistribuir', 36: 'Frenar', 37: 'Corregir', 38: 'Escalar', 39: 'Reducir por agenda' };
  const extra = op === 39 ? ` Revisar el ${a.reviewDate}.` : '';
  return { operations, description: `${verb[op]} presupuesto diario de ${s.daily.toFixed(2)} a ${a.amount.toFixed(2)}.${transfer}${extra}` };
}
