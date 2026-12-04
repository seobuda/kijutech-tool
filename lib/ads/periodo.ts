// Módulo Google Ads · selector de fechas común (4 dic 2026, petición de Enric): el mismo periodo, con las mismas opciones
// y los mismos parámetros de la URL, en todas las pantallas que enseñan cifras de un periodo (Resumen de la cuenta,
// Rendimiento, Datos, «¿por qué?» y Cartera). PURO (sin red ni base de datos): lo usan las páginas, el selector
// (_ui/period-picker.tsx), las pestañas de la cuenta y las pruebas. El cálculo de las fechas es el de siempre
// (`parsePeriod` de lib/ads/datos.ts): aquí solo se decide qué viaja en la URL y cómo se rotula.
//
// Parámetros: `p` = 7, 14, 30 o 90 (últimos N días cerrados, acaban ayer), `mes` (del día 1 a ayer) o `mes_pasado`
// (el mes natural anterior entero); o `desde` y `hasta` (fechas a mano, pueden incluir hoy). `comparar=0` quita la
// comparación con el periodo anterior, que es siempre el de la misma duración justo antes.
import { DATOS_MONTH_KEYS, DATOS_PRESETS, isYmd, type Period, type PeriodKey } from '@/lib/ads/datos';
import { dayRange } from '@/lib/ads/format';

export type PeriodQuery = { p?: string; desde?: string; hasta?: string; comparar?: string };
/** Lo que llega de `searchParams` (un parámetro repetido llega como lista: se toma el primero). */
export type RawPeriodQuery = { [K in keyof PeriodQuery]?: string | string[] };

export const PERIOD_PARAMS = ['p', 'desde', 'hasta', 'comparar'] as const;
/** En casi todas las pantallas el periodo de partida son los últimos 30 días (Datos conserva sus 14). */
export const PERIOD_DEFAULT_DAYS = 30;

export const PERIOD_OPTIONS: { key: Exclude<PeriodKey, 'custom'>; label: string; short: string }[] = [
  { key: '7', label: 'Últimos 7 días', short: '7 días' },
  { key: '14', label: 'Últimos 14 días', short: '14 días' },
  { key: '30', label: 'Últimos 30 días', short: '30 días' },
  { key: '90', label: 'Últimos 90 días', short: '90 días' },
  { key: 'mes', label: 'Este mes', short: 'Este mes' },
  { key: 'mes_pasado', label: 'Mes pasado', short: 'Mes pasado' }
];

const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v) || undefined;
const validP = (p: string | undefined): boolean => Boolean(p) && ((DATOS_PRESETS as readonly number[]).includes(Number(p)) || (DATOS_MONTH_KEYS as readonly string[]).includes(p!));

/**
 * El periodo pedido en la URL, limpio: solo lo que vale. Sin nada válido, los últimos `defaultDays` días. Lo que devuelve
 * se pasa tal cual a `parsePeriod` (o a una vista que lo llame).
 */
export function periodQuery(raw: RawPeriodQuery | undefined | null, defaultDays: number = PERIOD_DEFAULT_DAYS): PeriodQuery {
  const p = one(raw?.p);
  const desde = one(raw?.desde);
  const hasta = one(raw?.hasta);
  const out: PeriodQuery = {};
  if (isYmd(desde) || isYmd(hasta)) {
    if (isYmd(desde)) out.desde = desde;
    if (isYmd(hasta)) out.hasta = hasta;
    if (validP(p)) out.p = p;
  } else out.p = validP(p) ? p : String(defaultDays);
  if (one(raw?.comparar) === '0') out.comparar = '0';
  return out;
}

/** ¿La URL trae un periodo elegido a mano (y no el de partida de la pantalla)? */
export function hasPeriod(raw: RawPeriodQuery | undefined | null): boolean {
  return validP(one(raw?.p)) || isYmd(one(raw?.desde)) || isYmd(one(raw?.hasta));
}

/** Los parámetros de la URL de un periodo ya calculado: `p` si es una opción rápida, las fechas si es a mano. */
export function periodParams(period: Pick<Period, 'key' | 'from' | 'to' | 'compare'>): PeriodQuery {
  const out: PeriodQuery = period.key === 'custom' ? { desde: period.from, hasta: period.to } : { p: period.key };
  if (!period.compare) out.comparar = '0';
  return out;
}

/** Añade (o sustituye) el periodo en un enlace interno, conservando sus demás parámetros y su ancla. */
export function withPeriod(href: string, q: PeriodQuery | null | undefined): string {
  if (!q) return href;
  const [rest, hash] = href.split('#');
  const [path, search] = rest.split('?');
  const sp = new URLSearchParams(search ?? '');
  for (const k of PERIOD_PARAMS) sp.delete(k);
  for (const k of PERIOD_PARAMS) if (q[k]) sp.set(k, q[k]!);
  const s = sp.toString();
  return `${path}${s ? `?${s}` : ''}${hash ? `#${hash}` : ''}`;
}

/** «Últimos 30 días», «Este mes», «Mes pasado» o, con fechas a mano, las fechas. */
export function periodName(period: Pick<Period, 'key' | 'from' | 'to'>): string {
  return PERIOD_OPTIONS.find((o) => o.key === period.key)?.label ?? dayRange(period.from, period.to);
}

/** En mitad de una frase: «los últimos 30 días», «este mes», «el mes pasado», «del 4 nov al 3 dic». */
export function periodPhrase(period: Pick<Period, 'key' | 'from' | 'to' | 'days'>): string {
  if (period.key === 'mes') return 'este mes';
  if (period.key === 'mes_pasado') return 'el mes pasado';
  if (period.key === 'custom') return `el periodo ${dayRange(period.from, period.to)}`;
  return `los últimos ${period.days} días`;
}
