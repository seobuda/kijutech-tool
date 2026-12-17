export type Sample = { spend: number; leads: number; qualified: number; days: number; mature: boolean };

const fin = (...v: number[]) => v.every(x => typeof x === 'number' && Number.isFinite(x));
const isCents = (x: number) => Math.abs(x * 100 - Math.round(x * 100)) < 1e-6;
const toC = (x: number) => Math.round(x * 100);
const MIN_DAYS = 7, MIN_QUALIFIED = 10, THRESHOLD = 0.1 - 1e-12, MAX_CHANGE = 0.2, MONTH_DAYS = 30.4;

const validSample = (s: Sample) =>
  !!s && fin(s.spend, s.leads, s.qualified, s.days) && typeof s.mature === 'boolean' &&
  s.spend >= 0 && s.leads >= 0 && s.qualified >= 0 && s.days > 0 && s.qualified <= s.leads &&
  Number.isInteger(s.leads) && Number.isInteger(s.qualified);

// Compara periodos; describe una diferencia observada, no atribuye causalidad al cambio.
export function evaluate(before: Sample, after: Sample): 'mejora' | 'empeora' | 'estable' | 'pendiente' | 'inconcluso' {
  if (!validSample(before) || !validSample(after)) return 'inconcluso';
  if (!before.mature || !after.mature || before.days < MIN_DAYS || after.days < MIN_DAYS) return 'pendiente';
  if (before.qualified < MIN_QUALIFIED || after.qualified < MIN_QUALIFIED) return 'inconcluso';
  if (before.spend <= 0 || after.spend <= 0) return 'inconcluso';
  const costDelta = (after.spend / after.qualified) / (before.spend / before.qualified) - 1;
  const volDelta = (after.qualified / after.days) / (before.qualified / before.days) - 1;
  if (!fin(costDelta, volDelta)) return 'inconcluso';
  const better = costDelta <= -THRESHOLD || volDelta >= THRESHOLD;
  const worse = costDelta >= THRESHOLD || volDelta <= -THRESHOLD;
  if (better && worse) return 'inconcluso';
  if (better) return 'mejora';
  if (worse) return 'empeora';
  return 'estable';
}

// Estimación orientativa a 30 días; null si la entrada no es válida.
export function rankSavings(spend: number, days: number, avoidableFraction: number): number | null {
  if (!fin(spend, days, avoidableFraction) || spend < 0 || days <= 0) return null;
  if (avoidableFraction < 0 || avoidableFraction > 1) return null;
  const v = Math.round((spend / days) * 30 * avoidableFraction * 100) / 100;
  return Number.isFinite(v) && v >= 0 ? v : null;
}

// Devuelve motivo de bloqueo o null si el cambio simulado es admisible.
export function budgetGuard(before: number[], after: number[], monthlyCap: number, otherDaily: number,
  spent: number, remainingDays: number): string | null {
  if (!Array.isArray(before) || !Array.isArray(after) || before.length === 0) return 'Listas de presupuestos vacías o inválidas';
  if (before.length !== after.length) return 'Número de campañas distinto antes y después';
  const all = [...before, ...after, monthlyCap, otherDaily, spent];
  if (!fin(...all, remainingDays)) return 'Valores no finitos';
  if (all.some(x => x < 0) || remainingDays < 1 || remainingDays > 31 || !Number.isInteger(remainingDays)) return 'Valores negativos o días no enteros';
  if (all.some(x => !isCents(x) || !Number.isSafeInteger(toC(x)))) return 'Importes con precisión superior a céntimos';
  if (monthlyCap <= 0) return 'Contrato mensual no definido';
  for (let i = 0; i < before.length; i++) {
    const b = toC(before[i]), a = toC(after[i]);
    if (b === 0 || a === 0) return `Campaña ${i + 1}: sin base para limitar el cambio`;
    if (Math.abs(a - b) > Math.floor(b * MAX_CHANGE)) return `Campaña ${i + 1}: cambio superior al 20%`;
  }
  const sumA = after.reduce((s, x) => s + toC(x), 0);
  const capC = toC(monthlyCap), dailyCapC = Math.floor(capC / MONTH_DAYS);
  if (toC(spent) >= capC) return 'Gasto del mes ya alcanza el contrato';
  if (sumA + toC(otherDaily) > dailyCapC) return 'Presupuesto diario total supera el contrato / 30,4';
  const projected = toC(spent) + (sumA + toC(otherDaily)) * remainingDays;
  if (projected > capC) return 'Proyección del mes supera el contrato';
  return null;
}
