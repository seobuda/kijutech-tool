// ADS-17-LAB · T26 rentabilidad por servicio (entrada manual). Puro: lo usan el servidor y las pruebas.
//
// La planificación (EST-03) deja «sin comprobar» la mezcla de servicios de valor distinto porque falta la economía por
// servicio. Aquí la persona apunta, por servicio, el ticket medio, el margen y la tasa de cierre (y, si quiere, sus
// leads y gasto del mes). Con eso:
//   valor de un lead  = ticket × margen × cierre
//   CPL de equilibrio = valor de un lead (por encima se pierde dinero)
//   CPL objetivo      = valor de un lead × (1 − reserva)   (la reserva es la parte del margen que se quiere conservar)
// y, si dos servicios de valor muy distinto comparten campaña, la señal «separar» (T26).
// Son cifras del cliente sin verificar: la pantalla lo dice. Nada se envía a Google Ads.

import { AdsLabError } from '@/lib/ads/lab/errors';
import { cleanText, labNumber } from '@/lib/ads/lab/experiments';

export const SERVICE_RULES = {
  maxServices: 30,
  nameMax: 80,
  defaultReservePct: 30,
  /** Dos servicios en la misma campaña cuyo valor por lead se lleva este factor o más: separar. */
  mixRatio: 2,
  /** «Justo»: CPL actual entre el objetivo y el de equilibrio. */
  maxCampaignsPerService: 20
} as const;

export type ServiceEconomics = {
  key: string;
  name: string;
  ticket: number;
  marginPct: number;
  closePct: number;
  campaignIds: string[];
  leadsMonth: number | null;
  spendMonth: number | null;
};
export type ServiceEconomicsSet = { services: ServiceEconomics[]; reservePct: number; updatedAt: string; updatedBy: number | null };

export type ServiceVerdict = 'rentable' | 'justo' | 'pierde' | 'sin_datos';
export type ServiceAnalysis = {
  key: string;
  name: string;
  valuePerLead: number;
  breakEvenCpl: number;
  targetCpl: number;
  currentCpl: number | null;
  /** Retorno sobre el gasto: (margen ganado − gasto) / gasto. */
  roi: number | null;
  verdict: ServiceVerdict;
  text: string;
};
export type ServiceMixSignal = { campaignId: string; services: string[]; ratio: number; text: string };
export type ServiceEconomicsAnalysis = { services: ServiceAnalysis[]; mix: ServiceMixSignal[]; reservePct: number; notes: string[] };

export type ServiceEconomicsInput = { reservePct?: unknown; services?: unknown };

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'servicio';

function num(v: unknown, label: string, min: number, max: number, optional: boolean): number | null {
  if (optional && (v === undefined || v === null || v === '')) return null;
  const n = labNumber(v);
  if (n === null) throw new AdsLabError(`Falta ${label}.`);
  if (n < min || n > max) throw new AdsLabError(`${label[0].toUpperCase()}${label.slice(1)} fuera de rango (${min}-${max.toLocaleString('es-ES')}).`);
  return n;
}

/** Valida la tabla de servicios. `campaigns` = campañas de la cuenta (null no comprueba, solo pruebas). */
export function buildServiceEconomics(input: ServiceEconomicsInput, ctx: { nowIso: string; userId: number | null; campaigns: Set<string> | null }): ServiceEconomicsSet {
  if (!input || typeof input !== 'object') throw new AdsLabError('Datos no válidos.');
  const rawReserve = input.reservePct === undefined || input.reservePct === null || input.reservePct === '' ? SERVICE_RULES.defaultReservePct : input.reservePct;
  const reservePct = num(rawReserve, 'la reserva de margen', 0, 90, false) as number;
  const list = Array.isArray(input.services) ? input.services : [];
  if (list.length > SERVICE_RULES.maxServices) throw new AdsLabError(`Como mucho ${SERVICE_RULES.maxServices} servicios.`);
  const keys = new Set<string>();
  const services: ServiceEconomics[] = list.map((raw, i) => {
    if (!raw || typeof raw !== 'object') throw new AdsLabError(`Servicio ${i + 1} no válido.`);
    const o = raw as Record<string, unknown>;
    const name = cleanText(o.name, SERVICE_RULES.nameMax);
    if (name.length < 2) throw new AdsLabError(`Al servicio ${i + 1} le falta el nombre.`);
    let key = slug(name);
    for (let n = 2; keys.has(key); n++) key = `${slug(name)}-${n}`;
    keys.add(key);
    const ids = Array.isArray(o.campaignIds) ? [...new Set(o.campaignIds.map((x) => String(x ?? '').trim()).filter(Boolean))] : [];
    if (ids.length > SERVICE_RULES.maxCampaignsPerService) throw new AdsLabError(`«${name}»: demasiadas campañas.`);
    for (const id of ids) {
      if (!/^\d{1,24}$/.test(id)) throw new AdsLabError(`«${name}»: campaña no válida.`);
      if (ctx.campaigns && !ctx.campaigns.has(id)) throw new AdsLabError(`«${name}»: esa campaña no es de esta cuenta.`);
    }
    const marginPct = num(o.marginPct, `el margen de «${name}»`, 0, 100, false) as number;
    const closePct = num(o.closePct, `la tasa de cierre de «${name}»`, 0, 100, false) as number;
    return {
      key,
      name,
      ticket: num(o.ticket, `el ticket medio de «${name}»`, 0, 10_000_000, false) as number,
      marginPct,
      closePct,
      campaignIds: ids,
      leadsMonth: num(o.leadsMonth, `los leads al mes de «${name}»`, 0, 1_000_000, true),
      spendMonth: num(o.spendMonth, `el gasto al mes de «${name}»`, 0, 100_000_000, true)
    };
  });
  return { services, reservePct, updatedAt: ctx.nowIso, updatedBy: ctx.userId };
}

const money = (v: number) => `${v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const r2 = (v: number) => Math.round(v * 100) / 100;

export function analyzeServiceEconomics(set: ServiceEconomicsSet, opts: { campaignNames?: Map<string, string> } = {}): ServiceEconomicsAnalysis {
  const services: ServiceAnalysis[] = set.services.map((s) => {
    const valuePerLead = (s.ticket * s.marginPct * s.closePct) / 10_000;
    const targetCpl = valuePerLead * (1 - set.reservePct / 100);
    const currentCpl = s.leadsMonth && s.leadsMonth > 0 && s.spendMonth !== null ? s.spendMonth / s.leadsMonth : null;
    const roi = s.spendMonth && s.spendMonth > 0 && s.leadsMonth !== null ? (s.leadsMonth * valuePerLead - s.spendMonth) / s.spendMonth : null;
    let verdict: ServiceVerdict = 'sin_datos';
    let text = `Puede pagar hasta ${money(targetCpl)} por lead (equilibrio ${money(valuePerLead)}).`;
    if (valuePerLead <= 0) text = 'Con margen o cierre a 0, ningún lead es rentable.';
    if (currentCpl !== null) {
      verdict = currentCpl <= targetCpl ? 'rentable' : currentCpl <= valuePerLead ? 'justo' : 'pierde';
      text =
        verdict === 'rentable'
          ? `CPL ${money(currentCpl)}, por debajo del objetivo (${money(targetCpl)}).`
          : verdict === 'justo'
            ? `CPL ${money(currentCpl)}: gana, pero por encima del objetivo (${money(targetCpl)}).`
            : `CPL ${money(currentCpl)}, por encima del equilibrio (${money(valuePerLead)}): pierde dinero.`;
    }
    return { key: s.key, name: s.name, valuePerLead: r2(valuePerLead), breakEvenCpl: r2(valuePerLead), targetCpl: r2(targetCpl), currentCpl: currentCpl === null ? null : r2(currentCpl), roi: roi === null ? null : Math.round(roi * 1000) / 1000, verdict, text };
  });

  const byKey = new Map(services.map((s) => [s.key, s]));
  const byCampaign = new Map<string, ServiceEconomics[]>();
  for (const s of set.services) for (const c of s.campaignIds) byCampaign.set(c, [...(byCampaign.get(c) ?? []), s]);
  const mix: ServiceMixSignal[] = [];
  for (const [campaignId, list] of byCampaign) {
    if (list.length < 2) continue;
    const values = list.map((s) => byKey.get(s.key)!.valuePerLead);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const ratio = min > 0 ? max / min : Infinity;
    if (ratio >= SERVICE_RULES.mixRatio) {
      const name = opts.campaignNames?.get(campaignId) ?? campaignId;
      mix.push({ campaignId, services: list.map((s) => s.name), ratio: Number.isFinite(ratio) ? Math.round(ratio * 10) / 10 : ratio, text: `«${name}» mezcla servicios cuyo lead vale ${Number.isFinite(ratio) ? `${Math.round(ratio * 10) / 10} veces` : 'muy'} distinto: separarlos para pujar por cada uno (T26).` });
    }
  }
  mix.sort((a, b) => b.ratio - a.ratio);
  const notes = ['Cifras apuntadas a mano (ticket, margen y cierre del cliente): sin verificar.'];
  if (set.services.some((s) => !s.campaignIds.length)) notes.push('Hay servicios sin campaña asignada: no entran en la comprobación de mezcla.');
  return { services, mix, reservePct: set.reservePct, notes };
}

/**
 * Contrato para la planificación: CPL objetivo por campaña (el más bajo de sus servicios, el prudente). Solo campañas con
 * al menos un servicio asignado; lo consume quien integre a través del núcleo.
 */
export function serviceCplCaps(set: ServiceEconomicsSet): Map<string, number> {
  const out = new Map<string, number>();
  const analysis = analyzeServiceEconomics(set);
  const byKey = new Map(analysis.services.map((s) => [s.key, s]));
  for (const s of set.services)
    for (const c of s.campaignIds) {
      const t = byKey.get(s.key)!.targetCpl;
      out.set(c, Math.min(out.get(c) ?? Infinity, t));
    }
  return out;
}
