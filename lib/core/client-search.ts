// Buscador de clientes (núcleo, 16 dic 2026). Reglas puras que usan la lista de Clientes y sus pruebas:
//   - la búsqueda no distingue tildes, mayúsculas ni espacios repetidos («cafe  sitges» encuentra «Café Sitges»);
//   - varias palabras: tienen que estar todas, en el nombre o en algún alias;
//   - el parámetro ?q= de la dirección se cambia sin tocar los demás (?nuevo=1, filtros futuros…).
// Sin 'server-only': lo usa el navegador.

/** Longitud máxima de la búsqueda (lo que entra por la dirección no es de fiar). */
export const MAX_QUERY = 100;

/** Texto comparable: sin tildes ni diacríticos, en minúsculas y con los espacios colapsados. */
export function normalizeSearch(s: string): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** La búsqueda tal como va a la dirección: sin espacios sobrantes y con tope de longitud (conserva tildes y mayúsculas). */
export function cleanQuery(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_QUERY);
}

/** ¿Coincide? Cada palabra de la búsqueda tiene que aparecer en alguno de los textos. Búsqueda vacía = todo. */
export function matchesSearch(query: string, texts: (string | null | undefined)[]): boolean {
  const words = normalizeSearch(cleanQuery(query)).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = texts.map((t) => normalizeSearch(t ?? '')).filter(Boolean);
  return words.every((w) => hay.some((h) => h.includes(w)));
}

/**
 * La dirección con la búsqueda puesta (o quitada si está vacía), sin tocar los demás parámetros ni el ancla.
 * `search` es `location.search` (con o sin «?»).
 */
export function searchHref(pathname: string, search: string, query: string, hash = ''): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const q = cleanQuery(query);
  if (q) params.set('q', q);
  else params.delete('q');
  const qs = params.toString();
  return `${pathname}${qs ? `?${qs}` : ''}${hash}`;
}
