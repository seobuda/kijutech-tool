import { budgetGuard } from '@/lib/ads/execution/outcomes';
import { buildOp } from '@/lib/ads/execution/operations';

type Budget = { id: string; before: number; after: number; shared: boolean };
type Contract = { cap: number; otherDaily: number; spent: number; remainingDays: number; agreed: boolean };

export function budgetDraft(id: number, customer: string, rows: Budget[], contract: Contract) {
  if (!Number.isInteger(id) || id < 33 || id > 39 || !/^\d{10}$/.test(customer) || contract.agreed !== true) throw Error('Sin acuerdo');
  if (rows.length !== (id === 35 ? 2 : 1) || new Set(rows.map(r => r.id)).size !== rows.length ||
      rows.some(r => !/^[1-9]\d*$/.test(r.id) || r.shared !== false || r.before === r.after)) throw Error('Revisar presupuestos');
  const error = budgetGuard(rows.map(r => r.before),rows.map(r => r.after),contract.cap,contract.otherDaily,contract.spent,contract.remainingDays);
  if (error) throw Error(error);
  if (id === 35) {
    if (rows.reduce((n,r) => n + Math.round(100*r.after) - Math.round(100*r.before),0)) throw Error('La suma debe conservarse');
  } else if ([33,37,38].includes(id) !== (rows[0].before < rows[0].after)) throw Error('Dirección incorrecta');
  return rows.map(r => buildOp.budgetAmount(customer,r.id,r.after).operation);
}

export function cpaDraft(id: 42|43, customer: string, campaign: string, strategy: 'MAXIMIZE_CONVERSIONS'|'TARGET_CPA',
  before: number, after: number, ceiling: number, portfolio: boolean) {
  if (!/^\d{10}$/.test(customer) || !/^[1-9]\d*$/.test(campaign) || ![42,43].includes(id) || portfolio !== false ||
      !['MAXIMIZE_CONVERSIONS','TARGET_CPA'].includes(strategy) || ![before,after,ceiling].every(n => Number.isFinite(n) && n > 0) ||
      after > ceiling || before === after || (id === 42) !== (after > before) || Math.abs(after-before) > before*0.2+1e-9)
    throw Error('Revisar estrategia y límite del CPA');
  return [buildOp.targetCpa(customer,campaign,strategy,after).operation];
}
