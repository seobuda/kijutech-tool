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

const unicos = (xs: string[]) => {
  const veces = new Map<string, number>();
  for (const x of xs) if (/^[6789]\d{8}$/.test(x)) veces.set(x, (veces.get(x) ?? 0) + 1);
  return [...veces].sort((a, b) => b[1] - a[1]).map(([x]) => x);
};
/** Los teléfonos que la página ya deja pulsar, del que más sale al que menos. */
export const llamables = (html: string): string[] => unicos([...html.matchAll(/\bhref=["']\s*tel:([^"']+)["']/gi)].map((m) => cifras(m[1].replace(/%20/g, ' '))));
/** Los escritos sin enlace en toda la página. Un fax o una referencia no cuentan. */
export const visiblesDe = (html: string): string[] => [...new Set(escritos(html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1>/gi, ' ')).telefonos.map((t) => t.tel))];
export const whatsappDe = (html: string): string[] => unicos([...html.matchAll(/(?:wa\.me\/|whatsapp\.com\/send\/?\?(?:[^"']*?(?:&|&amp;|&#0?38;))?phone=)(?:\+|%2B)?(\d{9,13})/gi)].map((m) => cifras(m[1])));
/** Ya hay un botón de contacto o un chat flotando: otro lo taparía. En Divi, «_phone» es solo «en el móvil». */
const FLOTA = /joinchat|ht-ctc|\bchaty\b|callnowbutton|call-now-button|wa__btn_popup|qlwapp|wptwa|(?<![a-z])(?:whatsapp|wa|call|llamar|phone)[-_]?(?:float|flotante|fixed|sticky)|(?<![a-z])(?:float|floating|flotante|sticky)[-_]?(?:whatsapp|wa|call|contact)\b|(?<![a-z_])(?:float|floating|flotante|sticky)-phone\b|tawk\.to|crisp\.chat|widget\.intercom|livechatinc|\btidio|kiju-boton-fijo/i;
export const flota = (html: string): boolean => FLOTA.test(html.replace(/<style\b[\s\S]*?<\/style>/gi, ''));
