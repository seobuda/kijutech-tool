// Módulo Google Ads · rediseño E8 (2 dic 2026; docs/ads/REDISENO-ADS.md §5): la salud de cada cuenta en la Cartera, en un
// punto de color con su palabra y sus motivos, para saber de un vistazo cuál abrir primero. Puro (lo usa la tabla, que es
// de cliente, y las pruebas). El color nunca va solo: la palabra y los motivos lo dicen también.
//  - «Mal»: pierde dinero o no mide (urgente, medición rota, gasta sin leads, CPL más de un 15 % sobre el objetivo PACTADO
//    con base suficiente).
//  - «Sin comprobar»: faltan datos al día o la medición no se ha podido evaluar; no es «bien» (un 0 no es un 0).
//  - «Vigilar»: algo por decidir, ritmo del mes fuera de la banda del motor, CPL por encima del objetivo (provisional, o
//    pactado hasta un 15 %) o revisión vencida.
//  - «Bien»: nada de lo anterior.
// Revisor E8: el CPL usa los mismos criterios que la celda (cuenta comprobada, objetivo que no sea la línea base, al menos 10
// conversiones: METRICS.cpl.minBase); el ritmo, la banda del motor (paceBand) y solo si la proyección es fiable.
import { METRICS, type Tone } from '@/lib/ads/metric-rules';

export type HealthLevel = 'mal' | 'sin_comprobar' | 'vigilar' | 'bien';
export type HealthInput = {
  checked: boolean;
  urgentFindings: number;
  /** Abiertos que piden decisión (sin silenciados ni urgentes). */
  decideFindings: number;
  measurement: 'rota' | 'sana' | 'sin_datos' | 'no_comprobado' | 'sin_evaluar';
  paceRatio: number | null;
  /** La proyección del mes es fiable (días completos y sin presupuesto recién cambiado). */
  paceReliable: boolean;
  /** Banda del ritmo del motor para hoy (fracción). */
  paceBand: number;
  reviewOverdue: boolean;
  /** Gasto de 30 días con 0 conversiones. */
  noLeads: boolean;
  cpl30: number | null;
  conv30: number;
  target: { value: number; kind: 'acordado' | 'provisional' | 'linea_base' } | null;
  /** Bloque 2 (3 dic): cuenta simulada (cifras inventadas): se dice siempre, también cuando sale «Bien». */
  simulated?: boolean;
};
export type Health = { level: HealthLevel; label: string; tone: Tone; reasons: string[] };

export const HEALTH_ORDER: Record<HealthLevel, number> = { mal: 0, sin_comprobar: 1, vigilar: 2, bien: 3 };
const LABEL: Record<HealthLevel, string> = { mal: 'Mal', sin_comprobar: 'Sin comprobar', vigilar: 'Vigilar', bien: 'Bien' };
const TONE: Record<HealthLevel, Tone> = { mal: 'bad', sin_comprobar: 'none', vigilar: 'warn', bien: 'good' };

export function accountHealth(r: HealthInput): Health {
  const bad: string[] = [];
  const watch: string[] = [];
  const unknown: string[] = [];
  if (r.urgentFindings > 0) bad.push(`${r.urgentFindings} urgente${r.urgentFindings > 1 ? 's' : ''}`);
  if (r.measurement === 'rota') bad.push('la medición está rota');
  if (r.checked && r.noLeads) bad.push('gasta sin leads en 30 días');
  // CPL: solo con la cuenta comprobada, objetivo de negocio (no la línea base) y base suficiente.
  if (r.checked && r.cpl30 !== null && r.target && r.target.kind !== 'linea_base' && r.target.value > 0 && r.conv30 >= METRICS.cpl.minBase) {
    const ratio = r.cpl30 / r.target.value;
    const pct = Math.round((ratio - 1) * 100);
    if (ratio > 1.15 && r.target.kind === 'acordado') bad.push(`CPL un ${pct} % por encima del objetivo`);
    else if (ratio > 1) watch.push(`CPL un ${pct} % por encima del objetivo${r.target.kind === 'provisional' ? ' provisional' : ''}`);
  }
  if (r.decideFindings > 0) watch.push(`${r.decideFindings} por decidir`);
  if (r.paceReliable && r.paceRatio !== null && Math.abs(r.paceRatio - 1) > r.paceBand) watch.push(`ritmo del mes ${r.paceRatio > 1 ? '+' : '−'}${Math.abs(Math.round((r.paceRatio - 1) * 100))} %`);
  if (r.reviewOverdue) watch.push('revisión vencida');
  if (!r.checked) unknown.push('faltan datos al día: sus cifras pueden estar atrasadas');
  if (r.measurement === 'no_comprobado' || r.measurement === 'sin_evaluar') unknown.push('no se sabe si la medición funciona');
  const level: HealthLevel = bad.length ? 'mal' : unknown.length ? 'sin_comprobar' : watch.length ? 'vigilar' : 'bien';
  const reasons = level === 'mal' ? [...bad, ...unknown, ...watch] : level === 'sin_comprobar' ? [...unknown, ...watch] : watch;
  if (r.simulated) return { level, label: `${LABEL[level]} (simulada)`, tone: TONE[level], reasons: [...reasons, 'cuenta simulada: cifras inventadas'] };
  return { level, label: LABEL[level], tone: TONE[level], reasons };
}
