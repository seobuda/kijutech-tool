// Google Ads · los días que aún no cuentan (24 dic 2026): hoy, ayer y lo cerrado hace menos de tres días. PURO.
// Vocabulario único: hoy va con la hora de su lectura, un día abierto está «sin cerrar» y uno cerrado no lleva palabra.
// Estas cifras se enseñan aparte: nunca entran en una suma, una comparación ni un color de las que sí cuentan.
import { cuantas, palabras, type TipoCuenta } from '@/lib/ads/cuenta-v2';
import { money, num, plural } from '@/lib/ads/format';
import { maturePeriod } from '@/lib/ads/periodo';
import { addDays, SERVICE_HOURS, sourceHealth, zonedParts } from '@/lib/ads/rules';

export type CifrasDia = { gasto: number; clics: number; resultados: number };
/** `cifras: null` = no hay nada guardado de ese día (no es un 0). */
export type DiaReciente = { day: string; cifras: CifrasDia | null; cerrado: boolean };

/** Los días que el periodo maduro deja fuera, de antiguo a hoy. Con él lo cubren todo y no se solapan. */
export function diasSinContar(today: string): string[] {
  const out: string[] = [];
  for (let d = addDays(maturePeriod({ p: '7' }, today).latestMatureDay, 1); d <= today; d = addDays(d, 1)) out.push(d);
  return out;
}

/** La última lectura por horas de hoy. `at: null` = hoy no ha habido ninguna. */
export type Lectura = { at: string | null; atrasada: boolean; /** Antes de la primera del día: no falta, aún no toca. */ madrugada: boolean };
type EstadoLatido = { lastOkAt: Date | null; consecutiveFailures: number; expectedEveryMinutes: number } | null;
/** `guardadoAt`: cuándo se guardó la última fila de hoy, por si el estado de la descarga no lo dice. */
export function lecturaDe(estado: EstadoLatido, now: Date, timeZone: string, guardadoAt: Date | null = null): Lectura {
  const local = zonedParts(now, timeZone);
  const at = [estado?.lastOkAt ?? null, guardadoAt].find((d) => d && zonedParts(d, timeZone).date === local.date) ?? null;
  const salud = sourceHealth(estado ? { source: 'latido', ...estado } : null, now, { localHour: local.hour }).health;
  return { at: at?.toISOString() ?? null, atrasada: at !== null && (salud === 'atrasada' || salud === 'caida'), madrugada: at === null && local.hour < SERVICE_HOURS.from };
}

/** «11:20», en hora de Madrid como el resto de la herramienta. */
export const horaDe = (iso: string): string => new Date(iso).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
export const primeraLectura = `${String(SERVICE_HOURS.from).padStart(2, '0')}:00`;

const semana = (ymd: string, o: Intl.DateTimeFormatOptions) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { timeZone: 'UTC', ...o }).replace(/[,.]/g, '');
/** «lun 22». */
export const diaSemana = (ymd: string): string => `${semana(ymd, { weekday: 'short' })} ${Number(ymd.slice(8))}`;
/** «mié 24 dic». */
export const diaCorto = (ymd: string): string => `${diaSemana(ymd)} ${semana(ymd, { month: 'short' })}`;

/** Un cero de estos días no es definitivo: «sin leads todavía», nunca «0 leads». */
export const resultadosTexto = (n: number, tipo: TipoCuenta): string => (num(n) === '0' ? `sin ${palabras(tipo).muchas} todavía` : cuantas(n, palabras(tipo)));
export const cifrasTexto = (c: CifrasDia, moneda: string | null, tipo: TipoCuenta): string => `${money(c.gasto, moneda)} · ${plural(c.clics, 'clic')} · ${resultadosTexto(c.resultados, tipo)}`;

/** Hoy en una cuenta de la cartera, ya con lectura buena de hoy. `cifras: null` = la lectura no trajo ninguna fila. */
export type HoyCuenta = { moneda: string | null; tipo: TipoCuenta; at: string; cifras: CifrasDia | null };

/**
 * «Hoy, a las 11:20: 212 € y 9 leads en 29 cuentas». Las monedas no se suman: va la de más cuentas y se dice cuántas quedan
 * fuera. `seguidas`: la moneda de cada cuenta que se sigue; si a alguna le falta la lectura, «en 29 de 40». Sin ninguna fila de hoy, `null`: antes de que haya algo que contar no se escribe un 0.
 */
export function textoHoyCartera(cuentas: readonly HoyCuenta[], seguidas: readonly (string | null)[]): string | null {
  if (!cuentas.some((c) => c.cifras)) return null;
  const grupos = new Map<string, HoyCuenta[]>();
  for (const c of cuentas) grupos.set(c.moneda ?? 'EUR', [...(grupos.get(c.moneda ?? 'EUR') ?? []), c]);
  const [[moneda, suyas], ...otras] = [...grupos].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const suma = (f: keyof CifrasDia) => suyas.reduce((s, c) => s + (c.cifras?.[f] ?? 0), 0);
  const tipos = new Set(suyas.map((c) => c.tipo));
  const n = suma('resultados');
  // Leads y ventas juntos se nombran los dos; con alguna cuenta sin tipo no se dice ninguno.
  const que = tipos.size === 1 ? resultadosTexto(n, suyas[0].tipo) : tipos.has(null) ? resultadosTexto(n, null) : num(n) === '0' ? 'sin leads ni ventas todavía' : `${num(n)} ${num(n) === '1' ? 'lead o venta' : 'leads y ventas'}`;
  const hora = horaDe(suyas.map((c) => c.at).sort().at(-1)!);
  const todas = seguidas.filter((m) => (m ?? 'EUR') === moneda).length;
  const fuera = otras.reduce((s, [, l]) => s + l.length, 0);
  return `Hoy, a las ${hora}: ${money(suma('gasto'), moneda)} y ${que} en ${todas > suyas.length ? `${suyas.length} de ${plural(todas, 'cuenta')}` : plural(suyas.length, 'cuenta')}${fuera ? ` + ${fuera} en otra moneda` : ''}`;
}
