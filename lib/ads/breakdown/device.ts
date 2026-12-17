// Google Ads · Datos → tabla por dispositivo (ADS-17-DATOS18, T36). Puro: sin base de datos ni red; sirve en servidor y en
// el navegador. Sale de `ads_daily_segment` (campaña × dispositivo × red por día, lo que ya descarga el detalle): no se pide
// nada a Google. Describe, no recomienda: la marca de «CPL alto frente al resto» usa la regla de evidencia de T36 (≥ 10
// conversiones en el dispositivo y en el resto, intervalos de la tasa sin solaparse y CPL > 1,5 × el del resto) y nunca
// propone un ajuste de puja.
import { num } from '@/lib/ads/format';

export const DEVICE_ORDER = ['MOBILE', 'DESKTOP', 'TABLET', 'CONNECTED_TV', 'OTHER', 'UNKNOWN'] as const;
export const DEVICE_LABEL: Record<string, string> = { MOBILE: 'Móvil', DESKTOP: 'Ordenador', TABLET: 'Tableta', CONNECTED_TV: 'Televisión', OTHER: 'Otros', UNKNOWN: 'Desconocido' };

/** Filtro de red: grupos legibles de `segments.ad_network_type`. */
export type NetworkFilter = 'todas' | 'busqueda' | 'socios' | 'display' | 'youtube' | 'otras';
export const NETWORK_FILTERS: { key: NetworkFilter; label: string }[] = [
  { key: 'todas', label: 'Todas las redes' },
  { key: 'busqueda', label: 'Búsqueda' },
  { key: 'socios', label: 'Socios de búsqueda' },
  { key: 'display', label: 'Display' },
  { key: 'youtube', label: 'YouTube' },
  { key: 'otras', label: 'Otras' }
];

export function networkGroup(network: string): Exclude<NetworkFilter, 'todas'> {
  if (network === 'SEARCH') return 'busqueda';
  if (network === 'SEARCH_PARTNERS') return 'socios';
  if (network === 'CONTENT') return 'display';
  if (network.startsWith('YOUTUBE')) return 'youtube';
  return 'otras';
}

/** Una fila agregada del periodo: dispositivo × red (la página la manda al navegador; sin identificadores de cuenta). */
export type DeviceFact = { device: string; network: string; impressions: number; clicks: number; cost: number; conversions: number };

export type DeviceEvidence =
  | { kind: 'cpl_alto'; ratio: number }
  | { kind: 'sin_diferencia' }
  | { kind: 'pocas_conversiones'; min: number }
  | { kind: 'sin_resto' };

export type DeviceRow = {
  device: string;
  label: string;
  impressions: number;
  clicks: number;
  cost: number;
  conversions: number;
  ctr: number | null;
  cpc: number | null;
  convRate: number | null;
  /** null con gasto y sin conversiones: lo dice `noConvSpend`. */
  cpl: number | null;
  costShare: number | null;
  convShare: number | null;
  noConvSpend: boolean;
  evidence: DeviceEvidence;
};

export type DeviceTable = { rows: DeviceRow[]; total: Omit<DeviceRow, 'device' | 'label' | 'evidence' | 'costShare' | 'convShare'> | null; networks: Exclude<NetworkFilter, 'todas'>[] };

/** Mínimo de conversiones (en el dispositivo y en el resto) para comparar CPL (regla de T36). */
export const DEVICE_MIN_CONV = 10;
/** El CPL del dispositivo tiene que pasar de este múltiplo del resto (regla de T36). */
export const DEVICE_CPL_RATIO = 1.5;

const div = (a: number, b: number) => (b > 0 ? a / b : null);
const clean = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);

/** Intervalo de Wilson al 95 % de una proporción (conversiones ÷ clics, acotada a 1). */
export function wilson(successes: number, trials: number, z = 1.96): [number, number] | null {
  if (!(trials > 0)) return null;
  const p = Math.min(1, Math.max(0, successes / trials));
  const z2 = z * z;
  const den = 1 + z2 / trials;
  const centre = (p + z2 / (2 * trials)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials))) / den;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** Regla de T36 para un dispositivo frente a la suma del resto. */
export function deviceEvidence(dev: { clicks: number; cost: number; conversions: number }, rest: { clicks: number; cost: number; conversions: number }): DeviceEvidence {
  if (!(rest.clicks > 0) && !(rest.cost > 0)) return { kind: 'sin_resto' };
  const min = Math.min(dev.conversions, rest.conversions);
  if (min < DEVICE_MIN_CONV) return { kind: 'pocas_conversiones', min };
  const a = wilson(dev.conversions, dev.clicks);
  const b = wilson(rest.conversions, rest.clicks);
  const cplDev = div(dev.cost, dev.conversions);
  const cplRest = div(rest.cost, rest.conversions);
  if (!a || !b || cplDev === null || cplRest === null || cplRest <= 0) return { kind: 'sin_diferencia' };
  const separated = a[1] < b[0] || b[1] < a[0];
  const ratio = cplDev / cplRest;
  return separated && ratio > DEVICE_CPL_RATIO ? { kind: 'cpl_alto', ratio } : { kind: 'sin_diferencia' };
}

/** Agrupa por dispositivo con el filtro de red. Las cifras no se reparten: cada fila es lo que dio Google para ese segmento. */
export function buildDeviceTable(facts: DeviceFact[], filter: NetworkFilter = 'todas'): DeviceTable {
  const networks = [...new Set(facts.map((f) => networkGroup(f.network)))].sort((x, y) => NETWORK_FILTERS.findIndex((n) => n.key === x) - NETWORK_FILTERS.findIndex((n) => n.key === y));
  const by = new Map<string, { impressions: number; clicks: number; cost: number; conversions: number }>();
  for (const f of facts) {
    if (filter !== 'todas' && networkGroup(f.network) !== filter) continue;
    const k = (DEVICE_ORDER as readonly string[]).includes(f.device) ? f.device : 'OTHER';
    const s = by.get(k) ?? { impressions: 0, clicks: 0, cost: 0, conversions: 0 };
    s.impressions += clean(f.impressions);
    s.clicks += clean(f.clicks);
    s.cost += clean(f.cost);
    s.conversions += clean(f.conversions);
    by.set(k, s);
  }
  const sum = [...by.values()].reduce((a, s) => ({ impressions: a.impressions + s.impressions, clicks: a.clicks + s.clicks, cost: a.cost + s.cost, conversions: a.conversions + s.conversions }), { impressions: 0, clicks: 0, cost: 0, conversions: 0 });
  const derive = (s: typeof sum) => ({
    ...s,
    ctr: div(s.clicks, s.impressions),
    cpc: div(s.cost, s.clicks),
    convRate: div(s.conversions, s.clicks),
    cpl: div(s.cost, s.conversions),
    noConvSpend: s.cost > 0 && s.conversions <= 0
  });
  const rows: DeviceRow[] = DEVICE_ORDER.filter((d) => by.has(d)).map((d) => {
    const s = by.get(d)!;
    const rest = { clicks: sum.clicks - s.clicks, cost: sum.cost - s.cost, conversions: sum.conversions - s.conversions };
    return { device: d, label: DEVICE_LABEL[d] ?? d, ...derive(s), costShare: div(s.cost, sum.cost), convShare: div(s.conversions, sum.conversions), evidence: deviceEvidence(s, rest) };
  });
  return { rows, total: rows.length ? derive(sum) : null, networks };
}

/** Cobertura del desglose frente a la descarga diaria del mismo periodo y campaña. */
export type DeviceCoverage = {
  days: number;
  daysWithData: number;
  /** Primer y último día que la descarga de dispositivos dio por bueno (null: nunca corrió). */
  since: string | null;
  lastOk: string | null;
  /** Gasto del desglose y de la descarga diaria en los días que tienen desglose. */
  segmentCost: number;
  dailyCost: number;
  /** El desglose cuadra con el diario (diferencia ≤ 2 % o ≤ 1 unidad). null: no hay con qué comparar. */
  matches: boolean | null;
  error: string | null;
};

export function deviceCoverage(o: { from: string; to: string; since: string | null; lastOk: string | null; segmentByDay: { day: string; cost: number }[]; dailyByDay: { day: string; cost: number }[]; error?: string | null }): DeviceCoverage {
  const days = spanDays(o.from, o.to);
  const segDays = new Set(o.segmentByDay.filter((r) => r.day >= o.from && r.day <= o.to).map((r) => r.day));
  const segmentCost = o.segmentByDay.filter((r) => segDays.has(r.day)).reduce((a, r) => a + clean(r.cost), 0);
  const dailyCost = o.dailyByDay.filter((r) => segDays.has(r.day)).reduce((a, r) => a + clean(r.cost), 0);
  const diff = Math.abs(segmentCost - dailyCost);
  const matches = segDays.size === 0 || dailyCost <= 0 ? null : diff <= 1 || diff / dailyCost <= 0.02;
  return { days, daysWithData: segDays.size, since: o.since, lastOk: o.lastOk, segmentCost, dailyCost, matches, error: o.error ?? null };
}

/** Días entre dos fechas YYYY-MM-DD, ambos incluidos (0 si están al revés o no son fechas). */
export function spanDays(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

export const DEVICE_CSV_HEADERS = ['Dispositivo', 'Impresiones', 'Clics', 'CTR', 'Gasto', 'CPC', 'Conversiones', 'Tasa de conversión', 'CPL', '% del gasto', '% de las conversiones', 'Evidencia T36'];
export const DEVICE_CSV_DECIMALS = [0, 0, 0, 4, 2, 2, 2, 4, 2, 4, 4, 0];

export function evidenceText(e: DeviceEvidence): string {
  if (e.kind === 'cpl_alto') return `CPL ${num(e.ratio, 1)} × el resto`;
  if (e.kind === 'pocas_conversiones') return `pocas conversiones (mín. ${DEVICE_MIN_CONV})`;
  if (e.kind === 'sin_resto') return 'sin otro dispositivo';
  return 'sin diferencia clara';
}

export function deviceCsvRows(t: DeviceTable): (string | number | null)[][] {
  const out: (string | number | null)[][] = t.rows.map((r) => [r.label, r.impressions, r.clicks, r.ctr, r.cost, r.cpc, r.conversions, r.convRate, r.cpl, r.costShare, r.convShare, evidenceText(r.evidence)]);
  if (t.total) out.push(['Total', t.total.impressions, t.total.clicks, t.total.ctr, t.total.cost, t.total.cpc, t.total.conversions, t.total.convRate, t.total.cpl, 1, t.total.conversions > 0 ? 1 : null, '']);
  return out;
}
