// Botones que no llevan a ningún sitio (2 ene 2027; en centrosdym.com, uno de cada cuatro «Más información»). PURO.
import { parse } from 'parse5';

type Nodo = { nodeName: string; tagName?: string; value?: string; attrs?: { name: string; value: string }[]; childNodes?: Nodo[]; parentNode?: Nodo };
const at = (n: Nodo, k: string): string | null => n.attrs?.find((a) => a.name === k)?.value ?? null;
function todos(n: Nodo, out: Nodo[] = []): Nodo[] {
  const pila = [n];
  while (pila.length) {
    const x = pila.pop()!;
    if (x.nodeName === 'template') continue;
    out.push(x);
    for (let i = (x.childNodes?.length ?? 0) - 1; i >= 0; i--) pila.push(x.childNodes![i]);
  }
  return out;
}
const texto = (n: Nodo) => todos(n).map((x) => (x.nodeName === '#text' ? x.value : '')).join(' ').replace(/\s+/g, ' ').trim();
/** Lo mueve un programa de la página: ventanas, pestañas, menús, carruseles, el carrito. */
const CON_PROGRAMA = /toggle|popup|modal|lightbox|\btab|accordion|collaps|dropdown|menu|carousel|slide|swiper|close|cart|skip-link|screen-reader|share|play|filter/i;
const DE_PROGRAMA = /^#(popmake|pum|gf_|modal|popup|open|close|menu|mobile|lightbox|tab|et_|wpcf7|top$|content$|main$|primary$)/i;
const movido = (n: Nodo) => ['role', 'onclick', 'aria-controls', 'aria-expanded', 'aria-haspopup'].some((k) => at(n, k) !== null && !(k === 'role' && at(n, k) === 'link')) || (n.attrs ?? []).some((a) => /^data-(toggle|bs-|target|fancybox|popup|modal|open|action|settings)/i.test(a.name)) || CON_PROGRAMA.test(`${at(n, 'class') ?? ''} ${at(n, 'id') ?? ''}`);
const oculto = (n: Nodo) => { for (let p: Nodo | undefined = n; p; p = p.parentNode) if (at(p, 'aria-hidden') === 'true' || at(p, 'hidden') !== null || /display\s*:\s*none/i.test(at(p, 'style') ?? '')) return true; return false; };

/** Barato: sin un enlace vacío, a un apartado o a un teléfono no hace falta leer la página otra vez. */
export const puedeTenerMuertos = (html: string): boolean => /\shref=(["'])\s*(#[A-Za-z][\w-]*|tel:[^"']*)?\s*\1/i.test(html);
export type BotonMuerto = { href: string; texto: string; /** Existe un apartado que se llama igual salvo por las mayúsculas. */ bueno: string | null };
/**
 * Enlaces con texto que no hacen nada: sin dirección, a un apartado que no está en la página o a un teléfono sin número.
 * «#» a secas no cuenta: es como se abren los menús.
 */
export function botonesMuertos(html: string): BotonMuerto[] {
  const nodos = todos(parse(html) as unknown as Nodo);
  const ids = new Set(nodos.flatMap((n) => [at(n, 'id'), n.tagName === 'a' ? at(n, 'name') : null].filter((x): x is string => Boolean(x))));
  return nodos.flatMap((n): BotonMuerto[] => {
    const href = n.tagName === 'a' ? at(n, 'href')?.trim() : undefined;
    if (href === undefined) return [];
    const t = texto(n).slice(0, 80);
    if (!t || oculto(n)) return [];
    if (/^tel:/i.test(href)) return href.replace(/\D/g, '').length < 9 && !/^tel:\+?\d{3,6}$/i.test(href.replace(/[\s.-]/g, '')) ? [{ href, texto: t, bueno: null }] : [];
    const aqui = /^#[A-Za-z][\w-]*$/.test(href);
    if ((href && !aqui) || movido(n) || DE_PROGRAMA.test(href) || ids.has(href.slice(1))) return [];
    const igual = aqui ? [...ids].filter((x) => x.toLowerCase() === href.slice(1).toLowerCase()) : [];
    return [{ href, texto: t, bueno: igual.length === 1 ? `#${igual[0]}` : null }];
  });
}
