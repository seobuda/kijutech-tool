// Módulo Web · auditar el catálogo de una tienda (1 ene 2027; docs/web/habilidades/PLAN-CATALOGO.md). PURO: recibe lo que WooCommerce
// enseña a cualquiera que entra en la tienda. Sin IA. Nunca opina de precios: el público puede llevar o no el IVA.
import type { FindingInput } from '@/lib/core/findings-rules';

export type Producto = { id: number; nombre: string; url: string; tipo: string; referencia: string; codigo: string; marca: boolean; corta: string; larga: string; fotos: number; seVende: boolean; hay: boolean; /** El que ve el cliente. Null: varía, o no se sabe. */ precio: number | null; categorias: number[]; atributos: string };
export type Categoria = { id: number; nombre: string; url: string; texto: string; productos: number };
/** `entero`: se ha leído todo lo que la tienda dice tener. */
export type Catalogo = { productos: Producto[]; categorias: Categoria[]; entero: boolean };

/** Los que solo se ven leyendo el catálogo. */
export const DE_CATALOGO = ['web.producto_repetido', 'web.medidas_no_cuadran', 'web.producto_incompleto', 'web.texto_copiado', 'web.productos_sin_codigo'];
/** Lo que lee Google en las fichas: se abren unas pocas. */
export const DE_GOOGLE = ['web.precio_sin_iva', 'web.producto_dos_veces'];
/** También los ve el diagnóstico al abrir una página: con el catálogo leído manda el catálogo, para que no se contradigan. */
export const DE_LOS_DOS = ['web.producto_sin_texto', 'web.categoria_sin_texto'];
export const MIN_PRODUCTO = 40;
export const MIN_CATEGORIA = 20;

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', times: '×', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
/** Lo que se lee, sin etiquetas. Con tope: lo escribe cualquiera, y un texto enorme pararía el programa. */
export const legible = (s: unknown): string => (typeof s === 'string' ? s.slice(0, 30_000) : '').replace(/<(script|style)\b(?:(?!<\1\b)[\s\S])*?<\/\1>/gi, ' ').replace(/<[^<>]*>/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => (Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : ' ')).replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[String(n).toLowerCase()] ?? m).replace(/\s+/g, ' ').trim().slice(0, 10_000);
export const palabras = (s: string): number => s.split(' ').filter((x) => /[\p{L}\p{N}]/u.test(x)).length;
const plano = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9.,]+/g, ' ').trim();

/** WooCommerce lo da en céntimos y tal como lo enseña, con o sin IVA. */
function precioVisto(v: unknown, tipo: string): number | null {
  const p = (v ?? {}) as Record<string, unknown>;
  const n = typeof p.price === 'string' && /^\d+$/.test(p.price) ? Number(p.price) / 10 ** (typeof p.currency_minor_unit === 'number' ? p.currency_minor_unit : 2) : 0;
  return tipo === 'simple' && !p.price_range && n > 0 ? n : null;
}
/** Lo que llega de fuera, con su forma: una tienda puede haber cambiado la respuesta. */
export function leerProducto(x: unknown): Producto | null {
  const p = (x ?? {}) as Record<string, unknown>;
  const lista = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  if (typeof p.id !== 'number' || typeof p.permalink !== 'string' || !URL.canParse(p.permalink) || p.is_password_protected === true) return null;
  return {
    id: p.id, url: p.permalink, nombre: legible(p.name), tipo: String(p.type ?? ''), referencia: legible(p.sku), codigo: legible(p.global_unique_id), marca: lista(p.brands).length > 0,
    corta: legible(p.short_description), larga: legible(p.description), fotos: lista(p.images).length, seVende: p.is_purchasable === true, hay: p.is_in_stock !== false,
    precio: precioVisto(p.prices, String(p.type ?? '')),
    categorias: lista(p.categories).flatMap((c) => (typeof c?.id === 'number' ? [c.id] : [])),
    atributos: plano(JSON.stringify(lista(p.attributes).slice(0, 50).map((a) => lista(a?.terms).slice(0, 100).map((t) => legible(t?.name)))).slice(0, 10_000))
  };
}
export function leerCategoria(x: unknown): Categoria | null {
  const c = (x ?? {}) as Record<string, unknown>;
  return typeof c.id === 'number' && typeof c.permalink === 'string' && URL.canParse(c.permalink) ? { id: c.id, url: c.permalink, nombre: legible(c.name), texto: legible(c.description), productos: Number(c.count) || 0 } : null;
}

const UNIDAD: Record<string, string> = { w: 'W', v: 'V', k: 'K', lm: 'lm' };
const NOMBRE_UNIDAD: Record<string, string> = { w: 'potencia', v: 'voltaje', k: 'color de la luz', lm: 'cantidad de luz' };
// «220-240V», «220V a 240V» o «24W». «4W y 3000K» son dos medidas, no un intervalo.
const [N, U, O] = ['(\\d+(?:[.,]\\d+)?)', '(w|v|k|lm)', '\\s*(?:-|–|~|/|a|hasta|o|y)\\s*'];
const MEDIDA = new RegExp(`(?<![\\d.,])${N}\\s*(?:${O}${N}\\s*${U}|${U}${O}${N}\\s*\\4|${U})(?![\\p{L}\\d])`, 'giu');
/** Las medidas de un texto. Un intervalo («220-240V») es de todo lo que va dentro. */
export function medidas(s: string): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>();
  const num = (x: string) => Number(x.replace(',', '.'));
  // «3.000 K» y «3000K» son lo mismo; «2.5W» no son 2.500.
  const t = s.replace(/(\d)\.(\d{3})(?=\s*(k|lm)\b)/gi, '$1$2');
  for (const m of t.matchAll(MEDIDA)) {
    const a = num(m[1]);
    const b = num(m[2] ?? m[5] ?? m[1]);
    const u = (m[3] ?? m[4] ?? m[6]).toLowerCase();
    const de = out.get(u) ?? [];
    de.push([Math.min(a, b), Math.max(a, b)]);
    out.set(u, de);
  }
  return out;
}
/** Lo que dice el nombre y desmiente la ficha. Solo si cada uno da una medida y no hay varias versiones entre las que elegir. */
export function noCuadra(p: Producto): { que: string; nombre: string; ficha: string } | null {
  if (p.tipo !== 'simple' || /\b(kit|pack|lote|juego|set)\b/i.test(p.nombre)) return null;
  const n = medidas(p.nombre);
  const f = medidas(`${p.corta} . ${p.larga}`);
  // El voltaje de la red se escribe de muchas formas: 220, 230 y 240 V son lo mismo.
  const igual = (u: string, a: number, b: number) => (u === 'v' && a >= 200 && a <= 265 && b >= 200 && b <= 265) || Math.abs(a - b) <= Math.max(a, b) * 0.03;
  for (const u of ['w', 'k', 'v', 'lm']) {
    const unas = (x: [number, number][]) => [...new Map(x.map((r) => [r.join('-'), r])).values()];
    const [a, b] = [unas(n.get(u) ?? []), unas(f.get(u) ?? [])];
    if (a.length !== 1 || b.length !== 1 || a[0][0] !== a[0][1]) continue;
    const [x] = a[0];
    if ((x >= b[0][0] && x <= b[0][1]) || igual(u, x, b[0][0]) || igual(u, x, b[0][1])) continue;
    const di = (r: [number, number]) => `${[...new Set(r)].join('-').replace(/\./g, ',')} ${UNIDAD[u]}`;
    return { que: NOMBRE_UNIDAD[u], nombre: di(a[0]), ficha: di(b[0]) };
  }
  return null;
}

const h = (kind: string, url: string | null, evidence: Record<string, unknown>, value: number | null = null): FindingInput => ({ kind, dedupeKey: `${kind}:${url ?? ''}`.slice(0, 500), url, value, evidence });
const junta = <T,>(xs: T[], clave: (x: T) => string): T[][] => {
  const m = new Map<string, T[]>();
  for (const x of xs) { const k = clave(x); if (k) m.set(k, [...(m.get(k) ?? []), x]); }
  return [...m.values()].filter((g) => g.length > 1);
};
const corto = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Así empieza el aviso del que no se puede comprar. */
export const SIN_COMPRA = 'no se puede comprar';
const sueltosDe = (c: Catalogo) => c.productos.filter((p) => !['grouped', 'external'].includes(p.tipo));
/** Si muchos no se pueden comprar, la tienda es un catálogo a propósito. */
export const esEscaparate = (c: Catalogo): boolean => { const xs = sueltosDe(c); return xs.filter((p) => !p.seVende).length * 5 > xs.length; };

/** `peso`: a igualdad de visitas, qué va antes. Lo que no se puede comprar, al final. `sinMirar`: clases de las que no hay que fiarse. */
export function auditarCatalogo(c: Catalogo, sinMirar: ReadonlySet<string> = new Set()): FindingInput[] {
  const out: FindingInput[] = [];
  const deCategoria = new Map(c.categorias.map((x) => [x.id, x.productos]));
  const peso = (p: Producto) => (p.hay && p.seVende ? 1 + Math.max(0, ...p.categorias.map((x) => deCategoria.get(x) ?? 0)) : 0);
  if (!sinMirar.has('web.categoria_sin_texto')) for (const x of c.categorias) { const n = palabras(x.texto); if (x.productos > 0 && n < MIN_CATEGORIA) out.push(h('web.categoria_sin_texto', x.url, { nombre: x.nombre, peso: x.productos }, n)); }
  if (!sinMirar.has('web.producto_sin_texto')) for (const p of c.productos) { const n = palabras(p.corta) + palabras(p.larga); if (n < MIN_PRODUCTO) out.push(h('web.producto_sin_texto', p.url, { nombre: p.nombre, peso: peso(p) }, n)); }

  // Dos fichas del mismo producto: se llaman igual, o comparten referencia. Con atributos distintos son dos productos.
  const repes = new Map<number, string>();
  for (const g of junta(c.productos, (p) => plano(p.nombre))) for (const [i, p] of g.entries()) { const otro = g.slice(0, i).find((y) => y.atributos === p.atributos); if (otro) repes.set(p.id, `Se llama igual que otro producto: ${corto(new URL(otro.url).pathname)}`); }
  for (const g of junta(c.productos, (p) => plano(p.referencia))) for (const p of g.slice(1)) if (!repes.has(p.id)) repes.set(p.id, `Lleva la misma referencia (${corto(p.referencia, 40)}) que «${corto(g[0].nombre)}»`);
  for (const p of c.productos) if (repes.has(p.id)) out.push(h('web.producto_repetido', p.url, { nombre: p.nombre, detalle: repes.get(p.id) }));

  for (const p of c.productos) { const x = noCuadra(p); if (x) out.push(h('web.medidas_no_cuadran', p.url, { nombre: p.nombre, detalle: `${x.que[0].toUpperCase()}${x.que.slice(1)}: el nombre dice ${x.nombre} y la ficha, ${x.ficha}` })); }

  const sueltos = sueltosDe(c);
  const vitrina = esEscaparate(c);
  for (const p of sueltos) {
    const falta = [...(p.fotos ? [] : ['no tiene foto']), ...(!p.seVende && !vitrina ? [`${SIN_COMPRA}: suele ser que falta el precio`] : [])];
    if (falta.length) out.push(h('web.producto_incompleto', p.url, { nombre: p.nombre, detalle: `${falta.join('. Y ')}`.replace(/^./, (x) => x.toUpperCase()) }));
  }
  for (const g of junta(c.productos.filter((p) => p.larga.length > 120), (p) => plano(p.larga))) {
    const otros = g.slice(1, 4).map((p) => `«${corto(p.nombre, 60)}»`).join(', ');
    out.push(h('web.texto_copiado', g[0].url, { nombre: g[0].nombre, detalle: `Mismo texto que ${otros}${g.length > 4 ? ` y ${g.length - 4} más` : ''}. Pregunta si son un solo producto con opciones` }, g.length));
  }
  const sinCodigo = c.productos.filter((p) => !p.codigo && !p.marca).length;
  if (c.productos.length >= 5 && sinCodigo * 10 >= c.productos.length * 9) out.push(h('web.productos_sin_codigo', null, { productos: sinCodigo, de: c.productos.length }, sinCodigo));
  return out;
}

/**
 * El texto puede estar puesto de otra manera (en la plantilla, en un bloque del maquetador). Con unas cuantas páginas vacías según el
 * catálogo: ¿se lee en ellas algo propio? Lo que se repite de una a otra es de la plantilla.
 */
export function enganya(paginas: { bloques: { tipo: string; texto: string }[] }[], minimo: number): boolean {
  if (paginas.length < 2) return false;
  const textos = paginas.map((p) => [...new Set(p.bloques.filter((b) => b.tipo === 'p' && palabras(b.texto) >= 12).map((b) => b.texto))]);
  const propio = textos.map((t, i) => t.filter((x) => !textos.some((o, j) => j !== i && o.includes(x))).reduce((s, x) => s + palabras(x), 0));
  return propio.filter((n) => n >= minimo).length * 2 > paginas.length;
}
