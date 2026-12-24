// Google Ads · «hace un año también bajó» (24 dic 2026). PURO. La misma comparación (un periodo y el anterior) desplazada 364
// días, para que casen los días de la semana. Es un dato, no una causa: solo anota, nunca rebaja ni esconde un aviso.
import type { CarteraAccountPeriod } from '@/lib/ads/cartera-rules';
import { cuantas, type Palabras } from '@/lib/ads/cuenta-v2';
import { num, pct } from '@/lib/ads/format';
import { addDays, daysBetween } from '@/lib/ads/rules';

export const UN_ANO = 364;
/** Con menos de esto en el periodo de partida, subir o bajar es ruido. */
export const MIN_BASE_ANO = 10;
/**
 * Bajada mínima de entonces para decir «también bajó». Hoy una cuenta cuenta como que baja con cualquier descenso, y eso no
 * sirve de explicación: 100 → 99 no es «la época». Un 10 % es, con la base mínima de 10, un lead entero.
 */
export const MIN_BAJADA_ANO = 0.1;

export type RangoComparado = { from: string; to: string; prevFrom: string; prevTo: string };
export type ComparadoAno = { cur: { conversions: number }; prev: { conversions: number }; /** Días sin cobertura completa. */ gapCur: number; gapPrev: number };

export const haceUnAnoDe = (r: RangoComparado): RangoComparado => ({ from: addDays(r.from, -UN_ANO), to: addDays(r.to, -UN_ANO), prevFrom: addDays(r.prevFrom, -UN_ANO), prevTo: addDays(r.prevTo, -UN_ANO) });

/** Suma los dos periodos (`r` ya desplazado) y cuenta los días que faltan en cada uno. */
export function sumaComparada(r: RangoComparado, dias: readonly { day: string; conversions: number }[], cubiertos: ReadonlySet<string>): ComparadoAno {
  const suma = (a: string, b: string) => dias.reduce((s, d) => (d.day >= a && d.day <= b ? s + d.conversions : s), 0);
  const faltan = (a: string, b: string) => {
    let n = daysBetween(a, b) + 1;
    for (let d = a; d <= b; d = addDays(d, 1)) if (cubiertos.has(d)) n--;
    return n;
  };
  return { cur: { conversions: suma(r.from, r.to) }, prev: { conversions: suma(r.prevFrom, r.prevTo) }, gapCur: faltan(r.from, r.to), gapPrev: faltan(r.prevFrom, r.prevTo) };
}

export type VeredictoAno = 'tambien' | 'no' | 'pocos' | 'sin_datos';
export function veredictoAno(c: ComparadoAno | undefined | null): VeredictoAno {
  if (!c || c.gapCur > 0 || c.gapPrev > 0) return 'sin_datos';
  if (c.prev.conversions < MIN_BASE_ANO) return 'pocos';
  // En unidades y con holgura: 9 / 10 − 1 en coma flotante no llega a −0,1.
  return c.prev.conversions - c.cur.conversions >= c.prev.conversions * MIN_BAJADA_ANO - 1e-9 ? 'tambien' : 'no';
}

/** «Hace un año también bajó: 14 → 9 leads.» */
export function fraseAno(c: ComparadoAno | undefined | null, p: Palabras): string {
  const v = veredictoAno(c);
  if (v === 'sin_datos') return 'Hace un año: sin datos.';
  const cifras = `${num(c!.prev.conversions)} → ${cuantas(c!.cur.conversions, p)}`;
  if (v === 'pocos') return `Hace un año: ${cifras} (pocos para comparar).`;
  if (v === 'tambien') return `Hace un año también bajó: ${cifras}.`;
  return c!.cur.conversions < c!.prev.conversions ? `Hace un año apenas cambió: ${cifras}.` : `Hace un año no bajó: ${cifras}.`;
}

const conCambio = (antes: number, ahora: string, cambio: number | null) => `${num(antes)} → ${ahora}${cambio === null || antes < MIN_BASE_ANO || Math.abs(cambio) < 0.005 ? '' : ` (${cambio > 0 ? '▲' : '▼'} ${pct(Math.abs(cambio))})`}`;
/**
 * Por qué cambian: «Hace un año, mismas fechas: 14 → 9 leads (▼ 36 %). Ahora: 12 → 8 (▼ 33 %).» Si entonces solo hay datos del
 * periodo, sin el anterior, se da el nivel; si tampoco, «sin datos».
 */
export function comparaAno(entonces: ComparadoAno | null, ahora: { antes: number | null; ahora: number } | null, p: Palabras): string {
  if (!entonces || entonces.gapCur > 0 || !ahora) return 'Hace un año, mismas fechas: sin datos.';
  if (entonces.gapPrev > 0 || ahora.antes === null) return `Hace un año, mismas fechas: ${cuantas(entonces.cur.conversions, p)}. Ahora: ${num(ahora.ahora)}.`;
  const de = (antes: number, x: number) => (antes > 0 ? x / antes - 1 : null);
  const pocos = entonces.prev.conversions < MIN_BASE_ANO ? ' (pocos para comparar)' : '';
  return `Hace un año, mismas fechas: ${conCambio(entonces.prev.conversions, cuantas(entonces.cur.conversions, p), de(entonces.prev.conversions, entonces.cur.conversions))}${pocos}. Ahora: ${conCambio(ahora.antes, num(ahora.ahora), de(ahora.antes, ahora.ahora))}.`;
}

/** Las cuentas que bajan ahora, repartidas por lo que hicieron hace un año. Los tres grupos suman siempre las que bajan. */
export type RecuentoAno = { tambien: string[]; no: string[]; /** Sin datos de entonces, o con tan pocos que no dicen nada. */ sinComparar: string[] };
export function recuentoAno(ids: readonly string[], ano: ReadonlyMap<string, ComparadoAno>): RecuentoAno {
  const out: RecuentoAno = { tambien: [], no: [], sinComparar: [] };
  for (const id of ids) {
    const v = veredictoAno(ano.get(id));
    out[v === 'tambien' ? 'tambien' : v === 'no' ? 'no' : 'sinComparar'].push(id);
  }
  return out;
}

/** Los rangos que se comparan ahora en cada cuenta, con sus propias fechas maduras. */
export function rangosDe(periodos: Readonly<Record<string, Pick<CarteraAccountPeriod, 'maturity'>>>, ids: readonly string[]): Map<string, RangoComparado> {
  return new Map(ids.flatMap((id) => {
    const e = periodos[id]?.maturity?.effective;
    return e ? [[id, { from: e.from, to: e.to, prevFrom: e.prevFrom, prevTo: e.prevTo }] as const] : [];
  }));
}
