// Módulo Google Ads · cierre del día y estado cada 3 horas (24 dic 2026, docs/ads/PLAN-DATOS-FRESCOS-2026-12-24.md). PURO: sin red
// ni base de datos.
//
// Cada cuenta descarga «ayer» en cuanto cierra en SU huso: medianoche + 3 h (lo que tarda Google) + 10 min. En Madrid son las
// 03:10 (las 04:10 el domingo de marzo en que se pierde una hora, las 02:10 el de octubre). Desde el cierre, gasto, clics,
// impresiones y estado de ayer son firmes; las conversiones siguen llegando y no cuentan hasta las 15:00 de la cuenta.
import { addDays, localToUtc, SOURCE_DELAY_HOURS, zonedParts } from '@/lib/ads/rules';

export const CLOSE_MARGIN_MINUTES = 10;
/** Tras una parada del servidor, el cierre se recupera hasta esta hora de la cuenta; después ya lo han cubierto las pasadas del día. */
export const CLOSE_UNTIL_HOUR = 12;
/** Hora de la cuenta desde la que las conversiones de ayer cuentan en las reglas y el diagnóstico. */
export const CONV_MATURE_HOUR = 15;
/** Horas de la cuenta en que se mira el estado (cuenta, campañas y anuncios rechazados). */
export const STATUS_HOURS = [8, 11, 14, 17, 20];
/** La primera pasada de métricas del día (06:30): hasta entonces no se interrumpe a nadie tras el cierre. */
const QUIET_UNTIL_MINUTES = 6 * 60 + 30;

/** Marcas de lo ya encolado, por cuenta (`ads_settings.state`). `*` vale para todas (lo usan las pruebas con base de datos). */
export type Marks = Record<string, string>;
export const markOf = (m: Marks | undefined, accountId: string): string | null => [m?.['*'], m?.[accountId]].filter((x): x is string => Boolean(x)).sort().pop() ?? null;

/** Momento en que se descarga ese día ya cerrado, en el huso de la cuenta. */
export function closeAt(day: string, timeZone: string): Date | null {
  const end = localToUtc(`${addDays(day, 1)} 00:00:00`, timeZone);
  return end && new Date(end.getTime() + (SOURCE_DELAY_HOURS * 60 + CLOSE_MARGIN_MINUTES) * 60_000);
}

/** El día que toca cerrar ahora en esa cuenta, o null. `done`: el último cierre encolado. */
export function dueClose(now: Date, timeZone: string, done: string | null): string | null {
  const z = zonedParts(now, timeZone);
  const ayer = addDays(z.date, -1);
  const at = closeAt(ayer, timeZone);
  if (!at || now < at || z.hour >= CLOSE_UNTIL_HOUR) return null;
  return done && done >= ayer ? null : ayer;
}

/** Hasta esta hora de la cuenta se espera el cierre de ayer (03:10) y su repaso de las 06:30; después, que falte es un fallo. */
export const RITMO_ESPERA_HASTA = 7;

/**
 * Desde qué día se calcula el ritmo del mes. De madrugada ayer aún no puede estar cerrado: se mantiene la previsión de ayer,
 * que llega hasta anteayer, y `hasta` dice esa fecha. El día 1 no hay nada que mantener: ayer es de otro mes.
 */
export function diaDelRitmo(now: Date, timeZone: string, covered: ReadonlySet<string>): { today: string; hasta: string | null } {
  const z = zonedParts(now, timeZone);
  const ayer = addDays(z.date, -1);
  if (z.hour >= RITMO_ESPERA_HASTA || covered.has(ayer) || ayer.slice(0, 7) !== z.date.slice(0, 7)) return { today: z.date, hasta: null };
  return { today: ayer, hasta: addDays(ayer, -1) };
}

/** La pasada de estado que toca («2026-12-24T11»), o null. Si el servidor estuvo parado, solo la última. */
export function dueStatus(now: Date, timeZone: string, done: string | null): string | null {
  const z = zonedParts(now, timeZone);
  const hour = STATUS_HOURS.filter((h) => h <= z.hour).pop();
  if (hour === undefined) return null;
  const slot = `${z.date}T${String(hour).padStart(2, '0')}`;
  return done && done >= slot ? null : slot;
}

/** Último día cuyas conversiones se dan por llegadas: ayer desde las 15:00 de la cuenta; antes, anteayer. */
export const lastConvDay = (today: string, hour: number): string => addDays(today, hour >= CONV_MATURE_HOUR ? -1 : -2);

/** Entre el cierre y las 06:30 solo interrumpe una cuenta que no sirve; lo demás espera, aunque el horario de avisos lo permita. */
export function quietAfterClose(now: Date, timeZone = 'Europe/Madrid'): boolean {
  const z = zonedParts(now, timeZone);
  const at = closeAt(addDays(z.date, -1), timeZone);
  return Boolean(at) && now >= at! && z.hour * 60 + z.minute < QUIET_UNTIL_MINUTES;
}
