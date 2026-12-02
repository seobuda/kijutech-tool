// Módulo Google Ads · rediseño E8 (2 dic 2026; docs/ads/REDISENO-ADS.md §5): la salud de cada cuenta en la Cartera, en un
// punto de color con su palabra y sus motivos, para saber de un vistazo cuál abrir primero. Puro (lo usa la tabla, que es
// de cliente, y las pruebas). El color nunca va solo: la palabra y los motivos lo dicen también.
//  - «Mal»: pierde dinero o no mide (urgente, medición rota, gasta sin leads, CPL más de un 15 % sobre el objetivo).
//  - «Sin comprobar»: faltan datos al día; no es «bien» (un 0 no es un 0).
//  - «Vigilar»: algo por decidir, ritmo del mes desviado más de un 10 %, CPL por encima del objetivo o revisión vencida.
//  - «Bien»: nada de lo anterior.
import type { CplCell } from '@/lib/ads/cpl-display';
import type { Tone } from '@/lib/ads/metric-rules';

export type HealthLevel = 'mal' | 'sin_comprobar' | 'vigilar' | 'bien';
export type HealthInput = {
  checked: boolean;
  urgentFindings: number;
  openFindings: number;
  measurement: 'rota' | 'sana' | 'sin_datos' | 'no_comprobado' | 'sin_evaluar';
  paceRatio: number | null;
  reviewOverdue: boolean;
  cpl: CplCell;
};
export type Health = { level: HealthLevel; label: string; tone: Tone; reasons: string[] };

export const HEALTH_ORDER: Record<HealthLevel, number> = { mal: 0, sin_comprobar: 1, vigilar: 2, bien: 3 };
const LABEL: Record<HealthLevel, string> = { mal: 'Mal', sin_comprobar: 'Sin comprobar', vigilar: 'Vigilar', bien: 'Bien' };
const TONE: Record<HealthLevel, Tone> = { mal: 'bad', sin_comprobar: 'none', vigilar: 'warn', bien: 'good' };

export function accountHealth(r: HealthInput): Health {
  const bad: string[] = [];
  const watch: string[] = [];
  if (r.urgentFindings > 0) bad.push(`${r.urgentFindings} urgente${r.urgentFindings > 1 ? 's' : ''}`);
  if (r.measurement === 'rota') bad.push('la medición está rota');
  if (r.cpl.kind === 'sin_leads') bad.push('gasta sin leads en 30 días');
  if (r.cpl.kind === 'cpl' && r.cpl.ratio !== null && r.cpl.ratio > 1.15) bad.push(`CPL un ${Math.round((r.cpl.ratio - 1) * 100)} % por encima del objetivo`);
  else if (r.cpl.kind === 'cpl' && r.cpl.ratio !== null && r.cpl.ratio > 1) watch.push('CPL algo por encima del objetivo');
  const others = r.openFindings - r.urgentFindings;
  if (others > 0) watch.push(`${others} por decidir`);
  if (r.paceRatio !== null && Math.abs(r.paceRatio - 1) > 0.1) watch.push(`ritmo del mes ${r.paceRatio > 1 ? '+' : '−'}${Math.abs(Math.round((r.paceRatio - 1) * 100))} %`);
  if (r.reviewOverdue) watch.push('revisión vencida');
  const level: HealthLevel = bad.length ? 'mal' : !r.checked ? 'sin_comprobar' : watch.length ? 'vigilar' : 'bien';
  const reasons = level === 'mal' ? [...bad, ...watch] : level === 'sin_comprobar' ? ['faltan datos al día: sus cifras pueden estar atrasadas', ...watch] : watch;
  return { level, label: LABEL[level], tone: TONE[level], reasons };
}
