// Módulo Google Ads · la espera de cada madrugada (24 dic 2026). PURO: sin red ni base de datos.
// A las 00:00 de la cuenta «ayer» pasa a ser un día sin descargar, y no llega hasta su cierre (03:10 en Madrid; si falla, la
// pasada de las 06:30). Las
// reglas que lo necesitan no pueden evaluarse, pero eso no invalida lo que comprobaron con el último día completo: mientras
// dura la espera se conserva su última evaluación y sus hallazgos siguen como estaban (ni resueltos ni «sin comprobar»).
//
// La espera acaba, y todo vuelve a salir «sin comprobar», en cuanto se cumple una de estas:
//  - una descarga buena posterior al cierre de ayer no lo dejó completo (el total no cuadra: el dato falta de verdad);
//  - la fuente «métricas» deja de estar sana: 3 fallos seguidos o 16 h sin una descarga buena (las 11:00 si la última fue a
//    las 19:00 y fallaron el cierre y las 06:30; lib/ads/rules.ts, `sourceHealth`);
//  - falta también anteayer: no es la espera de una noche.
//
// Las reglas de conversiones no esperan: hasta las 15:00 se evalúan con anteayer, su último día maduro (cierre-rules.ts).
import { addDays, dayClosed, zonedParts } from '@/lib/ads/rules';
import type { AccountInput, RuleResult } from '@/lib/ads/finding-rules';

/** ¿Falta ayer solo porque aún no ha habido una descarga capaz de traerlo entero? */
export function esperandoAyer(a: Pick<AccountInput, 'today' | 'covered' | 'health' | 'sourceDetail'>, timeZone: string): boolean {
  const ayer = addDays(a.today, -1);
  if (a.covered.has(ayer) || !a.covered.has(addDays(a.today, -2))) return false;
  const ultima = a.sourceDetail?.metricas?.lastOkAt;
  return a.health.metricas === 'sana' && Boolean(ultima) && !dayClosed(ayer, timeZone, new Date(ultima!));
}

export type Previa = { outcome: string; evaluatedAt: Date } | undefined;

/**
 * Qué hacer con el resultado de una regla durante la espera:
 *  - `conservar`: no se pudo evaluar y lo único que le falta es ayer; vale su evaluación anterior, si es firme y de ayer;
 *  - `parcial`: se evaluó, pero alguna de sus causas se quedó sin mirar por lo mismo: se guarda sin marcar esas causas;
 *  - `normal`: todo lo demás (otra fuente caída, un cierre del cliente, más días sin datos o ninguna evaluación previa).
 */
export function trasEsperar(r: Pick<RuleResult, 'outcome' | 'missingDays'>, previa: Previa, today: string, timeZone: string): 'conservar' | 'parcial' | 'normal' {
  const ayer = addDays(today, -1);
  if (!r.missingDays?.length || r.missingDays.some((d) => d !== ayer)) return 'normal';
  if (r.outcome !== 'no_comprobado') return 'parcial';
  return previa && previa.outcome !== 'no_comprobado' && zonedParts(previa.evaluatedAt, timeZone).date >= ayer ? 'conservar' : 'normal';
}
