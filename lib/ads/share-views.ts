import 'server-only';

// Módulo Google Ads · datos de la sección «Visibilidad» y de la tabla de campañas de la ficha de cuenta (lote 5A, 29 nov 2026;
// docs/ads/REVISION-FABLE-29NOV.md G1 y F3 de REVISION-FABLE-TANDA4.md). Función interna: quien la llama ya comprobó el
// permiso (la página, con `requirePagePermission('view')`). Sin llamadas a Google: lee la foto diaria de la cuota
// (`ads_campaign_share`) y los días guardados. Nada sensible: cifras de campañas de la propia cuenta.
import { and, eq, gte, inArray, lte, or } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCampaignShare, adsCampaigns, adsDailyCampaign } from '@/lib/db/schema';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { maturePeriod } from '@/lib/ads/periodo';
import { coverageRows, getAccount, getSyncState, latestShareSnapshots, listAccounts, shareDays } from '@/lib/ads/store';
import * as ps from '@/lib/ads/plan-store';
import { latestGoal } from '@/lib/ads/findings-store';
import { isBrandCampaign } from '@/lib/ads/plan';
import { fichaFor } from '@/lib/ads/audit';
import { bestShare, combineShares, formatShare, isBrandName, ownChangesOf, shareReading, shareSentence, snapshotWindow, weeklyShares, type ChangeRow, type ShareDayRow, type ShareReading, type ShareSnapshot, type ShareWindow } from '@/lib/ads/share';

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
  /** Días maduros de las ventanas (sin los 2 últimos cerrados) y cuántos faltan (cero frente a sin dato). */
  window7: { from: string; to: string; missing: number };
  window30: { from: string; to: string; missing: number };
  /** Última foto de Google usada (rango maduro exacto) y si falló la última vez (la cuota se calcula entonces de los días). */
  snapshotDay: string | null;
  snapshotError: string | null;
  cplMax: number | null;
  /** `campaigns`: campañas de Búsqueda activas con cifra; `searchTotal`: todas las de Búsqueda activas (tanda 6, Fable §1). */
  account: { sentence: string; is: number | null; budgetLost: number | null; rankLost: number | null; campaigns: number; searchTotal: number } | null;
  /** Tanda 6.2: si el historial de cambios se pudo leer (si no, los cambios propios «no se saben»). */
  changesKnown: boolean;
  campaigns: VisibilityCampaign[];
  table: CampaignRowView[];
};

const r2 = (v: number) => Math.round(v * 100) / 100;

type MatureRange = { from: string; to: string };

/** Ventana móvil madura. Una ventana de 7 o 30 días siempre es válida: si no lo fuera, se falla, nunca se usa otra regla. */
function matureRange(days: 7 | 30, today: string): MatureRange {
  const { effective } = maturePeriod({ p: String(days) }, today, days);
  if (!effective) throw new Error(`[ads] cuota · sin periodo maduro de ${days} días para ${today}`);
  return { from: effective.from, to: effective.to };
}

export async function visibilityView(tenantId: string, accountId: string, now: Date = new Date()): Promise<VisibilityView | null> {
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const today = zonedParts(now, acc.timeZone || 'Europe/Madrid').date;
  const range30 = matureRange(30, today);
  const range7 = matureRange(7, today);
  const matureTo = range30.to;
  const from30 = range30.from;
  const from7 = range7.from;
  // 8 semanas consecutivas de 7 días que terminan en el último día maduro.
  const from56 = addDays(matureTo, -55);
  // Observación operativa: los cambios propios se miran hasta hoy, no hasta el último día maduro.
  const from14 = addDays(today, -14);
  const [camps, snap30, snap7, days, cov, metricas, review, qNow, qBefore, changeRows, ficha] = await Promise.all([
    ps.campaignsOf(tenantId, accountId),
    latestShareSnapshots(tenantId, accountId, 30, range30),
    latestShareSnapshots(tenantId, accountId, 7, range7),
    shareDays(tenantId, accountId, from56, matureTo),
    coverageRows(accountId, from30, matureTo),
    getSyncState(tenantId, accountId, 'metricas'),
    ps.currentReview(tenantId, accountId),
    ps.qualityByCampaignOn(accountId, today),
    ps.qualityByCampaignOn(accountId, addDays(today, -30)),
    // Tanda 6.2: cambios propios de las 2 últimas semanas (antes de culpar a la competencia o al mercado). Si el historial
    // no se puede leer, «no se sabe» (null), nunca «no hubo cambios».
    ps.changesSince(accountId, new Date(`${addDays(from14, -1)}T00:00:00Z`)).catch((e) => {
      console.error('[ads] visibilidad · historial de cambios:', e instanceof Error ? e.message : e);
      return null;
    }),
    // Tanda 6.2: la marca de la ficha para reconocer las campañas de marca (además del nombre).
    fichaFor(tenantId, acc, now).catch((e) => {
      console.error('[ads] visibilidad · ficha (marca):', e instanceof Error ? e.message : e);
      return null;
    })
  ]);
  const tz = acc.timeZone || 'Europe/Madrid';
  const changes: ChangeRow[] | null = changeRows ? changeRows.map((c) => ({ day: zonedParts(c.changeAt, tz).date, actorClass: c.actorClass, userEmail: c.userEmail, resourceType: c.resourceType, campaignNativeId: c.campaignNativeId, changedFields: c.changedFields })) : null;
  const brands = ficha?.brands ?? [];
  const complete = new Set(cov.filter((c) => c.complete).map((c) => c.day));
  const missing = (from: string) => {
    let n = 0;
    for (let d = from; d <= matureTo; d = addDays(d, 1)) if (!complete.has(d)) n++;
    return n;
  };
  const goal = acc.clientId ? await latestGoal(tenantId, acc.clientId) : null;
  const reviewCpl = ((review?.summary ?? null) as { cplMax?: { value?: number | null } } | null)?.cplMax?.value ?? null;
  const cplMax = reviewCpl ?? (goal?.cplMax && Number(goal.cplMax) > 0 ? Number(goal.cplMax) : null);
  const shareCursor = ((metricas?.cursor ?? {}) as { share?: { day?: string; ok?: boolean; error?: string | null } }).share;

  const byCamp = new Map<string, typeof days>();
  for (const d of days) (byCamp.get(d.campaignNativeId) ?? byCamp.set(d.campaignNativeId, []).get(d.campaignNativeId)!).push(d);
  const sum = (rows: typeof days, from: string, f: (d: (typeof days)[number]) => number) => rows.filter((d) => d.day >= from && d.day <= matureTo).reduce((s, d) => s + f(d), 0);

  const live = camps.filter((c) => c.status !== 'REMOVED');
  const table: CampaignRowView[] = live
    .map((c) => {
      const rows = byCamp.get(c.nativeId) ?? [];
      const w = c.channelType === 'SEARCH' ? bestShare(snap30.get(c.nativeId) ?? null, rows, from30, matureTo) : null;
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
  const usedSnapshotDays: string[] = [];
  const campaigns: VisibilityCampaign[] = search.map((c) => {
    const rows = byCamp.get(c.nativeId) ?? [];
    const s30 = snap30.get(c.nativeId) ?? null;
    const w30 = bestShare(s30, rows, from30, matureTo);
    if (w30) windows.push(w30);
    if (s30 && w30?.source === 'google') usedSnapshotDays.push(s30.snapshotDay);
    const s7 = snap7.get(c.nativeId);
    const w7 = bestShare(s7 ?? null, rows, from7, matureTo);
    const weeks = weeklyShares(rows, addDays(matureTo, 1));
    const brand = isBrandName(c.name, brands, isBrandCampaign);
    const reading = shareReading({
      name: c.name ?? c.nativeId,
      window: w30,
      weeks,
      days: rows,
      brand,
      changes: changes ? ownChangesOf(changes, c.nativeId, from14) : null,
      month: { cost: sum(rows, from30, (d) => d.cost), clicks: sum(rows, from30, (d) => d.clicks), conversions: sum(rows, from30, (d) => d.conversions) },
      hasTarget: c.targetCpa !== null || ['TARGET_CPA', 'TARGET_ROAS'].includes(c.biddingStrategyType ?? '') ? true : c.targetsUnknown ? null : false,
      maximize: /MAXIMIZE_CONVERSION/.test(c.biddingStrategyType ?? ''),
      cplMax,
      budgetDaily: c.budgetAmount,
      currency: acc.currency,
      qualityNow: qNow.get(c.nativeId) ?? null,
      qualityBefore: qBefore.get(c.nativeId) ?? null
    });
    const full = s30 && w30?.source === 'google' ? snapshotWindow(s30) : w30;
    return {
      nativeId: c.nativeId,
      name: c.name ?? c.nativeId,
      brand,
      reading,
      share30: full ? { is: formatShare(full.is), budgetLost: formatShare(full.budgetLost), rankLost: formatShare(full.rankLost), top: formatShare(full.top), absTop: full.absTop !== undefined ? formatShare(full.absTop) : null, exact: full.exact !== undefined ? formatShare(full.exact) : null, clickShare: full.clickShare !== undefined ? formatShare(full.clickShare) : null, source: full.source, from: full.from, to: full.to } : null,
      share7: w7 ? { is: formatShare(w7.is), budgetLost: formatShare(w7.budgetLost), rankLost: formatShare(w7.rankLost) } : null,
      weeks: weeks.map((x) => (x.is === null ? null : Math.round(x.is * 100)))
    };
  });
  // Tanda 6 (Fable R2): primero la marca en apuros, luego lo que se queda sin presupuesto (también «menos del 10 %», que
  // antes iba la última y sin acción), luego el resto con acción; dentro de cada grupo, por nombre.
  campaigns.sort((a, b) => a.reading.priority - b.reading.priority || a.name.localeCompare(b.name, 'es'));
  const all = combineShares(windows);
  // Fable (tanda 5 §1): las campañas sin cifra (p. ej. «menos del 10 %» de los días) no entran en la de la cuenta: se dice.
  const partial = all && all.campaigns < search.length ? ` (con ${all.campaigns} de ${search.length} campañas de Búsqueda: las demás no tienen cifra)` : '';
  const accountShare = all && all.is !== null ? { sentence: shareSentence({ is: all.is, budgetLost: all.budgetLost, rankLost: all.rankLost, top: null, impressions: all.impressions, eligible: all.eligible, source: 'dias', from: from30, to: matureTo }, 'cuenta').replace(/\.$/, `${partial}.`), is: all.is, budgetLost: all.budgetLost, rankLost: all.rankLost, campaigns: all.campaigns, searchTotal: search.length } : null;
  return {
    accountId,
    currency: acc.currency,
    simulated: acc.simulated,
    today,
    window7: { from: from7, to: matureTo, missing: missing(from7) },
    window30: { from: from30, to: matureTo, missing: missing(from30) },
    snapshotDay: usedSnapshotDays.sort().pop() ?? null,
    snapshotError: shareCursor && shareCursor.ok === false ? (shareCursor.error ?? 'sin detalle') : null,
    cplMax,
    account: accountShare,
    changesKnown: changes !== null,
    campaigns,
    table
  };
}

// --- Cartera · columna «Sale en» (tanda 6.2) -------------------------------------------------------------------------------

/** La cuota de 30 días de una cuenta para la Cartera: sus campañas de Búsqueda activas, ponderadas por elegibles. */
export type PortfolioShare = {
  /** Fracción (null = sin cifra). */
  is: number | null;
  /** «62 %», «menos del 10 %», «sin cifra» o «sin Búsqueda». */
  text: string;
  budgetLost: number | null;
  rankLost: number | null;
  /** Campañas de Búsqueda activas con cifra y en total. */
  withFigure: number;
  search: number;
  /** Explicación para el desplegable. */
  note: string;
};

const dec = (v: string | null) => (v === null || v === undefined ? null : Number(v));

/**
 * «Sale en» de cada cuenta de la Cartera (tanda 6.2). Tres consultas para todas las cuentas a la vez (campañas de Búsqueda
 * activas, fotos de Google de los 30 días maduros exactos de cada cuenta y sus días), sin llamadas a Google. Función interna:
 * la página ya comprobó el permiso. Cuentas sin Búsqueda: «sin Búsqueda» (Google solo da la cuota ahí), nunca un cero.
 */
export async function portfolioShares(tenantId: string, accountIds: string[], now: Date = new Date()): Promise<Record<string, PortfolioShare>> {
  if (!accountIds.length) return {};
  const ids = new Set(accountIds);
  const accs = (await listAccounts(tenantId)).filter((a) => ids.has(a.id));
  if (!accs.length) return {};
  const todayOf = new Map(accs.map((a) => [a.id, zonedParts(now, a.timeZone || 'Europe/Madrid').date]));
  const minToday = [...todayOf.values()].sort()[0];
  // Cada cuenta tiene su rango maduro según su zona horaria; los días se leen una vez, del menor inicio al mayor fin.
  const rangeOf = new Map<string, MatureRange>(accs.map((a) => [a.id, matureRange(30, todayOf.get(a.id)!)]));
  const ranges = [...rangeOf.values()];
  const minFrom = ranges.map((r) => r.from).sort()[0];
  const maxTo = ranges.map((r) => r.to).sort()[ranges.length - 1];
  const exactRanges = or(...[...rangeOf].map(([id, r]) => and(eq(adsCampaignShare.accountId, id), eq(adsCampaignShare.windowFrom, r.from), eq(adsCampaignShare.windowTo, r.to))));
  const accIds = accs.map((a) => a.id);
  const [camps, snaps, days] = await Promise.all([
    db
      .select({ accountId: adsCampaigns.accountId, nativeId: adsCampaigns.nativeId })
      .from(adsCampaigns)
      .where(and(eq(adsCampaigns.tenantId, tenantId), inArray(adsCampaigns.accountId, accIds), eq(adsCampaigns.channelType, 'SEARCH'), eq(adsCampaigns.status, 'ENABLED'))),
    db
      .select()
      .from(adsCampaignShare)
      .where(and(eq(adsCampaignShare.tenantId, tenantId), inArray(adsCampaignShare.accountId, accIds), eq(adsCampaignShare.windowDays, 30), gte(adsCampaignShare.snapshotDay, addDays(minToday, -7)), exactRanges)),
    db
      .select({ accountId: adsDailyCampaign.accountId, nativeId: adsCampaigns.nativeId, day: adsDailyCampaign.day, impressions: adsDailyCampaign.impressions, ext: adsDailyCampaign.ext })
      .from(adsDailyCampaign)
      .innerJoin(adsCampaigns, eq(adsCampaigns.id, adsDailyCampaign.campaignId))
      .where(and(eq(adsDailyCampaign.tenantId, tenantId), inArray(adsDailyCampaign.accountId, accIds), gte(adsDailyCampaign.day, minFrom), lte(adsDailyCampaign.day, maxTo), eq(adsCampaigns.channelType, 'SEARCH'), eq(adsCampaigns.status, 'ENABLED')))
  ]);
  const key = (a: string, c: string) => `${a}|${c}`;
  const latest = new Map<string, ShareSnapshot>();
  for (const r of snaps) {
    // Solo fotos del rango exacto antes de elegir la última: una más nueva de otro rango no tapa a la buena.
    const range = rangeOf.get(r.accountId);
    if (!range || r.windowFrom !== range.from || r.windowTo !== range.to) continue;
    const k = key(r.accountId, r.campaignNativeId);
    const prev = latest.get(k);
    if (prev && prev.snapshotDay >= r.snapshotDay) continue;
    latest.set(k, { campaignNativeId: r.campaignNativeId, snapshotDay: r.snapshotDay, windowDays: r.windowDays, from: r.windowFrom, to: r.windowTo, impressions: r.impressions, clicks: r.clicks, is: dec(r.impressionShare), budgetLost: dec(r.budgetLost), rankLost: dec(r.rankLost), top: dec(r.topShare), absTop: dec(r.absTopShare), exact: dec(r.exactMatchShare), clickShare: dec(r.clickShare) });
  }
  const f = (e: unknown, k: string) => {
    const v = (e as Record<string, unknown> | null)?.[k];
    const x = typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN;
    return Number.isFinite(x) ? x : null;
  };
  const rowsOf = new Map<string, ShareDayRow[]>();
  for (const d of days) {
    const k = key(d.accountId, d.nativeId);
    (rowsOf.get(k) ?? rowsOf.set(k, []).get(k)!).push({ day: d.day, impressions: Number(d.impressions ?? 0), is: f(d.ext, 'searchImpressionShare'), budgetLost: f(d.ext, 'searchBudgetLostImpressionShare'), rankLost: f(d.ext, 'searchRankLostImpressionShare'), top: f(d.ext, 'searchTopImpressionShare') });
  }
  const out: Record<string, PortfolioShare> = {};
  for (const a of accs) {
    const { from: from30, to: matureTo } = rangeOf.get(a.id)!;
    const mine = camps.filter((c) => c.accountId === a.id);
    if (!mine.length) {
      out[a.id] = { is: null, text: 'sin Búsqueda', budgetLost: null, rankLost: null, withFigure: 0, search: 0, note: 'No tiene campañas de Búsqueda activas: Google solo da la cuota de impresiones en Búsqueda.' };
      continue;
    }
    const windows = mine.map((c) => bestShare(latest.get(key(a.id, c.nativeId)) ?? null, rowsOf.get(key(a.id, c.nativeId)) ?? [], from30, matureTo)).filter((w): w is ShareWindow => w !== null);
    const all = combineShares(windows);
    if (!all || all.is === null) {
      out[a.id] = { is: null, text: 'sin cifra', budgetLost: null, rankLost: null, withFigure: 0, search: mine.length, note: 'Ninguna campaña de Búsqueda tiene cuota de 30 días utilizable (poco volumen o «menos del 10 %» casi todos los días).' };
      continue;
    }
    const part = all.campaigns < mine.length ? ` Con ${all.campaigns} de ${mine.length} campañas de Búsqueda: las demás no tienen cifra.` : '';
    const sentence = shareSentence({ is: all.is, budgetLost: all.budgetLost, rankLost: all.rankLost, top: null, impressions: all.impressions, eligible: all.eligible, source: 'dias', from: from30, to: matureTo }, 'cuenta');
    out[a.id] = { is: all.is, text: formatShare(all.is), budgetLost: all.budgetLost, rankLost: all.rankLost, withFigure: all.campaigns, search: mine.length, note: `Últimos 30 días maduros, sin los 2 últimos días cerrados. ${sentence}${part}` };
  }
  return out;
}
