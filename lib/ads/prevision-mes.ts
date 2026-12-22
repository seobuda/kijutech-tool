import 'server-only';
// Google Ads v2 · D3: UNA previsión por cuenta y mes. PROVISIONAL hasta que Enric elija (§11.6): se usa la recalculada con
// los datos anteriores al día 1 del mes (con su estacionalidad), no la guardada en su día. Mes, Informe y quien necesite
// «lo que Brain esperaba» llaman aquí: para cambiar de criterio basta con cambiar esta función.
import { forecastFor } from '@/lib/ads/revision';
import type { Prevision } from '@/lib/ads/mes-v2';

export function previsionDelMes(d: Parameters<typeof forecastFor>[0], mes: string): Prevision {
  const f = forecastFor(d, mes, { asOf: d.today < mes ? d.today : mes });
  const temporada = Number(f.inputs.season ?? 1);
  return { mes, ok: f.ok, bajo: f.p10, probable: f.p50, alto: f.p90, gasto: f.spendPlanned, motivo: f.ok ? null : f.note, temporada: Number.isFinite(temporada) ? temporada : 1 };
}
