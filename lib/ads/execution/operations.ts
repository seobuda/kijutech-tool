// Módulo Google Ads · motor de ejecución (ADS-17-EXEC). Constructores de operaciones de la API v26 (formato JSON de la
// petición de mutación agrupada) y su LISTA BLANCA. Puro, sin dependencias de servidor.
//
// Los nombres de campos están escritos desde la documentación y SIN VERIFICAR con una cuenta real (verificar en v26):
// por eso cada operación lleva su forma (`OperationShape`) y el motor solo la deja en modo «api» si esa forma figura
// como verificada. Esta lista blanca es propia del motor: el cliente vivo (`lib/ads/client.ts`) aplica la suya, que hoy
// solo admite negativas y pausas, así que estas operaciones no podrían salir por él sin una decisión expresa.
import type { DayOfWeek, GeneratedOperation, GeoTargetType, MutateOperation, OperationShape } from '@/lib/ads/execution/contract';
import { DAYS_OF_WEEK } from '@/lib/ads/execution/contract';

export const MAX_EXEC_OPS = 200;
export const MAX_EXEC_CAMPAIGNS = 10;

const ID = /^\d{1,19}$/;
export const isNativeId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
export const isCustomerId = (v: unknown): v is string => typeof v === 'string' && /^\d{10}$/.test(v);

/** Importe en moneda → micros como texto (int64 en JSON). */
export function toMicros(amount: number): string {
  return String(Math.round(amount * 1_000_000));
}

const res = (customerId: string, kind: string, id: string) => `customers/${customerId}/${kind}/${id}`;

// --- Constructores -----------------------------------------------------------------------------------------------------

export const buildOp = {
  budgetAmount(customerId: string, budgetId: string, amount: number): GeneratedOperation {
    return { shape: 'presupuesto.importe', operation: { campaignBudgetOperation: { update: { resourceName: res(customerId, 'campaignBudgets', budgetId), amountMicros: toMicros(amount) }, updateMask: 'amountMicros' } } };
  },
  adGroupCpc(customerId: string, adGroupId: string, cpc: number): GeneratedOperation {
    return { shape: 'grupo.cpc', operation: { adGroupOperation: { update: { resourceName: res(customerId, 'adGroups', adGroupId), cpcBidMicros: toMicros(cpc) }, updateMask: 'cpcBidMicros' } } };
  },
  networks(customerId: string, campaignId: string, searchPartners: boolean, display: boolean): GeneratedOperation {
    return {
      shape: 'campana.redes',
      operation: {
        campaignOperation: {
          update: { resourceName: res(customerId, 'campaigns', campaignId), networkSettings: { targetSearchNetwork: searchPartners, targetContentNetwork: display } },
          updateMask: 'networkSettings.targetSearchNetwork,networkSettings.targetContentNetwork'
        }
      }
    };
  },
  geoType(customerId: string, campaignId: string, type: GeoTargetType): GeneratedOperation {
    return {
      shape: 'campana.tipo_geo',
      operation: { campaignOperation: { update: { resourceName: res(customerId, 'campaigns', campaignId), geoTargetTypeSetting: { positiveGeoTargetType: type } }, updateMask: 'geoTargetTypeSetting.positiveGeoTargetType' } }
    };
  },
  targetCpa(customerId: string, campaignId: string, strategy: 'MAXIMIZE_CONVERSIONS' | 'TARGET_CPA', amount: number): GeneratedOperation {
    const field = strategy === 'TARGET_CPA' ? 'targetCpa' : 'maximizeConversions';
    return {
      shape: 'campana.objetivo_cpa',
      operation: { campaignOperation: { update: { resourceName: res(customerId, 'campaigns', campaignId), [field]: { targetCpaMicros: toMicros(amount) } }, updateMask: `${field}.targetCpaMicros` } }
    };
  },
  locationCreate(customerId: string, campaignId: string, geoTargetConstantId: string): GeneratedOperation {
    return { shape: 'criterio.zona.crear', operation: { campaignCriterionOperation: { create: { campaign: res(customerId, 'campaigns', campaignId), location: { geoTargetConstant: `geoTargetConstants/${geoTargetConstantId}` } } } } };
  },
  criterionRemove(customerId: string, campaignId: string, criterionId: string, shape: 'criterio.zona.quitar' | 'criterio.horario.quitar'): GeneratedOperation {
    return { shape, operation: { campaignCriterionOperation: { remove: res(customerId, 'campaignCriteria', `${campaignId}~${criterionId}`) } } };
  },
  deviceModifier(customerId: string, campaignId: string, criterionId: string, bidModifier: number | null): GeneratedOperation {
    // Sin ajuste = 1 (neutro). −100 % = 0.
    return { shape: 'criterio.dispositivo.ajuste', operation: { campaignCriterionOperation: { update: { resourceName: res(customerId, 'campaignCriteria', `${campaignId}~${criterionId}`), bidModifier: bidModifier ?? 1 }, updateMask: 'bidModifier' } } };
  },
  scheduleCreate(customerId: string, campaignId: string, slot: { day: DayOfWeek; startHour: number; endHour: number; bidModifier: number | null }): GeneratedOperation {
    const create: Record<string, unknown> = {
      campaign: res(customerId, 'campaigns', campaignId),
      adSchedule: { dayOfWeek: slot.day, startHour: slot.startHour, startMinute: 'ZERO', endHour: slot.endHour, endMinute: 'ZERO' }
    };
    if (slot.bidModifier !== null) create.bidModifier = slot.bidModifier;
    return { shape: 'criterio.horario.crear', operation: { campaignCriterionOperation: { create } } };
  },
  conversionPrimary(customerId: string, conversionActionId: string, primary: boolean): GeneratedOperation {
    return { shape: 'conversion.principal', operation: { conversionActionOperation: { update: { resourceName: res(customerId, 'conversionActions', conversionActionId), primaryForGoal: primary }, updateMask: 'primaryForGoal' } } };
  },
  dataExclusion(customerId: string, campaignIds: string[], startDateTime: string, endDateTime: string): GeneratedOperation {
    return {
      shape: 'exclusion_datos.crear',
      operation: {
        biddingDataExclusionOperation: {
          create: { name: `[Kijutech] Exclusión ${startDateTime.slice(0, 10)}`, scope: 'CAMPAIGN', campaigns: campaignIds.map((id) => res(customerId, 'campaigns', id)), startDateTime, endDateTime }
        }
      }
    };
  }
};

// --- Lista blanca ------------------------------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const keysAre = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).length === keys.length && keys.every((k) => k in o);
const keysWithin = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const microsOk = (v: unknown) => typeof v === 'string' && /^\d{1,15}$/.test(v) && Number(v) > 0;
const DATE_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/**
 * Forma de una operación para ESA cuenta, o el motivo por el que no se admite. Solo reconoce exactamente lo que generan
 * los constructores de arriba: nada de crear campañas, anuncios, palabras clave, accesos ni subir conversiones.
 */
export function shapeOf(customerId: string, op: unknown): { shape: OperationShape } | { error: string } {
  if (!isCustomerId(customerId)) return { error: 'cuenta no válida' };
  if (!isObj(op) || Object.keys(op).length !== 1) return { error: 'operación no válida' };
  const [type] = Object.keys(op);
  const body = op[type];
  if (!isObj(body)) return { error: 'operación no válida' };
  const own = (kind: string, idRe = '\\d{1,19}') => new RegExp(`^customers/${customerId}/${kind}/${idRe}$`);
  const upd = (mask: string, keys: string[], resRe: RegExp) => {
    if (!keysAre(body, ['update', 'updateMask']) || body.updateMask !== mask) return null;
    const u = body.update;
    if (!isObj(u) || !keysAre(u, keys) || typeof u.resourceName !== 'string' || !resRe.test(u.resourceName)) return null;
    return u;
  };
  switch (type) {
    case 'campaignBudgetOperation': {
      const u = upd('amountMicros', ['resourceName', 'amountMicros'], own('campaignBudgets'));
      return u && microsOk(u.amountMicros) ? { shape: 'presupuesto.importe' } : { error: 'en presupuestos solo se cambia el importe' };
    }
    case 'adGroupOperation': {
      const u = upd('cpcBidMicros', ['resourceName', 'cpcBidMicros'], own('adGroups'));
      return u && microsOk(u.cpcBidMicros) ? { shape: 'grupo.cpc' } : { error: 'en grupos solo se cambia el CPC' };
    }
    case 'campaignOperation': {
      const camp = own('campaigns');
      const n = upd('networkSettings.targetSearchNetwork,networkSettings.targetContentNetwork', ['resourceName', 'networkSettings'], camp);
      if (n) {
        const ns = n.networkSettings;
        return isObj(ns) && keysAre(ns, ['targetSearchNetwork', 'targetContentNetwork']) && typeof ns.targetSearchNetwork === 'boolean' && typeof ns.targetContentNetwork === 'boolean'
          ? { shape: 'campana.redes' }
          : { error: 'redes mal formadas' };
      }
      const g = upd('geoTargetTypeSetting.positiveGeoTargetType', ['resourceName', 'geoTargetTypeSetting'], camp);
      if (g) {
        const s = g.geoTargetTypeSetting;
        return isObj(s) && keysAre(s, ['positiveGeoTargetType']) && (s.positiveGeoTargetType === 'PRESENCE' || s.positiveGeoTargetType === 'PRESENCE_OR_INTEREST') ? { shape: 'campana.tipo_geo' } : { error: 'tipo de zona no admitido' };
      }
      for (const field of ['maximizeConversions', 'targetCpa']) {
        const t = upd(`${field}.targetCpaMicros`, ['resourceName', field], camp);
        if (t) {
          const s = t[field];
          return isObj(s) && keysAre(s, ['targetCpaMicros']) && microsOk(s.targetCpaMicros) ? { shape: 'campana.objetivo_cpa' } : { error: 'objetivo de CPA mal formado' };
        }
      }
      return { error: 'en campañas solo se cambian redes, tipo de zona u objetivo de CPA' };
    }
    case 'campaignCriterionOperation': {
      const crit = own('campaignCriteria', '\\d{1,19}~\\d{1,19}');
      if (keysAre(body, ['remove'])) {
        if (typeof body.remove !== 'string' || !crit.test(body.remove)) return { error: 'solo se quita un criterio de esta cuenta' };
        // El motor marca con su forma si es zona u horario; aquí basta con que sea un criterio de la cuenta.
        return { shape: 'criterio.zona.quitar' };
      }
      if (keysAre(body, ['create'])) {
        const c = body.create;
        if (!isObj(c) || typeof c.campaign !== 'string' || !own('campaigns').test(c.campaign)) return { error: 'criterio de otra cuenta' };
        if ('location' in c) {
          const l = c.location;
          return keysAre(c, ['campaign', 'location']) && isObj(l) && keysAre(l, ['geoTargetConstant']) && typeof l.geoTargetConstant === 'string' && /^geoTargetConstants\/\d{1,12}$/.test(l.geoTargetConstant)
            ? { shape: 'criterio.zona.crear' }
            : { error: 'zona mal formada' };
        }
        if ('adSchedule' in c) {
          const a = c.adSchedule;
          if (!keysWithin(c, ['campaign', 'adSchedule', 'bidModifier']) || !isObj(a) || !keysAre(a, ['dayOfWeek', 'startHour', 'startMinute', 'endHour', 'endMinute'])) return { error: 'franja mal formada' };
          const okHours = Number.isInteger(a.startHour) && Number.isInteger(a.endHour) && (a.startHour as number) >= 0 && (a.endHour as number) <= 24 && (a.startHour as number) < (a.endHour as number);
          if (!okHours || a.startMinute !== 'ZERO' || a.endMinute !== 'ZERO' || !DAYS_OF_WEEK.includes(a.dayOfWeek as DayOfWeek)) return { error: 'franja mal formada' };
          if ('bidModifier' in c && !modifierOk(c.bidModifier)) return { error: 'ajuste de franja fuera de rango' };
          return { shape: 'criterio.horario.crear' };
        }
        return { error: 'solo se crean zonas o franjas' };
      }
      const u = upd('bidModifier', ['resourceName', 'bidModifier'], crit);
      return u && modifierOk(u.bidModifier) ? { shape: 'criterio.dispositivo.ajuste' } : { error: 'en criterios solo se cambia el ajuste de dispositivo' };
    }
    case 'conversionActionOperation': {
      const u = upd('primaryForGoal', ['resourceName', 'primaryForGoal'], own('conversionActions'));
      return u && typeof u.primaryForGoal === 'boolean' ? { shape: 'conversion.principal' } : { error: 'en conversiones solo se cambia si es principal' };
    }
    case 'biddingDataExclusionOperation': {
      const c = body.create;
      if (!keysAre(body, ['create']) || !isObj(c) || !keysAre(c, ['name', 'scope', 'campaigns', 'startDateTime', 'endDateTime'])) return { error: 'exclusión mal formada' };
      if (c.scope !== 'CAMPAIGN' || !Array.isArray(c.campaigns) || !c.campaigns.length || !c.campaigns.every((x) => typeof x === 'string' && own('campaigns').test(x))) return { error: 'la exclusión es solo de campañas de esta cuenta' };
      if (typeof c.startDateTime !== 'string' || typeof c.endDateTime !== 'string' || !DATE_TIME.test(c.startDateTime) || !DATE_TIME.test(c.endDateTime) || c.startDateTime >= c.endDateTime) return { error: 'fechas de la exclusión no válidas' };
      if (typeof c.name !== 'string' || !c.name.startsWith('[Kijutech] ')) return { error: 'la exclusión lleva el nombre de la herramienta' };
      return { shape: 'exclusion_datos.crear' };
    }
    default:
      return { error: `operación no permitida: ${type}` };
  }
}

/** Ajuste de puja admitido: 0 (−100 %) o entre 0,1 y 10 [rango de Google, sin verificar en v26]. */
export function modifierOk(v: unknown): boolean {
  return typeof v === 'number' && Number.isFinite(v) && (v === 0 || (v >= 0.1 && v <= 10));
}

/** Comprueba una lista entera: todas admitidas, de esta cuenta, dentro del máximo y sin repetir la misma operación. */
export function checkExecOperations(customerId: string, ops: MutateOperation[]): string | null {
  if (!isCustomerId(customerId)) return 'cuenta no válida';
  if (!Array.isArray(ops) || !ops.length) return 'sin operaciones';
  if (ops.length > MAX_EXEC_OPS) return `demasiadas operaciones (${ops.length})`;
  const seen = new Set<string>();
  for (const op of ops) {
    const r = shapeOf(customerId, op);
    if ('error' in r) return r.error;
    const key = JSON.stringify(op);
    if (seen.has(key)) return 'operación repetida';
    seen.add(key);
  }
  return null;
}
