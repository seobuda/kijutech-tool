import type { PpcInventory } from '@/lib/ads/ppc-types';
import { runQuery, type AdsConnection } from '@/lib/ads/client';
import { execq } from '@/lib/ads/queries';
import { z } from 'zod';

type Day = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';
const DAYS: Day[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const fail = (): never => { throw new Error('Lectura de recursos no válida'); };
const Date10 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Hour = z.number().int().min(0).max(24);
const Target = z.object({ dayOfWeek: z.enum(DAYS as [Day, ...Day[]]), startHour: Hour, endHour: Hour, startMinute: z.string(), endMinute: z.string() });

const Row = z.object({
  campaign: z.object({ resourceName: z.string() }),
  campaignAsset: z.object({ resourceName: z.string(), fieldType: z.enum(['SITELINK', 'CALLOUT', 'PROMOTION', 'CALL']) }),
  asset: z.object({
    id: z.string().regex(/^[1-9]\d{0,18}$/), resourceName: z.string(), finalUrls: z.array(z.string()).optional(),
    sitelinkAsset: z.object({ linkText: z.string().optional(), endDate: Date10.optional() }).optional(),
    calloutAsset: z.object({ calloutText: z.string().optional(), endDate: Date10.optional() }).optional(),
    promotionAsset: z.object({ promotionTarget: z.string().optional(), endDate: Date10.optional() }).optional(),
    callAsset: z.object({
      countryCode: z.string().optional(), phoneNumber: z.string().optional(), callConversionAction: z.string().optional(),
      callConversionReportingState: z.string().optional(), adScheduleTargets: z.array(Target).optional(),
    }).optional(),
  }),
});

type Out = NonNullable<PpcInventory['assets']>[number];

export async function readAssets(conn: AdsConnection, customer: string, campaignId: string): Promise<NonNullable<PpcInventory['assets']>> {
  if (typeof customer !== 'string' || !/^(?!0{10}$)\d{10}$/.test(customer)) fail();
  if (typeof campaignId !== 'string' || !/^[1-9]\d{0,18}$/.test(campaignId)) fail();
  const sql = 'SELECT campaign.resource_name, campaign_asset.resource_name, campaign_asset.field_type, asset.id, asset.resource_name, asset.final_urls, '
    + 'asset.sitelink_asset.link_text, asset.sitelink_asset.end_date, asset.callout_asset.callout_text, asset.callout_asset.end_date, '
    + 'asset.promotion_asset.promotion_target, asset.promotion_asset.end_date, asset.call_asset.country_code, asset.call_asset.phone_number, '
    + 'asset.call_asset.call_conversion_action, asset.call_asset.call_conversion_reporting_state, asset.call_asset.ad_schedule_targets '
    + `FROM campaign_asset WHERE campaign.id = ${campaignId} AND campaign_asset.status = 'ENABLED' `
    + "AND campaign_asset.field_type IN ('SITELINK','CALLOUT','PROMOTION','CALL') LIMIT 501";
  const rows = await runQuery(conn, customer, execq('exec_snapshot_criteria', sql), { person: true });
  if (!Array.isArray(rows) || rows.length > 500) fail();
  const base = `customers/${customer}`, seen = new Set<string>(), out: Out[] = [];
  for (const raw of rows) {
    const p = Row.safeParse(raw);
    if (!p.success) return fail();
    const { campaign, campaignAsset: ca, asset: a } = p.data, type = ca.fieldType;
    if (campaign.resourceName !== `${base}/campaigns/${campaignId}` || a.resourceName !== `${base}/assets/${a.id}`) fail();
    if (ca.resourceName !== `${base}/campaignAssets/${campaignId}~${a.id}~${type}` || seen.has(ca.resourceName)) fail();
    seen.add(ca.resourceName);
    const url = a.finalUrls?.[0];
    if (type === 'SITELINK') out.push({ id: a.id, type, text: a.sitelinkAsset?.linkText ?? '', url, end: a.sitelinkAsset?.endDate });
    else if (type === 'CALLOUT') out.push({ id: a.id, type, text: a.calloutAsset?.calloutText ?? '', end: a.calloutAsset?.endDate });
    else if (type === 'PROMOTION') out.push({ id: a.id, type, text: a.promotionAsset?.promotionTarget ?? '', url, end: a.promotionAsset?.endDate });
    else {
      const c = a.callAsset ?? {}, targets = c.adScheduleTargets ?? [];
      const whole = targets.every(t => t.startMinute === 'ZERO' && t.endMinute === 'ZERO' && t.startHour < t.endHour);
      const slots = whole ? targets.map(t => ({ day: t.dayOfWeek, start: t.startHour, end: t.endHour }))
        .sort((x, y) => DAYS.indexOf(x.day) - DAYS.indexOf(y.day) || x.start - y.start) : undefined;
      out.push({ id: a.id, type, text: `Llamada ${a.id}`, phone: c.phoneNumber, country: c.countryCode,
        action: c.callConversionAction, reporting: c.callConversionReportingState, ...(slots ? { slots } : {}) });
    }
  }
  return out.sort((x, y) => (x.type < y.type ? -1 : x.type > y.type ? 1 : 0) || (x.id.length - y.id.length) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}
