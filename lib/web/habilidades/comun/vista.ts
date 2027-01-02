// Módulo Web · lo que se ve en una página desde fuera: sus enlaces, si se sabe adónde llevan sin verlos, y cómo carga sus
// imágenes. PURO. Mismo criterio que el diagnóstico (lib/web/diagnostico/reglas.ts), que es quien encuentra los fallos.
import { parse } from 'parse5';
import { decodificar, plano, sinAdornos } from '@/lib/web/runs/rules';

type Nodo = { nodeName: string; tagName?: string; value?: string; attrs?: { name: string; value: string }[]; childNodes?: Nodo[]; parentNode?: Nodo };
const at = (n: Nodo, k: string): string | null => n.attrs?.find((a) => a.name === k)?.value ?? null;
const FUERA = new Set(['script', 'style', 'noscript', 'template', 'svg', 'head']);
function todos(n: Nodo, salta: (x: Nodo) => boolean = () => false): Nodo[] {
  const out: Nodo[] = [];
  const pila = [n];
  while (pila.length) {
    const x = pila.pop()!;
    if (salta(x)) continue;
    out.push(x);
    for (let i = (x.childNodes?.length ?? 0) - 1; i >= 0; i--) pila.push(x.childNodes![i]);
  }
  return out;
}
const texto = (n: Nodo) => todos(n, (x) => FUERA.has(x.nodeName)).map((x) => (x.nodeName === '#text' ? x.value : '')).join(' ').replace(/\s+/g, ' ').trim();
const nombrado = (n: Nodo) => Boolean(at(n, 'aria-label')?.trim() || at(n, 'aria-labelledby') || at(n, 'title')?.trim() || todos(n).some((x) => (x.tagName === 'img' && at(x, 'alt')?.trim()) || (x.nodeName === 'title' && x.childNodes?.some((c) => c.value?.trim())) || at(x, 'aria-label')?.trim()));
const oculto = (n: Nodo) => { for (let p: Nodo | undefined = n; p; p = p.parentNode) if (at(p, 'aria-hidden') === 'true' || at(p, 'hidden') !== null || /display\s*:\s*none/i.test(at(p, 'style') ?? '')) return true; return false; };
const arbol = (html: string) => parse(html) as unknown as Nodo;

/** Una dirección escrita de la misma forma venga de WordPress o de la página pública. */
export const claveEnlace = (href: string, base: string): string => {
  try {
    return new URL(decodificar(href).trim(), base).toString();
  } catch {
    return href.trim();
  }
};
export type EnlaceVisto = { href: string; clave: string; texto: string; /** Quien no lo ve sabe qué es. */ nombre: boolean; oculto: boolean; /** El teclado se lo salta: suele ser la foto que repite el enlace del título. */ saltado: boolean };
export const enlacesVistos = (html: string, base: string): EnlaceVisto[] => todos(arbol(html)).flatMap((n) => {
  const href = n.tagName === 'a' ? at(n, 'href') : null;
  if (!href) return [];
  const t = texto(n);
  return [{ href, clave: claveEnlace(href, base), texto: t, nombre: Boolean(t) || nombrado(n), oculto: oculto(n), saltado: at(n, 'tabindex') === '-1' }];
});
export type FotoVista = { id: number; src: string; ancho: number | null; /** A dónde lleva, si es un enlace. */ enlace: string | null };
/** Fotos de la biblioteca que se ven sin texto. El número lo dice la propia página (`wp-image-623`). */
export const fotosMudas = (html: string, base: string): FotoVista[] => todos(arbol(html), (x) => FUERA.has(x.nodeName)).flatMap((n) => {
  const id = n.tagName === 'img' && !at(n, 'alt')?.trim() && !oculto(n) ? /\bwp-image-(\d+)\b/.exec(at(n, 'class') ?? '')?.[1] : null;
  if (!id) return [];
  let a = n.parentNode;
  while (a && a.tagName !== 'a') a = a.parentNode;
  const src = [at(n, 'data-src'), at(n, 'data-lazy-src'), at(n, 'src')].find((s) => s && !s.startsWith('data:')) ?? '';
  return [{ id: Number(id), src, ancho: Number(at(n, 'width')) || null, enlace: a && at(a, 'href') ? claveEnlace(at(a, 'href')!, base) : null }];
});

/** La misma imagen en cualquiera de sus tamaños, como la reconoce el plugin. */
export function claveImagen(src: string, base: string): string | null {
  try {
    const u = new URL(decodificar(src).trim(), base);
    return /^https?:$/.test(u.protocol) ? `${u.hostname.replace(/^www\./, '')}${decodeURIComponent(u.pathname).replace(/(-scaled)?(-\d+x\d+)?(\.[a-z0-9]+)$/i, '$3')}` : null;
  } catch {
    return null;
  }
}
export const imagenesVistas = (html: string, base: string) => todos(arbol(html)).filter((n) => n.tagName === 'img').map((n) => ({ clave: claveImagen(at(n, 'src') ?? '', base), tarde: at(n, 'loading') === 'lazy', prioritaria: at(n, 'fetchpriority') === 'high' }));

const letras = (s: string) => plano(sinAdornos(decodificar(s))).replace(/[^\p{L}\p{N}]+/gu, '');
const leido = (html: string) => letras(todos(arbol(html), (x) => FUERA.has(x.nodeName)).map((x) => (x.nodeName === '#text' ? x.value : '')).join(''));
/** ¿Se lee ese texto en la página? Sin fijarse en espacios, signos ni etiquetas por medio. */
export const seLee = (html: string, t: string): boolean => leido(html).includes(letras(t));
/** ¿Sale ese texto antes que el otro? El índice de un artículo nombra arriba sus apartados: del otro cuenta la última vez. */
export function vaAntes(html: string, t: string, otro: string): boolean {
  const todo = leido(html);
  const fin = todo.lastIndexOf(letras(otro));
  return fin < 0 || (todo.includes(letras(t)) && todo.indexOf(letras(t)) < fin);
}

/** La página sin su cabecera ni su pie: lo que queda es suyo y no de toda la web. */
export function soloCuerpo(html: string): string {
  // Dentro de un artículo o del contenido, una cabecera es de la página («entry-header»).
  let dentro = 0;
  let fuera = '';
  let out = '';
  for (const t of html.split(/(<\/?(?:header|footer|main|article)\b[^>]*>)/i)) {
    const m = /^<(\/?)(header|footer|main|article)\b/i.exec(t);
    const que = m?.[2].toLowerCase() ?? '';
    if (m && !fuera && /main|article/.test(que)) dentro = Math.max(0, dentro + (m[1] ? -1 : 1));
    else if (m && !fuera && !dentro && !m[1]) { fuera = que; continue; }
    else if (m && fuera === que && m[1]) { fuera = ''; continue; }
    if (!fuera) out += t;
  }
  return out;
}
