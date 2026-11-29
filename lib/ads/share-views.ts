import 'server-only';

// Módulo Google Ads · datos de la sección «Visibilidad» y de la tabla de campañas de la ficha de cuenta (lote 5A, 29 nov 2026;
// docs/ads/REVISION-FABLE-29NOV.md G1 y F3 de REVISION-FABLE-TANDA4.md). Función interna: quien la llama ya comprobó el
// permiso (la página, con `requirePagePermission('view')`). Sin llamadas a Google: lee la foto diaria de la cuota
// (`ads_campaign_share`) y los días guardados. Nada sensible: cifras de campañas de la propia cuenta.
import { addDays, zonedParts } from '@/lib/ads/rules';
import { coverageRows, getAccount, getSyncState, latestShareSnapshots, shareDays } from '@/lib/ads/store';
import * as ps from '@/lib/ads/plan-store';
import { latestGoal } from '@/lib/ads/findings-store';
import { isBrandCampaign } from '@/lib/ads/plan';
import { bestShare, combineShares, formatShare, shareReading, shareSentence, snapshotWindow, weeklyShares, type ShareReading, type ShareWindow } from '@/lib/ads/share';

export type CampaignRowView = {
  nativeId: string;
  name: string;
  status: string | null;
  channel: string | null;
  budgetDaily: number | null;
  cost7: number;
  conv7: number;
  cost30: number;
  conv30: number;
  /** «Sale en»: la cuota de 30 días en palabras (solo Búsqueda). */
  shareText: string | null;
};

export type VisibilityCampaign = {
  nativeId: string;
  name: string;
  brand: boolean;
  reading: ShareReading;
  share30: { is: string; budgetLost: string; rankLost: string; top: string; absTop: string | null; exact: string | null; clickShare: string | null; source: 'google' | 'dias'; from: string; to: string } | null;
  share7: { is: string; budgetLost: string; rankLost: string } | null;
  /** Cuota de cada una de las 8 semanas (0-100, null sin cifra), de la más antigua a la más reciente. */
  weeks: (number | null)[];
};

export type VisibilityView = {
  accountId: string;
  currency: string | null;
  simulated: boolean;
  today: string;
  /** Días cerrados de las ventanas y si están completos (cero frente a sin dato). */
  window7: { from: string; to: string; missing: number };
  window30: { from: string; to: string; missing: number };
  /** Última foto de Google y si falló la última vez (la cuota se calcula entonces de los días). */
  snapshotDay: string | null;
  snapshotError: string | null;
  cplMax: number | null;
  account: { sentence: string; is: number | null; budgetLost: number | null; rankLost: number | null; campaigns: number } | null;
  campaigns: VisibilityCampaign[];
  table: CampaignRowView[];
};

const r2 = (v: number) => Math.round(v * 100) / 100;

export async function visibilityView(tenantId: string, accountId: string, now: Date = new Date()): Promise<VisibilityView | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const today = zonedParts(now, acc.timeZone || 'Europe/Madrid').date;
  const yesterday = addDays(today, -1);
  const from30 = addDays(today, -30);
  const from7 = addDays(today, -7);
  const from56 = addDays(today, -56);
  const [camps, snap7, days, cov, metricas, review, qNow, qBefore] = await Promise.all([
    ps.campaignsOf(tenantId, accountId),
    latestShareSnapshots(tenantId, accountId, 7),
    shareDays(tenantId, accountId, from56, yesterday),
    coverageRows(accountId, from30, yesterday),
    getSyncState(tenantId, accountId, 'metricas'),
    ps.currentReview(tenantId, accountId),
    ps.qualityByCampaignOn(accountId, today),
    ps.qualityByCampaignOn(accountId, addDays(today, -30))
  ]);
  const complete = new Set(cov.filter((c) => c.complete).map((c) => c.day));
  const missing = (from: string) => {
    let n = 0;
    for (let d = from; d <= yesterday; d = addDays(d, 1)) if (!complete.has(d)) n++;
    return n;
  };
  const goal = acc.clientId ? await latestGoal(tenantId, acc.clientId) : null;
  const reviewCpl = ((review?.summary ?? null) as { cplMax?: { value?: number | null } } | null)?.cplMax?.value ?? null;
  const cplMax = reviewCpl ?? (goal?.cplMax && Number(goal.cplMax) > 0 ? Number(goal.cplMax) : null);
  const shareCursor = ((metricas?.cursor ?? {}) as { share?: { day?: string; ok?: boolean; error?: string | null } }).share;

  const byCamp = new Map<string, typeof days>();
  for (const d of days) (byCamp.get(d.campaignNativeId) ?? byCamp.set(d.campaignNativeId, []).get(d.campaignNativeId)!).push(d);
  const sum = (rows: typeof days, from: string, f: (d: (typeof days)[number]) => number) => rows.filter((d) => d.day >= from && d.day <= yesterday).reduce((s, d) => s + f(d), 0);

  const live = camps.filter((c) => c.status !== 'REMOVED');
  const table: CampaignRowView[] = live
    .map((c) => {
      const rows = byCamp.get(c.nativeId) ?? [];
      const w = c.channelType === 'SEARCH' ? bestShare(c.share30, rows, from30, yesterday) : null;
      return {
        nativeId: c.nativeId,
        name: c.name ?? c.nativeId,
        status: c.status,
        channel: c.channelType,
        budgetDaily: c.budgetAmount,
        cost7: r2(sum(rows, from7, (d) => d.cost)),
        conv7: r2(sum(rows, from7, (d) => d.conversions)),
        cost30: r2(sum(rows, from30, (d) => d.cost)),
        conv30: r2(sum(rows, from30, (d) => d.conversions)),
        shareText: c.channelType === 'SEARCH' ? (w ? formatShare(w.is) : 'sin cifra') : null
      };
    })
    .sort((a, b) => (a.status === 'ENABLED' ? 0 : 1) - (b.status === 'ENABLED' ? 0 : 1) || b.cost30 - a.cost30);

  const search = live.filter((c) => c.channelType === 'SEARCH' && c.status === 'ENABLED');
  const windows: ShareWindow[] = [];
  const campaigns: VisibilityCampaign[] = search.map((c) => {
    const rows = byCamp.get(c.nativeId) ?? [];
    const w30 = bestShare(c.share30, rows, from30, yesterday);
    if (w30) windows.push(w30);
    const s7 = snap7.get(c.nativeId);
    const w7 = bestShare(s7 ?? null, rows, from7, yesterday);
    const weeks = weeklyShares(rows, today);
    const reading = shareReading({
      name: c.name ?? c.nativeId,
      window: w30,
      weeks,
      month: { cost: sum(rows, from30, (d) => d.cost), clicks: sum(rows, from30, (d) => d.clicks), conversions: sum(rows, from30, (d) => d.conversions) },
      hasTarget: c.targetCpa !== null || ['TARGET_CPA', 'TARGET_ROAS'].includes(c.biddingStrategyType ?? '') ? true : c.targetsUnknown ? null : false,
      maximize: /MAXIMIZE_CONVERSION/.test(c.biddingStrategyType ?? ''),
      cplMax,
      budgetDaily: c.budgetAmount,
      currency: acc.currency,
      qualityNow: qNow.get(c.nativeId) ?? null,
      qualityBefore: qBefore.get(c.nativeId) ?? null
    });
    const full = c.share30 && w30?.source === 'google' ? snapshotWindow(c.share30) : w30;
    return {
      nativeId: c.nativeId,
      name: c.name ?? c.nativeId,
      brand: isBrandCampaign(c.name, []),
      reading,
      share30: full ? { is: formatShare(full.is), budgetLost: formatShare(full.budgetLost), rankLost: formatShare(full.rankLost), top: formatShare(full.top), absTop: full.absTop !== undefined ? formatShare(full.absTop) : null, exact: full.exact !== undefined ? formatShare(full.exact) : null, clickShare: full.clickShare !== undefined ? formatShare(full.clickShare) : null, source: full.source, from: full.from, to: full.to } : null,
      share7: w7 ? { is: formatShare(w7.is), budgetLost: formatShare(w7.budgetLost), rankLost: formatShare(w7.rankLost) } : null,
      weeks: weeks.map((x) => (x.is === null ? null : Math.round(x.is * 100)))
    };
  });
  // Primero lo que pide una acción, luego por tamaño (impresiones de 30 días).
  campaigns.sort((a, b) => (a.reading.action ? 0 : 1) - (b.reading.action ? 0 : 1) || a.name.localeCompare(b.name, 'es'));
  const all = combineShares(windows);
  const accountShare = all && all.is !== null ? { sentence: shareSentence({ is: all.is, budgetLost: all.budgetLost, rankLost: all.rankLost, top: null, impressions: all.impressions, eligible: all.eligible, source: 'dias', from: from30, to: yesterday }, 'cuenta'), is: all.is, budgetLost: all.budgetLost, rankLost: all.rankLost, campaigns: all.campaigns } : null;
  return {
    accountId,
    currency: acc.currency,
    simulated: acc.simulated,
    today,
    window7: { from: from7, to: yesterday, missing: missing(from7) },
    window30: { from: from30, to: yesterday, missing: missing(from30) },
    snapshotDay: [...search].map((c) => c.share30?.snapshotDay ?? null).filter((x): x is string => Boolean(x)).sort().pop() ?? null,
    snapshotError: shareCursor && shareCursor.ok === false ? (shareCursor.error ?? 'sin detalle') : null,
    cplMax,
    account: accountShare,
    campaigns,
    table
  };
}
