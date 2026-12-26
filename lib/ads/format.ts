// Módulo Google Ads · formato común de cifras y fechas para lo que lee la gestora (lote 5C «Un solo idioma», U25 de la
// revisión del 29 nov). Una sola forma de escribir dinero, números, porcentajes, días y momentos en todo el módulo: en
// español, con coma decimal, punto de millar (también en 4 cifras: «1.500 €») y la moneda de cada cuenta. Sin
// importaciones ni servidor: lo usan las pantallas (también componentes de cliente), los textos y las pruebas.
//
// «Sin dato» siempre se escribe igual: `—` (null o undefined). Un 0 de verdad se escribe 0: nunca se confunden.

const TZ = 'Europe/Madrid';
/** «—»: no hay dato (nunca un cero). */
export const NONE = '—';

type N = number | null | undefined;
const isNum = (v: N): v is number => typeof v === 'number' && Number.isFinite(v);
// «1.500» y no «1500»: en es-ES el punto de millar solo sale desde 5 cifras salvo con `useGrouping: 'always'`.
const GROUP = { useGrouping: 'always' as unknown as boolean };

/**
 * Dinero en la moneda de la cuenta: «1.500 €», «23,50 €», «0 €». Desde 100 sin céntimos (se lee mejor y no cambia
 * ninguna decisión); por debajo, con dos. `decimals` lo fija. Moneda desconocida: la cifra con su código («23,50 XYZ»).
 */
export function money(v: N, currency?: string | null, opts: { decimals?: number } = {}): string {
  if (!isNum(v)) return NONE;
  const cur = (currency || 'EUR').toUpperCase();
  const max = opts.decimals ?? (Math.abs(v) >= 100 ? 0 : 2);
  const min = opts.decimals ?? (max === 0 || Number.isInteger(v) ? 0 : 2);
  try {
    return v.toLocaleString('es-ES', { style: 'currency', currency: cur, minimumFractionDigits: min, maximumFractionDigits: max, ...GROUP });
  } catch {
    return `${num(v, max)} ${cur}`;
  }
}

/** Número con coma decimal y punto de millar: «1.234,5». `max` decimales como mucho (por defecto 1). */
export function num(v: N, max = 1): string {
  if (!isNum(v)) return NONE;
  return v.toLocaleString('es-ES', { maximumFractionDigits: max, ...GROUP });
}

/** Una proporción (0,34) como porcentaje: «34 %». `max` decimales (por defecto 0). */
export function pct(ratio: N, max = 0): string {
  if (!isNum(ratio)) return NONE;
  return `${(ratio * 100).toLocaleString('es-ES', { maximumFractionDigits: max, ...GROUP })} %`;
}

/** Horas a partir de minutos: «1,5 h». */
export function hours(minutes: N): string {
  if (!isNum(minutes)) return NONE;
  return `${num(minutes / 60, 1)} h`;
}

/** Segundos: «45 s», «2 min 5 s». */
export function seconds(s: N): string {
  if (!isNum(s)) return NONE;
  const r = Math.round(s);
  return r < 60 ? `${r} s` : `${Math.floor(r / 60)} min${r % 60 ? ` ${r % 60} s` : ''}`;
}

const isYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const ymdIn = (d: Date, tz = TZ) => d.toLocaleDateString('sv-SE', { timeZone: tz });

/** Con qué se compara el gasto del mes: lo pactado con el cliente o, si no hay nada pactado, la suma de los presupuestos diarios. */
export const contraQue = (modo: 'acuerdo' | 'presupuestos' | null | undefined): string => (modo === 'acuerdo' ? 'lo pactado' : 'los presupuestos del mes');
/** La etiqueta de esa cifra. La suma cuenta los días activos de todo el mes: tiene que decir «mes» para no leerse como diaria. */
export const etiquetaContraQue = (modo: 'acuerdo' | 'presupuestos'): string => (modo === 'acuerdo' ? 'Pactado al mes' : 'Presupuestos del mes');

/** Coletilla de una previsión que aún no incluye ayer (`diaDelRitmo`). */
export const conDatosHasta = (hasta: string | null | undefined): string => (hasta ? `, con datos hasta el ${day(hasta)}` : '');

/**
 * Un día: «28 nov» (o «28 nov 2026» con `year`). Acepta AAAA-MM-DD (se lee tal cual, sin zona), un ISO o una fecha (se
 * lee en hora de Madrid). Sin valor: «—».
 */
export function day(v: string | Date | null | undefined, opts: { year?: boolean } = {}): string {
  if (!v) return NONE;
  const ymd = typeof v === 'string' && isYmd(v);
  const d = ymd ? new Date(`${v}T12:00:00Z`) : new Date(v);
  if (Number.isNaN(d.getTime())) return NONE;
  return d.toLocaleDateString('es-ES', { timeZone: ymd ? 'UTC' : TZ, day: 'numeric', month: 'short', ...(opts.year ? { year: 'numeric' } : {}) });
}

/** La fecha de hoy escrita entera: «Lunes, 21 de diciembre» (hora de Madrid). */
export function fullDay(d: Date): string {
  const t = d.toLocaleDateString('es-ES', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Un mes AAAA-MM o AAAA-MM-DD: «diciembre de 2026». */
export function month(v: string | null | undefined): string {
  if (!v || !/^\d{4}-\d{2}/.test(v)) return NONE;
  return new Date(`${v.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('es-ES', { timeZone: 'UTC', month: 'long', year: 'numeric' });
}

/** Un rango de días: «1 dic → 7 dic». */
export function dayRange(from: string | null | undefined, to: string | null | undefined): string {
  return `${day(from)} → ${day(to)}`;
}

/** Un momento: «hoy 06:30», «ayer 06:30» o «27 nov 06:30» (hora de Madrid). Sin valor: «—». */
export function when(v: string | Date | null | undefined, now: Date = new Date()): string {
  if (!v) return NONE;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return NONE;
  const hm = d.toLocaleTimeString('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  const dd = ymdIn(d);
  if (dd === ymdIn(now)) return `hoy ${hm}`;
  if (dd === ymdIn(new Date(now.getTime() - 86_400_000))) return `ayer ${hm}`;
  return `${day(dd)} ${hm}`;
}

/** Cabecera del menú: «datos hasta el 23 dic · 2 por detrás · descarga: hoy 06:34». Sin ningún día completo: `null`. */
export function dataDayText(d: { hasta: string | null; atras: number; descarga: string | null } | undefined, now: Date = new Date()): string | null {
  if (!d?.hasta) return null;
  return [`datos hasta el ${day(d.hasta)}`, d.atras > 0 ? `${d.atras} por detrás` : null, d.descarga ? `descarga: ${when(d.descarga, now)}` : null].filter(Boolean).join(' · ');
}

export type Trend = { dir: 'up' | 'down' | 'same' | 'none'; delta: number | null; text: string };

/**
 * Esta semana frente a la anterior, en cifras absolutas (con pocos leads un porcentaje engaña: de 2 a 3 es «+50 %»).
 * «+2 frente a los 7 días anteriores (3)», «igual que los 7 días anteriores» o, sin dato de antes, «sin datos de los 7
 * días anteriores». `unit` da formato a las cifras (por defecto `num`).
 */
export function trend(current: N, previous: N, unit: (v: number) => string = (v) => num(v)): Trend {
  if (!isNum(current) || !isNum(previous)) return { dir: 'none', delta: null, text: 'sin datos de los 7 días anteriores' };
  const delta = Math.round((current - previous) * 100) / 100;
  if (delta === 0) return { dir: 'same', delta: 0, text: 'igual que los 7 días anteriores' };
  return { dir: delta > 0 ? 'up' : 'down', delta, text: `${delta > 0 ? '+' : '−'}${unit(Math.abs(delta))} frente a los 7 días anteriores (${unit(previous)})` };
}

/** «1 cuenta» / «3 cuentas»: plural simple con su número. */
export function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${num(n, 0)} ${n === 1 ? one : many}`;
}
