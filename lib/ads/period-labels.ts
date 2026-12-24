// Módulo Google Ads · rótulos del periodo de cifras maduras (R2 / D2). PURO: solo pone en palabras lo que ya calculó
// `maturePeriod` (lib/ads/periodo.ts); aquí no se calcula ni se corrige ninguna fecha.
import { day, dayRange } from '@/lib/ads/format';
import type { MaturePeriod } from '@/lib/ads/periodo';

/** Marca de las cifras que aún no siguen la regla de fechas maduras. */
export const SIN_REGLA_LABEL = 'incluye días que aún no cuentan';
/** El periodo pedido todavía no tiene ningún día maduro. */
export const NO_MATURE_DAYS_LABEL = 'Sin días maduros';

/**
 * El periodo que cuentan las cifras:
 * - «Últimos N días»: «30 días hasta el [día], sin los 2 últimos días».
 * - Mes o fechas a mano recortados: el rango efectivo y la misma regla.
 * - Fechas ya maduras: solo el rango y «cifras maduras» (no se ha quitado ningún día).
 * - Pendiente: «Sin días maduros».
 */
export function maturePeriodLabel(maturity: MaturePeriod): string {
  const { effective, rolling, trimmed, immatureDays } = maturity;
  if (!effective) return NO_MATURE_DAYS_LABEL;
  const rule = `sin los ${immatureDays} últimos días`;
  if (rolling) return `${effective.days} días hasta el ${day(effective.to)}, ${rule}`;
  const range = dayRange(effective.from, effective.to);
  return trimmed ? `${range}, ${rule}` : `${range}, cifras maduras`;
}

/** «frente a [fechas]» del periodo efectivo; null si está pendiente o si se pidió no comparar. */
export function matureComparisonLabel(maturity: MaturePeriod): string | null {
  const { effective } = maturity;
  if (!effective || !effective.compare) return null;
  return `frente a ${dayRange(effective.prevFrom, effective.prevTo)}`;
}
