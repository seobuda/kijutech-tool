// Módulo Web · si un producto se puede comprar y en qué categorías está, por lo que enseña su página. PURO.
import { extractPage } from '@/lib/core/crawl-extract';
import { enLaPagina, tiposDe } from '@/lib/web/habilidades/comun/jsonld';

const conClase = (html: string, etiqueta: string, clase: string) => new RegExp(`<(?:${etiqueta})\\b[^>]*\\bclass=["'][^"']*(?<![\\w-])(?:${clase})(?![\\w-])`, 'i').test(html);
/** Null: no se ve claro, o la página se contradice. Los datos que puso Brain no cuentan: pueden ser de antes. */
export function existencias(html: string, url: string): 'hay' | 'agotado' | null {
  const visto = html.replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const dicen = enLaPagina(html, url).ajenos.filter((n) => tiposDe(n).some((t) => /^Product(Group)?$/.test(t))).flatMap((n) => JSON.stringify(n).match(/"availability":"[^"]+"/gi) ?? []);
  const hay = dicen.some((x) => /(InStock|LimitedAvailability|InStoreOnly|OnlineOnly|BackOrder|PreOrder)"/i.test(x)) || conClase(visto, 'button|a|input', 'single_add_to_cart_button') || conClase(visto, 'p|div|span', 'in-stock|available-on-backorder');
  const no = (dicen.length > 0 && dicen.every((x) => /(OutOfStock|SoldOut|Discontinued)"/i.test(x))) || conClase(visto, 'p|div|span', 'out-of-stock');
  return hay === no ? null : hay ? 'hay' : 'agotado';
}

/** Mezclan cosas que no se parecen. */
const CAJON = /(oferta|rebaja|novedad|destacad|outlet|liquidacion|sin-categor|uncategor|sense-categor|regal)/i;
/** Las categorías del producto, de la más concreta a la más general. */
export function categorias(html: string, url: string): string[] {
  const trozos = [...html.matchAll(/<(span|nav|div)\b[^>]*\bclass=["'][^"']*\b(?:posted_in|woocommerce-breadcrumb)\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]).join(' ');
  const hondo = (u: string) => new URL(u).pathname.split('/').filter(Boolean).length;
  return [...new Set(extractPage(`<body>${trozos}</body>`, url).links.map((l) => l.url))].filter((u) => hondo(u) && !CAJON.test(u)).sort((a, b) => hondo(b) - hondo(a)).slice(0, 4);
}
