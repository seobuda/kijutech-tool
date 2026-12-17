// Módulo Google Ads · transporte REST (ADS-17-TRANSPORT, 17 dic 2026). Foto de la cuenta para el motor de ejecución.
//
// Puro (sin red ni base de datos): el texto GAQL de las seis lecturas y la traducción ESTRICTA de sus filas a la
// `AccountSnapshot` de `lib/ads/execution/contract.ts`. Quien lee de verdad es `server.ts` (con `runQuery` del cliente).
//
// Regla: no se inventa nada. Un campo que el motor necesita y no llega, un recurso de otra cuenta, una franja con minutos
// que no caben en horas enteras o un id raro hacen fallar la foto entera con su motivo; nunca se rellena con un valor por
// defecto. Nombres de campos escritos desde la documentación de la API v26 [SIN VERIFICAR con una cuenta real: en
// REST/JSON algunos booleanos podrían omitirse cuando valen false; si pasa, la foto falla y se ve, no se adivina].
import type { AccountSnapshot, DayOfWeek, DeviceKind, ExecScope, GeoTargetType, SnapAdGroup, SnapBudget, SnapCampaign, SnapConversionAction } from '@/lib/ads/execution/contract';
import { DAYS_OF_WEEK } from '@/lib/ads/execution/contract';
import { isCustomerId, isNativeId } from '@/lib/ads/execution/operations';

export const SNAPSHOT_API_VERSION = 'v26';
/** Máximo de campañas que se leen de una vez cuando se acota la foto. */
export const SNAPSHOT_MAX_CAMPAIGN_FILTER = 50;
/** Tope de filas por lectura: por encima, la foto se rechaza (no se trunca en silencio). */
export const SNAPSHOT_MAX_ROWS = 20_000;

export type SnapshotPart = 'customer' | 'campaigns' | 'budgets' | 'criteria' | 'adGroups' | 'conversionActions';
export const SNAPSHOT_PARTS: readonly SnapshotPart[] = ['customer', 'campaigns', 'budgets', 'criteria', 'adGroups', 'conversionActions'];

/** Consulta de la foto: clave propia (no la responde el simulador) y texto GAQL. */
export type SnapshotQuery = { key: `exec_snapshot_${SnapshotPart}`; part: SnapshotPart; gaql: string };

export type SnapshotRows = Record<SnapshotPart, Record<string, unknown>[]>;

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const idList = (ids: readonly string[]) => {
  const clean = [...new Set(ids)];
  if (!clean.length || clean.length > SNAPSHOT_MAX_CAMPAIGN_FILTER || !clean.every(isNativeId)) throw new Error('Lista de campañas no válida para la foto');
  return clean.join(', ');
};

/**
 * Las consultas de la foto. `campaignIds` acota a esas campañas (y a sus grupos y criterios); sin él, toda la cuenta.
 * `budgetIds` (de la lectura de campañas) acota los presupuestos: se piden después de leer las campañas.
 */
export const SNAPSHOT_GAQL = {
  customer: (): SnapshotQuery => ({
    key: 'exec_snapshot_customer',
    part: 'customer',
    gaql: oneLine(`SELECT customer.resource_name, customer.id, customer.currency_code, customer.manager, customer.status FROM customer LIMIT 1`)
  }),
  campaigns: (campaignIds?: readonly string[]): SnapshotQuery => ({
    key: 'exec_snapshot_campaigns',
    part: 'campaigns',
    gaql: oneLine(`SELECT campaign.resource_name, campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type,
      campaign.bidding_strategy_type, campaign.bidding_strategy, campaign.campaign_budget,
      campaign.network_settings.target_google_search, campaign.network_settings.target_search_network,
      campaign.network_settings.target_content_network, campaign.geo_target_type_setting.positive_geo_target_type,
      campaign.target_cpa.target_cpa_micros, campaign.maximize_conversions.target_cpa_micros
      FROM campaign WHERE campaign.status != 'REMOVED'${campaignIds ? ` AND campaign.id IN (${idList(campaignIds)})` : ''}`)
  }),
  budgets: (budgetIds: readonly string[]): SnapshotQuery => ({
    key: 'exec_snapshot_budgets',
    part: 'budgets',
    gaql: oneLine(`SELECT campaign_budget.resource_name, campaign_budget.id, campaign_budget.amount_micros, campaign_budget.explicitly_shared,
      campaign_budget.status FROM campaign_budget WHERE campaign_budget.id IN (${idList(budgetIds)})`)
  }),
  criteria: (campaignIds?: readonly string[]): SnapshotQuery => ({
    key: 'exec_snapshot_criteria',
    part: 'criteria',
    gaql: oneLine(`SELECT campaign.id, campaign_criterion.resource_name, campaign_criterion.criterion_id, campaign_criterion.type,
      campaign_criterion.status, campaign_criterion.negative, campaign_criterion.bid_modifier,
      campaign_criterion.location.geo_target_constant, campaign_criterion.device.type,
      campaign_criterion.ad_schedule.day_of_week, campaign_criterion.ad_schedule.start_hour, campaign_criterion.ad_schedule.start_minute,
      campaign_criterion.ad_schedule.end_hour, campaign_criterion.ad_schedule.end_minute
      FROM campaign_criterion WHERE campaign_criterion.type IN ('LOCATION', 'DEVICE', 'AD_SCHEDULE')
      AND campaign_criterion.status != 'REMOVED' AND campaign_criterion.negative = FALSE AND campaign.status != 'REMOVED'${campaignIds ? ` AND campaign.id IN (${idList(campaignIds)})` : ''}`)
  }),
  adGroups: (campaignIds?: readonly string[]): SnapshotQuery => ({
    key: 'exec_snapshot_adGroups',
    part: 'adGroups',
    gaql: oneLine(`SELECT ad_group.resource_name, ad_group.id, ad_group.campaign, ad_group.name, ad_group.status, ad_group.cpc_bid_micros
      FROM ad_group WHERE ad_group.status != 'REMOVED' AND campaign.status != 'REMOVED'${campaignIds ? ` AND campaign.id IN (${idList(campaignIds)})` : ''}`)
  }),
  conversionActions: (): SnapshotQuery => ({
    key: 'exec_snapshot_conversionActions',
    part: 'conversionActions',
    gaql: oneLine(`SELECT conversion_action.resource_name, conversion_action.id, conversion_action.name, conversion_action.primary_for_goal,
      conversion_action.status FROM conversion_action WHERE conversion_action.status != 'REMOVED'`)
  })
};

// --- Traducción estricta -----------------------------------------------------------------------------------------------

/** Error de la foto: motivo en castellano para la persona (sin datos personales ni secretos). */
export class SnapshotError extends Error {
  constructor(
    readonly code: 'pertenencia' | 'dato_ausente' | 'dato_invalido' | 'no_representable' | 'cuenta_no_valida' | 'demasiadas_filas',
    message: string
  ) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const need = (o: Record<string, unknown> | null, field: string, where: string): unknown => {
  const v = o?.[field];
  if (v === undefined || v === null || v === '') throw new SnapshotError('dato_ausente', `Falta «${field}» en ${where}: no se completa la foto con suposiciones.`);
  return v;
};
const needBool = (o: Record<string, unknown> | null, field: string, where: string): boolean => {
  const v = need(o, field, where);
  if (typeof v !== 'boolean') throw new SnapshotError('dato_invalido', `«${field}» no es sí/no en ${where}.`);
  return v;
};
const needId = (o: Record<string, unknown> | null, field: string, where: string): string => {
  const v = String(need(o, field, where));
  if (!isNativeId(v)) throw new SnapshotError('dato_invalido', `Id no válido en ${where}.`);
  return v;
};
const needEnum = <T extends string>(o: Record<string, unknown> | null, field: string, where: string, allowed: readonly T[]): T => {
  const v = String(need(o, field, where));
  if (!allowed.includes(v as T)) throw new SnapshotError('dato_invalido', `Valor no previsto de «${field}» en ${where}.`);
  return v as T;
};
/** Micros (int64 como texto o número) → moneda. Ausente → null; presente y raro → error. */
const microsOpt = (v: unknown, where: string): number | null => {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v);
  if (!/^\d{1,18}$/.test(s)) throw new SnapshotError('dato_invalido', `Importe no válido en ${where}.`);
  return Number(s) / 1_000_000;
};
const modifierOpt = (v: unknown, where: string): number | null => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw new SnapshotError('dato_invalido', `Ajuste de puja no válido en ${where}.`);
  return v;
};

/** El recurso tiene que ser de ESTA cuenta (`customers/<id>/<tipo>/<…>`). */
function ownResource(customerId: string, value: unknown, kind: string, where: string): string {
  const s = String(value ?? '');
  const m = s.match(new RegExp(`^customers/(\\d{10})/${kind}/([\\d~]+)$`));
  if (!m) throw new SnapshotError('dato_invalido', `Recurso con forma no prevista en ${where}.`);
  if (m[1] !== customerId) throw new SnapshotError('pertenencia', `Google ha devuelto un recurso de otra cuenta en ${where}: se descarta la foto entera.`);
  return m[2];
}

const ENTITY_STATUS = ['ENABLED', 'PAUSED', 'REMOVED'] as const;
const CONVERSION_STATUS = ['ENABLED', 'REMOVED', 'HIDDEN'] as const;
const DEVICES: readonly DeviceKind[] = ['MOBILE', 'DESKTOP', 'TABLET', 'CONNECTED_TV'];
const GEO_TYPES: readonly GeoTargetType[] = ['PRESENCE', 'PRESENCE_OR_INTEREST'];

/** Ids de presupuesto que referencian las campañas leídas (para la segunda lectura). */
export function budgetIdsFromCampaignRows(customerId: string, rows: Record<string, unknown>[]): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    const c = obj(r.campaign);
    if (c?.campaignBudget) out.add(ownResource(customerId, c.campaignBudget, 'campaignBudgets', 'la campaña'));
  }
  return [...out];
}

export type ParsedCustomer = { customerId: string; currency: string };

export function parseCustomer(scope: ExecScope, rows: Record<string, unknown>[]): ParsedCustomer {
  if (rows.length !== 1) throw new SnapshotError('cuenta_no_valida', 'Google no ha devuelto la cuenta pedida.');
  const c = obj(rows[0].customer);
  const id = String(need(c, 'id', 'la cuenta'));
  if (id !== scope.customerId) throw new SnapshotError('pertenencia', 'La cuenta que responde Google no es la del cliente: se descarta la foto.');
  if (String(need(c, 'resourceName', 'la cuenta')) !== `customers/${scope.customerId}`) throw new SnapshotError('pertenencia', 'El recurso de la cuenta no es el del cliente: se descarta la foto.');
  if (needBool(c, 'manager', 'la cuenta')) throw new SnapshotError('cuenta_no_valida', 'Es una cuenta gestora (MCC): los cambios se hacen en la cuenta de anuncios, no aquí.');
  if (String(need(c, 'status', 'la cuenta')) !== 'ENABLED') throw new SnapshotError('cuenta_no_valida', 'La cuenta no está activa en Google Ads.');
  const currency = String(need(c, 'currencyCode', 'la cuenta'));
  if (!/^[A-Z]{3}$/.test(currency)) throw new SnapshotError('dato_invalido', 'Moneda de la cuenta no válida.');
  return { customerId: id, currency };
}

function parseCampaign(customerId: string, r: Record<string, unknown>): SnapCampaign {
  const c = obj(r.campaign);
  const where = 'una campaña';
  const id = needId(c, 'id', where);
  if (ownResource(customerId, need(c, 'resourceName', where), 'campaigns', where) !== id) throw new SnapshotError('dato_invalido', 'El id de la campaña no coincide con su recurso.');
  const biddingStrategyType = String(need(c, 'biddingStrategyType', where));
  const ns = obj(need(c, 'networkSettings', where));
  const geo = obj(c?.geoTargetTypeSetting);
  // Estrategia de cartera: el recurso también tiene que ser de esta cuenta.
  const portfolioStrategy = c?.biddingStrategy ? Boolean(ownResource(customerId, c.biddingStrategy, 'biddingStrategies', where)) : false;
  const targetCpa =
    biddingStrategyType === 'TARGET_CPA' ? microsOpt(obj(c?.targetCpa)?.targetCpaMicros, where) : biddingStrategyType === 'MAXIMIZE_CONVERSIONS' ? microsOpt(obj(c?.maximizeConversions)?.targetCpaMicros, where) : null;
  return {
    id,
    name: String(need(c, 'name', where)).slice(0, 255),
    status: needEnum(c, 'status', where, ENTITY_STATUS),
    channelType: String(need(c, 'advertisingChannelType', where)),
    biddingStrategyType,
    portfolioStrategy,
    budgetId: c?.campaignBudget ? ownResource(customerId, c.campaignBudget, 'campaignBudgets', where) : null,
    networks: { googleSearch: needBool(ns, 'targetGoogleSearch', where), searchPartners: needBool(ns, 'targetSearchNetwork', where), display: needBool(ns, 'targetContentNetwork', where) },
    geoTargetType: geo?.positiveGeoTargetType === undefined ? null : needEnum(geo, 'positiveGeoTargetType', where, GEO_TYPES),
    targetCpa: targetCpa && targetCpa > 0 ? targetCpa : null,
    locations: [],
    devices: [],
    schedule: []
  };
}

function hour(o: Record<string, unknown> | null, field: string, minuteField: string, where: string): number {
  const h = Number(need(o, field, where));
  if (!Number.isInteger(h) || h < 0 || h > 24) throw new SnapshotError('dato_invalido', `Hora no válida en ${where}.`);
  // Una franja con minutos (FIFTEEN, THIRTY…) no cabe en horas enteras: no se redondea.
  const minute = o?.[minuteField];
  if (minute !== undefined && minute !== 'ZERO') throw new SnapshotError('no_representable', `Hay una franja horaria con minutos en ${where}: el motor solo maneja horas enteras; revísala a mano.`);
  return h;
}

function attachCriterion(customerId: string, byId: Map<string, SnapCampaign>, r: Record<string, unknown>): void {
  const where = 'un criterio de campaña';
  const cc = obj(r.campaignCriterion);
  const campaignId = needId(obj(r.campaign), 'id', where);
  const camp = byId.get(campaignId);
  if (!camp) throw new SnapshotError('pertenencia', 'Un criterio apunta a una campaña que no está en la foto.');
  const criterionId = needId(cc, 'criterionId', where);
  if (ownResource(customerId, need(cc, 'resourceName', where), 'campaignCriteria', where) !== `${campaignId}~${criterionId}`) throw new SnapshotError('dato_invalido', 'El criterio no coincide con su recurso.');
  if (cc?.negative === true) throw new SnapshotError('dato_invalido', 'Ha llegado un criterio negativo que no se pidió.');
  const type = String(need(cc, 'type', where));
  if (type === 'LOCATION') {
    const gtc = String(need(obj(cc?.location), 'geoTargetConstant', where));
    const m = gtc.match(/^geoTargetConstants\/(\d{1,12})$/);
    if (!m) throw new SnapshotError('dato_invalido', 'Zona con forma no prevista.');
    camp.locations.push({ criterionId, geoTargetConstantId: m[1] });
  } else if (type === 'DEVICE') {
    camp.devices.push({ criterionId, device: needEnum(obj(cc?.device), 'type', where, DEVICES), bidModifier: modifierOpt(cc?.bidModifier, where) });
  } else if (type === 'AD_SCHEDULE') {
    const a = obj(need(cc, 'adSchedule', where));
    const startHour = hour(a, 'startHour', 'startMinute', where);
    const endHour = hour(a, 'endHour', 'endMinute', where);
    if (startHour >= endHour) throw new SnapshotError('dato_invalido', 'Franja horaria con el fin antes del inicio.');
    camp.schedule.push({ criterionId, day: needEnum(a, 'dayOfWeek', where, DAYS_OF_WEEK as readonly DayOfWeek[]), startHour, endHour, bidModifier: modifierOpt(cc?.bidModifier, where) });
  } else throw new SnapshotError('dato_invalido', 'Tipo de criterio no pedido.');
}

function parseAdGroup(customerId: string, campaignIds: Set<string>, r: Record<string, unknown>): SnapAdGroup {
  const where = 'un grupo de anuncios';
  const g = obj(r.adGroup);
  const id = needId(g, 'id', where);
  if (ownResource(customerId, need(g, 'resourceName', where), 'adGroups', where) !== id) throw new SnapshotError('dato_invalido', 'El id del grupo no coincide con su recurso.');
  const campaignId = ownResource(customerId, need(g, 'campaign', where), 'campaigns', where);
  if (!campaignIds.has(campaignId)) throw new SnapshotError('pertenencia', 'Un grupo apunta a una campaña que no está en la foto.');
  return { id, campaignId, name: String(need(g, 'name', where)).slice(0, 255), status: needEnum(g, 'status', where, ENTITY_STATUS), cpcBid: microsOpt(g?.cpcBidMicros, where) };
}

function parseConversion(customerId: string, r: Record<string, unknown>): SnapConversionAction {
  const where = 'una acción de conversión';
  const c = obj(r.conversionAction);
  const id = needId(c, 'id', where);
  if (ownResource(customerId, need(c, 'resourceName', where), 'conversionActions', where) !== id) throw new SnapshotError('dato_invalido', 'El id de la conversión no coincide con su recurso.');
  return { id, name: String(need(c, 'name', where)).slice(0, 255), primaryForGoal: needBool(c, 'primaryForGoal', where), status: needEnum(c, 'status', where, CONVERSION_STATUS) };
}

function parseBudget(customerId: string, campaigns: SnapCampaign[], r: Record<string, unknown>): SnapBudget {
  const where = 'un presupuesto';
  const b = obj(r.campaignBudget);
  const id = needId(b, 'id', where);
  if (ownResource(customerId, need(b, 'resourceName', where), 'campaignBudgets', where) !== id) throw new SnapshotError('dato_invalido', 'El id del presupuesto no coincide con su recurso.');
  const amount = microsOpt(need(b, 'amountMicros', where), where);
  if (amount === null || amount <= 0) throw new SnapshotError('dato_invalido', 'Presupuesto sin importe.');
  return { id, amount, shared: needBool(b, 'explicitlyShared', where), campaignIds: campaigns.filter((c) => c.budgetId === id).map((c) => c.id) };
}

/**
 * Traduce las filas a la foto del contrato. Lanza `SnapshotError` ante cualquier dato ausente, raro o ajeno a la cuenta.
 * `live` = true solo si las filas llegaron en vivo de la API (no simuladas ni reconstruidas).
 */
export function parseSnapshot(scope: ExecScope, rows: SnapshotRows, opts: { now: Date; live: boolean }): AccountSnapshot {
  if (!isCustomerId(scope.customerId)) throw new SnapshotError('cuenta_no_valida', 'El id de la cuenta de Google Ads no es válido.');
  for (const part of SNAPSHOT_PARTS) {
    if (!Array.isArray(rows[part])) throw new SnapshotError('dato_ausente', `Falta la lectura «${part}».`);
    if (rows[part].length > SNAPSHOT_MAX_ROWS) throw new SnapshotError('demasiadas_filas', 'La cuenta es demasiado grande para una foto completa: acótala a unas campañas.');
  }
  const customer = parseCustomer(scope, rows.customer);
  const campaigns = rows.campaigns.map((r) => parseCampaign(scope.customerId, r));
  const byId = new Map(campaigns.map((c) => [c.id, c]));
  if (byId.size !== campaigns.length) throw new SnapshotError('dato_invalido', 'Campaña repetida en la respuesta.');
  for (const r of rows.criteria) attachCriterion(scope.customerId, byId, r);
  const budgets = rows.budgets.map((r) => parseBudget(scope.customerId, campaigns, r));
  for (const c of campaigns) if (c.budgetId && !budgets.some((b) => b.id === c.budgetId)) throw new SnapshotError('dato_ausente', `Falta el presupuesto de la campaña «${c.name}».`);
  const adGroups = rows.adGroups.map((r) => parseAdGroup(scope.customerId, new Set(byId.keys()), r));
  const conversionActions = rows.conversionActions.map((r) => parseConversion(scope.customerId, r));
  return { customerId: customer.customerId, currency: customer.currency, capturedAt: opts.now.toISOString(), live: opts.live, campaigns, budgets, adGroups, conversionActions };
}
