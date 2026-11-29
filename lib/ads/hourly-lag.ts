// Módulo Google Ads · E9 (revisión de la tanda 3): medir el retraso del dato horario. Reglas puras (sin base de datos).
//
// `HOURLY_LAG_HOURS` (lib/ads/findings.ts) es un supuesto: la última hora «buena» del latido es la de la consulta menos 2.
// De él dependen la parada por horas y «la cuenta no tiene impresiones desde las HH:00». Para medirlo, cada latido guarda en
// el cursor de la fuente «latido» de la cuenta una muestra: la hora local de la consulta y la última hora de hoy con
// impresiones. La diferencia es el retraso visto (un techo: una hora sin impresiones de verdad también suma). Se guardan
// las de 7 días y Ajustes enseña la mediana y el máximo.

export type LagSample = { at: string; queryHour: number; lastHour: number };
export const LAG_KEEP_DAYS = 7;
/** Tope de muestras guardadas (latido cada ~20 min en horario de servicio: unas 45 al día). */
export const LAG_MAX_SAMPLES = 400;

/** Última hora de hoy con impresiones en las filas del latido; null si ninguna tiene (no se mide nada). */
export function lastHourWithImpressions(rows: { hour: number; impressions: number }[]): number | null {
  let last: number | null = null;
  for (const r of rows) if (r.impressions > 0 && r.hour >= 0 && r.hour <= 23 && (last === null || r.hour > last)) last = r.hour;
  return last;
}

/** Añade una muestra y quita las de más de 7 días (y las que pasan del tope). Sin impresiones hoy, no añade nada. */
export function pushLagSample(prev: unknown, sample: { now: Date; queryHour: number; lastHour: number | null }): LagSample[] {
  const list = (Array.isArray(prev) ? prev : []).filter(
    (s): s is LagSample => Boolean(s) && typeof (s as LagSample).at === 'string' && Number.isFinite((s as LagSample).queryHour) && Number.isFinite((s as LagSample).lastHour)
  );
  const cut = sample.now.getTime() - LAG_KEEP_DAYS * 86_400_000;
  const kept = list.filter((s) => Date.parse(s.at) >= cut);
  if (sample.lastHour !== null && sample.lastHour <= sample.queryHour) kept.push({ at: sample.now.toISOString(), queryHour: sample.queryHour, lastHour: sample.lastHour });
  return kept.slice(-LAG_MAX_SAMPLES);
}

export type LagSummary = { samples: number; median: number; max: number; p90: number; assumed: number; text: string };

/** Mediana, percentil 90 y máximo del retraso visto, frente al supuesto. null sin muestras. */
export function lagSummary(samples: LagSample[], assumed: number): LagSummary | null {
  const lags = samples.map((s) => s.queryHour - s.lastHour).filter((x) => x >= 0).sort((a, b) => a - b);
  if (!lags.length) return null;
  const at = (q: number) => lags[Math.min(lags.length - 1, Math.floor(q * lags.length))];
  const median = at(0.5);
  const p90 = at(0.9);
  const max = lags[lags.length - 1];
  const verdict = p90 > assumed ? `más que el margen que usan las reglas (${assumed} h): la parada por horas puede saltar por retraso del informe` : `dentro del margen que usan las reglas (${assumed} h)`;
  return { samples: lags.length, median, max, p90, assumed, text: `Retraso del dato horario (7 días, ${lags.length} lecturas): mediana ${median} h, 9 de cada 10 en ${p90} h o menos, máximo ${max} h; ${verdict}. Es un techo: una hora sin impresiones de verdad también cuenta como retraso.` };
}
