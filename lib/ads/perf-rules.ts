// Módulo Google Ads · rediseño E7 (2 dic 2026; docs/ads/REDISENO-ADS.md §5 y §9): reglas puras de la mesa de trabajo
// «Rendimiento» (campañas, grupos, palabras clave y anuncios). Sin servidor: las usan la vista y las pruebas.
//  - Las sumas se suman; los ratios se recalculan de las sumas (nunca se suman ni se promedian).
//  - Sin denominador no hay ratio (null = «—»), nunca 0.
//  - Las palabras de Google (concordancia, estado, eficacia) en español.

// Bloque 3 (3 dic): también términos de búsqueda y dispositivos y redes (una sola mesa de trabajo; las pestañas Datos y
// Términos siguen hasta que Eury lo valide).
export type PerfLevel = 'campanas' | 'grupos' | 'palabras' | 'anuncios' | 'terminos' | 'dispositivos';
export const PERF_LEVELS: PerfLevel[] = ['campanas', 'grupos', 'palabras', 'anuncios', 'terminos', 'dispositivos'];
export const PERF_LEVEL_LABEL: Record<PerfLevel, string> = { campanas: 'Campañas', grupos: 'Grupos de anuncios', palabras: 'Palabras clave', anuncios: 'Anuncios', terminos: 'Términos de búsqueda', dispositivos: 'Dispositivos y redes' };

/** «palabras clave y anuncios»: los niveles que fallaron, dentro de una frase. */
export const nivelesEnFrase = (levels: readonly PerfLevel[]): string => levels.map((l) => PERF_LEVEL_LABEL[l].toLowerCase()).join(' y ');

export type PerfSums = { impressions: number; clicks: number; cost: number; conversions: number; value: number };
export type PerfDerived = PerfSums & { ctr: number | null; cpc: number | null; cpl: number | null; convRate: number | null };

export const ZERO_PERF: PerfSums = { impressions: 0, clicks: 0, cost: 0, conversions: 0, value: 0 };

export function addPerf(a: PerfSums, b: PerfSums): PerfSums {
  return { impressions: a.impressions + b.impressions, clicks: a.clicks + b.clicks, cost: a.cost + b.cost, conversions: a.conversions + b.conversions, value: a.value + b.value };
}

/** Ratios recalculados de las sumas. CPL sin conversiones: null (con gasto y sin leads el CPL no es 0 ni infinito). */
export function derivePerf(s: PerfSums): PerfDerived {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    ...s,
    cost: r2(s.cost),
    conversions: r2(s.conversions),
    ctr: s.impressions > 0 ? s.clicks / s.impressions : null,
    cpc: s.clicks > 0 ? r2(s.cost / s.clicks) : null,
    cpl: s.conversions > 0 ? r2(s.cost / s.conversions) : null,
    convRate: s.clicks > 0 ? s.conversions / s.clicks : null
  };
}

export const MATCH_LABEL: Record<string, string> = { EXACT: 'Exacta', PHRASE: 'Frase', BROAD: 'Amplia' };
export const STATUS_LABEL: Record<string, string> = { ENABLED: 'Activa', PAUSED: 'En pausa', REMOVED: 'Eliminada' };
export const STRENGTH_LABEL: Record<string, string> = { EXCELLENT: 'Excelente', GOOD: 'Buena', AVERAGE: 'Media', POOR: 'Baja', PENDING: 'Pendiente', NO_ADS: 'Sin anuncios' };
export const AD_TYPE_LABEL: Record<string, string> = { RESPONSIVE_SEARCH_AD: 'Adaptable de búsqueda', EXPANDED_TEXT_AD: 'Texto expandido (antiguo)', CALL_AD: 'De llamada', RESPONSIVE_DISPLAY_AD: 'Adaptable de display' };

/** Palabra de Google en español; lo desconocido, tal cual (mejor que esconderlo); sin dato, null. */
export const labelOf = (map: Record<string, string>, v: string | null | undefined): string | null => (v ? (map[v] ?? (v === 'UNSPECIFIED' || v === 'UNKNOWN' ? null : v)) : null);

/** Cuota guardada (texto de numeric) → fracción, o null. */
export const shareNum = (v: string | number | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 && x <= 1 ? x : null;
};

/** Nivel y periodo de la URL, con los valores por defecto (campañas, 30 días). */
export function parsePerfQuery(q: { nivel?: string; p?: string }): { level: PerfLevel; days: 7 | 14 | 30 | 90 } {
  const level = PERF_LEVELS.includes(q.nivel as PerfLevel) ? (q.nivel as PerfLevel) : 'campanas';
  const n = Number(q.p);
  const days = n === 7 || n === 14 || n === 30 || n === 90 ? n : 30;
  return { level, days };
}

export function perfHref(accountId: string, level: PerfLevel, days: number): string {
  const qs = new URLSearchParams();
  if (level !== 'campanas') qs.set('nivel', level);
  if (days !== 30) qs.set('p', String(days));
  const s = qs.toString();
  return `/dashboard/ads/cuentas/${accountId}/rendimiento${s ? `?${s}` : ''}`;
}

/** Desde cuándo hay detalle: lo primero de la pasada diaria o del relleno de 90 días, lo que sea antes. */
export function effectiveDetailSince(cursor: { detail?: { since?: string | null }; backfillSince?: string | null }): string | null {
  const a = cursor.detail?.since ?? null;
  const b = cursor.backfillSince ?? null;
  if (!a) return null;
  return b && b < a ? b : a;
}

