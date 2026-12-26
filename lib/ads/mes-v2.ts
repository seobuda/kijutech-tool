// Google Ads v2 · Mes y presupuesto: reglas de lectura. Puro. Las cifras llegan ya maduras (R2) de `closeMonth`.
import { motivoSinRitmo } from '@/lib/ads/cartera-rules';
import { contraQue } from '@/lib/ads/format';
import { daysInMonth } from '@/lib/ads/finding-rules';
import { monthEnd, type CloseCalc, type CloseCalcReady } from '@/lib/ads/revision-rules';
import type { MonthView } from '@/lib/ads/revision-views';

export type Prevision = { mes: string; ok: boolean; bajo: number | null; probable: number | null; alto: number | null; gasto: number | null; motivo: string | null; temporada: number };

/** Con menos de una semana madura o días sin descargar no se proyecta: engañaría más que ayudar. */
export const DIAS_MINIMOS_RITMO = 7;
/** Hasta el día 9 no puede haber 7 días maduros: hoy y los 2 últimos aún no cuentan. `hoy`, en la zona de la cuenta (AAAA-MM-DD). */
export const prontoParaProyectar = (hoy: string): boolean => Number(hoy.slice(8, 10)) < DIAS_MINIMOS_RITMO + 3;
export function ritmoDelMes(c: CloseCalc): number | null {
  if (c.status !== 'ready' || !c.complete) return null;
  if (c.monthMature) return c.conversions;
  return c.elapsed >= DIAS_MINIMOS_RITMO ? (c.conversions / c.elapsed) * daysInMonth(c.month) : null;
}

/** En cuánto acabaría el gasto del mes en curso; `null` sin presupuesto previsto, sin una semana madura, con huecos o con el presupuesto recién cambiado. */
export const proyeccionGasto = (c: CloseCalc): number | null =>
  c.status === 'ready' && c.reference !== null && c.complete && !c.monthMature && !c.pacePending && !c.paceIncomplete && c.elapsed >= DIAS_MINIMOS_RITMO ? c.projection : null;

export type Lectura = { texto: string; tono: 'bien' | 'ojo' | 'neutro' };
export function lecturaGasto(c: CloseCalc): Lectura {
  // Mes en curso: los mismos motivos y palabras que Resumen, Cartera y Revisión.
  if (c.status === 'ready' && !c.calendarFinished) {
    const motivo = motivoSinRitmo({ reference: c.reference, paceComplete: c.complete && !c.paceIncomplete, paceEarly: c.elapsed < DIAS_MINIMOS_RITMO, pacePending: c.pacePending ?? false });
    if (motivo) return { texto: motivo.frase, tono: 'neutro' };
  }
  if (c.status !== 'ready' || !c.reference) return { texto: 'Sin presupuesto de referencia: no se puede comparar.', tono: 'neutro' };
  if (!c.complete) return { texto: 'Faltan días por descargar: la cifra puede cambiar.', tono: 'neutro' };
  if (c.verdict === 'en_banda') return { texto: 'Normal: no hay que tocar presupuestos.', tono: 'bien' };
  return { texto: c.verdict === 'por_encima' ? `Por encima de ${contraQue(c.reference.mode)}: díselo a tu responsable.` : `Por debajo de ${contraQue(c.reference.mode)}: mira si alguna campaña se ha parado.`, tono: 'ojo' };
}
export function lecturaResultado(ritmo: number | null, p: Prevision, acabado = false): Lectura | null {
  if (ritmo === null || !p.ok || p.bajo === null || p.alto === null || p.probable === null) return null;
  if (ritmo < p.bajo) return { texto: acabado ? 'Quedó por debajo del rango.' : 'Vas por debajo del rango: mira «Por qué».', tono: 'ojo' };
  if (ritmo > p.alto) return { texto: acabado ? 'Quedó por encima del rango.' : 'Vas por encima del rango.', tono: 'bien' };
  if (acabado) return { texto: 'Dentro de lo esperado.', tono: 'bien' };
  return ritmo >= p.probable ? { texto: 'Vas por encima.', tono: 'bien' } : { texto: 'Algo por debajo, pero dentro de lo normal.', tono: 'neutro' };
}

/** Posiciones (0-100) de la barra de rango. */
export function barraRango(p: Prevision, ritmo: number | null): { desde: number; hasta: number; probable: number; ritmo: number | null } | null {
  if (!p.ok || p.bajo === null || p.alto === null || p.probable === null) return null;
  const tope = Math.max(p.alto, ritmo ?? 0, 1) * 1.1;
  const pos = (n: number) => Math.round((Math.min(n, tope) / tope) * 1000) / 10;
  return { desde: pos(p.bajo), hasta: pos(p.alto), probable: pos(p.probable), ritmo: ritmo === null ? null : pos(ritmo) };
}

/** La época del año solo se nombra si se nota (un 10 % o más) y sale del historial de la propia cuenta. */
export function epoca(p: Prevision): { flojo: boolean; porcentaje: number } | null {
  const dif = Math.round((p.temporada - 1) * 100);
  return !p.ok || Math.abs(dif) < 10 ? null : { flojo: dif < 0, porcentaje: Math.abs(dif) };
}

export type FacturaLeida = { estado: 'vacia' | 'ilegible' | 'coincide' | 'difiere'; diferencia: number };
/** La factura cuadra si se aparta menos de un 1 % (redondeos y ajustes de Google). */
export function leeFactura(texto: string, importe: number | null, gasto: number | null): FacturaLeida {
  if (!texto.trim()) return { estado: 'vacia', diferencia: 0 };
  if (importe === null || gasto === null) return { estado: 'ilegible', diferencia: 0 };
  const diferencia = Math.round((importe - gasto) * 100) / 100;
  return { estado: Math.abs(diferencia) <= Math.max(1, gasto * 0.01) ? 'coincide' : 'difiere', diferencia };
}

/** Cerrar es confirmar cifras: ni con el mes a medias ni con una factura escrita que no se entiende. */
export const puedeCerrar = (bloqueo: string | null, factura: FacturaLeida): boolean => !bloqueo && factura.estado !== 'ilegible';

/** Con el mes cerrado mandan las cifras que se fijaron, aunque Google las corrija después. Sin cerrar, `v` tal cual. */
export function cierreFijado(v: MonthView): MonthView {
  const s = v.stored;
  if (s?.status !== 'cerrado' || s.spend === null) return v;
  const reference = s.referenceAmount === null ? null : { amount: s.referenceAmount, mode: s.referenceMode === 'acuerdo' ? ('acuerdo' as const) : ('presupuestos' as const) };
  const close: CloseCalcReady = {
    ...v.computed.close, status: 'ready', stage: 'final', calendarFinished: true, monthMature: true, complete: true, missingDays: 0, reference,
    effective: { from: v.month, to: monthEnd(v.month) }, elapsed: daysInMonth(v.month),
    spend: s.spend, projection: s.projection ?? s.spend, conversions: s.conversions, cpl: s.cpl, deviation: s.deviation, verdict: (s.verdict ?? 'sin_referencia') as CloseCalcReady['verdict']
  };
  const targetCpl = s.targetCpl === null ? null : { value: s.targetCpl, kind: (s.targetKind ?? 'provisional') as NonNullable<MonthView['computed']['targetCpl']>['kind'] };
  return { ...v, computed: { ...v.computed, close, targetCpl } };
}

export type Margen = { medicion: boolean | null; coste: boolean; capacidad: boolean };
export const faltanParaInvertir = (m: Margen): number => [m.coste, m.capacidad].filter((x) => !x).length;
