// Módulo Google Ads · sonda de compatibilidad: consultas INFORMATIVAS (5 dic 2026). Puro (lo usan la sonda, el día cero,
// la pantalla de Ajustes, que es de cliente, y las pruebas).
//
// Una consulta informativa no alimenta nada: está en la sonda solo para saber si Google da un dato que hoy no da. Que
// Google la rechace es lo esperado, no una avería: no cuenta como «falla», no sale en rojo y no se lista entre las
// «aisladas que fallan» del día cero. Si un día pasa, la sonda lo dirá («pasa») y entonces se podrá construir encima.
//
// - `detail_auction_insights`: competidores (informe de subastas). Sonda del 4 dic 2026 con la cuenta real:
//   `authorizationError.METRIC_ACCESS_DENIED` (el token de desarrollador no tiene acceso a esas cifras; Google lo concede
//   caso por caso). Enric decidió el 5 dic quedarse con las señales propias de cuota perdida por ranking.
export const INFORMATIVE_PROBES: ReadonlySet<string> = new Set(['detail_auction_insights']);

/** ¿Es una consulta informativa? Vale el identificador de la sonda (`clave` o `clave:variante`). */
export function isInformativeProbe(id: string): boolean {
  return INFORMATIVE_PROBES.has(id.split(':')[0]);
}

/** Fallos que cuentan: los de consultas que sí alimentan algo. */
export function countedFailures<T extends { id: string; ok: boolean | null }>(results: T[]): T[] {
  return results.filter((r) => r.ok === false && !isInformativeProbe(r.id));
}
