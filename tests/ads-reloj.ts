import { vi } from 'vitest';
import { addDays, localToUtc, SOURCE_DELAY_HOURS, zonedParts } from '@/lib/ads/rules';

const TZ = 'Europe/Madrid';

/**
 * Instante con el que corren las pruebas de Google Ads que descargan el modo simulado en la base de datos.
 *
 * La herramienta no da por bueno el día de ayer hasta `SOURCE_DELAY_HOURS` después de medianoche en la zona de la cuenta
 * (Google sigue corrigiendo esas cifras): de 00:00 a 03:00 de Madrid ayer está «sin cerrar», la regla 12 dice «no
 * comprobado» y el mes anterior no se puede cerrar el día 1. Es lo correcto en producción, pero hacía que estas pruebas
 * fallasen solo de madrugada (despliegue de b941ffc2, 1 dic 2026 a las 01:20). En esa franja (con una hora de margen)
 * la prueba se sitúa en la víspera a las 22:00 de Madrid: un instante ya pasado, para que las marcas que la base guarda
 * con la hora real (última descarga de cada fuente) no parezcan atrasadas. El resto del día usa la hora real. La lógica
 * del simulado con fechas incómodas (día 1, día 31, cambios de hora) la fija `tests/ads-medicion-puja.test.ts`.
 */
export function settledNow(real: Date = new Date()): Date {
  const p = zonedParts(real, TZ);
  if (p.hour >= SOURCE_DELAY_HOURS + 1) return real;
  return localToUtc(`${addDays(p.date, -1)} 22:00:00`, TZ) ?? real;
}

/**
 * Los días 1 a 3 el mes anterior aún no está maduro y el mes en curso no tiene cifras: la herramienta enseña «previo» y
 * menos cifras, que es lo correcto. Las pruebas que miran un mes ya cerrado se sitúan esos días en la víspera del mes.
 * Solo se cambia la fecha: los temporizadores siguen siendo los de verdad.
 */
export function mesAsentado(real: Date = new Date()): void {
  const p = zonedParts(real, TZ).date;
  if (Number(p.slice(8)) > 3) return;
  vi.useFakeTimers({ toFake: ['Date'], now: localToUtc(`${addDays(`${p.slice(0, 8)}01`, -1)} 22:00:00`, TZ) ?? real });
}

/** Primer día (YYYY-MM-01) del mes anterior al de `now` en Madrid. */
export function previousMonthMadrid(now: Date): string {
  const [y, m] = zonedParts(now, TZ).date.split('-').map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  return `${py}-${String(pm).padStart(2, '0')}-01`;
}
