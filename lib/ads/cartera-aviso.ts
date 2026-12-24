// Google Ads v2 · aviso de cartera (R2): cuando casi todo baja a la vez, no es un problema de cada cuenta. Puro.
import type { CarteraAccountPeriod } from '@/lib/ads/cartera-rules';

/** PROVISIONAL (§11.2, lo decide Enric): parte de las cuentas comparables que tiene que bajar, y mínimo de comparables. */
export const AVISO_CARTERA = { parte: 0.6, minimo: 5 } as const;

export type BajadaCartera = { bajan: number; comparables: number; /** Bajada mediana de las que bajan (0,35 = 35 %). */ mediana: number; /** Las cuentas que bajan. */ ids: string[] };

/** Cambio de leads o ventas de una cuenta; null si no se puede comparar (sin datos, con huecos o sin nada antes). */
type Comparable = { cur: { conversions: number } | null; prev: { conversions: number } | null; gapCur: number; gapPrev: number };
export function cambioConversiones(p: Comparable | undefined): number | null {
  if (!p?.cur || !p.prev || p.gapCur > 0 || p.gapPrev > 0 || p.prev.conversions <= 0) return null;
  return p.cur.conversions / p.prev.conversions - 1;
}

export function bajadaCartera(periodos: Iterable<CarteraAccountPeriod>, regla: { parte: number; minimo: number } = AVISO_CARTERA): BajadaCartera | null {
  const cambios = [...periodos].flatMap((p) => {
    const x = cambioConversiones(p);
    return x === null ? [] : [{ id: p.accountId, x }];
  });
  const bajan = cambios.filter((c) => c.x < 0);
  const bajas = bajan.map((c) => -c.x).sort((a, b) => a - b);
  if (cambios.length < regla.minimo || bajas.length / cambios.length < regla.parte) return null;
  return { bajan: bajas.length, comparables: cambios.length, mediana: bajas[Math.floor((bajas.length - 1) / 2)], ids: bajan.map((c) => c.id) };
}
