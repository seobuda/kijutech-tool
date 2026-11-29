// Módulo Google Ads · estado de Smart Bidding (PUJ-01 del catálogo; mejora G3 de la revisión del 29 nov).
// Reglas puras, sin base de datos: lo comparten el diagnóstico (`observe` y la causa «smart_bidding» de
// lib/ads/diagnosis.ts) y los hallazgos (lib/ads/finding-rules.ts, `applyBiddingContext`), para que «aprendiendo»,
// «limitada» y «mal configurada» signifiquen lo mismo en todo el módulo.
//
// El estado (`campaign.bidding_strategy_system_status`) se descarga y se guarda cada día en ads_campaign_status_daily.

export type BiddingKind = 'aprendiendo' | 'limitada' | 'mal_configurada';
export type BiddingDay = { campaign: string; day: string; biddingStatus: string | null };

/**
 * Tipo de estado que importa para leer los datos. «limitada» es la del catálogo PUJ-01 (pocos datos, gasto de baja
 * prioridad, poco inventario); la limitación por presupuesto o por topes de CPC no cambia la lectura estadística y la
 * miran otras reglas (cuota perdida por presupuesto, PUJ-03).
 */
export function biddingKind(status: string | null | undefined): BiddingKind | null {
  const s = status ?? '';
  if (/MISCONFIGURED/.test(s)) return 'mal_configurada';
  if (/LEARNING/.test(s)) return 'aprendiendo';
  if (/LIMITED_BY_DATA|LIMITED_BY_LOW_PRIORITY|LIMITED_BY_INVENTORY|MULTIPLE_LIMITED/.test(s)) return 'limitada';
  return null;
}

/** ¿Aprende porque cambiaron las conversiones que persigue o sus ajustes? (refuerza una medición rota, no la debilita). */
export const learnsFromConversionChange = (status: string | null | undefined) => /LEARNING_CONVERSION/.test(status ?? '');

const STATUS_TEXT: Record<string, string> = {
  LEARNING_NEW: 'aprendiendo (estrategia nueva)',
  LEARNING_SETTING_CHANGE: 'aprendiendo tras un cambio de ajustes',
  LEARNING_BUDGET_CHANGE: 'aprendiendo tras un cambio de presupuesto',
  LEARNING_COMPOSITION_CHANGE: 'aprendiendo tras añadir o quitar campañas de la estrategia',
  LEARNING_CONVERSION_TYPE_CHANGE: 'aprendiendo tras cambiar las conversiones que persigue',
  LEARNING_CONVERSION_SETTING_CHANGE: 'aprendiendo tras cambiar los ajustes de conversión',
  MULTIPLE_LEARNING: 'aprendiendo (varias estrategias)',
  LIMITED_BY_DATA: 'limitada por pocos datos de conversión',
  LIMITED_BY_INVENTORY: 'limitada por poco inventario (pocas búsquedas)',
  LIMITED_BY_LOW_PRIORITY_SPEND: 'limitada (gasto de baja prioridad)',
  MULTIPLE_LIMITED: 'limitada (varias estrategias)',
  MISCONFIGURED_ZERO_ELIGIBILITY: 'mal configurada: no tiene nada que pueda publicarse',
  MISCONFIGURED_CONVERSION_TYPES: 'mal configurada: no tiene conversiones válidas que perseguir',
  MISCONFIGURED_CONVERSION_SETTINGS: 'mal configurada: ajustes de conversión incorrectos',
  MISCONFIGURED_SHARED_BUDGET: 'mal configurada: presupuesto compartido incompatible',
  MISCONFIGURED_STRATEGY_TYPE: 'mal configurada: tipo de estrategia no válido',
  MULTIPLE_MISCONFIGURED: 'mal configurada (varias estrategias)'
};

/** Texto para Eury (sin el código de Google, salvo si es uno que no conocemos). */
export function biddingStatusText(status: string | null | undefined): string {
  if (!status) return 'sin dato';
  if (STATUS_TEXT[status]) return STATUS_TEXT[status];
  const k = biddingKind(status);
  return k === 'aprendiendo' ? `aprendiendo (${status})` : k === 'limitada' ? `limitada (${status})` : k === 'mal_configurada' ? `mal configurada (${status})` : status;
}

export type BiddingSummary = {
  campaign: string;
  /** Último día guardado y su estado. */
  last: BiddingDay;
  kind: BiddingKind | null;
  /** Días guardados seguidos (hacia atrás desde el último) con un estado de aprendizaje. */
  learningDays: number;
  /** Primer día de la racha seguida del mismo tipo que el último (el último día si no es de ningún tipo). */
  since: string;
};

/** Resumen por campaña de sus días guardados: el último estado, desde cuándo y cuántos días lleva aprendiendo. */
export function summarizeBidding(rows: BiddingDay[]): Map<string, BiddingSummary> {
  const byCamp = new Map<string, BiddingDay[]>();
  // Los días sin estado (falló su consulta aislada, mejora D2) no cuentan: «sin dato» no es «ya no aprende» (revisor).
  for (const r of rows) if (r.biddingStatus) (byCamp.get(r.campaign) ?? byCamp.set(r.campaign, []).get(r.campaign)!).push(r);
  const out = new Map<string, BiddingSummary>();
  for (const [campaign, list] of byCamp) {
    list.sort((x, y) => x.day.localeCompare(y.day));
    const last = list[list.length - 1];
    if (!last) continue;
    const kind = biddingKind(last.biddingStatus);
    let learningDays = 0;
    for (let i = list.length - 1; i >= 0 && /LEARNING/.test(list[i].biddingStatus ?? ''); i--) learningDays++;
    let since = last.day;
    if (kind) for (let i = list.length - 1; i >= 0 && biddingKind(list[i].biddingStatus) === kind; i--) since = list[i].day;
    out.set(campaign, { campaign, last, kind, learningDays, since });
  }
  return out;
}

/** Observaciones PUJ-01 del catálogo: más de 21 días aprendiendo, mal configurada o limitada (el diagnóstico las cita). */
export function pujObservations(rows: BiddingDay[], name: (campaign: string) => string): string[] {
  const out: string[] = [];
  for (const s of summarizeBidding(rows).values()) {
    if (s.learningDays > 21) out.push(`PUJ-01 · «${name(s.campaign)}» lleva ${s.learningDays} días aprendiendo: revisa si le faltan conversiones o si se tocó demasiado.`);
    if (s.kind === 'mal_configurada') out.push(`PUJ-01 · «${name(s.campaign)}»: Smart Bidding mal configurado (${s.last.biddingStatus}).`);
    if (s.kind === 'limitada') out.push(`PUJ-01 · «${name(s.campaign)}»: estrategia limitada (${s.last.biddingStatus}).`);
  }
  return out;
}
