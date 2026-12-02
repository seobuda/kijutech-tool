import 'server-only';
// Google Ads · bloque 3 (3 dic 2026; docs/ads/REDISENO-ADS.md §10.4): el «¿por qué?» por dispositivo y red y por palabra
// clave. Mismos dos periodos que el de campañas (why-data.ts, sin los 2 días inmaduros) y la misma regla de «qué sumó y qué
// restó» (whyMovers). Solo con datos de los DOS periodos enteros: el detalle existe desde su primera descarga, y si el
// periodo anterior empieza antes, se dice desde cuándo hay datos en vez de comparar a medias.
import { and, eq, gte, lte, min, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsDailyKeyword, adsDailySegment, adsDetailEntity } from '@/lib/db/schema';
import { whyMovers, type WhyCampaign, type WhyMetric, type WhyMover, type WhyTotals } from '@/lib/ads/why-rules';

export type WhyDim = { available: true; helped: WhyMover[]; hurt: WhyMover[] } | { available: false; since: string | null };
type Range = { from: string; to: string };

export const DEVICE_LABEL: Record<string, string> = { MOBILE: 'Móvil', DESKTOP: 'Ordenador', TABLET: 'Tableta', CONNECTED_TV: 'Televisión', OTHER: 'Otros' };
export const NETWORK_LABEL: Record<string, string> = { SEARCH: 'Búsqueda de Google', SEARCH_PARTNERS: 'Socios de búsqueda', CONTENT: 'Display', YOUTUBE_SEARCH: 'YouTube', YOUTUBE_WATCH: 'YouTube', YOUTUBE: 'YouTube', MIXED: 'Varias redes (PMax)' };
export const segmentLabel = (device: string, network: string) => `${DEVICE_LABEL[device] ?? device} · ${NETWORK_LABEL[network] ?? network}`;

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const totals = (r: { cost: unknown; impressions: unknown; clicks: unknown; conversions: unknown }): WhyTotals => ({ cost: n(r.cost), impressions: n(r.impressions), clicks: n(r.clicks), conversions: n(r.conversions), share: null });
const cplOf = (rows: { cost: unknown; conversions: unknown }[]) => {
  const c = rows.reduce((s, r) => s + n(r.cost), 0);
  const v = rows.reduce((s, r) => s + n(r.conversions), 0);
  return v > 0 ? c / v : null;
};

async function segmentRows(tenantId: string, accountId: string, r: Range) {
  return db
    .select({ device: adsDailySegment.device, network: adsDailySegment.network, impressions: sql<string>`coalesce(sum(${adsDailySegment.impressions}), 0)`, clicks: sql<string>`coalesce(sum(${adsDailySegment.clicks}), 0)`, cost: sql<string>`coalesce(sum(${adsDailySegment.cost}), 0)`, conversions: sql<string>`coalesce(sum(${adsDailySegment.conversions}), 0)` })
    .from(adsDailySegment)
    .where(and(eq(adsDailySegment.tenantId, tenantId), eq(adsDailySegment.accountId, accountId), gte(adsDailySegment.day, r.from), lte(adsDailySegment.day, r.to)))
    .groupBy(adsDailySegment.device, adsDailySegment.network);
}

async function keywordRows(tenantId: string, accountId: string, r: Range) {
  return db
    .select({ g: adsDailyKeyword.adGroupNativeId, e: adsDailyKeyword.criterionId, impressions: sql<string>`coalesce(sum(${adsDailyKeyword.impressions}), 0)`, clicks: sql<string>`coalesce(sum(${adsDailyKeyword.clicks}), 0)`, cost: sql<string>`coalesce(sum(${adsDailyKeyword.cost}), 0)`, conversions: sql<string>`coalesce(sum(${adsDailyKeyword.conversions}), 0)` })
    .from(adsDailyKeyword)
    .where(and(eq(adsDailyKeyword.tenantId, tenantId), eq(adsDailyKeyword.accountId, accountId), gte(adsDailyKeyword.day, r.from), lte(adsDailyKeyword.day, r.to)))
    .groupBy(adsDailyKeyword.adGroupNativeId, adsDailyKeyword.criterionId);
}

/** Por dispositivo y red y por palabra clave. `tenantId` acota todas las lecturas (la cuenta ya viene validada). */
export async function whyDimensions(tenantId: string, accountId: string, metric: WhyMetric, cur: Range, prev: Range, currency: string | null): Promise<{ segment: WhyDim; keyword: WhyDim }> {
  const [segFirst] = await db.select({ d: min(adsDailySegment.day) }).from(adsDailySegment).where(and(eq(adsDailySegment.tenantId, tenantId), eq(adsDailySegment.accountId, accountId)));
  const [kwFirst] = await db.select({ d: min(adsDailyKeyword.day) }).from(adsDailyKeyword).where(and(eq(adsDailyKeyword.tenantId, tenantId), eq(adsDailyKeyword.accountId, accountId)));
  const covers = (first: string | null | undefined) => Boolean(first && first <= prev.from);

  let segment: WhyDim = { available: false, since: segFirst?.d ?? null };
  if (covers(segFirst?.d)) {
    const [a, b] = await Promise.all([segmentRows(tenantId, accountId, cur), segmentRows(tenantId, accountId, prev)]);
    const key = (r: { device: string; network: string }) => `${r.device}|${r.network}`;
    const after = new Map(a.map((r) => [key(r), r]));
    const before = new Map(b.map((r) => [key(r), r]));
    const items: WhyCampaign[] = [...new Set([...after.keys(), ...before.keys()])].map((k) => {
      const [device, network] = k.split('|');
      return { id: k, name: segmentLabel(device, network), before: before.has(k) ? totals(before.get(k)!) : null, after: after.has(k) ? totals(after.get(k)!) : null };
    });
    segment = { available: true, ...whyMovers(metric, items, { cplBefore: cplOf(b), currency }) };
  }

  let keyword: WhyDim = { available: false, since: kwFirst?.d ?? null };
  if (covers(kwFirst?.d)) {
    const [a, b] = await Promise.all([keywordRows(tenantId, accountId, cur), keywordRows(tenantId, accountId, prev)]);
    const names = new Map((await db.select({ g: adsDetailEntity.adGroupNativeId, e: adsDetailEntity.entityId, name: adsDetailEntity.name }).from(adsDetailEntity).where(and(eq(adsDetailEntity.tenantId, tenantId), eq(adsDetailEntity.accountId, accountId), eq(adsDetailEntity.level, 'palabra')))).map((x) => [`${x.g}|${x.e}`, x.name]));
    const key = (r: { g: string; e: string }) => `${r.g}|${r.e}`;
    const after = new Map(a.map((r) => [key(r), r]));
    const before = new Map(b.map((r) => [key(r), r]));
    const items: WhyCampaign[] = [...new Set([...after.keys(), ...before.keys()])].map((k) => ({ id: k, name: names.get(k) ?? `Palabra ${k.split('|')[1]}`, before: before.has(k) ? totals(before.get(k)!) : null, after: after.has(k) ? totals(after.get(k)!) : null }));
    keyword = { available: true, ...whyMovers(metric, items, { cplBefore: cplOf(b), currency }) };
  }
  return { segment, keyword };
}
