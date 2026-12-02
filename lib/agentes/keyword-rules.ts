// Palabras clave para el volumen de Google Ads vía DataForSEO (2 dic 2026), puro. Una sola búsqueda inválida tumbaba el
// lote entero (error 40501: «too many words», «invalid characters or symbols»), y las búsquedas reales de Search Console
// traen de todo («reforma integral de oficinas (página principal).»). Antes de pedir: se limpian los símbolos (Google Ads
// los ignora al contar búsquedas, así que el volumen es el de la misma búsqueda) y se apartan las que no caben.
// [Supuesto no verificado en la documentación: los límites exactos; se usan 10 palabras y 80 caracteres, que es lo que
// ya rechazó DataForSEO en producción, y si aun así llega un 40501 que cita una palabra, se quita y se reintenta.]

export const MAX_KEYWORD_WORDS = 10;
export const MAX_KEYWORD_CHARS = 80;

/** Deja letras, números, espacios y los signos que una búsqueda usa dentro de una palabra (' - &). */
export function cleanKeyword(q: string): string {
  return q
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}\s'&-]/gu, ' ')
    .replace(/(^|\s)[-'&]+|[-'&]+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Motivo por el que Google Ads no aceptaría la búsqueda ya limpia, o null si vale. */
export function keywordIssue(clean: string): string | null {
  if (!clean) return 'vacía';
  if (clean.length > MAX_KEYWORD_CHARS) return `más de ${MAX_KEYWORD_CHARS} caracteres`;
  if (clean.split(' ').length > MAX_KEYWORD_WORDS) return `más de ${MAX_KEYWORD_WORDS} palabras`;
  return null;
}

/** La búsqueda que cita un error 40501 de DataForSEO («…: 'texto'.»), o null si no cita ninguna. */
export function keywordInError(message: string): string | null {
  const m = message.match(/Invalid Field: 'keywords'\.[^']*'([^']+)'/);
  return m ? m[1] : null;
}
