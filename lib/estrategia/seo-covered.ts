// Texto y detección de «lo vigila el módulo SEO» (14 dic 2026). Sin `server-only`: lo usan los procesos (servidor), el
// arranque con progreso y la tarjeta Web de la Estrategia (navegador). Si cambia la frase, cambia aquí para todos.
export const SEO_COVERED = 'Lo vigila el módulo SEO en el proyecto del cliente (pestaña Salud).';

/** ¿Este proceso se omitió porque lo vigila el proyecto SEO del cliente? */
export function isSeoCovered(status: string | null | undefined, summary: string | null | undefined): boolean {
  return status === 'omitido' && summary === SEO_COVERED;
}
