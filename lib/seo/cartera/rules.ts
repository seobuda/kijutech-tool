// SEO v2 · qué cliente va antes y por qué (26 dic 2026). PURO.
import { STRATEGY_TODO, type NowLine, type PhaseRow } from '@/lib/seo/metodologia/rules';

export type ClientFacts = {
  open: number;
  late: number;
  minutes: number;
  critical: number;
  toApprove: number;
  plan: 'aprobado' | 'por_aprobar' | 'sin_plan';
  /** Clics de 28 días frente a los 28 anteriores. */
  trendPct: number | null;
  noData: boolean;
  /** Estado de su Estrategia SEO; sin él no cuenta para el orden. */
  strategy?: StrategyState;
};

/** Lo que hace falta para decir cómo está la estrategia de un cliente (Estrategia SEO, 26 dic 2026). */
export type StrategyFacts = {
  cycle: { startsOn: string; endsOn: string; extendedUntil: string | null } | null;
  /** Propuesta de estrategia abierta (inicial o siguiente). */
  proposal: 'inicial' | 'siguiente' | null;
  change: boolean;
  /** Aprobada que espera a que acabe la actual o llegue su fecha. */
  waitingFrom: string | null;
  alerts: number;
  grave: number;
};
export type StrategyState = { key: 'por_decidir' | 'cambio' | 'activa' | 'prorroga' | 'espera' | 'sin'; tone: 'mal' | 'aviso' | 'info' | 'bien'; label: string; note: string | null };

const day0 = (ymd: string) => Date.parse(`${ymd.slice(0, 10)}T00:00:00Z`);
/** Semana en curso, entre 1 y el total. */
export function weekOf(startsOn: string, endsOn: string, today: string): { week: number; weeks: number } {
  const weeks = Math.max(1, Math.ceil((day0(endsOn) - day0(startsOn) + 86_400_000) / (7 * 86_400_000)));
  const week = Math.floor((day0(today) - day0(startsOn)) / (7 * 86_400_000)) + 1;
  return { week: Math.min(weeks, Math.max(1, week)), weeks };
}

const diaMes = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' });
/** Por dónde va una estrategia, con las mismas palabras en todas las pantallas. Con la fecha: puede haber trabajo adelantado. */
export function cuandoVa(startsOn: string, endsOn: string, today: string): string {
  if (startsOn > today) return `Empieza el ${diaMes.format(day0(startsOn))}`;
  if (endsOn < today) return 'Prorrogada';
  const w = weekOf(startsOn, endsOn, today);
  return `Semana ${w.week} de ${w.weeks}`;
}

/** Un solo estado: primero lo que espera a dirección; después, por dónde va. */
export function strategyState(f: StrategyFacts, today: string): StrategyState {
  const va = f.cycle ? cuandoVa(f.cycle.startsOn, f.cycle.endsOn, today) : null;
  const avisos = f.alerts ? (f.alerts === 1 ? '1 aviso' : `${f.alerts} avisos`) : null;
  const nota = (...xs: (string | null)[]) => xs.filter(Boolean).join(' · ') || null;
  if (f.change) return { key: 'cambio', tone: 'aviso', label: 'Cambio por decidir', note: nota(va, avisos) };
  if (f.proposal) return { key: 'por_decidir', tone: 'aviso', label: f.proposal === 'siguiente' ? 'Siguiente por decidir' : 'Por decidir', note: nota(va, avisos) };
  if (f.cycle && f.cycle.endsOn < today) return { key: 'prorroga', tone: 'aviso', label: 'Prorrogada', note: nota(f.waitingFrom ? 'La siguiente está aprobada' : 'Falta la siguiente', avisos) };
  if (f.cycle) return { key: 'activa', tone: f.grave ? 'mal' : f.alerts ? 'aviso' : 'bien', label: va!, note: avisos };
  if (f.waitingFrom) return { key: 'espera', tone: 'info', label: 'Aprobada', note: 'Espera su fecha' };
  return { key: 'sin', tone: 'info', label: 'Sin estrategia', note: null };
}
export type ClientState = { tone: 'mal' | 'aviso' | 'info' | 'bien'; label: string; score: number };

/** Un solo motivo visible, el que más pesa; la puntuación suma todos para ordenar. */
export function clientState(f: ClientFacts): ClientState {
  const s: { w: number; tone: ClientState['tone']; label: string }[] = [];
  if (f.critical) s.push({ w: 100 + Math.min(20, f.critical), tone: 'mal', label: f.critical === 1 ? '1 problema grave' : `${f.critical} problemas graves` });
  if (f.trendPct != null && f.trendPct <= -20) s.push({ w: 80, tone: 'mal', label: `Pierde un ${-f.trendPct} % de clics` });
  if (f.late) s.push({ w: 60, tone: 'aviso', label: f.late === 1 ? '1 tarea atrasada' : `${f.late} tareas atrasadas` });
  if (f.strategy?.key === 'cambio') s.push({ w: 50, tone: 'aviso', label: 'Cambio de apuesta por decidir' });
  if (f.strategy?.key === 'por_decidir') s.push({ w: 45, tone: 'aviso', label: 'Estrategia por decidir' });
  if (f.strategy?.key === 'activa' && f.strategy.tone === 'mal') s.push({ w: 55, tone: 'mal', label: 'Aviso grave en su estrategia' });
  if (f.strategy?.key === 'sin') s.push({ w: 40, tone: 'aviso', label: 'Sin estrategia' });
  if (f.noData) s.push({ w: 35, tone: 'info', label: 'Sin datos de Google' });
  if (f.plan === 'por_aprobar') s.push({ w: 25, tone: 'info', label: 'Rumbo del año por aprobar' });
  if (f.toApprove) s.push({ w: 20, tone: 'info', label: f.toApprove === 1 ? '1 arreglo por aprobar' : `${f.toApprove} arreglos por aprobar` });
  if (!s.length) return { tone: 'bien', label: 'En marcha', score: Math.min(10, f.open) };
  s.sort((a, b) => b.w - a.w);
  return { tone: s[0].tone, label: s[0].label, score: s.reduce((a, x) => a + x.w, 0) };
}

/** Datos viejos: más de `days` días desde la última fecha. */
export const isStale = (ymd: string | null, today: string, days: number): boolean => Boolean(ymd && Date.parse(`${today}T00:00:00Z`) - Date.parse(`${ymd.slice(0, 10)}T00:00:00Z`) > days * 86_400_000);

/** La fase «Estrategia» de la metodología, contada por el estado real de la estrategia. */
export function strategyPhase(row: PhaseRow, s: StrategyState): PhaseRow {
  if (s.key === 'por_decidir') return { ...row, status: 'te_toca', note: s.label === 'Por decidir' ? 'Decide la estrategia propuesta' : 'Decide la siguiente estrategia' };
  if (s.key === 'cambio') return { ...row, status: 'te_toca', note: 'Decide el cambio de una apuesta' };
  if (s.key === 'prorroga') return { ...row, status: 'en_curso', note: s.note?.startsWith('Falta') ? 'Estrategia prorrogada; falta la siguiente' : 'Estrategia prorrogada' };
  if (s.key === 'activa') return { ...row, status: 'hecho', note: `Estrategia en marcha · ${s.label.toLowerCase()}` };
  if (s.key === 'espera') return { ...row, status: 'hecho', note: 'Estrategia aprobada; espera su fecha' };
  return { ...row, status: 'pendiente', note: STRATEGY_TODO };
}

/** «Ahora» sin contradecir a la estrategia: quien no decide no recibe «Decide…», sino que espera la decisión. */
export function strategyNow(s: StrategyState | null, isAdmin: boolean, base: string, lines: NowLine[]): NowLine[] {
  if (!s) return lines;
  return lines.map((l) => {
    if (l.key !== 'fase:contenido') return l;
    const href = s.key === 'por_decidir' ? `${base}/estrategia?ver=propuesta` : `${base}/estrategia`;
    if (!isAdmin && (s.key === 'por_decidir' || s.key === 'cambio')) return { ...l, href, tone: 'info', text: s.key === 'cambio' ? 'Cambio de una apuesta, pendiente de dirección' : 'Estrategia propuesta, pendiente de dirección' };
    if (!isAdmin && s.key === 'sin') return { ...l, href, tone: 'info', text: 'Sin estrategia; la propone dirección' };
    return { ...l, href };
  });
}
