// SEO · desde qué páginas conviene enlazar a una que nadie enlaza. PURO. No lo hace una habilidad: es la lista que recibe la de
// poner enlaces, que ya sabe buscar el sitio en cada página.
import { urlKey } from '@/lib/seo/inventario/rules';
import { temasDe } from '@/lib/seo/tareas/temas';

export type PaginaRed = { url: string; titulo: string; h1: string; /** La búsqueda por la que quiere salir. */ busqueda: string | null };
export type Refuerzo = { url: string; to: string; anchor: string };
const POR_DESTINO = 4;
/** Más de dos enlaces nuevos en la misma página se notan. */
const POR_ORIGEN = 2;
const temas = (p: PaginaRed) => temasDe(`${p.titulo} ${p.h1} ${p.busqueda ?? ''}`);
const esPortada = (u: string) => !urlKey(u).includes('/') || urlKey(u).endsWith('/');

/** `yaEnlazan`: «origen|destino», las dos con `urlKey`. */
export function elegirVecinas(destinos: PaginaRed[], red: PaginaRed[], yaEnlazan: Set<string>): Refuerzo[] {
  const usos = new Map<string, number>();
  const out: Refuerzo[] = [];
  const suyos = red.map((p) => ({ p, k: urlKey(p.url), t: temas(p) })).filter((x) => !esPortada(x.p.url));
  for (const d of destinos) {
    const mios = temas(d);
    const anchor = (d.busqueda || d.titulo).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!mios.size || !anchor) continue;
    const k = urlKey(d.url);
    const vecinas = suyos
      .filter((x) => x.k !== k && !yaEnlazan.has(`${x.k}|${k}`) && (usos.get(x.k) ?? 0) < POR_ORIGEN)
      .map((x) => ({ ...x, n: [...x.t].filter((w) => mios.has(w)).length }))
      .filter((x) => x.n >= Math.min(2, mios.size))
      // A igual parecido, la que menos enlaces nuevos lleva: así llega para todos los destinos.
      .sort((a, b) => b.n - a.n || (usos.get(a.k) ?? 0) - (usos.get(b.k) ?? 0) || a.k.localeCompare(b.k))
      .slice(0, POR_DESTINO);
    for (const v of vecinas) {
      usos.set(v.k, (usos.get(v.k) ?? 0) + 1);
      out.push({ url: v.p.url, to: d.url, anchor });
    }
  }
  return out;
}
