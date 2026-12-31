// Módulo Web · teléfonos de España escritos en un texto. PURO. Ante la duda, no es un teléfono.
import { plano, tramosLibres } from '@/lib/web/runs/rules';

const TEL = /(?<![\d./-])(?:\+34[\s.-]?|0034[\s.-]?)?[679]\d{2}[\s.-]?(?:\d{3}[\s.-]?\d{3}|\d{2}[\s.-]?\d{2}[\s.-]?\d{2})(?![\d/-])/g;
export const cifras = (s: string) => s.replace(/\D/g, '').replace(/^(0034|34)(?=\d{9}$)/, '');
export const telefonosDe = (s: string): Set<string> => new Set((s.match(TEL) ?? []).map(cifras));
/** Lo que va justo delante de un número que no es para llamar. */
const NO_ES = /\b(?:(?:ref|refs|referencia|pedido|expediente|exp|nif|cif|nie|dni|iban|sku|ean|isbn|cuenta|registro|factura|licencia|serie|codigo|colegiad[oa]|num|numero|fax)|n[º°.])[\s.:#ºª°-]*$/;
const TEL_Y_FAX = /\b(?:tel|telf|telefono|tlf|tfno|tf)\W{0,3}(?:y|e|i)?\W{0,3}fax\W*$/;
const DE_TELEFONO = /\bnumero[\s.:]*$/;

export type Escrito = { ancla: string; /** Qué aparición es, contando como cuenta el plugin. */ n: number; tel: string };
const veces = (en: string, que: string) => en.split(que).length - 1;
/** Los teléfonos de un párrafo que no están dentro de un enlace. `otros`: los que parecen teléfonos y no lo son. */
export function escritos(html: string): { telefonos: Escrito[]; otros: string[] } {
  const telefonos: Escrito[] = [];
  const otros: string[] = [];
  const tramos = tramosLibres(html);
  tramos.forEach((t, i) => {
    for (const m of t.matchAll(TEL)) {
      const antes = t.slice(0, m.index);
      const dicho = plano(tramos.slice(0, i).join('') + antes);
      const detras = t.slice(m.index + m[0].length);
      if (/[\p{L}\p{N}]$/u.test(antes) || /^[\p{L}\p{N}]|^\s*(€|eur)/iu.test(detras) || /\[[^\]]*$/.test(antes) || (NO_ES.test(dicho) && !TEL_Y_FAX.test(dicho) && !DE_TELEFONO.test(dicho))) { otros.push(cifras(m[0])); continue; }
      telefonos.push({ ancla: m[0], n: tramos.slice(0, i).reduce((s, x) => s + veces(x, m[0]), 0) + veces(antes, m[0]) + 1, tel: cifras(m[0]) });
    }
  });
  return { telefonos, otros };
}
