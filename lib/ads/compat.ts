import 'server-only';

// Módulo Google Ads · sonda de compatibilidad (mejora D2, 29 nov 2026; diseño «Mejora D2»). SOLO LECTURA.
//
// Las consultas GAQL están escritas desde la documentación y SIN PROBAR contra la v26: si un nombre de campo no existe,
// Google rechaza la consulta entera. La sonda ejecuta cada consulta de todas las familias (Q diarias, AQ auditoría, TQ
// términos, SQ señales, PQ planificación, DQ diagnóstico y WQ lecturas de la escritura) con `LIMIT 1` contra UNA cuenta y
// guarda qué pasa y el error literal de lo que no en `ads_settings.state.compat` (sin migración). Se lanza sola al
// conectar la primera cuenta (o al cambiar la versión de la API o el modo) y bajo demanda desde Ajustes (admin).
// Cada consulta cuenta en el cupo como una normal (~65 operaciones una vez). El cupo agotado para la sonda (queda
// «incompleta»). Con la credencial «SIM» responde el simulador, que tiene un campo «no reconocido» a propósito.
// Lote 3A (N4, 29 nov 2026): trabajo propio «ads.sonda» (600 s, un intento, clase de cupo «fondo»), progreso guardado cada
// 10 consultas y reanudable, el botón la encola, y dos cuentas (Búsqueda y PMax) para distinguir «pasa con datos» de
// «pasa, sin filas: el traductor no está probado».
import { AdsApiError, runQuery, type AdsConnection } from '@/lib/ads/client';
import { AQ } from '@/lib/ads/audit-queries';
import { DQ } from '@/lib/ads/diagnosis-queries';
import { PQ } from '@/lib/ads/plan-queries';
import { DQX } from '@/lib/ads/detail-queries';
import { Q, QUERY_SOURCE, type AdsQuery, type CampaignDatesVariant, type QueryKey } from '@/lib/ads/queries';
import { addDays, formatCustomerId, gaqlDateTime, SOURCE_LABEL, zonedParts } from '@/lib/ads/rules';
import { SQ } from '@/lib/ads/signal-queries';
import { TQ } from '@/lib/ads/term-queries';
import { WQ } from '@/lib/ads/write-queries';
import { getAccount, getSettingsRow, listAccounts, spendByChannel } from '@/lib/ads/store';
import { enqueueJob } from '@/lib/core/jobs';
import type { AdsAccount } from '@/lib/db/schema';
import { connectionFor } from '@/lib/ads/settings';
import { patchSettingsState } from '@/lib/ads/findings-store';
import { reportError } from '@/lib/core/errors';
import { countedFailures } from '@/lib/ads/compat-info';

export type ProbeFamily = 'Q' | 'AQ' | 'TQ' | 'SQ' | 'PQ' | 'DQ' | 'WQ' | 'RQ';
type ProbeCtx = { customerId: string; from: string; to: string; fromLocal: string; toLocal: string };
type ProbeDef = { family: ProbeFamily; affects: string; critical?: boolean; target?: 'mcc'; variant?: CampaignDatesVariant; build: (c: ProbeCtx) => AdsQuery };

const daily = (key: keyof typeof QUERY_SOURCE) => `toda la fuente «${SOURCE_LABEL[QUERY_SOURCE[key]]}» (sus reglas quedan «sin comprobar»)`;

/**
 * Todas las consultas, por clave. El tipo `Record<QueryKey, …>` obliga a añadir aquí cada consulta nueva (si no, tsc
 * falla): la sonda nunca se queda atrás. Los parámetros son de muestra (ids que no existen, 7 días cerrados): con
 * `LIMIT 1` lo que se comprueba es que Google acepta la consulta, no los datos.
 */
const PROBES: Record<QueryKey, ProbeDef[]> = {
  customer_clients: [{ family: 'Q', target: 'mcc', critical: true, affects: 'el descubrimiento de cuentas de la MCC', build: () => Q.customerClients() }],
  customer: [{ family: 'Q', critical: true, affects: daily('customer'), build: () => Q.customer() }],
  campaigns: [{ family: 'Q', critical: true, affects: daily('campaigns'), build: () => Q.campaigns() }],
  campaign_dates: [
    { family: 'Q', variant: 'date', affects: 'fechas de inicio y fin (si las dos variantes fallan, la regla de lanzamiento queda «sin comprobar»)', build: () => Q.campaignDates('date') },
    { family: 'Q', variant: 'date_time', affects: 'fechas de inicio y fin (variante de respaldo)', build: () => Q.campaignDates('date_time') }
  ],
  campaign_targets: [{ family: 'Q', affects: 'el objetivo de CPA o ROAS de cada campaña (se mantiene el último guardado)', build: () => Q.campaignTargets() }],
  campaign_bidding_status: [{ family: 'Q', affects: 'el estado de Smart Bidding en la foto de estado (diagnóstico PUJ-01)', build: () => Q.campaignBiddingStatus() }],
  budgets: [{ family: 'Q', critical: true, affects: daily('budgets'), build: () => Q.budgets() }],
  bidding_strategies: [{ family: 'Q', critical: true, affects: daily('bidding_strategies'), build: () => Q.biddingStrategies() }],
  ad_schedules: [{ family: 'Q', critical: true, affects: daily('ad_schedules'), build: () => Q.adSchedules() }],
  conversion_actions: [{ family: 'Q', critical: true, affects: daily('conversion_actions'), build: () => Q.conversionActions() }],
  ad_policies: [{ family: 'Q', critical: true, affects: daily('ad_policies'), build: () => Q.adPolicies() }],
  keyword_policies: [{ family: 'Q', critical: true, affects: daily('keyword_policies'), build: () => Q.keywordPolicies() }],
  landing_pages: [{ family: 'Q', critical: true, affects: daily('landing_pages'), build: (c) => Q.landingPages(c.from, c.to) }],
  expanded_landing_pages: [{ family: 'Q', critical: true, affects: daily('expanded_landing_pages'), build: (c) => Q.expandedLandingPages(c.from, c.to) }],
  campaign_daily: [{ family: 'Q', critical: true, affects: daily('campaign_daily'), build: (c) => Q.campaignDaily(c.from, c.to) }],
  conversion_daily: [{ family: 'Q', critical: true, affects: daily('conversion_daily'), build: (c) => Q.conversionDaily(c.from, c.to) }],
  customer_daily: [{ family: 'Q', critical: true, affects: daily('customer_daily'), build: (c) => Q.customerDaily(c.from, c.to) }],
  campaign_status: [{ family: 'Q', critical: true, affects: daily('campaign_status'), build: () => Q.campaignStatus() }],
  campaign_hourly: [{ family: 'Q', critical: true, affects: daily('campaign_hourly'), build: (c) => Q.campaignHourly(c.to) }],
  change_events: [{ family: 'Q', critical: true, affects: daily('change_events'), build: (c) => Q.changeEvents(c.fromLocal, c.toLocal, 1) }],
  // Lote 5A (D5): aislada; si falla, la cuota se agrega de los días (sin la cifra exacta de Google ni las tres cuotas nuevas).
  campaign_share_window: [{ family: 'Q', affects: 'la cuota de impresiones de 7 y 30 días tal y como la da Google (si falla, se calcula de los días)', build: (c) => Q.campaignShareWindow(c.from, c.to, 7) }],
  campaign_share_extra: [{ family: 'Q', affects: 'arriba del todo, concordancia exacta y cuota de clics de la ventana (si falla, solo faltan esas tres)', build: (c) => Q.campaignShareExtra(c.from, c.to, 7) }],
  audit_campaigns: [{ family: 'AQ', affects: 'grupo «campañas» de la auditoría', build: () => AQ.campaigns() }],
  audit_automation: [{ family: 'AQ', affects: 'grupo «automatización» de la auditoría (AI Max, recursos automáticos)', build: () => AQ.automation() }],
  audit_migrations: [{ family: 'AQ', affects: 'grupo «migraciones» de la auditoría', build: () => AQ.migrations() }],
  audit_ad_types: [{ family: 'AQ', affects: 'grupo «tipos de anuncio» de la auditoría', build: () => AQ.adTypes() }],
  audit_rec_subscriptions: [{ family: 'AQ', affects: 'recomendaciones que Google aplica solo', build: () => AQ.recSubscriptions() }],
  audit_exclusions: [{ family: 'AQ', affects: 'exclusiones de cuenta', build: () => AQ.exclusions() }],
  audit_call_assets_campaign: [{ family: 'AQ', affects: 'recursos de llamada de campaña', build: () => AQ.callAssetsCampaign() }],
  audit_call_assets_customer: [{ family: 'AQ', affects: 'recursos de llamada de cuenta', build: () => AQ.callAssetsCustomer() }],
  audit_networks: [{ family: 'AQ', affects: 'redes (socios de búsqueda, Display)', build: (c) => AQ.networks(c.from, c.to) }],
  audit_user_location: [{ family: 'AQ', affects: 'gasto fuera de zona', build: (c) => AQ.userLocation(c.from, c.to) }],
  audit_geo_targets: [{ family: 'AQ', affects: 'segmentación geográfica', build: () => AQ.geoTargets() }],
  audit_geo_names: [{ family: 'AQ', affects: 'nombres de las zonas', build: () => AQ.geoNames(['2724']) }],
  audit_search_terms: [{ family: 'AQ', affects: 'términos de la auditoría', build: (c) => AQ.searchTerms(c.from, c.to, 1) }],
  audit_recommendations: [{ family: 'AQ', affects: 'recomendaciones pendientes', build: () => AQ.recommendations() }],
  audit_optimization_score: [{ family: 'AQ', affects: 'nivel de optimización', build: () => AQ.optimizationScore() }],
  // Lote 6C (G6): clase de cupo «diaria» (tipo «auditoria», por el prefijo audit_; «Repetir» la baja a «fondo»).
  audit_negatives_campaign: [{ family: 'AQ', affects: 'negativas de campaña que bloquean (control de auditoría)', build: () => AQ.negativesCampaign() }],
  audit_negative_list_links: [{ family: 'AQ', affects: 'listas de negativas de cada campaña (control de auditoría)', build: () => AQ.negativeListLinks() }],
  audit_negative_list_items: [{ family: 'AQ', affects: 'negativas de las listas (control de auditoría)', build: () => AQ.negativeListItems(['1']) }],
  audit_sitelinks_campaign: [{ family: 'AQ', affects: 'enlaces de sitio de campaña (control de enlaces rotos)', build: () => AQ.sitelinksCampaign() }],
  audit_sitelinks_customer: [{ family: 'AQ', affects: 'enlaces de sitio de cuenta (control de enlaces rotos)', build: () => AQ.sitelinksCustomer() }],
  terms_daily: [{ family: 'TQ', affects: 'el lote de términos y el hallazgo 9', build: (c) => TQ.daily(c.from, c.to) }],
  terms_match_source: [{ family: 'TQ', affects: 'el origen del emparejamiento (AI Max, amplia…)', build: (c) => TQ.matchSource(c.from, c.to) }],
  terms_pmax: [{ family: 'TQ', affects: 'los términos de Performance Max', build: (c) => TQ.pmax(c.from, c.to) }],
  terms_keywords: [{ family: 'TQ', affects: 'la comprobación de que una negativa no bloquea una palabra clave', build: () => TQ.keywords() }],
  signal_calls: [{ family: 'SQ', affects: 'el detalle de llamadas (regla de llamadas)', build: (c) => SQ.calls(c.fromLocal, c.toLocal) }],
  signal_lead_forms: [{ family: 'SQ', affects: 'los formularios de Google', build: (c) => SQ.leadForms(c.fromLocal, c.toLocal) }],
  plan_simulations: [{ family: 'PQ', affects: 'simulaciones de presupuesto y CPA', build: () => PQ.simulations() }],
  plan_quality: [{ family: 'PQ', affects: 'nivel de calidad', build: (c) => PQ.quality(c.from, c.to) }],
  plan_keywords: [{ family: 'PQ', affects: 'palabras clave de 90 días', build: (c) => PQ.keywords(c.from, c.to) }],
  plan_ads: [{ family: 'PQ', affects: 'anuncios adaptables', build: () => PQ.ads() }],
  plan_asset_perf: [{ family: 'PQ', affects: 'rendimiento de los recursos de texto', build: (c) => PQ.assetPerf(c.from, c.to) }],
  plan_assets_campaign: [{ family: 'PQ', affects: 'recursos de campaña', build: () => PQ.assetsCampaign() }],
  plan_assets_customer: [{ family: 'PQ', affects: 'recursos de cuenta', build: () => PQ.assetsCustomer() }],
  plan_audiences: [{ family: 'PQ', affects: 'audiencias', build: () => PQ.audiences() }],
  plan_segments: [{ family: 'PQ', affects: 'dispositivo, día y hora', build: (c) => PQ.segments(c.from, c.to) }],
  plan_geo: [{ family: 'PQ', affects: 'coste por ciudad', build: (c) => PQ.geo(c.from, c.to) }],
  plan_geo_names: [{ family: 'PQ', affects: 'nombres de las ciudades', build: () => PQ.geoNames(['2724']) }],
  plan_landing: [{ family: 'PQ', affects: 'páginas de destino de 90 días', build: (c) => PQ.landing(c.from, c.to) }],
  plan_placements: [{ family: 'PQ', affects: 'emplazamientos de Display y vídeo', build: (c) => PQ.placements(c.from, c.to) }],
  plan_bid_caps: [{ family: 'PQ', affects: 'topes de CPC de cartera', build: () => PQ.bidCaps() }],
  // Rediseño E6 (RQ = rendimiento por pieza): aisladas; si una falla, solo falta ese nivel en la mesa de trabajo.
  detail_ad_group_daily: [{ family: 'RQ', affects: 'el rendimiento diario por grupo de anuncios', build: (c) => DQX.adGroupDaily(c.from, c.to) }],
  detail_keyword_daily: [{ family: 'RQ', affects: 'el rendimiento diario por palabra clave', build: (c) => DQX.keywordDaily(c.from, c.to) }],
  detail_ad_daily: [{ family: 'RQ', affects: 'el rendimiento diario por anuncio', build: (c) => DQX.adDaily(c.from, c.to) }],
  detail_segment_daily: [{ family: 'RQ', affects: 'el rendimiento diario por dispositivo y red', build: (c) => DQX.segmentDaily(c.from, c.to) }],
  // 4 dic 2026: de prueba. No alimenta nada todavía: sirve para saber si Google da el informe de subastas a esta cuenta.
  detail_auction_insights: [{ family: 'RQ', affects: 'nada: solo comprueba si Google da los competidores (informe de subastas) por la API. Hoy no los da a nuestro token de desarrollador, y eso es lo esperado', build: (c) => DQX.auctionInsights(c.from, c.to) }],
  detail_ad_group_window: [{ family: 'RQ', affects: 'cuota, parte superior y primera posición por grupo', build: (c) => DQX.adGroupWindow(c.from, c.to, 7) }],
  detail_keyword_window: [{ family: 'RQ', affects: 'cuota, parte superior y primera posición por palabra clave', build: (c) => DQX.keywordWindow(c.from, c.to, 7) }],
  diag_conversion_lag: [{ family: 'DQ', affects: 'el retraso de las conversiones en el diagnóstico', build: (c) => DQ.conversionLag(c.from, c.to) }],
  write_campaigns: [{ family: 'WQ', affects: 'la lectura previa a pausar o reanudar', build: () => WQ.campaigns(['1']) }],
  write_campaign_changes: [{ family: 'WQ', affects: 'la comprobación antes de reanudar', build: (c) => WQ.campaignChanges(c.customerId, '1', c.fromLocal, c.toLocal) }],
  write_shared_sets: [{ family: 'WQ', affects: 'la comprobación de nuestras listas de negativas', build: (c) => WQ.sharedSets(c.customerId, [`customers/${c.customerId}/sharedSets/1`]) }],
  write_campaign_shared_sets: [{ family: 'WQ', affects: 'el vínculo lista-campaña', build: (c) => WQ.campaignSharedSets(c.customerId, [`customers/${c.customerId}/sharedSets/1`]) }],
  write_shared_criteria: [{ family: 'WQ', affects: 'deshacer negativas', build: (c) => WQ.sharedCriteria(c.customerId, [`customers/${c.customerId}/sharedCriteria/1~1`]) }],
  write_negative_lists: [{ family: 'WQ', affects: 'el límite de listas de negativas', build: () => WQ.negativeLists() }],
  write_ad_urls: [{ family: 'WQ', affects: 'las URL vigentes antes de pausar por página caída', build: () => WQ.adUrls('1') }]
};

/** Pone `LIMIT 1` (sustituye el LIMIT que ya tuviera). Puro; exportado para pruebas. */
export function withLimit1(gaql: string): string {
  const t = gaql.trim();
  return /\sLIMIT\s+\d+$/i.test(t) ? t.replace(/\sLIMIT\s+\d+$/i, ' LIMIT 1') : `${t} LIMIT 1`;
}

export type ProbeEntry = { id: string; key: QueryKey; family: ProbeFamily; affects: string; critical: boolean; target: 'mcc' | 'cuenta'; variant: CampaignDatesVariant | null; query: AdsQuery };

/** La lista de la sonda con parámetros de muestra (7 días cerrados en la zona de la cuenta). Exportado para pruebas. */
export function probeEntries(customerId: string, now: Date, timeZone = 'Europe/Madrid'): ProbeEntry[] {
  const today = zonedParts(now, timeZone).date;
  const ctx: ProbeCtx = { customerId, from: addDays(today, -7), to: addDays(today, -1), fromLocal: gaqlDateTime(new Date(now.getTime() - 86_400_000), timeZone), toLocal: gaqlDateTime(now, timeZone) };
  return (Object.entries(PROBES) as [QueryKey, ProbeDef[]][]).flatMap(([key, defs]) =>
    defs.map((d) => {
      const q = d.build(ctx);
      return { id: d.variant ? `${key}:${d.variant}` : key, key, family: d.family, affects: d.affects, critical: Boolean(d.critical), target: d.target ?? 'cuenta', variant: d.variant ?? null, query: { ...q, gaql: withLimit1(q.gaql) } };
    })
  );
}

/** `rows`: la consulta devolvió filas en alguna de las dos cuentas (su traductor está probado con datos reales).
 *  `second`: se volvió a probar en la segunda cuenta porque en la primera pasó sin filas (lote 3A, N4). */
export type CompatResult = { id: string; key: string; family: ProbeFamily; affects: string; critical: boolean; ok: boolean | null; rows: boolean; error: string | null; googleCode: string | null; second?: boolean };
export type CompatState = {
  /** Última vez que se guardó (al terminar o cada 10 consultas mientras corre). */
  at: string;
  startedAt?: string;
  by: string;
  apiVersion: string;
  mode: 'sim' | 'service_account';
  customerId: string;
  /** Lote 3A (N4): segunda cuenta (la de más gasto en Performance Max, o en Búsqueda si la primera es de PMax). */
  secondCustomerId?: string | null;
  /** false si el cupo cortó la sonda o aún está en marcha (lo que falta queda con ok = null). */
  complete: boolean;
  /** Lote 3A: true mientras el trabajo «ads.sonda» la está pasando (progreso guardado cada 10 consultas). */
  inProgress?: boolean;
  stoppedReason: string | null;
  queries: number;
  passed: number;
  failed: number;
  /** Variante de las fechas de campaña que pasó (la descarga diaria la prueba primero). */
  preferred: { campaign_dates: CampaignDatesVariant | null };
  results: CompatResult[];
};

/** Lo guardado (o null si nunca se pasó). La pantalla lo recibe tal cual: no lleva secretos. */
export function readCompat(state: unknown): CompatState | null {
  const c = (state as { compat?: unknown } | null | undefined)?.compat as CompatState | undefined;
  return c && typeof c === 'object' && Array.isArray(c.results) ? c : null;
}

/** La variante de las fechas que la descarga prueba primero: la que pasó en la sonda; sin sonda, `start_date`. */
export function preferredDatesVariant(state: unknown): CampaignDatesVariant {
  return readCompat(state)?.preferred?.campaign_dates === 'date_time' ? 'date_time' : 'date';
}

/** Resumen y variante preferida a partir de los resultados. Puro; exportado para pruebas. */
export function summarizeProbe(results: CompatResult[]): Pick<CompatState, 'queries' | 'passed' | 'failed' | 'preferred'> {
  const dates = (v: CampaignDatesVariant) => results.find((r) => r.id === `campaign_dates:${v}`)?.ok === true;
  return {
    queries: results.filter((r) => r.ok !== null).length,
    passed: results.filter((r) => r.ok === true).length,
    // 5 dic 2026: una consulta informativa rechazada (lib/ads/compat-info.ts) no es un fallo.
    failed: countedFailures(results).length,
    preferred: { campaign_dates: dates('date') ? 'date' : dates('date_time') ? 'date_time' : null }
  };
}

/** Lote 3A (N4): trabajo de la cola que pasa la sonda (600 s, un intento, clase de cupo «fondo»). */
export const PROBE_JOB = 'ads.sonda';
/** Cada cuántas consultas se guarda el progreso (si el trabajo agota su tiempo, lo hecho no se pierde). */
export const PROBE_SAVE_EVERY = 10;
const RESUME_MS = 24 * 3_600_000;

type ProbeTarget = { customerId: string; timeZone?: string };
type ProbeOpts = { by: string; now?: Date; signal?: AbortSignal; heartbeat?: () => Promise<void>; second?: ProbeTarget | null; timeZone?: string };

/**
 * Ejecuta la sonda y la guarda en `ads_settings.state.compat`. Un error de Google en una consulta se apunta literal y se
 * sigue con la siguiente; el cupo agotado para todo (lo que falta queda sin probar). Lote 3A (N4):
 *  - clase de cupo «fondo» (nunca se come la vigilancia de la mañana);
 *  - guarda el progreso cada 10 consultas y, si la anterior quedó a medias (tiempo o cupo) con la misma versión, modo y
 *    cuenta, hace de las últimas 24 h, sigue desde donde se quedó sin repetir lo ya probado;
 *  - lo que pasa sin filas en la primera cuenta se vuelve a probar en la segunda (otro tipo de campaña): «pasa, sin filas»
 *    solo queda cuando ninguna de las dos tenía datos, y entonces el traductor de esa consulta no está probado.
 */
export async function runCompatProbe(tenantId: string, conn: AdsConnection, customerId: string, opts: ProbeOpts = { by: 'sistema' }): Promise<CompatState> {
  const now = opts.now ?? new Date();
  const entries = probeEntries(customerId, now, opts.timeZone);
  const prev = readCompat((await getSettingsRow(tenantId))?.state);
  const label = formatCustomerId(customerId);
  const secondLabel = opts.second ? formatCustomerId(opts.second.customerId) : null;
  const resume =
    prev && !prev.complete && prev.apiVersion === conn.apiVersion && prev.mode === conn.mode && prev.customerId === label && (prev.secondCustomerId ?? null) === secondLabel && now.getTime() - Date.parse(prev.startedAt ?? prev.at) < RESUME_MS;
  // Un fallo de red sin código de Google (p. ej. de una sonda anterior cortada) no se da por hecho: se repite.
  const done = new Map<string, CompatResult>(resume ? prev.results.filter((r) => r.ok === true || (r.ok === false && r.googleCode)).map((r) => [r.id, r]) : []);
  const startedAt = resume ? (prev.startedAt ?? prev.at) : now.toISOString();
  const results = new Map<string, CompatResult>();
  let stoppedReason: string | null = null;
  let executed = 0;
  const snapshot = (inProgress: boolean): CompatState => {
    const list = entries.map((e) => results.get(e.id) ?? { id: e.id, key: e.key, family: e.family, affects: e.affects, critical: e.critical, ok: null, rows: false, error: null, googleCode: null });
    return {
      at: new Date().toISOString(),
      startedAt,
      by: opts.by.slice(0, 120),
      apiVersion: conn.apiVersion,
      // 'service_account' aquí quiere decir «conexión real» (también con «Conectar con Google»): la sonda distingue real o simulado.
      mode: conn.mode === 'sim' ? 'sim' : 'service_account',
      customerId: label,
      secondCustomerId: secondLabel,
      complete: !inProgress && !stoppedReason,
      inProgress,
      stoppedReason,
      ...summarizeProbe(list),
      results: list
    };
  };
  const save = async (inProgress: boolean) => {
    if (await getSettingsRow(tenantId)) await patchSettingsState(tenantId, { compat: snapshot(inProgress) });
  };
  const tick = async () => {
    executed++;
    if (executed % PROBE_SAVE_EVERY === 0) await save(true);
  };
  const quota = { now, signal: opts.signal, cls: 'fondo' as const, kind: 'sonda' as const };

  // Primera cuenta: todas las consultas.
  for (const e of entries) {
    await opts.heartbeat?.();
    const base = { id: e.id, key: e.key, family: e.family, affects: e.affects, critical: e.critical };
    const already = done.get(e.id);
    if (already) {
      results.set(e.id, already);
      continue;
    }
    if (stoppedReason || opts.signal?.aborted) continue;
    // 30 nov 2026: con «Conectar con Google» sin MCC principal todavía, lo que se pide a la MCC queda «sin comprobar»
    // (ok: null), nunca como un fallo falso.
    if (e.target === 'mcc' && !/^\d{10}$/.test(conn.mccId)) {
      results.set(e.id, { ...base, ok: null, rows: false, error: 'Sin MCC principal todavía (se pone sola al buscar las cuentas con «Conectar con Google»).', googleCode: null });
      continue;
    }
    try {
      const rows = await runQuery(conn, e.target === 'mcc' ? conn.mccId : customerId, e.query, quota);
      results.set(e.id, { ...base, ok: true, rows: rows.length > 0, error: null, googleCode: null });
    } catch (err) {
      if (err instanceof AdsApiError && (err.code === 'cupo_dia' || err.code === 'cupo_propio')) {
        stoppedReason = err.message;
        continue;
      }
      // Cortada por el tiempo máximo del trabajo: no es «falla» (queda sin probar y la reanudación la repite; revisor).
      if (opts.signal?.aborted) continue;
      if (!(err instanceof AdsApiError)) reportError({ source: 'ads', area: 'compat', tenantId, message: `Google Ads: error interno en la sonda («${e.id}»)`, error: err, severity: 'error' });
      results.set(e.id, { ...base, ok: false, rows: false, error: err instanceof AdsApiError ? err.message.slice(0, 500) : 'Error interno (detalle en el registro de errores).', googleCode: err instanceof AdsApiError ? err.googleCode : null });
    }
    await tick();
  }

  // Segunda cuenta: solo lo que pasó sin filas (cero operaciones de más si todo tenía datos).
  if (opts.second) {
    const secondQueries = probeEntries(opts.second.customerId, now, opts.second.timeZone ?? opts.timeZone);
    const byId = new Map(secondQueries.map((e) => [e.id, e]));
    for (const e of entries) {
      const r = results.get(e.id);
      if (!r || r.ok !== true || r.rows || r.second || e.target === 'mcc') continue;
      if (stoppedReason || opts.signal?.aborted) break;
      await opts.heartbeat?.();
      try {
        const rows = await runQuery(conn, opts.second.customerId, byId.get(e.id)!.query, quota);
        results.set(e.id, { ...r, rows: rows.length > 0, second: true });
      } catch (err) {
        if (err instanceof AdsApiError && (err.code === 'cupo_dia' || err.code === 'cupo_propio')) {
          stoppedReason = err.message;
          break;
        }
        if (opts.signal?.aborted) break;
        // Pasó en la primera: un fallo aquí (permiso, red) no la convierte en «falla»; sigue «sin filas».
        results.set(e.id, { ...r, second: true });
      }
      await tick();
    }
  }
  if (opts.signal?.aborted && !stoppedReason) stoppedReason = 'La sonda agotó su tiempo; sigue desde donde se quedó la próxima vez.';
  const state = snapshot(false);
  if (await getSettingsRow(tenantId)) await patchSettingsState(tenantId, { compat: state });
  return state;
}

/**
 * Las dos cuentas de la sonda: la de más gasto en Búsqueda (o la elegida) y la de más gasto en Performance Max (si la
 * primera es de PMax, la de más gasto en Búsqueda). Sin gasto aún (conexión recién hecha): la primera seguida o activa, sola.
 * P1-1 (revisión de la tanda 3): la segunda también se puede elegir (`secondAccountId`), para pasar la sonda contra las dos
 * cuentas del día 0 antes de seguirlas, cuando aún no hay gasto guardado.
 */
export async function pickProbeAccounts(tenantId: string, simulated: boolean, accountId: string | null, now = new Date(), secondAccountId: string | null = null): Promise<{ first: AdsAccount; second: AdsAccount | null } | null> {
  const all = (await listAccounts(tenantId, { simulated })).filter((a) => a.simulated === simulated);
  const usable = all.filter((a) => a.status === 'ENABLED').sort((a, b) => Number(b.tracked) - Number(a.tracked));
  const spend = await spendByChannel(tenantId, simulated, addDays(zonedParts(now, 'Europe/Madrid').date, -30));
  const top = (channel: string, not: string | null) =>
    [...spend]
      .filter((s) => s.channel === channel && s.accountId !== not && s.cost > 0)
      .sort((a, b) => b.cost - a.cost)
      .map((s) => all.find((a) => a.id === s.accountId))
      .find(Boolean) ?? null;
  const chosen = accountId ? (all.find((a) => a.id === accountId) ?? null) : null;
  if (accountId && !chosen) return null;
  const first = chosen ?? top('SEARCH', null) ?? usable[0] ?? null;
  if (!first) return null;
  if (secondAccountId) {
    const picked = all.find((a) => a.id === secondAccountId && a.id !== first.id) ?? null;
    if (!picked) return null;
    return { first, second: picked };
  }
  const second = top('PERFORMANCE_MAX', first.id) ?? top('SEARCH', first.id);
  return { first, second };
}

/**
 * Tras descubrir las cuentas: si nunca se pasó la sonda con esta versión de la API y este modo (o quedó a medias), se
 * encola el trabajo «ads.sonda» (lote 3A, N4: antes corría dentro de «descubrir»). Nunca lanza.
 */
export async function maybeProbeAfterDiscover(tenantId: string, conn: AdsConnection, accounts: number): Promise<boolean> {
  try {
    if (!accounts) return false;
    const prev = readCompat((await getSettingsRow(tenantId))?.state);
    if (prev && prev.apiVersion === conn.apiVersion && prev.mode === conn.mode && prev.complete) return false;
    const r = await enqueueJob({ tenantId, kind: PROBE_JOB, payload: { by: 'sistema (primera cuenta o versión nueva)' }, scopeType: 'cuenta', scopeId: null, priority: 7, dedupeKey: PROBE_JOB });
    return r.created;
  } catch (e) {
    reportError({ source: 'ads', area: 'compat', tenantId, message: 'Google Ads: no se pudo encolar la sonda de compatibilidad', error: e, severity: 'aviso' });
    return false;
  }
}

/**
 * Ejecuta la sonda (lo llama el trabajo «ads.sonda»; quien la pide ya comprobó el permiso). Contra la cuenta elegida o,
 * si no, la de más gasto en Búsqueda, y la de más gasto en PMax como segunda. Solo lectura.
 */
export async function runProbeNow(tenantId: string, accountId: string | null, by: string, ctx: { now?: Date; signal?: AbortSignal; heartbeat?: () => Promise<void>; secondAccountId?: string | null } = {}): Promise<{ ok: true; state: CompatState } | { ok: false; error: string }> {
  const { conn, reason } = await connectionFor(tenantId);
  if (!conn) return { ok: false, error: reason ?? 'Google Ads no está configurado.' };
  let pick = await pickProbeAccounts(tenantId, conn.mode === 'sim', accountId, ctx.now, ctx.secondAccountId ?? null);
  // Si la anterior quedó a medias, se sigue con las MISMAS cuentas aunque el gasto haya cambiado (revisor, 29 nov).
  const prev = readCompat((await getSettingsRow(tenantId))?.state);
  if (!accountId && prev && !prev.complete && prev.apiVersion === conn.apiVersion && prev.mode === conn.mode && Date.now() - Date.parse(prev.startedAt ?? prev.at) < RESUME_MS) {
    const accounts = await listAccounts(tenantId, { simulated: conn.mode === 'sim' });
    const byLabel = (label: string | null | undefined) => (label ? (accounts.find((a) => formatCustomerId(a.customerId) === label && a.status === 'ENABLED') ?? null) : null);
    const first = byLabel(prev.customerId);
    if (first) pick = { first, second: prev.secondCustomerId ? byLabel(prev.secondCustomerId) : null };
  }
  if (!pick) return { ok: false, error: 'No hay ninguna cuenta para la sonda: descarga antes la lista de cuentas de la MCC.' };
  const second = pick.second ? { customerId: pick.second.customerId, timeZone: pick.second.timeZone || undefined } : null;
  return { ok: true, state: await runCompatProbe(tenantId, conn, pick.first.customerId, { by, now: ctx.now, signal: ctx.signal, heartbeat: ctx.heartbeat, timeZone: pick.first.timeZone || undefined, second }) };
}

/**
 * «Pasar la sonda» desde Ajustes (quien llama ya comprobó el permiso admin): la encola. Un clic repetido justo después de
 * otra, o con una ya en cola o en marcha, no lanza otra (65-130 operaciones).
 */
export async function queueProbeNow(tenantId: string, accountId: string | null, by: string, secondAccountId: string | null = null): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const { conn, reason } = await connectionFor(tenantId);
  if (!conn) return { ok: false, error: reason ?? 'Google Ads no está configurado.' };
  const last = readCompat((await getSettingsRow(tenantId))?.state);
  if (last && !last.inProgress && last.complete && Date.now() - Date.parse(last.at) < 60_000) return { ok: false, error: 'La sonda se acaba de pasar: espera un minuto antes de repetirla.' };
  if (accountId) {
    const acc = await getAccount(tenantId, accountId);
    if (!acc || acc.simulated !== (conn.mode === 'sim')) return { ok: false, error: 'Esa cuenta no existe en el modo actual.' };
  }
  // P1-1: la segunda cuenta elegida, distinta de la primera y del modo actual (sin primera elegida no se puede fijar).
  if (secondAccountId) {
    if (!accountId) return { ok: false, error: 'Elige también la primera cuenta para fijar la segunda.' };
    if (secondAccountId === accountId) return { ok: false, error: 'La segunda cuenta tiene que ser distinta de la primera.' };
    const acc2 = await getAccount(tenantId, secondAccountId);
    if (!acc2 || acc2.simulated !== (conn.mode === 'sim')) return { ok: false, error: 'Esa segunda cuenta no existe en el modo actual.' };
  }
  const r = await enqueueJob({ tenantId, kind: PROBE_JOB, payload: { accountId, secondAccountId, by: by.slice(0, 120) }, scopeType: 'cuenta', scopeId: null, priority: 5, dedupeKey: PROBE_JOB });
  if (!r.created) return { ok: false, error: 'Ya hay una sonda en cola o en marcha: el resultado aparecerá aquí en unos minutos.' };
  return { ok: true, message: 'Sonda en cola: tarda unos minutos. Recarga la página para ver el progreso (se guarda cada 10 consultas).' };
}

/** Lo que enseña Ajustes: lo guardado de la última sonda (o null) y las consultas críticas en su versión mínima. */
export async function compatView(tenantId: string): Promise<CompatState | null> {
  return readCompat((await getSettingsRow(tenantId))?.state);
}

/** Lote 3A (R7): consultas críticas que hoy van con su versión mínima (clave → día del Pacífico en que la completa falló). */
export async function minimalQueriesView(tenantId: string): Promise<Record<string, string>> {
  const st = ((await getSettingsRow(tenantId))?.state ?? {}) as { minimalQueries?: Record<string, string> };
  return { ...(st.minimalQueries ?? {}) };
}
