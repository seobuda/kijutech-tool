import 'server-only';

// Google Ads · Datos → Por horas: lectura de la matriz día de la semana × hora (ADS-17-DATOS, 17 dic 2026). Función interna:
// la página ya comprobó el permiso (`requirePagePermission('view')`) y aquí se vuelve a comprobar que la cuenta es del tenant
// (getAccount). Solo lee `ads_hourly_campaign`, lo que ya guarda el latido: ninguna llamada a Google y nada se escribe. Todas
// las consultas van por tenant y cuenta; la campaña se busca dentro de esa cuenta (una de otra cuenta no filtra nada: null).
// Las conversiones son capturas intradía del latido (solo refresca el día local): las tardías no vuelven a estas filas.
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCampaigns, adsHourlyCampaign } from '@/lib/db/schema';
import { getAccount } from '@/lib/ads/store';
import { HOURLY_LAG_HOURS } from '@/lib/ads/findings';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { HOURLY_KEEP_DAYS, isYmd } from '@/lib/ads/datos';
import { buildHourMatrix, type HourMatrix } from '@/lib/ads/hour-matrix';

export type HourMatrixView = { matrix: HourMatrix; timeZone: string; campaignUnknown: boolean; firstHourlyDay: string | null };

const n = (v: unknown) => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
  return Number.isFinite(x) ? x : 0;
};

export async function hourMatrixView(tenantId: string, accountId: string, o: { from: string; to: string; campaign: string | null }, now: Date = new Date()): Promise<HourMatrixView | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const tz = acc.timeZone || 'Europe/Madrid';
  const today = zonedParts(now, tz).date;
  if (!isYmd(o.from) || !isYmd(o.to)) return null;
  // Nunca se lee más allá de lo que se guarda por horas, aunque el periodo sea más largo.
  const keepFrom = addDays(today, -HOURLY_KEEP_DAYS);
  const from = o.from > keepFrom ? o.from : keepFrom;
  const to = o.to < today ? o.to : today;
  const own = and(eq(adsHourlyCampaign.tenantId, tenantId), eq(adsHourlyCampaign.accountId, acc.id));

  let campaignId: string | null = null;
  let campaignUnknown = false;
  if (o.campaign) {
    const [c] = await db
      .select({ id: adsCampaigns.id })
      .from(adsCampaigns)
      .where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, acc.id), eq(adsCampaigns.nativeId, o.campaign)))
      .limit(1);
    if (c) campaignId = c.id;
    else campaignUnknown = true;
  }

  const inWindow = from <= to ? and(own, gte(adsHourlyCampaign.day, from), lte(adsHourlyCampaign.day, to)) : null;
  const [rows, coverage, [first]] = await Promise.all([
    inWindow
      ? db
          .select({
            day: sql<string>`${adsHourlyCampaign.day}::text`,
            hour: adsHourlyCampaign.hour,
            impressions: sql<string>`coalesce(sum(${adsHourlyCampaign.impressions}), 0)`,
            clicks: sql<string>`coalesce(sum(${adsHourlyCampaign.clicks}), 0)`,
            cost: sql<string>`coalesce(sum(${adsHourlyCampaign.cost}), 0)`,
            // Sin coalesce: conversions es anulable y una fila sin cifra no es 0. Se suman las conocidas y se cuentan las que
            // faltan; con alguna que falte, la matriz no enseña conversiones ni CPL de esa celda.
            conversions: sql<string | null>`sum(${adsHourlyCampaign.conversions})::text`,
            convMissing: sql<string>`(count(*) filter (where ${adsHourlyCampaign.conversions} is null))::text`
          })
          .from(adsHourlyCampaign)
          .where(and(inWindow, campaignId ? eq(adsHourlyCampaign.campaignId, campaignId) : undefined))
          .groupBy(adsHourlyCampaign.day, adsHourlyCampaign.hour)
      : Promise.resolve([]),
    // Cobertura por día, de toda la cuenta: qué horas vio la descarga, aunque la campaña elegida no tuviera filas.
    inWindow
      ? db
          .select({
            day: sql<string>`${adsHourlyCampaign.day}::text`,
            lastSeen: sql<string>`max(${adsHourlyCampaign.hour})`,
            // synced_at es «timestamp» sin zona guardado en UTC: se lee como segundos (igual que lib/ads/datos-views.ts).
            at: sql<string | null>`extract(epoch from max(${adsHourlyCampaign.syncedAt}) AT TIME ZONE 'UTC')::text`
          })
          .from(adsHourlyCampaign)
          .where(inWindow)
          .groupBy(adsHourlyCampaign.day)
      : Promise.resolve([]),
    db.select({ day: sql<string | null>`min(${adsHourlyCampaign.day})::text` }).from(adsHourlyCampaign).where(own)
  ]);

  const matrix = buildHourMatrix({
    from: o.from,
    to: o.to,
    today,
    firstHourlyDay: first?.day ?? null,
    keepDays: HOURLY_KEEP_DAYS,
    lagHours: HOURLY_LAG_HOURS,
    rows: rows.map((r) => ({
      day: r.day,
      hour: Number(r.hour),
      impressions: n(r.impressions),
      clicks: n(r.clicks),
      cost: n(r.cost),
      conversions: r.conversions === null || r.conversions === undefined ? null : n(r.conversions),
      convMissing: n(r.convMissing)
    })),
    coverage: coverage.map((c) => {
      const lastAt = c.at ? new Date(Number(c.at) * 1000) : null;
      const zp = lastAt ? zonedParts(lastAt, tz) : null;
      // Descargado ya al día siguiente: el día se da por visto entero.
      const lastSyncHour = zp ? (zp.date > c.day ? 24 + HOURLY_LAG_HOURS : zp.hour) : null;
      return { day: c.day, lastSeenHour: n(c.lastSeen), lastSyncHour };
    })
  });
  return { matrix, timeZone: tz, campaignUnknown, firstHourlyDay: first?.day ?? null };
}
