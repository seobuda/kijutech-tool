// DataForSEO · enlaces de Google envueltos (1 ene 2027). Desde finales de octubre de 2026 Google entrega más de la mitad de
// los resultados como «google.com/goto?url=…» y el proveedor los da con dominio «google.com»: la web que sale de verdad no se
// veía, ni en la competencia ni en las posiciones. Reglas puras; la llamada que los resuelve está en integrations.ts.

const GOOGLE = /^(?:www\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/i;
/** «google.com/goto?url=…», con el dominio de cualquier país o sin él. Una página de Google de verdad no lo es. */
export function esGoto(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url, 'https://www.google.com');
    return GOOGLE.test(u.hostname) && /^\/(goto|url)\/?$/.test(u.pathname) && u.searchParams.has('url');
  } catch {
    return false;
  }
}
/** Su ruta visible no lleva dominio («230+ comentarios»): solo se sabe por el nombre. */
const POR_NOMBRE: Record<string, string> = {
  youtube: 'youtube.com', reddit: 'reddit.com', facebook: 'facebook.com', instagram: 'instagram.com', tiktok: 'tiktok.com', pinterest: 'pinterest.com', linkedin: 'linkedin.com', x: 'x.com', quora: 'quora.com', wikipedia: 'es.wikipedia.org'
};
const limpio = (h: string) => h.replace(/^www\./i, '').toLowerCase();
export type ConDireccion = { url?: string | null; domain?: string | null; breadcrumb?: string | null; website_name?: string | null };
/** De qué web es un resultado. Vacío: no se sabe, y no se inventa. */
export function sitioDe(i: ConDireccion): string {
  if (!esGoto(i.url)) {
    // Primero la dirección: es el destino ya resuelto.
    try {
      return limpio(i.url ? new URL(i.url).hostname : (i.domain ?? ''));
    } catch {
      return '';
    }
  }
  const visible = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?=$|[\s/›>])/i.exec((i.breadcrumb ?? '').trim());
  if (visible) return limpio(visible[1]);
  return POR_NOMBRE[(i.website_name ?? '').trim().toLowerCase()] ?? '';
}
/** Su página. Vacía: se sabe qué web es, pero no cuál de sus páginas. */
export const paginaDe = (i: ConDireccion): string => (i.url && !esGoto(i.url) ? i.url : '');

type Nodo = ConDireccion & { items?: Nodo[] | null; references?: Nodo[] | null };
const todos = (items: Nodo[]): Nodo[] => items.flatMap((i) => [i, ...todos(i.items ?? []), ...todos(i.references ?? [])]);
/** Los enlaces envueltos de una respuesta, sin repetir. */
export const envueltos = (items: Nodo[]): string[] => [...new Set(todos(items).map((i) => i.url).filter((u): u is string => esGoto(u)))];
/** Pone el destino en los que se han resuelto. Los demás se quedan como venían. */
export function desenvuelve(items: Nodo[], destinos: Map<string, string>): void {
  for (const i of todos(items)) {
    const d = i.url ? destinos.get(i.url) : undefined;
    if (!d) continue;
    try {
      i.domain = limpio(new URL(d).hostname);
      i.url = d;
    } catch {
      // Un destino ilegible no sirve: se queda el envuelto.
    }
  }
}
