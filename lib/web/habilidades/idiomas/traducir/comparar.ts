// Módulo Web · qué tiene que ser idéntico entre un texto y su traducción. PURO.
import { esc } from '@/lib/web/habilidades/comun';
import { contarPalabras, decodificar, plano } from '@/lib/web/runs/rules';

const TROZO = /<[^>]+>|\[\/?[a-z]\w*[-_][^\]]*\]/gi;
const MARCA = /⟦\d+⟧/g;
/** El texto sin etiquetas: cada una queda como una marca numerada, y la IA nunca ve ni escribe una dirección. */
export function marcar(html: string): { texto: string; etiquetas: string[] } {
  const etiquetas: string[] = [];
  const texto = decodificar(html.replace(TROZO, (t) => `⟦${etiquetas.push(t)}⟧`)).replace(/\s+/g, ' ').trim();
  return { texto, etiquetas };
}
export const desmarcar = (texto: string, etiquetas: string[]) => texto.split(/(⟦\d+⟧)/).map((x) => (/^⟦\d+⟧$/.test(x) ? etiquetas[Number(x.slice(1, -1)) - 1] ?? '' : esc(x))).join('');
export const sinMarcas = (s: string) => s.replace(MARCA, '').replace(/\s+/g, ' ').trim();
/** Cada etiqueta se cierra donde toca. */
function encajan(html: string): boolean {
  const pila: string[] = [];
  for (const m of html.matchAll(/<(\/?)([a-z][\w-]*)[^>]*?(\/?)>/gi)) {
    const n = m[2].toLowerCase();
    if (m[3] || /^(br|wbr|img|hr|input)$/.test(n)) continue;
    if (!m[1]) pila.push(n);
    else if (pila.pop() !== n) return false;
  }
  return !pila.length;
}

const orden = (s: string, re: RegExp) => (s.match(re) ?? []).map((x) => x.replace(/[.,;:)]+$/, '')).sort().join(' ');
const CIFRAS = /\d[\d.,]*/g;
const SIMBOLOS = /[€$£%]/g;
const DIRECCIONES = /[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/\S+|www\.\S+/gi;
const TELEFONOS = /\+?\d(?:[ .-]?\d){8,}/g;

const NOMBRE = /(?<=[\p{Ll}\p{N},;)] )\p{Lu}[\p{L}\p{N}]+/gu;
const lleva = (texto: string, nombre: string) => new RegExp(`(?<![\\p{L}\\p{N}])${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(texto);
/** Las siglas cambian con el idioma: IVA es VAT; IA es AI. */
const SIGLA = /^\p{Lu}{2,4}$/u;
/** «Sin Contratiempos, Ni Sobrecostes»: en un lema así la mayúscula no dice nada. Hace falta alguna palabra larga en minúscula. */
const esFrase = (t: string) => /(?<![\p{L}\p{N}])\p{Ll}{4,}/u.test(t);
/** Nombres propios: los que van con mayúscula a mitad de frase, menos las siglas. En alemán la lleva cualquier sustantivo y no sirve. */
export const nombresDe = (textos: string[], idioma: string): string[] => (idioma === 'de' ? [] : [...new Set(textos.map(sinMarcas).filter(esFrase).flatMap((t) => (t.match(NOMBRE) ?? []).filter((n) => !SIGLA.test(n))))]);
/** Cómo se llama el negocio, según su ficha. */
export function negocioDe(conocido: string): string | null {
  try {
    const n = (JSON.parse(conocido) as unknown[])[0];
    return typeof n === 'string' && n.trim().length > 2 ? n.trim() : null;
  } catch {
    return null;
  }
}

/** Lo mismo que `fallo`, dicho para la persona: sin citar textos ni marcas, que son para que la IA corrija. */
export const enLlano = (f: string): string =>
  /^no eran las mismas cifras|un teléfono/.test(f) ? 'cambiaba una cifra o un contacto'
    : /^cambiaba el nombre/.test(f) ? 'cambiaba un nombre'
      : /^se perdía/.test(f) ? 'se perdía un enlace o una negrita'
        : /^(faltaba|quedaba)/.test(f) ? 'quedaban textos sin traducir'
          : /letras y caben/.test(f) ? 'un texto no cabía'
            : 'algún texto no decía lo mismo';

export type Cambiado = { de: string; a: string };
export type Regla = { /** No cambia nunca. */ negocio: string | null; nombres: string[]; /** Nombres que la IA dice que tienen otra forma. */ cambiados: Cambiado[]; /** Letras como mucho. */ max?: number };
/** Null: vale. Si no, qué falla, para pedirla otra vez. */
export function fallo(viejo: string, nuevo: string, etiquetas: string[], r: Regla): string | null {
  if (!nuevo) return 'faltaba un texto';
  if ([...'<>{}'].some((c) => nuevo.includes(c) && !viejo.includes(c))) return 'llevaba código';
  if (orden(nuevo, MARCA) !== orden(viejo, MARCA) || !encajan(desmarcar(nuevo, etiquetas))) return 'se perdía un enlace o una negrita';
  const [a, b] = [sinMarcas(viejo), sinMarcas(nuevo)];
  if (orden(a, CIFRAS) !== orden(b, CIFRAS) || orden(a, SIMBOLOS) !== orden(b, SIMBOLOS)) return `no eran las mismas cifras que en «${a.slice(0, 60)}»`;
  if (orden(a, DIRECCIONES) !== orden(b, DIRECCIONES) || (a.match(TELEFONOS) ?? []).some((t) => !b.includes(t))) return 'cambiaba un teléfono, un correo o una dirección web';
  if (r.negocio && lleva(a, r.negocio) && !lleva(b, r.negocio)) return `cambiaba el nombre «${r.negocio}»`;
  const falta = r.nombres.find((n) => lleva(a, n) && !lleva(b, n) && !r.cambiados.some((c) => lleva(c.de, n) && lleva(b, c.a)));
  if (falta) return `cambiaba el nombre «${falta}»`;
  if (r.max && b.length > r.max) return `tenía ${b.length} letras y caben ${r.max}`;
  if (a.length >= 40 ? b.length < a.length * 0.4 || b.length > a.length * 2.2 : b.length > a.length * 3 + 30) return 'no decía lo mismo: el largo no cuadra';
  // Una dirección postal puede quedar igual; una frase, no.
  if (plano(a) === plano(b) && contarPalabras(a) >= 6 && (a.match(/(?<!\p{L})\p{Ll}{3,}/gu) ?? []).length >= 4) return 'quedaba un texto sin traducir';
  return null;
}
