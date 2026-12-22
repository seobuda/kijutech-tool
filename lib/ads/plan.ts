import 'server-only';
import { refreshPilotSignals } from '@/lib/ads/pilot-early-store';

// Módulo Google Ads · planificación y aprendizaje (paso 10 y paso final; diseño «Paso planificacion»). SOLO LECTURA de
// Google Ads: todo sale como propuesta para aplicarla a mano; las únicas escrituras aprobadas (paquete C) las construye
// otra rama.
//
//  1. Datos: grupos de consultas aisladas (plan-queries.ts), cada uno con su error, cuando le toca por edad (1 o 7 días).
//     El nivel de calidad y las simulaciones se guardan además día a día (Google solo da lo de hoy). Fuentes del núcleo:
//     Analytics y Search Console (registerMetricSource), velocidad (speedSource) y el texto de las páginas (safeFetcher).
//  2. Revisión de planificación por cuenta, con la cadencia del nivel del cliente (A 7 días, B 14, C 30): las reglas puras
//     de plan-rules.ts, el semáforo de escalado y los escenarios. Vive en el guion de revisión de cuenta, nunca como aviso.
//  3. Aprendizaje: las propuestas R2/R3 aplicadas (de aquí, de la auditoría y de términos) se evalúan al cerrar su ventana
//     contra su predicción, con el mejor control disponible (APR-02); experimentos dentro de una cuenta (APR-03);
//     referencia del sector solo en celdas con 3 o más cuentas (APR-04/05).
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCampaigns, clientAssets } from '@/lib/db/schema';
import { AdsApiError, runQuery, type AdsConnection } from '@/lib/ads/client';
import { connectionFor } from '@/lib/ads/settings';
import { thresholdsOf } from '@/lib/ads/findings';
import { fichaFor } from '@/lib/ads/audit';
import { addDays, zonedParts } from '@/lib/ads/rules';
import { maturePeriod } from '@/lib/ads/periodo';
import { SIM_FICHAS, simPlanContext } from '@/lib/ads/sim';
import { SIM_PLAN_PROFILE, SIM_SECTOR_PEERS, simGa4, simGsc, simLandingText, simSpeed } from '@/lib/ads/sim-plan';
import * as store from '@/lib/ads/store';
import * as fs from '@/lib/ads/findings-store';
import * as ps from '@/lib/ads/plan-store';
import { termRules } from '@/lib/ads/term-store';
import { normTerm } from '@/lib/ads/term-rules';
import { isByHand } from '@/lib/ads/term-labels';
import { provisionalGoal, REVIEW_DAYS, REVIEW_DAYS_NO_LEVEL } from '@/lib/ads/finding-rules';
import { PQ, parsePlacements, parseAds, parseAssetCoverage, parseAssetPerf, parseAudiences, parseBidCaps, parseGeo, parseKeywordPerf, parseLandingPerf, parsePlanGeoNames, parseQuality, parseSegments, parseSimulations, pickSimulations, type AdRow, type AssetPerfRow, type QualityRow, type SimulationRow } from '@/lib/ads/plan-queries';
import { runPlan, type CampaignIn, type PlanInput, type PlanItemDraft, type PlanSummary } from '@/lib/ads/plan-rules';
import { HOUR_RULES } from '@/lib/ads/hour-opportunities';
import { SIM_GA4_PROPERTY, fetchFunnel, reportRunnerOf, simGa4ReportRunner } from '@/lib/ads/funnel';
import { evaluateOutcome, sectorCells, splitHalves, learningMemory, type AccountAgg, type Expect } from '@/lib/ads/plan-stats';
import { tuningSimilarities, type TuningPair } from '@/lib/ads/plan-ai';
import { metricSources, speedSource, clientDirectives, clientAdsLimits } from '@/lib/core/capabilities';
import { safeFetcher } from '@/lib/core/crawler';
import { extractMain, extractPage } from '@/lib/core/crawl-extract';
import { reportError } from '@/lib/core/errors';
import type { AdsAccount } from '@/lib/db/schema';



const DEFAULT_TZ = 'Europe/Madrid';
const r2 = (v: number) => Math.round(v * 100) / 100;

export class AdsPlanError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'AdsPlanError';
  }
}

// --- 1. Datos ------------------------------------------------------------------------------------------------------------

/** Grupos y cada cuántos días se refrescan. Los de Google Ads gastan cupo; los externos no. */
export const PLAN_DATA_KINDS = {
  simulaciones: { days: 1, ads: true },
  calidad: { days: 1, ads: true },
  palabras: { days: 7, ads: true },
  anuncios: { days: 7, ads: true },
  recursos_rendimiento: { days: 7, ads: true },
  recursos_cobertura: { days: 7, ads: true },
  audiencias: { days: 7, ads: true },
  segmentos: { days: 7, ads: true },
  zonas: { days: 7, ads: true },
  paginas: { days: 7, ads: true },
  emplazamientos: { days: 7, ads: true },
  topes: { days: 7, ads: true },
  ga4: { days: 7, ads: false },
  gsc: { days: 7, ads: false },
  velocidad: { days: 7, ads: false },
  textos_landing: { days: 7, ads: false },
  sintonia: { days: 7, ads: false },
  // ADS-17-GA4: embudo por página de destino (GA4 runReport), LAN-07.
  embudo: { days: 7, ads: false }
} as const;
export type PlanDataKind = keyof typeof PLAN_DATA_KINDS;

/** ¿Toca refrescar? Un fallo se reintenta al día siguiente aunque el grupo sea semanal. */
export function planDataDue(kind: PlanDataKind, last: { ok: boolean; syncedAt: Date } | null, now: Date): boolean {
  if (!last) return true;
  const age = (now.getTime() - last.syncedAt.getTime()) / 86_400_000;
  return age >= (last.ok ? PLAN_DATA_KINDS[kind].days : 1) - 0.05;
}

type Run = (q: Parameters<typeof runQuery>[2]) => Promise<Record<string, unknown>[]>;
const ADS_FETCHERS: Partial<Record<PlanDataKind, (run: Run, p: { from30: string; from90: string; to: string }) => Promise<unknown>>> = {
  simulaciones: async (run) => pickSimulations(parseSimulations(await run(PQ.simulations()))),
  calidad: async (run, p) => parseQuality(await run(PQ.quality(p.from30, p.to))),
  palabras: async (run, p) => parseKeywordPerf(await run(PQ.keywords(p.from90, p.to))),
  anuncios: async (run) => parseAds(await run(PQ.ads())),
  recursos_rendimiento: async (run, p) => parseAssetPerf(await run(PQ.assetPerf(p.from30, p.to))),
  recursos_cobertura: async (run) => parseAssetCoverage(await run(PQ.assetsCampaign()), await run(PQ.assetsCustomer())),
  audiencias: async (run) => parseAudiences(await run(PQ.audiences())),
  segmentos: async (run, p) => parseSegments(await run(PQ.segments(p.from90, p.to))),
  zonas: async (run, p) => {
    const rows = parseGeo(await run(PQ.geo(p.from90, p.to)));
    const ids = [...new Set(rows.map((r) => r.cityId).filter((x): x is string => Boolean(x)))];
    return { rows, names: ids.length ? parsePlanGeoNames(await run(PQ.geoNames(ids))) : [] };
  },
  paginas: async (run, p) => parseLandingPerf(await run(PQ.landing(p.from90, p.to))),
  topes: async (run) => parseBidCaps(await run(PQ.bidCaps())),
  emplazamientos: async (run, p) => parsePlacements(await run(PQ.placements(p.from30, p.to)))
};

/** Pide los grupos de Google Ads que tocan. Un error solo marca su grupo; el cupo agotado para lo que queda. */
export async function refreshPlanData(tenantId: string, acc: AdsAccount, conn: AdsConnection, ctx: { now?: Date; signal?: AbortSignal; all?: boolean } = {}): Promise<{ fetched: string[]; failed: string[]; skipped: string | null }> {
  const now = ctx.now ?? new Date();
  const today = zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
  // R2: días completos sin los 2 últimos (aún reciben conversiones), con la regla única de periodo.ts.
  const mature30 = maturePeriod({ p: '30' }, today).effective;
  const mature90 = maturePeriod({ p: '90' }, today).effective;
  if (!mature30 || !mature90) throw new AdsPlanError('No se pudo calcular el periodo maduro de la planificación.');
  const p = { from30: mature30.from, from90: mature90.from, to: mature90.to };
  const last = new Map((await ps.planDataRows(tenantId, acc.id)).map((r) => [r.kind, r]));
  // Lote 3A: «Rehacer» (todo de nuevo) es aplazable: clase de cupo «fondo»; lo que toca por cadencia, «diaria».
  const run: Run = (q) => runQuery(conn, acc.customerId, q, { now, signal: ctx.signal, ...(ctx.all ? { cls: 'fondo' as const } : {}) });
  const fetched: string[] = [];
  const failed: string[] = [];
  for (const [kind, fn] of Object.entries(ADS_FETCHERS) as [PlanDataKind, NonNullable<(typeof ADS_FETCHERS)[PlanDataKind]>][]) {
    const l = last.get(kind);
    if (!ctx.all && !planDataDue(kind, l ? { ok: l.ok, syncedAt: l.syncedAt } : null, now)) continue;
    try {
      let range = p;
      if (kind === 'emplazamientos') {
        if (acc.simulated || acc.isTest || !acc.tracked || acc.platform !== 'google' || acc.status !== 'ENABLED' || acc.tenantId !== tenantId) continue;
        const c = adsCampaigns;
        const [eligible] = await db.select({ id: c.id }).from(c).where(and(eq(c.tenantId, tenantId),
          eq(c.accountId, acc.id), eq(c.status, 'ENABLED'), inArray(c.channelType, ['DISPLAY', 'VIDEO']))).limit(1);
        if (!eligible) continue;
        // Margen de siete días completos para las conversiones tardías.
        range = { ...p, from30: addDays(today, -37), to: addDays(today, -8) };
      }
      const data = await fn(run, range);
      const short = kind === 'calidad' || kind === 'recursos_rendimiento' || kind === 'emplazamientos';
      const long = kind === 'palabras' || kind === 'segmentos' || kind === 'zonas' || kind === 'paginas';
      // Las fotografías (simulaciones, anuncios, cobertura, audiencias, topes) no tienen ventana: se guardan sin rango.
      const from = short ? range.from30 : long ? range.from90 : null;
      await ps.savePlanData(tenantId, acc.id, kind, { ok: true, ...(from ? { from, to: range.to } : {}), data }, now);
      fetched.push(kind);
      // Guardados secundarios (archivo diario, etiquetas) con su propio control (2 dic 2026): si fallan, el dato principal
      // ya guardado sigue valiendo para las reglas. Antes un fallo aquí marcaba el grupo entero como «sin datos».
      try {
        if (kind === 'calidad') await saveQuality(tenantId, acc.id, today, data as QualityRow[]);
        if (kind === 'simulaciones') await ps.saveSimulationDaily(pickSimulations(data as SimulationRow[]).map((s) => ({ tenantId, accountId: acc.id, campaignNativeId: s.campaignNativeId, day: today, simType: s.type.slice(0, 20), startDate: s.startDate, endDate: s.endDate, points: s.points })));
        if (kind === 'recursos_rendimiento') await trackLowLabels(tenantId, acc.id, data as AssetPerfRow[], now);
      } catch (e) {
        reportError({ source: 'ads', area: 'planificacion archivo', tenantId, message: `Google Ads: no se pudo guardar el archivo diario de «${kind}» (el dato del día sí se guardó)`, error: e, severity: 'error' });
      }
    } catch (e) {
      if (e instanceof AdsApiError && (e.code === 'cupo_dia' || e.code === 'cupo_propio')) return { fetched, failed, skipped: e.message };
      if (!(e instanceof AdsApiError)) reportError({ source: 'ads', area: 'planificacion', tenantId, message: `Google Ads: error interno al pedir «${kind}» de planificación`, error: e, severity: 'error' });
      await ps.savePlanData(tenantId, acc.id, kind, { ok: false, error: e instanceof AdsApiError ? e.message : 'Error interno (detalle en el registro de errores).' }, now);
      failed.push(kind);
    }
  }
  return { fetched, failed, skipped: null };
}

async function saveQuality(tenantId: string, accountId: string, day: string, rows: QualityRow[]): Promise<void> {
  await ps.saveQualityDaily(
    rows.map((r) => ({ tenantId, accountId, day, campaignNativeId: r.campaignNativeId.slice(0, 24), adGroupNativeId: r.adGroupNativeId.slice(0, 24), criterionId: r.criterionId.slice(0, 24), keywordText: r.text.slice(0, 300), matchType: r.match?.slice(0, 12) ?? null, qualityScore: r.qs, creative: r.creative?.slice(0, 24) ?? null, postClick: r.postClick?.slice(0, 24) ?? null, predictedCtr: r.predictedCtr?.slice(0, 24) ?? null, impressions30d: Math.round(r.impressions), cost30d: r.cost.toFixed(2) }))
  );
  await ps.purgeQuality(accountId, addDays(day, -400));
}

/** ANU-02: desde cuándo lleva cada recurso la etiqueta «bajo» (Google solo da la etiqueta de hoy). */
async function trackLowLabels(tenantId: string, accountId: string, rows: AssetPerfRow[], now: Date): Promise<void> {
  const pa = await ps.getPlanAccount(tenantId, accountId);
  const prev = ((pa?.state ?? {}) as { lowSince?: Record<string, string> }).lowSince ?? {};
  const next: Record<string, string> = {};
  for (const r of rows.filter((x) => x.label === 'LOW')) {
    const k = `${r.adGroupNativeId}~${r.assetId}`;
    next[k] = prev[k] ?? now.toISOString();
  }
  await ps.patchPlanAccount(tenantId, accountId, { state: { ...(pa?.state ?? {}), lowSince: next } });
}

// --- 1b. Fuentes externas (núcleo) ---------------------------------------------------------------------------------------

async function assetValue(tenantId: string, clientId: string, kind: string): Promise<string | null> {
  const rows = await db.select({ value: clientAssets.value, primary: clientAssets.isPrimary }).from(clientAssets).where(and(eq(clientAssets.tenantId, tenantId), eq(clientAssets.clientId, clientId), eq(clientAssets.kind, kind)));
  return (rows.find((r) => r.primary) ?? rows[0])?.value ?? null;
}

/** URL con más gasto (7 días) de la cuenta: las que se rastrean y se miden. */
async function topLandingUrls(accountId: string, limit: number): Promise<{ url: string; cost7d: number }[]> {
  return (await fs.landingToCheck(accountId, limit)).map((l) => ({ url: l.url, cost7d: Number(l.cost7d ?? 0) })).sort((a, b) => b.cost7d - a.cost7d);
}

async function fetchLandingText(url: string): Promise<{ title: string | null; h1: string | null; text: string; hasTel: boolean; formFields: number | null; mentionsReviews: boolean } | null> {
  try {
    const r = await safeFetcher(url);
    if (r.status < 200 || r.status >= 300 || !r.body) return null;
    const page = extractPage(r.body, url);
    const main = extractMain(r.body);
    const inputs = (r.body.match(/<(input|textarea|select)\b(?![^>]*type=["']?(hidden|submit|button)["']?)/gi) ?? []).length;
    return { title: page.title, h1: page.h1[0] ?? null, text: `${page.title ?? ''}. ${page.h1.join('. ')}. ${main.text}`.slice(0, 4000), hasTel: /href=["']tel:/i.test(r.body), formFields: /<form\b/i.test(r.body) ? inputs : null, mentionsReviews: /(opiniones|rese[ñn]as|valoraciones|testimonios)/i.test(main.text) };
  } catch {
    return null;
  }
}

/** Analytics, Search Console, velocidad, texto de las páginas y sintonía (semanales; simulados en modo simulado). */
export async function refreshExternal(tenantId: string, acc: AdsAccount, now: Date, capUsd: number, all = false): Promise<string[]> {
  const today = zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
  // R2: misma regla madura que refreshPlanData; las tres ventanas terminan el mismo día.
  const mature30 = maturePeriod({ p: '30' }, today).effective;
  const mature90 = maturePeriod({ p: '90' }, today).effective;
  if (!mature30 || !mature90) throw new AdsPlanError('No se pudo calcular el periodo maduro de la planificación.');
  // «p» solo admite 7/14/30/90: los 28 días de Analytics se piden como fechas propias con el mismo último día maduro.
  const mature28 = maturePeriod({ desde: addDays(mature30.to, -27), hasta: mature30.to }, today).effective;
  if (!mature28) throw new AdsPlanError('No se pudo calcular el periodo maduro de Analytics.');
  // Ventana real de cada fuente, también en simulación. Velocidad y textos son fotografías: se guardan sin rango.
  const windows: Partial<Record<PlanDataKind, { from: string; to: string }>> = { ga4: mature28, gsc: mature90, embudo: mature90, sintonia: mature30 };
  const last = new Map((await ps.planDataRows(tenantId, acc.id)).map((r) => [r.kind, r]));
  const due = (k: PlanDataKind) => all || planDataDue(k, last.get(k) ? { ok: last.get(k)!.ok, syncedAt: last.get(k)!.syncedAt } : null, now);
  const done: string[] = [];
  const sim = acc.simulated ? simPlanContext(acc.customerId, now) : null;
  const save = async (k: PlanDataKind, fn: () => Promise<{ ok: true; data: unknown } | { ok: false; error: string }>) => {
    if (!due(k)) return;
    try {
      const r = await fn();
      const w = windows[k];
      await ps.savePlanData(tenantId, acc.id, k, r.ok ? { ok: true, ...(w ? { from: w.from, to: w.to } : {}), data: r.data } : { ok: false, error: r.error }, now);
    } catch (e) {
      reportError({ source: 'ads', area: 'planificacion', tenantId, message: `Google Ads: error interno en la fuente «${k}» de planificación`, error: e, severity: 'aviso' });
      await ps.savePlanData(tenantId, acc.id, k, { ok: false, error: 'Error interno (detalle en el registro de errores).' }, now);
    }
    done.push(k);
  };
  const from28 = mature28.from;
  const to = mature28.to;
  await save('ga4', async () => {
    if (sim) return { ok: true, data: simGa4(sim, from28, to) };
    if (!acc.clientId) return { ok: false, error: 'la cuenta no tiene cliente vinculado' };
    const src = metricSources().find((s) => s.kinds.some((k) => k.source === 'ga4'));
    const value = await assetValue(tenantId, acc.clientId, 'analytics');
    if (!src || !value || !(await src.isConnected(tenantId))) return { ok: false, error: 'sin Analytics conectado en la ficha del cliente' };
    const prop = src.normalize('ga4', value);
    if (!prop) return { ok: false, error: 'la propiedad de Analytics de la ficha no es válida' };
    const rows = await src.fetchDaily(tenantId, 'ga4', prop, from28, to);
    const byDay = new Map<string, number>();
    for (const r of rows.filter((x) => x.metric === 'sessions' && x.dimType === 'channel' && /paid search/i.test(x.dimValue ?? ''))) byDay.set(r.date, (byDay.get(r.date) ?? 0) + r.value);
    return { ok: true, data: [...byDay].map(([day, sessions]) => ({ day, sessions })) };
  });
  await save('gsc', async () => {
    if (sim) return { ok: true, data: simGsc(sim) };
    if (!acc.clientId) return { ok: false, error: 'la cuenta no tiene cliente vinculado' };
    const src = metricSources().find((s) => s.kinds.some((k) => k.source === 'gsc') && s.search);
    const value = await assetValue(tenantId, acc.clientId, 'search_console');
    if (!src?.search || !value || !(await src.isConnected(tenantId))) return { ok: false, error: 'sin Search Console conectado en la ficha del cliente' };
    const prop = src.normalize('gsc', value);
    if (!prop) return { ok: false, error: 'la propiedad de Search Console de la ficha no es válida' };
    const rows = await src.search(tenantId, 'gsc', prop, { from: mature90.from, to: mature90.to, dimensions: ['query'], limit: 500 });
    return { ok: true, data: rows.map((r) => ({ query: String(r.keys[0] ?? '').slice(0, 200), clicks: r.clicks, impressions: r.impressions, position: r.position })) };
  });
  const urls = sim ? [] : await topLandingUrls(acc.id, 5);
  await save('velocidad', async () => {
    if (sim) return { ok: true, data: simSpeed(sim).map((s) => ({ ...s, cost7d: 0 })) };
    const src = speedSource();
    if (!src || !(await src.hasKey(tenantId))) return { ok: false, error: 'sin clave de PageSpeed en el núcleo' };
    const out = [];
    for (const u of urls) {
      const f = await src.field(tenantId, u.url).catch(() => null);
      if (f) out.push({ url: u.url, cost7d: u.cost7d, lcpMs: f.lcpMs, inpMs: f.inpMs, cls: f.cls });
    }
    return { ok: true, data: out };
  });
  await save('textos_landing', async () => {
    const list = sim ? (await ps.planDataRows(tenantId, acc.id)).find((r) => r.kind === 'paginas')?.data : null;
    const targets = sim ? ((list as { url: string }[] | null) ?? []).map((x) => x.url).slice(0, 10) : (await topLandingUrls(acc.id, 10)).map((u) => u.url);
    const out = [];
    for (const url of targets) {
      const t = sim ? simLandingText(url) : await fetchLandingText(url);
      out.push(t ? { url, ok: true, ...t } : { url, ok: false, title: null, h1: null, text: '', hasTel: false, formFields: null, mentionsReviews: false });
    }
    return { ok: true, data: out };
  });
  // ADS-17-GA4 (LAN-07): sesiones de Búsqueda de pago y form_start/form_submit por página, 90 días como «paginas». Solo
  // lectura y solo la propiedad de la ficha de ESTE cliente y tenant. Sin la función de informes en la fuente del núcleo
  // queda «sin comprobar»; los datos se guardan ya saneados (rutas sin dominio ni parámetros).
  await save('embudo', async () => {
    const from90 = mature90.from;
    if (sim) {
      const list = (await ps.planDataRows(tenantId, acc.id)).find((r) => r.kind === 'paginas' && r.ok)?.data;
      const pages = Array.isArray(list) ? (list as { url: string; clicks: number; conversions: number }[]) : [];
      return fetchFunnel(simGa4ReportRunner(acc.customerId, pages), tenantId, SIM_GA4_PROPERTY, from90, to);
    }
    if (!acc.clientId) return { ok: false, error: 'la cuenta no tiene cliente vinculado' };
    const src = metricSources().find((s) => s.kinds.some((k) => k.source === 'ga4'));
    const value = await assetValue(tenantId, acc.clientId, 'analytics');
    if (!src || !value || !(await src.isConnected(tenantId))) return { ok: false, error: 'sin Analytics conectado en la ficha del cliente' };
    const prop = src.normalize('ga4', value);
    if (!prop) return { ok: false, error: 'la propiedad de Analytics de la ficha no es válida' };
    const runner = reportRunnerOf(src);
    if (!runner) return { ok: false, error: 'la fuente de Analytics del núcleo aún no ofrece informes por página de destino' };
    const r = await fetchFunnel(runner, tenantId, prop, from90, to);
    if (!r.ok && r.detail) reportError({ source: 'ads', area: 'planificacion', tenantId, message: 'Google Ads: Analytics no devolvió el embudo por página de destino', error: new Error(r.detail), severity: 'aviso' });
    return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
  });
  await save('sintonia', async () => {
    const rows = await ps.planDataRows(tenantId, acc.id);
    const ads = (rows.find((r) => r.kind === 'anuncios' && r.ok)?.data ?? null) as AdRow[] | null;
    const texts = (rows.find((r) => r.kind === 'textos_landing' && r.ok)?.data ?? null) as { url: string; ok: boolean; text: string }[] | null;
    if (!ads || !texts) return { ok: false, error: 'faltan los anuncios o el texto de las páginas' };
    const { terms } = await ps.termsFor(tenantId, acc.id, mature30.from, mature30.to);
    const adText = new Map<string, { text: string; url: string | null }>();
    for (const a of ads) if (!adText.has(a.adGroupNativeId)) adText.set(a.adGroupNativeId, { text: [...a.headlines, ...a.descriptions].join('. '), url: a.finalUrls[0] ?? null });
    const landing = new Map(texts.filter((t) => t.ok).map((t) => [t.url, t.text]));
    const pairs: TuningPair[] = terms
      .filter((t) => t.source === 'busqueda' && t.cost > 0)
      .sort((x, y) => y.cost - x.cost)
      .slice(0, 30)
      .map((t) => {
        const ad = adText.get(t.adGroupNativeId) ?? [...adText.entries()].find(([g]) => g.startsWith(t.campaignNativeId))?.[1] ?? null;
        return { term: t.term, adGroupNativeId: t.adGroupNativeId, campaignNativeId: t.campaignNativeId, cost: r2(t.cost), adText: ad?.text ?? null, landingText: ad?.url ? (landing.get(ad.url) ?? null) : null, url: ad?.url ?? null };
      });
    const res = await tuningSimilarities(tenantId, acc.simulated, pairs, capUsd, now);
    return res.error ? { ok: false, error: res.error } : { ok: true, data: res.rows };
  });
  return done;
}

// --- 2. Contexto de la cuenta ----------------------------------------------------------------------------------------

/** Familia de sector para el benchmark: la misma clave junta clientes del mismo negocio. */
export function sectorKeyOf(text: string | null | undefined): string | null {
  const s = normTerm(text ?? '');
  if (!s) return null;
  const map: [RegExp, string][] = [
    [/dent|odonto|ortodon|implant/, 'dental'],
    [/fontaner|desatasc/, 'fontaneria'],
    [/abogad|legal|jurid/, 'abogados'],
    [/reform|construc|obra/, 'reformas'],
    [/academ|idioma|formacion|escuela/, 'academia'],
    [/cerrajer/, 'cerrajeria'],
    [/estetic|belleza|peluquer/, 'estetica'],
    [/fisio|rehabilit/, 'fisioterapia'],
    [/seguro|corredur/, 'seguros']
  ];
  return map.find(([re]) => re.test(s))?.[1] ?? s.split(' ')[0].slice(0, 40);
}

/** Una campaña es de marca si su nombre lo dice o nombra la marca de la ficha. */
export function isBrandCampaign(name: string | null, brands: string[]): boolean {
  const n = normTerm(name ?? '');
  if (/\b(marca|brand)\b/.test(n)) return true;
  return brands.map((b) => normTerm(b)).filter((b) => b.length >= 4).some((b) => n.includes(b));
}

async function cplOf(tenantId: string, acc: AdsAccount, today: string): Promise<PlanInput['cpl'] & { goal: Awaited<ReturnType<typeof fs.latestGoal>> }> {
  const goal = acc.clientId ? await fs.latestGoal(tenantId, acc.clientId) : null;
  if (goal?.cplMax && Number(goal.cplMax) > 0) return { value: Number(goal.cplMax), source: goal.kind, note: goal.kind === 'acordado' ? 'objetivo acordado' : 'objetivo provisional (supuesto)', goal };
  const sim = acc.simulated ? SIM_PLAN_PROFILE[acc.customerId] : null;
  if (sim?.cplMax) return { value: sim.cplMax, source: 'simulado', note: 'acuerdo simulado', goal: null };
  const g = provisionalGoal(await fs.dailyTotalsByAccount([acc.id], addDays(today, -110), today, tenantId), today);
  if (g.ok) return { value: g.cpl, source: 'linea_base', note: 'línea base de la cuenta (90 días), sin objetivo de negocio', goal: null };
  return { value: null, source: null, note: g.error, goal: null };
}

export async function buildPlanInput(tenantId: string, acc: AdsAccount, now: Date): Promise<PlanInput> {
  const tz = acc.timeZone || DEFAULT_TZ;
  const today = zonedParts(now, tz).date;
  // R2/D2: la foto de cuota usa los 30 días maduros de la cuenta. El histórico (200 días) y los cambios (40 días) no se mueven.
  const matureShare30 = maturePeriod({ p: '30' }, today).effective;
  if (!matureShare30) throw new Error('buildPlanInput: no se pudo calcular el periodo maduro de 30 días');
  // R2/D2: términos y agregado propio usan los 90 días maduros, en la fecha local de la cuenta.
  const mature90 = maturePeriod({ p: '90' }, today).effective;
  if (!mature90) throw new Error('buildPlanInput: no se pudo calcular el periodo maduro de 90 días');
  const settings = await store.getSettingsRow(tenantId);
  const t = thresholdsOf(settings);
  const base = await ps.loadPlanBase(tenantId, acc.id, addDays(today, -200), new Date(now.getTime() - 40 * 86_400_000), { from: matureShare30.from, to: matureShare30.to });
  // ADS-17-HORAS: la ventana horaria llega hasta 90 + 14 días atrás (desglose de hasta 14 días de antigüedad); los 40 días
  // de `changes` no la cubren. Se lee aparte (con 2 días de margen por el huso) para no alterar las demás reglas. No hay
  // registro de cobertura de la sincronización de cambios: `coveredFrom` queda null y las franjas lo dicen como límite.
  const hourReadFrom = addDays(today, -(HOUR_RULES.windowDays + HOUR_RULES.staleDays + 2));
  const hourChanges = await ps.changesSince(acc.id, new Date(`${hourReadFrom}T00:00:00Z`));
  const f = await fichaFor(tenantId, acc, now);
  const rules = await termRules(tenantId, acc.id);
  const notOffered = [...new Set([...rules.filter((r) => r.kind === 'no_ofrece').map((r) => r.value), ...(acc.simulated ? (SIM_FICHAS[acc.customerId]?.notOffered ?? []) : [])])];
  const brands = f?.brands ?? [];
  const campaigns: CampaignIn[] = base.campaigns.map((c) => ({ ...c, brand: isBrandCampaign(c.name, brands) }));
  const cpl = await cplOf(tenantId, acc, today);
  const pa = await ps.getPlanAccount(tenantId, acc.id);
  const simProf = acc.simulated ? SIM_PLAN_PROFILE[acc.customerId] : null;
  const data: PlanInput['data'] = {};
  for (const r of await ps.planDataRows(tenantId, acc.id)) (data as Record<string, unknown>)[r.kind] = { ok: r.ok, error: r.error, syncedAt: r.syncedAt, rows: r.ok ? r.data : null };
  const tuning = (data as Record<string, unknown>).sintonia as { ok: boolean; rows: PlanInput['tuning'] } | undefined;
  delete (data as Record<string, unknown>).sintonia;
  const terms = await ps.termsFor(tenantId, acc.id, mature90.from, mature90.to);
  const extras = await ps.auditExtras(tenantId, acc.id);
  const sectorKey = pa?.sectorKey ?? (simProf?.sectorKey ?? sectorKeyOf(f?.sector));
  const refs = await ps.listSectorReference(tenantId, acc.simulated);
  const refCandidate = refs.find((r) => r.sectorKey === sectorKey && r.campaignType === 'SEARCH') ?? null;
  // R2/D2: la referencia solo sirve si su periodo guardado ya es maduro en la fecha local de la cuenta, sin recortes ni
  // normalización. Si no lo es, no hay celda ni comparación con ella.
  const refPeriod = refCandidate?.periodFrom && refCandidate.periodTo
    ? maturePeriod({ desde: refCandidate.periodFrom, hasta: refCandidate.periodTo }, today)
    : null;
  const refRequested = refPeriod?.requested ?? null;
  const refEffective = refPeriod?.effective ?? null;
  const ref = refCandidate && refRequested && refEffective
    && refRequested.from === refCandidate.periodFrom && refRequested.to === refCandidate.periodTo
    && refEffective.from === refCandidate.periodFrom && refEffective.to === refCandidate.periodTo
    ? refCandidate
    : null;
  // Con referencia válida, lo propio se mide en su mismo periodo exacto; sin ella, en los 90 días maduros de la cuenta.
  const ownRange = ref && refEffective ? refEffective : mature90;
  const own = await ownAgg(acc, campaigns, today, { from: ownRange.from, to: ownRange.to });
  const peersState = ((await store.getSettingsRow(tenantId))?.state as { planSectorCounts?: Record<string, number> } | undefined)?.planSectorCounts ?? {};
  const outcomes = await ps.measuredHistory(tenantId,acc.simulated,now);
  return {
    accountId: acc.id,
    name: acc.name ?? acc.customerId,
    currency: acc.currency,
    today,
    now,
    timeZone: tz,
    t,
    lowVolumeOn: new Set(pa?.lowVolumeOn ?? []),
    cpl: { value: cpl.value, source: cpl.source, note: cpl.note },
    goal: cpl.goal ? { budgetMin: cpl.goal.budgetMin ? Number(cpl.goal.budgetMin) : null, budgetUsual: cpl.goal.budgetUsual ? Number(cpl.goal.budgetUsual) : null, budgetMax: cpl.goal.budgetMax ? Number(cpl.goal.budgetMax) : null, calendar: cpl.goal.calendar ?? {} } : null,
    capacityPerWeek: cpl.goal?.capacityPerWeek ?? simProf?.capacityPerWeek ?? null,
    capacitySource: cpl.goal?.capacityPerWeek ? 'acuerdo de objetivos' : simProf?.capacityPerWeek ? 'capacidad simulada' : null,
    directives: acc.clientId
      ? await Promise.all([clientDirectives(tenantId, acc.clientId), clientAdsLimits(tenantId, acc.clientId)]).then(([d, l]) => (d ? { quarter: d.quarter, adsBudgetMin: d.adsBudgetMin, adsBudgetMax: d.adsBudgetMax, noHacer: d.noHacer, clientSpend30d: l?.spend30d ?? null } : null))
      : null,
    ficha: f ? { brands: f.brands, competitors: f.competitors, zoneText: f.zoneText, phones: f.phones, hours: f.hours, sector: f.sector, services: f.services, notOffered, local: f.local } : null,
    campaigns,
    daily: base.daily,
    covered: base.covered,
    history: base.history,
    changes: base.changes.map((c) => ({ ...c, day: zonedParts(c.changeAt, tz).date })),
    changeHistory: { readFrom: hourReadFrom, coveredFrom: null, changes: hourChanges.map((c) => ({ ...c, day: zonedParts(c.changeAt, tz).date })) },
    learning: base.learning,
    measurement: await ps.measurementState(tenantId, acc.id),
    leadQuality: pa?.leadQuality ?? null,
    separationReasons: pa?.separationReasons ?? {},
    data,
    qualityBefore: await ps.qualityAvgOn(acc.id, addDays(today, -30)),
    terms: terms.terms,
    termWeeks: terms.weeks,
    hiddenShare: terms.hiddenShare,
    keywordList: extras.keywords,
    networks: extras.networks,
    lowSince: ((pa?.state ?? {}) as { lowSince?: Record<string, string> }).lowSince ?? {},
    tuning: tuning?.ok ? (tuning.rows ?? null) : null,
    sector: { key: sectorKey, cell: ref ? { sector: ref.sectorKey, campaignType: ref.campaignType, nAccounts: ref.nAccounts, medians: ref.medians as never, prior: (ref.prior && (ref.prior as { mu?: number }).mu ? ref.prior : null) as never } : null, peers: sectorKey ? (peersState[`${acc.simulated ? 'sim' : 'real'}:${sectorKey}`] ?? (ref?.nAccounts ?? 1)) : 0, own },
    memory: learningMemory(outcomes.map((o) => ({ actionKey: o.actionKey, verdict: o.verdict, evaluatedAt: o.evaluatedAt })), now)
  };
}

/** Agregado propio de Búsqueda sin marca. Sin `range`, usa los 90 días maduros contados desde `today`. */
async function ownAgg(acc: AdsAccount, campaigns: CampaignIn[], today: string, range?: { from: string; to: string }): Promise<AccountAgg | null> {
  const period = range ?? maturePeriod({ p: '90' }, today).effective;
  if (!period) throw new Error('ownAgg: no se pudo calcular el periodo maduro de 90 días');
  const brand = new Set(campaigns.filter((c) => c.brand).map((c) => c.nativeId));
  const rows = (await ps.campaignTotals(acc.id, period.from, period.to)).filter((r) => r.channelType === 'SEARCH' && !brand.has(r.nativeId));
  if (!rows.length) return null;
  const s = rows.reduce((x, r) => ({ impressions: x.impressions + r.impressions, clicks: x.clicks + r.clicks, cost: x.cost + r.cost, conversions: x.conversions + r.conversions }), { impressions: 0, clicks: 0, cost: 0, conversions: 0 });
  return { accountKey: acc.id, sector: '', campaignType: 'SEARCH', ...s };
}

// --- 3. Referencia del sector (APR-04/05) ---------------------------------------------------------------------------

/** Recalcula la referencia del sector del modo actual (real o simulado): solo búsqueda sin marca, celdas con ≥ 3 cuentas. */
export async function computeSectorReference(tenantId: string, simulated: boolean, now = new Date()): Promise<{ cells: number; accounts: number }> {
  const today = zonedParts(now, DEFAULT_TZ).date;
  const aggs: AccountAgg[] = [];
  const counts: Record<string, number> = {};
  const eligible: Array<{
    acc: Awaited<ReturnType<typeof store.listAccounts>>[number];
    key: string;
    camps: Parameters<typeof ownAgg>[1];
  }> = [];
  // Fecha local más temprana entre la agencia y las cuentas elegibles: así el intervalo es maduro en todas.
  let earliestToday = today;
  for (const acc of await store.listAccounts(tenantId, { trackedOnly: true, simulated })) {
    const pa = await ps.getPlanAccount(tenantId, acc.id);
    const f = await fichaFor(tenantId, acc, now);
    const key = pa?.sectorKey ?? (acc.simulated ? SIM_PLAN_PROFILE[acc.customerId]?.sectorKey : null) ?? sectorKeyOf(f?.sector);
    if (!key) continue;
    const camps = (await ps.campaignsOf(tenantId, acc.id)).map((c) => ({ ...c, brand: isBrandCampaign(c.name, f?.brands ?? []) }));
    const localToday = zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
    if (localToday < earliestToday) earliestToday = localToday;
    eligible.push({ acc, key, camps });
  }
  const range = maturePeriod({ p: '90' }, earliestToday).effective;
  if (!range) throw new AdsPlanError('No se pudo calcular el periodo maduro del sector.');
  for (const { acc, key, camps } of eligible) {
    const own = await ownAgg(acc, camps, today, range);
    if (!own || own.clicks <= 0) continue;
    aggs.push({ ...own, sector: key });
    counts[`${simulated ? 'sim' : 'real'}:${key}`] = (counts[`${simulated ? 'sim' : 'real'}:${key}`] ?? 0) + 1;
  }
  if (simulated) for (const p of SIM_SECTOR_PEERS) {
    aggs.push(p);
    counts[`sim:${p.sector}`] = (counts[`sim:${p.sector}`] ?? 0) + 1;
  }
  const cells = sectorCells(aggs);
  await ps.replaceSectorReference(
    tenantId,
    simulated,
    cells.map((c) => ({ sectorKey: c.sector.slice(0, 40), campaignType: c.campaignType.slice(0, 24), nAccounts: c.nAccounts, periodFrom: range.from, periodTo: range.to, medians: c.medians, prior: c.prior ?? {}, computedAt: now }))
  );
  await fs.patchSettingsState(tenantId, { planSectorCounts: counts, planSectorAt: now.toISOString() });
  return { cells: cells.length, accounts: aggs.length };
}

// --- 4. Aprendizaje: propuestas aplicadas y su evaluación (APR-02) -------------------------------------------------

/** Alta de un resultado por medir: la predicción aprobada, el día que se aplicó y cuándo se evalúa. */
async function registerOutcome(tenantId: string, v: { accountId: string; sourceKind: 'plan' | 'auditoria' | 'terminos' | 'experimento'; sourceId: string; capability: string; actionKey: string; risk: string; title: string; campaignNativeIds: string[]; prediction: Record<string, unknown>; appliedOn: string; windowDays: number }): Promise<boolean> {
  return ps.insertOutcome({ tenantId, ...v, title: v.title.slice(0, 300), actionKey: v.actionKey.slice(0, 60), capability: v.capability.slice(0, 16), evalOn: addDays(v.appliedOn, v.windowDays + 3), status: 'esperando' });
}

/**
 * Propuestas R2/R3 aplicadas: las de planificación (confirmadas por el piloto como «hecho»
 * sobre las campañas afectadas), los controles de la auditoría respondidos «hecho» con su predicción y las negativas R2
 * del lote aplicadas. Cada una queda como resultado por medir (una sola vez).
 */
export async function collectApplied(tenantId: string, acc: AdsAccount, now: Date): Promise<number> {
  const tz = acc.timeZone || DEFAULT_TZ;
  const t = thresholdsOf(await store.getSettingsRow(tenantId));
  let n = 0;
  const review = await ps.currentReview(tenantId, acc.id);
  if (review) {

    for (const it of await ps.listItems(tenantId, review.id)) {
      if (it.kind !== 'propuesta' || (it.risk !== 'R2' && it.risk !== 'R3') || !it.prediction) continue;
      const appliedAt = it.response === 'hecho' ? it.respondedAt : null;

      const camps = ((it.evidence as { campaignNativeIds?: string[] }).campaignNativeIds ?? []).map(String);
      if (!appliedAt) continue;
      const pred = it.prediction as { ventanaDias?: number };
      const actionKey = ((it.evidence as { actionKey?: string }).actionKey ?? it.capability).toString();
      // La misma propuesta copiada a una revisión nueva tiene otro id: no se mide dos veces (revisor, 1).
      if (await ps.outcomeExists(tenantId, acc.id, actionKey.slice(0, 60), zonedParts(appliedAt, tz).date, it.capability.slice(0, 16))) continue;
      if (await registerOutcome(tenantId, { accountId: acc.id, sourceKind: 'plan', sourceId: it.id, capability: it.capability, actionKey: ((it.evidence as { actionKey?: string }).actionKey ?? it.capability).toString(), risk: it.risk, title: it.title, campaignNativeIds: camps, prediction: it.prediction, appliedOn: zonedParts(appliedAt, tz).date, windowDays: Number(pred.ventanaDias ?? t.evalVentanaDias) || t.evalVentanaDias })) n++;
    }
  }
  const other = await ps.applicableFromOtherSteps(tenantId);
  for (const a of other.audit.filter((x) => x.accountId === acc.id && x.prediction && x.respondedAt)) {
    if (await registerOutcome(tenantId, { accountId: acc.id, sourceKind: 'auditoria', sourceId: a.id, capability: `auditoria:${a.control}`.slice(0, 16), actionKey: `auditoria_${a.control}`, risk: a.risk, title: a.title, campaignNativeIds: a.campaignNativeIds, prediction: a.prediction!, appliedOn: zonedParts(a.respondedAt!, tz).date, windowDays: Number((a.prediction as { ventanaDias?: number }).ventanaDias ?? 28) || 28 })) n++;
  }
  // Lote final: lo marcado «a mano, sin verificar» no se mide (la fecha la puso una persona, no Google).
  for (const p of other.terms.filter((x) => x.accountId === acc.id && x.appliedAt && !isByHand(x.appliedEvent))) {
    const prediction = { hipotesis: 'Una negativa de frase sobre un fragmento sin resultado recorta gasto sin perder leads.', metrica: 'Coste de la campaña', esperado: 'coste −30 % a 0 %; conversiones sin cambio', ventanaDias: 28, vueltaAtras: 'Si las conversiones caen más de un 10 %, quitar la negativa.', expect: { metric: 'coste', low: -0.3, high: 0 } };
    if (await registerOutcome(tenantId, { accountId: acc.id, sourceKind: 'terminos', sourceId: p.id, capability: 'TER-03', actionKey: 'negativa_frase_ngrama', risk: p.risk, title: `Negativa de frase «${p.text}»`, campaignNativeIds: p.campaignNativeId ? [p.campaignNativeId] : [], prediction, appliedOn: zonedParts(p.appliedAt!, tz).date, windowDays: 28 })) n++;
  }
  return n;
}

/** Evalúa los resultados cuya ventana ya cerró (y maduró): antes y después, con control si lo hay. */
export async function evaluateDue(tenantId: string, now = new Date()): Promise<{ evaluated: number; noData: number }> {
  const today = zonedParts(now, DEFAULT_TZ).date;
  let evaluated = 0;
  let noData = 0;
  for (const o of await ps.dueOutcomes(tenantId, today)) {
    const w = o.windowDays;
    const before = { from: addDays(o.appliedOn, -w), to: addDays(o.appliedOn, -1) };
    const after = { from: addDays(o.appliedOn, 1), to: addDays(o.appliedOn, w) };
    const camps = o.campaignNativeIds.length ? o.campaignNativeIds : null;
    const tb = await ps.windowTotals(o.accountId, camps, before.from, before.to);
    const ta = await ps.windowTotals(o.accountId, camps, after.from, after.to);
    let control: { before: { cost: number; clicks: number; conversions: number }; after: { cost: number; clicks: number; conversions: number } } | null = null;
    let experiment = false;
    if (o.sourceKind === 'experimento') {
      const ctl = (o.measured as { control?: string[] }).control ?? [];
      control = { before: await ps.windowTotals(o.accountId, ctl, before.from, before.to), after: await ps.windowTotals(o.accountId, ctl, after.from, after.to) };
      experiment = true;
    } else if (camps) {
      const cb = await ps.windowTotals(o.accountId, camps, before.from, before.to, true);
      const ca = await ps.windowTotals(o.accountId, camps, after.from, after.to, true);
      if (cb.conversions + ca.conversions >= 10) control = { before: cb, after: ca };
    }
    if (tb.days < w * 0.8 || ta.days < w * 0.8) {
      await ps.updateOutcome(tenantId, o.id, { status: 'sin_datos', evaluatedAt: now, measured: { ...(o.measured ?? {}), note: `Ventana sin cubrir: ${tb.days} y ${ta.days} días completos de ${w}.` } });
      noData++;
      continue;
    }
    const expect = ((o.prediction as { expect?: Expect }).expect ?? null) as Expect | null;
    const ev = evaluateOutcome({ before: tb, after: ta, control, experiment, expect });
    await ps.updateOutcome(tenantId, o.id, { status: 'evaluado', verdict: ev.verdict, controlKind: ev.controlKind, evaluatedAt: now, measured: { ...(o.measured ?? {}), ...ev.measured, note: ev.note, before: tb, after: ta, controlTotals: control } });
    evaluated++;
  }
  return { evaluated, noData };
}

// --- 5. Experimentos dentro de una cuenta (APR-03) ------------------------------------------------------------------

/** Crea un experimento: mitad al azar (semilla reproducible) tratada, la otra de control, 2-4 semanas. Mínimo 4 campañas. */
export async function createExperiment(tenantId: string, user: { id: number }, accountId: string, input: { title: string; capability: string; campaignNativeIds: string[]; weeks?: number; planItemId?: string | null }, now = new Date()): Promise<{ id: string; treated: string[]; control: string[] }> {
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) throw new AdsPlanError('Esa cuenta no existe.');
  const seed = `${accountId}:${input.capability}:${now.toISOString().slice(0, 10)}`;
  const split = splitHalves(input.campaignNativeIds, seed);
  if (!split) throw new AdsPlanError('Hacen falta al menos 4 campañas a las que aplique la misma recomendación (con menos no hay control dentro de la cuenta).');
  const weeks = Math.min(4, Math.max(2, input.weeks ?? 3));
  const today = zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
  const id = await ps.insertExperiment({ tenantId, accountId, planItemId: input.planItemId ?? null, capability: input.capability.slice(0, 10), title: input.title.slice(0, 300), metric: 'cpl', unit: 'campana', treated: split.treated, control: split.control, seed, status: 'en_curso', startsOn: today, endsOn: addDays(today, weeks * 7), createdBy: user.id });
  return { id, ...split };
}

/** Cierra los experimentos terminados: su resultado entra en la memoria como un resultado medido más. */
export async function closeExperiments(tenantId: string, now = new Date()): Promise<number> {
  let n = 0;
  for (const e of (await ps.listExperiments(tenantId)).filter((x) => x.status === 'en_curso')) {
    const acc = await store.getAccount(tenantId, e.accountId);
    if (!acc) continue;
    const today = zonedParts(now, acc.timeZone || DEFAULT_TZ).date;
    if (today <= addDays(e.endsOn, 3)) continue;
    const days = Math.max(7, Math.round((Date.parse(e.endsOn) - Date.parse(e.startsOn)) / 86_400_000));
    const before = { from: addDays(e.startsOn, -days), to: addDays(e.startsOn, -1) };
    const after = { from: e.startsOn, to: e.endsOn };
    const tb = await ps.windowTotals(e.accountId, e.treated, before.from, before.to);
    const ta = await ps.windowTotals(e.accountId, e.treated, after.from, after.to);
    const cb = await ps.windowTotals(e.accountId, e.control, before.from, before.to);
    const ca = await ps.windowTotals(e.accountId, e.control, after.from, after.to);
    // Sin cobertura en las dos ventanas no hay veredicto (revisor, 4): se cierra «sin datos».
    if (tb.days < days * 0.8 || ta.days < days * 0.8 || tb.cost <= 0 || cb.cost <= 0) {
      await ps.updateExperiment(tenantId, e.id, { status: 'terminado', result: { verdict: null, note: `Sin datos suficientes: ${tb.days} y ${ta.days} días completos de ${days}; sin veredicto.` } });
      n++;
      continue;
    }
    const ev =evaluateOutcome({ before: tb, after: ta, control: { before: cb, after: ca }, experiment: true, expect: { metric: 'cpl', low: -0.5, high: 0 } });
    await ps.updateExperiment(tenantId, e.id, { status: 'terminado', result: { ...ev.measured, verdict: ev.verdict, note: ev.note } });
    await ps.insertOutcome({ tenantId, accountId: e.accountId, sourceKind: 'experimento', sourceId: e.id, capability: e.capability, actionKey: `experimento_${e.capability.toLowerCase()}`, risk: 'R1', title: e.title, campaignNativeIds: e.treated, prediction: { hipotesis: e.title, expect: { metric: 'cpl', low: -0.5, high: 0 } }, appliedOn: e.startsOn, windowDays: days, evalOn: e.endsOn, status: 'evaluado', verdict: ev.verdict, controlKind: 'experimento', measured: { ...ev.measured, note: ev.note, control: e.control }, evaluatedAt: now });
    n++;
  }
  return n;
}

// --- 6. La revisión de planificación -----------------------------------------------------------------------------------

export type PlanRunSummary = { accountId: string; reviewId: string | null; created: boolean; fetched: string[]; failed: string[]; external: string[]; applied: number; items: number; skipped?: string };

function reviewDue(last: Date | null, level: string | null, now: Date): boolean {
  if (!last) return true;
  const days = level ? (REVIEW_DAYS[level] ?? REVIEW_DAYS_NO_LEVEL) : REVIEW_DAYS_NO_LEVEL;
  return (now.getTime() - last.getTime()) / 86_400_000 >= days - 0.05;
}

const toRow = (tenantId: string, accountId: string, currency: string | null) => (d: PlanItemDraft) => ({
  tenantId,
  accountId,
  capability: d.capability.slice(0, 10),
  section: d.section,
  kind: d.kind,
  status: d.status,
  risk: d.risk,
  title: d.title.slice(0, 300),
  entityKey: d.entityKey.slice(0, 160),
  evidence: { lines: d.lines.map((l) => l.slice(0, 600)).slice(0, 40), todo: d.todo, data: d.data, campaignNativeIds: d.campaignNativeIds, actionKey: d.actionKey, blockedUntil: d.blockedUntil },
  exposure: d.exposure === null ? null : d.exposure.toFixed(2),
  currency,
  prediction: d.prediction,
  priority: d.priority
});

/**
 * Planificación de una cuenta: refresca los datos que tocan, apunta las propuestas aplicadas, y crea la revisión si le
 * toca por cadencia (o si `fresh`). Sin estructura ni métricas descargadas no se planifica (no se afirmaría nada).
 */
export async function runPlanning(tenantId: string, accountId: string, opts: { now?: Date; fresh?: boolean; userId?: number | null; signal?: AbortSignal } = {}): Promise<PlanRunSummary | { skipped: string }> {
  const now = opts.now ?? new Date();
  const { conn, reason, row } = await connectionFor(tenantId);
  if (!conn) return { skipped: reason ?? 'Google Ads no está configurado' };
  const acc = await store.getAccount(tenantId, accountId);
  if (!acc) return { skipped: 'esa cuenta ya no existe' };
  if (acc.simulated !== (row?.authMode === 'sim')) return { skipped: 'cuenta de otro modo (simulado o real)' };
  if (!acc.tracked) return { skipped: 'la cuenta no se sigue' };
  const structure = await store.getSyncState(tenantId, acc.id, 'estructura');
  const metrics = await store.getSyncState(tenantId, acc.id, 'metricas');
  if (!structure?.lastOkAt || !metrics?.lastOkAt) return { skipped: 'esperando la primera descarga de estructura y métricas' };
  await ps.patchPlanAccount(tenantId, acc.id, { lastAttemptAt: now });
  // Un tope de 0 apaga la IA (no se sustituye por el de por defecto).
  const capRaw = Number(row?.aiMonthlyCapUsd ?? 25);
  const cap = Number.isFinite(capRaw) ? capRaw : 25;
  let pulled: Awaited<ReturnType<typeof refreshPlanData>>;
  let external: string[] = [];
  try {
    pulled = await refreshPlanData(tenantId, acc, conn, { now, signal: opts.signal, all: opts.fresh });
    external = await refreshExternal(tenantId, acc, now, cap, opts.fresh);
    await ps.patchPlanAccount(tenantId, acc.id, { lastOkAt: now, lastError: pulled.skipped, consecutiveFailures: 0 });
  } catch (e) {
    const pa = await ps.getPlanAccount(tenantId, acc.id);
    await ps.patchPlanAccount(tenantId, acc.id, { lastError: e instanceof Error ? e.message.slice(0, 500) : 'error', consecutiveFailures: (pa?.consecutiveFailures ?? 0) + 1 });
    throw e;
  }
  const applied = await collectApplied(tenantId, acc, now);
  const sectorAt = (row?.state as { planSectorAt?: string } | undefined)?.planSectorAt;
  if (!sectorAt || now.getTime() - Date.parse(sectorAt) > 7 * 86_400_000) await computeSectorReference(tenantId, acc.simulated, now);

  const current = await ps.currentReview(tenantId, acc.id);
  const level = acc.clientId ? ((await store.clientLevels(tenantId)).get(acc.clientId) ?? null) : null;
  if (!opts.fresh && current && !reviewDue(current.createdAt, level, now)) return { accountId: acc.id, reviewId: current.id, created: false, fetched: pulled.fetched, failed: pulled.failed, external, applied, items: 0 };

  const input = await buildPlanInput(tenantId, acc, now);
  // R2/D2: la revisión guarda el mismo periodo maduro de 30 días que usa buildPlanInput (misma fecha local).
  const reviewPeriod = maturePeriod({ p: '30' }, input.today).effective;
  if (!reviewPeriod) throw new Error('runPlanning: no se pudo calcular el periodo maduro de 30 días');
  const outcomes = (await ps.listOutcomes(tenantId, acc.id)).map((o) => ({ title: o.title, verdict: o.verdict, note: ((o.measured ?? {}) as { note?: string }).note ?? null }));
  const { items, summary } = runPlan(input, outcomes);
  const reviewId = await ps.createReview({ tenantId, accountId: acc.id, createdAt: now, createdBy: opts.userId ?? null, periodFrom: reviewPeriod.from, periodTo: reviewPeriod.to, status: 'abierta', summary: summary as unknown as Record<string, unknown> }, items.map(toRow(tenantId, acc.id, acc.currency)));
  await ps.patchPlanAccount(tenantId, acc.id, { lastReviewAt: now, nextReviewOn: addDays(input.today, level ? (REVIEW_DAYS[level] ?? REVIEW_DAYS_NO_LEVEL) : REVIEW_DAYS_NO_LEVEL) });
  return { accountId: acc.id, reviewId, created: true, fetched: pulled.fetched, failed: pulled.failed, external, applied, items: items.length };
}

/** Todas las cuentas seguidas del modo actual (pruebas y verificación; lo normal va por la cola). */
export async function runPlanningAll(tenantId: string, opts: { now?: Date; fresh?: boolean } = {}): Promise<(PlanRunSummary | { skipped: string })[]> {
  const row = await store.getSettingsRow(tenantId);
  if (!row || row.authMode === 'none') return [];
  const out: (PlanRunSummary | { skipped: string })[] = [];
  for (const a of await store.listAccounts(tenantId, { trackedOnly: true, simulated: row.authMode === 'sim' })) out.push(await runPlanning(tenantId, a.id, opts));
  return out;
}

/** Tarea diaria de la agencia: evaluar lo que cerró su ventana y cerrar experimentos (sin red ni cupo). */
export async function learningPass(tenantId: string, now = new Date()): Promise<{ evaluated: number; noData: number; experiments: number }> {
  const r = await evaluateDue(tenantId, now);
  const experiments = await closeExperiments(tenantId, now);
  const settings=await store.getSettingsRow(tenantId);
  if(settings?.syncEnabled && settings.authMode!=='none')
    await refreshPilotSignals(tenantId,settings.authMode==='sim',now);
  return { ...r, experiments };
}

export type { PlanSummary };
