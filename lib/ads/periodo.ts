// Módulo Google Ads · selector de fechas común (4 dic 2026, petición de Enric): el mismo periodo, con las mismas opciones
// y los mismos parámetros de la URL, en todas las pantallas que enseñan cifras de un periodo (Resumen de la cuenta,
// Rendimiento, Datos, «¿por qué?» y Cartera). PURO (sin red ni base de datos): lo usan las páginas, el selector
// (_ui/period-picker.tsx), las pestañas de la cuenta y las pruebas. El cálculo de las fechas es el de siempre
// (`parsePeriod` de lib/ads/datos.ts): aquí solo se decide qué viaja en la URL y cómo se rotula.
//
// Parámetros: `p` = 7, 14, 30 o 90 (últimos N días cerrados, acaban ayer), `mes` (del día 1 a ayer) o `mes_pasado`
// (el mes natural anterior entero); o `desde` y `hasta` (fechas a mano, pueden incluir hoy). `comparar=0` quita la
// comparación con el periodo anterior, que es siempre el de la misma duración justo antes.
//
// R2 / D2 (fase 1, 21 dic 2026): `maturePeriod` da, además del periodo pedido, el periodo de cifras maduras (sin hoy ni
// los 2 últimos días cerrados, que aún reciben leads). Las pantallas se migran en la fase siguiente; mientras tanto
// `parsePeriod` y las funciones de arriba siguen igual.
import { DATOS_MONTH_KEYS, DATOS_PRESETS, isYmd, parsePeriod, type Period, type PeriodKey } from '@/lib/ads/datos';
import { dayRange } from '@/lib/ads/format';
import { addDays, daysBetween } from '@/lib/ads/rules';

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

// --- Cifras maduras (R2) -----------------------------------------------------------------------------------------------

/** Días cerrados que aún reciben leads o ventas y no cuentan (además de hoy, que está abierto). */
export const IMMATURE_DAYS = 2;

export type MaturePeriodStatus = 'ready' | 'pending';

export type MaturePeriod = {
  /** Fecha local de la cuenta que usó el que llama (no el reloj del servidor). */
  today: string;
  /** El periodo tal como se pidió (cálculo de siempre, `parsePeriod`), con su aviso si se corrigió algo. */
  requested: Period;
  /** El periodo con cifras maduras, con su comparación de la misma duración justo antes; null si aún no hay ningún día. */
  effective: Period | null;
  /** Los parámetros de la URL de lo pedido (no del recorte): al día siguiente la misma URL sigue significando lo mismo. */
  query: PeriodQuery;
  /** Último día que cuenta: hoy − 1 − IMMATURE_DAYS. */
  latestMatureDay: string;
  immatureDays: number;
  status: MaturePeriodStatus;
  /** «Últimos N días»: mantiene los N días, desplazados hacia atrás hasta `latestMatureDay`. */
  rolling: boolean;
  /** Mes o fechas a mano: se conserva el inicio y el final se ha recortado a `latestMatureDay`. */
  trimmed: boolean;
  /** Los días pedidos que se dejan fuera por no estar maduros (incluye hoy si se pidió); null si no se deja ninguno. */
  excluded: { from: string; to: string } | null;
  /** Si está pendiente: el primer día (fecha local) en que el inicio pedido ya estará maduro. */
  readyOn: string | null;
};

/** El mismo periodo con otras fechas y su anterior de la misma duración justo antes (conserva opción, comparar y aviso). */
function withDates(base: Period, from: string, to: string): Period {
  const days = daysBetween(from, to) + 1;
  const prevTo = addDays(from, -1);
  return { ...base, from, to, days, prevFrom: addDays(prevTo, -(days - 1)), prevTo };
}

/**
 * Periodo pedido y periodo de cifras maduras. `today` es el día local de la cuenta, ya calculado por el que llama con su
 * zona horaria; si no es una fecha válida se lanza RangeError. `defaultDays` es el periodo de partida de la pantalla
 * (7, 14, 30 o 90; otro valor vale 30).
 *
 * - «Últimos N días»: los mismos N días, acabando en `latestMatureDay` (hoy 21 dic, p=30 → 19 nov a 18 dic).
 * - Meses y fechas a mano: se conserva el inicio y el final se recorta a `latestMatureDay` si lo pasa. Unas fechas ya
 *   maduras no se tocan. Si el inicio aún no está maduro, `effective` es null y el estado «pending» (no se inventan
 *   fechas ni se da un cero).
 * - La comparación es siempre la de la duración efectiva justo antes; `comparar=0` se respeta.
 */
export function maturePeriod(q: RawPeriodQuery | null | undefined, today: string, defaultDays: number = PERIOD_DEFAULT_DAYS): MaturePeriod {
  if (!isYmd(today)) throw new RangeError(`maturePeriod: «today» no es una fecha AAAA-MM-DD válida (${String(today)}).`);
  const fallback = (DATOS_PRESETS as readonly number[]).includes(defaultDays) ? defaultDays : PERIOD_DEFAULT_DAYS;
  const requested = parsePeriod(periodQuery(q, fallback), today);
  const query = periodParams(requested);
  const latestMatureDay = addDays(today, -1 - IMMATURE_DAYS);
  const excluded = requested.to > latestMatureDay ? { from: requested.from > latestMatureDay ? requested.from : addDays(latestMatureDay, 1), to: requested.to } : null;
  const base = { today, requested, query, latestMatureDay, immatureDays: IMMATURE_DAYS, excluded };

  if (requested.preset !== null) {
    const effective = withDates(requested, addDays(latestMatureDay, -(requested.days - 1)), latestMatureDay);
    return { ...base, effective, status: 'ready', rolling: true, trimmed: false, readyOn: null };
  }
  if (requested.from > latestMatureDay) {
    return { ...base, effective: null, status: 'pending', rolling: false, trimmed: false, readyOn: addDays(requested.from, 1 + IMMATURE_DAYS) };
  }
  const trimmed = requested.to > latestMatureDay;
  const effective = trimmed ? withDates(requested, requested.from, latestMatureDay) : requested;
  return { ...base, effective, status: 'ready', rolling: false, trimmed, readyOn: null };
}
