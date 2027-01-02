// Formulario que no se pinta: en su sitio se lee el código entre corchetes, también dentro de una ventana emergente. PURO.
import { parse } from 'parse5';

type Nodo = { nodeName: string; tagName?: string; value?: string; attrs?: { name: string; value: string }[]; childNodes?: Nodo[] };
export const CODIGO_FORM = /\[(contact-form-7|wpforms|gravityforms?|fluentform|ninja_form|formidable|forminator_form|caldera_form)\s[^\]]{1,200}\]|formulario de contacto no encontrado|contact form not found/i;
/** Ahí el código no se ve, o se enseña a propósito. */
const FUERA = new Set(['script', 'style', 'noscript', 'template', 'svg', 'head', 'pre', 'code', 'textarea']);

/** El código que se lee, o null. Un artículo puede estar explicando cómo se pone: ese no cuenta. */
export function formularioEnCodigo(html: string): string | null {
  if (!CODIGO_FORM.test(html) || /<body\b[^>]*\bsingle-post\b/i.test(html)) return null;
  const pila: Nodo[] = [parse(html) as unknown as Nodo];
  let texto = '';
  while (pila.length) {
    const x = pila.pop()!;
    if (FUERA.has(x.tagName ?? x.nodeName)) continue;
    if (x.nodeName === '#text') texto += ` ${x.value ?? ''}`;
    for (let i = (x.childNodes?.length ?? 0) - 1; i >= 0; i--) pila.push(x.childNodes![i]);
  }
  return CODIGO_FORM.exec(texto.replace(/\s+/g, ' '))?.[0].slice(0, 120) ?? null;
}
