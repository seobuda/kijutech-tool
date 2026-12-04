import 'server-only';
// Módulo Google Ads · rediseño E9a (2 dic 2026): los datos del «¿por qué?» en un solo sitio. Antes vivían en la página
// (porque/page.tsx); el chat experto los necesita iguales (docs/ads/REDISENO-ADS.md §10.2, punto 3: «no tener dos verdades»).
import { datosView, type DatosView } from '@/lib/ads/datos-views';
import { getAccount } from '@/lib/ads/store';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { day as fmtDay } from '@/lib/ads/format';
import { parsePeriod, type CampaignRow } from '@/lib/ads/datos';
import type { PeriodQuery } from '@/lib/ads/periodo';
import { whyExplain, type WhyCampaign, type WhyMetric, type WhyTotals, type WhyView } from '@/lib/ads/why-rules';

/** Bloque 2 (3 dic): los 2 últimos días cerrados aún reciben conversiones (retraso de atribución): se dejan fuera de los
 *  DOS periodos para no confundir el retraso con una caída. */
export const WHY_IMMATURE_DAYS = 2;

export type WhyData = {
  cur: DatosView;
  prev: DatosView | null;
  days: number;
  periodLabel: string;
  /** Hay días sin datos o en curso en uno de los dos periodos: no se compara. */
  gap: boolean;
  view: WhyView | null;
  /** Revisor (4 dic): el periodo pedido cae entero en los días que aún reciben conversiones (p. ej. «este mes» el día 2):
   *  no hay nada maduro que explicar. `cur` es solo el marco de la pantalla; no se enseña como si fuera el periodo. */
  tooRecent?: boolean;
};

const totalsOf = (m: { cost: number; impressions: number; clicks: number; conversions: number; share: number | null } | null): WhyTotals | null =>
  m ? { cost: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, share: m.share } : null;

/**
 * `days`: los últimos N días (la ventana se corre 2 días atrás para dejar fuera los que aún reciben conversiones).
 * `range` (selector de fechas, 4 dic 2026): un mes natural o fechas a mano. Se respetan las fechas pedidas y solo se
 * recorta el final si pisa esos 2 últimos días; un «últimos N días» del selector equivale a `days`.
 */
export async function whyData(tenantId: string, accountId: string, metric: WhyMetric, days: number, now: Date = new Date(), range?: PeriodQuery): Promise<WhyData | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const today = zonedParts(now, acc.timeZone || 'Europe/Madrid').date;
  const limit = addDays(today, -1 - WHY_IMMATURE_DAYS);
  const asked = range ? parsePeriod(range, today) : null;
  if (asked?.preset) days = asked.preset;
  const fixed = asked && !asked.preset ? asked : null;
  const to = fixed ? (fixed.to > limit ? limit : fixed.to) : limit;
  const from = fixed ? (fixed.from > to ? to : fixed.from) : addDays(to, -(days - 1));
  if (fixed) days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
  const trimmed = Boolean(fixed && fixed.to > limit);
  const tooRecent = Boolean(fixed && fixed.from > limit);
  const cur = await datosView(tenantId, accountId, { desde: from, hasta: to, vista: 'campanas' }, now);
  if (!cur) return null;
  // El periodo anterior, por campaña: misma vista con las fechas del anterior y sin comparación.
  let prev: DatosView | null = null;
  try {
    prev = await datosView(tenantId, accountId, { desde: cur.period.prevFrom, hasta: cur.period.prevTo, comparar: '0', vista: 'campanas' }, now);
  } catch (e) {
    console.error('[ads] ¿por qué?: periodo anterior', e);
  }
  const a = totalsOf(cur.totals.m);
  const b = totalsOf(cur.prevTotals?.m ?? null);
  const gap = cur.totals.daysGap > 0 || (cur.prevTotals?.daysGap ?? 0) > 0;
  const periodLabel = tooRecent
    ? `el periodo elegido (solo tiene días de los ${WHY_IMMATURE_DAYS} últimos, que aún reciben conversiones: todavía no se puede explicar)`
    : fixed
    ? `${days === 1 ? `el ${fmtDay(from)}` : `del ${fmtDay(from)} al ${fmtDay(to)}`} frente a ${days === 1 ? 'el día anterior' : `los ${days} días anteriores`}${trimmed ? ` (sin los ${WHY_IMMATURE_DAYS} últimos días, que aún reciben conversiones)` : ''}`
    : `los ${days} días hasta el ${fmtDay(to)} frente a los ${days} anteriores (sin los ${WHY_IMMATURE_DAYS} últimos, que aún reciben conversiones)`;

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
  if (tooRecent) return { cur, prev: null, days, periodLabel, gap: true, view: null, tooRecent: true };
  const view = a2 && b2 && !gap ? whyExplain(metric, b2, a2, prev ? camps : [], { currency: cur.currency, periodLabel }) : null;
  return { cur, prev, days, periodLabel, gap, view };
}
