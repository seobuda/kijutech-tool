// Google Ads v2 · reglas del cliente (R11) en una línea, a partir del acuerdo vigente (`ads_goals.rules`). Puro.
export const SIN_REGLAS = 'sin reglas escritas todavía';

export function reglasEnLinea(rules: unknown, max = 140): string {
  const r = (rules && typeof rules === 'object' ? rules : {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  const partes = [['no tocar', s(r.noTocar)], ['no hace', s(r.noHace)], ['separar', s(r.separaciones)]].filter(([, v]) => v).map(([k, v]) => `${k} ${v}`);
  if (!partes.length) return SIN_REGLAS;
  const t = partes.join(' · ');
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}
