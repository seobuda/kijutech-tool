// SEO v2 · qué cliente va antes y por qué (26 dic 2026). PURO.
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
};
export type ClientState = { tone: 'mal' | 'aviso' | 'info' | 'bien'; label: string; score: number };

/** Un solo motivo visible, el que más pesa; la puntuación suma todos para ordenar. */
export function clientState(f: ClientFacts): ClientState {
  const s: { w: number; tone: ClientState['tone']; label: string }[] = [];
  if (f.critical) s.push({ w: 100 + Math.min(20, f.critical), tone: 'mal', label: f.critical === 1 ? '1 problema grave' : `${f.critical} problemas graves` });
  if (f.trendPct != null && f.trendPct <= -20) s.push({ w: 80, tone: 'mal', label: `Pierde un ${-f.trendPct} % de clics` });
  if (f.late) s.push({ w: 60, tone: 'aviso', label: f.late === 1 ? '1 tarea atrasada' : `${f.late} tareas atrasadas` });
  if (f.plan === 'por_aprobar') s.push({ w: 45, tone: 'aviso', label: 'Plan por aprobar' });
  if (f.plan === 'sin_plan') s.push({ w: 40, tone: 'aviso', label: 'Sin plan' });
  if (f.noData) s.push({ w: 35, tone: 'info', label: 'Sin datos de Google' });
  if (f.toApprove && f.plan === 'aprobado') s.push({ w: 20, tone: 'info', label: f.toApprove === 1 ? '1 mejora por aprobar' : `${f.toApprove} mejoras por aprobar` });
  if (!s.length) return { tone: 'bien', label: 'En marcha', score: Math.min(10, f.open) };
  s.sort((a, b) => b.w - a.w);
  return { tone: s[0].tone, label: s[0].label, score: s.reduce((a, x) => a + x.w, 0) };
}

/** Datos viejos: más de `days` días desde la última fecha. */
export const isStale = (ymd: string | null, today: string, days: number): boolean => Boolean(ymd && Date.parse(`${today}T00:00:00Z`) - Date.parse(`${ymd.slice(0, 10)}T00:00:00Z`) > days * 86_400_000);
