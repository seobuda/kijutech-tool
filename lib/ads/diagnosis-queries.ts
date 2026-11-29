// Módulo Google Ads · paso 6: consulta GAQL del diagnóstico y su traducción (puro). Solo lectura.
//
// Curva de madurez (5.4, MED-06): conversiones por acción y por tramo de retraso entre el clic y la conversión, 90 días.
// Aislada como las de la auditoría y los términos: `segments.conversion_lag_bucket` está SIN PROBAR contra la v26; si
// Google la rechaza, la curva queda «sin medir» (se supone plana y el diagnóstico lo dice), nada más se rompe.
import { num } from '@/lib/ads/rules';
import { diagq, type AdsQuery, type ApiRow } from '@/lib/ads/queries';
import { LAG_BUCKETS } from '@/lib/ads/diagnosis';

const assertYmd = (v: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`Fecha no válida para GAQL: ${v}`);
  return v;
};

export const DQ = {
  /** [no verificado en v26] Conversiones por acción y tramo de retraso. */
  conversionLag: (from: string, to: string): AdsQuery =>
    diagq(
      'diag_conversion_lag',
      `SELECT segments.conversion_action, segments.conversion_lag_bucket, metrics.conversions
       FROM campaign WHERE segments.date BETWEEN '${assertYmd(from)}' AND '${assertYmd(to)}' AND metrics.conversions > 0`,
      { from, to }
    )
};

/** Filas de la API → reparto por tramos de cada acción (los tramos desconocidos no cuentan). */
export function parseConversionLag(rows: ApiRow[]): Map<string, Record<string, number>> {
  const out = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const seg = (r.segments ?? {}) as Record<string, unknown>;
    const action = String(seg.conversionAction ?? '');
    const bucket = String(seg.conversionLagBucket ?? '');
    const v = num(((r.metrics ?? {}) as Record<string, unknown>).conversions) ?? 0;
    if (!action || !LAG_BUCKETS[bucket] || v <= 0) continue;
    const b = out.get(action) ?? {};
    b[bucket] = (b[bucket] ?? 0) + v;
    out.set(action, b);
  }
  return out;
}
