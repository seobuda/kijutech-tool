// Módulo Web · datos estructurados que comparten las habilidades de datos_estructurados: leer los de una página, distinguir los
// de Brain de los de otros plugins y comparar. PURO, sin IA.
import { BUSINESS_TYPE_SET } from '@/lib/core/business-types';
import { extractPage } from '@/lib/core/crawl-extract';
import { norm } from '@/lib/web/habilidades/comun';

export type Nodo = Record<string, unknown>;
const objeto = (x: unknown): x is Nodo => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
/** Los nodos de primer nivel: raíz, listas y @graph. Lo que va dentro de otro (el autor de un artículo) no cuenta. */
export function nodosDe(x: unknown): Nodo[] {
  if (Array.isArray(x)) return x.flatMap(nodosDe);
  if (!objeto(x)) return [];
  return [...(x['@type'] ? [Object.fromEntries(Object.entries(x).filter(([k]) => k !== '@context' && k !== '@graph'))] : []), ...nodosDe(x['@graph'] ?? null)];
}
export const tiposDe = (n: Nodo): string[] => (Array.isArray(n['@type']) ? n['@type'] : [n['@type']]).map((t) => String(t).replace(/^https?:\/\/schema\.org\//, ''));
const ORG = /^(Organization|Corporation|LocalBusiness|.*Business|.*Store|.*Clinic|.*Contractor)$/;
/** Quién es el negocio. «Service» es lo que ofrece, no quién. */
export const esNegocio = (n: Nodo) => tiposDe(n).some((t) => BUSINESS_TYPE_SET.has(t) || ORG.test(t));

const SUYO = /<script\b[^>]*class=["'][^"']*\bkijutech-datos\b[^"']*["'][^>]*>[\s\S]*?<\/script>/gi;
/** Lo que pone otro (Yoast, Rank Math, WooCommerce, el tema) y lo que ya puso Brain. */
export function enLaPagina(html: string, url: string): { ajenos: Nodo[]; suyos: Nodo[] } {
  const de = (h: string) => extractPage(h, url).jsonld.flatMap(nodosDe);
  return { ajenos: de(html.replace(SUYO, '')), suyos: de((html.match(SUYO) ?? []).join('')) };
}
/** Postgres y WordPress pueden cambiar el orden de las claves: se compara sin él. */
export function igual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => igual(x, b[i]));
  if (!objeto(a) || !objeto(b)) return a === b;
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && igual(a[x], b[x]));
}
const mismoTipo = (a: Nodo, b: Nodo) => igual(tiposDe(a), tiposDe(b));
/** Añade los nodos a los que Brain ya tuviera en esa página: sustituye los del mismo tipo y respeta los demás. */
export function juntar(hay: unknown, nuevos: Nodo[]): Nodo {
  const otros = nodosDe(hay).filter((n) => !nuevos.some((x) => mismoTipo(x, n)));
  const todos = [...otros, ...nuevos];
  return todos.length === 1 ? { '@context': 'https://schema.org', ...todos[0] } : { '@context': 'https://schema.org', '@graph': todos };
}
/** Las valoraciones del propio negocio no las admite Google, y unas inventadas son un engaño. */
export function llevaValoraciones(x: unknown): boolean {
  if (Array.isArray(x)) return x.some(llevaValoraciones);
  return objeto(x) && Object.entries(x).some(([k, v]) => /^(aggregateRating|review|reviews|reviewRating|ratingValue)$/i.test(k) || (k === '@type' && [v].flat().some((t) => /Rating|Review$/.test(String(t)))) || llevaValoraciones(v));
}
/** Null: están todos y nadie más los repite. */
export function comprobarNodos(html: string | null, url: string, esperados: Nodo[]): string | null {
  const { ajenos, suyos } = enLaPagina(html ?? '', url);
  if (esperados.some((n) => !suyos.some((s) => igual(s, n)))) return 'Los datos nuevos todavía no se ven en la página.';
  return esperados.some((n) => ajenos.some((a) => mismoTipo(a, n))) ? 'Otro plugin pone los mismos datos: sobra uno de los dos.' : null;
}
const cifras = (s: string) => s.replace(/\D/g, '');
/** ¿Lo dice la ficha del cliente? Sin fijarse en tildes, mayúsculas ni en cómo se escribe el teléfono. */
export const enLaFicha = (dato: unknown, conocido: string) => { const d = norm(String(dato ?? '')); return Boolean(d) && norm(conocido).includes(d); };
export const telefonoEnLaFicha = (tel: unknown, conocido: string) => { const t = cifras(String(tel ?? '')).slice(-9); return t.length === 9 && cifras(conocido).includes(t); };
/** «la dirección, el teléfono y el código postal». */
export const lista = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);
