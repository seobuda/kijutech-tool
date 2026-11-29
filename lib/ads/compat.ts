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
import { AdsApiError, runQuery, type AdsConnection } from '@/lib/ads/client';
import { AQ } from '@/lib/ads/audit-queries';
import { DQ } from '@/lib/ads/diagnosis-queries';
import { PQ } from '@/lib/ads/plan-queries';
import { Q, QUERY_SOURCE, type AdsQuery, type CampaignDatesVariant, type QueryKey } from '@/lib/ads/queries';
import { addDays, formatCustomerId, gaqlDateTime, SOURCE_LABEL, zonedParts } from '@/lib/ads/rules';
import { SQ } from '@/lib/ads/signal-queries';
import { TQ } from '@/lib/ads/term-queries';
import { WQ } from '@/lib/ads/write-queries';
import { getAccount, getSettingsRow, listAccounts } from '@/lib/ads/store';
import { connectionFor } from '@/lib/ads/settings';
import { patchSettingsState } from '@/lib/ads/findings-store';
import { reportError } from '@/lib/core/errors';

export type ProbeFamily = 'Q' | 'AQ' | 'TQ' | 'SQ' | 'PQ' | 'DQ' | 'WQ';
type ProbeCtx = { customerId: string; from: string; to: string; fromLocal: string; toLocal: string };
type ProbeDef = { family: ProbeFamily; affects: string; critical?: boolean; target?: 'mcc'; variant?: CampaignDatesVariant; build: (c: ProbeCtx) => AdsQuery };

const daily = (key: keyof typeof QUERY_SOURCE) => `toda la fuente «${SOURCE_LABEL[QUERY_SOURCE[key]]}» (sus reglas quedan «no comprobado»)`;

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
    { family: 'Q', variant: 'date', affects: 'fechas de inicio y fin (si las dos variantes fallan, la regla de lanzamiento queda «no comprobada»)', build: () => Q.campaignDates('date') },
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
  plan_bid_caps: [{ family: 'PQ', affects: 'topes de CPC de cartera', build: () => PQ.bidCaps() }],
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

export type CompatResult = { id: string; key: string; family: ProbeFamily; affects: string; critical: boolean; ok: boolean | null; rows: boolean; error: string | null; googleCode: string | null };
export type CompatState = {
  at: string;
  by: string;
  apiVersion: string;
  mode: 'sim' | 'service_account';
  customerId: string;
  /** false si el cupo cortó la sonda (lo que falta queda con ok = null). */
  complete: boolean;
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
    failed: results.filter((r) => r.ok === false).length,
    preferred: { campaign_dates: dates('date') ? 'date' : dates('date_time') ? 'date_time' : null }
  };
}

/**
 * Ejecuta la sonda contra una cuenta y la guarda en `ads_settings.state.compat`. Un error de Google en una consulta se
 * apunta literal y se sigue con la siguiente; el cupo agotado para todo (lo que falta queda sin probar).
 */
export async function runCompatProbe(tenantId: string, conn: AdsConnection, customerId: string, opts: { by: string; now?: Date; signal?: AbortSignal; timeZone?: string; heartbeat?: () => Promise<void> } = { by: 'sistema' }): Promise<CompatState> {
  const now = opts.now ?? new Date();
  const results: CompatResult[] = [];
  let stoppedReason: string | null = null;
  for (const e of probeEntries(customerId, now, opts.timeZone)) {
    // Dentro del trabajo «descubrir», el latido evita que la cola lo dé por colgado (revisor, 29 nov).
    await opts.heartbeat?.();
    const base = { id: e.id, key: e.key, family: e.family, affects: e.affects, critical: e.critical };
    if (stoppedReason) {
      results.push({ ...base, ok: null, rows: false, error: null, googleCode: null });
      continue;
    }
    try {
      const rows = await runQuery(conn, e.target === 'mcc' ? conn.mccId : customerId, e.query, { now, signal: opts.signal });
      results.push({ ...base, ok: true, rows: rows.length > 0, error: null, googleCode: null });
    } catch (err) {
      if (err instanceof AdsApiError && (err.code === 'cupo_dia' || err.code === 'cupo_propio')) {
        stoppedReason = err.message;
        results.push({ ...base, ok: null, rows: false, error: null, googleCode: null });
        continue;
      }
      if (!(err instanceof AdsApiError)) reportError({ source: 'ads', area: 'compat', tenantId, message: `Google Ads: error interno en la sonda («${e.id}»)`, error: err, severity: 'error' });
      results.push({ ...base, ok: false, rows: false, error: err instanceof AdsApiError ? err.message.slice(0, 500) : 'Error interno (detalle en el registro de errores).', googleCode: err instanceof AdsApiError ? err.googleCode : null });
    }
  }
  const state: CompatState = { at: now.toISOString(), by: opts.by.slice(0, 120), apiVersion: conn.apiVersion, mode: conn.mode, customerId: formatCustomerId(customerId), complete: !stoppedReason, stoppedReason, ...summarizeProbe(results), results };
  if (await getSettingsRow(tenantId)) await patchSettingsState(tenantId, { compat: state });
  return state;
}

/**
 * Tras descubrir las cuentas: si nunca se pasó la sonda con esta versión de la API y este modo, se pasa contra la primera
 * cuenta. Nunca lanza: un fallo interno va al registro de errores y el descubrimiento sigue.
 */
export async function maybeProbeAfterDiscover(tenantId: string, conn: AdsConnection, customerIds: string[], ctx: { now?: Date; signal?: AbortSignal; heartbeat?: () => Promise<void> } = {}): Promise<CompatState | null> {
  try {
    if (!customerIds.length) return null;
    const prev = readCompat((await getSettingsRow(tenantId))?.state);
    if (prev && prev.apiVersion === conn.apiVersion && prev.mode === conn.mode && prev.complete) return null;
    return await runCompatProbe(tenantId, conn, customerIds[0], { by: 'sistema (primera cuenta o versión nueva)', now: ctx.now, signal: ctx.signal, heartbeat: ctx.heartbeat });
  } catch (e) {
    reportError({ source: 'ads', area: 'compat', tenantId, message: 'Google Ads: no se pudo pasar la sonda de compatibilidad', error: e, severity: 'aviso' });
    return null;
  }
}

/**
 * «Pasar la sonda» desde Ajustes (quien llama ya comprobó el permiso admin). Contra la cuenta elegida o, si no, la primera
 * seguida del modo actual (simuladas en «SIM», reales con la clave). Solo lectura.
 */
export async function runProbeNow(tenantId: string, accountId: string | null, by: string): Promise<{ ok: true; state: CompatState } | { ok: false; error: string }> {
  const { conn, reason } = await connectionFor(tenantId);
  if (!conn) return { ok: false, error: reason ?? 'Google Ads no está configurado.' };
  // Un clic repetido (o mientras corre otra) no lanza una segunda sonda de ~65 operaciones (revisor, 29 nov).
  const last = readCompat((await getSettingsRow(tenantId))?.state);
  if (last && Date.now() - Date.parse(last.at) < 60_000) return { ok: false, error: 'La sonda se acaba de pasar: espera un minuto antes de repetirla.' };
  const simulated = conn.mode === 'sim';
  const acc = accountId
    ? await getAccount(tenantId, accountId)
    : ((await listAccounts(tenantId, { simulated })).sort((a, b) => Number(b.tracked) - Number(a.tracked))[0] ?? null);
  if (!acc || acc.simulated !== simulated) return { ok: false, error: 'No hay ninguna cuenta para la sonda: descarga antes la lista de cuentas de la MCC.' };
  return { ok: true, state: await runCompatProbe(tenantId, conn, acc.customerId, { by, timeZone: acc.timeZone || undefined }) };
}

/** Lo que enseña Ajustes: lo guardado de la última sonda (o null). */
export async function compatView(tenantId: string): Promise<CompatState | null> {
  return readCompat((await getSettingsRow(tenantId))?.state);
}
