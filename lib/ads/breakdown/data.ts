import 'server-only';

// Google Ads · Datos: lecturas del desglose por dispositivo y del contexto de llamadas y formularios (ADS-17-DATOS18).
// Funciones internas: la página ya comprobó el permiso («view») y aquí se vuelve a comprobar que la cuenta es del tenant
// (getAccount). Solo leen lo guardado, siempre por tenant y cuenta: ninguna llamada a Google y nada se escribe. La campaña
// se busca dentro de la cuenta (una de otra cuenta no filtra nada: se dice «campaña desconocida»). A la página solo vuelven
// cifras agregadas y nombres de acciones, sin identificadores internos, nombres de recurso ni datos personales.
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCampaigns, adsConversionActions, adsDailyCampaign, adsDailyConversion, adsDailySegment } from '@/lib/db/schema';
import { getAccount, getSyncState } from '@/lib/ads/store';
import { isYmd } from '@/lib/ads/datos';
import { deviceCoverage, type DeviceCoverage, type DeviceFact } from '@/lib/ads/breakdown/device';
import { classifyAction, type ConvKind } from '@/lib/ads/breakdown/hour-action';

const n = (v: unknown) => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
  return Number.isFinite(x) ? x : 0;
};

type Scope = { from: string; to: string; campaign: string | null };

async function campaignOf(tenantId: string, accountId: string, nativeId: string | null): Promise<{ id: string | null; unknown: boolean }> {
  if (!nativeId) return { id: null, unknown: false };
  const [c] = await db
    .select({ id: adsCampaigns.id })
    .from(adsCampaigns)
    .where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, accountId), eq(adsCampaigns.nativeId, nativeId)))
    .limit(1);
  return c ? { id: c.id, unknown: false } : { id: null, unknown: true };
}

export type DeviceBreakdownData = { facts: DeviceFact[]; coverage: DeviceCoverage; campaignUnknown: boolean };

/** Dispositivo × red del periodo (sumas en SQL) y la cobertura frente a la descarga diaria de los mismos días. */
export async function deviceBreakdownData(tenantId: string, accountId: string, o: Scope): Promise<DeviceBreakdownData | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc || !isYmd(o.from) || !isYmd(o.to) || o.from > o.to) return null;
  const camp = await campaignOf(tenantId, acc.id, o.campaign);
  // Campaña pedida que no es de esta cuenta: nada (no se enseña la cuenta entera como si fuera la campaña).
  if (camp.unknown) return { facts: [], coverage: deviceCoverage({ from: o.from, to: o.to, since: null, lastOk: null, segmentByDay: [], dailyByDay: [] }), campaignUnknown: true };
  const seg = and(
    eq(adsDailySegment.tenantId, tenantId),
    eq(adsDailySegment.accountId, acc.id),
    gte(adsDailySegment.day, o.from),
    lte(adsDailySegment.day, o.to),
    o.campaign ? eq(adsDailySegment.campaignNativeId, o.campaign) : undefined
  );
  const daily = and(eq(adsDailyCampaign.tenantId, tenantId), eq(adsDailyCampaign.accountId, acc.id), gte(adsDailyCampaign.day, o.from), lte(adsDailyCampaign.day, o.to), camp.id ? eq(adsDailyCampaign.campaignId, camp.id) : undefined);
  const [facts, segDays, dailyDays, state] = await Promise.all([
    db
      .select({
        device: adsDailySegment.device,
        network: adsDailySegment.network,
        impressions: sql<string>`coalesce(sum(${adsDailySegment.impressions}), 0)`,
        clicks: sql<string>`coalesce(sum(${adsDailySegment.clicks}), 0)`,
        cost: sql<string>`coalesce(sum(${adsDailySegment.cost}), 0)`,
        conversions: sql<string>`coalesce(sum(${adsDailySegment.conversions}), 0)`
      })
      .from(adsDailySegment)
      .where(seg)
      .groupBy(adsDailySegment.device, adsDailySegment.network),
    db
      .select({ day: sql<string>`${adsDailySegment.day}::text`, cost: sql<string>`coalesce(sum(${adsDailySegment.cost}), 0)` })
      .from(adsDailySegment)
      .where(seg)
      .groupBy(adsDailySegment.day),
    db
      .select({ day: sql<string>`${adsDailyCampaign.day}::text`, cost: sql<string>`coalesce(sum(${adsDailyCampaign.cost}), 0)` })
      .from(adsDailyCampaign)
      .where(daily)
      .groupBy(adsDailyCampaign.day),
    getSyncState(tenantId, acc.id, 'metricas')
  ]);
  const cursor = (state?.cursor ?? {}) as { detail?: { segmentSince?: string | null; lastOk?: { segmento?: string }; errors?: Record<string, string> } };
  return {
    facts: facts.map((f) => ({ device: f.device, network: f.network, impressions: n(f.impressions), clicks: n(f.clicks), cost: n(f.cost), conversions: n(f.conversions) })),
    coverage: deviceCoverage({
      from: o.from,
      to: o.to,
      since: cursor.detail?.segmentSince ?? null,
      lastOk: cursor.detail?.lastOk?.segmento ?? null,
      segmentByDay: segDays.map((r) => ({ day: r.day, cost: n(r.cost) })),
      dailyByDay: dailyDays.map((r) => ({ day: r.day, cost: n(r.cost) })),
      // El error de la descarga se queda en el servidor (puede llevar detalles técnicos): solo se dice que lo hubo.
      error: cursor.detail?.errors?.segmento ? 'error' : null
    }),
    campaignUnknown: false
  };
}

export type HourActionContext = {
  /** Acciones de la cuenta con su tipo (por tipo y categoría de Google; si no, por el nombre). Solo nombre y tipo. */
  actions: { name: string; kind: ConvKind }[];
  /** Conversiones guardadas del periodo por tipo (`ads_daily_conversion`), para contrastar el CSV. null: no hay. */
  stored: { conversions: Record<ConvKind, number>; all: Record<ConvKind, number>; days: number } | null;
  campaignName: string | null;
  campaignUnknown: boolean;
};

/** Contexto para leer el CSV de llamadas y formularios: cómo se clasifica cada acción y qué hay guardado del periodo. */
export async function hourActionContext(tenantId: string, accountId: string, o: Scope): Promise<HourActionContext | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc || !isYmd(o.from) || !isYmd(o.to) || o.from > o.to) return null;
  let campaignId: string | null = null;
  let campaignName: string | null = null;
  let campaignUnknown = false;
  if (o.campaign) {
    const [c] = await db
      .select({ id: adsCampaigns.id, name: adsCampaigns.name })
      .from(adsCampaigns)
      .where(and(eq(adsCampaigns.tenantId, tenantId), eq(adsCampaigns.accountId, acc.id), eq(adsCampaigns.nativeId, o.campaign)))
      .limit(1);
    if (c) {
      campaignId = c.id;
      campaignName = c.name;
    } else campaignUnknown = true;
  }
  const [defs, sums] = await Promise.all([
    db
      .select({ resourceName: adsConversionActions.resourceName, name: adsConversionActions.name, type: adsConversionActions.type, category: adsConversionActions.category })
      .from(adsConversionActions)
      .where(and(eq(adsConversionActions.tenantId, tenantId), eq(adsConversionActions.accountId, acc.id))),
    campaignUnknown
      ? Promise.resolve([])
      : db
          .select({
            action: adsDailyConversion.conversionAction,
            conversions: sql<string>`coalesce(sum(${adsDailyConversion.conversions}), 0)`,
            all: sql<string>`coalesce(sum(${adsDailyConversion.allConversions}), 0)`,
            days: sql<string>`count(distinct ${adsDailyConversion.day})`
          })
          .from(adsDailyConversion)
          .where(
            and(
              eq(adsDailyConversion.tenantId, tenantId),
              eq(adsDailyConversion.accountId, acc.id),
              gte(adsDailyConversion.day, o.from),
              lte(adsDailyConversion.day, o.to),
              campaignId ? eq(adsDailyConversion.campaignId, campaignId) : undefined
            )
          )
          .groupBy(adsDailyConversion.conversionAction)
  ]);
  const kindByResource = new Map(defs.map((d) => [d.resourceName, classifyAction(d)]));
  const zero = (): Record<ConvKind, number> => ({ llamada: 0, formulario: 0, otra: 0 });
  const conv = zero();
  const all = zero();
  let days = 0;
  for (const s of sums) {
    const k = kindByResource.get(s.action) ?? 'otra';
    conv[k] += n(s.conversions);
    all[k] += n(s.all);
    days = Math.max(days, n(s.days));
  }
  const seen = new Set<string>();
  const actions = defs
    .filter((d) => d.name && !seen.has(d.name) && seen.add(d.name))
    .map((d) => ({ name: d.name!.slice(0, 200), kind: classifyAction(d) }));
  return { actions, stored: sums.length ? { conversions: conv, all, days } : null, campaignName, campaignUnknown };
}
