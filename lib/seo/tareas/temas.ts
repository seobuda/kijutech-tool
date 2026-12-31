// SEO · de qué va un texto, en raíces de palabras, para saber qué páginas tratan lo mismo. PURO.
const VACIAS = new Set(['para', 'como', 'desde', 'entre', 'sobre', 'todo', 'toda', 'todos', 'todas', 'nuestro', 'nuestra', 'nuestros', 'nuestras', 'empresa', 'servicio', 'servicios', 'mejor', 'mejores']);
const sueltas = (s: string) => (s.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').match(/[a-zñ]{4,}/g) ?? []).filter((w) => !VACIAS.has(w));
export const palabrasDe = (s: string) => new Set(sueltas(s).map((w) => w.slice(0, 6)));
/** Sin la terminación: «baño» y «baños» son el mismo tema. */
export const temasDe = (s: string) => new Set(sueltas(s).map((w) => w.replace(/(?<=.{3})[ae]?s?$/, '').slice(0, 6)));
