import { and, eq, inArray } from 'drizzle-orm';
import type { Detection } from '@/lib/ads/detect-types';
import { diagnose } from '@/lib/ads/execution/detection';
import { placementHost, type PlacementRow } from '@/lib/ads/plan-queries';
import { addDays, zonedDay } from '@/lib/ads/rules';
import { dayRange } from '@/lib/ads/format';

export function placementOps(row: PlacementRow, domains: string[], measurementOk: boolean, cplMax?: number) {
  if (row.kind !== 'app' && row.kind !== 'placement') return [];
  if (row.kind === 'placement') {
    if (!domains.length || !row.target || placementHost(row.target) !== row.target) return [];
    // Proteger también subdominios de la web de destino.
    if (domains.some(host => host === row.target || host.endsWith('.' + row.target) || row.target.endsWith('.' + host))) return [];
  } else if (!/^(Android [\w.]+|iOS \d+)$/.test(row.target)) return [];
  return diagnose({ kind: row.kind, days: 30, clicks: row.clicks, spend: row.spend, conversions: row.conversions,
    mature: true, ownSite: false, measurementOk, cplMax });
}

export async function detectPlacements(tenantId: string, accountId: string, now: Date, measurementOk: boolean, cplMax?: number): Promise<Detection[]> {
  if (!measurementOk || !cplMax || cplMax <= 0) return [];
  const { db } = await import('@/lib/db/drizzle');
  const { adsAccounts: a, adsCampaigns: c, adsLandingUrls: u, adsPlanData: p } = await import('@/lib/db/schema');
  const [snapshot] = await db.select({ tz: a.timeZone, currency: a.currency, data: p.data, synced: p.syncedAt, from: p.dataFrom, to: p.dataTo })
    .from(a).innerJoin(p, and(eq(a.id, p.accountId), eq(p.tenantId, tenantId), eq(p.kind, 'emplazamientos'), eq(p.ok, true)))
    .where(and(eq(a.tenantId, tenantId), eq(a.id, accountId), eq(a.platform, 'google'), eq(a.status, 'ENABLED'),
      eq(a.tracked, true), eq(a.isTest, false), eq(a.simulated, false)));
  if (!snapshot?.tz || !snapshot.currency || !Array.isArray(snapshot.data) || !snapshot.data.length || snapshot.synced > now) return [];
  const today = zonedDay(now, snapshot.tz);
  const day = zonedDay(snapshot.synced, snapshot.tz);
  if (day < addDays(today, -7) || snapshot.from !== addDays(day, -37) || snapshot.to !== addDays(day, -8)) return [];
  const active = await db.select({ native: c.nativeId, name: c.name }).from(c).where(and(eq(c.tenantId, tenantId),
    eq(c.accountId, accountId), eq(c.status, 'ENABLED'), inArray(c.channelType, ['DISPLAY', 'VIDEO'])));
  const campaigns = new Map(active.map(x => [x.native, x.name || x.native]));
  if (!campaigns.size) return [];
  const urls = await db.select({ url: u.url }).from(u).where(and(eq(u.tenantId, tenantId), eq(u.accountId, accountId)));
  const domains = [...new Set(urls.map(x => placementHost(x.url)).filter(Boolean))];
  const result: Detection[] = [];
  for (const r of snapshot.data) {
    if (!r || typeof r.target !== 'string' || !campaigns.has(r.campaign)) continue;
    const ops = placementOps(r, domains, measurementOk, cplMax);
    if (!ops.length) continue;
    result.push({ id: r.kind + ':' + r.campaign + ':' + r.target, ops, source: 'Emplazamientos', priority: 1,
      period: dayRange(snapshot.from, snapshot.to), campaignId: r.campaign,
      title: campaigns.get(r.campaign) + ' · Revisar ' + r.target,
      detail: r.clicks + ' clics y ' + r.spend.toFixed(2) + ' ' + snapshot.currency + ' sin conversiones. Comprueba en Google Ads si aún aparece y si aporta contactos antes de excluirlo.',
      href: '/dashboard/ads/cuentas/' + accountId + '/datos?vista=campanas&campana=' + r.campaign + '&desde=' + snapshot.from + '&hasta=' + snapshot.to,
      action: 'Ver campaña' });
  }
  return result;
}
