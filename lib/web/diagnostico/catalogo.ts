import 'server-only';

// Módulo Web · leer el catálogo de una tienda WooCommerce. Es la vía con la que la propia tienda pinta su carrito: pública, sin clave y
// solo de lectura. No da borradores, costes, cantidades ni pedidos.
import { publicFetch } from '@/lib/core/net';
import { CRAWLER_UA } from '@/lib/core/crawler';
import { normalizeUrl, sameSite } from '@/lib/core/crawl-extract';
import { leerCategoria, leerProducto, type Catalogo, type Categoria, type Producto } from './tienda';

export type Respuesta = { status: number; total: number | null; datos: unknown } | null;
export type LeerJson = (url: string) => Promise<Respuesta>;
const POR_PAGINA = 100;
const MAX_PAGINAS = 20;
const MAX_BYTES = 12_000_000;
/** Una tienda muy lenta no deja sin revisar a las demás. */
const MAX_MS = 180_000;

/** Sin seguir redirecciones: la dirección ya es la de la web. Null: no ha contestado. */
export const leerJson: LeerJson = async (url) => {
  try {
    const r = await publicFetch(url, { headers: { 'User-Agent': CRAWLER_UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
    if (r.status !== 200) { await r.body?.cancel().catch(() => undefined); return { status: r.status, total: null, datos: null }; }
    const partes: Uint8Array[] = [];
    let bytes = 0;
    for await (const x of r.body as unknown as AsyncIterable<Uint8Array>) { bytes += x.byteLength; if (bytes > MAX_BYTES) return { status: 413, total: null, datos: null }; partes.push(x); }
    const total = Number(r.headers.get('x-wp-total') ?? NaN);
    let datos: unknown = null;
    try { datos = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { /* ha contestado, pero no con un catálogo */ }
    return { status: 200, total: Number.isFinite(total) ? total : null, datos };
  } catch {
    return null;
  }
};

/** `cerrado`: la tienda no enseña su catálogo por esta vía, o contesta otra cosa. `null`: esta vez no se ha podido leer, y no se sabe nada. */
export async function leerCatalogo(casa: string, leer: LeerJson, pausa: number, signal?: AbortSignal): Promise<Catalogo | 'cerrado' | null> {
  const base = new URL('/wp-json/wc/store/v1/', casa).href;
  const fin = Date.now() + MAX_MS;
  const todo = async <T extends { id: number; url: string }>(ruta: string, uno: (x: unknown) => T | null): Promise<{ xs: T[]; entero: boolean } | 'cerrado' | null> => {
    const xs = new Map<number, T>();
    let total = Infinity;
    let vistos = 0;
    // Algo que no se entiende o que apunta a otra web: no se puede decir que esté todo.
    let raros = 0;
    for (let p = 1; p <= MAX_PAGINAS && vistos < total; p++) {
      if (signal?.aborted) return null;
      if (p > 1 && Date.now() > fin) break;
      if (p > 1) await new Promise((s) => setTimeout(s, pausa * 3));
      const r = await leer(`${base}${ruta}${ruta.includes('?') ? '&' : '?'}per_page=${POR_PAGINA}&page=${p}`);
      if (p === 1 && r && r.status < 500 && r.status !== 408 && r.status !== 429 && !(r.status === 200 && Array.isArray(r.datos))) return 'cerrado';
      if (!r || r.status !== 200 || !Array.isArray(r.datos)) return p === 1 ? null : { xs: [...xs.values()], entero: false };
      total = r.total ?? (r.datos.length < POR_PAGINA ? vistos + r.datos.length : Infinity);
      vistos += r.datos.length;
      for (const d of r.datos) { const x = uno(d); const url = x && normalizeUrl(x.url, casa); if (url && sameSite(url, casa)) xs.set(x.id, { ...x, url }); else if ((d as { is_password_protected?: unknown } | null)?.is_password_protected !== true) raros++; }
      if (!r.datos.length) break;
    }
    return { xs: [...xs.values()], entero: vistos >= total && !raros };
  };
  const productos = await todo<Producto>('products?orderby=id&order=asc', leerProducto);
  if (!productos || productos === 'cerrado') return productos;
  const categorias = await todo<Categoria>('products/categories', leerCategoria);
  if (!categorias) return null;
  return { productos: productos.xs, categorias: categorias === 'cerrado' ? [] : categorias.xs, entero: productos.entero && categorias !== 'cerrado' && categorias.entero };
}
