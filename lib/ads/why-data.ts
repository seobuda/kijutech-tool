import 'server-only';
// Módulo Google Ads · rediseño E9a (2 dic 2026): los datos del «¿por qué?» en un solo sitio. Antes vivían en la página
// (porque/page.tsx); el chat experto los necesita iguales (docs/ads/REDISENO-ADS.md §10.2, punto 3: «no tener dos verdades»).
import { datosView, type DatosPending, type DatosReady } from '@/lib/ads/datos-views';
import type { CampaignRow } from '@/lib/ads/datos';
import { IMMATURE_DAYS, periodQuery, type MaturePeriod, type PeriodQuery } from '@/lib/ads/periodo';
import { matureComparisonLabel, maturePeriodLabel } from '@/lib/ads/period-labels';
import { whyExplain, type WhyCampaign, type WhyMetric, type WhyTotals, type WhyView } from '@/lib/ads/why-rules';

/** Bloque 2 (3 dic): los 2 últimos días cerrados aún reciben conversiones (retraso de atribución): se dejan fuera de los
 *  DOS periodos para no confundir el retraso con una caída. Alias: la regla única vive en lib/ads/periodo.ts. */
export const WHY_IMMATURE_DAYS = IMMATURE_DAYS;

const WHY_PRESETS: readonly number[] = [7, 14, 30, 90];

export type WhyReady = {
  status: 'ready';
  maturity: MaturePeriod;
  cur: DatosReady;
  /** null si se pidió no comparar o si el periodo anterior no se pudo leer. */
  prev: DatosReady | null;
  days: number;
  periodLabel: string;
  /** Hay días sin datos o en curso en uno de los dos periodos: no se compara. */
  gap: boolean;
  view: WhyView | null;
  tooRecent: false;
};

/** Revisor (4 dic): el periodo pedido cae entero en los días que aún reciben conversiones (p. ej. «este mes» el día 2):
 *  no hay nada maduro que explicar. `cur` es solo el marco de la pantalla, sin cifras. */
export type WhyPending = {
  status: 'pending';
  maturity: MaturePeriod;
  cur: DatosPending;
  prev: null;
  days: 0;
  periodLabel: string;
  /** No es un hueco de cobertura: todavía no hay días maduros. */
  gap: false;
  view: null;
  tooRecent: true;
};

export type WhyData = WhyReady | WhyPending;

const totalsOf = (m: { cost: number; impressions: number; clicks: number; conversions: number; share: number | null } | null): WhyTotals | null =>
  m ? { cost: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, share: m.share } : null;

/**
 * `days`: los últimos N días (7, 14, 30 o 90; si no, 30). `range` (selector de fechas, 4 dic 2026) manda sobre `days`.
 * Se pasa a `datosView` lo pedido tal cual: el desplazamiento y el recorte a días maduros los hace solo `maturePeriod`.
 */
export async function whyData(tenantId: string, accountId: string, metric: WhyMetric, days: number, now: Date = new Date(), range?: PeriodQuery): Promise<WhyData | null> {
  const asked: PeriodQuery = periodQuery(range, WHY_PRESETS.includes(days) ? days : 30);
  const cur = await datosView(tenantId, accountId, { ...asked, vista: 'campanas' }, now);
  if (!cur) return null;
  const { maturity } = cur;
  if (cur.status === 'pending') {
    return { status: 'pending', maturity, cur, prev: null, days: 0, periodLabel: maturePeriodLabel(maturity), gap: false, view: null, tooRecent: true };
  }
  // El periodo anterior, por campaña: misma vista con las fechas fijas del anterior (ya maduras: no se vuelven a
  // desplazar) y sin comparación. Si se pidió no comparar, no se consulta.
  let prev: DatosReady | null = null;
  if (cur.period.compare) {
    try {
      const before = await datosView(tenantId, accountId, { desde: cur.period.prevFrom, hasta: cur.period.prevTo, comparar: '0', vista: 'campanas' }, now);
      prev = before?.status === 'ready' ? before : null;
    } catch (e) {
      console.error('[ads] ¿por qué?: periodo anterior', e);
    }
  }
  const a = totalsOf(cur.totals.m);
  const b = totalsOf(cur.prevTotals?.m ?? null);
  const gap = cur.totals.daysGap > 0 || (cur.prevTotals?.daysGap ?? 0) > 0;
  const periodLabel = [maturePeriodLabel(maturity), matureComparisonLabel(maturity)].filter(Boolean).join(', ');

  const camps: WhyCampaign[] = (() => {
    const before = new Map<string, CampaignRow>((prev?.byCampaign ?? []).map((c) => [c.nativeId, c]));
    const ids = new Set<string>([...(cur.byCampaign ?? []).map((c) => c.nativeId), ...before.keys()]);
    const after = new Map<string, CampaignRow>((cur.byCampaign ?? []).map((c) => [c.nativeId, c]));
    return [...ids].map((id) => ({ id, name: after.get(id)?.name ?? before.get(id)?.name ?? id, before: totalsOf(before.get(id)?.m ?? null), after: totalsOf(after.get(id)?.m ?? null) }));
  })();
  // Revisor (E4): la cuota es solo de Búsqueda y las impresiones, de todas las campañas. Si hay impresiones de otra red
  // (PMax, Display) en alguno de los dos periodos, «búsquedas posibles» saldría inflada: se explica con impresiones.
  const mixed = [...(cur.byCampaign ?? []), ...(prev?.byCampaign ?? [])].some((c) => c.channel !== 'SEARCH' && (c.m?.impressions ?? 0) > 0) || !prev;
  const noShare = (t: WhyTotals | null) => (t && mixed ? { ...t, share: null } : t);
  const a2 = noShare(a);
  const b2 = noShare(b);
  const view = cur.period.compare && a2 && b2 && !gap ? whyExplain(metric, b2, a2, prev ? camps : [], { currency: cur.currency, periodLabel }) : null;
  return { status: 'ready', maturity, cur, prev, days: cur.period.days, periodLabel, gap, view, tooRecent: false };
}
