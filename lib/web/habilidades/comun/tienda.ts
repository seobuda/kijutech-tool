import 'server-only';

// Módulo Web · lo que comparten las descripciones de productos y categorías: qué no se puede afirmar sin que conste, qué no
// se puede perder al reescribir y cómo se guarda.
import { esc, norm, txt } from '@/lib/web/habilidades/comun';
import type { Leido } from '@/lib/web/runs/protocolo';
import { datosInventados, decodificar, palabrasClave, plano, promesasNuevas, raiz } from '@/lib/web/runs/rules';

// Una por concepto, en castellano y catalán. Lo que lleva cifras ya lo mira datosInventados.
const MATERIAL = 'algodon|coto|lana|llana|lino|seda|poliester|nailon|nylon|licra|elastano|viscosa|cuero|piel|pell|polipiel|madera|fusta|roble|pino|haya|nogal|bambu|contrachapado|metal|metalic[oa]s?|acero|acer|hierro|ferro|aluminio|alumini|laton|cobre|bronce|oro|plata|platino|titanio|ceramica|porcelana|vidrio|vidre|cristal|marmol|granito|piedra|cuarzo|plastico|plastic|silicona|goma|caucho|resina|carton|papel|fibra|espuma|viscoelastic[oa]s?|latex|terciopelo|gres|mdf|pvc|inox';
const TIENDA = 'precio|preu|euros?|ofertas?|descuentos?|rebajas?|rebajad[oa]s?|stock|existencias|agotad[oa]s?|disponibles?|disponibilidad|envios?|enviaments?|entrega|devolucion(?:es)?|unidades';
const CUALIDAD = 'impermeables?|resistentes?|ecologic[oa]s?|organic[oa]s?|vegan[oa]s?|hipoalergenic[oa]s?|artesanal(?:es)?|artesan[oa]s?|reciclad[oa]s?|reciclables?|sostenibles?|antideslizantes?|ignifug[oa]s?|lavables?|inoxidables?|macizo|maciza|natural(?:es)?|original(?:es)?|oficial(?:es)?|exclusiv[oa]s?|importad[oa]s?|espana|italia|europe[oa]s?|homologad[oa]s?|centimetros|milimetros|metros|kilos|gramos|litros|pulgadas|tallas?|talles?|medida';
const MATERIALES = new RegExp(`(?<![\\p{L}\\p{N}])(${MATERIAL})(?![\\p{L}\\p{N}])`, 'gu');
const SENSIBLE = new RegExp(`(?<![\\p{L}\\p{N}])(${MATERIAL}|${TIENDA}|${CUALIDAD})(?![\\p{L}\\p{N}])|€`, 'gu');

/** Escribir «medidas» o «centímetros» no inventa nada si la ficha ya dice «45 cm». La cifra la mira datosInventados. */
const UNIDADES: [RegExp, string[]][] = [
  [/\d\s*(?:cm|mm|m|mts?|centimetros|milimetros|metros)(?![\p{L}\p{N}])|\d\s*[x×]\s*\d/u, ['medidas', 'medida']],
  [/\d\s*cm(?![\p{L}\p{N}])/u, ['centimetros']],
  [/\d\s*mm(?![\p{L}\p{N}])/u, ['milimetros']],
  [/\d\s*(?:m|mts?)(?![\p{L}\p{N}])/u, ['metros']],
  [/\d\s*kgs?(?![\p{L}\p{N}])/u, ['kilos']],
  [/\d\s*grs?(?![\p{L}\p{N}])|\d\s*g(?![\p{L}\p{N}])/u, ['gramos']],
  [/\d\s*l(?![\p{L}\p{N}])/u, ['litros']]
];
const A_MEDIDA = /(?<![\p{L}\p{N}])a (?:medida|mida)(?! que)(?![\p{L}\p{N}])/u;
/** Precio, existencias, medidas, materiales o cualidades que nadie ha dicho. */
export function noConsta(texto: string, conocido: string): string[] {
  const claro = plano(conocido);
  const sabe = new Set([...palabrasClave(conocido), ...UNIDADES.flatMap(([re, palabras]) => (re.test(claro) ? palabras : [])), ...(conocido.includes('€') ? ['€'] : [])].map(raiz));
  // Que conste «45 cm» no quiere decir que se fabrique a medida: eso es un servicio y tiene que estar dicho.
  const encargo = A_MEDIDA.test(plano(texto)) && !A_MEDIDA.test(claro) ? ['a medida'] : [];
  return [...new Set([...encargo, ...(plano(texto).match(SENSIBLE) ?? []).filter((w) => !sabe.has(raiz(w)))])];
}
/** Cifras y materiales que estaban y ya no están. */
export const perdidos = (viejo: string, nuevo: string): string[] => {
  const queda = new Set(palabrasClave(nuevo).map(raiz));
  return [...datosInventados(viejo, nuevo), ...(plano(viejo).match(MATERIALES) ?? []).filter((w) => !queda.has(raiz(w)))].slice(0, 3);
};
/** Por qué no se puede publicar. Vacío: se puede. */
export function pegaDe(texto: string, conocido: string): string {
  if (/[<>{}[\]]/.test(texto)) return 'llevaba código';
  const mal = [...datosInventados(texto, conocido), ...promesasNuevas(texto, conocido), ...noConsta(texto, conocido)];
  return mal.length ? `decía algo que no consta: ${mal.slice(0, 4).join(', ')}` : '';
}

/** Imágenes, enlaces, tablas o código que se perderían al escribirla de nuevo. */
export const conMas = (html: string) => /<(img|iframe|form|video|audio|script|style|a|table|object|svg)\b|\[[a-z][\w-]*[^\]]*\]/i.test(html);
export const sinHtml = (html: string) => decodificar(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
export const parrafosDe = (v: unknown, max: number): string[] => (Array.isArray(v) ? v : [v]).map((x) => txt(x, 1500).replace(/\s+/g, ' ')).filter(Boolean).slice(0, max);
export const enHtml = (parrafos: string[], puntos: string[] = []) => [...parrafos.map((p) => `<p>${esc(p)}</p>`), ...(puntos.length ? [`<ul>${puntos.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`] : [])].join('\n');
/** Lo que se sabe, con forma de página: así lo lee la segunda pasada. */
export const comoPagina = (p: Leido, hechos: [string, string][]): Leido => ({ ...p, segmentos: hechos.filter(([, t]) => t).map(([que, t], i) => ({ ref: `f${i}`, tipo: que, html: '', texto: t, hash: '', enlazable: false, editable: false })) });
/** Null: todos se leen en la página pública. */
export function seVen(html: string | null, textos: string[], falta: string): string | null {
  const visible = norm(sinHtml(html ?? ''));
  return textos.some((t) => !visible.includes(norm(t).slice(0, 80))) ? falta : null;
}
